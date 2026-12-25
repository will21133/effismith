// Results as text and tables for a paper, in English or Chinese, and an R script that repeats the main scores.
import { APP_VERSION, type Project } from './model.ts';
import { isEfficient, type Efficiency, type Explained, type Productivity, type ThreeStage, type UnitResult } from './analysis.ts';
import type { Coefficient } from './stats.ts';

export type Lang = 'en' | 'zh';
export type Part = 'data' | 'scores' | 'time' | 'env' | 'three';
export interface Table {
  title: string;
  /** Part of the report it belongs to */
  part?: Part;
  rows: string[][];
  note?: string;
  /** The same with full precision and one number per cell, for Excel */
  data?: (string | number | null)[][];
  /** Short name for an Excel sheet */
  sheet?: string;
}

export const num = (v: number | null | undefined, d = 3) => (v === null || v === undefined || !Number.isFinite(v) ? '–' : (v < 0 && Number(Math.abs(v).toFixed(d)) !== 0 ? '−' : '') + Math.abs(v).toFixed(d));
/** About `s` significant digits. */
export const sig = (v: number | null | undefined, s = 4): string => {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  if (Math.abs(v) < 1e-12) return '0';
  const a = Math.abs(v);
  if (a >= 1e9 || a < 1e-5) {
    const [m, e] = a.toExponential(s - 1).split('e');
    return `${v < 0 ? '−' : ''}${m}×10${[...e.replace('+', '')].map((c) => (c === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(c)])).join('')}`;
  }
  const d = Math.max(0, Math.min(8, s - 1 - Math.floor(Math.log10(a))));
  return (v < 0 && Number(a.toFixed(d)) !== 0 ? '−' : '') + a.toFixed(d);
};
export const pText = (p: number | null | undefined) => (p === null || p === undefined ? '–' : p < 0.001 ? '< .001' : p.toFixed(3).replace(/^0/, ''));
const pEq = (p: number | null) => (p === null ? '' : p < 0.001 ? 'p < .001' : `p = ${pText(p)}`);
const star = (p: number | null) => (p === null ? '' : p < 0.01 ? '***' : p < 0.05 ? '**' : p < 0.1 ? '*' : '');

export function modelName(p: Project, lang: Lang): string {
  const zh = lang === 'zh';
  const o = p.options;
  const rts = { crs: zh ? '规模报酬不变' : 'constant returns to scale', vrs: zh ? '规模报酬可变' : 'variable returns to scale', nirs: zh ? '规模报酬非递增' : 'non-increasing returns to scale', ndrs: zh ? '规模报酬非递减' : 'non-decreasing returns to scale' }[o.rts];
  const ori = { in: zh ? '投入导向' : 'input-oriented', out: zh ? '产出导向' : 'output-oriented', non: zh ? '非导向' : 'non-oriented' }[o.orientation];
  const base = o.measure === 'ddf' ? (zh ? '方向距离函数（DDF）' : 'directional distance') : o.measure === 'sbm' ? 'SBM' : o.rts === 'crs' ? 'CCR' : o.rts === 'vrs' ? 'BCC' : zh ? '径向 DEA' : 'radial DEA';
  const free = o.measure === 'ddf' && o.disposal === 'free';
  const bad = o.measure !== 'radial' && p.roles.bads.length ? (zh ? `考虑非期望产出${free ? '（强可处置）' : ''}的` : ` with ${free ? 'freely disposable ' : ''}undesirable outputs`) : '';
  return zh ? `${bad}${ori}${o.super ? '超效率' : ''}${o.measure === 'ddf' ? base : ` ${base} `}模型（${rts}）` : `${ori} ${o.super ? 'super-efficiency ' : ''}${base} model${bad} (${rts})`;
}
const RTS = { constant: ['constant', '不变'], increasing: ['increasing', '递增'], decreasing: ['decreasing', '递减'] } as const;
export const rtsName = (r: UnitResult['rts'], lang: Lang) => (r ? RTS[r][lang === 'zh' ? 1 : 0] : '–');
const who = (r: { unit: string; period: string }, many: boolean) => (many && r.period ? `${r.unit} (${r.period})` : r.unit);

