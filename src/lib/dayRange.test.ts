import { describe, expect, it } from 'vitest';
import { computeDayRange } from './dayRange';
import { BODY_ORDER } from './ephemeris';

type Day = ReturnType<typeof computeDayRange>;

/**
 * 依取樣結果獨立計算閘門層級的結果：每個取樣時刻都有人格的星體落在閘門（星體可以不同、爻可以改變），
 * 就全天是人格；設計同理。全天每個時刻都有啟動、但兩面都不是全天都有的，是人格與設計輪流。
 */
function expectedGates(day: Day) {
  const stable = new Map<number, 'personality' | 'design' | 'both'>();
  const mixed: number[] = [];
  for (let g = 1; g <= 64; g++) {
    const p = day.charts.every((c) => c.personality.some((x) => x.gate === g));
    const d = day.charts.every((c) => c.design.some((x) => x.gate === g));
    if (p && d) stable.set(g, 'both');
    else if (p) stable.set(g, 'personality');
    else if (d) stable.set(g, 'design');
    else if (day.charts.every((c) => [...c.personality, ...c.design].some((x) => x.gate === g))) mixed.push(g);
  }
  return { stable, mixed };
}

const sorted = (m: Map<number, string>) => [...m].sort((a, b) => a[0] - b[0]);
const allDayChannels = (day: Day) => {
  const perSample = day.charts.map((c) => new Set(c.derivation.activeChannels.map((x) => x.id)));
  return [...perSample[0]].filter((id) => perSample.every((s) => s.has(id)));
};
/** 全天停留在閘門 g 的星體（爻可以改變）。 */
const holders = (day: Day, g: number) =>
  (['personality', 'design'] as const).flatMap((side) =>
    BODY_ORDER.filter((b) => day.charts.every((c) => c[side].find((x) => x.body === b)!.gate === g)).map((b) => `${side}:${b}`),
  );

// 例子都以香港時間計算，由逐日檢查 2,000 個日期找出
const DATES = ['1975-08-15', '1985-11-20', '1990-05-05', '2000-01-01', '1926-10-07', '1928-06-12', '1943-10-31'];

describe('只知道日期：全天都有啟動的閘門', () => {
  it('星體全天都在同一閘門、只有爻改變時，這個閘門仍算全天啟動', () => {
    const day = computeDayRange('2000-01-01', 'Asia/Hong_Kong');
    const sun = day.variable.find((v) => v.side === 'personality' && v.body === 'sun')!;
    // 前提：這一天人格太陽只換爻、不換閘門
    expect(sun).toBeDefined();
    expect(new Set(sun.values.map((x) => x.split('.')[0])).size).toBe(1);
    expect(day.stableGates.get(Number(sun.values[0].split('.')[0]))).toMatch(/personality|both/);
  });

  it('圖上的閘門與顏色、以及人格與設計輪流的閘門，等於逐個取樣時刻獨立計算的結果', () => {
    for (const date of DATES) {
      const day = computeDayRange(date, 'Asia/Hong_Kong');
      const want = expectedGates(day);
      expect(sorted(day.stableGates), date).toEqual(sorted(want.stable));
      expect(day.mixedGates, date).toEqual(want.mixed);
    }
  });

  it('全天都成立的通道，兩端閘門都全天有啟動：上色，或標示為人格與設計輪流', () => {
    for (const date of DATES) {
      const day = computeDayRange(date, 'Asia/Hong_Kong');
      const ids = allDayChannels(day);
      expect(ids.length, date).toBeGreaterThan(0);
      for (const id of ids)
        for (const g of id.split('-').map(Number)) expect(day.stableGates.has(g) || day.mixedGates.includes(g), `${date} 通道 ${id} 的閘門 ${g}`).toBe(true);
    }
  });

  it('同一面的星體輪流經過：沒有星體全天停留，閘門仍全天上色（1926-10-07 閘門 32）', () => {
    const day = computeDayRange('1926-10-07', 'Asia/Hong_Kong');
    expect(holders(day, 32)).toEqual([]);
    expect(day.stableGates.get(32)).toBe('personality');
    expect(allDayChannels(day)).toContain('32-54');
  });

  it('人格與設計輪流：閘門全天都有啟動但不上色，通道仍全天成立（1928-06-12 閘門 36）', () => {
    const day = computeDayRange('1928-06-12', 'Asia/Hong_Kong');
    expect(day.stableGates.has(36)).toBe(false);
    expect(day.mixedGates).toContain(36);
    expect(day.charts.some((c) => c.personality.some((x) => x.gate === 36))).toBe(true);
    expect(day.charts.some((c) => c.design.some((x) => x.gate === 36))).toBe(true);
    expect(allDayChannels(day)).toContain('35-36');
  });

  it('一面有星體全天停留、另一面輪流：兩面都全天都有，顏色為兩者（1943-10-31 閘門 4）', () => {
    const day = computeDayRange('1943-10-31', 'Asia/Hong_Kong');
    expect(holders(day, 4)).toEqual(['personality:jupiter']);
    expect(day.stableGates.get(4)).toBe('both');
  });

  it('只在部分時間有啟動的閘門，既不上色也不算輪流', () => {
    const day = computeDayRange('2000-01-01', 'Asia/Hong_Kong');
    const moon = day.variable.find((v) => v.side === 'personality' && v.body === 'moon')!;
    const moonGates = [...new Set(moon.values.map((x) => Number(x.split('.')[0])))];
    expect(moonGates.length).toBeGreaterThan(1);
    const partial = moonGates.filter((g) => !day.charts.every((c) => [...c.personality, ...c.design].some((x) => x.gate === g)));
    expect(partial.length).toBeGreaterThan(0);
    for (const g of partial) {
      expect(day.stableGates.has(g)).toBe(false);
      expect(day.mixedGates).not.toContain(g);
    }
  });

  it('「全天不變的啟動點」仍以閘門與爻都不變為準', () => {
    const day = computeDayRange('2000-01-01', 'Asia/Hong_Kong');
    expect(day.stable.length + day.variable.length).toBe(26);
    for (const s of day.stable) {
      const lines = new Set(day.charts.map((c) => { const a = c[s.side].find((x) => x.body === s.body)!; return `${a.gate}.${a.line}`; }));
      expect(lines.size).toBe(1);
    }
  });
});
