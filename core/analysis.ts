// From a project to results: checks of the data, efficiency, change over time, explanations and three-stage DEA.
import { UserError, type Options, type Project } from './model.ts';
import { geomean, malmquist, scaleEfficiency, scores, type Change, type Model, type Scale, type Score, type Unit } from './dea.ts';
import { bootstrap, ols, stochasticFrontier, tobit, truncatedRegression, type Boot, type Frontier, type Ols, type Tobit, type Truncated } from './stats.ts';

export interface Note {
  level: 'warn' | 'info';
  code: string;
  en: string;
  zh: string;
  /** Rows of the data it is about, from 0 */
  rows?: number[];
}
export interface Row {
  /** Row of the data, from 0 */
  row: number;
  unit: string;
  period: string;
  q: Unit;
  env: number[];
}
export interface Prepared {
  rows: Row[];
  periods: string[];
  /** Rows without a complete set of numbers */
  dropped: number[];
  notes: Note[];
}

const list = (l: string[], n = 6) => (l.length > n ? `${l.slice(0, n).join(', ')} …` : l.join(', '));

/** Rows that can be used, with the problems a careful analyst would look for. */
export function prepare(p: Project): Prepared {
  const d = p.data;
  if (!d) throw new UserError('Import data first.', '请先导入数据。');
  const { roles } = p;
  if (!roles.inputs.length || !roles.outputs.length) throw new UserError('Choose at least one input and one output.', '请至少各选一个投入和一个产出。');
  const col = (n: string) => d.columns.find((c) => c.name === n)!.values;
  const n = d.columns[0]?.values.length ?? 0;
  const used = [...roles.inputs, ...roles.outputs, ...roles.bads];
  const quant = [...used, ...roles.env];
  const omit = new Set(p.omit.map((o) => o.row));
  for (const c of quant) {
    const at = col(c).flatMap((v, i) => (typeof v === 'string' && v.trim() !== '' && !omit.has(i) ? [i] : []));
    const cells = at.slice(0, 4).map((i) => ({ i, v: String(col(c)[i]).slice(0, 40) }));
    if (at.length) throw new UserError(`${c} contains text (${cells.map((x) => `“${x.v}” in row ${x.i + 1}`).join(', ')}${at.length > 4 ? ` and ${at.length - 4} more` : ''}), so it cannot be used as a quantity. Correct it, or leave the row out.`, `${c} 里有文字（${cells.map((x) => `第 ${x.i + 1} 行的“${x.v}”`).join('、')}${at.length > 4 ? ` 等 ${at.length} 处` : ''}），不能作为数量使用。请更正，或剔除该行。`);
  }
  const names = roles.unit ? col(roles.unit) : null;
  const times = roles.period ? col(roles.period) : null;
  const rows: Row[] = [];
  const dropped: number[] = [];
  const notes: Note[] = [];
  const num = (c: string, i: number) => {
    const v = col(c)[i];
    return typeof v === 'number' && Number.isFinite(v) ? v : NaN;
  };
  for (let i = 0; i < n; i++) {
    if (omit.has(i)) continue;
    const g = (l: string[]) => l.map((c) => num(c, i));
    const q = { x: g(roles.inputs), y: g(roles.outputs), b: g(roles.bads) };
    if ([...q.x, ...q.y, ...q.b].some(Number.isNaN) || (times && (times[i] === null || times[i] === ''))) {
      dropped.push(i);
      continue;
    }
    rows.push({ row: i, unit: names && names[i] !== null && names[i] !== '' ? String(names[i]) : `#${i + 1}`, period: times ? String(times[i]) : '', q, env: g(roles.env) });
  }
  for (const [k, c] of used.entries()) {
    const neg = rows.filter((r) => [...r.q.x, ...r.q.y, ...r.q.b][k] < 0);
    if (neg.length) throw new UserError(`${c} has negative values (${list(neg.map((r) => r.unit))}). DEA needs quantities of zero or more: use another indicator, or rescale it and say so.`, `${c} 有负值（${list(neg.map((r) => r.unit))}）。DEA 要求数值不小于 0：请换一个指标，或做平移处理并在文中说明。`);
  }
  if (rows.length < 3) throw new UserError('At least three units with complete numbers are needed.', '至少需要三个数据完整的单元。');
  const noInput = rows.filter((r) => r.q.x.every((v) => v === 0));
  const which = (l: Row[]) => list(l.map((r) => `${r.unit}${r.period ? ` ${r.period}` : ''} (row ${r.row + 1})`));
  const whichZh = (l: Row[]) => list(l.map((r) => `${r.unit}${r.period ? ` ${r.period}` : ''}（第 ${r.row + 1} 行）`));
  if (noInput.length) throw new UserError(`${which(noInput)}: all inputs are zero, so nothing can be compared. Correct the values or leave the row out.`, `${whichZh(noInput)} 的所有投入都为 0，无法比较。请更正数值或剔除该行。`);
  const noOut = rows.filter((r) => r.q.y.every((v) => v === 0));
  if (noOut.length) throw new UserError(`${which(noOut)}: all outputs are zero, so nothing can be compared. Correct the values or leave the row out.`, `${whichZh(noOut)} 的所有产出都为 0，无法比较。请更正数值或剔除该行。`);
  const periods = [...new Set(rows.map((r) => r.period))].sort((a, b) => (Number.isFinite(Number(a)) && Number.isFinite(Number(b)) ? Number(a) - Number(b) : a.localeCompare(b)));
  // The same unit twice in a period
  const seen = new Map<string, Row[]>();
  for (const r of rows) seen.set(`${r.period}\u0000${r.unit}`, [...(seen.get(`${r.period}\u0000${r.unit}`) ?? []), r]);
  const twice = [...seen.values()].filter((l) => l.length > 1);
  if (twice.length) notes.push({ level: 'warn', code: 'twice', rows: twice.flatMap((l) => l.map((r) => r.row)), en: `More than one row for ${list(twice.map((l) => `${l[0].unit}${times ? ` ${l[0].period}` : ''} (rows ${l.map((r) => r.row + 1).join(' and ')})`))}.${times ? ' Leave the superfluous row out.' : ' If the rows are years, choose the period column.'}`, zh: `${list(twice.map((l) => `${l[0].unit}${times ? ` ${l[0].period}` : ''}（第 ${l.map((r) => r.row + 1).join('、')} 行）`))} 有不止一行数据。${times ? '请剔除多余的行。' : '如果各行是不同年份，请指定时期列。'}` });
  if (dropped.length) notes.push({ level: 'warn', code: 'dropped', rows: dropped, en: `${dropped.length} row${dropped.length > 1 ? 's were' : ' was'} left out because a number is missing (${list(dropped.map((i) => `row ${i + 1}${names?.[i] ? `, ${names[i]}${times?.[i] ? ` ${times[i]}` : ''}` : ''}`))}).`, zh: `有 ${dropped.length} 行因缺少数值未使用（${list(dropped.map((i) => `第 ${i + 1} 行${names?.[i] ? `，${names[i]}${times?.[i] ? ` ${times[i]}` : ''}` : ''}`))}）。` });
  // A value in the wrong unit or with a slipped decimal point moves the whole frontier
  const mid = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length % 2 ? s[s.length >> 1] : (s[(s.length >> 1) - 1] + s[s.length >> 1]) / 2; };
  const odd: string[] = [];
  const oddRows: number[] = [];
  used.forEach((c, k) => {
    const at = (r: Row) => [...r.q.x, ...r.q.y, ...r.q.b][k];
    const logs = rows.filter((r) => at(r) > 0).map((r) => Math.log(at(r)));
    if (logs.length < 6) return;
    const m0 = mid(logs);
    const spread = 1.4826 * mid(logs.map((v) => Math.abs(v - m0)));
    for (const r of rows) {
      const v = at(r);
      if (!(v > 0)) continue;
      const same = rows.filter((q) => q.unit === r.unit && q !== r && at(q) > 0).map((q) => Math.log(at(q)));
      // Against its own other years when there are some, else against the other units
      const far = same.length >= 2 ? Math.abs(Math.log(v) - mid(same)) > Math.log(8) : Math.abs(Math.log(v) - m0) > Math.max(6 * spread, Math.log(20));
      if (far) oddRows.push(r.row);
      if (far) odd.push(`${c} = ${v} (${r.unit}${r.period ? ` ${r.period}` : ''}, ${'row'} ${r.row + 1})`);
    }
  });
  if (odd.length) notes.push({ level: 'warn', code: 'odd', rows: oddRows, en: `Far from what the other values suggest: ${list(odd, 5)}. A slipped decimal point or another unit? One wrong value can change the scores of many units.`, zh: `与其他数值相差悬殊：${list(odd, 5).replace(/, row /g, '，第 ').replace(/(第 \d+)\)/g, '$1 行)')}。是小数点或单位弄错了吗？一个错误的数值会影响很多单元的得分。` });
  const per = p.options.frontier === 'pooled' ? rows.length : Math.min(...periods.map((t) => rows.filter((r) => r.period === t).length));
  const m = roles.inputs.length;
  const s = roles.outputs.length + roles.bads.length;
  const need = Math.max(m * s, 3 * (m + s));
  if (per < need) notes.push({ level: 'warn', code: 'few', en: `Few units for so many indicators: ${per} units on a frontier, ${m} inputs and ${s} outputs. The usual rule asks for at least ${need}. With too few, many units look efficient only because nothing comparable exists.`, zh: `相对于指标数，单元偏少：每个前沿面 ${per} 个单元，${m} 个投入、${s} 个产出。常用规则要求至少 ${need} 个。单元太少时，很多单元显得有效只是因为没有可比对象。` });
  const zeros = used.filter((c) => rows.some((r) => num(c, r.row) === 0));
  if (zeros.length) notes.push({ level: p.options.measure === 'sbm' ? 'warn' : 'info', code: 'zeros', en: `${list(zeros)} ${zeros.length > 1 ? 'contain' : 'contains'} zeros. Check that they are real and not missing values${p.options.measure === 'sbm' ? '; SBM leaves them out of the average' : ''}.`, zh: `${list(zeros)} 中有 0。请确认是真实的 0 而不是缺失值${p.options.measure === 'sbm' ? '；SBM 计算平均时会略去它们' : ''}。` });
  // More input should go with more output
  const cor = (a: number[], b: number[]) => {
    const ma = a.reduce((x, y) => x + y, 0) / a.length;
    const mb = b.reduce((x, y) => x + y, 0) / b.length;
    let u = 0;
    let v = 0;
    let w = 0;
    a.forEach((x, i) => ((u += (x - ma) * (b[i] - mb)), (v += (x - ma) ** 2), (w += (b[i] - mb) ** 2)));
    return v && w ? u / Math.sqrt(v * w) : 0;
  };
  const wrong: string[] = [];
  roles.inputs.forEach((a, i) => roles.outputs.forEach((b, j) => { const c = cor(rows.map((r) => r.q.x[i]), rows.map((r) => r.q.y[j])); if (c < -0.1) wrong.push(`${a} – ${b} (r = ${c.toFixed(2)})`); }));
  if (wrong.length) notes.push({ level: 'warn', code: 'sign', en: `Negative correlation between an input and an output: ${list(wrong, 4)}. DEA assumes that more input allows more output; check the choice of indicators.`, zh: `投入与产出负相关：${list(wrong, 4)}。DEA 假设投入越多产出越多，请检查指标选择。` });
  if (roles.bads.length && p.options.measure === 'radial') notes.push({ level: 'info', code: 'bads', en: `In the proportional model ${list(roles.bads)} ${roles.bads.length > 1 ? 'are' : 'is'} treated as an input (less is better). SBM and the directional distance function (DDF) handle undesirable outputs directly.`, zh: `径向模型把 ${list(roles.bads)} 当作投入处理（越少越好）。SBM 和方向距离函数（DDF）可以直接处理非期望产出。` });
  return { rows, periods, dropped, notes };
}