export function scoreTable(p: Project, e: Efficiency, lang: Lang): Table {
  const zh = lang === 'zh';
  const many = new Set(e.results.map((r) => r.period)).size > 1;
  const boot = e.results.some((r) => r.boot);
  const unit = p.roles.unit ?? (zh ? '单元' : 'Unit');
  return {
    title: zh ? '效率得分' : 'Efficiency scores',
    part: 'scores',
    sheet: zh ? '效率得分' : 'Scores',
    rows: [
      [unit, ...(many ? [p.roles.period!] : []), zh ? '得分' : 'Score', zh ? '排名' : 'Rank', zh ? '综合技术效率（CRS）' : 'Technical (CRS)', zh ? '纯技术效率（VRS）' : 'Pure technical (VRS)', zh ? '规模效率' : 'Scale', zh ? '规模报酬' : 'Returns to scale', zh ? '被参考次数' : 'Reference for', ...(boot ? [zh ? '偏差校正得分' : 'Bias-corrected', '95% CI'] : [])],
      ...e.results.map((r) => [r.unit, ...(many ? [r.period] : []), num(r.eff), r.rank === null ? '–' : String(r.rank), num(r.crs), num(r.vrs), num(r.scale), rtsName(r.rts, lang), String(r.used), ...(boot ? [num(r.boot?.corrected), r.boot ? `[${num(r.boot.lo)}, ${num(r.boot.hi)}]` : '–'] : [])]),
    ],
    note: `${zh ? '得分模型：' : 'Score: '}${modelName(p, lang)}${zh ? `。综合技术效率 = 纯技术效率 × 规模效率${p.options.super ? '（均按普通得分计算，不超过 1）' : ''}。` : `. Technical = pure technical × scale efficiency${p.options.super ? ' (from ordinary scores, at most 1)' : ''}.`}${boot && p.options.super ? (zh ? '偏差校正得分和区间针对普通得分。' : ' Bias-corrected scores and intervals refer to the ordinary score.') : ''}`,
    data: e.results.map((r) => [r.unit, ...(many ? [r.period] : []), r.eff, r.rank, r.crs, r.vrs, r.scale, rtsName(r.rts, lang), r.used, ...(boot ? [r.boot?.corrected ?? null, r.boot ? `[${num(r.boot.lo)}, ${num(r.boot.hi)}]` : null] : [])]),
  };
}
export function summaryTable(p: Project, e: Efficiency, lang: Lang): Table {
  const zh = lang === 'zh';
  return {
    title: zh ? '各时期平均效率' : 'Average efficiency by period',
    part: 'scores',
    sheet: zh ? '平均效率' : 'Averages',
    rows: [
      [p.roles.period ?? (zh ? '时期' : 'Period'), 'n', zh ? '平均得分' : 'Mean score', zh ? '标准差' : 'SD', zh ? '最小' : 'Min', zh ? '有效单元数' : 'Efficient units', zh ? '综合技术效率' : 'Technical', zh ? '纯技术效率' : 'Pure technical', zh ? '规模效率' : 'Scale'],
      ...e.summary.map((s) => [s.period || (zh ? '全部' : 'All'), String(s.n), num(s.mean), num(s.sd), num(s.min), String(s.efficient), num(s.crs), num(s.vrs), num(s.scale)]),
    ],
    data: e.summary.map((s) => [s.period || (zh ? '全部' : 'All'), s.n, s.mean, s.sd, s.min, s.efficient, s.crs, s.vrs, s.scale]),
  };
}
/** Actual and target values, for the units that can improve. */
export function targetTable(p: Project, e: Efficiency, lang: Lang): Table {
  const zh = lang === 'zh';
  const many = new Set(e.results.map((r) => r.period)).size > 1;
  const { inputs, outputs, bads } = p.roles;
  const rows: string[][] = [];
  const data: (string | number | null)[][] = [];
  for (const r of e.results) {
    if (r.eff === null) continue;
    const col = (l: string[], k: 'x' | 'y' | 'b') => l.map((c, i) => ({ c, t: r.score.target[k][i], s: r.score.slack[k][i], k }));
    const cells = [...col(inputs, 'x'), ...col(outputs, 'y'), ...col(bads, 'b')];
    const refs = r.peers.filter((q) => !(q.unit === r.unit && q.period === r.period)).map((q) => `${who(q, many && p.options.frontier === 'pooled')} (${num(q.w, 2)})`).join(', ');
    data.push([who(r, many), r.eff, ...cells.flatMap(({ c, t, s, k }) => { const a = p.data!.columns.find((q) => q.name === c)!.values[r.row] as number; return [a, t, a ? (100 * (t - a)) / a : null, k === 'y' ? s : s && -s]; }), refs]);
    rows.push([who(r, many), num(r.eff), ...cells.map(({ c, t }) => { const a = p.data!.columns.find((q) => q.name === c)!.values[r.row] as number; const d = a ? (100 * (t - a)) / a : 0; return `${sig(t)}${Math.abs(d) >= 0.05 ? ` (${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(1)}%)` : ''}`; }), r.peers.filter((q) => !(q.unit === r.unit && q.period === r.period)).slice(0, 6).map((q) => `${who(q, many && p.options.frontier === 'pooled')} (${num(q.w, 2)})`).join(', ') || '–']);
  }
  const wide = [...inputs, ...outputs, ...bads].flatMap((c) => (zh ? [`${c} 现值`, `${c} 目标值`, `${c} 变化 %`, `${c} 其中松弛`] : [`${c} now`, `${c} target`, `${c} change %`, `${c} of which slack`]));
  data.unshift([p.roles.unit ?? (zh ? '单元' : 'Unit'), zh ? '得分' : 'Score', ...wide, zh ? '参考单元（权重）' : 'Reference units (weight)']);
  return {
    data,
    title: zh ? '目标值与参考单元' : 'Targets and reference units',
    part: 'scores',
    sheet: zh ? '目标值' : 'Targets',
    rows: [[p.roles.unit ?? (zh ? '单元' : 'Unit'), zh ? '得分' : 'Score', ...inputs.map((c) => `${c} (${zh ? '投入' : 'in'})`), ...outputs.map((c) => `${c} (${zh ? '产出' : 'out'})`), ...bads.map((c) => `${c} (${zh ? '非期望' : 'undesirable'})`), zh ? '参考单元（权重）' : 'Reference units (weight)'], ...rows],
    note: (zh ? '目标值：达到有效时的数值；括号内为相对现值的变化。' : 'Target: the value at which the unit would be efficient; in brackets the change from the present value.') + (p.options.super ? (zh ? '得分高于 1 的单元已经有效，目标值即现值。' : ' Units above 1 are efficient already: their targets are their present values.') : ''),
  };
}
/** With the directional distance function and undesirable outputs the index is named after Luenberger as well. */
export const indexName = (p: Project) => (p.options.measure === 'ddf' && p.roles.bads.length ? 'Malmquist–Luenberger' : 'Malmquist');
export function productivityTables(p: Project, m: Productivity, lang: Lang): Table[] {
  const zh = lang === 'zh';
  const idx = indexName(p);
  const head = [zh ? '技术效率变化' : 'Efficiency change', zh ? '技术进步' : 'Technical change', zh ? '纯技术效率变化' : 'Pure efficiency change', zh ? '规模效率变化' : 'Scale change', zh ? '全要素生产率' : `${idx} (TFP)`];
  const cells = (x: { m: number | null; ec: number | null; tc: number | null; pec: number | null; sec: number | null }) => [num(x.ec), num(x.tc), num(x.pec), num(x.sec), num(x.m)];
  const raw = (x: { m: number | null; ec: number | null; tc: number | null; pec: number | null; sec: number | null }) => [x.ec, x.tc, x.pec, x.sec, x.m];
  const lost = m.changes.some((x) => x.m === null);
  const pairs = m.byPeriod.length;
  const count = <V,>(v: V[]): V[] => (lost ? v : []);
  const note = zh ? '大于 1 表示提高。平均值为几何平均。全要素生产率 = 技术效率变化 × 技术进步；技术效率变化 = 纯技术效率变化 × 规模效率变化。' : 'Above 1: improvement. Averages are geometric means. TFP = efficiency change × technical change; efficiency change = pure efficiency change × scale change.';
  return [
    { part: 'time', title: zh ? `各时期的 ${idx} 指数` : `${idx} index by period`, sheet: zh ? '指数-时期' : 'Index by period', rows: [[zh ? '时期' : 'Period', ...head], ...m.byPeriod.map((x) => [`${x.from}–${x.to}`, ...cells(x)]), [zh ? '平均' : 'Mean', ...cells(m.total)]], data: [...m.byPeriod.map((x) => [`${x.from}–${x.to}`, ...raw(x)]), [zh ? '平均' : 'Mean', ...raw(m.total)]], note },
    { part: 'time', title: zh ? `各单元的 ${idx} 指数（各时期平均）` : `${idx} index by unit (mean over the periods)`, sheet: zh ? '指数-单元' : 'Index by unit', rows: [[p.roles.unit ?? (zh ? '单元' : 'Unit'), ...head, ...count([zh ? '有值的时期对' : 'Pairs with a value'])], ...m.byUnit.map((x) => [x.unit, ...cells(x), ...count([`${x.n} / ${pairs}`])]), [zh ? '平均' : 'Mean', ...cells(m.total), ...count([''])]], data: [...m.byUnit.map((x) => [x.unit, ...raw(x), ...count([x.n])]), [zh ? '平均' : 'Mean', ...raw(m.total), ...count([null])]], note: lost ? `${note}${zh ? '只有部分时期有值的单元，其平均值不能与其他单元直接比较。' : ' The mean of a unit with fewer pairs covers other years and cannot be compared with the rest.'}` : note },
    ...(m.periods.length > 2 ? [{ part: 'time' as const, title: zh ? `各单元逐期的 ${idx} 指数（全要素生产率）` : `${idx} index (TFP) by unit and period`, data: m.units.map((u, i) => { const l = m.changes.filter((c) => c.unit === i).map((c) => c.m); return [u, ...l, chain(l)]; }), sheet: zh ? '指数-逐期' : 'Index unit x period', rows: [[p.roles.unit ?? (zh ? '单元' : 'Unit'), ...m.byPeriod.map((x) => `${x.from}–${x.to}`), zh ? '累计' : 'Cumulative'], ...m.units.map((u, i) => { const l = m.changes.filter((c) => c.unit === i); return [u, ...l.map((c) => num(c.m)), num(chain(l.map((c) => c.m)))]; })], note: zh ? '累计：各期指数的乘积，即末期相对于首期的变化。' : 'Cumulative: product of the period values, the change from the first to the last period.' }] : []),
  ];
}
/** Product of the period changes */
export const chain = (v: (number | null)[]): number | null => (v.length && v.every((x) => x !== null) ? (v as number[]).reduce((a, b) => a * b, 1) : null);
const coefRows = (c: Coefficient[], zh: boolean) => c.map((x) => [x.name === 'Intercept' && zh ? '常数项' : x.name, sig(x.est) + star(x.p), sig(x.se, 3), num(x.z, 2), pText(x.p)]);
export const coefOf = (x: Explained): Coefficient[] => x.tobit?.coef ?? x.truncated?.coef ?? x.ols!.coef;
export function explainTable(p: Project, x: Explained, lang: Lang): Table {
  const zh = lang === 'zh';
  const c = coefOf(x);
  const t = x.tobit;
  const q = x.truncated;
  const name = t ? 'Tobit' : q ? (zh ? '截断' : 'truncated') : 'OLS';
  const about = t
    ? `${zh ? `，其中 ${t.censored.high} 个在上限 1 处截尾` : `, ${t.censored.high} of them censored at 1`}; σ = ${sig(t.sigma, 3)}; log L = ${num(t.logLik, 2)}${t.lr !== null ? `; LR χ²(${c.length - 1}) = ${num(t.lr, 2)}, ${pEq(t.lrP)}` : ''}`
    : q
      ? zh
        ? `，使用其中 ${q.used} 个无效单元（得分小于 1）；σ = ${sig(q.sigma, 3)}；标准误、区间和 p 值来自 ${q.times} 次${x.clusters ? '按单元整体重抽样的自助法' : '参数自助法（Simar 和 Wilson，2007，算法 1）'}`
        : `; ${q.used} inefficient observations (score below 1) used; σ = ${sig(q.sigma, 3)}; standard errors, intervals and p values from ${q.times} ${x.clusters ? 'bootstrap samples of whole units' : 'parametric bootstrap samples (Simar and Wilson, 2007, algorithm 1)'}`
      : `; R² = ${num(x.ols!.r2)}`;
  return {
    title: zh ? `效率的影响因素（${name}回归）` : `What goes with efficiency (${name} regression)`,
    part: 'env',
    sheet: zh ? '影响因素' : 'Regression',
    rows: q
      ? [[zh ? '变量' : 'Variable', zh ? '系数' : 'Coefficient', zh ? '标准误' : 'SE', '95% CI', 'p'], ...q.coef.map((k) => [k.name === 'Intercept' && zh ? '常数项' : k.name, sig(k.est) + star(k.p), sig(k.se, 3), `[${sig(k.lo, 3)}, ${sig(k.hi, 3)}]`, pText(k.p)])]
      : [[zh ? '变量' : 'Variable', zh ? '系数' : 'Coefficient', zh ? '标准误' : 'SE', t ? 'z' : 't', 'p'], ...coefRows(c, zh)],
    data: [[zh ? '变量' : 'Variable', zh ? '系数' : 'Coefficient', zh ? '显著性' : 'Significance', zh ? '标准误' : 'SE', ...(q ? [zh ? '区间下限' : 'CI low', zh ? '区间上限' : 'CI high'] : [t ? 'z' : 't']), 'p'], ...c.map((k, i) => [k.name === 'Intercept' && zh ? '常数项' : k.name, k.est, star(k.p) || null, k.se, ...(q ? [q.coef[i].lo, q.coef[i].hi] : [k.z]), k.p])],
    note: `${zh ? `因变量：${modelName(p, lang)}的得分。n = ${x.n}${x.clusters ? `，标准误按 ${x.clusters} 个单元聚类` : ''}` : `Dependent variable: score of the ${modelName(p, lang)}. n = ${x.n}${x.clusters ? `, standard errors clustered by ${x.clusters} units` : ''}`}${zh ? about.replace(/; /g, '；').replace(/, (?=[pσ])/g, '，') : about}${zh ? '。' : '.'}${zh ? '* p < .10，** p < .05，*** p < .01。' : ' * p < .10, ** p < .05, *** p < .01.'}`,
  };
}
export function threeStageTables(p: Project, r: ThreeStage, lang: Lang): Table[] {
  const zh = lang === 'zh';
  const env = ['Intercept', ...p.roles.env];
  const many = new Set(r.before.map((x) => x.period)).size > 1;
  const fits = r.sfa.filter((s) => s.fit);
  const out: Table[] = [];
  if (fits.length)
    out.push({
      part: 'three',
      title: zh ? '第二阶段：投入松弛的随机前沿回归' : 'Second stage: stochastic frontier regression of input slacks',
      data: [[zh ? '投入松弛' : 'Slack of', ...(many && fits.some((q) => q.period) ? [p.roles.period!] : []), ...env.flatMap((v) => [v === 'Intercept' && zh ? '常数项' : v, 'z']), 'σ²', 'γ', zh ? '单边 LR' : 'One-sided LR', 'p', 'log L'], ...fits.map((q) => [q.input, ...(many && fits.some((o) => o.period) ? [q.period] : []), ...env.flatMap((_, i) => (q.fit!.gamma > 0.9999 ? [null, null] : [q.fit!.coef[i].est, q.fit!.coef[i].z])), q.fit!.sigma2, q.fit!.gamma, q.fit!.lr, q.fit!.lrP, q.fit!.logLik])],
      sheet: zh ? '第二阶段SFA' : 'Stage 2 SFA',
      rows: [
        [zh ? '投入松弛' : 'Slack of', ...(many && fits.some((q) => q.period) ? [p.roles.period!] : []), ...env.map((v) => (v === 'Intercept' && zh ? '常数项' : v)), 'σ²', 'γ', zh ? '单边 LR' : 'One-sided LR', 'log L'],
        ...fits.map((q) => [q.input, ...(many && fits.some((o) => o.period) ? [q.period] : []), ...env.map((_, i) => q.fit!.gamma > 0.9999 ? '–' : `${sig(q.fit!.coef[i].est, 3)}${star(q.fit!.coef[i].p)}${q.fit!.coef[i].z === null ? '' : ` (${num(q.fit!.coef[i].z, 2)})`}`), sig(q.fit!.sigma2, 3), num(q.fit!.gamma), `${num(q.fit!.lr, 2)}${star(q.fit!.lrP)}`, num(q.fit!.logLik, 1)]),
      ],
      note: (fits.some((q) => q.fit!.gamma > 0.9999) ? (zh ? '–：估计处于边界（γ = 1），没有标准误，系数无法解读，因此不列出。' : '–: the estimate lies on the boundary (γ = 1), without standard errors; its coefficients mean nothing and are not shown. ') : '') + (fits.every((q) => q.fit!.gamma > 0.9999) ? (zh ? '* p < .10，** p < .05，*** p < .01。' : '* p < .10, ** p < .05, *** p < .01.') : (zh ? '括号内为 z 值。' : 'z values in brackets. ') + (zh ? '正系数表示该变量增大时投入浪费增多。* p < .10，** p < .05，*** p < .01。' : 'A positive coefficient means more waste of the input when the variable is larger. * p < .10, ** p < .05, *** p < .01.')),
    });
  const b = new Map(r.before.map((x) => [x.row, x]));
  const cols = zh ? ['第一阶段综合', '纯技术', '规模', '第三阶段综合', '纯技术', '规模'] : ['Stage 1 technical', 'Pure', 'Scale', 'Stage 3 technical', 'Pure', 'Scale'];
  const avg = (l: UnitResult[], f: (x: UnitResult) => number | null) => { const v = l.map(f).filter((q): q is number => q !== null); return v.length ? v.reduce((a, q) => a + q, 0) / v.length : null; };
  const periods = [...new Set(r.after.map((x) => x.period))].sort((x, y) => Number(x) - Number(y) || x.localeCompare(y));
  const means = [...(many ? periods : []), null].map((t) => { const g = (l: UnitResult[]) => (t === null ? l : l.filter((x) => x.period === t)); return [t ?? (zh ? '全部' : 'All'), ...[r.before, r.after].flatMap((l) => [avg(g(l), (x) => x.crs), avg(g(l), (x) => x.vrs), avg(g(l), (x) => x.scale)])]; });
  out.push({
    title: zh ? '调整前后的平均效率' : 'Mean efficiency before and after the adjustment',
    part: 'three',
    sheet: zh ? '三阶段平均' : 'Stages, means',
    rows: [[many ? p.roles.period! : zh ? '单元' : 'Units', ...cols], ...means.map((q) => q.map((v, i) => (i ? num(v as number | null) : String(v))))],
    data: means,
  });
  const long = [p.roles.unit ?? (zh ? '单元' : 'Unit'), ...(many ? [p.roles.period!] : []), ...cols, zh ? '规模报酬' : 'Returns to scale'];
  out.push({
    title: zh ? '各单元调整前后的效率（投入导向 DEA）' : 'Efficiency of the units before and after the adjustment (input-oriented DEA)',
    part: 'three',
    data: [long, ...r.after.map((x) => { const q = b.get(x.row)!; return [x.unit, ...(many ? [x.period] : []), q.crs, q.vrs, q.scale, x.crs, x.vrs, x.scale, rtsName(x.rts, lang)]; })],
    sheet: zh ? '三阶段对比' : 'Stages 1 and 3',
    rows: [
      long,
      ...r.after.map((x) => { const q = b.get(x.row)!; return [x.unit, ...(many ? [x.period] : []), num(q.crs), num(q.vrs), num(q.scale), num(x.crs), num(x.vrs), num(x.scale), rtsName(x.rts, lang)]; }),
    ],
    note: zh ? '第三阶段：把所有单元调整到最不利的环境和运气之后重新计算。' : 'Stage 3: all units put into the least favourable circumstances and luck, then scored again.',
  });
  return out;
}

