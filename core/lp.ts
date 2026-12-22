// Linear programmes with few rows and many columns, as DEA needs them: minimise cᵀx, Ax = b, x ≥ 0.
// Revised simplex with an explicit inverse of the (small) basis, two phases, and a fallback rule against cycling.

export interface LP {
  /** Columns of A, each with m entries */
  cols: Float64Array[];
  c: number[];
  b: number[];
}
export interface LPResult {
  status: 'optimal' | 'infeasible' | 'unbounded';
  value: number;
  x: Float64Array;
  /** Shadow prices of the rows */
  y: Float64Array;
  /** Columns of the final basis, to start a similar programme from */
  basis?: number[];
}

const EPS = 1e-9;

export function solveLP(lp: LP, start?: number[]): LPResult {
  const m = lp.b.length;
  const n = lp.cols.length;
  // Rows scaled to a comparable size and to b ≥ 0
  const scale = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    let s = Math.abs(lp.b[i]);
    for (const a of lp.cols) s = Math.max(s, Math.abs(a[i]));
    scale[i] = (lp.b[i] < 0 ? -1 : 1) / (s || 1);
  }
  const cs = new Float64Array(n);
  const A = lp.cols.map((a, j) => {
    let s = 0;
    const v = new Float64Array(m);
    for (let i = 0; i < m; i++) {
      v[i] = a[i] * scale[i];
      s = Math.max(s, Math.abs(v[i]));
    }
    // Columns too: units of the data must not matter
    cs[j] = s > 0 ? s : 1;
    for (let i = 0; i < m; i++) v[i] /= cs[j];
    return v;
  });
  const b = Float64Array.from(lp.b, (v, i) => v * scale[i]);
  const c = Float64Array.from(lp.c, (v, j) => v / cs[j]);
  let cmax = 0;
  for (const v of c) cmax = Math.max(cmax, Math.abs(v));

  const basis = Array.from({ length: m }, (_, i) => n + i);
  const isBasic = new Uint8Array(n + m);
  basis.forEach((j) => (isBasic[j] = 1));
  let inv = Array.from({ length: m }, (_, i) => Float64Array.from({ length: m }, (_2, j) => (i === j ? 1 : 0)));
  let xb = Float64Array.from(b);
  const col = (j: number, i: number) => (j < n ? A[j][i] : j - n === i ? 1 : 0);

  const refactor = () => {
    // Gauss–Jordan on the basis, to throw away accumulated rounding
    const M = Array.from({ length: m }, (_, i) => Float64Array.from({ length: 2 * m }, (_2, k) => (k < m ? col(basis[k], i) : k - m === i ? 1 : 0)));
    for (let k = 0; k < m; k++) {
      let p = k;
      for (let i = k + 1; i < m; i++) if (Math.abs(M[i][k]) > Math.abs(M[p][k])) p = i;
      if (Math.abs(M[p][k]) < 1e-13) return false;
      [M[k], M[p]] = [M[p], M[k]];
      const d = M[k][k];
      for (let q = k; q < 2 * m; q++) M[k][q] /= d;
      for (let i = 0; i < m; i++) {
        if (i === k || M[i][k] === 0) continue;
        const f = M[i][k];
        for (let q = k; q < 2 * m; q++) M[i][q] -= f * M[k][q];
      }
    }
    inv = M.map((r) => r.slice(m));
    xb = Float64Array.from({ length: m }, (_, i) => {
      let s = 0;
      for (let k = 0; k < m; k++) s += inv[i][k] * b[k];
      return Math.abs(s) < 1e-13 ? 0 : s;
    });
    return true;
  };

  const run = (cost: (j: number) => number, tol: number): 'optimal' | 'unbounded' => {
    const y = new Float64Array(m);
    const d = new Float64Array(m);
    let stall = 0;
    for (let it = 0; it < 20000; it++) {
      if (it && it % 60 === 0) refactor();
      y.fill(0);
      for (let i = 0; i < m; i++) {
        const cb = cost(basis[i]);
        if (cb) for (let k = 0; k < m; k++) y[k] += cb * inv[i][k];
      }
      // Entering column: largest gain; the first with any gain once the value stalls (Bland)
      let enter = -1;
      let best = -tol;
      for (let j = 0; j < n; j++) {
        if (isBasic[j]) continue;
        const a = A[j];
        let r = cost(j);
        for (let k = 0; k < m; k++) r -= y[k] * a[k];
        if (r < best) {
          enter = j;
          if (stall > 40) break;
          best = r;
        }
      }
      if (enter < 0) return 'optimal';
      const a = A[enter];
      for (let i = 0; i < m; i++) {
        let s = 0;
        for (let k = 0; k < m; k++) s += inv[i][k] * a[k];
        d[i] = s;
      }
      let leave = -1;
      let step = Infinity;
      for (let i = 0; i < m; i++) {
        // An artificial variable that is still basic at zero must not grow
        const art = basis[i] >= n && phase === 2;
        if (d[i] > EPS || (art && Math.abs(d[i]) > EPS)) {
          const t = art ? 0 : Math.max(0, xb[i]) / d[i];
          if (t < step - 1e-12 || (t < step + 1e-12 && (leave < 0 || (stall > 40 ? basis[i] < basis[leave] : Math.abs(d[i]) > Math.abs(d[leave]))))) {
            step = Math.min(step, t);
            leave = i;
          }
        }
      }
      if (leave < 0) return 'unbounded';
      stall = step > 1e-11 ? 0 : stall + 1;
      const p = d[leave];
      for (let k = 0; k < m; k++) inv[leave][k] /= p;
      xb[leave] /= p;
      for (let i = 0; i < m; i++) {
        if (i === leave || d[i] === 0) continue;
        for (let k = 0; k < m; k++) inv[i][k] -= d[i] * inv[leave][k];
        xb[i] -= d[i] * xb[leave];
        if (Math.abs(xb[i]) < 1e-13) xb[i] = 0;
      }
      isBasic[basis[leave]] = 0;
      basis[leave] = enter;
      isBasic[enter] = 1;
    }
    return 'optimal';
  };

  let phase = 1;
  let bad = 0;
  // A start from the solution of a similar programme skips the first phase, if it is feasible here too
  let warm = false;
  if (start?.length === m && start.every((j) => j >= 0 && j < n)) {
    start.forEach((j, i) => ((isBasic[basis[i]] = 0), (basis[i] = j)));
    basis.forEach((j) => (isBasic[j] = 1));
    warm = refactor() && xb.every((v) => v >= -1e-12);
    if (!warm) {
      isBasic.fill(0);
      basis.forEach((_, i) => ((basis[i] = n + i), (isBasic[n + i] = 1)));
      inv = Array.from({ length: m }, (_, i) => Float64Array.from({ length: m }, (_2, j) => (i === j ? 1 : 0)));
      xb = Float64Array.from(b);
    }
  }
  if (!warm) {
    run((j) => (j >= n ? 1 : 0), 1e-9);
    refactor();
    basis.forEach((j, i) => j >= n && (bad += Math.abs(xb[i])));
  }
  const none = { value: NaN, x: new Float64Array(n), y: new Float64Array(m) };
  if (bad > 1e-7) return { status: 'infeasible', ...none };
  phase = 2;
  if (run((j) => (j < n ? c[j] : 0), 1e-10 * Math.max(1, cmax)) === 'unbounded') return { status: 'unbounded', ...none };
  refactor();
  const x = new Float64Array(n);
  basis.forEach((j, i) => j < n && (x[j] = Math.max(0, xb[i]) / cs[j]));
  const y = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    const cb = basis[i] < n ? c[basis[i]] : 0;
    for (let k = 0; k < m; k++) y[k] += cb * inv[i][k];
  }
  for (let k = 0; k < m; k++) y[k] *= scale[k];
  let value = 0;
  for (let j = 0; j < n; j++) value += lp.c[j] * x[j];
  return { status: 'optimal', value, x, y, basis };
}