export interface UnitResult {
  row: number;
  unit: string;
  period: string;
  /** Score of the chosen model */
  eff: number | null;
  score: Score;
  /** Names of the reference units with weights */
  peers: { unit: string; period: string; w: number }[];
  crs: number | null;
  vrs: number | null;
  scale: number | null;
  rts: Scale | null;
  rank: number | null;
  /** How often it serves as a reference for others */
  used: number;
  boot?: Boot | null;
  /** Efficient beyond comparison: no super-efficiency score exists */
  top?: boolean;
}
export interface Efficiency {
  results: UnitResult[];
  summary: { period: string; n: number; mean: number; sd: number; min: number; efficient: number; crs: number; vrs: number; scale: number }[];
  notes: Note[];
}

const modelOf = (o: Options): Model => ({ measure: o.measure, orientation: o.orientation, rts: o.rts, super: o.super, disposal: o.disposal });
const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN);
const sd = (v: number[]) => (v.length > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean(v)) ** 2, 0) / (v.length - 1)) : NaN);
const num = (v: (number | null)[]) => v.filter((x): x is number => x !== null);
export const isEfficient = (r: Pick<UnitResult, 'eff' | 'top'>) => r.top === true || (r.eff !== null && r.eff >= 1 - 1e-6);

/** Scores of the rows given; every frontier (period, or all together) on its own. */
export function efficiency(p: Project, pre = prepare(p), progress?: (done: number, of: number) => void): Efficiency {
  const o = p.options;
  const groups = o.frontier === 'pooled' || pre.periods.length < 2 ? [pre.rows] : pre.periods.map((t) => pre.rows.filter((r) => r.period === t));
  const notes = [...pre.notes];
  const results: UnitResult[] = [];
  let done = 0;
  const dirty: { unit: string; period: string; free: number }[] = [];
  for (const g of groups) {
    const u = g.map((r) => r.q);
    if (u.length < 2) continue;
    const s = scores(u, modelOf(o));
    const se = scaleEfficiency(u, o);
    if (o.measure === 'ddf' && o.disposal === 'weak' && p.roles.bads.length) scores(u, { ...modelOf(o), super: false, disposal: 'free' }).forEach((x, i) => { if ((s[i].eff === null || s[i].eff! >= 1 - 1e-6) && x.eff !== null && x.eff < 0.99) dirty.push({ unit: g[i].unit, period: g[i].period, free: x.eff }); });
    const used = new Array<number>(u.length).fill(0);
    // With super-efficiency an efficient unit is measured against a frontier without itself: that point is where it would fall behind, not a target, and the units that span it are no examples for it
    if (o.super)
      s.forEach((x, i) => {
        if (x.eff !== null && x.eff <= 1 + 1e-6) return;
        const q = u[i];
        s[i] = { ...x, peers: [], slack: { x: q.x.map(() => 0), y: q.y.map(() => 0), b: q.b.map(() => 0) }, target: { x: [...q.x], y: [...q.y], b: [...q.b] } };
      });
    s.forEach((x, i) => x.peers.forEach((q) => q.j !== i && used[q.j]++));
    const boot = o.bootstrap && o.measure === 'radial' ? bootstrap(u, modelOf(o), o.bootstrap, o.seed, 0.95, (k) => k % 20 === 0 && progress?.(done + k, groups.length * o.bootstrap)) : null;
    done += o.bootstrap;
    const order = s.map((x) => x.eff).filter((v): v is number => v !== null).sort((a, b) => b - a);
    g.forEach((r, i) =>
      results.push({
        row: r.row,
        unit: r.unit,
        period: r.period,
        eff: s[i].eff,
        score: s[i],
        peers: s[i].peers.map((q) => ({ unit: g[q.j].unit, period: g[q.j].period, w: q.w })).sort((a, b) => b.w - a.w),
        ...se[i],
        rank: s[i].eff === null ? null : order.findIndex((v) => v <= s[i].eff! + 1e-9) + 1,
        used: used[i],
        ...(o.super && s[i].eff === null ? { top: true } : {}),
        ...(boot ? { boot: boot[i] } : {}),
      }),
    );
  }
  if (dirty.length) {
    const n = (f: (x: (typeof dirty)[number]) => string) => list([...dirty].sort((a, b) => a.free - b.free).map(f), 5);
    const bads = p.roles.bads.join(', ');
    const zhBads = `${/^[!-~]/.test(bads) ? ' ' : ''}${bads.replace(/, /g, '、')}${/[!-~]$/.test(bads) ? ' ' : ''}`;
    notes.push({ level: 'warn', code: 'dirty', en: `${dirty.length} score${dirty.length > 1 ? 's' : ''} of 1 or more rest${dirty.length > 1 ? '' : 's'} only on the assumption that cutting ${bads} always costs output (weak disposability, usual with this model): ${n((x) => `${x.unit}${x.period ? ` ${x.period}` : ''} (${x.free.toFixed(3)} without it)`)}. Others do better with less ${bads}. Do not call these units efficient without a word on this; the option “undesirable outputs can simply be lower” (free disposability) removes the effect.`, zh: `有 ${dirty.length} 个得分达到 1，只是因为模型假定减少${zhBads}一定要牺牲产出（弱可处置性，这个模型的常用假定）：${n((x) => `${x.unit}${x.period ? ` ${x.period}` : ''}（去掉该假定为 ${x.free.toFixed(3)}）`).replace(/）, /g, '）、')}。其他单元以更少的${zhBads}做得更好。不要不加说明就称它们有效；改用“非期望产出可以自由减少”（强可处置性）可以消除这种影响。` });
  }
  const fail = results.filter((r) => r.eff === null);
  if (fail.length) {
    // One unit in many years is named once
    const by = new Map<string, string[]>();
    for (const r of fail) by.set(r.unit, [...(by.get(r.unit) ?? []), r.period]);
    const en = list([...by].map(([u, t]) => (pre.periods.length < 2 ? u : t.length === pre.periods.length ? `${u} (every period)` : `${u} (${t.join(', ')})`)));
    const zh = list([...by].map(([u, t]) => (pre.periods.length < 2 ? u : t.length === pre.periods.length ? `${u}（所有时期）` : `${u}（${t.join('、')}）`)));
    const way = o.measure === 'radial' ? ['constant returns to scale or SBM', '规模报酬不变或 SBM'] : ['constant returns to scale', '规模报酬不变'];
    notes.push(o.super ? { level: 'warn', code: 'infeasible', en: `No super-efficiency score exists for ${en}: with these returns to scale no combination of the others can match ${fail.length > 1 ? 'them' : 'it'}${o.measure === 'ddf' && o.disposal === 'weak' && p.roles.bads.length ? ' (that includes its undesirable outputs, which count as fixed to the outputs here; it is no praise in itself)' : ''}. Averages leave ${fail.length > 1 ? 'them' : 'it'} out. Report this${o.measure === 'ddf' ? '.' : `, or use ${way[0]}.`}`, zh: `${zh} 没有超效率值：在当前规模报酬假设下，其他单元的任何组合都达不到它的水平，平均得分也不包含它。请在文中说明${o.measure === 'ddf' ? '。' : `，或改用${way[1]}。`}` } : { level: 'warn', code: 'infeasible', en: `No score could be computed for ${en}.`, zh: `${zh} 无法计算得分。` });
  }
  if (o.measure === 'ddf') notes.push({ level: 'info', code: 'ddf', en: `The score is 1 / (1 + β). β is the share by which outputs could rise while ${[...(p.roles.bads.length ? ['undesirable outputs'] : []), ...(o.orientation === 'non' ? ['inputs'] : [])].join(' and ') || 'inputs do not rise'}${p.roles.bads.length || o.orientation === 'non' ? ' fall by the same share' : ''}: β = 1 / score − 1.`, zh: `得分为 1 / (1 + β)。β 是产出可以增加${p.roles.bads.length || o.orientation === 'non' ? `、同时${[...(p.roles.bads.length ? ['非期望产出'] : []), ...(o.orientation === 'non' ? ['投入'] : [])].join('和')}可以减少` : ''}的同一比例：β = 1 / 得分 − 1。` });
  if (results.some((r) => r.boot)) notes.push({ level: 'info', code: 'interval', en: 'The intervals lie below the scores, also for units that score 1, and that is no mistake: the best units in the data are not the best possible, so every score is somewhat too high. The bootstrap estimates by how much.', zh: '区间低于得分（包括得分为 1 的单元），这不是错误：数据中最好的单元并不是可能达到的最好水平，因此所有得分都偏高，自助法估计的正是偏高多少。' });
  const all = results.filter(isEfficient).length;
  if (!o.super && results.length >= 6 && all / results.length > 0.5) notes.push({ level: 'warn', code: 'many', en: `${all} of ${results.length} scores are 1: the model hardly separates the units. Use fewer indicators, or super-efficiency to rank the efficient ones.`, zh: `${results.length} 个得分中有 ${all} 个为 1，模型几乎分不出高低。可以减少指标，或用超效率给有效单元排名。` });
  if (o.bootstrap && o.super && o.measure === 'radial') notes.push({ level: 'info', code: 'superboot', en: 'The bias-corrected scores and intervals refer to the ordinary score (at most 1), not to the super-efficiency score.', zh: '偏差校正得分和区间针对普通效率得分（不超过 1），不是超效率得分。' });
  if (o.bootstrap && o.measure !== 'radial') notes.push({ level: 'info', code: 'noboot', en: 'Bootstrap intervals are available for the proportional model only.', zh: '自助法区间只适用于径向模型。' });
  const summary = (pre.periods.length > 1 ? pre.periods : [pre.periods[0]]).map((t) => {
    const g = results.filter((r) => r.period === t);
    const e = num(g.map((r) => r.eff));
    return { period: t, n: g.length, mean: mean(e), sd: sd(e), min: Math.min(...e), efficient: g.filter(isEfficient).length, crs: mean(num(g.map((r) => r.crs))), vrs: mean(num(g.map((r) => r.vrs))), scale: mean(num(g.map((r) => r.scale))) };
  });
  return { results, summary, notes };
}

