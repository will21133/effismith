// Results as text and tables for a paper, in English or Chinese, and an R script that repeats the main scores.
import { APP_VERSION, type Project } from './model.ts';
import { isEfficient, type Efficiency, type Explained, type Productivity, type ThreeStage, type UnitResult } from './analysis.ts';
import type { Coefficient } from './stats.ts';

export type Lang = 'en' | 'zh';
export interface Table {
  title: string;
  rows: string[][];
  note?: string;
  /** Short name for an Excel sheet */
  sheet?: string;
}

export const num = (v: number | null | undefined, d = 3) => (v === null || v === undefined || !Number.isFinite(v) ? '–' : (v < 0 && Number(Math.abs(v).toFixed(d)) !== 0 ? '−' : '') + Math.abs(v).toFixed(d));
/** About `s` significant digits. */
export const sig = (v: number | null | undefined, s = 4): string => {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  if (Math.abs(v) < 1e-12) return '0';
  const a = Math.abs(v);
  if (a >= 1e9 || a < 1e-5) return `${v < 0 ? '−' : ''}${a.toExponential(s - 1).replace('e+', '×10^').replace('e-', '×10^−')}`;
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
  const base = o.measure === 'sbm' ? 'SBM' : o.rts === 'crs' ? 'CCR' : o.rts === 'vrs' ? 'BCC' : zh ? '径向 DEA' : 'radial DEA';
  const bad = o.measure === 'sbm' && p.roles.bads.length ? (zh ? '含非期望产出的' : ' with undesirable outputs') : '';
  return zh ? `${ori}${o.super ? '超效率' : ''}${bad}${base} 模型（${rts}）` : `${ori} ${o.super ? 'super-efficiency ' : ''}${base} model${bad} (${rts})`;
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
    sheet: zh ? '效率得分' : 'Scores',
    rows: [
      [unit, ...(many ? [p.roles.period!] : []), zh ? '得分' : 'Score', zh ? '排名' : 'Rank', zh ? '综合效率（CRS）' : 'Technical (CRS)', zh ? '纯技术效率（VRS）' : 'Pure technical (VRS)', zh ? '规模效率' : 'Scale', zh ? '规模报酬' : 'Returns to scale', zh ? '被参考次数' : 'Reference for', ...(boot ? [zh ? '偏差校正得分' : 'Bias-corrected', '95% CI'] : [])],
      ...e.results.map((r) => [r.unit, ...(many ? [r.period] : []), num(r.eff), r.rank === null ? '–' : String(r.rank), num(r.crs), num(r.vrs), num(r.scale), rtsName(r.rts, lang), String(r.used), ...(boot ? [num(r.boot?.corrected), r.boot ? `[${num(r.boot.lo)}, ${num(r.boot.hi)}]` : '–'] : [])]),
    ],
    note: `${zh ? '得分模型：' : 'Score: '}${modelName(p, lang)}${zh ? '。综合效率 = 纯技术效率 × 规模效率。' : '. Technical = pure technical × scale efficiency.'}`,
  };
}
export function summaryTable(p: Project, e: Efficiency, lang: Lang): Table {
  const zh = lang === 'zh';
  return {
    title: zh ? '各时期平均效率' : 'Average efficiency by period',
    sheet: zh ? '平均效率' : 'Averages',
    rows: [
      [p.roles.period ?? (zh ? '时期' : 'Period'), 'n', zh ? '平均得分' : 'Mean score', 'SD', zh ? '最小' : 'Min', zh ? '有效单元数' : 'Efficient units', zh ? '综合效率' : 'Technical', zh ? '纯技术效率' : 'Pure technical', zh ? '规模效率' : 'Scale'],
      ...e.summary.map((s) => [s.period || (zh ? '全部' : 'All'), String(s.n), num(s.mean), num(s.sd), num(s.min), String(s.efficient), num(s.crs), num(s.vrs), num(s.scale)]),
    ],
  };
}
/** Actual and target values, for the units that can improve. */
export function targetTable(p: Project, e: Efficiency, lang: Lang): Table {
  const zh = lang === 'zh';
  const many = new Set(e.results.map((r) => r.period)).size > 1;
  const { inputs, outputs, bads } = p.roles;
  const rows: string[][] = [];
  for (const r of e.results) {
    if (r.eff === null) continue;
    const col = (l: string[], k: 'x' | 'y' | 'b') => l.map((c, i) => ({ c, t: r.score.target[k][i], s: r.score.slack[k][i], k }));
    const cells = [...col(inputs, 'x'), ...col(outputs, 'y'), ...col(bads, 'b')];
    rows.push([who(r, many), num(r.eff), ...cells.map(({ c, t }) => { const a = p.data!.columns.find((q) => q.name === c)!.values[r.row] as number; const d = a ? (100 * (t - a)) / a : 0; return `${sig(t)}${Math.abs(d) >= 0.05 ? ` (${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(1)}%)` : ''}`; }), r.peers.filter((q) => !(q.unit === r.unit && q.period === r.period)).slice(0, 6).map((q) => `${who(q, many && p.options.frontier === 'pooled')} (${num(q.w, 2)})`).join(', ') || '–']);
  }
  return {
    title: zh ? '目标值与参考单元' : 'Targets and reference units',
    sheet: zh ? '目标值' : 'Targets',
    rows: [[p.roles.unit ?? (zh ? '单元' : 'Unit'), zh ? '得分' : 'Score', ...inputs.map((c) => `${c} (${zh ? '投入' : 'in'})`), ...outputs.map((c) => `${c} (${zh ? '产出' : 'out'})`), ...bads.map((c) => `${c} (${zh ? '非期望' : 'undesirable'})`), zh ? '参考单元（权重）' : 'Reference units (weight)'], ...rows],
    note: zh ? '目标值：达到有效时的数值；括号内为相对现值的变化。' : 'Target: the value at which the unit would be efficient; in brackets the change from the present value.',
  };
}
export function productivityTables(p: Project, m: Productivity, lang: Lang): Table[] {
  const zh = lang === 'zh';
  const head = [zh ? '技术效率变化' : 'Efficiency change', zh ? '技术进步' : 'Technical change', zh ? '纯技术效率变化' : 'Pure efficiency change', zh ? '规模效率变化' : 'Scale change', zh ? '全要素生产率' : 'Malmquist (TFP)'];
  const cells = (x: { m: number | null; ec: number | null; tc: number | null; pec: number | null; sec: number | null }) => [num(x.ec), num(x.tc), num(x.pec), num(x.sec), num(x.m)];
  const note = zh ? '大于 1 表示提高。平均值为几何平均。全要素生产率 = 技术效率变化 × 技术进步；技术效率变化 = 纯技术效率变化 × 规模效率变化。' : 'Above 1: improvement. Averages are geometric means. TFP = efficiency change × technical change; efficiency change = pure efficiency change × scale change.';
  return [
    { title: zh ? '各时期的 Malmquist 指数' : 'Malmquist index by period', sheet: zh ? '指数-时期' : 'Index by period', rows: [[zh ? '时期' : 'Period', ...head], ...m.byPeriod.map((x) => [`${x.from}–${x.to}`, ...cells(x)]), [zh ? '平均' : 'Mean', ...cells(m.total)]], note },
    { title: zh ? '各单元的 Malmquist 指数（各时期平均）' : 'Malmquist index by unit (mean over the periods)', sheet: zh ? '指数-单元' : 'Index by unit', rows: [[p.roles.unit ?? (zh ? '单元' : 'Unit'), ...head], ...m.byUnit.map((x) => [x.unit, ...cells(x)]), [zh ? '平均' : 'Mean', ...cells(m.total)]], note },
  ];
}
const coefRows = (c: Coefficient[], zh: boolean) => c.map((x) => [x.name === 'Intercept' && zh ? '常数项' : x.name, sig(x.est) + star(x.p), sig(x.se, 3), num(x.z, 2), pText(x.p)]);
export function explainTable(p: Project, x: Explained, lang: Lang): Table {
  const zh = lang === 'zh';
  const c = x.tobit?.coef ?? x.ols!.coef;
  const t = x.tobit;
  return {
    title: zh ? `效率的影响因素（${t ? 'Tobit' : 'OLS'} 回归）` : `What goes with efficiency (${t ? 'Tobit' : 'OLS'} regression)`,
    sheet: zh ? '影响因素' : 'Regression',
    rows: [[zh ? '变量' : 'Variable', zh ? '系数' : 'Coefficient', 'SE', t ? 'z' : 't', 'p'], ...coefRows(c, zh)],
    note: `${zh ? `因变量：${modelName(p, lang)}的得分。n = ${x.n}` : `Dependent variable: score of the ${modelName(p, lang)}. n = ${x.n}`}${t ? `${zh ? `，其中 ${t.censored.high} 个在上限 1 处截尾` : `, ${t.censored.high} of them censored at 1`}; σ = ${sig(t.sigma, 3)}; log L = ${num(t.logLik, 2)}${t.lr !== null ? `; LR χ²(${c.length - 1}) = ${num(t.lr, 2)}, ${pEq(t.lrP)}` : ''}` : `; R² = ${num(x.ols!.r2)}`}. * p < .10, ** p < .05, *** p < .01.`,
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
      title: zh ? '第二阶段：投入松弛的随机前沿回归' : 'Second stage: stochastic frontier regression of input slacks',
      sheet: zh ? '第二阶段SFA' : 'Stage 2 SFA',
      rows: [
        [zh ? '投入松弛' : 'Slack of', ...(many && fits.some((q) => q.period) ? [p.roles.period!] : []), ...env.map((v) => (v === 'Intercept' && zh ? '常数项' : v)), 'σ²', 'γ', zh ? '单边 LR' : 'One-sided LR', 'log L'],
        ...fits.map((q) => [q.input, ...(many && fits.some((o) => o.period) ? [q.period] : []), ...env.map((_, i) => `${sig(q.fit!.coef[i].est, 3)}${star(q.fit!.coef[i].p)}${q.fit!.coef[i].z === null ? '' : ` (${num(q.fit!.coef[i].z, 2)})`}`), sig(q.fit!.sigma2, 3), num(q.fit!.gamma), `${num(q.fit!.lr, 2)}${star(q.fit!.lrP)}`, num(q.fit!.logLik, 1)]),
      ],
      note: zh ? '括号内为 z 值。正系数表示该变量增大时投入浪费增多。* p < .10，** p < .05，*** p < .01。' : 'z values in brackets. A positive coefficient means more waste of the input when the variable is larger. * p < .10, ** p < .05, *** p < .01.',
    });
  const b = new Map(r.before.map((x) => [x.row, x]));
  out.push({
    title: zh ? '调整前后的效率（投入导向 DEA）' : 'Efficiency before and after the adjustment (input-oriented DEA)',
    sheet: zh ? '三阶段对比' : 'Stages 1 and 3',
    rows: [
      [p.roles.unit ?? (zh ? '单元' : 'Unit'), ...(many ? [p.roles.period!] : []), ...(zh ? ['第一阶段综合', '纯技术', '规模', '第三阶段综合', '纯技术', '规模', '规模报酬'] : ['Stage 1 technical', 'Pure', 'Scale', 'Stage 3 technical', 'Pure', 'Scale', 'Returns to scale'])],
      ...r.after.map((x) => { const q = b.get(x.row)!; return [x.unit, ...(many ? [x.period] : []), num(q.crs), num(q.vrs), num(q.scale), num(x.crs), num(x.vrs), num(x.scale), rtsName(x.rts, lang)]; }),
    ],
    note: zh ? '第三阶段：把所有单元调整到最不利的环境和运气之后重新计算。' : 'Stage 3: all units put into the least favourable circumstances and luck, then scored again.',
  });
  return out;
}

