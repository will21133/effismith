// Self-test of an installed app (CI): example project, all results, files with charts.
import { api } from './api.ts';
import { run } from './compute.ts';
import { reportFigures } from './figures.tsx';

export async function runSelftest() {
  const out: Record<string, unknown> = {};
  try {
    const { id } = await api.example('en');
    const { project } = await api.get(id);
    const e = await run(project, 'efficiency').result;
    const m = await run(project, 'productivity').result;
    const s = await run(project, 'three').result;
    out.mean = e.results.reduce((a, r) => a + r.eff!, 0) / e.results.length;
    out.tfp = m.total.m;
    out.adjusted = s.after.length;
    const figures = await reportFigures(project, e, m);
    out.figures = figures.length;
    out.docx = (await api.export(id, { kind: 'docx', lang: 'en', figures })).name;
    out.xlsx = (await api.export(id, { kind: 'xlsx', lang: 'zh' })).name;
    out.ok = e.results.length === 88 && Math.abs((out.mean as number) - 0.9) < 0.005 && m.total.m! > 1 && figures.length === 4;
    out.step = 'done';
  } catch (e) {
    out.ok = false;
    out.step = 'error';
    out.error = String((e as Error)?.message ?? e);
  }
  await api.selftest(out).catch(() => {});
}
