// Data envelopment analysis: radial (CCR, BCC), slacks-based (SBM, Tone 2001), directional distance function (Chung, Färe and Grosskopf 1997), with undesirable outputs and super-efficiency.
import { solveLP } from './lp.ts';

/** One unit's quantities: inputs, desirable and undesirable outputs. */
export interface Unit {
  x: number[];
  y: number[];
  /** Undesirable outputs, for example emissions */
  b: number[];
}
export type Rts = 'crs' | 'vrs' | 'nirs' | 'ndrs';
export interface Model {
  /** ddf: outputs up and undesirable outputs down by the same share; `non` also takes inputs down */
  measure: 'radial' | 'sbm' | 'ddf';
  orientation: 'in' | 'out' | 'non';
  rts: Rts;
  /** Leave the unit out of its own reference set, so that efficient units can be ranked */
  super?: boolean;
  /** Directional distance only. weak: cutting undesirable outputs costs outputs (equality). free: they can simply be lower */
  disposal?: 'weak' | 'free';
}
export interface Score {
  /** 1 = efficient; above 1 only with super-efficiency or against another period. null: no solution */
  eff: number | null;
  /** Reference units and their weights */
  peers: { j: number; w: number }[];
  /** Excess of inputs and undesirable outputs, shortfall of outputs, after the proportional part */
  slack: { x: number[]; y: number[]; b: number[] };
  /** Values that would make the unit efficient */
  target: { x: number[]; y: number[]; b: number[] };
  /** Σλ */
  sum: number;
}

const zero = (n: number) => new Array<number>(n).fill(0);
const none = (o: Unit): Score => ({ eff: null, peers: [], slack: { x: zero(o.x.length), y: zero(o.y.length), b: zero(o.b.length) }, target: { x: o.x.map(() => NaN), y: o.y.map(() => NaN), b: o.b.map(() => NaN) }, sum: NaN });
const clean = (v: number, size: number) => (Math.abs(v) < 1e-7 * Math.max(1e-300, Math.abs(size)) ? 0 : v);

/** Builds constraint columns row by row. */
class Rows {
  cols: Float64Array[] = [];
  c: number[] = [];
  m: number;
  constructor(m: number) {
    this.m = m;
  }
  add(entries: [number, number][], cost = 0): number {
    const v = new Float64Array(this.m);
    for (const [i, a] of entries) v[i] += a;
    this.cols.push(v);
    this.c.push(cost);
    return this.cols.length - 1;
  }
}

/** Σλ against one: equality for variable returns, an inequality with a slack for the others. */
function returns(R: Rows, rts: Rts, row: number) {
  if (rts === 'nirs') R.add([[row, 1]]);
  if (rts === 'ndrs') R.add([[row, -1]]);
}

/** Efficiency of `o` against the technology spanned by `ref`; `skip` leaves one reference unit out. */
/** `quick`: only the score, without slacks and targets. */
export function evaluate(o: Unit, ref: Unit[], q: Model, skip = -1, quick = false): Score {
  if (q.measure === 'ddf') return directional(o, ref, q, skip, quick);
  return q.measure === 'radial' ? radial(o, ref, q, skip, quick) : q.super ? superSbm(o, ref, q, skip) : sbm(o, ref, q, skip);
}

