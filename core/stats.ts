// Second-stage statistics: censored (Tobit) and ordinary regression, stochastic frontiers, and the bootstrap of efficiency scores.
import { dnorm, pnorm, pt, pchisqUpper, qnorm } from './dist.ts';
import { rng } from './random.ts';
import { scores, type Model, type Unit, repeated } from './dea.ts';

export interface Coefficient {
  name: string;
  est: number;
  se: number | null;
  z: number | null;
  p: number | null;
}

/** Covariance that allows for dependence inside groups: V·(Σ s_g s_g′)·V with the usual G/(G − 1). `s`: scores of the observations. */
function clustered(V: number[][], s: number[][], by: number[], factor = 1): number[][] {
  const k = V.length;
  const sums = new Map<number, number[]>();
  s.forEach((r, i) => {
    const g = sums.get(by[i]) ?? sums.set(by[i], new Array<number>(k).fill(0)).get(by[i])!;
    r.forEach((v, j) => (g[j] += v));
  });
  const G = sums.size;
  const half = [...sums.values()].map((g) => V.map((row) => row.reduce((t, v, j) => t + v * g[j], 0)));
  return V.map((_, a) => V.map((_2, b) => (factor * G) / (G - 1) * half.reduce((t, h) => t + h[a] * h[b], 0)));
}

/** Inverse of a small symmetric matrix, or null when singular. */
export function invert(M: number[][]): number[][] | null {
  const n = M.length;
  const A = M.map((r, i) => [...r, ...r.map((_, j) => (i === j ? 1 : 0))]);
  for (let k = 0; k < n; k++) {
    let p = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(A[i][k]) > Math.abs(A[p][k])) p = i;
    if (!(Math.abs(A[p][k]) > 1e-14)) return null;
    [A[k], A[p]] = [A[p], A[k]];
    const d = A[k][k];
    for (let j = 0; j < 2 * n; j++) A[k][j] /= d;
    for (let i = 0; i < n; i++) {
      if (i === k || !A[i][k]) continue;
      const f = A[i][k];
      for (let j = 0; j < 2 * n; j++) A[i][j] -= f * A[k][j];
    }
  }
  return A.map((r) => r.slice(n));
}

export interface Ols {
  coef: Coefficient[];
  sigma: number;
  r2: number;
  fitted: number[];
  residuals: number[];
  n: number;
  logLik: number;
}
/** Ordinary least squares; the first column is the intercept. */
/** `by`: group of every observation, for clustered standard errors (t with G − 1 degrees of freedom). */
export function ols(y: number[], X: number[][], names: string[], by?: number[]): Ols | null {
  const n = y.length;
  const k = X[0].length;
  if (n <= k) return null;
  const XtX = Array.from({ length: k }, (_, a) => Array.from({ length: k }, (_2, b) => X.reduce((s, r) => s + r[a] * r[b], 0)));
  const inv = invert(XtX);
  if (!inv) return null;
  const Xty = Array.from({ length: k }, (_, a) => X.reduce((s, r, i) => s + r[a] * y[i], 0));
  const b = inv.map((r) => r.reduce((s, v, j) => s + v * Xty[j], 0));
  const fitted = X.map((r) => r.reduce((s, v, j) => s + v * b[j], 0));
  const residuals = y.map((v, i) => v - fitted[i]);
  const rss = residuals.reduce((s, v) => s + v * v, 0);
  const mean = y.reduce((s, v) => s + v, 0) / n;
  const tss = y.reduce((s, v) => s + (v - mean) ** 2, 0);
  const s2 = rss / (n - k);
  const C = by ? clustered(inv, X.map((r, i) => r.map((v) => v * residuals[i])), by, (n - 1) / (n - k)) : null;
  const df = by ? new Set(by).size - 1 : n - k;
  return {
    coef: b.map((est, j) => {
      const se = Math.sqrt(C ? C[j][j] : s2 * inv[j][j]);
      const z = se > 0 ? est / se : null;
      return { name: names[j], est, se, z, p: z === null ? null : 2 * pt(-Math.abs(z), df) };
    }),
    sigma: Math.sqrt(s2),
    r2: tss > 0 ? 1 - rss / tss : 0,
    fitted,
    residuals,
    n,
    logLik: (-n / 2) * (Math.log(2 * Math.PI * (rss / n)) + 1),
  };
}

