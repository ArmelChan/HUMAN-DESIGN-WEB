import { useEffect, useRef, useState } from 'react';
import { BodyGraph } from './BodyGraph';
import { DetailPanel, type PersonalContext } from './DetailPanel';
import { CENTERS, getChannel, getGate } from '../data/structure';
import { CENTER_STATE_NOTES } from '../data/content/centers';
import type { CenterState } from '../lib/derive';
import type { CenterId } from '../data/structure';
import type { Selection } from '../lib/selection';
import type { GateSource } from '../lib/chart';

interface Props {
  selection: Selection;
  onSelect: (sel: Selection) => void;
  centerStates?: Record<CenterId, CenterState>;
  activeGates?: Set<number>;
  onToggleGate?: (n: number) => void;
  gateSources?: Map<number, GateSource>;
  personal?: PersonalContext;
  graphTitle: string;
  graphDescription: string;
  /** 圖上方的模式標示，例如「結構圖」「規則實驗：非個人人類圖」。 */
  modeLabel: string;
  aside?: React.ReactNode;
}

function selectionText(sel: Selection): string {
  if (!sel) return '點按圖中部位看說明';
  if (sel.kind === 'center') return CENTERS[sel.id].name;
  if (sel.kind === 'channel') return `通道 ${getChannel(sel.id)!.id}`;
  return `閘門 ${sel.n}（${getGate(sel.n)!.iChing}）`;
}

const NARROW = '(max-width: 860px)';

/**
 * 手機版的說明抽屜貼在畫面底部，會蓋住圖的下半部。選取後若選中的部位被抽屜遮住或在畫面外，
 * 把頁面捲到它位於抽屜上方可見區域的中間；放大檢視時也把它水平捲到容器中央。
 */
function revealSelected(root: HTMLElement) {
  if (typeof window.matchMedia !== 'function' || !window.matchMedia(NARROW).matches) return;
  const el = root.querySelector<SVGGraphicsElement>('.bodygraph .is-selected');
  const panel = root.querySelector<HTMLElement>('.explorer-panel');
  if (!el || !panel) return;
  const scroller = root.querySelector<HTMLElement>('.graph-scroll.is-zoomed');
  if (scroller) {
    const box = scroller.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    scroller.scrollLeft += r.left + r.width / 2 - (box.left + box.width / 2);
  }
  const r = el.getBoundingClientRect();
  const sheetTop = Math.min(panel.getBoundingClientRect().top, window.innerHeight);
  const mid = r.top + r.height / 2;
  if (mid > sheetTop - 24 || mid < 24) window.scrollBy({ top: mid - sheetTop / 2 });
}

export function Explorer({
  selection,
  onSelect,
  centerStates,
  activeGates,
  onToggleGate,
  gateSources,
  personal,
  graphTitle,
  graphDescription,
  modeLabel,
  aside,
}: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const revealPending = useRef(false);
  // 手機版的說明面板是貼在畫面底部的抽屜，可收合以看清整張圖。
  const [sheetOpen, setSheetOpen] = useState(selection !== null);
  // 手機上整張圖只有約 280px 寬，閘門數字很小；放大後可左右拖動查看。
  const [zoomed, setZoomed] = useState(false);

  // 切換選取時讓說明面板回到頂端；手機上面板在圖下方，不自動捲動，避免失去圖像參照。
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    panelRef.current?.scrollTo({ top: 0 });
    revealPending.current = selection !== null;
    setSheetOpen(true);
  }, [selection]);

  // 抽屜確實展開後才量位置。用固定影格數等待的話，較慢的手機會在抽屜仍收合時量，
  // 誤以為沒有遮住，之後選中的部位便一直被抽屜蓋着。
  // 展開後再等一個畫面：從結果頁清單點按時，revealGraph 會先在這個畫面把圖捲到頂端，必須在它之後才量。
  useEffect(() => {
    if (!revealPending.current || !sheetOpen) return;
    const raf = requestAnimationFrame(() => {
      revealPending.current = false;
      if (rootRef.current) revealSelected(rootRef.current);
    });
    return () => cancelAnimationFrame(raf);
  }, [selection, sheetOpen]);

  // 放大或縮回後，選中的部位位置會改變，重新把它帶到可見範圍。
  const zoomFirst = useRef(true);
  useEffect(() => {
    if (zoomFirst.current) {
      zoomFirst.current = false;
      return;
    }
    if (!selection) return;
    const raf = requestAnimationFrame(() => rootRef.current && revealSelected(rootRef.current));
    return () => cancelAnimationFrame(raf);
  }, [zoomed]);

  return (
    <div className="explorer" ref={rootRef}>
      <div className="explorer-graph">
        <div className="graph-head">
          <span className="mode-label">{modeLabel}</span>
          <span className="current" role="status" aria-live="polite">
            {selection ? (
              <>
                已選取：<strong>{selectionText(selection)}</strong>
              </>
            ) : (
              '未選取部位'
            )}
          </span>
          <button type="button" className="btn btn-quiet zoom-toggle" aria-pressed={zoomed} onClick={() => setZoomed((z) => !z)}>
            {zoomed ? '縮回整張圖' : '放大圖像'}
          </button>
        </div>
        <div className={`graph-scroll${zoomed ? ' is-zoomed' : ''}`} tabIndex={zoomed ? 0 : undefined} role={zoomed ? 'region' : undefined} aria-label={zoomed ? '放大的圖像，可左右拖動' : undefined}>
        <BodyGraph
          selection={selection}
          onSelect={onSelect}
          centerStates={centerStates}
          activeGates={activeGates}
          onToggleGate={onToggleGate}
          gateSources={gateSources}
          gateActivations={personal?.gateActivations}
          title={graphTitle}
          description={graphDescription}
        />
        </div>
        {zoomed && <p className="muted small zoom-hint">已放大：左右拖動可查看整張圖，點按數字可查看閘門說明。</p>}
        <Legend lab={Boolean(centerStates)} chart={Boolean(gateSources)} />
      </div>
      <div className={`explorer-panel${sheetOpen ? '' : ' is-collapsed'}`} ref={panelRef} aria-label="說明面板" role="region">
        <div className="sheet-bar">
          <span className="sheet-current">{selectionText(selection)}</span>
          <button
            type="button"
            className="btn btn-quiet sheet-toggle"
            aria-expanded={sheetOpen}
            onClick={() => setSheetOpen((v) => !v)}
          >
            {sheetOpen ? '收合說明，看完整圖像' : '展開說明'}
          </button>
        </div>
        <div className="sheet-body">
          {aside}
          <DetailPanel selection={selection} onSelect={onSelect} centerStates={centerStates} personal={personal} />
        </div>
      </div>
    </div>
  );
}