const nameList = (l: string[], zh: boolean, n = 8) => (l.length > n ? `${l.slice(0, n).join(zh ? '、' : ', ')}${zh ? ` 等 ${l.length} 个` : ` and ${l.length - n} others`}` : l.join(zh ? '、' : ', '));
export interface Results {
  e: Efficiency;
  m?: Productivity | null;
  x?: Explained | null;
  s?: ThreeStage | null;
}
/** A methods and results text with the numbers filled in; paragraphs are separated by an empty line. */
export const reportText = (p: Project, r: Results, lang: Lang): string => reportParts(p, r, lang).map((x) => x.text).join('\n\n');
export function reportParts(p: Project, r: Results, lang: Lang): { part: Part; text: string }[] {
  const zh = lang === 'zh';
  const T = (en: string, cn: string) => (zh ? cn : en);
  const { e } = r;
  const { inputs, outputs, bads, env } = p.roles;
  const said: { part: Part; text: string }[] = [];
  let part: Part = 'data';
  const out = { push: (text: string) => said.push({ part, text }) };
  const scoresOf = e.results.filter((x) => x.eff !== null);
  const eff = e.results.filter(isEfficient);
  const beyond = e.results.filter((x) => x.top).length;
  const avg = scoresOf.reduce((a, x) => a + x.eff!, 0) / scoresOf.length;
  const units = new Set(e.results.map((x) => x.unit)).size;
  const periods = e.summary.length;
  const many = periods > 1;
  const low = [...scoresOf].sort((a, b) => a.eff! - b.eff!)[0];
  const model = modelName(p, lang);
  const radialBads = p.options.measure === 'radial' && bads.length > 0;
  const plural = (n: number, a: string, b: string) => (n === 1 ? a : b);
  const label = (row: number) => {
    const at = (c: string | null) => (c ? p.data!.columns.find((x) => x.name === c)?.values[row] : null);
    const u = at(p.roles.unit) ?? `#${row + 1}`;
    const t = at(p.roles.period);
    return t === null || t === undefined ? N(String(u)) : N(`${u} ${t}`);
  };
  // Names in Chinese text get a space where Latin letters meet characters; the names themselves stay as they are
  const N = (v: string) => (zh ? `\u0001${v}\u0002` : v);
  const joinZh = (l: string[]) => l.map(N).join('、');

  // Data and method
  out.push(
    T(
      `The efficiency of ${units} units${many ? ` in ${periods} periods (${e.summary[0].period} to ${e.summary[periods - 1].period}; ${e.results.length} observations)` : ''} was measured with ${/^[aeiou]/.test(model) ? 'an' : 'a'} ${model}. Inputs: ${inputs.join(', ')}; outputs: ${outputs.join(', ')}${bads.length ? `; undesirable outputs: ${bads.join(', ')}${radialBads ? ', treated as inputs in this model, since less of them is better' : ''}` : ''}.${many ? (p.options.frontier === 'pooled' ? ' All periods share one frontier.' : ' Every period has its own frontier, so scores compare the units of one period.') : ''}${p.options.measure === 'ddf' ? ` The directional distance function (Chung, Färe and Grosskopf, 1997) gives the largest share β by which outputs can rise${bads.length ? ' and undesirable outputs fall' : ''}${p.options.orientation === 'non' ? `${bads.length ? ', and inputs fall,' : ' and inputs fall'}` : ''} together${bads.length ? `; undesirable outputs are ${p.options.disposal === 'free' ? 'freely disposable: a unit may simply have fewer' : 'weakly disposable: cutting them costs output'}` : ''}. The score is 1 / (1 + β).` : ''} The calculations were done in Effismith ${APP_VERSION}.`,
      `采用${model}测算 ${units} 个决策单元（DMU）${many ? `在 ${periods} 个时期（${e.summary[0].period} 至 ${e.summary[periods - 1].period}，共 ${e.results.length} 个观测）` : ''}的效率。投入指标为${joinZh(inputs)}，产出指标为${joinZh(outputs)}${bads.length ? `，非期望产出为${joinZh(bads)}${radialBads ? '（在本模型中按越少越好的投入处理）' : ''}` : ''}。${many ? (p.options.frontier === 'pooled' ? '所有时期共用一个前沿面。' : '每个时期分别构造前沿面，因此得分只在同一时期内可比。') : ''}${p.options.measure === 'ddf' ? `方向距离函数（Chung、Färe 和 Grosskopf，1997）给出产出增加${bads.length ? '、非期望产出减少' : ''}${p.options.orientation === 'non' ? '、投入减少' : ''}可以同时达到的最大比例 β${bads.length ? `，非期望产出满足${p.options.disposal === 'free' ? '强可处置性' : '弱可处置性'}` : ''}；得分为 1 / (1 + β)。` : ''}计算使用 Effismith ${APP_VERSION}。`,
    ),
  );
  const care: string[] = [];
  const edits = p.data?.edits ?? [];
  if (edits.length) care.push(T(`${edits.length} ${plural(edits.length, 'value was', 'values were')} corrected before the analysis (${edits.slice(0, 5).map((x) => `${x.column} of ${label(x.row)} from ${x.from ?? 'missing'} to ${x.to ?? 'missing'}: ${x.why || '[give the reason]'}`).join('; ')}${edits.length > 5 ? '; …' : ''}).`, `分析前更正了 ${edits.length} 个数值（${edits.slice(0, 5).map((x) => `${label(x.row)}的${N(x.column)}由 ${x.from ?? '缺失'} 改为 ${x.to ?? '缺失'}：${x.why || '【请注明原因】'}`).join('；')}${edits.length > 5 ? '等' : ''}）。`));
  if (p.omit.length) care.push(T(`${p.omit.length} ${plural(p.omit.length, 'row was', 'rows were')} left out (${p.omit.slice(0, 6).map((o) => `${label(o.row)}: ${o.why || '[give the reason]'}`).join('; ')}${p.omit.length > 6 ? '; …' : ''}).`, `剔除了 ${p.omit.length} 行数据（${p.omit.slice(0, 6).map((o) => `${label(o.row)}：${o.why || '【请注明原因】'}`).join('；')}${p.omit.length > 6 ? '等' : ''}）。`));
  // Warnings that a reader must know; what the program says to the user is not all fit for a paper
  for (const n of e.notes) {
    if (n.level !== 'warn') continue;
    if (['dropped', 'few'].includes(n.code)) care.push(zh ? n.zh : n.en);
    else if (['twice', 'odd', 'sign', 'many', 'infeasible', 'dirty'].includes(n.code)) care.push(zh ? `【请核对：${n.zh}】` : `[To settle before use: ${n.en}]`);
  }
  if (care.length) out.push(care.join(zh ? '' : ' '));

  // Scores
  part = 'scores';
  const c = e.results.filter((x) => x.scale !== null);
  const share = (k: UnitResult['rts']) => c.filter((x) => x.rts === k).length;
  const mean = (f: (x: UnitResult) => number | null) => c.reduce((a, x) => a + f(x)!, 0) / (c.length || 1);
  const [mc, mv, ms] = [mean((x) => x.crs), mean((x) => x.vrs), mean((x) => x.scale)];
  const names = eff.length && eff.length <= 12 && !many;
  const even = Math.abs(mv - ms) < 0.01;
  out.push(
    T(
      `The mean score was ${num(avg)}; ${eff.length} of ${e.results.length} ${p.options.super ? `${many ? 'observations' : 'units'} were efficient (1 or more${beyond ? `; for ${beyond} of them no super-efficiency score exists` : ''})` : 'scores were 1'}${names ? ` (${nameList(eff.map((x) => x.unit), zh, 12)})` : ''}, and the lowest was ${who(low, many)} (${num(low.eff)}). Technical efficiency averaged ${num(mc)}, the product of pure technical efficiency (mean ${num(mv)}) and scale efficiency (mean ${num(ms)}). ${even ? 'Both parts contributed about equally to inefficiency.' : mv < ms ? 'Pure technical efficiency was the lower part: inefficiency came more from the use of resources than from the size of the units.' : 'Scale efficiency was the lower part: inefficiency came more from the size of the units than from the use of resources.'} Returns to scale were increasing for ${share('increasing')} ${many ? 'observations' : 'units'}, constant for ${share('constant')} and decreasing for ${share('decreasing')}.`,
      `平均得分为 ${num(avg)}；${e.results.length} 个${many ? '观测' : '单元'}中有 ${eff.length} 个${p.options.super ? `有效（得分不低于 1${beyond ? `，其中 ${beyond} 个没有超效率值` : ''}）` : '得分等于 1'}${names ? `（${nameList(eff.map((x) => x.unit), zh, 12)}）` : ''}，最低的是${N(who(low, many))}（${num(low.eff)}）。综合技术效率均值为 ${num(mc)}，等于纯技术效率（均值 ${num(mv)}）与规模效率（均值 ${num(ms)}）的乘积。${even ? '两部分对无效率的影响大致相当。' : mv < ms ? '纯技术效率较低，说明无效率更多来自资源的使用，而不是规模。' : '规模效率较低，说明无效率更多来自规模，而不是资源的使用。'}规模报酬递增、不变和递减的${many ? '观测' : '单元'}分别有 ${share('increasing')}、${share('constant')} 和 ${share('decreasing')} 个。`,
    ),
  );
  // What the weakest would have to change
  const lastOne = e.summary[periods - 1].period;
  const weak = scoresOf.filter((x) => x.period === lastOne && x.eff! < 0.995).sort((a, b) => a.eff! - b.eff!).slice(0, 3);
  if (weak.length) {
    const w = weak[0];
    const val = (c: string) => p.data!.columns.find((x) => x.name === c)!.values[w.row] as number;
    const gaps = [...inputs.map((c, i) => ({ c, t: w.score.target.x[i] })), ...outputs.map((c, i) => ({ c, t: w.score.target.y[i] })), ...bads.map((c, i) => ({ c, t: w.score.target.b[i] }))].map((x) => ({ c: x.c, d: val(x.c) ? x.t / val(x.c) - 1 : 0 })).filter((x) => Number.isFinite(x.d) && Math.abs(x.d) >= 0.005).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 3);
    const refs = w.peers.filter((q) => q.unit !== w.unit || q.period !== w.period).slice(0, 3).map((q) => who(q, many && p.options.frontier === 'pooled'));
    const way = (x: { d: number }) => `${Math.abs(100 * x.d).toFixed(0)}%`;
    if (gaps.length)
      out.push(
        T(
          `The lowest scores${many ? ` in ${lastOne}` : ''} were those of ${weak.map((x) => `${x.unit} (${num(x.eff)})`).join(', ')}. To be efficient in this model, ${w.unit} would need ${gaps.map((x) => `${way(x)} ${x.d < 0 ? 'less' : 'more'} ${x.c}`).join(', ')}${refs.length ? `; the units it is compared with are ${refs.join(', ')}` : ''}.`,
          `${many ? `${lastOne} 年`.replace(/^(\D.*) 年$/, '$1') : ''}得分最低的是${weak.map((x) => `${N(x.unit)}（${num(x.eff)}）`).join('、')}。按此模型，${N(w.unit)}要达到有效，需要${gaps.map((x) => `${N(x.c)}${x.d < 0 ? '减少' : '增加'} ${way(x)}`).join('、')}${refs.length ? `；它的参考单元是${refs.map(N).join('、')}` : ''}。`,
        ),
      );
  }
  if (e.results.some((x) => x.boot)) {
    const b = e.results.filter((x) => x.boot);
    const bc = b.reduce((a, x) => a + x.boot!.corrected, 0) / b.length;
    const ordinary = p.options.super ? T(' of the ordinary scores', '（针对普通得分）') : '';
    out.push(T(`After correction for bias with a smoothed bootstrap${ordinary} (Simar and Wilson, 1998; ${p.options.bootstrap} replications) the mean score was ${num(bc)}. Units whose 95% intervals overlap should not be ranked against each other.`, `用平滑自助法（Simar 和 Wilson，1998；${p.options.bootstrap} 次）校正偏差后${ordinary}，平均得分为 ${num(bc)}。95% 区间相互重叠的单元之间不宜排名。`));
  }
  if (r.m) {
    part = 'time';
    const t = r.m.total;
    const pct = (v: number | null) => (v === null ? '–' : Math.abs(v - 1) < 0.0005 ? '0.0%' : `${v >= 1 ? '+' : '−'}${Math.abs((v - 1) * 100).toFixed(1)}%`);
    const up = (v: number | null) => (v === null ? '–' : `${v >= 1 ? T('rose by', '提高') : T('fell by', '下降')} ${Math.abs((v - 1) * 100).toFixed(1)}%`);
    const lost = r.m.changes.filter((x) => x.m === null).length;
    const best = [...r.m.byUnit].filter((x) => x.m !== null && x.n === r.m!.byPeriod.length).sort((a, b) => b.m! - a.m!);
    const g = p.options.index === 'global' || p.options.measure === 'sbm';
    const whole = lost ? T(' (among those with a value for every period)', '（只比较各期都有值的单元）') : '';
    const drive = t.ec !== null && t.tc !== null && Math.abs(Math.log(t.tc) - Math.log(t.ec)) > 0.002 ? (Math.abs(Math.log(t.tc)) > Math.abs(Math.log(t.ec)) ? T('mainly through technical change, a shift of the frontier', '主要来自技术进步，即前沿面的移动') : T('mainly through efficiency change, the distance to the frontier', '主要来自技术效率变化，即与前沿面距离的变化')) : '';
    const by = r.m.byPeriod.filter((x) => x.m !== null).sort((a, b) => a.m! - b.m!);
    // A chain over changing sets of units would mean nothing
    const total = lost ? null : chain(r.m.byPeriod.map((x) => x.m));
    const [first, last] = [r.m.periods[0], r.m.periods[r.m.periods.length - 1]];
    const span = (x: { from: string; to: string }) => `${x.from}–${x.to}`;
    out.push(
      T(
        `The ${g ? 'global ' : ''}${indexName(p)} index covers the ${r.m.units.length} units observed in every period${r.m.gone.length ? ` (without ${nameList(r.m.gone, zh)})` : ''}. ${lost ? `For ${lost} of ${r.m.changes.length} unit-periods no solution exists; the averages are over the others. ` : ''}Total factor productivity ${up(t.m)} a period on average${r.m.periods.length > 2 && total ? `, ${pct(total)} in all from ${first} to ${last}` : ''}${drive ? `, ${drive}` : ''}: efficiency change contributed ${pct(t.ec)} and technical change ${pct(t.tc)} a period.${by.length > 1 ? ` The strongest rise was in ${span(by[by.length - 1])} (${num(by[by.length - 1].m)}), the ${by[0].m! < 1 ? 'deepest fall' : 'weakest rise'} in ${span(by[0])} (${num(by[0].m)}; efficiency ${num(by[0].ec)}, technology ${num(by[0].tc)}).` : ''}${best.length > 1 ? ` Over the units${whole}, ${best[0].unit} had the highest mean index (${num(best[0].m)}) and ${best[best.length - 1].unit} the lowest (${num(best[best.length - 1].m)}).` : ''}`,
        `${g ? '全局 ' : ''}${indexName(p)} 指数基于每个时期都有数据的 ${r.m.units.length} 个单元${r.m.gone.length ? `（不含${N(nameList(r.m.gone, zh))}）` : ''}。${lost ? `${r.m.changes.length} 个指数值中有 ${lost} 个无可行解，平均值按其余的计算。` : ''}全要素生产率平均每期${up(t.m)}${r.m.periods.length > 2 && total ? `，${first} 至 ${last} 累计 ${pct(total)}` : ''}${drive ? `，${drive}` : ''}：平均每期技术效率变化贡献 ${pct(t.ec)}，技术进步贡献 ${pct(t.tc)}。${by.length > 1 ? `提高最多的时期是 ${span(by[by.length - 1])}（${num(by[by.length - 1].m)}），${by[0].m! < 1 ? '下降最多' : '提高最少'}的是 ${span(by[0])}（${num(by[0].m)}；技术效率变化 ${num(by[0].ec)}，技术进步 ${num(by[0].tc)}）。` : ''}${best.length > 1 ? `各单元中${whole}，平均指数最高的是${N(best[0].unit)}（${num(best[0].m)}），最低的是${N(best[best.length - 1].unit)}（${num(best[best.length - 1].m)}）。` : ''}`,
      ),
    );
  }
  if (r.x) {
    part = 'env';
    const co = coefOf(r.x).slice(1);
    const on = co.filter((q) => q.p !== null && q.p < 0.05);
    const off = co.filter((q) => !on.includes(q));
    const kind = r.x.tobit ? T('A Tobit regression', 'Tobit 回归') : r.x.truncated ? T('A truncated regression', `对 ${r.x.truncated.used} 个无效观测所做的截断回归（Simar 和 Wilson，2007；${r.x.clusters ? '按单元重抽样的' : ''}自助法 ${r.x.truncated.times} 次）`) : T('A linear regression', '线性回归');
    out.push(
      T(
        `${kind} of the scores${r.x.truncated ? ` on the ${r.x.truncated.used} inefficient observations (Simar and Wilson, 2007; ${r.x.truncated.times} bootstrap samples${r.x.clusters ? ' of whole units' : ''})` : ''} was fitted: ${on.length ? on.map((q) => `${q.name} went with ${q.est > 0 ? 'higher' : 'lower'} efficiency (b = ${sig(q.est, 3)}, ${pEq(q.p)})`).join('; ') : 'none of the circumstances examined was significantly related to efficiency'}${on.length && off.length ? `; ${off.map((q) => `${q.name} (${pEq(q.p)})`).join(', ')} ${off.length > 1 ? 'were' : 'was'} not significant` : ''}. These are associations, not proof of a cause.${r.x.clusters && !r.x.truncated ? ` Standard errors are clustered by unit (${r.x.clusters} units, ${r.x.n} observations).` : ''}${r.x.notes.some((q) => q.code === 'repeat') ? ` The ${r.x.n} observations are repeated years of the same units, which this method treats as independent; its standard errors are probably too small.` : ''}${r.x.truncated ? '' : ' The scores share a frontier and are not independent, so the standard errors are approximate.'}`,
        `以效率得分为因变量，${kind}显示，${on.length ? on.map((q) => `${N(q.name)}与效率显著${q.est > 0 ? '正' : '负'}相关（b = ${sig(q.est, 3)}，${pEq(q.p)}）`).join('；') : '所考察的环境变量与效率均无显著关系'}${on.length && off.length ? `；${off.map((q) => `${N(q.name)}（${pEq(q.p)}）`).join('、')}不显著` : ''}。以上是相关关系，不能证明因果。${r.x.clusters && !r.x.truncated ? `标准误按单元聚类（${r.x.clusters} 个单元，${r.x.n} 个观测）。` : ''}${r.x.notes.some((q) => q.code === 'repeat') ? `${r.x.n} 个观测是同一批单元的多年数据，而该方法视其为相互独立，标准误很可能偏小。` : ''}${r.x.truncated ? '' : '各得分共用一个前沿面，彼此不独立，标准误为近似值。'}`,
      ),
    );
  }
  if (r.s) {
    part = 'three';
    const m2 = (l: UnitResult[], f: (x: UnitResult) => number | null) => { const v = l.map(f).filter((q): q is number => q !== null); return v.reduce((a, q) => a + q, 0) / (v.length || 1); };
    const { before: b, after: a } = r.s;
    const line = (f: (x: UnitResult) => number | null) => [num(m2(b, f)), num(m2(a, f))];
    const [c0, c1] = line((x) => x.crs);
    const [v0, v1] = line((x) => x.vrs);
    const [s0, s1] = line((x) => x.scale);
    const edge = r.s.sfa.filter((q) => q.fit && q.fit.gamma > 0.9999).length;
    const fits = r.s.sfa.filter((q) => q.fit).length;
    out.push(
      r.s.moved < 0.001
        ? T(
            `Three-stage DEA (Fried et al., 2002) with ${env.join(', ')} as environmental variables changed nothing here: the stochastic frontier regressions of the input slacks could not separate circumstances and luck from inefficiency (γ = 1 in ${edge} of ${fits} regressions), so the inputs were adjusted by less than 0.1%.${bads.length ? ` ${bads.join(', ')} ${bads.length > 1 ? 'count as inputs' : 'counts as an input'} in the scores but ${bads.length > 1 ? 'are' : 'is'} never adjusted.` : ''} This does not show that circumstances are unimportant; the regression of the scores is the better guide.`,
            `以${joinZh(env)}为环境变量的三阶段 DEA（Fried 等，2002）在这里没有起到调整作用：投入松弛的随机前沿回归无法把环境和运气与管理无效率分开（${fits} 个回归中有 ${edge} 个 γ = 1），投入的调整幅度不到 0.1%。${bads.length ? `${joinZh(bads)}在计算得分时按投入处理，但不作调整。` : ''}这并不说明环境因素不重要，此时应以得分的回归分析为准。`,
          )
        : T(
            `Three-stage DEA (Fried et al., 2002) with ${env.join(', ')} as environmental variables adjusted the inputs for circumstances and luck by stochastic frontier regressions of the input slacks. This method always uses the input-oriented proportional model${bads.length ? ' (undesirable outputs as inputs, which are not adjusted)' : ''}, so its scores differ from those above. Mean technical efficiency went from ${c0} to ${c1}, pure technical efficiency from ${v0} to ${v1} and scale efficiency from ${s0} to ${s1}.${edge ? ` In ${edge} of ${fits} regressions no random noise could be separated (γ = 1), so the adjustment, up to ${(100 * r.s.moved).toFixed(1)}% of an input, cannot be tested and should be reported with caution.` : ''}`,
            `三阶段 DEA（Fried 等，2002）以${joinZh(env)}为环境变量，通过投入松弛的随机前沿回归，对投入作了环境和随机因素的调整。该方法固定使用投入导向的径向模型${bads.length ? '（非期望产出作为投入，但不作调整）' : ''}，因此得分与上文不同。调整后平均综合技术效率由 ${c0} 变为 ${c1}，纯技术效率由 ${v0} 变为 ${v1}，规模效率由 ${s0} 变为 ${s1}。${edge ? `${fits} 个回归中有 ${edge} 个无法分离出随机噪声（γ = 1），调整量（最多为投入的 ${(100 * r.s.moved).toFixed(1)}%）无法检验，报告时请谨慎。` : ''}`,
          ),
    );
  }
  const tidy = (t: string) => t.replace(/([\u4e00-\u9fff])\u0001(?=[!-~])/g, '$1 ').replace(/([!-~])\u0002(?=[\u4e00-\u9fff])/g, '$1 ').replace(/[\u0001\u0002]/g, '');
  return said.map((x) => ({ part: x.part, text: tidy(x.text) }));
}