/** Another way to measure, for comparison with the chosen one */
export type Variant = Partial<Pick<Options, 'measure' | 'orientation' | 'rts' | 'super'>> & { without?: string[] };
export interface Comparison {
  models: { p: Project; without: string[]; mean: number; efficient: number; /** Spearman correlation of the scores with the first model */ rho: number | null }[];
  /** Observations scored by all models, those whose rank moves most first */
  rows: { unit: string; period: string; eff: number[]; rank: number[]; move: number }[];
  /** Observations without a score in some model */
  lost: number;
}
/** Correlation of ranks, ties averaged. */
export function spearman(a: number[], b: number[]): number | null {
  const rank = (v: number[]) => v.map((x) => v.filter((y) => y < x - 1e-9).length + (v.filter((y) => Math.abs(y - x) <= 1e-9).length + 1) / 2);
  const [p, q] = [rank(a), rank(b)];
  const m = (a.length + 1) / 2;
  let [u, v, w] = [0, 0, 0];
  p.forEach((x, i) => ((u += (x - m) * (q[i] - m)), (v += (x - m) ** 2), (w += (q[i] - m) ** 2)));
  return v && w ? u / Math.sqrt(v * w) : null;
}
/** Do the conclusions depend on the model? The chosen model first, then the variants. */
export function compareModels(p: Project, variants: Variant[], period?: string): Comparison {
  const sets = [{ p, without: [] as string[] }, ...variants.map(({ without = [], ...o }) => {
    const keep = (l: string[]) => l.filter((c) => !without.includes(c));
    const r = p.roles;
    const options = { ...p.options, ...o };
    if (options.measure === 'radial' && options.orientation === 'non') options.orientation = 'in';
    if (options.measure === 'ddf' && options.orientation === 'in') options.orientation = 'out';
    return { p: { ...p, options, roles: { ...r, inputs: keep(r.inputs), outputs: keep(r.outputs), bads: keep(r.bads) } }, without };
  })];
  const res = sets.map((x) => new Map(efficiency({ ...x.p, options: { ...x.p.options, bootstrap: 0 } }).results.filter((r) => period === undefined || r.period === period).map((r) => [r.row, r])));
  const all = [...res[0].keys()];
  const rows = all.filter((k) => res.every((m) => m.get(k) && m.get(k)!.eff !== null));
  const eff = res.map((m) => rows.map((k) => m.get(k)!.eff!));
  return {
    models: sets.map((x, i) => ({ ...x, mean: mean(eff[i]), efficient: eff[i].filter((v) => v >= 1 - 1e-6).length, rho: i ? spearman(eff[0], eff[i]) : null })),
    rows: rows.map((k) => { const l = res.map((m) => m.get(k)!); const rank = l.map((r) => r.rank!); return { unit: l[0].unit, period: l[0].period, eff: l.map((r) => r.eff!), rank, move: Math.max(...rank) - Math.min(...rank) }; }).sort((a, b) => b.move - a.move),
    lost: all.length - rows.length,
  };
}

