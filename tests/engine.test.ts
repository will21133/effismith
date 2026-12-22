// The engine against R (Benchmarking, lpSolve, frontier, AER; tests/fixtures/make_reference.R) and textbook examples.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as D from '../core/dea.ts';
import * as S from '../core/stats.ts';
import { solveLP } from '../core/lp.ts';
import { rng } from '../core/random.ts';
import { exampleProject } from '../core/example.ts';
import { explain } from '../core/analysis.ts';
import { columnsOf, parseDelimited } from '../app/importers.ts';

const file = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const ref = JSON.parse(file('reference.json'));
const cols = columnsOf(parseDelimited(file('panel.csv')));
const col = (n: string) => cols.find((c) => c.name === n)!.values as number[];
const rows = col('year').map((_, i) => i);
const unit = (i: number, bad: boolean): D.Unit => ({ x: ['labour', 'capital', 'energy'].map((n) => col(n)[i]), y: ['sales', 'service'].map((n) => col(n)[i]), b: bad ? [col('co2')[i]] : [] });
const first = rows.filter((i) => col('year')[i] === 2020);
const near = (a: number | null, b: number | null, what: string, tol = 1e-6) => assert.ok(b === null ? a === null : a !== null && Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${what}: ${a} instead of ${b}`);

test('linear programmes: feasible, dual feasible and equal values on random problems', () => {
  const r = rng(5);
  for (let k = 0; k < 400; k++) {
    const m = 2 + Math.floor(r() * 9);
    const n = m + 5 + Math.floor(r() * 60);
    const A = Array.from({ length: n }, () => Float64Array.from({ length: m }, () => (r() < 0.3 ? 0 : (r() - 0.3) * 10 ** Math.floor(r() * 4))));
    const x0 = Array.from({ length: n }, () => (r() < 0.5 ? 0 : r() * 5));
    const b = Array.from({ length: m }, (_, i) => A.reduce((t, c, j) => t + c[i] * x0[j], 0));
    const c = Array.from({ length: n }, () => r() * 10);
    const q = solveLP({ cols: A, c, b });
    assert.equal(q.status, 'optimal');
    b.forEach((v, i) => near(A.reduce((t, a, j) => t + a[i] * q.x[j], 0), v, `row ${i}`));
    near(b.reduce((t, v, i) => t + v * q.y[i], 0), q.value, 'dual value');
    assert.ok(Math.min(...c.map((v, j) => v - A[j].reduce((t, a, i) => t + a * q.y[i], 0))) > -1e-5);
  }
  assert.equal(solveLP({ cols: [Float64Array.of(1), Float64Array.of(1)], c: [1, 1], b: [-1] }).status, 'infeasible');
  assert.equal(solveLP({ cols: [Float64Array.of(1), Float64Array.of(-1)], c: [-1, 0], b: [1] }).status, 'unbounded');
});

test('directional distance function and Malmquist–Luenberger index as in R', () => {
  const f = JSON.parse(file('reference_ddf.json'));
  const u = first.map((i) => unit(i, true));
  for (const rts of ['crs', 'vrs'] as const)
    for (const o of ['out', 'non'] as const) {
      const q = { measure: 'ddf', orientation: o, rts } as const;
      const s = D.scores(u, q);
      s.forEach((x, i) => near(x.eff, f[`ddf_${rts}_${o}`].eff[i], `DDF ${rts} ${o} ${i}`));
      D.scores(u, { ...q, super: true }).forEach((x, i) => near(x.eff, f[`ddf_${rts}_${o}`].super[i], `super DDF ${rts} ${o} ${i}`));
      // The targets can be reached with the reference units
      s.forEach((x, i) => u[i].b.forEach((_, k) => near(x.peers.reduce((t, p) => t + p.w * u[p.j].b[k], 0), x.target.b[k], `undesirable output of the reference ${i}`, 1e-5)));
    }
  D.scores(u, { measure: 'ddf', orientation: 'out', rts: 'crs', disposal: 'free' }).forEach((x, i) => near(x.eff, f.ddf_free[i], `free disposal ${i}`));
  const years = [...new Set(col('year'))].sort();
  const panel = years.map((t) => rows.filter((i) => col('year')[i] === t).map((i) => unit(i, true)));
  D.malmquist(panel, { measure: 'ddf', orientation: 'out' }, 'adjacent').forEach((c, k) => { near(c.m, f.ml.mi[k], `ML ${k}`); near(c.ec, f.ml.ec[k], `ML efficiency ${k}`); });
  D.malmquist(panel, { measure: 'ddf', orientation: 'out' }, 'global').forEach((c, k) => near(c.m, f.ml_global.mi[k], `global ML ${k}`));
});

test('standard errors clustered by unit as in R (sandwich)', () => {
  const f = JSON.parse(file('reference_ddf.json')).cluster;
  const firm = cols.find((c) => c.name === 'firm')!.values as string[];
  const order = [...rows].sort((a, b) => col('year')[a] - col('year')[b] || a - b);
  const X = order.map((i) => [1, col('age')[i], col('region')[i], col('density')[i]]);
  const names = ['Intercept', 'age', 'region', 'density'];
  const by = order.map((i) => firm.indexOf(firm[i]));
  S.tobit(f.y, X, names, { high: 1 }, by)!.coef.forEach((c, j) => near(c.se, f.tobit[j], `tobit ${c.name}`, 1e-4));
  S.ols(f.y, X, names, by)!.coef.forEach((c, j) => near(c.se, f.ols[j], `ols ${c.name}`));
});

test('CCR, BCC and the other returns to scale, both directions, slacks and super-efficiency as in R', () => {
  const u = first.map((i) => unit(i, false));
  for (const [r, rts] of [['crs', 'crs'], ['vrs', 'vrs'], ['drs', 'nirs'], ['irs', 'ndrs']] as const)
    for (const o of ['in', 'out'] as const) {
      const f = ref[`radial_${r}_${o}`];
      const s = D.scores(u, { measure: 'radial', orientation: o, rts });
      s.forEach((x, i) => {
        near(x.eff, f.eff[i], `${r} ${o} ${i}`);
        near([...x.slack.x, ...x.slack.y].reduce((a, b) => a + b, 0), f.slack[i], `slack ${r} ${o} ${i}`, 1e-4);
      });
      D.scores(u, { measure: 'radial', orientation: o, rts, super: true }).forEach((x, i) => near(x.eff, f.super[i], `super ${r} ${o} ${i}`));
    }
});

test('slacks-based measure with and without undesirable outputs, and its super-efficiency', () => {
  for (const bad of [false, true])
    for (const rts of ['crs', 'vrs'] as const)
      for (const o of ['non', 'in', 'out'] as const) {
        const u = first.map((i) => unit(i, bad));
        const f = ref[`sbm_${bad ? 'bad' : 'good'}_${rts}_${o}`];
        D.scores(u, { measure: 'sbm', orientation: o, rts }).forEach((x, i) => near(x.eff, f.eff[i], `SBM ${bad} ${rts} ${o} ${i}`));
        D.scores(u, { measure: 'sbm', orientation: o, rts, super: true }).forEach((x, i) => near(x.eff, f.super[i], `super SBM ${bad} ${rts} ${o} ${i}`));
      }
  // Tone (2001, 2002): six units, two inputs, one output
  const t = [[4, 3], [7, 3], [8, 1], [4, 2], [2, 4], [10, 1]].map((x) => ({ x, y: [1], b: [] }));
  const e = (q: Partial<D.Model>) => D.scores(t, { measure: 'sbm', orientation: 'non', rts: 'crs', ...q }).map((s) => Number(s.eff!.toFixed(4)));
  assert.deepEqual(e({ measure: 'radial', orientation: 'in' }), [0.8571, 0.6316, 1, 1, 1, 1]);
  assert.deepEqual(e({}), [0.8333, 0.619, 1, 1, 1, 0.9]);
  assert.deepEqual(e({ super: true }), [0.8333, 0.619, 1.125, 1.25, 1.5, 0.9]);
});

test('targets are attainable and efficient; units of measurement do not matter', () => {
  const u = first.map((i) => unit(i, true));
  for (const q of [{ measure: 'radial', orientation: 'in', rts: 'vrs' }, { measure: 'radial', orientation: 'out', rts: 'crs' }, { measure: 'sbm', orientation: 'non', rts: 'vrs' }] as D.Model[]) {
    const s = D.scores(u, q);
    s.forEach((x, i) => {
      const again = D.evaluate(x.target, [...u, x.target], q);
      near(again.eff, 1, `target ${q.measure} ${i}`, 1e-5);
      assert.ok(x.target.y.every((v, k) => v >= u[i].y[k] * (1 - 1e-6)) && x.target.x.every((v, k) => v <= u[i].x[k] * (1 + 1e-6)));
    });
    const scaled = u.map((o) => ({ x: o.x.map((v, k) => v * [1e6, 1, 1e-4][k]), y: o.y.map((v, k) => v * [1, 1e5][k]), b: o.b.map((v) => v * 1000) }));
    D.scores(scaled, q).forEach((x, i) => near(x.eff, s[i].eff, `rescaled ${q.measure} ${i}`, 1e-6));
  }
});

test('returns to scale follow from the scores', () => {
  const u = first.map((i) => unit(i, false));
  const s = D.scaleEfficiency(u, { measure: 'radial', orientation: 'in' });
  s.forEach((x, i) => {
    const [c, v, d] = [ref.radial_crs_in.eff[i], ref.radial_vrs_in.eff[i], ref.radial_drs_in.eff[i]];
    near(x.scale, c / v, `scale ${i}`);
    assert.equal(x.rts, Math.abs(c / v - 1) < 1e-6 ? 'constant' : Math.abs(d - v) < 1e-6 ? 'decreasing' : 'increasing');
  });
});

test('Malmquist index against neighbouring and global frontiers', () => {
  const panel = [2020, 2021, 2022, 2023].map((y) => rows.filter((i) => col('year')[i] === y).map((i) => unit(i, false)));
  for (const o of ['in', 'out'] as const) {
    const f = ref[`malmquist_${o}`];
    D.malmquist(panel, { measure: 'radial', orientation: o }, 'adjacent').forEach((c, k) => {
      near(c.m, f.mi[k], `MI ${o} ${k}`);
      near(c.ec, f.ec[k], `EC ${o} ${k}`);
      near(c.pec, f.pec[k], `PEC ${o} ${k}`);
      near(c.ec! * c.tc!, c.m, 'product');
      near(c.pec! * c.sec!, c.ec, 'product');
    });
  }
  const g = D.malmquist(panel, { measure: 'radial', orientation: 'in' }, 'global');
  g.forEach((c, k) => near(c.m, ref.malmquist_global.mi[k], `global ${k}`));
  // The package's own function agrees
  const names = [...new Set(cols.find((c) => c.name === 'firm')!.values as unknown as string[])];
  const m = D.malmquist(panel, { measure: 'radial', orientation: 'in' }, 'adjacent');
  ref.malmquist_pkg.m.forEach((v: number | null, i: number) => {
    if (v === null || ref.malmquist_pkg.time[i] === 2020) return;
    near(m.find((c) => c.t === ref.malmquist_pkg.time[i] - 2021 && names[c.unit] === ref.malmquist_pkg.id[i])!.m, v, `package ${i}`);
  });
});

test('Tobit and stochastic frontier regressions', () => {
  const X = first.map((i) => [1, col('age')[i], col('region')[i], col('density')[i]]);
  const names = ['Intercept', 'age', 'region', 'density'];
  const t = S.tobit(ref.radial_vrs_in.eff, X, names, { high: 1 })!;
  t.coef.forEach((c, i) => (near(c.est, ref.tobit.coef[i], `tobit ${c.name}`, 1e-4), near(c.se, ref.tobit.se[i], `tobit SE ${c.name}`, 1e-3)));
  near(t.sigma, ref.tobit.sigma, 'sigma', 1e-4);
  near(t.logLik, ref.tobit.logLik, 'log L', 1e-5);
  assert.ok(t.converged);
  const L = rows.map((i) => [1, ...['labour', 'capital', 'energy'].map((n) => Math.log(col(n)[i]))]);
  const p = S.stochasticFrontier(rows.map((i) => Math.log(col('sales')[i])), L, ['Intercept', 'labour', 'capital', 'energy'], false)!;
  const f = ref.sfa_prod;
  p.coef.forEach((c, i) => (near(c.est, f.coef[i], `frontier ${c.name}`, 2e-3), near(c.se, f.se[i], `frontier SE ${c.name}`, 2e-2)));
  near(p.sigma2, f.coef[4], 'σ²', 2e-3);
  near(p.gamma, f.coef[5], 'γ', 2e-3);
  near(p.logLik, f.logLik, 'log L', 1e-5);
  // The package reports E[exp(−u)], here E[u]: the order is the same and the size close
  p.u.forEach((u, i) => near(Math.exp(-u), f.eff[i], `efficiency ${i}`, 0.02));
  // Slack regression, cost direction; many zeros push γ to its limit in R as well
  const c = S.stochasticFrontier(ref.sfa.y, X, names, true)!;
  assert.ok(c.logLik >= ref.sfa.logLik - 1e-3, `${c.logLik} against ${ref.sfa.logLik}`);
  assert.ok(c.gamma > 0.999);
});

test('bootstrap: bias-corrected scores close to R, below the scores, inside their intervals', () => {
  const u = first.map((i) => unit(i, false));
  const b = S.bootstrap(u, { measure: 'radial', orientation: 'in', rts: 'vrs' }, 600, 7);
  let d = 0;
  b.forEach((x, i) => {
    const e = ref.radial_vrs_in.eff[i];
    assert.ok(x!.corrected < e && x!.lo < x!.corrected && x!.hi <= e + 1e-9 && x!.corrected < x!.hi, `${i}: ${JSON.stringify(x)} ${e}`);
    d += Math.abs(x!.corrected - ref.boot.bc[i]) / b.length;
  });
  assert.ok(d < 0.015, `mean difference ${d}`);
  assert.deepEqual(S.bootstrap(u, { measure: 'radial', orientation: 'in', rts: 'vrs' }, 60, 7), S.bootstrap(u, { measure: 'radial', orientation: 'in', rts: 'vrs' }, 60, 7));
});

test('truncated regression as maximised in R; bootstrap errors are of the right size', () => {
  const p = exampleProject('en');
  p.options.second = 'truncated';
  const t = explain(p).truncated!;
  assert.equal(t.used, 57);
  near(t.logLik, 66.19926, 'log likelihood', 1e-6);
  near(t.sigma, 0.0870195, 'sigma', 1e-5);
  near(t.coef[0].est, 0.896151, 'coefficient 0', 1e-5);
  near(t.coef[1].est, -0.0007154293, 'coefficient 1', 1e-6);
  near(t.coef[2].est, -0.002114321, 'coefficient 2', 1e-6);
  assert.ok(t.coef.every((c) => c.lo < c.est && c.est < c.hi && c.se! > 0));
});
