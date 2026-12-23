// 首次產生報告前的同意畫面。條款可以在勾選前完整閱讀；所有選項預設不勾選；
// 條款接受、本機保存、AI 外傳、行銷四項分開，不提供「全部同意」。

import { TERMS_META, TERMS_SECTIONS } from '../data/legal/terms';
import { DISCLAIMER } from '../data/disclaimer';
import { TERMS_VERSION, type ConsentRecord } from '../lib/consent';

interface Props {
  /** 已接受的紀錄（這次瀏覽期間，或勾選保存時從本機讀回）。 */
  record: ConsentRecord | null;
  /** 有舊版本的接受紀錄時顯示更新提示。 */
  outdatedVersion: string | null;
  termsChecked: boolean;
  onTermsChecked: (v: boolean) => void;
  localSave: boolean;
  onLocalSave: (v: boolean) => void;
  /** 按下「產生」但未勾選條款時的提示，顯示在勾選框下方。 */
  termsError?: string;
}

export function ConsentPanel({ record, outdatedVersion, termsChecked, onTermsChecked, localSave, onLocalSave, termsError }: Props) {
  const accepted = record?.termsVersion === TERMS_VERSION;
  return (
    <section className="consent" aria-labelledby="consent-h">
      <h2 id="consent-h">產生報告前請先閱讀及同意</h2>
      <p className="consent-notice">{DISCLAIMER}</p>

      {outdatedVersion && !accepted && (
        <p className="form-notice" role="status">
          使用條款已更新（{outdatedVersion} → {TERMS_VERSION}），請閱讀新版本後重新勾選同意。
        </p>
      )}

      <details className="more terms-full">
        <summary>閱讀完整使用條款</summary>
        <p className="muted small terms-status">
          版本 {TERMS_META.version}・{TERMS_META.status}
        </p>
        {TERMS_SECTIONS.map((s) => (
          <div key={s.id}>
            <h3>{s.title}</h3>
            {s.paragraphs.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
        ))}
        <p>
          另見<a href="#/terms">使用條款頁</a>、<a href="#/privacy">私隱聲明</a>與<a href="#/copyright">版權與使用指引</a>。
        </p>
      </details>

      <fieldset className="consent-choices">
        <legend>請逐項選擇</legend>
        {accepted ? (
          <p className="consent-done">
            你已於 {new Date(record!.acceptedAt).toLocaleString('zh-HK', { hour12: false })} 接受使用條款（版本 {record!.termsVersion}）。這個紀錄只保存在你的瀏覽器，換了裝置或瀏覽器需要再勾選一次。
          </p>
        ) : (
          <>
            <label className={`check-line${termsError ? ' is-invalid' : ''}`}>
              <input
                id="consent-terms"
                type="checkbox"
                checked={termsChecked}
                onChange={(e) => onTermsChecked(e.target.checked)}
                aria-invalid={termsError ? true : undefined}
                aria-describedby={termsError ? 'consent-terms-error' : undefined}
              />
              <span>
                <strong>必要：</strong>我已閱讀並同意使用條款。
              </span>
            </label>
            {termsError && (
              <span className="field-error" id="consent-terms-error">
                {termsError}
              </span>
            )}
          </>
        )}
        <label className="check-line">
          <input id="consent-local" type="checkbox" checked={localSave} onChange={(e) => onLocalSave(e.target.checked)} />
          <span>
            <strong>可選：</strong>在這部裝置保存我的出生資料、反思筆記與條款接受紀錄，下次打開不用重新輸入。不勾選的話，關閉頁面後就不保留；之後取消勾選，會立即刪除已保存的資料。
          </span>
        </label>
        <p className="consent-static">
          <strong>AI 處理：</strong>本站沒有 AI 功能，不會把你的資料傳送給 AI 或任何第三方，所以不需要這項同意。
        </p>
        <p className="consent-static">
          <strong>推廣訊息：</strong>本站不收集聯絡方式，也不會寄送推廣訊息，所以沒有這項同意。
        </p>
      </fieldset>
    </section>
  );
}