function radial(o: Unit, ref: Unit[], q: Model, skip: number, quick: boolean, memo?: { basis?: number[] }): Score {
  const { rts } = q;
  const inp = q.orientation !== 'out';
  // Undesirable outputs count as inputs here: less of them is better
  const X = (u: Unit) => [...u.x, ...u.b];
  const xo = X(o);
  const m = xo.length;
  const s = o.y.length;
  const n = m + s + (rts === 'crs' ? 0 : 1);
  const idx = ref.map((_, j) => j).filter((j) => j !== skip);
  const lam = (R: Rows) => idx.map((j) => R.add([...X(ref[j]).map((v, i): [number, number] => [i, v]), ...ref[j].y.map((v, r): [number, number] => [m + r, v]), ...(rts === 'crs' ? [] : ([[m + s, 1]] as [number, number][]))]));
  const build = (theta: number | null) => {
    const R = new Rows(n);
    const l = lam(R);
    const sx = xo.map((_, i) => R.add([[i, 1]], theta === null ? 0 : -1));
    const sy = o.y.map((_, r) => R.add([[m + r, -1]], theta === null ? 0 : -1));
    const one = rts === 'crs' ? [] : [1];
    if (one.length) returns(R, rts, m + s);
    if (theta === null) {
      const t = inp ? R.add(xo.map((v, i) => [i, -v]), 1) : R.add(o.y.map((v, r) => [m + r, -v]), -1);
      const b = inp ? [...zero(m), ...o.y, ...one] : [...xo, ...zero(s), ...one];
      const r = solveLP({ cols: R.cols, c: R.c, b }, memo?.basis);
      if (memo) memo.basis = r.basis;
      return { r, l, sx, sy, t };
    }
    const b = inp ? [...xo.map((v) => v * theta), ...o.y, ...one] : [...xo, ...o.y.map((v) => v * theta), ...one];
    return { r: solveLP({ cols: R.cols, c: R.c, b }), l, sx, sy, t: -1 };
  };
  const first = build(null);
  if (first.r.status !== 'optimal') return none(o);
  const th = first.r.x[first.t];
  if (!(th > 0)) return none(o);
  if (quick) return { ...none(o), eff: Math.abs((inp ? th : 1 / th) - 1) < 1e-8 ? 1 : inp ? th : 1 / th };
  // Second stage: with θ fixed, the largest total slack. A hair of room keeps rounding from making it infeasible
  let use = build(inp ? th * (1 + 1e-10) : th * (1 - 1e-10));
  if (use.r.status !== 'optimal') use = { ...first, t: -1 };
  const z = use.r.x;
  const sx = use.sx.map((k, i) => clean(z[k], xo[i]));
  const sy = use.sy.map((k, r) => clean(z[k], o.y[r] || 1));
  const f = inp ? th : 1;
  const g = inp ? 1 : th;
  const tx = xo.map((v, i) => v * f - sx[i]);
  const k = o.x.length;
  return {
    eff: Math.abs((inp ? th : 1 / th) - 1) < 1e-8 ? 1 : inp ? th : 1 / th,
    peers: idx.map((j, a) => ({ j, w: z[use.l[a]] })).filter((p) => p.w > 1e-7),
    slack: { x: sx.slice(0, k), y: sy, b: sx.slice(k) },
    target: { x: tx.slice(0, k), y: o.y.map((v, r) => v * g + sy[r]), b: tx.slice(k) },
    sum: use.l.reduce((t, a) => t + z[a], 0),
  };
}

/**
 * Directional distance function: the largest β with outputs (1 + β)y and undesirable outputs (1 − β)b, and inputs (1 − β)x when not oriented.
 * Undesirable outputs are weakly disposable (equality), so they cannot be cut for free, unless `disposal` is free. The score is 1 / (1 + β), so the Malmquist formulas give the Malmquist–Luenberger index.
 */