export interface Productivity {
  units: string[];
  /** Units left out because a period is missing */
  gone: string[];
  periods: string[];
  changes: Change[];
  byPeriod: { from: string; to: string; m: number | null; ec: number | null; tc: number | null; pec: number | null; sec: number | null }[];
  byUnit: { unit: string; /** Pairs of periods with a value */ n: number; m: number | null; ec: number | null; tc: number | null; pec: number | null; sec: number | null }[];
  total: { m: number | null; ec: number | null; tc: number | null; pec: number | null; sec: number | null };
  notes: Note[];
}
/** Averages of the values that exist, all parts from the same units, so that they still multiply up. */
const parts = (all: Change[]) => { const c = all.filter((x) => x.m !== null && x.ec !== null); return { m: geomean(c.map((x) => x.m)), ec: geomean(c.map((x) => x.ec)), tc: geomean(c.map((x) => x.tc)), pec: geomean(c.map((x) => x.pec)), sec: geomean(c.map((x) => x.sec)) }; };

/** Malmquist index of units that are observed in every period. */
export function productivity(p: Project, pre = prepare(p)): Productivity {
  if (pre.periods.length < 2) throw new UserError('Change over time needs a period column with at least two periods.', '分析随时间的变化需要时期列，且至少有两个时期。');
  const at = new Map(pre.rows.map((r) => [`${r.period}\u0000${r.unit}`, r]));
  const names = [...new Set(pre.rows.map((r) => r.unit))];
  const units = names.filter((u) => pre.periods.every((t) => at.has(`${t}\u0000${u}`)));
  const notes: Note[] = [];
  if (units.length < 3) throw new UserError('Fewer than three units are observed in every period.', '在每个时期都有数据的单元不足三个。');
  const gone = names.filter((u) => !units.includes(u));
  if (gone.length) notes.push({ level: 'warn', code: 'unbalanced', en: `${gone.length} unit${gone.length > 1 ? 's are' : ' is'} not observed in every period and left out: ${list(gone)}.`, zh: `有 ${gone.length} 个单元并非每个时期都有数据，未纳入：${list(gone)}。` });
  const panel = pre.periods.map((t) => units.map((u) => at.get(`${t}\u0000${u}`)!.q));
  const o = p.options;
  // Across periods only the proportional measure is always defined; SBM works with one global frontier
  const kind = o.measure === 'sbm' ? 'global' : o.index;
  if (o.measure === 'sbm' && o.index === 'adjacent') notes.push({ level: 'info', code: 'global', en: 'With SBM the index uses one global frontier for all periods.', zh: 'SBM 模型下，指数使用所有时期共同的全局前沿。' });
  const changes = malmquist(panel, o, kind);
  const bad = changes.filter((c) => c.m === null);
  if (bad.length) notes.push({ level: 'warn', code: 'undefined', en: `${bad.length} index value${bad.length > 1 ? 's' : ''} could not be computed, because a unit lies outside what the other period's frontier can describe; the averages are over the other ${changes.length - bad.length}. Say so in the paper.${kind === 'adjacent' ? ' The global frontier always has a solution.' : ''}${o.measure === 'ddf' && o.disposal === 'weak' && kind === 'adjacent' ? ' Free disposability of undesirable outputs also makes this rarer.' : ''}`, zh: `有 ${bad.length} 个指数值无法计算，因为该单元超出了另一时期前沿面能描述的范围；平均值按其余 ${changes.length - bad.length} 个计算，请在文中说明。${kind === 'adjacent' ? '改用全局前沿则总有解。' : ''}` });
  return {
    units,
    gone,
    periods: pre.periods,
    changes,
    byPeriod: pre.periods.slice(1).map((to, t) => ({ from: pre.periods[t], to, ...parts(changes.filter((c) => c.t === t)) })),
    byUnit: units.map((unit, i) => { const l = changes.filter((c) => c.unit === i); return { unit, n: l.filter((c) => c.m !== null).length, ...parts(l) }; }),
    total: parts(changes),
    notes,
  };
}

