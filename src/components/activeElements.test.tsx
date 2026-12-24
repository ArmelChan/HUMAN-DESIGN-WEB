import { renderToStaticMarkup } from 'react-dom/server';
import { computeChart } from '../lib/chart';
import { computeDayRange } from '../lib/dayRange';
import { CHANNELS } from '../data/structure';
import { ActiveElements } from './ActiveElements';
import { BodyGraph } from './BodyGraph';
import { DetailPanel, type PersonalContext } from './DetailPanel';
import { dayPersonalContext } from '../pages/Chart';

const chart = computeChart(new Date('1990-05-05T03:20:00Z'));
const activeChannels = new Set(chart.derivation.activeChannels.map((c) => c.id));
const gateActivations = new Map<number, string[]>();
for (const side of ['personality', 'design'] as const) {
  for (const x of chart[side]) gateActivations.set(x.gate, [...(gateActivations.get(x.gate) ?? []), `${side}-${x.body}（${x.gate}.${x.line}）`]);
}
const base: PersonalContext = { stateLabel: '你的圖中的狀態', gateActivations, activeChannels, gateSources: chart.gateSources };
const count = (html: string, re: RegExp) => (html.match(re) || []).length;
/** 通道卡片中某一端閘門的說明文字。 */
const endText = (html: string, g: number) => html.match(new RegExp(`閘門 ${g}（[^<]+</button><span class="active-by">([^<]+)<`))?.[1] ?? '';

describe('結果頁「你的通道與閘門」', () => {
  const html = renderToStaticMarkup(<ActiveElements personal={base} selection={null} onSelect={() => {}} />);

  it('每條成立的通道一張卡，順序依通道表，並列出兩端中心與閘門', () => {
    expect(activeChannels.size).toBeGreaterThan(0);
    expect(count(html, /class="active-channel"/g)).toBe(activeChannels.size);
    const ids = [...html.matchAll(/class="active-channel-id">([\d-]+)</g)].map((m) => m[1]);
    expect(ids).toEqual(CHANNELS.filter((c) => activeChannels.has(c.id)).map((c) => c.id));
    expect(count(html, /兩端中心：/g)).toBe(activeChannels.size);
    for (const id of ids) for (const g of id.split('-')) expect(html).toContain(`閘門 ${g}（`);
  });

  it('上色的閘門按顏色分組，總數等於圖上上色的閘門', () => {
    const groups = html.slice(html.indexOf('id="active-gates-h"'));
    expect(count(groups, /class="pill gate-pill"/g)).toBe(chart.gateSources.size);
    for (const src of new Set(chart.gateSources.values())) expect(groups).toContain(`id="active-src-${src}"`);
  });

  it('寫明名稱是暫譯、含義尚未收錄，不以推測補上', () => {
    expect(html).toContain('網站暫譯');
    expect(html).toContain('含義尚未收錄');
  });

  it('沒有成立的通道時，說明原因而不是留空', () => {
    const empty = renderToStaticMarkup(<ActiveElements personal={{ ...base, activeChannels: new Set() }} selection={null} onSelect={() => {}} />);
    expect(empty).toContain('沒有成立的通道');
    expect(count(empty, /class="active-channel"/g)).toBe(0);
  });

  it('每個通道端點寫明由哪個啟動點啟動', () => {
    for (const id of activeChannels) for (const g of id.split('-').map(Number)) expect(endText(html, g)).toMatch(/^由 .+ 啟動$/);
  });
});