/** Maximum of a smooth function by BFGS with central differences, then the inverse of minus the Hessian. */
export function maximise(f: (p: number[]) => number, start: number[], slope?: (p: number[]) => number[]): { x: number[]; value: number; converged: boolean; vcov: number[][] | null } {
  const k = start.length;
  let x = [...start];
  let v = f(x);
  const step = (a: number) => 1e-6 * Math.max(1, Math.abs(a));
  const grad = slope ?? ((p: number[]) =>
    p.map((a, i) => {
      const h = step(a);
      const q = [...p];
      q[i] = a + h;
      const u = f(q);
      q[i] = a - h;
      return (u - f(q)) / (2 * h);
    }));
  let g = grad(x);
  let H = x.map((_, i) => x.map((_2, j) => (i === j ? 1 / Math.max(1, Math.hypot(...g)) : 0)));
  let converged = false;
  let still = 0;
  for (let it = 0; it < 500; it++) {
    const d = H.map((r) => r.reduce((s, a, j) => s + a * g[j], 0));
    let rise = d.reduce((s, a, j) => s + a * g[j], 0);
    if (!(rise > 0)) {
      H = x.map((_, i) => x.map((_2, j) => (i === j ? 1e-3 : 0)));
      rise = 1e-3 * g.reduce((s, a) => s + a * a, 0);
      for (let j = 0; j < k; j++) d[j] = 1e-3 * g[j];
    }
    let a = 1;
    let nx = x;
    let nv = -Infinity;
    for (let h = 0; h < 60; h++, a /= 2) {
      nx = x.map((q, j) => q + a * d[j]);
      nv = f(nx);
      if (Number.isFinite(nv) && nv >= v + 1e-4 * a * rise) break;
    }
    if (!(nv >= v)) {
      converged = Math.max(...g.map(Math.abs)) < 1e-3 * Math.max(1, Math.abs(v));
      break;
    }
    const ng = grad(nx);
    const s = nx.map((q, j) => q - x[j]);
    const y = ng.map((q, j) => g[j] - q);
    const sy = s.reduce((t, q, j) => t + q * y[j], 0);
    const small = nv - v < 1e-9 * (1 + Math.abs(v));
    still = small ? still + 1 : 0;
    x = nx;
    v = nv;
    g = ng;
    if ((small && Math.max(...g.map((q, j) => Math.abs(q) * Math.max(1, Math.abs(x[j])))) < 1e-5 * Math.max(1, Math.abs(v))) || still > 8) {
      converged = true;
      break;
    }
    if (sy > 1e-14) {
      const Hy = H.map((r) => r.reduce((t, q, j) => t + q * y[j], 0));
      const yHy = y.reduce((t, q, j) => t + q * Hy[j], 0);
      H = H.map((r, i) => r.map((q, j) => q + ((sy + yHy) * s[i] * s[j]) / (sy * sy) - (Hy[i] * s[j] + s[i] * Hy[j]) / sy));
    }
  }
  // Hessian by differences of the function
  const hs = x.map((a) => 1e-4 * Math.max(0.1, Math.abs(a)));
  const at = (i: number, di: number, j: number, dj: number) => {
    const q = [...x];
    q[i] += di * hs[i];
    q[j] += dj * hs[j];
    return f(q);
  };
  const Hs = x.map((_, i) => x.map((_2, j) => (i === j ? -(at(i, 1, i, 0) - 2 * v + at(i, -1, i, 0)) / hs[i] ** 2 : -(at(i, 1, j, 1) - at(i, 1, j, -1) - at(i, -1, j, 1) + at(i, -1, j, -1)) / (4 * hs[i] * hs[j]))));
  const vc = invert(Hs);
  return { x, value: v, converged, vcov: vc && vc.every((r, i) => r[i] > 0) ? vc : null };
}