function directional(o: Unit, ref: Unit[], q: Model, skip: number, quick: boolean): Score {
  const { rts } = q;
  const m = o.x.length;
  const s = o.y.length;
  const u = o.b.length;
  const gx = q.orientation === 'non' ? 1 : 0;
  const free = q.disposal === 'free';
  const nr = m + s + u + (rts === 'crs' ? 0 : 1);
  const idx = ref.map((_, j) => j).filter((j) => j !== skip);
  const one = rts === 'crs' ? [] : [1];
  const build = (beta: number | null) => {
    const R = new Rows(nr);
    const l = idx.map((j) => R.add([...ref[j].x.map((v, i): [number, number] => [i, v]), ...ref[j].y.map((v, r): [number, number] => [m + r, v]), ...ref[j].b.map((v, r): [number, number] => [m + s + r, v]), ...(rts === 'crs' ? [] : ([[m + s + u, 1]] as [number, number][]))]));
    const sx = o.x.map((_, i) => R.add([[i, 1]], beta === null ? 0 : -1));
    const sy = o.y.map((_, r) => R.add([[m + r, -1]], beta === null ? 0 : -1));
    const sb = free ? o.b.map((_, r) => R.add([[m + s + r, 1]], beta === null ? 0 : -1)) : [];
    if (one.length) returns(R, rts, m + s + u);
    if (beta === null) {
      const dir = (k: number): [number, number][] => [...(gx ? o.x.map((v, i): [number, number] => [i, k * v]) : []), ...o.y.map((v, r): [number, number] => [m + r, -k * v]), ...o.b.map((v, r): [number, number] => [m + s + r, k * v])];
      // β may be negative: against another period, or without the unit itself
      const up = R.add(dir(1), -1);
      const down = R.add(dir(-1), 1);
      return { r: solveLP({ cols: R.cols, c: R.c, b: [...o.x, ...o.y, ...o.b, ...one] }), l, sx, sy, sb, up, down };
    }
    return { r: solveLP({ cols: R.cols, c: R.c, b: [...o.x.map((v) => v * (1 - gx * beta)), ...o.y.map((v) => v * (1 + beta)), ...o.b.map((v) => v * (1 - beta)), ...one] }), l, sx, sy, sb, up: -1, down: -1 };
  };
  const first = build(null);
  if (first.r.status !== 'optimal') return none(o);
  let beta = first.r.x[first.up] - first.r.x[first.down];
  if (Math.abs(beta) < 1e-8) beta = 0;
  if (!(beta > -1)) return none(o);
  const eff = 1 / (1 + beta);
  if (quick) return { ...none(o), eff };
  // Second stage: the largest remaining slack of inputs and outputs
  let use = build(beta);
  if (use.r.status !== 'optimal') use = first;
  const z = use.r.x;
  const X = use.sx.map((k, i) => clean(z[k], o.x[i] || 1));
  const Y = use.sy.map((k, i) => clean(z[k], o.y[i] || 1));
  const B = free ? use.sb.map((k, i) => clean(z[k], o.b[i] || 1)) : zero(u);
  return {
    eff,
    peers: idx.map((j, a) => ({ j, w: z[use.l[a]] })).filter((p) => p.w > 1e-7),
    slack: { x: X, y: Y, b: B },
    target: { x: o.x.map((v, i) => v * (1 - gx * beta) - X[i]), y: o.y.map((v, i) => v * (1 + beta) + Y[i]), b: o.b.map((v, i) => v * (1 - beta) - B[i]) },
    sum: use.l.reduce((t, a) => t + z[a], 0),
  };
}

