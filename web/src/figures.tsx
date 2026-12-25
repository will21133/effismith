// The charts of the result pages and, rendered off screen, of the Word report.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.browser';
import type { Project } from '../../core/model.ts';
import type { Efficiency, Productivity, UnitResult } from '../../core/analysis.ts';
import { indexName, num } from '../../core/report.ts';
import { L } from './i18n.ts';
import { Bars, COLORS, extent, LinePlot, Plot, poly } from './charts.tsx';

const EFF = '#12706a';
const REST = '#9cc7c2';

/** Scores of one period, best first. */
export function ScoreBars({ list }: { list: UnitResult[] }) {
  const l = [...list].filter((r) => r.eff !== null).sort((a, b) => b.eff! - a.eff!);
  // The intervals belong to the ordinary scores, not to scores above 1
  const above = l.some((r) => r.eff! > 1 + 1e-6);
  const max = Math.max(1, ...l.map((r) => Math.max(r.eff!, above ? 0 : (r.boot?.hi ?? 0))));
  return <Bars label={L('Efficiency score', '效率得分')} max={max} line={max > 1.001 ? 1 : undefined} bars={l.map((r) => ({ name: r.unit, v: r.eff!, text: num(r.eff), color: r.eff! >= 1 - 1e-6 ? EFF : REST, ...(r.boot && !above ? { lo: r.boot.lo, hi: r.boot.hi } : {}) }))} />;
}

/** Average efficiency over the periods. */
export function Trend({ e, period }: { e: Efficiency; period: string }) {
  const s = e.summary;
  const pts = (f: (x: (typeof s)[number]) => number) => s.map((x, i) => ({ x: i, y: f(x), lo: null, hi: null }));
  const series = [
    { name: L('Technical (CRS)', '综合效率（CRS）'), pts: pts((x) => x.crs), discrete: true },
    { name: L('Pure technical (VRS)', '纯技术效率（VRS）'), pts: pts((x) => x.vrs), discrete: true },
    { name: L('Scale', '规模效率'), pts: pts((x) => x.scale), discrete: true },
  ];
  const d = extent(series.flatMap((q) => q.pts.map((x) => x.y)));
  return <LinePlot w={520} h={320} series={series} legend="" x={{ label: period, domain: [-0.3, s.length - 0.7], marks: marks(s.map((x) => x.period)) }} y={{ label: L('Mean efficiency', '平均效率'), domain: [d[0], d[1] + (d[1] - d[0]) * 0.32] }} />;
}
/** Not more labels than fit */
const marks = (l: string[]) => { const k = Math.ceil(l.length / 10); return l.map((t, v) => ({ v, t })).filter((_, i) => i % k === 0); };

/** Malmquist index and its parts over the periods, as a chain starting at 1. */
export function IndexTrend({ m, period }: { m: Productivity; period: string }) {
  const chain = (f: (x: Productivity['byPeriod'][number]) => number | null) => {
    let v = 1;
    return [{ x: 0, y: 1, lo: null, hi: null }, ...m.byPeriod.map((x, i) => ({ x: i + 1, y: (v *= f(x) ?? 1), lo: null, hi: null }))];
  };
  const series = [
    { name: L('Productivity (TFP)', '全要素生产率'), pts: chain((x) => x.m), discrete: true },
    { name: L('Efficiency change', '技术效率变化'), pts: chain((x) => x.ec), discrete: true },
    { name: L('Technical change', '技术进步'), pts: chain((x) => x.tc), discrete: true },
  ];
  const d = extent(series.flatMap((q) => q.pts.map((x) => x.y)));
  return <LinePlot w={520} h={320} series={series} legend="" x={{ label: period, domain: [-0.3, m.periods.length - 0.7], marks: marks(m.periods) }} y={{ label: L(`Cumulative, ${m.periods[0]} = 1`, `累计指数，${m.periods[0]} = 1`), domain: [d[0], d[1] + (d[1] - d[0]) * 0.32] }} />;
}
export function IndexBars({ m }: { m: Productivity }) {
  const pairs = m.byPeriod.length;
  // Units with values for some periods only come last and pale: their mean covers other years
  const l = m.byUnit.filter((x) => x.m !== null).sort((a, b) => Number(b.n === pairs) - Number(a.n === pairs) || b.m! - a.m!);
  return <Bars label={L('Mean index', '平均指数')} base={1} max={0} bars={l.map((x) => ({ name: x.unit, v: x.m!, text: `${num(x.m)}${x.n < pairs ? ` (${x.n}/${pairs})` : ''}`, color: x.n < pairs ? '#c9cdd2' : x.m! >= 1 ? EFF : '#d9a27c' }))} />;
}