export interface Explained {
  method: Options['second'];
  tobit?: Tobit;
  ols?: Ols;
  truncated?: Truncated;
  n: number;
  /** Number of units, when the standard errors are clustered by unit */
  clusters?: number;
  notes: Note[];
}
/** Which circumstances go with higher efficiency? */
export function explain(p: Project, pre = prepare(p), e = efficiency({ ...p, options: { ...p.options, bootstrap: 0 } }, pre)): Explained {
  const env = p.roles.env;
  if (!env.length) throw new UserError('Choose at least one environmental variable.', '请至少选择一个环境变量。');
  const rowOf = new Map(pre.rows.map((r) => [r.row, r]));
  const use = e.results.filter((r) => r.eff !== null && !rowOf.get(r.row)!.env.some(Number.isNaN));
  const notes: Note[] = [];
  const lost = e.results.length - use.length;
  if (lost) notes.push({ level: 'warn', code: 'lost', en: `${lost} row${lost > 1 ? 's' : ''} without a score or an environmental value ${lost > 1 ? 'are' : 'is'} not used.`, zh: `有 ${lost} 行没有得分或缺少环境变量，未使用。` });
  if (use.length < env.length + 10) notes.push({ level: 'warn', code: 'small', en: `Only ${use.length} observations for ${env.length} variables: treat the regression with caution.`, zh: `只有 ${use.length} 个观测、${env.length} 个变量，回归结果请谨慎看待。` });
  const y = use.map((r) => r.eff!);
  const X = use.map((r) => [1, ...rowOf.get(r.row)!.env]);
  const names = ['Intercept', ...env];
  const cap = !p.options.super;
  // The same unit in several years is not new evidence every time
  const ids = [...new Set(use.map((r) => r.unit))];
  const again = ids.length < use.length;
  const by = again && p.options.cluster && ids.length > env.length + 2 ? use.map((r) => ids.indexOf(r.unit)) : undefined;
  if (again && !by) notes.push({ level: 'warn', code: 'repeat', en: `${use.length} rows come from only ${ids.length} units, but the standard errors treat them as independent: they are probably too small${p.options.cluster ? '' : '. Cluster them by unit'}.`, zh: `${use.length} 行数据只来自 ${ids.length} 个单元，而标准误把它们当作相互独立，很可能偏小${p.options.cluster ? '' : '。请按单元聚类'}。` });
  notes.push({ level: 'info', code: 'dependent', en: 'Efficiency scores depend on each other, because they share a frontier; the standard errors are therefore approximate (Simar and Wilson, 2007).', zh: '效率得分共用一个前沿面，彼此不独立，因此标准误只是近似值（Simar 和 Wilson，2007）。' });
  if (p.options.second === 'ols') {
    const r = ols(y, X, names, by);
    if (!r) throw new UserError('The environmental variables are redundant (one follows from the others), or there are too few rows.', '环境变量之间存在完全共线，或行数太少。');
    return { method: 'ols', ols: r, n: use.length, ...(by ? { clusters: ids.length } : {}), notes };
  }
  if (p.options.second === 'truncated') {
    if (p.options.super) throw new UserError('The truncated regression needs ordinary scores: switch super-efficiency off.', '截断回归需要普通效率得分：请关闭超效率。');
    const q = truncatedRegression(y, X, names, 1000, p.options.seed, 0.95, by);
    if (!q) throw new UserError('There are too few inefficient units for a truncated regression, or the variables are redundant.', '无效单元太少，无法做截断回归；或变量之间完全共线。');
    return { method: 'truncated', truncated: q, n: use.length, ...(by ? { clusters: ids.length } : {}), notes: notes.filter((k) => k.code !== 'dependent') };
  }
  const r = tobit(y, X, names, cap ? { high: 1 } : {}, by);
  if (!r) throw new UserError('The environmental variables are redundant (one follows from the others), or there are too few rows.', '环境变量之间存在完全共线，或行数太少。');
  if (!r.converged) notes.push({ level: 'warn', code: 'nonconverged', en: 'The estimation did not settle completely; check the variables for extreme values.', zh: '估计没有完全收敛，请检查变量是否有极端值。' });
  return { method: 'tobit', tobit: r, n: use.length, ...(by ? { clusters: ids.length } : {}), notes };
}