/** Slacks-based measure; with undesirable outputs as Tone (2003). Solved as a linear programme after Charnes and Cooper. */
function sbm(o: Unit, ref: Unit[], q: Model, skip: number): Score {
  const { rts } = q;
  const m = o.x.length;
  const s = o.y.length;
  const u = o.b.length;
  const inp = q.orientation !== 'out';
  const out = q.orientation !== 'in';
  // Quantities that are zero cannot be reduced in proportion: they leave the average
  const mx = o.x.filter((v) => v > 0).length || 1;
  const so = [...o.y, ...o.b].filter((v) => v > 0).length || 1;
  const nr = m + s + u + (rts === 'crs' ? 0 : 1) + 1;
  const last = nr - 1;
  const R = new Rows(nr);
  const idx = ref.map((_, j) => j).filter((j) => j !== skip);
  const l = idx.map((j) => R.add([...ref[j].x.map((v, i): [number, number] => [i, v]), ...ref[j].y.map((v, r): [number, number] => [m + r, v]), ...ref[j].b.map((v, r): [number, number] => [m + s + r, v]), ...(rts === 'crs' ? [] : ([[m + s + u, 1]] as [number, number][]))]));
  const w = (v: number, k: number) => (v > 0 ? 1 / (k * v) : 0);
  // Input-oriented: t = 1. Output-oriented: maximise 1 + mean relative shortfall, also with t = 1
  const frac = inp && out;
  const sx = o.x.map((v, i) => R.add([[i, 1]], inp ? -w(v, mx) : 0));
  const sy = o.y.map((v, r) => R.add([[m + r, -1], ...(frac ? ([[last, w(v, so)]] as [number, number][]) : [])], !inp ? -w(v, so) : 0));
  const sb = o.b.map((v, r) => R.add([[m + s + r, 1], ...(frac ? ([[last, w(v, so)]] as [number, number][]) : [])], !inp ? -w(v, so) : 0));
  if (rts !== 'crs') returns(R, rts, m + s + u);
  const t = R.add([...o.x.map((v, i): [number, number] => [i, -v]), ...o.y.map((v, r): [number, number] => [m + r, -v]), ...o.b.map((v, r): [number, number] => [m + s + r, -v]), ...(rts === 'crs' ? [] : ([[m + s + u, -1]] as [number, number][])), [last, 1]], inp ? 1 : 0);
  const r = solveLP({ cols: R.cols, c: R.c, b: [...zero(nr - 1), 1] });
  if (r.status !== 'optimal') return none(o);
  const T = r.x[t];
  if (!(T > 1e-12)) return none(o);
  const val = inp ? r.value : 1 / (1 - r.value);
  const X = sx.map((k, i) => clean(r.x[k] / T, o.x[i] || 1));
  const Y = sy.map((k, i) => clean(r.x[k] / T, o.y[i] || 1));
  const B = sb.map((k, i) => clean(r.x[k] / T, o.b[i] || 1));
  return {
    eff: Math.abs(val - 1) < 1e-8 ? 1 : val,
    peers: idx.map((j, a) => ({ j, w: r.x[l[a]] / T })).filter((p) => p.w > 1e-7),
    slack: { x: X, y: Y, b: B },
    target: { x: o.x.map((v, i) => v - X[i]), y: o.y.map((v, i) => v + Y[i]), b: o.b.map((v, i) => v - B[i]) },
    sum: l.reduce((a, k) => a + r.x[k] / T, 0),
  };
}

