import { Fragment, useEffect, useLayoutEffect, useMemo, useState, type FormEvent } from 'react';
import { Explorer } from '../components/Explorer';
import { ActiveElements, revealGraph, scrollInstantly } from '../components/ActiveElements';
import { ConsentPanel } from '../components/ConsentPanel';
import { LockIcon } from '../components/Common';
import { ReportView } from '../components/ReportView';
import { QuestionGuide } from '../components/QuestionGuide';
import { ActivationTable, ProvenanceView, SensitivityView, SubdivisionTable } from '../components/ChartDetails';
import type { PersonalContext } from '../components/DetailPanel';
import { computeChart, sensitivity, type Chart, type SensitivityReport } from '../lib/chart';
import { computeDayRange, type DayRangeResult } from '../lib/dayRange';
import { buildReport, isMinorOn, type Report } from '../lib/report';
import { BODY_LABEL, NODE_MODE_LABEL, type BodyId } from '../lib/ephemeris';
import { COMMON_ZONES, allTimeZones, formatOffset, localToUtc, localToUtcFixed, parseOffset, zoneLabel, type Conversion, type LocalDateTime } from '../lib/timezone';
import {
  STORAGE_KEYS,
  browserStore,
  clearAll,
  makeRecord,
  needsAcceptance,
  readConsent,
  writeConsent,
  type ConsentRecord,
} from '../lib/consent';
import type { ReflectionEntry } from '../lib/exportReport';
import { DISCLAIMER } from '../data/disclaimer';
import { MANDALA_RULES } from '../data/rules/mandala';
import { AUTHORITIES, TYPES } from '../data/content/types';
import { LINES } from '../data/content/profiles';
import { CENTERS, CENTER_ORDER, type CenterId } from '../data/structure';
import type { CenterState, DefinitionKind } from '../lib/derive';
import type { Selection } from '../lib/selection';
import { coverFromChart, coverFromDay } from '../lib/reportCover';
import { approxSamples, daySamples } from '../lib/timeline';
import { ChartingFlow } from '../figures/ChartingFlow';
import { UncertaintyTimeline } from '../figures/UncertaintyTimeline';
import { LazyMount } from '../figures/LazyMount';

type TimeMode = 'exact' | 'approx' | 'dateOnly';

const MODE_LABEL: Record<TimeMode, string> = {
  exact: '精確：知道到分鐘的出生時間（例如出生證明）',
  approx: '約略：只記得大概的時間',
  dateOnly: '只知道日期：不知道出生時間',
};

const UNCERTAINTY = [15, 30, 60, 120] as const;

interface FormState {
  date: string;
  time: string;
  mode: TimeMode;
  uncertainty: number;
  zoneMode: 'zone' | 'offset';
  tz: string;
  offset: string;
}

const EMPTY: FormState = { date: '', time: '', mode: 'exact', uncertainty: 30, zoneMode: 'zone', tz: 'Asia/Hong_Kong', offset: '+08:00' };

const OFFSET_PROBLEM = '時差格式不正確，請輸入像 +08:00 或 -05:00 的格式。';

type FieldKey = 'date' | 'time' | 'offset' | 'terms';
type FieldErrors = Partial<Record<FieldKey, string>>;

/** 欄位對應的輸入元件，用於把焦點移到第一個需要修正的欄位。 */
const FIELD_TARGET: Record<FieldKey, string> = {
  date: 'birth-date',
  time: 'birth-time',
  offset: 'birth-offset',
  terms: 'consent-terms',
};
const FIELD_ORDER: FieldKey[] = ['date', 'time', 'offset', 'terms'];

/** 送出前一次檢查所有欄位，讓使用者一次看到全部需要補充的地方，而不是逐項碰壁。 */
function validateForm(form: FormState, needsTerms: boolean): FieldErrors {
  const e: FieldErrors = {};
  if (!form.date) {
    e.date = '請輸入完整的出生日期（年、月、日都要填）。';
  } else {
    // 年份可能多於四位（例如誤打成 19900），要取整個年份來檢查
    const year = Number(form.date.split('-')[0]);
    if (!(year >= 1900 && year <= 2100)) e.date = '目前只支援 1900 至 2100 年的出生日期。';
  }
  if (form.mode !== 'dateOnly' && !form.time) e.time = '請輸入出生時間；如果不知道，請改選「只知道日期」。';
  if (form.zoneMode === 'offset' && parseOffset(form.offset) === null) e.offset = OFFSET_PROBLEM;
  if (needsTerms) e.terms = '請閱讀使用條款，並勾選「我已閱讀並同意使用條款」。';
  return e;
}

/** 出生日期在今天之後時只提醒、不阻擋。 */
function isFutureDate(date: string, now: Date): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return date > today;
}

function focusField(key: FieldKey) {
  window.setTimeout(() => {
    const el = document.getElementById(FIELD_TARGET[key]);
    el?.focus();
    el?.scrollIntoView({ block: 'center' });
  }, 0);
}

function FieldError({ id, text }: { id: string; text?: string }) {
  if (!text) return null;
  return (
    <span className="field-error" id={id}>
      {text}
    </span>
  );
}

const DEFINITION_LABEL: Record<DefinitionKind, string> = {
  none: '無定義',
  single: '一分人（單一定義）',
  split: '二分人',
  tripleSplit: '三分人',
  quadrupleSplit: '四分人',
};