export function Legend({ lab, chart = false }: { lab: boolean; chart?: boolean }) {
  return (
    <details className="legend" open={lab}>
      <summary>圖例</summary>
      <ul>
        <li>
          <svg width="34" height="18" aria-hidden="true">
            <rect x="3" y="3" width="28" height="12" className="lg-selected" />
          </svg>
          粗框：目前選取的部位；細框與加深：與選取部位相連的中心、通道和閘門。
        </li>
        {lab ? (
          <>
            {(['defined', 'undefined', 'open'] as const).map((s) => (
              <li key={s}>
                <svg width="34" height="18" aria-hidden="true">
                  <rect x="3" y="3" width="28" height="12" className={`lg-${s}`} />
                </svg>
                {CENTER_STATE_NOTES[s].label}（{CENTER_STATE_NOTES[s].marker}）
              </li>
            ))}
            {chart ? (
              <>
                <li>
                  <svg width="34" height="18" aria-hidden="true">
                    <line x1="2" y1="9" x2="32" y2="9" className="lg-line-on" />
                  </svg>
                  深色實線：人格（出生時刻）啟動的閘門。
                </li>
                <li>
                  <svg width="34" height="18" aria-hidden="true">
                    <line x1="2" y1="9" x2="32" y2="9" className="lg-line-design" />
                  </svg>
                  紅色實線：設計（太陽回推 88°）啟動的閘門。
                </li>
                <li>
                  <svg width="34" height="18" aria-hidden="true">
                    <line x1="2" y1="9" x2="32" y2="9" className="lg-line-both-base" />
                    <line x1="2" y1="9" x2="32" y2="9" className="lg-line-both-dash" />
                  </svg>
                  紅底深色虛線：人格與設計都啟動了這個閘門。一條通道的兩半都有顏色，代表通道成立。
                </li>
              </>
            ) : (
              <li>
                <svg width="34" height="18" aria-hidden="true">
                  <line x1="2" y1="9" x2="32" y2="9" className="lg-line-on" />
                </svg>
                深色實線：被啟動的閘門那一半通道；兩半都深色，代表通道成立。
              </li>
            )}
            <li>
              <svg width="34" height="18" aria-hidden="true">
                <circle cx="17" cy="9" r="7" className="lg-gate-on" />
              </svg>
              {chart ? '深色或紅色底的數字：被啟動的閘門（紅色為設計，加紅框表示人格與設計都有）。' : '深底白字的數字：被啟動的閘門。'}
            </li>
          </>
        ) : (
          <li>
            <svg width="34" height="18" aria-hidden="true">
              <line x1="2" y1="9" x2="32" y2="9" className="lg-line" />
            </svg>
            空心連線：36 條通道的位置；結構圖不顯示任何人的啟動狀態。
          </li>
        )}
        <li>圖形比例為本站自行繪製的示意，中心與閘門的對應關係依通行資料整理。</li>
      </ul>
    </details>
  );
}