/** Super-efficiency of an SBM-efficient unit (Tone 2002): how far it could get worse before others catch up. Others keep their SBM score. */
function superSbm(o: Unit, ref: Unit[], q: Model, skip: number): Score {
  const base = sbm(o, ref, { ...q, super: false }, -1);
  if (skip < 0 || base.eff === null || base.eff < 1 - 1e-7) return base;
  const { rts } = q;
  const m = o.x.length;
  const s = o.y.length;
  const u = o.b.length;
  const inp = q.orientation !== 'out';
  const out = q.orientation !== 'in';
  const mx = o.x.filter((v) => v > 0).length || 1;
  const so = [...o.y, ...o.b].filter((v) => v > 0).length || 1;
  const nr = m + s + u + (rts === 'crs' ? 0 : 1) + 1;
  const last = nr - 1;
  const R = new Rows(nr);
  const idx = ref.map((_, j) => j).filter((j) => j !== skip);
  const l = idx.map((j) => R.add([...ref[j].x.map((v, i): [number, number] => [i, v]), ...ref[j].y.map((v, r): [number, number] => [m + r, v]), ...ref[j].b.map((v, r): [number, number] => [m + s + r, v]), ...(rts === 'crs' ? [] : ([[m + s + u, 1]] as [number, number][]))]));
  const w = (v: number, k: number) => (v > 0 ? 1 / (k * v) : 0);
  const frac = inp && out;
  // How much worse each quantity may become; not at all on a side that the orientation keeps fixed
  const sx = o.x.map((v, i) => (inp ? R.add([[i, -1]], w(v, mx)) : -1));
  const sy = o.y.map((v, r) => (out ? R.add([[m + r, 1], ...(frac ? ([[last, -w(v, so)]] as [number, number][]) : [])], frac ? 0 : w(v, so)) : -1));
  const sb = o.b.map((v, r) => (out ? R.add([[m + s + r, -1], ...(frac ? ([[last, -w(v, so)]] as [number, number][]) : [])], frac ? 0 : w(v, so)) : -1));
  // Inequalities
  o.x.forEach((_, i) => R.add([[i, 1]]));
  o.y.forEach((_, r) => R.add([[m + r, -1]]));
  o.b.forEach((_, r) => R.add([[m + s + r, 1]]));
  if (rts !== 'crs') returns(R, rts, m + s + u);
  const t = R.add([...o.x.map((v, i): [number, number] => [i, -v]), ...o.y.map((v, r): [number, number] => [m + r, -v]), ...o.b.map((v, r): [number, number] => [m + s + r, -v]), ...(rts === 'crs' ? [] : ([[m + s + u, -1]] as [number, number][])), [last, 1]], inp ? 1 : 0);
  const r = solveLP({ cols: R.cols, c: R.c, b: [...zero(nr - 1), 1] });
  if (r.status !== 'optimal' || !(r.x[t] > 1e-12)) return { ...none(o) };
  const T = r.x[t];
  const val = inp ? r.value : 1 / (1 - r.value);
  if (!inp && !(r.value < 1)) return none(o);
  const at = (k: number, v: number) => (k < 0 ? 0 : clean(r.x[k] / T, v || 1));
  const X = sx.map((k, i) => at(k, o.x[i]));
  const Y = sy.map((k, i) => at(k, o.y[i]));
  const B = sb.map((k, i) => at(k, o.b[i]));
  return {
    eff: Math.abs(val - 1) < 1e-8 ? 1 : val,
    peers: idx.map((j, a) => ({ j, w: r.x[l[a]] / T })).filter((p) => p.w > 1e-7),
    // Negative: room to get worse
    slack: { x: X.map((v) => (v ? -v : 0)), y: Y.map((v) => (v ? -v : 0)), b: B.map((v) => (v ? -v : 0)) },
    target: { x: o.x.map((v, i) => v + X[i]), y: o.y.map((v, i) => v - Y[i]), b: o.b.map((v, i) => v + B[i]) },
    sum: l.reduce((a, k) => a + r.x[k] / T, 0),
  };
}

/** Scores against many similar sets of references (bootstrap): each search starts from the last solution of the same unit. */
export function repeated(units: Unit[], q: Model): (ref: Unit[]) => (number | null)[] {
  const memo = units.map(() => ({}));
  return (ref) => units.map((o, i) => radial(o, ref, q, -1, true, memo[i]).eff);
}

/** Scores of all units. A unit found inefficient is never needed as a reference again, which saves most of the work. */
export function scores(units: Unit[], q: Model): Score[] {
  if (q.super) {
    // Reference sets change when the unit itself is left out, so nothing can be dropped beforehand
    const plain = q.measure === 'sbm' ? scores(units, { ...q, super: false }) : null;
    return units.map((o, i) => (plain && (plain[i].eff === null || plain[i].eff! < 1 - 1e-7) ? plain[i] : evaluate(o, units, q, i)));
  }
  return against(units, units, q, true);
}
/** Scores of `units` against the technology of `ref`. */
export function against(units: Unit[], ref: Unit[], q: Model, own = false, quick = false): Score[] {
  let keep = ref.map((_, j) => j);
  // With weakly disposable outputs an inefficient unit can still shape the frontier: nothing may be dropped
  if (q.measure === 'ddf') return units.map((o) => evaluate(o, ref, q, -1, quick));
  if (!own && units.length > 3) keep = frontier(ref, q);
  return units.map((o, i) => {
    const s = evaluate(o, keep.map((j) => ref[j]), q, -1, quick);
    const r = { ...s, peers: s.peers.map((p) => ({ j: keep[p.j], w: p.w })) };
    if (own && s.eff !== null && s.eff < 1 - 1e-6) keep = keep.filter((j) => j !== i);
    return r;
  });
}
/** Units that can define the frontier. */
export const frontier = (ref: Unit[], q: Model): number[] => {
  const s = against(ref, ref, { ...q, super: false }, true, true);
  return ref.map((_, j) => j).filter((j) => s[j].eff === null || s[j].eff! >= 1 - 1e-6);
};

