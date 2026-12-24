import { useMemo, type KeyboardEvent } from 'react';
import { CENTERS, CENTER_ORDER, CHANNELS, GATES, getGate, type CenterId, type ChannelStructure } from '../data/structure';
import { GEOMETRY, VIEWBOX, polygonPath } from '../data/geometry';
import { channelFull, channelHalves, gateLabelPoint } from '../lib/bodygraphDraw';
import type { CenterState } from '../lib/derive';
import type { GateSource } from '../lib/chart';
import { relatedOf, type Selection } from '../lib/selection';
import { CENTER_STATE_NOTES } from '../data/content/centers';
import { SOURCE_INFO } from './Common';

interface Props {
  selection: Selection;
  onSelect: (sel: Selection) => void;
  /** 規則實驗室才會傳入；未傳入時圖上只顯示結構，不顯示任何定義狀態。 */
  centerStates?: Record<CenterId, CenterState>;
  activeGates?: Set<number>;
  /** 傳入時，點閘門會切換啟動狀態，而不是選取。 */
  onToggleGate?: (n: number) => void;
  /** 個人排圖時傳入：每個啟動閘門來自人格、設計或兩者。 */
  gateSources?: Map<number, GateSource>;
  /** 個人排圖時傳入：每個啟動閘門由哪些啟動點啟動，用於滑鼠停留提示與鍵盤名稱。 */
  gateActivations?: Map<number, string[]>;
  title: string;
  description: string;
}

/** 閘門的提示文字。個人排圖中，上色的閘門說明顏色與啟動點；未上色的標明未啟動，避免誤會。 */
function gateHint(n: number, on: boolean, src: GateSource | undefined, activations: string[] | undefined, personal: boolean): string {
  const base = `閘門 ${n}（${getGate(n)!.iChing}）`;
  if (!personal) return base;
  if (!on || !src) return `${base}：圖中未上色`;
  return `${base}：${SOURCE_INFO[src].colour}（${SOURCE_INFO[src].label}）${activations?.length ? `，由 ${activations.join('、')} 啟動` : ''}`;
}

function onActivate(handler: () => void) {
  return (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handler();
    }
  };
}

export function BodyGraph({ selection, onSelect, centerStates, activeGates, onToggleGate, gateSources, gateActivations, title, description }: Props) {
  const related = useMemo(() => relatedOf(selection), [selection]);
  const hasSelection = selection !== null;
  const labMode = Boolean(centerStates);

  const isChannelRelated = (c: ChannelStructure) =>
    related.channels.has(c.id) || (selection?.kind !== 'channel' && c.gates.some((g) => related.gates.has(g)));

  return (
    <svg
      className={`bodygraph${labMode ? ' is-lab' : ''}`}
      viewBox={`0 0 ${VIEWBOX.width} ${VIEWBOX.height}`}
      role="group"
      aria-labelledby="bg-title bg-desc"
    >
      <title id="bg-title">{title}</title>
      <desc id="bg-desc">{description}</desc>

      <g className="bg-channels">
        {CHANNELS.map((c) => {
          const [h0, h1] = channelHalves(c);
          const isSel = selection?.kind === 'channel' && selection.id === c.id;
          const rel = isChannelRelated(c);
          const dim = hasSelection && !rel;
          const on0 = activeGates?.has(c.gates[0]);
          const on1 = activeGates?.has(c.gates[1]);
          return (
            <g
              key={c.id}
              className={`bg-channel${isSel ? ' is-selected' : ''}${rel ? ' is-related' : ''}${dim ? ' is-dim' : ''}`}
            >
              <path className="ch-tube" d={channelFull(c)} />
              {[
                [h0, on0, c.gates[0]],
                [h1, on1, c.gates[1]],
              ].map(([d, on, g]) => {
                const src = on ? gateSources?.get(g as number) : undefined;
                return (
                  <g key={g as number}>
                    <path className={`ch-half${on ? ' is-on' : ''}${src ? ` src-${src}` : ''}`} d={d as string} />
                    {src === 'both' && <path className="ch-half-both" d={d as string} />}
                  </g>
                );
              })}
              <path
                className="ch-hit"
                d={channelFull(c)}
                onClick={() => onSelect({ kind: 'channel', id: c.id })}
              >
                <title>{`通道 ${c.id}（${c.english}）`}</title>
              </path>
            </g>
          );
        })}
      </g>

      <g className="bg-centers">
        {CENTER_ORDER.map((id) => {
          const shape = GEOMETRY[id];
          const center = CENTERS[id];
          const state = centerStates?.[id];
          const isSel = selection?.kind === 'center' && selection.id === id;
          const rel = related.centers.has(id);
          const dim = hasSelection && !rel;
          const stateText = state ? `，${CENTER_STATE_NOTES[state].label}` : '';
          const labelPos = shape.label;
          return (
            <g
              key={id}
              className={`bg-center state-${state ?? 'neutral'}${isSel ? ' is-selected' : ''}${rel ? ' is-related' : ''}${dim ? ' is-dim' : ''}`}
              role="button"
              tabIndex={0}
              aria-pressed={isSel}
              aria-label={`${center.name}${stateText}`}
              onClick={() => onSelect({ kind: 'center', id })}
              onKeyDown={onActivate(() => onSelect({ kind: 'center', id }))}
            >
              <polygon className="center-ring" points={polygonPath(shape.points)} />
              <polygon className="center-shape" points={polygonPath(shape.points)} />
              <text className="center-label" x={labelPos.x} y={labelPos.y} aria-hidden="true">
                {center.shortName}
              </text>
            </g>
          );
        })}
      </g>

      <g className="bg-gates">
        {GATES.map((gate) => {
          const pt = gateLabelPoint[gate.number];
          const on = activeGates?.has(gate.number);
          const isSel = selection?.kind === 'gate' && selection.n === gate.number;
          const rel = related.gates.has(gate.number);
          const handler = onToggleGate
            ? () => onToggleGate(gate.number)
            : () => onSelect({ kind: 'gate', n: gate.number });
          const src = on ? gateSources?.get(gate.number) : undefined;
          const hint = onToggleGate
            ? `${on ? '關閉' : '啟動'}閘門 ${gate.number}（${getGate(gate.number)!.iChing}）`
            : gateHint(gate.number, Boolean(on), src, gateActivations?.get(gate.number), Boolean(gateSources));
          // 個人排圖中上色的閘門可用鍵盤選取；其餘閘門可從說明面板的按鈕選取，避免 Tab 鍵要經過 64 個數字。
          const focusable = Boolean(src) && !onToggleGate;
          return (
            <g
              key={gate.number}
              className={`bg-gate${on ? ' is-on' : ''}${src ? ` src-${src}` : ''}${isSel ? ' is-selected' : ''}${rel ? ' is-related' : ''}${centerStates?.[gate.center] === 'defined' ? ' in-defined' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                handler();
              }}
              {...(focusable
                ? { role: 'button', tabIndex: 0, 'aria-pressed': isSel, 'aria-label': hint, onKeyDown: onActivate(handler) }
                : {})}
            >
              <circle className="gate-dot" cx={pt.x} cy={pt.y} r={7} />
              <text className="gate-num" x={pt.x} y={pt.y} aria-hidden="true">
                {gate.number}
              </text>
              <title>{hint}</title>
            </g>
          );
        })}
      </g>
    </svg>
  );
}