const LOG2PI = Math.log(2 * Math.PI);
/** log Φ(z), also far in the tail. */
export function logPnorm(z: number): number {
  if (z > -8) return Math.log(pnorm(z));
  const w = 1 / (z * z);
  return -0.5 * z * z - Math.log(-z) - 0.5 * LOG2PI + Math.log(1 - w * (1 - w * (3 - 15 * w)));
}

/** φ(z) / Φ(z) */
const mills = (z: number) => Math.exp(-0.5 * z * z - 0.5 * LOG2PI - logPnorm(z));

export interface Tobit {
  coef: Coefficient[];
  sigma: number;
  logLik: number;
  /** Likelihood ratio test against a model with an intercept only */
  lr: number | null;
  lrP: number | null;
  censored: { low: number; high: number };
  n: number;
  converged: boolean;
}
/** Regression for scores that pile up at a limit, for example efficiency at 1. */
export function tobit(y: number[], X: number[][], names: string[], limit: { low?: number; high?: number }, by?: number[]): Tobit | null {
  const start = ols(y, X, names);
  if (!start) return null;
  // Work with standardised columns, so that the units of the variables do not matter
  const k = X[0].length;
  const m = Array.from({ length: k }, (_, j) => (j ? X.reduce((s, r) => s + r[j], 0) / X.length : 0));
  const sd = Array.from({ length: k }, (_, j) => (j ? Math.sqrt(X.reduce((s, r) => s + (r[j] - m[j]) ** 2, 0) / X.length) || 1 : 1));
  const Z = X.map((r) => r.map((v, j) => (j ? (v - m[j]) / sd[j] : 1)));
  const lo = limit.low ?? -Infinity;
  const hi = limit.high ?? Infinity;
  const eps = 1e-9;
  const like = (cols: number) => (p: number[]) => {
    const s = Math.exp(p[cols]);
    let t = 0;
    for (let i = 0; i < y.length; i++) {
      let mu = 0;
      for (let j = 0; j < cols; j++) mu += p[j] * Z[i][j];
      if (y[i] <= lo + eps) t += logPnorm((lo - mu) / s);
      else if (y[i] >= hi - eps) t += logPnorm((mu - hi) / s);
      else t += -0.5 * LOG2PI - p[cols] - 0.5 * ((y[i] - mu) / s) ** 2;
    }
    return t;
  };
  const slope = (cols: number) => (p: number[], only?: number) => {
    const s = Math.exp(p[cols]);
    const g = new Array<number>(cols + 1).fill(0);
    for (let i = only ?? 0; i < (only === undefined ? y.length : only + 1); i++) {
      let mu = 0;
      for (let j = 0; j < cols; j++) mu += p[j] * Z[i][j];
      let dm: number;
      if (y[i] <= lo + eps) {
        const a = (lo - mu) / s;
        const h = mills(a);
        dm = -h / s;
        g[cols] -= h * a;
      } else if (y[i] >= hi - eps) {
        const a = (mu - hi) / s;
        const h = mills(a);
        dm = h / s;
        g[cols] -= h * a;
      } else {
        const e = (y[i] - mu) / s;
        dm = e / s;
        g[cols] += e * e - 1;
      }
      for (let j = 0; j < cols; j++) g[j] += dm * Z[i][j];
    }
    return g;
  };
  const b0 = start.coef.map((c) => c.est);
  const s0 = Math.log(Math.max(1e-6, start.sigma));
  const zb = b0.map((b, j) => (j ? b * sd[j] : b + b0.reduce((s, q, l) => s + (l ? q * m[l] : 0), 0)));
  const r = maximise(like(k), [...zb, s0], (p) => slope(k)(p));
  const nil = k > 1 ? maximise(like(1), [y.reduce((a, b) => a + b, 0) / y.length, s0], (p) => slope(1)(p)) : null;
  // Back to the original units
  const T = Array.from({ length: k }, (_, a) => Array.from({ length: k }, (_2, b) => (a === b ? 1 / sd[a] : a === 0 ? -m[b] / sd[b] : 0)));
  const est = T.map((row) => row.reduce((s, v, j) => s + v * r.x[j], 0));
  const V = by && r.vcov ? clustered(r.vcov, y.map((_, i) => slope(k)(r.x, i)), by) : r.vcov;
  // The likelihood ratio test assumes independent observations
  const lr = nil && !by ? 2 * (r.value - nil.value) : null;
  return {
    coef: est.map((e, a) => {
      let v = 0;
      if (V) for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) v += T[a][i] * V[i][j] * T[a][j];
      const se = V && v > 0 ? Math.sqrt(v) : null;
      const z = se ? e / se : null;
      return { name: names[a], est: e, se, z, p: z === null ? null : 2 * pnorm(-Math.abs(z)) };
    }),
    sigma: Math.exp(r.x[k]),
    logLik: r.value,
    lr,
    lrP: lr === null ? null : pchisqUpper(Math.max(0, lr), k - 1),
    censored: { low: y.filter((v) => v <= lo + eps).length, high: y.filter((v) => v >= hi - eps).length },
    n: y.length,
    converged: r.converged,
  };
}