describe('只知道日期：全天都成立的通道與閘門', () => {
  const render = (date: string) => {
    const day = computeDayRange(date, 'Asia/Hong_Kong');
    const ctx = dayPersonalContext(day);
    return { day, ctx, html: renderToStaticMarkup(<ActiveElements personal={ctx} selection={null} onSelect={() => {}} dayOnly />) };
  };

  it('標題改為全天，並註明只部分時間成立的通道數', () => {
    const { ctx, html } = render('2000-01-01');
    expect(html).toContain('全天都成立的通道與閘門');
    expect(ctx.partialChannels!.size).toBeGreaterThan(0);
    expect(html).toContain(`另有 ${ctx.partialChannels!.size} 條通道只在一天之中部分時間成立`);
    expect(count(html, /class="active-channel"/g)).toBe(ctx.activeChannels.size);
  });

  it('人格與設計輪流的閘門：通道端點與另列的分組都寫明全天都有啟動、圖上沒有上色（1928-06-12 閘門 36）', () => {
    const { day, html } = render('1928-06-12');
    expect(html).toContain('class="active-channel-id">35-36<');
    expect(endText(html, 36)).toMatch(/^全天都有啟動：一天之中由 人格月亮（36\.\d(、36\.\d)*）、設計太陽（36\.\d） 輪流啟動。人格與設計輪流，顏色隨出生時間改變，所以圖上沒有上色$/);
    const mixedGroup = html.slice(html.indexOf('id="active-src-mixed"'));
    expect(mixedGroup).toContain('36（');
    expect(html).toContain(`全天都有啟動的閘門（${day.stableGates.size + day.mixedGates.length} 個）`);
  });

  it('同一面的星體輪流經過：寫明輪流、合起來全天都有啟動（1926-10-07 閘門 32）', () => {
    const { html } = render('1926-10-07');
    expect(endText(html, 32)).toMatch(/^一天之中由 人格.+（32\.\d.*，部分時間）.*輪流啟動，合起來全天都有啟動$/);
  });

  it('沒有人格與設計輪流的閘門時，不顯示「沒有上色」分組', () => {
    const { day, html } = render('2000-01-01');
    expect(day.mixedGates).toEqual([]);
    expect(html).not.toContain('active-src-mixed');
  });
});

describe('BodyGraph：上色閘門的鍵盤操作與提示', () => {
  const personal = renderToStaticMarkup(
    <BodyGraph
      selection={null}
      onSelect={() => {}}
      centerStates={chart.derivation.centerStates}
      activeGates={new Set(chart.gateSources.keys())}
      gateSources={chart.gateSources}
      gateActivations={gateActivations}
      title="t"
      description="d"
    />,
  );
  // 「bg-gate」之後必須是空白或引號，避免配到外層的 bg-gates 群組
  const gates = [...personal.matchAll(/<g class="bg-gate((?: [^"]*)?)"([^>]*)>.*?<title>([^<]*)<\/title><\/g>/g)].map((m) => ({ cls: m[1], attrs: m[2], title: m[3] }));

  it('個人排圖：只有上色的閘門可用鍵盤選取，名稱包含顏色與啟動點', () => {
    expect(gates).toHaveLength(64);
    for (const g of gates) {
      const on = g.cls.includes('is-on');
      expect(g.attrs.includes('tabindex="0"')).toBe(on);
      expect(g.attrs.includes('role="button"')).toBe(on);
      if (on) expect(g.title).toMatch(/：(深色|紅色|紅底深色虛線)（.+），由 .+ 啟動$/);
      else expect(g.title).toMatch(/：圖中未上色$/);
    }
  });

  it('結構圖（沒有個人資料）：閘門不加入 Tab 順序，提示維持原樣', () => {
    const plain = renderToStaticMarkup(<BodyGraph selection={null} onSelect={() => {}} title="t" description="d" />);
    expect(plain).not.toMatch(/<g class="bg-gate(?: [^"]*)?"[^>]*tabindex/);
    expect(plain).toContain('<title>閘門 13（同人）</title>');
  });

  it('規則實驗：閘門提示仍是啟動或關閉', () => {
    const lab = renderToStaticMarkup(
      <BodyGraph selection={null} onSelect={() => {}} centerStates={chart.derivation.centerStates} activeGates={new Set([13])} onToggleGate={() => {}} title="t" description="d" />,
    );
    expect(lab).toContain('<title>關閉閘門 13（同人）</title>');
    expect(lab).not.toMatch(/<g class="bg-gate(?: [^"]*)?"[^>]*tabindex/);
  });
});