const nameList = (l: string[], zh: boolean, n = 8) => (l.length > n ? `${l.slice(0, n).join(zh ? '、' : ', ')}${zh ? ` 等 ${l.length} 个` : ` and ${l.length - n} others`}` : l.join(zh ? '、' : ', '));
/** A methods and results text with the numbers filled in; paragraphs are separated by an empty line. */
export function reportText(p: Project, r: { e: Efficiency; m?: Productivity | null; x?: Explained | null; s?: ThreeStage | null }, lang: Lang): string {
  const zh = lang === 'zh';
  const { e } = r;
  const { inputs, outputs, bads, env } = p.roles;
  const out: string[] = [];
  const scoresOf = e.results.filter((x) => x.eff !== null);
  const eff = scoresOf.filter(isEfficient);
  const avg = scoresOf.reduce((a, x) => a + x.eff!, 0) / scoresOf.length;
  const units = new Set(e.results.map((x) => x.unit)).size;
  const periods = e.summary.length;
  const low = [...scoresOf].sort((a, b) => a.eff! - b.eff!)[0];
  const omit = p.omit.length ? (zh ? `剔除了 ${p.omit.length} 行（${p.omit.map((o) => o.why || '【请注明原因】').join('；')}）。` : ` ${p.omit.length} row${p.omit.length > 1 ? 's were' : ' was'} left out (${p.omit.map((o) => o.why || '[give the reason]').join('; ')}).`) : '';
  out.push(
    zh
      ? `采用${modelName(p, lang)}测算 ${units} 个单元${periods > 1 ? `在 ${e.summary[0].period}–${e.summary[periods - 1].period} 年（期）` : ''}的效率，投入指标为${inputs.join('、')}，产出指标为${outputs.join('、')}${bads.length ? `，非期望产出为${bads.join('、')}` : ''}。${periods > 1 ? (p.options.frontier === 'pooled' ? '所有时期共用一个前沿面。' : '每个时期分别构造前沿面。') : ''}计算使用 Effismith ${APP_VERSION}。${omit}`
      : `The efficiency of ${units} units${periods > 1 ? ` in ${e.summary[0].period} to ${e.summary[periods - 1].period}` : ''} was measured with ${/^[aeiou]/.test(modelName(p, lang)) ? 'an' : 'a'} ${modelName(p, lang)}. Inputs: ${inputs.join(', ')}; outputs: ${outputs.join(', ')}${bads.length ? `; undesirable outputs: ${bads.join(', ')}` : ''}.${periods > 1 ? (p.options.frontier === 'pooled' ? ' All periods share one frontier.' : ' Every period has its own frontier.') : ''} The calculations were done in Effismith ${APP_VERSION}.${omit}`,
  );
  const many = periods > 1;
  const c = e.results.filter((x) => x.scale !== null);
  const share = (k: UnitResult['rts']) => c.filter((x) => x.rts === k).length;
  const mean = (f: (x: UnitResult) => number | null) => c.reduce((a, x) => a + f(x)!, 0) / (c.length || 1);
  out.push(
    zh
      ? `平均得分为 ${num(avg)}；${scoresOf.length} 个得分中有 ${eff.length} 个${p.options.super ? '达到或超过' : '等于'} 1${eff.length && eff.length <= 12 && !many ? `（${nameList(eff.map((x) => x.unit), zh, 12)}）` : ''}，最低的是 ${who(low, many)}（${num(low.eff)}）。综合技术效率平均为 ${num(mean((x) => x.crs))}，分解为纯技术效率 ${num(mean((x) => x.vrs))} 和规模效率 ${num(mean((x) => x.scale))}，${mean((x) => x.vrs) < mean((x) => x.scale) ? '无效率主要来自管理和技术，而不是规模' : '无效率主要来自规模，而不是管理和技术'}。规模报酬递增、不变、递减的分别有 ${share('increasing')}、${share('constant')}、${share('decreasing')} 个。`
      : `The mean score was ${num(avg)}; ${eff.length} of ${scoresOf.length} scores ${p.options.super ? 'reached 1 or more' : 'were 1'}${eff.length && eff.length <= 12 && !many ? ` (${nameList(eff.map((x) => x.unit), zh, 12)})` : ''}, and the lowest was ${who(low, many)} (${num(low.eff)}). Technical efficiency averaged ${num(mean((x) => x.crs))}, made up of pure technical efficiency (${num(mean((x) => x.vrs))}) and scale efficiency (${num(mean((x) => x.scale))}): inefficiency came mainly from ${mean((x) => x.vrs) < mean((x) => x.scale) ? 'management and technique rather than scale' : 'scale rather than management and technique'}. Returns to scale were increasing for ${share('increasing')}, constant for ${share('constant')} and decreasing for ${share('decreasing')}.`,
  );
  if (e.results.some((x) => x.boot)) {
    const b = e.results.filter((x) => x.boot);
    out.push(zh ? `用平滑自助法（Simar 和 Wilson，1998；${p.options.bootstrap} 次）校正偏差后，平均得分为 ${num(b.reduce((a, x) => a + x.boot!.corrected, 0) / b.length)}。` : `After correction for bias with a smoothed bootstrap (Simar and Wilson, 1998; ${p.options.bootstrap} replications) the mean score was ${num(b.reduce((a, x) => a + x.boot!.corrected, 0) / b.length)}.`);
  }
  if (r.m) {
    const t = r.m.total;
    const pct = (v: number | null) => (v === null ? '–' : `${v >= 1 ? (zh ? '提高' : 'rose by') : zh ? '下降' : 'fell by'} ${Math.abs((v - 1) * 100).toFixed(1)}%`);
    const best = [...r.m.byUnit].filter((x) => x.m !== null).sort((a, b) => b.m! - a.m!);
    const drive = t.ec !== null && t.tc !== null ? (Math.abs(Math.log(t.tc)) > Math.abs(Math.log(t.ec)) ? (zh ? '技术进步（前沿面移动）' : 'technical change (a shift of the frontier)') : zh ? '技术效率变化（追赶）' : 'efficiency change (catching up)') : '';
    const g = p.options.index === 'global' || p.options.measure === 'sbm';
    out.push(
      zh
        ? `${g ? '全局 ' : ''}Malmquist 指数显示，全要素生产率年均${pct(t.m)}，其中技术效率${pct(t.ec)}，技术${pct(t.tc)}，变化主要来自${drive}。${best.length > 1 ? `提高最多的是 ${best[0].unit}（${num(best[0].m)}），最少的是 ${best[best.length - 1].unit}（${num(best[best.length - 1].m)}）。` : ''}`
        : `According to the ${g ? 'global ' : ''}Malmquist index total factor productivity ${pct(t.m)} a period on average; efficiency ${pct(t.ec)} and technology ${pct(t.tc)}, so the change came mainly from ${drive}. ${best.length > 1 ? `${best[0].unit} gained most (${num(best[0].m)}), ${best[best.length - 1].unit} least (${num(best[best.length - 1].m)}).` : ''}`,
    );
  }
  if (r.x) {
    const co = (r.x.tobit?.coef ?? r.x.ols!.coef).slice(1);
    const on = co.filter((q) => q.p !== null && q.p < 0.05);
    const off = co.filter((q) => !on.includes(q));
    out.push(
      zh
        ? `${r.x.tobit ? 'Tobit' : 'OLS'} 回归显示，${on.length ? on.map((q) => `${q.name} 与效率${q.est > 0 ? '正' : '负'}相关（b = ${sig(q.est, 3)}，${pEq(q.p)}）`).join('；') : '所考察的环境变量与效率均无显著关系'}${on.length && off.length ? `；${off.map((q) => q.name).join('、')} 不显著` : ''}。`
        : `In a ${r.x.tobit ? 'Tobit' : 'linear'} regression ${on.length ? on.map((q) => `${q.name} went with ${q.est > 0 ? 'higher' : 'lower'} efficiency (b = ${sig(q.est, 3)}, ${pEq(q.p)})`).join('; ') : 'none of the circumstances examined was significantly related to efficiency'}${on.length && off.length ? `; ${off.map((q) => q.name).join(', ')} ${off.length > 1 ? 'were' : 'was'} not significant` : ''}.`,
    );
  }
  if (r.s) {
    const m2 = (l: UnitResult[], f: (x: UnitResult) => number | null) => { const v = l.map(f).filter((q): q is number => q !== null); return v.reduce((a, q) => a + q, 0) / (v.length || 1); };
    const { before: b, after: a } = r.s;
    out.push(
      zh
        ? `三阶段 DEA（Fried 等，2002）以${env.join('、')}为环境变量，用随机前沿模型剔除环境和随机因素。调整后平均综合技术效率由 ${num(m2(b, (x) => x.crs))} 变为 ${num(m2(a, (x) => x.crs))}，纯技术效率由 ${num(m2(b, (x) => x.vrs))} 变为 ${num(m2(a, (x) => x.vrs))}，规模效率由 ${num(m2(b, (x) => x.scale))} 变为 ${num(m2(a, (x) => x.scale))}。`
        : `Three-stage DEA (Fried et al., 2002) with ${env.join(', ')} as environmental variables removed the influence of circumstances and luck by stochastic frontier regressions of the input slacks. Mean technical efficiency went from ${num(m2(b, (x) => x.crs))} to ${num(m2(a, (x) => x.crs))}, pure technical efficiency from ${num(m2(b, (x) => x.vrs))} to ${num(m2(a, (x) => x.vrs))} and scale efficiency from ${num(m2(b, (x) => x.scale))} to ${num(m2(a, (x) => x.scale))}.`,
    );
  }
  return out.join('\n\n');
}