export interface Frontier {
  coef: Coefficient[];
  /** σ² = σu² + σv², γ = σu² / σ² */
  sigma2: number;
  gamma: number;
  logLik: number;
  /** One-sided likelihood ratio test for inefficiency (mixed χ²) */
  lr: number;
  lrP: number;
  /** Expected inefficiency of each unit, E[u | ε], and technical efficiency exp(−u) is left to the caller */
  u: number[];
  fitted: number[];
  residuals: number[];
  converged: boolean;
}
/** Stochastic frontier with normal noise and half-normal inefficiency. `cost`: inefficiency raises y. */
export function stochasticFrontier(y: number[], X: number[][], names: string[], cost: boolean): Frontier | null {
  const o = ols(y, X, names);
  if (!o) return null;
  const n = y.length;
  const k = X[0].length;
  const S = cost ? -1 : 1;
  const size = Math.sqrt(o.residuals.reduce((s, v) => s + v * v, 0) / n);
  if (!(size > 0)) return null;
  const m = Array.from({ length: k }, (_, j) => (j ? X.reduce((s, r) => s + r[j], 0) / n : 0));
  const sd = Array.from({ length: k }, (_, j) => (j ? Math.sqrt(X.reduce((s, r) => s + (r[j] - m[j]) ** 2, 0) / n) || 1 : 1));
  const Z = X.map((r) => r.map((v, j) => (j ? (v - m[j]) / sd[j] : 1)));
  // y in units of the residual spread; γ on the logit scale
  const like = (p: number[]) => {
    const s = Math.exp(p[k] / 2);
    const lam = Math.exp(Math.min(16, p[k + 1]) / 2);
    let t = 0;
    for (let i = 0; i < n; i++) {
      let mu = 0;
      for (let j = 0; j < k; j++) mu += p[j] * Z[i][j];
      const e = (y[i] / size - mu) / s;
      t += Math.LN2 - 0.5 * LOG2PI - Math.log(s) - 0.5 * e * e + logPnorm(-S * e * lam);
    }
    return Number.isFinite(t) ? t : -1e300;
  };
  const slope = (p: number[]) => {
    const s = Math.exp(p[k] / 2);
    const lam = Math.exp(Math.min(16, p[k + 1]) / 2);
    const g = new Array<number>(k + 2).fill(0);
    for (let i = 0; i < n; i++) {
      let mu = 0;
      for (let j = 0; j < k; j++) mu += p[j] * Z[i][j];
      const e = (y[i] / size - mu) / s;
      const h = mills(-S * e * lam);
      const d = e + S * lam * h;
      for (let j = 0; j < k; j++) g[j] += (Z[i][j] * d) / s;
      g[k] += -0.5 + (d * e) / 2;
      if (p[k + 1] < 16) g[k + 1] += (-S * e * h * lam) / 2;
    }
    return g;
  };
  const zb = o.coef.map((c, j) => (j ? (c.est * sd[j]) / size : (c.est + o.coef.reduce((s, q, l) => s + (l ? q.est * m[l] : 0), 0)) / size));
  let best: ReturnType<typeof maximise> | null = null;
  for (const g of [0.1, 0.5, 0.9]) {
    // Corrected OLS: shift the intercept by E[u]
    const s2 = 1 / (1 - (2 * g) / Math.PI);
    const st = [...zb];
    st[0] += S * Math.sqrt((2 * g * s2) / Math.PI);
    const r = maximise(like, [...st, Math.log(s2), Math.log(g / (1 - g))], slope);
    if (!best || r.value > best.value + 1e-7) best = r;
  }
  const r = best!;
  const llOls = o.logLik + n * Math.log(size);
  const sigma2 = Math.exp(r.x[k]);
  const gamma = 1 / (1 + Math.exp(-r.x[k + 1]));
  const T = Array.from({ length: k }, (_, a) => Array.from({ length: k }, (_2, b) => (a === b ? 1 / sd[a] : a === 0 ? -m[b] / sd[b] : 0)));
  const V = r.vcov;
  const est = T.map((row) => size * row.reduce((s, v, j) => s + v * r.x[j], 0));
  const su2 = gamma * sigma2;
  const sv2 = (1 - gamma) * sigma2;
  const star = Math.sqrt((su2 * sv2) / sigma2);
  const fitted = X.map((row) => row.reduce((s, v, j) => s + v * est[j], 0));
  const residuals = y.map((v, i) => v - fitted[i]);
  const u = residuals.map((e) => {
    const mu = ((-S * e) / size) * (su2 / sigma2);
    const z = mu / star;
    const h = z > -8 ? dnorm(z) / pnorm(z) : Math.exp(-0.5 * z * z - 0.5 * LOG2PI - logPnorm(z));
    return Math.max(0, mu + star * h) * size;
  });
  const lr = Math.max(0, 2 * (r.value - llOls));
  return {
    coef: est.map((e, a) => {
      let v = 0;
      if (V) for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) v += T[a][i] * V[i][j] * T[a][j];
      const se = V && v > 0 ? size * Math.sqrt(v) : null;
      const z = se ? e / se : null;
      return { name: names[a], est: e, se, z, p: z === null ? null : 2 * pnorm(-Math.abs(z)) };
    }),
    sigma2: sigma2 * size * size,
    gamma,
    logLik: r.value - n * Math.log(size),
    lr,
    lrP: lr < 1e-9 ? 0.5 : 0.5 * pchisqUpper(lr, 1),
    u,
    fitted,
    residuals,
    converged: r.converged,
  };
}