/** The works behind the methods that were used, for the end of the report. */
export function references(p: Project, r: Results): string[] {
  const o = p.options;
  const l: [boolean, string][] = [
    [o.super && o.measure === 'radial', 'Andersen, P., & Petersen, N. C. (1993). A procedure for ranking efficient units in data envelopment analysis. Management Science, 39(10), 1261–1264.'],
    [true, 'Banker, R. D., Charnes, A., & Cooper, W. W. (1984). Some models for estimating technical and scale inefficiencies in data envelopment analysis. Management Science, 30(9), 1078–1092.'],
    [true, 'Charnes, A., Cooper, W. W., & Rhodes, E. (1978). Measuring the efficiency of decision making units. European Journal of Operational Research, 2(6), 429–444.'],
    [o.measure === 'ddf', 'Chung, Y. H., Färe, R., & Grosskopf, S. (1997). Productivity and undesirable outputs: A directional distance function approach. Journal of Environmental Management, 51(3), 229–240.'],
    [!!r.m, 'Färe, R., Grosskopf, S., Norris, M., & Zhang, Z. (1994). Productivity growth, technical progress, and efficiency change in industrialized countries. American Economic Review, 84(1), 66–83.'],
    [!!r.s, 'Fried, H. O., Lovell, C. A. K., Schmidt, S. S., & Yaisawarng, S. (2002). Accounting for environmental effects and statistical noise in data envelopment analysis. Journal of Productivity Analysis, 17(1–2), 157–174.'],
    [!!r.m && (o.index === 'global' || o.measure === 'sbm'), 'Pastor, J. T., & Lovell, C. A. K. (2005). A global Malmquist productivity index. Economics Letters, 88(2), 266–271.'],
    [r.e.results.some((x) => x.boot), 'Simar, L., & Wilson, P. W. (1998). Sensitivity analysis of efficiency scores: How to bootstrap in nonparametric frontier models. Management Science, 44(1), 49–61.'],
    [!!r.x?.truncated, 'Simar, L., & Wilson, P. W. (2007). Estimation and inference in two-stage, semi-parametric models of production processes. Journal of Econometrics, 136(1), 31–64.'],
    [!!r.x?.tobit, 'Tobin, J. (1958). Estimation of relationships for limited dependent variables. Econometrica, 26(1), 24–36.'],
    [o.measure === 'sbm', 'Tone, K. (2001). A slacks-based measure of efficiency in data envelopment analysis. European Journal of Operational Research, 130(3), 498–509.'],
    [o.measure === 'sbm' && o.super, 'Tone, K. (2002). A slacks-based measure of super-efficiency in data envelopment analysis. European Journal of Operational Research, 143(1), 32–41.'],
  ];
  return l.filter(([on]) => on).map(([, t]) => t);
}

