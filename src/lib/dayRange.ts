// 只知道出生日期時：在當地 00:00–23:30 每 30 分鐘取樣，只保留全天都不變的結果。
// 不以任何單一時刻（例如中午）代表出生時間。

import { CENTER_ORDER, type CenterId } from '../data/structure';
import { BODY_ORDER, type BodyId } from './ephemeris';
import { computeChart, type Chart } from './chart';
import { localToUtc } from './timezone';
import type { AuthorityId, DefinitionKind, TypeId } from './derive';

export interface DayRangeResult {
  date: string;
  zone: string;
  samples: number;
  /** 取樣涵蓋的 UTC 範圍。 */
  firstUtc: Date;
  lastUtc: Date;
  type: TypeId | null;
  authority: AuthorityId | null;
  profile: string | null;
  definition: DefinitionKind | null;
  /** 全天每個取樣點都有定義的中心。 */
  alwaysDefined: CenterId[];
  /** 全天每個取樣點都沒有定義的中心。 */
  neverDefined: CenterId[];
  stable: { side: 'personality' | 'design'; body: BodyId; gateLine: string }[];
  variable: { side: 'personality' | 'design'; body: BodyId; values: string[] }[];
  /**
   * 全天都被啟動、而且顏色全天不變的閘門，供圖上顯示。每個取樣時刻都有人格的星體落在這個閘門，
   * 就全天是人格（設計同理，兩者都是則為兩者）。爻可以改變，星體也可以不同：例如太陽一天約走 1°，
   * 常在同一閘門內換爻；月亮離開閘門時，可能剛好有另一顆人格星體已在這個閘門。
   */
  stableGates: Map<number, 'personality' | 'design' | 'both'>;
  /**
   * 全天每個取樣時刻都被啟動，但一天之中由人格與設計輪流啟動的閘門：
   * 閘門全天都有啟動，顏色卻隨出生時間改變，所以圖上不上色。
   */
  mixedGates: number[];
  charts: Chart[];
  /** 與 charts 對應的當地時間標籤。夏令時間結束時重複的時刻標示第一次、第二次。 */
  labels: string[];
}

export function computeDayRange(date: string, zone: string, offsetMinutes?: number): DayRangeResult {
  const [year, month, day] = date.split('-').map(Number);
  const charts: Chart[] = [];
  const labels: string[] = [];
  for (let m = 0; m < 24 * 60; m += 30) {
    const local = { year, month, day, hour: Math.floor(m / 60), minute: m % 60 };
    const hhmm = `${String(local.hour).padStart(2, '0')}:${String(local.minute).padStart(2, '0')}`;
    if (offsetMinutes !== undefined) {
      const wall = Date.UTC(year, month - 1, day, local.hour, local.minute);
      charts.push(computeChart(new Date(wall - offsetMinutes * 60000)));
      labels.push(hhmm);
      continue;
    }
    const conv = localToUtc(local, zone);
    if (conv.kind === 'ok') {
      charts.push(computeChart(conv.utc));
      labels.push(hhmm);
    } else if (conv.kind === 'ambiguous')
      conv.options.forEach((o, i) => {
        charts.push(computeChart(o.utc));
        labels.push(`${hhmm}（第${i === 0 ? '一' : '二'}次）`);
      });
    else if (conv.kind === 'invalid') throw new Error(conv.reason);
    // nonexistent：夏令時間跳過的時段沒有對應時刻，略過。
  }
  if (charts.length === 0) throw new Error('這一天在該時區沒有可計算的時刻');

  const one = <T,>(f: (c: Chart) => T): T | null => {
    const set = new Set(charts.map((c) => JSON.stringify(f(c))));
    return set.size === 1 ? (JSON.parse([...set][0]) as T) : null;
  };

  const stable: DayRangeResult['stable'] = [];
  const variable: DayRangeResult['variable'] = [];
  for (const side of ['personality', 'design'] as const) {
    for (const body of BODY_ORDER) {
      const values = [...new Set(charts.map((c) => {
        const a = c[side].find((x) => x.body === body)!;
        return `${a.gate}.${a.line}`;
      }))];
      if (values.length === 1) stable.push({ side, body, gateLine: values[0] });
      else variable.push({ side, body, values });
    }
  }

  // 閘門層級：逐個取樣時刻看這個閘門有沒有人格或設計的星體，不要求是同一顆星體、同一條爻。
  const stableGates = new Map<number, 'personality' | 'design' | 'both'>();
  const mixedGates: number[] = [];
  const gatesOf = (c: Chart, side: 'personality' | 'design') => new Set(c[side].map((x) => x.gate));
  const sides = charts.map((c) => ({ personality: gatesOf(c, 'personality'), design: gatesOf(c, 'design') }));
  for (let gate = 1; gate <= 64; gate++) {
    const p = sides.every((s) => s.personality.has(gate));
    const d = sides.every((s) => s.design.has(gate));
    if (p || d) stableGates.set(gate, p && d ? 'both' : p ? 'personality' : 'design');
    else if (sides.every((s) => s.personality.has(gate) || s.design.has(gate))) mixedGates.push(gate);
  }

  const sorted = [...charts].sort((a, b) => a.birthUtc.getTime() - b.birthUtc.getTime());
  return {
    date,
    zone,
    samples: charts.length,
    firstUtc: sorted[0].birthUtc,
    lastUtc: sorted[sorted.length - 1].birthUtc,
    type: one((c) => c.derivation.type),
    authority: one((c) => c.derivation.authority),
    profile: one((c) => `${c.profile.conscious}/${c.profile.unconscious}`),
    definition: one((c) => c.derivation.definition),
    alwaysDefined: CENTER_ORDER.filter((id) => charts.every((c) => c.derivation.centerStates[id] === 'defined')),
    neverDefined: CENTER_ORDER.filter((id) => charts.every((c) => c.derivation.centerStates[id] !== 'defined')),
    stable,
    variable,
    stableGates,
    mixedGates,
    charts,
    labels,
  };
}