const utcText = (d: Date) => `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
const pad = (n: number) => String(n).padStart(2, '0');

/** 會影響計算結果的輸入。與產生結果時的值不同，就代表畫面上的結果已經過時。 */
function inputKey(form: FormState): string {
  const time = form.mode === 'dateOnly' ? '' : form.time;
  const range = form.mode === 'approx' ? form.uncertainty : 0;
  const zone = form.zoneMode === 'zone' ? form.tz : `offset:${parseOffset(form.offset)}`;
  return [form.date, form.mode, time, range, zone].join('|');
}

type AmbiguousChoice = { options: Extract<Conversion, { kind: 'ambiguous' }>['options']; local: LocalDateTime };

type Result = { inputKey: string } & (
  | {
      kind: 'chart';
      chart: Chart;
      meanChart: Chart;
      sensitivity: SensitivityReport | null;
      local: LocalDateTime;
      zoneText: string;
      offsetMinutes: number;
      report: Report;
    }
  | { kind: 'day'; day: DayRangeResult; zoneText: string; report: Report }
);

/**
 * 同一分頁內離開排圖頁（例如點按結果中的連結或導覽列）再返回時，還原表單、結果與選取。
 * 只存在這個分頁的記憶體：不寫入任何儲存空間，重新整理或關閉頁面就消失；
 * 「清除這部裝置上的資料」也會一併清空。
 */
interface PageSession {
  form: FormState;
  record: ConsentRecord | null;
  termsChecked: boolean;
  localSave: boolean;
  reflection: Record<string, ReflectionEntry>;
  result: Result | null;
  selection: Selection;
  /**
   * 離開排圖頁時的閱讀位置，返回時回到原處。以結果區的頂端為基準：表單中可展開的條款全文等內容
   * 返回後會收合，用頁面絕對位置會錯開。
   */
  scroll: { from: 'result' | 'page'; offset: number };
}

let lastSession: PageSession | null = null;

function readJson<T>(key: string): T | null {
  const store = browserStore();
  try {
    const raw = store?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    browserStore()?.setItem(key, JSON.stringify(value));
  } catch {
    /* 無法保存時不影響使用 */
  }
}

/** 依目前的表單內容換算 UTC，供即時預覽與送出共用。 */
function convertForm(form: FormState): { conv: Conversion | null; local: LocalDateTime | null; problem: string | null } {
  // 時差格式錯誤時，不必等日期與時間填完才提示。
  if (form.zoneMode === 'offset' && parseOffset(form.offset) === null)
    return { conv: null, local: null, problem: OFFSET_PROBLEM };
  if (!form.date) return { conv: null, local: null, problem: null };
  if (form.mode !== 'dateOnly' && !form.time) return { conv: null, local: null, problem: null };
  const [year, month, day] = form.date.split('-').map(Number);
  const [hour, minute] = form.mode === 'dateOnly' ? [0, 0] : form.time.split(':').map(Number);
  const local = { year, month, day, hour, minute };
  if (form.zoneMode === 'zone') return { conv: localToUtc(local, form.tz), local, problem: null };
  const off = parseOffset(form.offset);
  if (off === null) return { conv: null, local, problem: OFFSET_PROBLEM };
  return { conv: localToUtcFixed(local, off), local, problem: null };
}

export function ChartPage() {
  const initial = useMemo(() => {
    const record = readConsent(browserStore());
    const input = readJson<Partial<FormState>>(STORAGE_KEYS.input);
    const reflection = readJson<Record<string, ReflectionEntry>>(STORAGE_KEYS.reflection);
    return { record, input, reflection, anySaved: Boolean(record || input || reflection) };
  }, []);

  // 只在第一次繪製時讀取，之後的更新寫回 lastSession
  const [restored] = useState(() => lastSession);
  const [form, setForm] = useState<FormState>(restored?.form ?? { ...EMPTY, ...(initial.input ?? {}) });
  const [record, setRecord] = useState<ConsentRecord | null>(
    restored ? restored.record : initial.record && !needsAcceptance(initial.record) ? initial.record : null,
  );
  const outdatedVersion = initial.record && needsAcceptance(initial.record) ? initial.record.termsVersion : null;
  const [termsChecked, setTermsChecked] = useState(restored?.termsChecked ?? false);
  const [localSave, setLocalSave] = useState(restored?.localSave ?? initial.anySaved);
  const [reflection, setReflection] = useState<Record<string, ReflectionEntry>>(restored?.reflection ?? initial.reflection ?? {});
  const [error, setError] = useState('');
  // 第一次按下「產生」之後才顯示欄位錯誤；之後隨輸入即時更新，修正後自動消失。
  const [attempted, setAttempted] = useState(false);
  const [ambiguous, setAmbiguous] = useState<AmbiguousChoice | null>(null);
  const [result, setResult] = useState<Result | null>(restored?.result ?? null);
  const [selection, setSelection] = useState<Selection>(restored?.selection ?? null);
  const [showAllZones, setShowAllZones] = useState(false);
  const [clearStatus, setClearStatus] = useState('');

  const zones = useMemo(() => (showAllZones ? allTimeZones() : []), [showAllZones]);
  // 改動任何一項輸入後，上一次送出時的錯誤與「出現兩次」的選項都不再適用，必須一併清除。
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setAmbiguous(null);
    setError('');
  };
  const preview = useMemo(() => convertForm(form), [form]);

  // 本機保存：勾選時寫入，取消勾選時立即刪除。
  useEffect(() => {
    if (!localSave) {
      clearAll(browserStore());
      return;
    }
    writeJson(STORAGE_KEYS.input, form);
    writeJson(STORAGE_KEYS.reflection, reflection);
    if (record) writeConsent(browserStore(), record);
  }, [localSave, form, reflection, record]);

  // 記住目前狀態，離開再返回時還原（只在記憶體）
  useEffect(() => {
    lastSession = { form, record, termsChecked, localSave, reflection, result, selection, scroll: lastSession?.scroll ?? { from: 'page', offset: 0 } };
  }, [form, record, termsChecked, localSave, reflection, result, selection]);

  // 離開時記下捲動位置。要在換頁移除內容之前讀取，否則頁面變短後瀏覽器已改了捲動位置。
  useLayoutEffect(
    () => () => {
      if (!lastSession) return;
      const into = -(document.getElementById('result')?.getBoundingClientRect().top ?? 1);
      lastSession.scroll = into >= 0 ? { from: 'result', offset: into } : { from: 'page', offset: window.scrollY };
    },
    [],
  );

  // 返回時直接回到原本的位置（不播放捲動動畫）。換頁時程式會先捲回頂端，所以等下一個畫面再捲動；網址指定段落時不動。
  useEffect(() => {
    if (!restored?.result || window.location.hash.split('#').length > 2) return;
    const { from, offset } = restored.scroll;
    const raf = requestAnimationFrame(() => {
      const top = from === 'result' ? (document.getElementById('result')?.getBoundingClientRect().top ?? 0) + window.scrollY : 0;
      scrollInstantly(() => window.scrollTo(0, top + offset));
    });
    return () => cancelAnimationFrame(raf);
  }, [restored]);

  const zoneText = form.zoneMode === 'zone' ? zoneLabel(form.tz) : '自訂時差';
  const minor = form.date ? isMinorOn(form.date, new Date()) : false;
  const needsTerms = !record && !termsChecked;
  const fieldErrors = attempted ? validateForm(form, needsTerms) : {};
  const errorKeys = FIELD_ORDER.filter((k) => fieldErrors[k]);
  const futureDate = isFutureDate(form.date, new Date());
  const stale = result !== null && result.inputKey !== inputKey(form);

  const runChart = (utc: Date, offsetMinutes: number, local: LocalDateTime) => {
    const chart = computeChart(utc, 'osculating');
    chart.provenance.input = {
      localDateTime: `${local.year}-${pad(local.month)}-${pad(local.day)} ${pad(local.hour)}:${pad(local.minute)}`,
      zone: form.zoneMode === 'zone' ? form.tz : '自訂時差',
      offset: formatOffset(offsetMinutes),
      precision: form.mode === 'approx' ? `約略（±${form.uncertainty} 分鐘）` : '精確',
    };
    const sens = form.mode === 'approx' ? sensitivity(utc, form.uncertainty) : null;
    const report =
      form.mode === 'approx' && sens
        ? buildReport({ mode: 'approx', chart, uncertaintyMinutes: form.uncertainty, sensitivity: sens }, { subjectIsMinor: minor })
        : buildReport({ mode: 'exact', chart }, { subjectIsMinor: minor });
    setResult({ kind: 'chart', inputKey: inputKey(form), chart, meanChart: computeChart(utc, 'mean'), sensitivity: sens, local, zoneText, offsetMinutes, report });
    finish();
  };

  const finish = () => {
    setSelection(null);
    setAmbiguous(null);
    window.setTimeout(() => document.getElementById('result')?.scrollIntoView(), 0);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setAmbiguous(null);
    setAttempted(true);
    const problems = validateForm(form, needsTerms);
    const first = FIELD_ORDER.find((k) => problems[k]);
    if (first) {
      focusField(first);
      return;
    }
    const { conv, problem } = preview;
    if (problem) {
      setError(problem);
      return;
    }
    if (!conv) {
      setError('未能換算這個日期與時間，請檢查輸入。');
      return;
    }
    if (!record) setRecord(makeRecord(new Date()));
    try {
      if (form.mode === 'dateOnly') {
        if (conv.kind === 'invalid') {
          setError(conv.reason);
          return;
        }
        const off = form.zoneMode === 'offset' ? parseOffset(form.offset)! : undefined;
        const day = computeDayRange(form.date, form.tz, off);
        setResult({ kind: 'day', inputKey: inputKey(form), day, zoneText: off === undefined ? zoneText : `自訂時差 ${formatOffset(off)}`, report: buildReport({ mode: 'dateOnly', day }, { subjectIsMinor: minor }) });
        finish();
        return;
      }
      if (conv.kind === 'invalid') setError(conv.reason);
      else if (conv.kind === 'nonexistent')
        setError('這個時刻在該時區不存在（夏令時間開始時，時鐘會直接跳過一段時間）。請確認出生時間，或改用「自訂時差」輸入當時的時差。');
      else if (conv.kind === 'ambiguous') setAmbiguous({ options: conv.options, local: preview.local! });
      else runChart(conv.utc, conv.offsetMinutes, preview.local!);
    } catch (err) {
      setError(`計算時發生錯誤：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const clearDevice = () => {
    lastSession = null;
    const removed = clearAll(browserStore());
    setForm(EMPTY);
    setReflection({});
    setResult(null);
    setRecord(null);
    setTermsChecked(false);
    setLocalSave(false);
    setSelection(null);
    setAttempted(false);
    setAmbiguous(null);
    setError('');
    setClearStatus(removed.length ? `已刪除這部裝置上的 ${removed.length} 項本站資料，並清空目前畫面。` : '這部裝置上沒有本站保存的資料；目前畫面已清空。');
    window.scrollTo(0, 0);
  };

  return (
    <div className="page page-wide">
      <div className="intro-strip">
        <h1>
          個人排圖
          <span className="h1-sub">輸入出生資料，即時排出你的人類圖並產生報告</span>
        </h1>
        <ol className="steps" aria-label="使用步驟">
          <li>
            <strong>填寫出生資料</strong>
            <span>日期、時間（不知道也可以）及出生地時區</span>
          </li>
          <li>
            <strong>閱讀並同意使用條款</strong>
            <span>表格下方勾選一次即可</span>
          </li>
          <li>
            <strong>按「產生圖表與報告」</strong>
            <span>可下載 HTML 報告或複製純文字保存</span>
          </li>
        </ol>
        <p className="privacy-note">
          <LockIcon />
          <span>
            計算只在你的瀏覽器內進行：出生資料不會上傳、不會放入網址；你沒有勾選保存的話，關閉頁面後就不保留。
          </span>
        </p>
      </div>

      <form className="chart-form" id="chart-form" onSubmit={submit} noValidate aria-labelledby="form-h">
        <h2 id="form-h">出生資料</h2>
        <div className="form-grid">
          <label>
            出生日期
            <input
              id="birth-date"
              type="date"
              min="1900-01-01"
              max="2100-12-31"
              value={form.date}
              onChange={(e) => set('date', e.target.value)}
              required
              aria-invalid={fieldErrors.date ? true : undefined}
              aria-describedby={fieldErrors.date ? 'birth-date-error' : futureDate ? 'birth-date-note' : undefined}
            />
            <FieldError id="birth-date-error" text={fieldErrors.date} />
            {!fieldErrors.date && futureDate && (
              <span className="hint" id="birth-date-note">
                這個日期在今天之後，請確認年份是否輸入正確。
              </span>
            )}
          </label>
        </div>

        <fieldset className="zone-field">
          <legend>出生時間的準確程度</legend>
          {/* 時間欄位緊接在所選的選項之下，避免看起來屬於最後一個「只知道日期」。 */}
          {(Object.keys(MODE_LABEL) as TimeMode[]).map((m) => (
            <Fragment key={m}>
              <label className="radio">
                <input type="radio" name="timeMode" checked={form.mode === m} onChange={() => set('mode', m)} />
                {MODE_LABEL[m]}
              </label>
              {form.mode === m && m !== 'dateOnly' && (
                <div className="form-grid indent">
                  <label>
                    出生時間（出生地當地時間）
                    <input
                      id="birth-time"
                      type="time"
                      value={form.time}
                      onChange={(e) => set('time', e.target.value)}
                      aria-invalid={fieldErrors.time ? true : undefined}
                      aria-describedby={fieldErrors.time ? 'birth-time-error' : undefined}
                    />
                    <FieldError id="birth-time-error" text={fieldErrors.time} />
                  </label>
                  {m === 'approx' && (
                    <label>
                      可能的誤差
                      <select id="uncertainty" value={form.uncertainty} onChange={(e) => set('uncertainty', Number(e.target.value))}>
                        {UNCERTAINTY.map((u) => (
                          <option key={u} value={u}>
                            前後 {u} 分鐘
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              )}
              {form.mode === m && m === 'dateOnly' && (
                <p className="hint indent">
                  不會用任何預設時間（例如中午）代替你的出生時間。網站會每隔 30 分鐘計算一次當天的結果，只顯示全天都相同的部分；會隨時間改變的項目一律標示「無法確定」。
                </p>
              )}
            </Fragment>
          ))}
        </fieldset>

        <fieldset className="zone-field">
          <legend>出生地時區</legend>
          <label className="radio">
            <input type="radio" name="zoneMode" checked={form.zoneMode === 'zone'} onChange={() => set('zoneMode', 'zone')} />
            按地區選擇（自動處理當年的夏令時間）
          </label>
          {form.zoneMode === 'zone' && (
            <div className="zone-pick">
              <select id="birth-zone" aria-label="出生地時區" value={form.tz} onChange={(e) => set('tz', e.target.value)}>
                <optgroup label="常用">
                  {COMMON_ZONES.map((z) => (
                    <option key={z.tz} value={z.tz}>
                      {z.label}
                    </option>
                  ))}
                </optgroup>
                {showAllZones && (
                  <optgroup label="全部時區（英文城市名稱）">
                    {zones.map((z) => (
                      <option key={z} value={z}>
                        {z}
                      </option>
                    ))}
                  </optgroup>
                )}
                {!COMMON_ZONES.some((z) => z.tz === form.tz) && !showAllZones && <option value={form.tz}>{form.tz}</option>}
              </select>
              {!showAllZones && (
                <button type="button" className="btn btn-quiet" onClick={() => setShowAllZones(true)}>
                  找不到出生地？顯示全部時區
                </button>
              )}
            </div>
          )}
          <label className="radio">
            <input type="radio" name="zoneMode" checked={form.zoneMode === 'offset'} onChange={() => set('zoneMode', 'offset')} />
            自訂時差（已知出生當時與 UTC 的確切時差）
          </label>
          {form.zoneMode === 'offset' && (
            <>
              <input
                id="birth-offset"
                className="offset-input"
                aria-label="與 UTC 的時差"
                inputMode="text"
                value={form.offset}
                placeholder="+08:00"
                onChange={(e) => set('offset', e.target.value)}
                aria-invalid={fieldErrors.offset ? true : undefined}
                aria-describedby={fieldErrors.offset ? 'birth-offset-error' : undefined}
              />
              <FieldError id="birth-offset-error" text={fieldErrors.offset} />
            </>
          )}
          <p className="hint">
            出生地只用來決定時區，不需要詳細地址，也不會保存地名。1970 年以前部分地區的時區紀錄可能不完整；如果你知道當時的確切時差，用「自訂時差」較可靠。
          </p>
        </fieldset>

        <UtcPreview form={form} preview={preview} />

        <ConsentPanel
          record={record}
          outdatedVersion={outdatedVersion}
          termsChecked={termsChecked}
          onTermsChecked={setTermsChecked}
          localSave={localSave}
          onLocalSave={setLocalSave}
          termsError={fieldErrors.terms}
        />

        {minor && (
          <p className="hint" role="status">
            依輸入的出生日期，報告對象未滿 18 歲：報告不提供一般健康與心理教育的延伸內容，建議與家長、監護人或學校輔導人員一起閱讀。這是依日期作的產品限制，不是年齡驗證。
          </p>
        )}

        {errorKeys.length > 0 ? (
          <div className="form-error" role="alert">
            <p className="form-error-title">還有 {errorKeys.length} 項需要補充，補好後再按一次「產生圖表與報告」：</p>
            <ul>
              {errorKeys.map((k) => (
                <li key={k}>
                  <a
                    href={`#${FIELD_TARGET[k]}`}
                    onClick={(e) => {
                      e.preventDefault();
                      focusField(k);
                    }}
                  >
                    {fieldErrors[k]}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )
        )}

        {ambiguous && (
          <div className="ambiguous" role="alert">
            <p>
              當天時鐘曾經倒回（通常是夏令時間結束），所以 {pad(ambiguous.local.hour)}:{pad(ambiguous.local.minute)} 在當地出現了兩次。請選擇出生的那一次：
            </p>
            <div className="ambiguous-options">
              {ambiguous.options.map((o, i) => (
                <button key={o.offsetMinutes} type="button" className="btn btn-quiet" onClick={() => runChart(o.utc, o.offsetMinutes, ambiguous.local)}>
                  <span>{i === 0 ? '第一次：時鐘倒回之前' : '第二次：時鐘倒回之後'}</span>
                  <span className="small">時差 {formatOffset(o.offsetMinutes)}</span>
                </button>
              ))}
            </div>
            <p className="muted small">不確定是哪一次？可以兩次都看一遍；結果不同的項目請保留判斷。</p>
          </div>
        )}

        <div className="form-actions">
          <button type="submit" className="btn btn-primary" id="generate">
            產生圖表與報告
          </button>
        </div>
      </form>

      {result?.kind === 'chart' && (
        <ChartResult result={result} selection={selection} onSelect={setSelection} stale={stale} reflection={reflection} onReflection={(id, e) => setReflection((r) => ({ ...r, [id]: e }))} />
      )}
      {result?.kind === 'day' && (
        <DayResult result={result} selection={selection} onSelect={setSelection} stale={stale} reflection={reflection} onReflection={(id, e) => setReflection((r) => ({ ...r, [id]: e }))} />
      )}

      <section className="section" aria-labelledby="flow-fig-h">
        <h2 id="flow-fig-h">計算方法</h2>
        <p className="muted narrow">
          想了解原理時可以參考；不看也不影響使用。網站會在你的瀏覽器內計算出生時（人格）與太陽回推 88° 時（設計）共 26 個啟動點，再依體系規則推導類型、內在權威與人生角色。計算使用固定的天文演算法與規則表，同樣的輸入一定得到同樣的結果。
        </p>
        <ChartingFlow />
      </section>

      <section className="section data-controls" aria-labelledby="data-h">
        <h2 id="data-h">管理你的資料</h2>
        <p>
          目前{localSave ? '已勾選在這部裝置保存：出生資料、反思筆記與條款接受紀錄會保存在這個瀏覽器中。' : '沒有在這部裝置保存任何資料；關閉頁面後就不保留。'}
          本站不會把這些資料傳送到任何地方，詳見<a href="#/privacy">私隱聲明</a>。
        </p>
        <button type="button" className="btn btn-quiet" id="clear-device" onClick={clearDevice}>
          清除這部裝置上的資料
        </button>
        <p className="muted small" role="status" aria-live="polite">
          {clearStatus}
        </p>
      </section>
    </div>
  );
}


function UtcPreview({ form, preview }: { form: FormState; preview: ReturnType<typeof convertForm> }) {
  let text = '填好出生日期與時間後，這裡會即時顯示換算成世界標準時間（UTC）的結果，方便你核對時區是否正確。';
  let tone = 'muted';
  const { conv, problem } = preview;
  const customOffset = form.zoneMode === 'offset' ? parseOffset(form.offset) : null;
  const where = form.zoneMode === 'zone' ? zoneLabel(form.tz) : customOffset === null || form.mode !== 'dateOnly' ? '自訂時差' : `自訂時差 ${formatOffset(customOffset)}`;
  if (problem) {
    text = problem;
    tone = 'warn';
  } else if (conv) {
    if (conv.kind === 'invalid') {
      text = `${conv.reason}。`;
      tone = 'warn';
    } else if (form.mode === 'dateOnly') {
      text = `會計算 ${form.date} 當地 00:00 到 23:30，每 30 分鐘一個時刻（${where}）。`;
    } else if (conv.kind === 'nonexistent') {
      text = '這個時刻在該時區不存在（夏令時間開始時被跳過）。請再核對出生時間。';
      tone = 'warn';
    } else if (conv.kind === 'ambiguous') {
      text = `這個時刻在該時區出現兩次：${conv.options.map((o) => `${formatOffset(o.offsetMinutes)} → ${utcText(o.utc)}`).join('，或 ')}。按「產生圖表與報告」後請選擇其中一次。`;
      tone = 'warn';
    } else {
      text = `${form.date} ${form.time}・${where}・${formatOffset(conv.offsetMinutes)} → ${utcText(conv.utc)}`;
      if (form.mode === 'approx') text += `；誤差範圍 ±${form.uncertainty} 分鐘`;
    }
  }
  return (
    <div className={`utc-preview tone-${tone}`} role="status" aria-live="polite" id="utc-preview">
      <strong>時間換算：</strong>
      {text}
    </div>
  );
}

interface ResultProps<R> {
  result: R;
  selection: Selection;
  onSelect: (s: Selection) => void;
  reflection: Record<string, ReflectionEntry>;
  onReflection: (id: string, e: ReflectionEntry) => void;
  /** 表單在產生結果之後改動過：畫面上仍是上一次的結果。 */
  stale: boolean;
}

/** 改動出生資料而未重新產生時的提示，避免把舊結果當成新資料的結果。 */
function StaleNotice({ stale }: { stale: boolean }) {
  return (
    <div role="status" aria-live="polite">
      {stale && (
        <div className="stale-notice">
          <p>你已改動出生資料，下面仍是改動之前的結果。</p>
          <button type="submit" form="chart-form" className="btn" id="regenerate">
            用新資料重新產生
          </button>
        </div>
      )}
    </div>
  );
}

function ChartResult({ result, selection, onSelect, reflection, onReflection, stale }: ResultProps<Extract<Result, { kind: 'chart' }>>) {
  const { chart, meanChart, local, zoneText, offsetMinutes, report } = result;
  const d = chart.derivation;
  const t = TYPES[d.type];
  const a = AUTHORITIES[d.authority];
  const p = chart.profile;
  const activeGates = useMemo(() => new Set(chart.gateSources.keys()), [chart]);
  const personal = useMemo<PersonalContext>(() => {
    const gateActivations = new Map<number, string[]>();
    for (const side of ['personality', 'design'] as const) {
      for (const x of chart[side]) {
        const list = gateActivations.get(x.gate) ?? [];
        list.push(`${side === 'personality' ? '人格' : '設計'}${BODY_LABEL[x.body]}（${x.gate}.${x.line}）`);
        gateActivations.set(x.gate, list);
      }
    }
    return {
      stateLabel: '你的圖中的狀態',
      gateActivations,
      activeChannels: new Set(d.activeChannels.map((c) => c.id)),
      gateSources: chart.gateSources,
    };
  }, [chart, d]);
  const selectGate = (n: number) => {
    onSelect({ kind: 'gate', n });
    revealGraph();
  };
  const localText = `${local.year}-${pad(local.month)}-${pad(local.day)} ${pad(local.hour)}:${pad(local.minute)}`;
  const birthSummary = `出生資料：${localText}・${zoneText}・${formatOffset(offsetMinutes)}・${chart.provenance.input?.precision ?? ''}`;
  const cover = useMemo(
    () =>
      coverFromChart(chart, {
        birthLine: `${localText}・${zoneText}・${formatOffset(offsetMinutes)}`,
        modeLabel: result.sensitivity ? `出生時間約略（±${result.sensitivity.rangeMinutes} 分鐘）` : '出生時間精確',
        generatedAt: new Date(),
      }),
    [chart, localText, zoneText, offsetMinutes, result.sensitivity],
  );

  const nodeDiffs = (['personality', 'design'] as const).flatMap((side) =>
    chart[side]
      .filter((x) => x.body === 'northNode' || x.body === 'southNode')
      .map((x) => {
        const m = meanChart[side].find((y) => y.body === x.body)!;
        return m.gate !== x.gate || m.line !== x.line ? `${side === 'personality' ? '人格' : '設計'}${BODY_LABEL[x.body]}：${x.gate}.${x.line}（平均交點 ${m.gate}.${m.line}）` : null;
      })
      .filter(Boolean),
  );

  return (
    <section id="result" className="section" aria-labelledby="result-h">
      <h2 id="result-h">計算結果</h2>
      <StaleNotice stale={stale} />
      <p className="chart-banner">依你輸入的出生資料計算・資料只留在這個瀏覽器・尚未與其他排圖軟件逐一比對</p>
      <div className="summary-grid">
        <Summary k="類型" v={<a href="#/types">{t.name}</a>} note={`策略：${t.strategy}`} unsure={result.sensitivity ? !result.sensitivity.typeStable : false} />
        <Summary k="內在權威" v={<a href={`#/types#auth-${a.id}`}>{a.name}</a>} note={a.center} unsure={result.sensitivity ? !result.sensitivity.authorityStable : false} />
        <Summary
          k="人生角色"
          v={<a href={`#/profiles?line=${p.conscious}`}>{`${p.conscious}/${p.unconscious}`}</a>}
          note={`${LINES[p.conscious - 1].name}／${LINES[p.unconscious - 1].name}`}
          unsure={result.sensitivity ? !result.sensitivity.profileStable : false}
        />
        <Summary
          k="定義類型"
          v={DEFINITION_LABEL[d.definition]}
          note={`有定義：${CENTER_ORDER.filter((c) => d.centerStates[c] === 'defined').map((c) => CENTERS[c].shortName).join('、') || '無'}`}
          unsure={result.sensitivity ? !result.sensitivity.definitionStable : false}
        />
      </div>

      <ResultActions />
      <p className="report-notice">{DISCLAIMER}</p>
      <dl className="facts conversion">
        <div>
          <dt>輸入的當地時間</dt>
          <dd>
            {localText}・{zoneText}・{formatOffset(offsetMinutes)}・{chart.provenance.input?.precision}
          </dd>
        </div>
        <div>
          <dt>換算為 UTC</dt>
          <dd>{utcText(chart.birthUtc)}（人格時刻）</dd>
        </div>
        <div>
          <dt>設計時刻</dt>
          <dd>
            {utcText(chart.designUtc)}（太陽黃經少 88°，出生前 {chart.provenance.daysBetween.toFixed(1)} 天）
          </dd>
        </div>
      </dl>

      <div id="result-graph">
        <Explorer
          selection={selection}
          onSelect={onSelect}
          centerStates={d.centerStates}
          activeGates={activeGates}
          gateSources={chart.gateSources}
          personal={personal}
          modeLabel="個人排圖・依輸入資料計算"
          graphTitle="依輸入出生資料計算的 BodyGraph"
          graphDescription={`${t.name}，${a.name}，人生角色 ${p.conscious}/${p.unconscious}。啟動的閘門：${[...activeGates].sort((x, y) => x - y).join('、')}。`}
        />
      </div>

      <ActiveElements personal={personal} selection={selection} onSelect={onSelect} />

      <ReportView report={report} reflection={reflection} onReflection={onReflection} onSelect={onSelect} provenance={chart.provenance} birthSummary={birthSummary} cover={cover} stale={stale} />

      {result.sensitivity && (
        <section className="section" aria-labelledby="tl-h">
          <h3 id="tl-h">出生時間誤差的影響</h3>
          <LazyMount minHeight={260} label="正在準備時間軸">
            {() => {
              const { samples, markerIndex } = approxSamples(chart.birthUtc, result.sensitivity!.rangeMinutes);
              return <UncertaintyTimeline samples={samples} markerIndex={markerIndex} caption={`輸入時刻前後 ${result.sensitivity!.rangeMinutes} 分鐘內的計算結果`} />;
            }}
          </LazyMount>
        </section>
      )}
      {result.sensitivity && <SensitivityView report={result.sensitivity} />}

      <section className="section" aria-labelledby="act-h">
        <h3 id="act-h">26 個啟動點</h3>
        <div className="act-grid">
          <ActivationTable title="人格（出生時刻）" tone="personality" rows={chart.personality} onSelectGate={selectGate} />
          <ActivationTable title="設計（太陽回推 88°）" tone="design" rows={chart.design} onSelectGate={selectGate} />
        </div>
        <p className="muted small">
          「接近邊界」：距爻的邊界不到 {MANDALA_RULES.precision.nearLineArcmin} 角分。「起點分歧」：改用另一個閘門輪起點（302.057°）會得到不同的閘門或爻。交點採{NODE_MODE_LABEL.osculating}
          {nodeDiffs.length ? `；改用平均交點時：${nodeDiffs.join('；')}` : '；改用平均交點時，交點的閘門與爻相同'}。
        </p>
        <details className="more">
          <summary>進階細分：色、調、基底（單一第三方規則，未驗證，不提供解讀）</summary>
          <p className="muted small">{MANDALA_RULES.subdivisions.note}</p>
          <div className="act-grid">
            <SubdivisionTable title="人格" rows={chart.personality} />
            <SubdivisionTable title="設計" rows={chart.design} />
          </div>
        </details>
      </section>

      <ProvenanceView chart={chart} />

      <QuestionGuide chart={chart} headingId="ask-in-chart-h" />
    </section>
  );
}

/**
 * 只知道日期時，說明面板與「全天都成立的通道與閘門」用的個人資料。
 * 上色的閘門：某一面（人格或設計）全天都有星體落在這個閘門；mixedGates：全天都有啟動但兩面輪流；
 * partialGates：只在一天之中部分時間啟動。
 */
export function dayPersonalContext(day: DayRangeResult): PersonalContext {
  type Side = 'personality' | 'design';
  type Visit = { side: Side; who: string; text: string };
  const gateOf = (gateLine: string) => Number(gateLine.split('.')[0]);
  const who = (side: Side, body: BodyId) => `${side === 'personality' ? '人格' : '設計'}${BODY_LABEL[body]}`;
  const visit = (map: Map<number, Visit[]>, g: number, v: Visit) => map.set(g, [...(map.get(g) ?? []), v]);
  // 每個啟動點一天之中經過的閘門：全天停留在同一閘門（爻可以改變），或只有部分時間在某個閘門
  const whole = new Map<number, Visit[]>();
  const part = new Map<number, Visit[]>();
  for (const x of day.stable) visit(whole, gateOf(x.gateLine), { side: x.side, who: who(x.side, x.body), text: `${x.gateLine}，全天不變` });
  for (const v of day.variable) {
    const gates = [...new Set(v.values.map(gateOf))];
    if (gates.length === 1) visit(whole, gates[0], { side: v.side, who: who(v.side, v.body), text: `${v.values.join('→')}，閘門全天不變` });
    else for (const g of gates) visit(part, g, { side: v.side, who: who(v.side, v.body), text: v.values.filter((x) => gateOf(x) === g).join('、') });
  }
  const label = (v: Visit, note = '') => `${v.who}（${v.text}${note}）`;
  // 上色的閘門：某一面全天都有星體在這個閘門。這一面沒有星體全天停留時，是同一面的星體輪流經過。
  const gateActivations = new Map<number, string[]>();
  const turnGates = new Set<number>();
  for (const [g, src] of day.stableGates) {
    const stay = whole.get(g) ?? [];
    const labels = stay.map((v) => label(v));
    for (const side of src === 'both' ? (['personality', 'design'] as const) : [src]) {
      if (stay.some((v) => v.side === side)) continue;
      labels.push(...(part.get(g) ?? []).filter((v) => v.side === side).map((v) => label(v, '，部分時間')));
    }
    gateActivations.set(g, labels);
    if (stay.length === 0) turnGates.add(g);
  }
  // 全天都有啟動、但人格與設計輪流：顏色隨出生時間改變，圖上不上色
  const mixedGates = new Map(day.mixedGates.map((g) => [g, (part.get(g) ?? []).map((v) => label(v))]));
  // 其餘只在一天之中部分時間被啟動的閘門
  const partialGates = new Map<number, string[]>();
  for (const [g, list] of part) if (!day.stableGates.has(g) && !mixedGates.has(g)) partialGates.set(g, list.map((v) => label(v)));
  const centerNote: PersonalContext['centerNote'] = {};
  for (const id of CENTER_ORDER) {
    if (day.alwaysDefined.includes(id)) continue;
    centerNote[id] = day.neverDefined.includes(id) ? '全天都沒有定義（是否有懸掛閘門無法確定）' : '一天之中有時有定義、有時沒有，無法確定';
  }
  const channels = day.charts.map((c) => c.derivation.activeChannels.map((x) => x.id));
  const allDay = new Set(channels[0].filter((id) => channels.every((s) => s.includes(id))));
  return {
    stateLabel: '只知道日期時的狀態',
    gateActivations,
    activeChannels: allDay,
    gateSources: day.stableGates,
    centerNote,
    turnGates,
    mixedGates,
    partialGates,
    partialChannels: new Set(channels.flat().filter((id) => !allDay.has(id))),
  };
}

function DayResult({ result, selection, onSelect, reflection, onReflection, stale }: ResultProps<Extract<Result, { kind: 'day' }>>) {
  const { day, zoneText, report } = result;
  const activeGates = useMemo(() => new Set(day.stableGates.keys()), [day]);
  const centerStates = useMemo(() => {
    const s = {} as Record<CenterId, CenterState>;
    for (const id of CENTER_ORDER) s[id] = day.alwaysDefined.includes(id) ? 'defined' : 'undefined';
    return s;
  }, [day]);
  const personal = useMemo(() => dayPersonalContext(day), [day]);
  const show = (v: string | null) => v ?? '無法確定';
  const dayNote = (v: string | null) => (v ? '全天都相同' : '會隨出生時間改變');
  const cover = useMemo(() => coverFromDay(day, { birthLine: `${day.date}（不知道出生時間）・${zoneText}`, generatedAt: new Date() }), [day, zoneText]);

  return (
    <section id="result" className="section" aria-labelledby="result-h">
      <h2 id="result-h">只知道日期的結果</h2>
      <StaleNotice stale={stale} />
      <p className="chart-banner">沒有出生時間・只顯示全天都相同的結果・資料只留在這個瀏覽器</p>
      <div className="summary-grid">
        <Summary k="類型" v={show(day.type ? TYPES[day.type].name : null)} note={dayNote(day.type)} unsure={!day.type} unsureText="" />
        <Summary k="內在權威" v={show(day.authority ? AUTHORITIES[day.authority].name : null)} note={dayNote(day.authority)} unsure={!day.authority} unsureText="" />
        <Summary k="人生角色" v={show(day.profile)} note={dayNote(day.profile)} unsure={!day.profile} unsureText="" />
        <Summary k="全天不變的啟動點" v={`${day.stable.length}/26`} note={`會改變：${day.variable.map((v) => `${v.side === 'personality' ? '人格' : '設計'}${BODY_LABEL[v.body]}`).join('、') || '無'}`} unsure={false} />
      </div>
      <ResultActions />
      <p className="report-notice">{DISCLAIMER}</p>
      <dl className="facts conversion">
        <div>
          <dt>計算範圍</dt>
          <dd>
            {day.date} 當地 00:00–23:30（{zoneText}），共 {day.samples} 個時刻；UTC {utcText(day.firstUtc)} 至 {utcText(day.lastUtc)}
          </dd>
        </div>
      </dl>
      <div id="result-graph">
        <Explorer
          selection={selection}
          onSelect={onSelect}
          centerStates={centerStates}
          activeGates={activeGates}
          gateSources={day.stableGates}
          personal={personal}
          modeLabel="只知道日期・只顯示全天不變的閘門"
          graphTitle="只知道出生日期時的部分 BodyGraph"
          graphDescription={`只顯示 ${day.date} 全天都不變的閘門：${[...activeGates].sort((x, y) => x - y).join('、')}。${
            day.mixedGates.length ? `閘門 ${day.mixedGates.join('、')} 全天都有啟動，但人格與設計輪流，顏色會改變，所以沒有上色。` : ''
          }實心中心為全天都有定義；虛線中心表示沒有定義或無法確定。`}
        />
      </div>
      <ActiveElements personal={personal} selection={selection} onSelect={onSelect} dayOnly />
      <section className="section" aria-labelledby="tl-day-h">
        <h3 id="tl-day-h">這一天之中的變化</h3>
        <UncertaintyTimeline samples={daySamples(day)} markerIndex={null} caption={`${day.date} 當地 00:00–23:30 每 30 分鐘的計算結果`} />
      </section>
      <ReportView report={report} reflection={reflection} onReflection={onReflection} onSelect={onSelect} provenance={null} birthSummary={`出生資料：${day.date}（不知道出生時間）・${zoneText}`} cover={cover} stale={stale} />
      <QuestionGuide headingId="ask-in-day-h" />
    </section>
  );
}

/** 結果頂部的快捷操作：報告很長，匯出區在最底，第一次使用時不易找到。 */
function ResultActions() {
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ block: 'start' });
  return (
    <div className="result-actions">
      <button type="button" className="btn" id="jump-export" onClick={() => go('export-h')}>
        下載或複製報告
      </button>
      <button type="button" className="btn btn-quiet" onClick={() => go('report-h')}>
        閱讀個人報告
      </button>
      <button
        type="button"
        className="btn btn-quiet"
        onClick={() => {
          go('chart-form');
          document.getElementById('birth-date')?.focus({ preventScroll: true });
        }}
      >
        修改出生資料
      </button>
    </div>
  );
}

function Summary({ k, v, note, unsure, unsureText = '在時間誤差範圍內可能改變' }: { k: string; v: React.ReactNode; note: string; unsure: boolean; unsureText?: string }) {
  return (
    <div className={`summary-card${unsure ? ' is-unsure' : ''}`}>
      <p className="summary-k">{k}</p>
      <p className="summary-v">{v}</p>
      <p className="muted small">{note}</p>
      {unsure && unsureText && <p className="unsure-tag">{unsureText}</p>}
    </div>
  );
}