/** One input against one output with the best-practice frontier for these two alone. */
export function FrontierPlot({ list, p, input, output, pick, onPick }: { list: UnitResult[]; p: Project; input: number; output: number; pick?: string; onPick?: (unit: string) => void }) {
  const col = (n: string) => p.data!.columns.find((c) => c.name === n)!.values;
  const [cx, cy] = [col(p.roles.inputs[input]), col(p.roles.outputs[output])];
  const pts = list.map((r) => ({ r, x: cx[r.row] as number, y: cy[r.row] as number }));
  // Upper concave hull: variable returns to scale with one input and one output
  const s = [...pts].sort((a, b) => a.x - b.x || b.y - a.y);
  const hull: typeof s = [];
  for (const q of s) {
    if (hull.length && q.y <= hull[hull.length - 1].y) continue;
    while (hull.length > 1) {
      const [a, b] = hull.slice(-2);
      if ((b.y - a.y) * (q.x - a.x) <= (q.y - a.y) * (b.x - a.x)) hull.pop();
      else break;
    }
    hull.push(q);
  }
  const dx = extent([0, ...pts.map((q) => q.x)], 0.05);
  const dy = extent([0, ...pts.map((q) => q.y)], 0.07);
  return (
    <Plot w={520} h={380} x={{ label: p.roles.inputs[input], domain: [0, dx[1]] }} y={{ label: p.roles.outputs[output], domain: [0, dy[1]] }} grid>
      {(sx, sy) => (
        <>
          {hull.length > 0 && <path d={poly([[sx(hull[0].x), sy(0)], ...hull.map((q): [number, number] => [sx(q.x), sy(q.y)]), [sx(dx[1]), sy(hull[hull.length - 1].y)]])} fill="none" stroke={EFF} strokeWidth={1.8} />}
          {pts.map(({ r, x, y }) => (
            <circle key={r.row} cx={sx(x)} cy={sy(y)} r={r.unit === pick ? 6.5 : 4.2} fill={r.eff !== null && r.eff >= 1 - 1e-6 ? EFF : REST} stroke={r.unit === pick ? '#c0392b' : '#ffffff'} strokeWidth={r.unit === pick ? 2.2 : 0.8} style={onPick ? { cursor: 'pointer' } : undefined} onClick={() => onPick?.(r.unit)}>
              <title>{`${r.unit}: ${num(r.eff)}`}</title>
            </circle>
          ))}
          {pick && pts.filter((q) => q.r.unit === pick).map(({ r, x, y }) => <text key="t" x={Math.min(sx(x) + 9, 430)} y={sy(y) - 8} fontWeight={700} stroke="#ffffff" strokeWidth={3} paintOrder="stroke">{r.unit}</text>)}
        </>
      )}
    </Plot>
  );
}

async function raster(el: ReactElement, scale = 3): Promise<{ data: string; w: number; h: number }> {
  const svg = renderToStaticMarkup(el).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ');
  const [, w, h] = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/)!.map(Number);
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace('<svg ', `<svg width="${w}" height="${h}" `));
  await img.decode();
  const c = document.createElement('canvas');
  c.width = w * scale;
  c.height = h * scale;
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return { data: c.toDataURL('image/png').split(',')[1], w, h };
}

export async function reportFigures(p: Project, e: Efficiency, m: Productivity | null): Promise<{ title: string; part: string; data: string; w: number; h: number }[]> {
  const out: { title: string; part: string; data: string; w: number; h: number }[] = [];
  const last = e.summary[e.summary.length - 1].period;
  const list = e.results.filter((r) => r.period === last);
  const when = e.summary.length > 1 ? L(` in ${last}`, `（${last}）`) : '';
  if (list.length <= 60) out.push({ part: 'scores', title: L(`Efficiency scores${when}; dark bars are efficient`, `效率得分${when}；深色为有效单元`), ...(await raster(<ScoreBars list={list} />)) });
  if (e.summary.length > 1) out.push({ part: 'scores', title: L('Mean efficiency over time', '平均效率的变化'), ...(await raster(<Trend e={e} period={p.roles.period!} />)) });
  if (m) {
    out.push({ part: 'time', title: L('Productivity and its parts since the first period', '全要素生产率及其分解（累计）'), ...(await raster(<IndexTrend m={m} period={p.roles.period!} />)) });
    if (m.byUnit.length <= 60) out.push({ part: 'time', title: L(`Mean ${indexName(p)} index by unit; above 1: improvement`, `各单元的平均 ${indexName(p)} 指数；大于 1 为提高`), ...(await raster(<IndexBars m={m} />)) });
  }
  return out;
}
export { COLORS };
