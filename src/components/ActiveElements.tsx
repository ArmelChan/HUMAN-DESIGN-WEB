// 排圖結果的「你的通道與閘門」：把圖上上色的部分整理成清單。
// 點按任何一項，會在同一頁的圖像與說明面板顯示，不會離開結果頁。
// 這裡只列出計算得出的結構資料；通道與閘門的含義尚未收錄，不以推測補上。
import { CENTERS, CHANNELS, channelCenters, getGate } from '../data/structure';
import type { GateSource } from '../lib/chart';
import type { Selection } from '../lib/selection';
import { SOURCE_INFO, SourceSwatch } from './Common';
import { gateStateText, type PersonalContext } from './DetailPanel';

interface Props {
  /** 與說明面板相同的個人資料：成立的通道、上色的閘門與顏色來源、每個閘門由哪些啟動點啟動。 */
  personal: PersonalContext;
  selection: Selection;
  onSelect: (sel: Selection) => void;
  /** 只知道日期：標題與說明改為「全天」，並註明一天之中只部分時間成立的通道數目。 */
  dayOnly?: boolean;
}

const SOURCE_ORDER: GateSource[] = ['personality', 'design', 'both'];

/** 即時捲動，不使用頁面設定的平滑捲動動畫。 */
export function scrollInstantly(scroll: () => void) {
  const root = document.documentElement;
  const prev = root.style.scrollBehavior;
  root.style.scrollBehavior = 'auto';
  scroll();
  root.style.scrollBehavior = prev;
}

/**
 * 選取後把結果頁的圖像捲到可見範圍。等說明面板換上新內容、版面穩定後的下一個畫面才捲動，
 * 否則面板高度改變會令瀏覽器再調整捲動位置。手機版之後還要由 Explorer 量度位置、把選中的部位
 * 對準說明抽屜上方，所以這裡即時捲動；桌面版沿用頁面的平滑捲動。
 */
export function revealGraph() {
  requestAnimationFrame(() => {
    const graph = document.getElementById('result-graph');
    if (!graph) return;
    const top = graph.getBoundingClientRect().top;
    if (top >= 0 && top <= window.innerHeight * 0.4) return;
    const narrow = typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 860px)').matches;
    if (narrow) scrollInstantly(() => graph.scrollIntoView({ block: 'start' }));
    else graph.scrollIntoView({ block: 'start' });
  });
}

export function ActiveElements({ personal, selection, onSelect, dayOnly = false }: Props) {
  const channels = CHANNELS.filter((c) => personal.activeChannels.has(c.id));
  const gateSources = personal.gateSources ?? new Map<number, GateSource>();
  const groups = SOURCE_ORDER.map((src) => ({
    src,
    gates: [...gateSources]
      .filter(([, s]) => s === src)
      .map(([g]) => g)
      .sort((a, b) => a - b),
  })).filter((g) => g.gates.length > 0);
  // 只知道日期：全天都有啟動、但人格與設計輪流的閘門，圖上不上色
  const mixed = [...(personal.mixedGates?.keys() ?? [])].sort((a, b) => a - b);
  const partialChannels = personal.partialChannels?.size ?? 0;
  const pick = (sel: Selection) => {
    onSelect(sel);
    revealGraph();
  };
  const gateSelected = (n: number) => selection?.kind === 'gate' && selection.n === n;
  const gatePill = (g: number) => (
    <button key={g} type="button" className="pill gate-pill" aria-pressed={gateSelected(g)} title={gateStateText(g, personal)} onClick={() => pick({ kind: 'gate', n: g })}>
      {g}（{getGate(g)!.iChing}）
    </button>
  );

  return (
    <section className="section active-elements" aria-labelledby="active-h">
      <h3 id="active-h">{dayOnly ? '全天都成立的通道與閘門' : '你的通道與閘門'}</h3>
      <p className="muted">
        {dayOnly ? '只列出這一天每個取樣時刻都相同的部分。' : '依本工具採用的規則整理圖上上色的部分。'}
        點按任何一項，上方的圖像與說明面板會顯示它。通道中文名稱為網站暫譯；各通道與閘門的含義尚未收錄，本站不以推測補上。
      </p>

      <h4 id="active-ch-h">
        {dayOnly ? '全天都成立的通道' : '成立的通道'}（{channels.length} 條）
      </h4>
      {channels.length === 0 ? (
        <p className="active-empty">
          {dayOnly
            ? '這一天之中沒有任何通道全天都成立。'
            : '依本工具採用的規則，你的圖中沒有成立的通道：每條通道都至少有一端沒有被啟動。'}
        </p>
      ) : (
        <ul className="active-channels" aria-labelledby="active-ch-h">
          {channels.map((c) => {
            const [a, b] = channelCenters(c);
            const selected = selection?.kind === 'channel' && selection.id === c.id;
            return (
              <li key={c.id} className={`active-channel${selected ? ' is-selected' : ''}`}>
                <button type="button" className="active-channel-main" aria-pressed={selected} onClick={() => pick({ kind: 'channel', id: c.id })}>
                  <span className="active-channel-id">{c.id}</span>
                  <span className="active-channel-name">「{c.provisionalName}」</span>
                  <span className="en">Channel of {c.english}</span>
                </button>
                <p className="active-channel-centers">
                  兩端中心：{CENTERS[a].name}、{CENTERS[b].name}
                </p>
                <ul className="active-ends">
                  {c.gates.map((g) => {
                    const src = gateSources.get(g);
                    return (
                      <li key={g}>
                        <button type="button" className="pill gate-pill" aria-pressed={gateSelected(g)} onClick={() => pick({ kind: 'gate', n: g })}>
                          {src && <SourceSwatch source={src} />}
                          閘門 {g}（{getGate(g)!.iChing}）
                        </button>
                        <span className="active-by">{gateStateText(g, personal)}</span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
      {dayOnly && partialChannels > 0 && (
        <p className="muted small">另有 {partialChannels} 條通道只在一天之中部分時間成立，無法確定，所以沒有列出。</p>
      )}

      <h4 id="active-gates-h">
        {dayOnly ? '全天都有啟動的閘門' : '上色的閘門'}（{gateSources.size + mixed.length} 個）
      </h4>
      <p className="muted small">
        {dayOnly
          ? '顏色表示啟動這個閘門的時刻；只有顏色全天不變的閘門才會在圖上上色。一條通道要兩端閘門全天都有啟動，才算全天成立。'
          : '顏色表示啟動這個閘門的時刻。沒有組成通道的閘門也會上色；一條通道要兩端閘門都上色才成立。'}
      </p>
      {groups.map(({ src, gates }) => (
        <div key={src} className="gate-group">
          <p className="gate-group-title" id={`active-src-${src}`}>
            <SourceSwatch source={src} />
            <span>
              <strong>{SOURCE_INFO[src].colour}</strong>・{SOURCE_INFO[src].meaning}（{gates.length} 個）
            </span>
          </p>
          <div className="pill-row" role="group" aria-labelledby={`active-src-${src}`}>
            {gates.map(gatePill)}
          </div>
        </div>
      ))}
      {mixed.length > 0 && (
        <div className="gate-group">
          <p className="gate-group-title" id="active-src-mixed">
            <span>
              <strong>沒有上色</strong>・全天都有啟動，但一天之中由人格與設計輪流啟動，顏色隨出生時間改變（{mixed.length} 個）
            </span>
          </p>
          <div className="pill-row" role="group" aria-labelledby="active-src-mixed">
            {mixed.map(gatePill)}
          </div>
        </div>
      )}
    </section>
  );
}
