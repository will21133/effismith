// MCP server: an assistant imports data, measures efficiency and explains it with Effismith's engine; the user sees the same project in the app.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, isAbsolute } from 'node:path';
import { z } from 'zod';
import { APP_VERSION, UserError, emptyProject, type Change, type Options, type Project } from '../core/model.ts';
import { efficiency, explain, isEfficient, prepare, productivity, threeStage, type Note } from '../core/analysis.ts';
import { explainTable, modelName, productivityTables, reportText, scoreTable, summaryTable, targetTable, threeStageTables, type Table } from '../core/report.ts';
import type { Coefficient } from '../core/stats.ts';
import type { Store } from '../app/store.ts';
import { DATA_EXT, importTable } from '../app/importers.ts';
import { EXPORT_KINDS, everything, makeExport } from '../app/exporters.ts';
import { saveFile } from '../app/server.ts';

const r4 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? null : Number(v.toPrecision(5)));
const rp = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? null : v < 0.0001 ? '<0.0001' : Number(v.toFixed(4)));

export function createMcpServer(store: Store): McpServer {
  const server = new McpServer(
    { name: 'effismith', version: APP_VERSION },
    {
      instructions: `Effismith measures the efficiency of comparable units (firms, banks, provinces, schools, ports …) by data envelopment analysis (DEA), like DEAP or MaxDEA: CCR and BCC models, slacks-based SBM with undesirable outputs, super-efficiency, scale efficiency, the Malmquist productivity index, bootstrap, Tobit regression and three-stage DEA.
Flow: create_project → import_data (a file the user names) → set_roles (which columns are inputs, outputs, undesirable outputs, environmental variables, unit names, period) → check_data → measure_efficiency → unit_details for single units → productivity_change (panel data) → explain_efficiency or three_stage (environmental variables) → report or export.
Choosing a model: input-oriented when the units control their inputs and outputs are given (public services), output-oriented when inputs are fixed; vrs when units differ in size, crs for long-run comparison; SBM (measure sbm, orientation non) when slacks matter or there are undesirable outputs; super to rank efficient units. Ask the user which indicators make sense; the choice of inputs and outputs is a matter of their field, not of the software.
Scores are relative: 1 means no other unit in this data does better, not that nothing can be improved. Scores from different models or data sets cannot be compared. Never invent data.`,
    },
  );
  const ok = (data: unknown) => ({ content: [{ type: 'text' as const, text: typeof data === 'string' ? data : JSON.stringify(data, null, 1) }] });
  const wrap =
    <A,>(fn: (a: A) => Promise<unknown> | unknown) =>
    async (a: A) => {
      try {
        return ok(await fn(a));
      } catch (e) {
        const text = e instanceof UserError ? (e.message === 'Project not found.' ? 'Project not found. Call list_projects to see the names and ids.' : e.message) : `Unexpected error: ${(e as Error)?.message ?? e}`;
        return { isError: true, content: [{ type: 'text' as const, text }] };
      }
    };
  const open = (ref: string): { id: string; p: Project } => {
    const l = store.list();
    const x = l.find((q) => q.id === ref) ?? l.find((q) => q.name === ref) ?? l.find((q) => q.name.toLowerCase() === ref.trim().toLowerCase());
    if (!x) throw new UserError(`No project “${ref}”. Projects: ${l.slice(0, 20).map((q) => q.name).join(', ') || 'none'}.`);
    return { id: x.id, p: store.read(x.id) };
  };
  const project = z.string().describe('Project name or id');
  const notesOf = (n: Note[]) => n.map((x) => `${x.level === 'warn' ? 'warning' : 'note'}: ${x.en}`);
  const columns = (p: Project) => p.data?.columns.map((c) => c.name) ?? [];
  const find = (p: Project, name: string): string => {
    const all = columns(p);
    const c = all.find((x) => x === name) ?? all.find((x) => x.toLowerCase().trim() === name.toLowerCase().trim());
    if (!c) throw new UserError(`No column “${name}”. Columns: ${all.slice(0, 80).join(', ')}.`);
    return c;
  };
  const optionShape = {
    measure: z.enum(['radial', 'sbm']).optional().describe('radial: proportional (CCR/BCC). sbm: slacks-based measure; handles undesirable outputs'),
    orientation: z.enum(['in', 'out', 'non']).optional().describe('in: reduce inputs; out: raise outputs; non: both, only with sbm'),
    returns_to_scale: z.enum(['crs', 'vrs', 'nirs', 'ndrs']).optional().describe('crs: constant (CCR); vrs: variable (BCC); nirs / ndrs: non-increasing / non-decreasing'),
    super_efficiency: z.boolean().optional().describe('Rank the efficient units by scores above 1'),
    frontier: z.enum(['period', 'pooled']).optional().describe('Panel data: one frontier for each period (default), or one for all'),
    bootstrap: z.number().int().min(0).max(5000).optional().describe('Replications for bias-corrected scores and intervals (radial only), e.g. 1000; 0 = none'),
  };
  type Opt = { measure?: Options['measure']; orientation?: Options['orientation']; returns_to_scale?: Options['rts']; super_efficiency?: boolean; frontier?: Options['frontier']; bootstrap?: number };
  /** Options given with a call are saved, so that the app shows the same analysis. */
  const withOptions = (ref: string, a: Opt, more: Partial<Options> = {}): { id: string; p: Project } => {
    const { id, p } = open(ref);
    const o: Partial<Options> = { ...(a.measure ? { measure: a.measure } : {}), ...(a.orientation ? { orientation: a.orientation } : {}), ...(a.returns_to_scale ? { rts: a.returns_to_scale } : {}), ...(a.super_efficiency !== undefined ? { super: a.super_efficiency } : {}), ...(a.frontier ? { frontier: a.frontier } : {}), ...(a.bootstrap !== undefined ? { bootstrap: a.bootstrap } : {}), ...more };
    if ((o.orientation ?? (a.measure ? undefined : p.options.orientation)) === 'non' && (o.measure ?? p.options.measure) === 'radial') throw new UserError('A radial model needs a direction: orientation in or out. Use measure sbm for a non-oriented model.');
    if (a.measure === 'sbm' && !a.orientation && p.options.measure === 'radial') o.orientation = 'non';
    if (!Object.keys(o).length) return { id, p };
    return { id, p: store.change(id, { options: o }).project };
  };
  const tableText = (t: Table) => `${t.title}\n${t.rows.map((r) => r.join(' | ')).join('\n')}${t.note ? `\n${t.note}` : ''}`;

  server.registerTool('list_projects', { description: 'Effismith projects on this computer, newest first.', inputSchema: {}, annotations: { readOnlyHint: true } }, wrap(() => store.list().map((x) => ({ id: x.id, name: x.name, rows: x.rows, inputs: x.inputs, outputs: x.outputs, panel_data: x.periods, modified: new Date(x.modified).toISOString() }))));

  server.registerTool(
    'create_project',
    { description: 'Create an empty project. Then import_data.', inputSchema: { name: z.string().min(1).max(200), notes: z.string().max(5000).optional() } },
    wrap(({ name, notes }: { name: string; notes?: string }) => {
      if (store.list().some((x) => x.name === name)) throw new UserError(`A project named “${name}” already exists. Use it, or choose another name.`);
      return { id: store.create({ ...emptyProject(name), notes: notes ?? '' }), name, next: 'import_data' };
    }),
  );

  server.registerTool(
    'get_project',
    { description: 'Columns, roles and options of a project.', inputSchema: { project }, annotations: { readOnlyHint: true } },
    wrap(({ project: ref }: { project: string }) => {
      const { id, p } = open(ref);
      return { id, name: p.name, notes: p.notes || undefined, source: p.data?.source, rows: p.data?.columns[0]?.values.length ?? 0, columns: columns(p), roles: p.roles, model: modelName(p, 'en'), options: p.options, ...(p.omit.length ? { rows_left_out: p.omit.map((o) => ({ row: o.row + 1, reason: o.why || undefined })) } : {}) };
    }),
  );

  server.registerTool(
    'import_data',
    {
      description: `Import a table (absolute path of a ${DATA_EXT.map((x) => '.' + x).join(', ')} file): one row per unit, or per unit and year, column names in the first row. Replaces the data of the project. Returns the columns with examples; then call set_roles.`,
      inputSchema: { project, path: z.string() },
    },
    wrap(({ project: ref, path }: { project: string; path: string }) => {
      const { id } = open(ref);
      if (!isAbsolute(path)) throw new UserError('Give the absolute path of the file, e.g. /Users/me/firms.xlsx or C:\\\\Users\\\\me\\\\firms.xlsx.');
      const ext = extname(path).slice(1).toLowerCase();
      if (!DATA_EXT.includes(ext)) throw new UserError(`Effismith reads ${DATA_EXT.map((x) => '.' + x).join(', ')} files, not .${ext}.`);
      if (!existsSync(path) || !statSync(path).isFile()) throw new UserError(`No file at ${path}.`);
      const cols = importTable(basename(path), readFileSync(path));
      const p = store.change(id, { data: { source: basename(path), columns: cols }, omit: [] }).project;
      return { rows: cols[0]?.values.length ?? 0, columns: cols.map((c) => { const v = c.values.filter((x) => x !== null); const u = [...new Set(v)]; return { name: c.name, type: v.every((x) => typeof x === 'number') ? 'number' : 'text', different_values: u.length, examples: u.slice(0, 4), ...(v.length < c.values.length ? { missing: c.values.length - v.length } : {}) }; }), roles_kept: p.roles.inputs.length ? p.roles : undefined, next: 'set_roles, after asking the user which columns are inputs and outputs if that is not clear' };
    }),
  );

  server.registerTool(
    'set_roles',
    {
      description: 'Say what the columns mean. Roles that are not given stay as they are; a column can have one role only.',
      inputSchema: {
        project,
        unit: z.string().optional().describe('Column with the names of the units'),
        period: z.string().optional().describe('Column with the year or period, for panel data; "" for none'),
        inputs: z.array(z.string()).min(1).max(30).optional().describe('Resources used: less is better'),
        outputs: z.array(z.string()).min(1).max(30).optional().describe('Desirable results: more is better'),
        undesirable_outputs: z.array(z.string()).max(10).optional().describe('Unwanted results, e.g. emissions, bad loans'),
        environmental: z.array(z.string()).max(30).optional().describe('Circumstances the units do not control, for explain_efficiency and three_stage'),
      },
    },
    wrap((a: { project: string; unit?: string; period?: string; inputs?: string[]; outputs?: string[]; undesirable_outputs?: string[]; environmental?: string[] }) => {
      const { id, p } = open(a.project);
      if (!p.data) throw new UserError('Import data first.');
      const all = [a.unit, a.period, ...(a.inputs ?? []), ...(a.outputs ?? []), ...(a.undesirable_outputs ?? []), ...(a.environmental ?? [])].filter((x): x is string => !!x).map((x) => find(p, x));
      const dup = all.find((x, i) => all.indexOf(x) !== i);
      if (dup) throw new UserError(`${dup} was given two roles.`);
      const many = (l?: string[]) => l?.map((x) => find(p, x));
      const roles: Change['roles'] = { ...(a.unit !== undefined ? { unit: a.unit ? find(p, a.unit) : null } : {}), ...(a.period !== undefined ? { period: a.period ? find(p, a.period) : null } : {}), ...(a.inputs ? { inputs: many(a.inputs) } : {}), ...(a.outputs ? { outputs: many(a.outputs) } : {}), ...(a.undesirable_outputs ? { bads: many(a.undesirable_outputs) } : {}), ...(a.environmental ? { env: many(a.environmental) } : {}) };
      const next = store.change(id, { roles }).project;
      return { roles: next.roles, next: 'check_data' };
    }),
  );

  server.registerTool(
    'check_data',
    { description: 'Usable rows, periods, ranges of all indicators and problems to settle before the analysis: missing or negative values, too few units, zeros, an input that goes down when outputs go up, duplicates.', inputSchema: { project }, annotations: { readOnlyHint: true } },
    wrap(({ project: ref }: { project: string }) => {
      const { p } = open(ref);
      const pre = prepare(p);
      const range = (c: string) => { const v = pre.rows.map((r) => p.data!.columns.find((x) => x.name === c)!.values[r.row]).filter((x): x is number => typeof x === 'number').sort((x, y) => x - y); return { name: c, min: r4(v[0]), median: r4(v[v.length >> 1]), max: r4(v[v.length - 1]) }; };
      return { usable_rows: pre.rows.length, units: new Set(pre.rows.map((r) => r.unit)).size, ...(pre.periods.length > 1 ? { periods: pre.periods } : {}), inputs: p.roles.inputs.map(range), outputs: p.roles.outputs.map(range), ...(p.roles.bads.length ? { undesirable_outputs: p.roles.bads.map(range) } : {}), ...(p.roles.env.length ? { environmental: p.roles.env.map(range) } : {}), findings: pre.notes.length ? notesOf(pre.notes) : 'no problems found' };
    }),
  );

  server.registerTool(
    'leave_out_rows',
    { description: 'Leave rows out of the analysis, each with a reason (it appears in the report), or use all rows again with an empty list. Only for a stated reason: removing a unit changes the scores of the others.', inputSchema: { project, rows: z.array(z.object({ row: z.number().int().min(1).describe('Row of the data, from 1, header not counted'), reason: z.string().max(500) })).max(1000) } },
    wrap(({ project: ref, rows }: { project: string; rows: { row: number; reason: string }[] }) => {
      const { id, p } = open(ref);
      const n = p.data?.columns[0]?.values.length ?? 0;
      const bad = rows.find((r) => r.row > n);
      if (bad) throw new UserError(`There is no row ${bad.row}: the data has ${n} rows.`);
      store.change(id, { omit: rows.map((r) => ({ row: r.row - 1, why: r.reason })) });
      return { left_out: rows.length, rows_in_use: n - rows.length };
    }),
  );

  server.registerTool(
    'measure_efficiency',
    {
      description: 'Efficiency scores with technical, pure technical and scale efficiency, returns to scale and rank. The options are saved. Large tables are shortened to the best and worst; use unit_details for one unit or export for all.',
      inputSchema: { project, ...optionShape, limit: z.number().int().min(5).max(500).optional().describe('Rows to return, default 60') },
    },
    wrap((a: { project: string; limit?: number } & Opt) => {
      const { p } = withOptions(a.project, a);
      const e = efficiency(p);
      const many = e.summary.length > 1;
      const l = [...e.results].sort((x, y) => (y.eff ?? -1) - (x.eff ?? -1));
      const lim = a.limit ?? 60;
      const show = l.length > lim ? [...l.slice(0, Math.ceil(lim / 2)), ...l.slice(-Math.floor(lim / 2))] : l;
      return {
        model: modelName(p, 'en'),
        averages: e.summary.map((s) => ({ ...(many ? { period: s.period } : {}), n: s.n, mean_score: r4(s.mean), min: r4(s.min), efficient_units: s.efficient, technical: r4(s.crs), pure_technical: r4(s.vrs), scale: r4(s.scale) })),
        ...(l.length > lim ? { shown: `the ${Math.ceil(lim / 2)} best and ${Math.floor(lim / 2)} worst of ${l.length}` } : {}),
        scores: show.map((r) => ({ unit: r.unit, ...(many ? { period: r.period } : {}), score: r4(r.eff), rank: r.rank, technical: r4(r.crs), pure_technical: r4(r.vrs), scale: r4(r.scale), returns_to_scale: r.rts, ...(r.boot ? { bias_corrected: r4(r.boot.corrected), ci_95: [r4(r.boot.lo), r4(r.boot.hi)] } : {}) })),
        findings: notesOf(e.notes),
      };
    }),
  );

  server.registerTool(
    'unit_details',
    { description: 'Why is a unit inefficient and what would make it efficient: targets, savings and shortfalls for every indicator, and the units it is compared with.', inputSchema: { project, unit: z.string(), period: z.string().optional() }, annotations: { readOnlyHint: true } },
    wrap(({ project: ref, unit, period }: { project: string; unit: string; period?: string }) => {
      const { p } = open(ref);
      const e = efficiency({ ...p, options: { ...p.options, bootstrap: 0 } });
      const hit = e.results.filter((r) => r.unit.toLowerCase() === unit.trim().toLowerCase() && (!period || r.period === String(period)));
      if (!hit.length) throw new UserError(`No unit “${unit}”${period ? ` in ${period}` : ''}. Units: ${[...new Set(e.results.map((r) => r.unit))].slice(0, 40).join(', ')}.`);
      const val = (c: string, i: number) => p.data!.columns.find((x) => x.name === c)!.values[i] as number;
      return {
        model: modelName(p, 'en'),
        details: hit.slice(0, 12).map((r) => ({
          unit: r.unit,
          ...(r.period ? { period: r.period } : {}),
          score: r4(r.eff),
          rank: r.rank,
          efficient: isEfficient(r),
          returns_to_scale: r.rts,
          targets: ([['x', p.roles.inputs, 'input'], ['y', p.roles.outputs, 'output'], ['b', p.roles.bads, 'undesirable']] as const).flatMap(([k, l, role]) => l.map((c, i) => { const now = val(c, r.row); const t = r.score.target[k][i]; return { indicator: c, role, now: r4(now), target: r4(t), change_percent: now ? r4((100 * (t - now)) / now) : null }; })),
          compared_with: r.peers.filter((q) => q.unit !== r.unit || q.period !== r.period).map((q) => ({ unit: q.unit, ...(p.options.frontier === 'pooled' && q.period ? { period: q.period } : {}), weight: r4(q.w) })),
          serves_as_reference_for: r.used,
        })),
      };
    }),
  );

  server.registerTool(
    'productivity_change',
    {
      description: 'Malmquist productivity index for panel data (needs a period column): total factor productivity, split into efficiency change (catching up) and technical change (shift of the frontier), and further into pure efficiency and scale. Above 1 = improvement.',
      inputSchema: { project, index: z.enum(['adjacent', 'global']).optional().describe('adjacent: Färe et al. 1994 (default). global: one frontier over all periods, circular, always defined'), measure: optionShape.measure, orientation: optionShape.orientation },
    },
    wrap((a: { project: string; index?: Options['index'] } & Opt) => {
      const { p } = withOptions(a.project, a, a.index ? { index: a.index } : {});
      const m = productivity(p);
      const o = (x: { m: number | null; ec: number | null; tc: number | null; pec: number | null; sec: number | null }) => ({ tfp: r4(x.m), efficiency_change: r4(x.ec), technical_change: r4(x.tc), pure_efficiency_change: r4(x.pec), scale_change: r4(x.sec) });
      return { units: m.units.length, by_period: m.byPeriod.map((x) => ({ from: x.from, to: x.to, ...o(x) })), mean: o(m.total), by_unit: m.byUnit.slice(0, 100).map((x) => ({ unit: x.unit, ...o(x) })), ...(m.notes.length ? { findings: notesOf(m.notes) } : {}) };
    }),
  );

  const coefs = (c: Coefficient[]) => c.map((x) => ({ variable: x.name, coefficient: r4(x.est), se: r4(x.se), z: r4(x.z), p: rp(x.p) }));
  server.registerTool(
    'explain_efficiency',
    { description: 'Regression of the scores on the environmental variables: Tobit (scores pile up at 1) or ordinary least squares.', inputSchema: { project, method: z.enum(['tobit', 'ols']).optional() } },
    wrap(({ project: ref, method }: { project: string; method?: Options['second'] }) => {
      const { p } = withOptions(ref, {}, method ? { second: method } : {});
      const x = explain(p);
      return { method: x.method, dependent: `score of the ${modelName(p, 'en')}`, n: x.n, coefficients: coefs(x.tobit?.coef ?? x.ols!.coef), ...(x.tobit ? { censored_at_1: x.tobit.censored.high, sigma: r4(x.tobit.sigma), log_likelihood: r4(x.tobit.logLik), lr_test_p: rp(x.tobit.lrP) } : { r2: r4(x.ols!.r2) }), findings: notesOf(x.notes) };
    }),
  );

  server.registerTool(
    'three_stage',
    { description: 'Three-stage DEA (Fried et al. 2002): input slacks are regressed on the environmental variables with a stochastic frontier, inputs are adjusted to equal circumstances and luck, and efficiency is measured again. Uses the input-oriented radial model.', inputSchema: { project }, annotations: { readOnlyHint: true } },
    wrap(({ project: ref }: { project: string }) => {
      const { p } = open(ref);
      const s = threeStage(p);
      const b = new Map(s.before.map((r) => [r.row, r]));
      return {
        slack_regressions: s.sfa.map((x) => ({ input: x.input, ...(x.period ? { period: x.period } : {}), ...(x.fit ? { coefficients: coefs(x.fit.coef), sigma2: r4(x.fit.sigma2), gamma: r4(x.fit.gamma), one_sided_lr: r4(x.fit.lr), p: rp(x.fit.lrP) } : { note: 'no slack' }) })),
        reading_of_coefficients: 'positive: more waste of the input when the variable is larger',
        scores: s.after.slice(0, 150).map((r) => ({ unit: r.unit, ...(r.period ? { period: r.period } : {}), before: { technical: r4(b.get(r.row)!.crs), pure: r4(b.get(r.row)!.vrs), scale: r4(b.get(r.row)!.scale) }, after: { technical: r4(r.crs), pure: r4(r.vrs), scale: r4(r.scale), returns_to_scale: r.rts } })),
        findings: notesOf(s.notes),
      };
    }),
  );

  server.registerTool(
    'report',
    { description: 'Methods and results text for a paper in English or Chinese, with the numbers filled in, and on request all tables as text.', inputSchema: { project, language: z.enum(['en', 'zh']).optional(), tables: z.boolean().optional() }, annotations: { readOnlyHint: true } },
    wrap((a: { project: string; language?: 'en' | 'zh'; tables?: boolean }) => {
      const { p } = open(a.project);
      const lang = a.language ?? 'en';
      const r = everything(p);
      const t = a.tables ? [scoreTable(p, r.e, lang), ...(r.e.summary.length > 1 ? [summaryTable(p, r.e, lang)] : []), targetTable(p, r.e, lang), ...(r.m ? productivityTables(p, r.m, lang) : []), ...(r.x ? [explainTable(p, r.x, lang)] : []), ...(r.s ? threeStageTables(p, r.s, lang) : [])] : [];
      return [reportText(p, r, lang), ...t.map(tableText)].join('\n\n');
    }),
  );

  server.registerTool(
    'export',
    { description: 'Save a file to the export folder (Downloads by default) and return its path: docx (report and tables), xlsx (all tables), csv (data with the scores), r (an R script that repeats the main results), project.', inputSchema: { project, kind: z.enum(EXPORT_KINDS as [string, ...string[]]), language: z.enum(['en', 'zh']).optional() } },
    wrap(({ project: ref, kind, language }: { project: string; kind: string; language?: 'en' | 'zh' }) => {
      const { p } = open(ref);
      const f = makeExport(p, kind as (typeof EXPORT_KINDS)[number], { lang: language ?? 'en' });
      return { saved: saveFile(f.fileName, f.data).path, ...(kind === 'docx' ? { note: 'The Word file made here has no charts; exporting from the app adds them.' } : {}) };
    }),
  );
  return server;
}