export interface Boot {
  /** Bias-corrected score and percentile interval */
  corrected: number;
  bias: number;
  lo: number;
  hi: number;
}
/** Smoothed bootstrap of radial efficiency (Simar and Wilson 1998): how sure are the scores, and how much too good? */
export function bootstrap(units: Unit[], q: Model, times: number, seed: number, level = 0.95, progress?: (n: number) => void): (Boot | null)[] {
  const base = scores(units, { ...q, super: false }).map((s) => s.eff);
  const inp = q.orientation !== 'out';
  // Work with distances of at least 1: 1/θ
  const d = base.map((e) => (e === null ? null : 1 / e));
  const ok = d.filter((v): v is number => v !== null);
  const n = ok.length;
  const rand = rng(seed);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  // Silverman's rule on the scores above 1, reflected at the boundary
  const inner = ok.filter((v) => v > 1 + 1e-6);
  const both = [...inner, ...inner.map((v) => 2 - v)];
  const sdOf = (v: number[]) => {
    const m = v.reduce((a, b) => a + b, 0) / v.length;
    return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
  };
  const sorted = [...both].sort((a, b) => a - b);
  const iqr = both.length ? sorted[Math.floor(0.75 * (sorted.length - 1))] - sorted[Math.floor(0.25 * (sorted.length - 1))] : 0;
  const spread = both.length > 1 ? Math.min(sdOf(both), iqr / 1.34 || Infinity) : 0.01;
  const h = 0.9 * spread * Math.max(1, both.length) ** -0.2 * (both.length / n) ** 0.2 * (sdOf(ok) / (both.length > 1 ? sdOf(both) : 1) || 1);
  const mean = ok.reduce((a, b) => a + b, 0) / n;
  const v = ok.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
  const draws: number[][] = units.map(() => []);
  const again = repeated(units, { ...q, super: false });
  for (let b = 0; b < times; b++) {
    const pickd = Array.from({ length: units.length }, () => ok[Math.floor(rand() * n)]);
    const m = pickd.reduce((a, c) => a + c, 0) / pickd.length;
    const star = pickd.map((c) => {
      let t = c + h * gauss();
      if (t < 1) t = 2 - t;
      const s = m + (t - m) / Math.sqrt(1 + (h * h) / (v || 1));
      return Math.max(1, s);
    });
    const ref = units.map((o, i) => {
      if (d[i] === null) return o;
      const f = inp ? star[i] / d[i]! : d[i]! / star[i];
      return inp ? { ...o, x: o.x.map((a) => a * f), b: o.b.map((a) => a * f) } : { ...o, y: o.y.map((a) => a * f) };
    });
    again(ref).forEach((s, i) => s !== null && draws[i].push(1 / s));
    progress?.(b + 1);
  }
  return units.map((_, i) => {
    if (d[i] === null || draws[i].length < 50) return null;
    const x = [...draws[i]].sort((a, b) => a - b);
    const mb = x.reduce((a, b) => a + b, 0) / x.length;
    const bias = mb - d[i]!;
    const at = (p: number) => x[Math.min(x.length - 1, Math.max(0, Math.round(p * (x.length - 1))))];
    const a = (1 - level) / 2;
    // Interval for the distance, then as efficiency
    const lo = d[i]! - (at(1 - a) - d[i]!);
    const hi = d[i]! - (at(a) - d[i]!);
    return { corrected: 1 / (d[i]! - bias), bias: 1 / (d[i]! - bias) - 1 / d[i]!, lo: 1 / hi, hi: 1 / lo };
  });
}