/** R code (package Benchmarking) for the radial scores and the Malmquist index, so that others can check them. */
export function rScript(p: Project): string {
  const q = (s: string) => JSON.stringify(s);
  const { inputs, outputs, bads, unit, period, env } = p.roles;
  const o = p.options;
  const cols = (l: string[]) => `c(${l.map(q).join(', ')})`;
  const ddf = o.measure === 'ddf';
  const file = (p.data?.source || 'data.csv').replace(/\.(xlsx|xls|sav|tsv|txt)$/i, '.csv');
  const xl = /\.xlsx$/i.test(p.data?.source ?? '');
  const lines = [`# ${p.name}`, `# Exported from Effismith ${APP_VERSION}; repeats the main results with R`, `# Put ${xl ? p.data!.source : `the data, saved as ${file},`} into the working folder first`, 'library(Benchmarking)', ...(xl ? [`d <- as.data.frame(readxl::read_excel(${q(p.data!.source)}))`] : [
    // Cells separated by semicolons: then a comma is the decimal sign and points group thousands
    `f <- ${q(file)}; h <- readLines(f, 1, warn = FALSE); semi <- nchar(gsub("[^;]", "", h)) > nchar(gsub("[^,]", "", h))   # cells separated by semicolons?`,
    'd <- if (semi) read.csv2(f, check.names = FALSE, fileEncoding = "UTF-8-BOM", colClasses = "character") else read.csv(f, check.names = FALSE, fileEncoding = "UTF-8-BOM")',
  ])];
  lines.push('num <- function(v) as.numeric(gsub(",", "", v))   # 1,200 is 1200');
  if (!xl) lines.push('if (semi) num <- function(v) { if (any(grepl(",", v))) v <- sub(",", ".", gsub(".", "", v, fixed = TRUE), fixed = TRUE); as.numeric(v) }   # 1.234,5 is 1234.5');
  lines.push(`for (k in ${cols([...inputs, ...outputs, ...bads, ...env])}) if (is.character(d[[k]])) d[[k]] <- suppressWarnings(num(d[[k]]))`);
  for (const x of p.data?.edits ?? []) lines.push(`d[${x.row + 1}, ${q(x.column)}] <- ${x.to === null ? 'NA' : typeof x.to === 'number' ? x.to : q(x.to)}   # corrected by hand, was ${String(x.from ?? 'missing').replace(/[\r\n]/g, ' ')}${x.why ? `: ${x.why.replace(/[\r\n]/g, ' ')}` : ''}`);
  if (p.omit.length) lines.push(`d <- d[-c(${p.omit.map((x) => x.row + 1).join(', ')}), ]   # rows left out by hand`);
  lines.push(`d <- d[complete.cases(d[, ${cols([...inputs, ...outputs, ...bads])}]), ]`);
  const rts = { crs: 'crs', vrs: 'vrs', nirs: 'drs', ndrs: 'irs' }[o.rts];
  const inp = o.orientation !== 'out';
  lines.push('', 'score <- function(d) {', `  X <- as.matrix(d[, ${cols([...inputs, ...(o.measure === 'radial' ? bads : [])])}, drop = FALSE])`, `  Y <- as.matrix(d[, ${cols(outputs)}, drop = FALSE])`);
  if (o.measure === 'radial') lines.push(`  e <- eff(${o.super ? 'sdea' : 'dea'}(X, Y, RTS = ${q(rts)}, ORIENTATION = ${q(inp ? 'in' : 'out')}))`, `  crs <- eff(dea(X, Y, RTS = "crs", ORIENTATION = ${q(inp ? 'in' : 'out')})); vrs <- eff(dea(X, Y, RTS = "vrs", ORIENTATION = ${q(inp ? 'in' : 'out')}))`, inp ? '  data.frame(score = e, technical = crs, pure = vrs, scale = crs / vrs)' : '  data.frame(score = 1 / e, technical = 1 / crs, pure = 1 / vrs, scale = vrs / crs)', '}');
  else if (ddf) {
    // Directional distance function, written out as a linear programme
    const non = o.orientation === 'non';
    lines.pop(), lines.pop(), lines.pop();
    lines.push(`# Largest b: outputs up${bads.length ? ', undesirable outputs down' : ''}${non ? ', inputs down' : ''} by the share b. o: one row, r: rows that span the frontier`, `beta <- function(o, r, rts = ${q(o.rts)}) {`, `  M <- function(d, k) t(as.matrix(d[, k, drop = FALSE])); x <- ${cols(inputs)}; y <- ${cols(outputs)}; u <- ${bads.length ? cols(bads) : 'character(0)'}`, `  A <- rbind(cbind(M(r, x), ${non ? 'M(o, x), -M(o, x)' : '0 * M(o, x), 0 * M(o, x)'}), cbind(M(r, y), -M(o, y), M(o, y)), cbind(M(r, u), M(o, u), -M(o, u)))`, `  dir <- c(rep("<=", length(x)), rep(">=", length(y)), rep(${o.disposal === 'free' ? '"<="' : '"="'}, length(u))); b <- c(M(o, x), M(o, y), M(o, u))`, '  if (rts != "crs") { A <- rbind(A, c(rep(1, nrow(r)), 0, 0)); dir <- c(dir, c(vrs = "=", nirs = "<=", ndrs = ">=")[[rts]]); b <- c(b, 1) }', '  z <- lpSolve::lp("max", c(rep(0, nrow(r)), 1, -1), A, dir, b, scale = 196)', '  if (z$status) NA else z$objval', '}', `score <- function(d) data.frame(score = 1 / (1 + sapply(seq_len(nrow(d)), function(i) beta(d[i, ], d${o.super ? '[-i, ]' : ''}))))`, '');
  } else {
    // The slacks-based measure as a linear programme
    lines.push(`  B <- as.matrix(d[, ${bads.length ? cols(bads) : 'integer(0)'}, drop = FALSE])`, '  sbm <- function(i, J, super) {', '    n <- length(J); m <- ncol(X); s <- ncol(Y); u <- ncol(B); g <- if (super) -1 else 1', '    k <- 1 + n + m + s + u; A <- NULL; dir <- NULL', '    row <- function(v, at) { r <- numeric(k); r[at] <- v; r }', '    for (q in 1:m) { A <- rbind(A, row(c(-X[i, q], X[J, q], g), c(1, 1 + 1:n, 1 + n + q))); dir <- c(dir, if (super) "<=" else "=") }', '    for (q in 1:s) { A <- rbind(A, row(c(-Y[i, q], Y[J, q], -g), c(1, 1 + 1:n, 1 + n + m + q))); dir <- c(dir, if (super) ">=" else "=") }', '    for (q in seq_len(u)) { A <- rbind(A, row(c(-B[i, q], B[J, q], g), c(1, 1 + 1:n, 1 + n + m + s + q))); dir <- c(dir, if (super) "<=" else "=") }');
    if (o.rts !== 'crs') lines.push(`    A <- rbind(A, row(c(-1, rep(1, n)), 1:(1 + n))); dir <- c(dir, ${q({ vrs: '=', nirs: '<=', ndrs: '>=' }[o.rts as 'vrs'] )})`);
    lines.push('    wi <- g / X[i, ] / m; wo <- g * c(1 / Y[i, ], if (u) 1 / B[i, ]) / (s + u)');
    if (o.orientation === 'non') lines.push('    A <- rbind(A, row(c(1, wo), c(1, 1 + n + m + 1:(s + u)))); obj <- row(c(1, -wi), c(1, 1 + n + 1:m))');
    if (o.orientation === 'in') lines.push('    if (super) for (q in 1:(s + u)) { A <- rbind(A, row(1, 1 + n + m + q)); dir <- c(dir, "=") }', '    A <- rbind(A, row(1, 1)); obj <- row(c(1, -wi), c(1, 1 + n + 1:m))');
    if (o.orientation === 'out') lines.push('    if (super) for (q in 1:m) { A <- rbind(A, row(1, 1 + n + q)); dir <- c(dir, "=") }', '    A <- rbind(A, row(1, 1)); obj <- row(-wo, 1 + n + m + 1:(s + u))');
    lines.push('    z <- lpSolve::lp("min", obj, A, c(dir, "="), c(numeric(nrow(A) - 1), 1), scale = 196)', `    if (z$status) NA else ${o.orientation === 'out' ? '1 / (1 - z$objval)' : 'z$objval'}`, '  }', '  N <- nrow(d); e <- sapply(1:N, sbm, J = 1:N, super = FALSE)');
    if (o.super) lines.push('  for (i in which(e > 1 - 1e-6)) e[i] <- sbm(i, setdiff(1:N, i), TRUE)');
    lines.push('  data.frame(score = e)', '}');
  }
  if (period && o.frontier === 'period') lines.push(`result <- do.call(rbind, lapply(split(d, d[[${q(period)}]]), function(g) cbind(g[, ${cols([...(unit ? [unit] : []), period])}, drop = FALSE], score(g))))`);
  else lines.push(`result <- cbind(d[, ${cols([...(unit ? [unit] : []), ...(period ? [period] : [])]) || 'integer(0)'}, drop = FALSE], score(d))`);
  lines.push('print(result, digits = 4, row.names = FALSE)');
  if (period && unit && o.measure === 'radial' && o.index === 'adjacent') lines.push('', '# Malmquist index (units observed in every period)', `m <- malmquist(as.matrix(d[, ${cols([...inputs, ...bads])}]), as.matrix(d[, ${cols(outputs)}]), ID = d[[${q(unit)}]], TIME = d[[${q(period)}]], RTS = "crs", ORIENTATION = ${q(inp ? 'in' : 'out')})`, 'print(data.frame(unit = m$id, period = m$time, tfp = m$m, technical = m$tc, efficiency = m$ec), digits = 4)');
  const cl = !!unit && !!period && o.cluster;
  const u = unit ? q(unit) : '';
  const t = period ? q(period) : '';
  const panel = [`P <- d[d[[${u}]] %in% names(which(table(d[[${u}]]) == length(unique(d[[${t}]])))), ]`, `P <- P[order(P[[${t}]], P[[${u}]]), ]; P <- split(P, P[[${t}]])   # units observed in every period`];
  if (period && unit && ddf && o.index === 'adjacent') lines.push('', `# ${indexName(p)} index, constant returns to scale`, ...panel, 'D <- function(a, r) 1 + sapply(seq_len(nrow(a)), function(i) beta(a[i, ], r, "crs"))', `for (k in seq_along(P)[-1]) { a <- P[[k - 1]]; b <- P[[k]]; aa <- D(a, a); bb <- D(b, b); ec <- aa / bb; m <- sqrt(aa / D(b, a) * D(a, b) / bb); print(data.frame(unit = b[[${u}]], period = b[[${t}]], tfp = m, efficiency = ec, technical = m / ec), digits = 4, row.names = FALSE) }`);
  if (period && unit && o.measure !== 'sbm' && o.index === 'global') lines.push('', `# Global ${indexName(p)} index: one frontier over all periods, constant returns to scale`, ...panel, 'A <- do.call(rbind, P)', ...(ddf ? ['A$g <- 1 / (1 + sapply(seq_len(nrow(A)), function(i) beta(A[i, ], A, "crs")))'] : [`A$g <- eff(dea(as.matrix(A[, ${cols([...inputs, ...bads])}]), as.matrix(A[, ${cols(outputs)}]), RTS = "crs", ORIENTATION = ${q(inp ? 'in' : 'out')}))${inp ? '' : '; A$g <- 1 / A$g'}`]), `G <- split(A, A[[${t}]]); for (k in seq_along(G)[-1]) print(data.frame(unit = G[[k]][[${u}]], period = G[[k]][[${t}]], tfp = G[[k]]$g / G[[k - 1]]$g), digits = 4, row.names = FALSE)`);
  if (o.bootstrap && o.measure === 'radial') lines.push('', '# Bias-corrected scores (random numbers and bandwidth differ, so expect small deviations)', `g <- ${period && o.frontier === 'period' ? `split(d, d[[${q(period)}]])` : 'list(d)'}`, `for (k in g) { b <- dea.boot(as.matrix(k[, ${cols([...inputs, ...bads])}, drop = FALSE]), as.matrix(k[, ${cols(outputs)}, drop = FALSE]), NREP = ${o.bootstrap}, RTS = ${q(rts)}, ORIENTATION = ${q(inp ? 'in' : 'out')}); print(cbind(k[, ${cols([...(unit ? [unit] : []), ...(period ? [period] : [])]) || 'integer(0)'}, drop = FALSE], corrected = b$eff.bc, b$conf.int), digits = 4, row.names = FALSE) }`);
  const not = [...(period && o.measure === 'sbm' ? ['the global Malmquist index'] : []), ...(env.length && o.second === 'truncated' ? ['the truncated regression with bootstrap (see package rDEA)'] : []), ...(env.length ? ['three-stage DEA (see package frontier for its second stage)'] : [])];
  if (not.length) lines.push('', `# Not repeated here: ${not.join('; ')}`);
  // A score that rounding left a hair below 1 is still an efficient one
  if (env.length && o.second === 'tobit' && !o.super) lines.push('', 'result$score[result$score > 1 - 1e-6] <- 1');
  if (env.length && o.second === 'ols') lines.push('', '# Second stage', `o <- order(${period && o.frontier === 'period' ? `d[[${q(period)}]]` : 'seq_len(nrow(d))'}); x <- cbind(result["score"], d[o, ${cols(env)}, drop = FALSE])${cl ? `; id <- d[o, ${u}]` : ''}`, cl ? 'm <- lm(score ~ ., data = x); lmtest::coeftest(m, vcov = sandwich::vcovCL(m, id[complete.cases(x)]), df = length(unique(id)) - 1)   # clustered by unit' : 'summary(lm(score ~ ., data = x))');
  if (env.length && o.second === 'tobit') lines.push('', '# Second stage', `o <- order(${period && o.frontier === 'period' ? `d[[${q(period)}]]` : 'seq_len(nrow(d))'}); x <- cbind(result["score"], d[o, ${cols(env)}, drop = FALSE])${cl ? `; id <- d[o, ${u}]` : ''}`, cl ? `m <- AER::tobit(score ~ ., left = -Inf, right = ${o.super ? 'Inf' : '1'}, data = x); lmtest::coeftest(m, vcov = sandwich::vcovCL(m, id[complete.cases(x)]))   # clustered by unit` : `summary(AER::tobit(score ~ ., left = -Inf, right = ${o.super ? 'Inf' : '1'}, data = x))`);
  return lines.join('\n') + '\n';
}