export type Scale = 'constant' | 'increasing' | 'decreasing';
/** Technical efficiency split into pure technical and scale efficiency, and the nature of returns to scale. */
export function scaleEfficiency(units: Unit[], q: Pick<Model, 'measure' | 'orientation' | 'disposal'>): { crs: number | null; vrs: number | null; scale: number | null; rts: Scale | null }[] {
  // Always from ordinary scores: with super-efficiency the ratio would mean nothing
  const run = (rts: Rts) => against(units, units, { measure: q.measure, orientation: q.orientation, disposal: q.disposal, rts }, true, true).map((s) => s);
  const [c, v, d] = [run('crs'), run('vrs'), run('nirs')];
  return units.map((_, i) => {
    const [a, b, e] = [c[i].eff, v[i].eff, d[i].eff];
    if (a === null || b === null || e === null) return { crs: a, vrs: b, scale: null, rts: null };
    const scale = Math.min(1, a / b);
    return { crs: a, vrs: b, scale: scale > 1 - 1e-7 ? 1 : scale, rts: scale > 1 - 1e-6 ? 'constant' : Math.abs(e - b) < 1e-6 ? 'decreasing' : 'increasing' };
  });
}

// ---------- Productivity over time ----------

export interface Change {
  unit: number;
  /** From period t to t + 1 (indexes) */
  t: number;
  m: number | null;
  /** Efficiency change (catching up) and technical change (shift of the frontier) */
  ec: number | null;
  tc: number | null;
  /** Efficiency change = pure efficiency change × scale change */
  pec: number | null;
  sec: number | null;
}
/** Malmquist index. `adjacent`: Färe, Grosskopf, Norris and Zhang (1994). `global`: one frontier of all periods (Pastor and Lovell 2005). */
export function malmquist(panel: Unit[][], q: Pick<Model, 'measure' | 'orientation' | 'disposal'>, kind: 'adjacent' | 'global'): Change[] {
  const all = panel.flat();
  const n = panel[0].length;
  const run = (units: Unit[], ref: Unit[], rts: Rts) => against(units, ref, { measure: q.measure, orientation: q.orientation, disposal: q.disposal, rts }, units === ref, true).map((s) => s.eff);
  const wide = kind === 'global' ? run(all, all, 'crs') : null;
  const own = panel.map((p, t) => {
    const c = run(p, p, 'crs');
    const v = run(p, p, 'vrs');
    return p.map((_, i) => ({ c: c[i], v: v[i], g: wide ? wide[t * n + i] : null }));
  });
  // Against the frontier of the period before and after
  const next = kind === 'adjacent' ? panel.slice(1).map((p, t) => run(p, panel[t], 'crs')) : [];
  const back = kind === 'adjacent' ? panel.slice(1).map((p, t) => run(panel[t], p, 'crs')) : [];
  const out: Change[] = [];
  const mul = (...v: (number | null)[]) => (v.some((x) => x === null || !Number.isFinite(x)) ? null : (v as number[]).reduce((a, b) => a * b, 1));
  const div = (a: number | null, b: number | null) => (a === null || !b ? null : a / b);
  for (let t = 0; t + 1 < panel.length; t++)
    for (let i = 0; i < n; i++) {
      const [a, b] = [own[t][i], own[t + 1][i]];
      const ec = div(b.c, a.c);
      const pec = div(b.v, a.v);
      const sec = div(ec, pec);
      let m: number | null;
      if (kind === 'global') m = div(b.g, a.g);
      else {
        const x = next[t][i];
        const y = back[t][i];
        const r = mul(div(x, a.c), div(b.c, y));
        m = r === null ? null : Math.sqrt(r);
      }
      out.push({ unit: i, t, m, ec, tc: div(m, ec), pec, sec });
    }
  return out;
}
export const geomean = (v: (number | null)[]): number | null => {
  const x = v.filter((a): a is number => a !== null && a > 0);
  return x.length && x.length === v.length ? Math.exp(x.reduce((s, a) => s + Math.log(a), 0) / x.length) : null;
};