/** R code (package Benchmarking) for the radial scores and the Malmquist index, so that others can check them. */
export function rScript(p: Project): string {
  const q = (s: string) => JSON.stringify(s);
  const { inputs, outputs, bads, unit, period, env } = p.roles;
  const o = p.options;
  const cols = (l: string[]) => `c(${l.map(q).join(', ')})`;
  const file = (p.data?.source || 'data.csv').replace(/\.(xlsx|xls|sav|tsv|txt)$/i, '.csv');
  const lines = [`# ${p.name}`, `# Exported from Effismith ${APP_VERSION}; repeats the main results with R`, `# Save the data as ${file} in the working folder first`, 'library(Benchmarking)', `d <- read.csv(${q(file)}, check.names = FALSE, fileEncoding = "UTF-8-BOM")`];
  if (p.omit.length) lines.push(`d <- d[-c(${p.omit.map((x) => x.row + 1).join(', ')}), ]   # rows left out by hand`);
  lines.push(`d <- d[complete.cases(d[, ${cols([...inputs, ...outputs, ...bads])}]), ]`);
  const rts = { crs: 'crs', vrs: 'vrs', nirs: 'drs', ndrs: 'irs' }[o.rts];
  const inp = o.orientation !== 'out';
  lines.push('', 'score <- function(d) {', `  X <- as.matrix(d[, ${cols([...inputs, ...(o.measure === 'radial' ? bads : [])])}, drop = FALSE])`, `  Y <- as.matrix(d[, ${cols(outputs)}, drop = FALSE])`);
  if (o.measure === 'radial') lines.push(`  e <- eff(${o.super ? 'sdea' : 'dea'}(X, Y, RTS = ${q(rts)}, ORIENTATION = ${q(inp ? 'in' : 'out')}))`, `  crs <- eff(dea(X, Y, RTS = "crs", ORIENTATION = ${q(inp ? 'in' : 'out')})); vrs <- eff(dea(X, Y, RTS = "vrs", ORIENTATION = ${q(inp ? 'in' : 'out')}))`, inp ? '  data.frame(score = e, technical = crs, pure = vrs, scale = crs / vrs)' : '  data.frame(score = 1 / e, technical = 1 / crs, pure = 1 / vrs, scale = vrs / crs)', '}');
  else {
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
  if (env.length && o.second === 'tobit') lines.push('', '# Second stage', `x <- cbind(result["score"], d[order(${period && o.frontier === 'period' ? `d[[${q(period)}]]` : 'seq_len(nrow(d))'}), ${cols(env)}, drop = FALSE])`, `summary(AER::tobit(score ~ ., left = -Inf, right = ${o.super ? 'Inf' : '1'}, data = x))`);
  return lines.join('\n') + '\n';
}