describe('說明面板：顏色意思與「未啟動」不誤導', () => {
  const on = [...chart.gateSources.keys()][0];
  const off = Array.from({ length: 64 }, (_, i) => i + 1).find((n) => !chart.gateSources.has(n))!;

  it('上色的閘門：說明由哪個啟動點啟動，以及顏色代表的時刻', () => {
    const html = renderToStaticMarkup(<DetailPanel selection={{ kind: 'gate', n: on }} onSelect={() => {}} personal={base} />);
    expect(html).toContain('啟動');
    expect(html).toMatch(/圖上的(深色|紅色|紅底深色虛線)：/);
  });

  it('沒有上色的閘門：寫明沒有被啟動，也不顯示顏色說明', () => {
    const html = renderToStaticMarkup(<DetailPanel selection={{ kind: 'gate', n: off }} onSelect={() => {}} personal={base} />);
    expect(html).toContain('這個閘門沒有被啟動');
    expect(html).not.toContain('source-line');
  });

  it('只知道日期：部分時間啟動的閘門與通道寫明無法確定', () => {
    const ctx = dayPersonalContext(computeDayRange('2000-01-01', 'Asia/Hong_Kong'));
    const [g, labels] = [...ctx.partialGates!][0];
    const gateHtml = renderToStaticMarkup(<DetailPanel selection={{ kind: 'gate', n: g }} onSelect={() => {}} personal={ctx} />);
    expect(gateHtml).toContain(`一天之中只有部分時間由 ${labels.join('、')} 啟動，無法確定`);
    expect(gateHtml).not.toContain('這個閘門沒有被啟動');
    expect(gateHtml).not.toContain('source-line');
    const id = [...ctx.partialChannels!][0];
    const chHtml = renderToStaticMarkup(<DetailPanel selection={{ kind: 'channel', id }} onSelect={() => {}} personal={ctx} />);
    expect(chHtml).toContain('一天之中只有部分時間成立，無法確定');
    expect(chHtml).not.toContain('這條通道沒有成立');
  });

  it('只知道日期：人格與設計輪流的閘門寫明全天都有啟動，不說無法確定，也不顯示顏色說明', () => {
    const ctx = dayPersonalContext(computeDayRange('1928-06-12', 'Asia/Hong_Kong'));
    const html = renderToStaticMarkup(<DetailPanel selection={{ kind: 'gate', n: 36 }} onSelect={() => {}} personal={ctx} />);
    expect(html).toContain('全天都有啟動：一天之中由 人格月亮');
    expect(html).toContain('顏色隨出生時間改變，所以圖上沒有上色');
    expect(html).not.toContain('無法確定');
    expect(html).not.toContain('source-line');
    const ch = renderToStaticMarkup(<DetailPanel selection={{ kind: 'channel', id: '35-36' }} onSelect={() => {}} personal={ctx} />);
    expect(ch).toContain('這條通道成立');
    expect(ch).toContain('閘門 36：全天都有啟動');
  });

  it('只知道日期：一面有星體全天停留、另一面輪流時，兩面都列出（1943-10-31 閘門 4）', () => {
    const ctx = dayPersonalContext(computeDayRange('1943-10-31', 'Asia/Hong_Kong'));
    expect(ctx.turnGates!.has(4)).toBe(false);
    const html = renderToStaticMarkup(<DetailPanel selection={{ kind: 'gate', n: 4 }} onSelect={() => {}} personal={ctx} />);
    expect(html).toMatch(/由 人格木星（4\.\d[^）]*全天不變）、設計.+，部分時間）/);
    expect(html).toContain('圖上的紅底深色虛線：');
  });

  it('成立的通道：逐端列出啟動點與顏色', () => {
    const id = [...activeChannels][0];
    const html = renderToStaticMarkup(<DetailPanel selection={{ kind: 'channel', id }} onSelect={() => {}} personal={base} />);
    expect(html).toContain('這條通道成立');
    for (const g of id.split('-')) expect(html).toMatch(new RegExp(`閘門 ${g}：由 .+? 啟動（(深色|紅色|紅底深色虛線)，`));
  });
});