export interface ThreeStage {
  /** Slack regressions, one for each input (and period, when frontiers differ) */
  sfa: { period: string; input: string; fit: Frontier | null }[];
  before: UnitResult[];
  after: UnitResult[];
  /** Largest relative change of an input by the adjustment; near zero: the method had nothing to work with */
  moved: number;
  /** Adjusted inputs by row */
  adjusted: Map<number, number[]>;
  notes: Note[];
}
/** Fried and others (2002): slacks are explained by circumstances, noise and inefficiency; inputs are then adjusted to the least favourable conditions. */
export function threeStage(p: Project, pre = prepare(p)): ThreeStage {
  const { env, inputs } = p.roles;
  if (!env.length) throw new UserError('Three-stage DEA needs environmental variables.', '三阶段 DEA 需要环境变量。');
  const rows = pre.rows.filter((r) => !r.env.some(Number.isNaN));
  const notes: Note[] = [];
  if (rows.length < pre.rows.length) notes.push({ level: 'warn', code: 'lost', en: `${pre.rows.length - rows.length} rows lack an environmental value and are not used.`, zh: `有 ${pre.rows.length - rows.length} 行缺少环境变量，未使用。` });
  const opt: Options = { ...p.options, measure: 'radial', orientation: 'in', super: false, bootstrap: 0 };
  const q: Project = { ...p, options: opt };
  const pre1 = { ...pre, rows };
  const before = efficiency(q, pre1);
  const slack = new Map(before.results.map((r) => [r.row, r.score.target.x.map((t, i) => rows.find((x) => x.row === r.row)!.q.x[i] - t)]));
  const groups = opt.frontier === 'pooled' || pre.periods.length < 2 ? [''] : pre.periods;
  const adjusted = new Map(rows.map((r) => [r.row, [...r.q.x]]));
  const sfa: ThreeStage['sfa'] = [];
  for (const t of groups) {
    const g = rows.filter((r) => !t || r.period === t);
    inputs.forEach((input, i) => {
      const y = g.map((r) => Math.max(0, slack.get(r.row)![i]));
      const X = g.map((r) => [1, ...r.env]);
      const fit = y.some((v) => v > 0) ? stochasticFrontier(y, X, ['Intercept', ...env], true) : null;
      sfa.push({ period: t, input, fit });
      if (!fit) return;
      const v = fit.residuals.map((e, k) => e - fit.u[k]);
      const mf = Math.max(...fit.fitted);
      const mv = Math.max(...v);
      g.forEach((r, k) => (adjusted.get(r.row)![i] = r.q.x[i] + (mf - fit.fitted[k]) + (mv - v[k])));
    });
  }
  const moved = Math.max(...rows.flatMap((r) => r.q.x.map((v, i) => (v ? Math.abs(adjusted.get(r.row)![i] / v - 1) : 0))));
  if (p.roles.bads.length) notes.push({ level: 'info', code: 'badsthree', en: `${list(p.roles.bads)} ${p.roles.bads.length > 1 ? 'count as inputs in the scores but are' : 'counts as an input in the scores but is'} not adjusted: the second stage deals with the inputs only (${list(inputs)}).`, zh: `${list(p.roles.bads)} 在计算得分时按投入处理，但不作调整：第二阶段只调整投入（${list(inputs)}）。` });
  const none = sfa.filter((s) => !s.fit);
  if (none.length) notes.push({ level: 'info', code: 'noslack', en: `No slack to explain for ${list(none.map((s) => [s.input, s.period].filter(Boolean).join(' ')))}.`, zh: `${list(none.map((s) => [s.input, s.period].filter(Boolean).join(' ')))} 没有松弛需要解释。` });
  const edge = sfa.filter((s) => s.fit && s.fit.gamma > 0.9999);
  if (edge.length) notes.push({ level: 'warn', code: 'edge', en: `No random noise could be separated from inefficiency (γ = 1) for ${list(edge.map((s) => [s.input, s.period].filter(Boolean).join(' ')))}. This is common when many units have no slack. The adjustment (here up to ${(100 * moved).toFixed(1)}% of an input) then comes without standard errors: report it with caution.`, zh: `${list(edge.map((s) => [s.input, s.period].filter(Boolean).join(' ')))} 无法把随机噪声与管理无效率分开（γ = 1）。很多单元没有松弛时常会这样。此时的调整（这里最多为投入的 ${(100 * moved).toFixed(1)}%）没有标准误可以检验，报告时请谨慎。` });
  const weak = sfa.filter((s) => s.fit && s.fit.lrP > 0.05);
  if (weak.length) notes.push({ level: 'warn', code: 'nosfa', en: `The one-sided test finds no inefficiency term for ${list(weak.map((s) => [s.input, s.period].filter(Boolean).join(' ')))}: there an ordinary regression would do, and the adjustment rests on weak ground.`, zh: `${list(weak.map((s) => [s.input, s.period].filter(Boolean).join(' ')))} 的单边检验没有发现管理无效率项：这里用普通回归即可，调整的依据较弱。` });
  const pre3 = { ...pre1, rows: rows.map((r) => ({ ...r, q: { ...r.q, x: adjusted.get(r.row)! } })) };
  const after = efficiency(q, pre3);
  return { sfa, before: before.results, after: after.results, adjusted, moved, notes: [...pre.notes.filter((n) => n.code !== 'zeros'), ...notes] };
}