export interface Truncated {
  coef: (Coefficient & { lo: number; hi: number })[];
  sigma: number;
  logLik: number;
  /** Inefficient units used, efficient ones left out */
  used: number;
  left: number;
  times: number;
  converged: boolean;
}
/**
 * Truncated regression with a parametric bootstrap (Simar and Wilson 2007, algorithm 1): only scores below 1 are used.
 * With `cluster` (the unit of every row, from 0) whole units are drawn with replacement instead, since the years of one unit are not independent.
 */
export function truncatedRegression(y: number[], X: number[][], names: string[], times: number, seed: number, level = 0.95, cluster?: number[]): Truncated | null {
  const use = y.map((_, i) => i).filter((i) => y[i] < 1 - 1e-6);
  const k = X[0].length;
  if (use.length < k + 3) return null;
  const m = Array.from({ length: k }, (_, j) => (j ? use.reduce((s, i) => s + X[i][j], 0) / use.length : 0));
  const sd = Array.from({ length: k }, (_, j) => (j ? Math.sqrt(use.reduce((s, i) => s + (X[i][j] - m[j]) ** 2, 0) / use.length) || 1 : 1));
  const Z = use.map((i) => X[i].map((v, j) => (j ? (v - m[j]) / sd[j] : 1)));
  const fit = (v: number[], start: number[], Z: number[][]) => {
    const f = (p: number[]) => {
      const s = Math.exp(p[k]);
      let t = 0;
      for (let i = 0; i < v.length; i++) {
        let mu = 0;
        for (let j = 0; j < k; j++) mu += p[j] * Z[i][j];
        t += -0.5 * LOG2PI - p[k] - 0.5 * ((v[i] - mu) / s) ** 2 - logPnorm((1 - mu) / s);
      }
      return Number.isFinite(t) ? t : -1e300;
    };
    const g = (p: number[]) => {
      const s = Math.exp(p[k]);
      const out = new Array<number>(k + 1).fill(0);
      for (let i = 0; i < v.length; i++) {
        let mu = 0;
        for (let j = 0; j < k; j++) mu += p[j] * Z[i][j];
        const e = (v[i] - mu) / s;
        const a = (1 - mu) / s;
        const h = mills(a);
        const d = (e + h) / s;
        for (let j = 0; j < k; j++) out[j] += d * Z[i][j];
        out[k] += e * e - 1 + h * a;
      }
      return out;
    };
    return maximise(f, start, g);
  };
  const v = use.map((i) => y[i]);
  const o = ols(v, Z, names);
  if (!o) return null;
  const r = fit(v, [...o.coef.map((c) => c.est), Math.log(o.sigma)], Z);
  const s = Math.exp(r.x[k]);
  const back = (p: number[]) => Array.from({ length: k }, (_, a) => (a ? p[a] / sd[a] : p[0] - p.slice(1, k).reduce((t, q, j) => t + (q * m[j + 1]) / sd[j + 1], 0)));
  const est = back(r.x);
  const rand = rng(seed);
  const draws: number[][] = Array.from({ length: k }, () => []);
  const groups = cluster ? Array.from({ length: Math.max(...cluster) + 1 }, (_, c) => use.flatMap((i, at) => (cluster[i] === c ? [at] : []))) : null;
  for (let b = 0; b < times; b++) {
    if (groups) {
      const at = groups.flatMap(() => groups[Math.floor(rand() * groups.length)]);
      if (at.length < k + 3) continue;
      const q = fit(at.map((i) => v[i]), r.x, at.map((i) => Z[i]));
      if (q.converged && q.x.every(Number.isFinite)) back(q.x).forEach((c, j) => draws[j].push(c));
      continue;
    }
    const w = Z.map((z) => {
      const mu = z.reduce((t, q, j) => t + q * r.x[j], 0);
      // Inverse of the normal distribution cut off at 1
      const top = pnorm((1 - mu) / s);
      return mu + s * qnorm(Math.max(1e-12, rand() * top));
    });
    const q = fit(w, r.x, Z);
    if (q.converged) back(q.x).forEach((c, j) => draws[j].push(c));
  }
  const a = (1 - level) / 2;
  return {
    coef: est.map((e, j) => {
      const d = [...draws[j]].sort((p, q) => p - q);
      const mean = d.reduce((p, q) => p + q, 0) / (d.length || 1);
      const se = d.length > 1 ? Math.sqrt(d.reduce((p, q) => p + (q - mean) ** 2, 0) / (d.length - 1)) : null;
      const at = (p: number) => d[Math.min(d.length - 1, Math.max(0, Math.round(p * (d.length - 1))))];
      const below = d.filter((q) => q <= 0).length / (d.length || 1);
      return { name: names[j], est: e, se, z: se ? e / se : null, p: d.length ? Math.min(1, 2 * Math.max(1 / d.length, Math.min(below, 1 - below))) : null, lo: d.length ? at(a) : NaN, hi: d.length ? at(1 - a) : NaN };
    }),
    sigma: s,
    logLik: r.value,
    used: use.length,
    left: y.length - use.length,
    times: draws[0].length,
    converged: r.converged,
  };
}
