// MCP server: an assistant imports data, measures efficiency and explains it with Effismith's engine; the user sees the same project in the app.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, isAbsolute } from 'node:path';
import { z } from 'zod';
import { APP_VERSION, UserError, applyChange, editValue, emptyProject, type Change, type Options, type Project } from '../core/model.ts';
import { compareModels, efficiency, explain, isEfficient, prepare, productivity, threeStage, type Note, type UnitResult } from '../core/analysis.ts';
import { chain, indexName, coefOf, modelName, reportText, type Table } from '../core/report.ts';
import type { Coefficient } from '../core/stats.ts';
import type { Store } from '../app/store.ts';
import { DATA_EXT, importTable } from '../app/importers.ts';
import { EXPORT_KINDS, allTables, everything, makeExport } from '../app/exporters.ts';
import { saveFile } from '../app/server.ts';

const r4 = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? null : Number(v.toPrecision(5)));
/** Longest work one call may do: assistants give up on a tool after about a minute */
const LIMIT_MS = 40_000;
const rp = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? null : v < 0.0001 ? '<0.0001' : Number(v.toFixed(4)));

export function createMcpServer(store: Store): McpServer {
  const server = new McpServer(
    { name: 'effismith', version: APP_VERSION },
    {
      instructions: `Effismith measures the efficiency of comparable units (firms, banks, provinces, schools, ports …) by data envelopment analysis (DEA), like DEAP or MaxDEA: CCR and BCC models, slacks-based SBM with undesirable outputs, directional distance function, super-efficiency, scale efficiency, the Malmquist and Malmquist–Luenberger productivity index, bootstrap, Tobit regression and three-stage DEA.
Flow: create_project → import_data (a file the user names) → set_roles (which columns are inputs, outputs, undesirable outputs, environmental variables, unit names, period) → check_data, and settle what it finds with correct_values or leave_out_rows → measure_efficiency → compare_models to see whether the conclusions depend on the model → unit_details for single units → productivity_change (panel data) → explain_efficiency or three_stage (environmental variables) → report or export.
Choosing a model: input-oriented when the units control their inputs and outputs are given (public services), output-oriented when inputs are fixed; vrs when units differ in size, crs for long-run comparison; SBM (measure sbm, orientation non) when slacks matter or there are undesirable outputs; super to rank efficient units. Ask the user which indicators make sense; the choice of inputs and outputs is a matter of their field, not of the software.
Scores are relative: 1 means no other unit in this data does better, not that nothing can be improved. Scores from different models or data sets cannot be compared. Options given to measure_efficiency, productivity_change and explain_efficiency are saved in the project and apply to later calls and to the report; every answer names the model used. Never invent data.`,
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
  /** Unknown arguments are refused, so that a misspelt option is not ignored in silence. */
  const args = <T extends z.ZodRawShape>(o: T) => z.strictObject(o);
  const notesOf = (n: Note[]) => n.map((x) => `${x.level === 'warn' ? 'warning' : 'note'}: ${x.en}`);
  const columns = (p: Project) => p.data?.columns.map((c) => c.name) ?? [];
  const find = (p: Project, name: string): string => {
    const all = columns(p);
    const c = all.find((x) => x === name) ?? all.find((x) => x.toLowerCase().trim() === name.toLowerCase().trim());
    if (!c) throw new UserError(`No column “${name}”. Columns: ${all.slice(0, 80).join(', ')}.`);
    return c;
  };
  const optionShape = {
    measure: z.enum(['radial', 'sbm', 'ddf']).optional().describe('radial: proportional (CCR/BCC). sbm: slacks-based measure; handles undesirable outputs. ddf: directional distance function: outputs up and undesirable outputs down by the same share; its index over time is the Malmquist–Luenberger index'),
    orientation: z.enum(['in', 'out', 'non']).optional().describe('in: reduce inputs; out: raise outputs (with ddf also undesirable outputs down); non: both, only with sbm and ddf'),
    returns_to_scale: z.enum(['crs', 'vrs', 'nirs', 'ndrs']).optional().describe('crs: constant (CCR); vrs: variable (BCC); nirs / ndrs: non-increasing / non-decreasing'),
    undesirable_disposal: z.enum(['weak', 'free']).optional().describe('ddf only. weak (default, usual in the literature): cutting undesirable outputs costs output; units with the most emissions can then look efficient (the findings name them). free: undesirable outputs can simply be lower'),
    super_efficiency: z.boolean().optional().describe('Rank the efficient units by scores above 1'),
    frontier: z.enum(['period', 'pooled']).optional().describe('Panel data: one frontier for each period (default), or one for all'),
    bootstrap: z.number().int().max(5000).refine((v) => v === 0 || v >= 100, 'Use 0 (none) or at least 100 replications; 1000 or more for a paper').optional().describe('Replications for bias-corrected scores and intervals (radial only): 100 to 5000, e.g. 1000; 0 = none'),
  };
  type Opt = { measure?: Options['measure']; orientation?: Options['orientation']; returns_to_scale?: Options['rts']; undesirable_disposal?: Options['disposal']; super_efficiency?: boolean; frontier?: Options['frontier']; bootstrap?: number };
  const optionNames: Record<string, string> = { rts: 'returns_to_scale', super: 'super_efficiency', second: 'method', disposal: 'undesirable_disposal', cluster: 'cluster_by_unit' };
  /** The project with the options of a call. `keep` saves them, so that the app shows the same analysis; call it once the work is done. */
  const withOptions = (ref: string, a: Opt, more: Partial<Options> = {}): { id: string; p: Project; keep: () => { options_changed?: string[] } } => {
    const { id, p } = open(ref);
    const o: Partial<Options> = { ...(a.measure ? { measure: a.measure } : {}), ...(a.orientation ? { orientation: a.orientation } : {}), ...(a.returns_to_scale ? { rts: a.returns_to_scale } : {}), ...(a.undesirable_disposal ? { disposal: a.undesirable_disposal } : {}), ...(a.super_efficiency !== undefined ? { super: a.super_efficiency } : {}), ...(a.frontier ? { frontier: a.frontier } : {}), ...(a.bootstrap !== undefined ? { bootstrap: a.bootstrap } : {}), ...more };
    if ((o.orientation ?? (a.measure ? undefined : p.options.orientation)) === 'non' && (o.measure ?? p.options.measure) === 'radial') throw new UserError('A radial model needs a direction: orientation in or out. Use measure sbm or ddf for a non-oriented model.');
    if (a.orientation === 'in' && (o.measure ?? p.options.measure) === 'ddf') throw new UserError('The directional distance function raises outputs: orientation out (inputs stay) or non (inputs fall as well).');
    if (a.measure === 'sbm' && !a.orientation && p.options.measure === 'radial') o.orientation = 'non';
    if (a.measure === 'ddf' && !a.orientation && p.options.measure !== 'ddf') o.orientation = 'out';
    if (o.bootstrap && (o.measure ?? p.options.measure) !== 'radial') throw new UserError('The bootstrap is available for the radial model only. Use measure radial, or leave bootstrap out. Nothing was changed.');
    if (a.undesirable_disposal && (o.measure ?? p.options.measure) !== 'ddf') throw new UserError('undesirable_disposal belongs to measure ddf. Nothing was changed.');
    if (!Object.keys(o).length) return { id, p, keep: () => ({}) };
    const next = applyChange(p, { options: o }).project;
    const changed = (Object.keys(next.options) as (keyof Options)[]).filter((k) => next.options[k] !== p.options[k]).map((k) => `${optionNames[k] ?? k}: ${p.options[k]} → ${next.options[k]}`);
    return { id, p: next, keep: () => (changed.length ? (store.change(id, { options: next.options }), { options_changed: [...changed, 'saved: later results and the report use them'] }) : {}) };
  };
  /** A bootstrap that would outlast the caller is refused before it starts. */
  const affordable = (p: Project) => {
    const o = p.options;
    if (!o.bootstrap || o.measure !== 'radial' || o.bootstrap <= 50) return;
    const t = performance.now();
    efficiency({ ...p, options: { ...o, bootstrap: 20 } });
    const each = (performance.now() - t) / 20;
    if (each * o.bootstrap > LIMIT_MS) throw new UserError(`${o.bootstrap} bootstrap replications would take about ${Math.round((each * o.bootstrap) / 1000)} seconds with this data, too long for one call. Use at most ${Math.max(100, Math.floor(LIMIT_MS / each / 100) * 100)} here, or let the user run more in the app. Nothing was changed.`);
  };
  /** Rows of one period; the period must exist. */
  const ofPeriod = <R extends { period: string }>(l: R[], period: string | undefined): R[] => {
    if (period === undefined) return l;
    const x = l.filter((r) => r.period === period.trim());
    if (!x.length) throw new UserError(`No results for period “${period}”. Periods: ${[...new Set(l.map((r) => r.period))].filter(Boolean).join(', ') || 'none; the project has no period column'}.`);
    return x;
  };
  const periodArg = z.string().optional().describe('Panel data: results of one period only');
  const rowName = (p: Project, row: number) => { const at = (c: string | null) => (c ? p.data!.columns.find((x) => x.name === c)?.values[row] : undefined); return [at(p.roles.unit), at(p.roles.period)].filter((x) => x !== undefined && x !== null).join(' ') || undefined; };
  const tableText = (t: Table) => `${t.title}\n${t.rows.map((r) => r.join(' | ')).join('\n')}${t.note ? `\n${t.note}` : ''}`;

  server.registerTool('list_projects', { description: 'Effismith projects on this computer, newest first.', inputSchema: args({}), annotations: { readOnlyHint: true } }, wrap(() => store.list().map((x) => ({ id: x.id, name: x.name, rows: x.rows, inputs: x.inputs, outputs: x.outputs, panel_data: x.periods, modified: new Date(x.modified).toISOString() }))));

  server.registerTool(
    'create_project',
    { description: 'Create an empty project. Then import_data.', inputSchema: args({ name: z.string().min(1).max(200), notes: z.string().max(5000).optional() }) },
    wrap(({ name, notes }: { name: string; notes?: string }) => {
      if (store.list().some((x) => x.name === name)) throw new UserError(`A project named “${name}” already exists. Use it, or choose another name.`);
      return { id: store.create({ ...emptyProject(name), notes: notes ?? '' }), name, next: 'import_data' };
    }),
  );

  server.registerTool(
    'get_project',
    { description: 'Columns, roles and options of a project.', inputSchema: args({ project }), annotations: { readOnlyHint: true } },
    wrap(({ project: ref }: { project: string }) => {
      const { id, p } = open(ref);
      return { id, name: p.name, notes: p.notes || undefined, source: p.data?.source, rows: p.data?.columns[0]?.values.length ?? 0, columns: columns(p), roles: p.roles, model: modelName(p, 'en'), options: p.options, ...(p.omit.length ? { rows_left_out: p.omit.map((o) => ({ row: o.row + 1, reason: o.why || undefined })) } : {}) };
    }),
  );

  server.registerTool(
    'import_data',
    {
      description: `Import a table (absolute path of a ${DATA_EXT.map((x) => '.' + x).join(', ')} file): one row per unit, or per unit and year, column names in the first row. Replaces the data of the project. Returns the columns with examples; then call set_roles.`,
      inputSchema: args({ project, path: z.string() }),
    },
    wrap(({ project: ref, path }: { project: string; path: string }) => {
      const { id } = open(ref);
      if (!isAbsolute(path)) throw new UserError('Give the absolute path of the file, e.g. /Users/me/firms.xlsx or C:\\\\Users\\\\me\\\\firms.xlsx.');
      const ext = extname(path).slice(1).toLowerCase();
      if (!DATA_EXT.includes(ext)) throw new UserError(`Effismith reads ${DATA_EXT.map((x) => '.' + x).join(', ')} files, not .${ext}.`);
      if (!existsSync(path) || !statSync(path).isFile()) throw new UserError(`No file at ${path}.`);
      const cols = importTable(basename(path), readFileSync(path));
      const p = store.change(id, { data: { source: basename(path), columns: cols }, omit: [] }).project;
      return { rows: cols[0]?.values.length ?? 0, columns: cols.map((c) => { const v = c.values.filter((x) => x !== null); const u = [...new Set(v)]; return { name: c.name, ...(() => { const t = c.values.flatMap((x, i) => (typeof x === 'string' ? [i + 1] : [])); return t.length && t.length <= 0.1 * v.length ? { type: 'number', text_in_rows: t.slice(0, 10), note: 'correct these cells with correct_values, or leave the rows out' } : { type: t.length ? 'text' : 'number' }; })(), different_values: u.length, examples: u.slice(0, 4), ...(v.length < c.values.length ? { missing: c.values.length - v.length } : {}) }; }), roles_kept: p.roles.inputs.length ? p.roles : undefined, next: 'set_roles, after asking the user which columns are inputs and outputs if that is not clear' };
    }),
  );

  server.registerTool(
    'set_roles',
    {
      description: 'Say what the columns mean. A list replaces the earlier list of that role; roles that are not given stay as they are, except that a column given a new role leaves its old one (the answer says so).',
      inputSchema: args({
        project,
        unit: z.string().optional().describe('Column with the names of the units'),
        period: z.string().optional().describe('Column with the year or period, for panel data; "" for none'),
        inputs: z.array(z.string()).min(1).max(30).optional().describe('Resources used: less is better'),
        outputs: z.array(z.string()).min(1).max(30).optional().describe('Desirable results: more is better'),
        undesirable_outputs: z.array(z.string()).max(10).optional().describe('Unwanted results, e.g. emissions, bad loans'),
        environmental: z.array(z.string()).max(30).optional().describe('Circumstances the units do not control, for explain_efficiency and three_stage'),
      }),
    },
    wrap((a: { project: string; unit?: string; period?: string; inputs?: string[]; outputs?: string[]; undesirable_outputs?: string[]; environmental?: string[] }) => {
      const { id, p } = open(a.project);
      if (!p.data) throw new UserError('Import data first.');
      const all = [a.unit, a.period, ...(a.inputs ?? []), ...(a.outputs ?? []), ...(a.undesirable_outputs ?? []), ...(a.environmental ?? [])].filter((x): x is string => !!x).map((x) => find(p, x));
      const dup = all.find((x, i) => all.indexOf(x) !== i);
      if (dup) throw new UserError(`${dup} was given two roles.`);
      const many = (l?: string[]) => l?.map((x) => find(p, x));
      for (const c of [...(many(a.inputs) ?? []), ...(many(a.outputs) ?? []), ...(many(a.undesirable_outputs) ?? []), ...(many(a.environmental) ?? [])]) {
        const v = p.data.columns.find((x) => x.name === c)!.values;
        const t = v.flatMap((x, i) => (typeof x === 'string' ? [i] : []));
        // A few stray cells are for check_data; a column of text can be no quantity
        if (t.length > 0.1 * v.length) throw new UserError(`${c} contains text (“${String(v[t[0]]).slice(0, 40)}”), so it cannot be a quantity. Nothing was changed.`);
      }
      const roles: Change['roles'] = { ...(a.unit !== undefined ? { unit: a.unit ? find(p, a.unit) : null } : {}), ...(a.period !== undefined ? { period: a.period ? find(p, a.period) : null } : {}), ...(a.inputs ? { inputs: many(a.inputs) } : {}), ...(a.outputs ? { outputs: many(a.outputs) } : {}), ...(a.undesirable_outputs ? { bads: many(a.undesirable_outputs) } : {}), ...(a.environmental ? { env: many(a.environmental) } : {}) };
      const next = store.change(id, { roles }).project;
      const roleOf = (q: Project, c: string) => (q.roles.unit === c ? 'unit' : q.roles.period === c ? 'period' : q.roles.inputs.includes(c) ? 'inputs' : q.roles.outputs.includes(c) ? 'outputs' : q.roles.bads.includes(c) ? 'undesirable_outputs' : q.roles.env.includes(c) ? 'environmental' : 'no role');
      const moved = columns(p).filter((c) => roleOf(p, c) !== 'no role' && roleOf(p, c) !== roleOf(next, c)).map((c) => `${c}: ${roleOf(p, c)} → ${roleOf(next, c)}`);
      const { unit, period, inputs, outputs, bads, env } = next.roles;
      return { roles: { unit, period, inputs, outputs, undesirable_outputs: bads, environmental: env }, ...(moved.length ? { columns_that_lost_their_earlier_role: moved } : {}), next: 'check_data' };
    }),
  );

  server.registerTool(
    'check_data',
    { description: 'Usable rows, periods, ranges of all indicators and problems to settle before the analysis: missing or negative values, too few units, zeros, an input that goes down when outputs go up, duplicates.', inputSchema: args({ project }), annotations: { readOnlyHint: true } },
    wrap(({ project: ref }: { project: string }) => {
      const { p } = open(ref);
      const pre = prepare(p);
      const range = (c: string) => { const v = pre.rows.map((r) => p.data!.columns.find((x) => x.name === c)!.values[r.row]).filter((x): x is number => typeof x === 'number').sort((x, y) => x - y); return { name: c, min: r4(v[0]), median: r4(v[v.length >> 1]), max: r4(v[v.length - 1]) }; };
      const reading = `${p.roles.unit ? '' : 'No column with unit names is set. '}Each unit uses ${p.roles.inputs.join(', ')} to produce ${p.roles.outputs.join(', ')}${p.roles.bads.length ? `, with ${p.roles.bads.join(', ')} as unwanted by-product` : ''}. If that reads wrongly, correct set_roles: the program cannot know what the columns mean.`;
      return { reading, usable_rows: pre.rows.length, units: new Set(pre.rows.map((r) => r.unit)).size, ...(pre.periods.length > 1 ? { periods: pre.periods } : {}), inputs: p.roles.inputs.map(range), outputs: p.roles.outputs.map(range), ...(p.roles.bads.length ? { undesirable_outputs: p.roles.bads.map(range) } : {}), ...(p.roles.env.length ? { environmental: p.roles.env.map(range) } : {}), findings: pre.notes.length ? notesOf(pre.notes) : 'no problems found' };
    }),
  );

  server.registerTool(
    'leave_out_rows',
    {
      description: 'Leave rows out of the analysis, each with a reason (it appears in the report). Adds to the rows left out before; use_again brings rows back. Only for a stated reason: removing a unit changes the scores of the others.',
      inputSchema: args({ project, rows: z.array(z.strictObject({ row: z.number().int().min(1).describe('Row of the data, from 1, header not counted'), reason: z.string().trim().min(3).max(500) })).max(1000).optional(), use_again: z.array(z.number().int().min(1)).max(1000).optional().describe('Rows to use again') }),
    },
    wrap(({ project: ref, rows = [], use_again = [] }: { project: string; rows?: { row: number; reason: string }[]; use_again?: number[] }) => {
      const { id, p } = open(ref);
      if (!rows.length && !use_again.length) throw new UserError('Give rows to leave out or rows to use_again.');
      const n = p.data?.columns[0]?.values.length ?? 0;
      const bad = [...rows.map((r) => r.row), ...use_again].find((r) => r > n);
      if (bad) throw new UserError(`There is no row ${bad}: the data has ${n} rows.`);
      const m = new Map(p.omit.map((o) => [o.row, o.why]));
      for (const r of use_again) if (!m.delete(r - 1)) throw new UserError(`Row ${r} is not left out. Left out: ${p.omit.map((o) => o.row + 1).join(', ') || 'none'}.`);
      for (const r of rows) m.set(r.row - 1, r.reason);
      const next = store.change(id, { omit: [...m].sort((a, b) => a[0] - b[0]).map(([row, why]) => ({ row, why })) }).project;
      return { all_rows_left_out: next.omit.map((o) => ({ row: o.row + 1, name: rowName(next, o.row), reason: o.why })), rows_in_use: n - next.omit.length };
    }),
  );

  server.registerTool(
    'correct_values',
    {
      description: 'Correct single values, e.g. a slipped decimal point or a value in the wrong unit, when the right value is known from the source or confirmed by the user. Never guess. What was changed is kept and appears in the report and the R script; the file of the user is not touched.',
      inputSchema: args({ project, corrections: z.array(z.strictObject({ row: z.number().int().min(1).describe('Row of the data, from 1, header not counted'), column: z.string(), value: z.union([z.number(), z.string(), z.null()]).describe('Right value; null: missing'), reason: z.string().trim().min(3).max(500).optional().describe('Why this value is right, and how that is known; appears in the report') })).min(1).max(500) }),
    },
    wrap(({ project: ref, corrections }: { project: string; corrections: { row: number; column: string; value: number | string | null; reason?: string }[] }) => {
      const { id, p } = open(ref);
      if (!p.data) throw new UserError('Import data first.');
      const n = p.data.columns[0].values.length;
      let d = p.data;
      const done = corrections.map((c) => {
        const column = find(p, c.column);
        if (c.row > n) throw new UserError(`There is no row ${c.row}: the data has ${n} rows. Nothing was changed.`);
        const v = d.columns.find((x) => x.name === column)!.values;
        if (typeof c.value === 'string' && v.some((x) => typeof x === 'number')) throw new UserError(`${column} holds numbers, so “${c.value}” does not fit. Nothing was changed.`);
        const before = v[c.row - 1];
        d = editValue(d, c.row - 1, column, c.value, c.reason);
        return { row: c.row, name: rowName(p, c.row - 1), column, before, now: c.value, ...(c.reason ? { reason: c.reason } : {}) };
      });
      store.change(id, { data: d });
      return { corrected: done, corrections_in_all: d.edits?.length ?? 0, ...(d.edits?.some((x) => !x.why) ? { reason_missing: d.edits.filter((x) => !x.why).map((x) => `row ${x.row + 1}, ${x.column}`).slice(0, 20), note: 'the report asks the author for these reasons' } : {}), next: 'check_data' };
    }),
  );

  const scoreRow = (r: UnitResult, many: boolean) => ({ unit: r.unit, ...(many ? { period: r.period } : {}), score: r4(r.eff), ...(r.top ? { efficient: true, why_no_score: 'no super-efficiency score exists; cannot be ranked' } : {}), rank: r.rank, technical: r4(r.crs), pure_technical: r4(r.vrs), scale: r4(r.scale), returns_to_scale: r.rts, ...(r.boot ? { bias_corrected: r4(r.boot.corrected), ci_95: [r4(r.boot.lo), r4(r.boot.hi)] } : {}) });
  server.registerTool(
    'measure_efficiency',
    {
      description: 'Efficiency scores with technical, pure technical and scale efficiency, returns to scale and rank. technical, pure_technical and scale always come from ordinary scores (at most 1), also with super-efficiency. The options are saved. Panel data: averages of all periods, and the scores of the last period unless period is given ("all" for every row).',
      inputSchema: args({ project, ...optionShape, period: z.string().optional().describe('Panel data: the period to list, or "all"; default the last'), limit: z.number().int().min(4).max(2000).optional().describe('Rows to return, default 100: the best and the worst') }),
    },
    wrap((a: { project: string; limit?: number; period?: string } & Opt) => {
      const { p, keep } = withOptions(a.project, a);
      affordable(p);
      const e = efficiency(p);
      const many = e.summary.length > 1;
      const all = a.period?.trim().toLowerCase() === 'all';
      const period = !many ? undefined : all ? undefined : a.period ?? e.summary[e.summary.length - 1].period;
      const l = ofPeriod([...e.results], many ? period : all ? undefined : a.period).sort((x, y) => (y.eff ?? (y.top ? 1e9 : -1)) - (x.eff ?? (x.top ? 1e9 : -1)));
      const lim = a.limit ?? 100;
      const show = l.length > lim ? [...l.slice(0, Math.ceil(lim / 2)), ...l.slice(-Math.floor(lim / 2))] : l;
      return {
        model: modelName(p, 'en'),
        ...keep(),
        averages: e.summary.map((s) => ({ ...(many ? { period: s.period } : {}), n: s.n, mean_score: r4(s.mean), min: r4(s.min), efficient_units: s.efficient, technical: r4(s.crs), pure_technical: r4(s.vrs), scale: r4(s.scale) })),
        shown: `${l.length > lim ? `the ${Math.ceil(lim / 2)} best and ${Math.floor(lim / 2)} worst of ${l.length} scores` : `all ${l.length} scores`}${period ? ` of ${period}; the other periods with period` : ''}`,
        scores: show.map((r) => scoreRow(r, many)),
        findings: notesOf(e.notes),
      };
    }),
  );

  server.registerTool(
    'compare_models',
    {
      description: 'Do the conclusions depend on the model? Scores and ranks of two or more models side by side, with the rank correlation (Spearman) and the units that move most. Nothing is saved.',
      inputSchema: args({ project, models: z.array(z.strictObject({ measure: optionShape.measure, orientation: optionShape.orientation, returns_to_scale: optionShape.returns_to_scale, super_efficiency: optionShape.super_efficiency, without: z.array(z.string()).max(10).optional().describe('Indicators to leave out of this model, to see how much depends on them') })).min(1).max(5).describe('Models to compare with the saved one, which always comes first'), period: periodArg, limit: z.number().int().min(4).max(500).optional().describe('Units to list, default 60: those whose rank moves most') }),
      annotations: { readOnlyHint: true },
    },
    wrap((a: { project: string; models: (Opt & { without?: string[] })[]; period?: string; limit?: number }) => {
      const base = open(a.project).p;
      const variants = a.models.map((m) => {
        const { p } = withOptions(a.project, m);
        const { measure, orientation, rts } = p.options;
        return { measure, orientation, rts, super: p.options.super, without: (m.without ?? []).map((c) => find(base, c)) };
      });
      if (a.period !== undefined) ofPeriod(prepare(base).rows, a.period);
      const c = compareModels(base, variants, a.period?.trim());
      const many = new Set(c.rows.map((x) => x.period)).size > 1;
      const lim = a.limit ?? 60;
      return {
        models: c.models.map((m, i) => ({ model: `${'ABCDEF'[i]}: ${modelName(m.p, 'en')}${m.without.length ? ` without ${m.without.join(', ')}` : ''}${i ? '' : ' (saved)'}`, mean_score: r4(m.mean), efficient: m.efficient, ...(i ? { rank_correlation_with_A: r4(m.rho) } : {}) })),
        compared: `${c.rows.length} observations scored by all models${c.lost ? `; ${c.lost} without a score in some model` : ''}`,
        ranks: `within ${base.options.frontier === 'period' && many ? 'each period' : 'all'}; scores of different models are not comparable, ranks are`,
        ...(c.rows.length > lim ? { shown: `the ${lim} that move most of ${c.rows.length}` } : {}),
        units: c.rows.slice(0, lim).map((x) => ({ unit: x.unit, ...(many ? { period: x.period } : {}), ...Object.fromEntries(x.eff.map((v, i) => ['ABCDEF'[i], `${r4(v)} (rank ${x.rank[i]})`])) })),
      };
    }),
  );

  server.registerTool(
    'unit_details',
    { description: 'Why is a unit inefficient and what would make it efficient: targets, savings and shortfalls for every indicator, and the units it is compared with.', inputSchema: args({ project, unit: z.string(), period: z.string().optional() }), annotations: { readOnlyHint: true } },
    wrap(({ project: ref, unit, period }: { project: string; unit: string; period?: string }) => {
      const { p } = open(ref);
      const e = efficiency({ ...p, options: { ...p.options, bootstrap: 0 } });
      const hit = e.results.filter((r) => r.unit.toLowerCase() === unit.trim().toLowerCase() && (!period || r.period === String(period)));
      const same = e.results.filter((r) => r.unit.toLowerCase() === unit.trim().toLowerCase());
      if (!hit.length && period) {
        const names = p.roles.unit ? p.data!.columns.find((c) => c.name === p.roles.unit)!.values : [];
        const times = p.roles.period ? p.data!.columns.find((c) => c.name === p.roles.period)!.values : [];
        const row = names.findIndex((v, i) => String(v).toLowerCase() === unit.trim().toLowerCase() && String(times[i]) === String(period));
        const out = p.omit.find((o) => o.row === row);
        if (row >= 0) throw new UserError(`${unit} ${period} (row ${row + 1}) is not in the analysis: ${out ? `it was left out by hand (${out.why || 'no reason given'})` : 'a number is missing'}.`);
        if (same.length) throw new UserError(`No data for ${unit} in ${period}. Periods with data: ${same.map((r) => r.period).join(', ')}.`);
      }
      if (!hit.length) throw new UserError(`No unit “${unit}”. Units: ${[...new Set(e.results.map((r) => r.unit))].slice(0, 40).join(', ')}.`);
      const val = (c: string, i: number) => p.data!.columns.find((x) => x.name === c)!.values[i] as number;
      return {
        model: modelName(p, 'en'),
        ...(hit.length > 12 ? { shown: `12 of ${hit.length} periods; give period for the others` } : {}),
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
      description: 'Malmquist productivity index (with measure ddf and undesirable outputs: Malmquist–Luenberger) for panel data (needs a period column): total factor productivity, split into efficiency change (catching up) and technical change (shift of the frontier), and further into pure efficiency and scale. Above 1 = improvement. Units without data in every period are left out. measure and orientation, if given, are saved and change the model of the scores as well.',
      inputSchema: args({ project, index: z.enum(['adjacent', 'global']).optional().describe('adjacent: Färe et al. 1994 (default). global: one frontier over all periods, circular, always defined'), measure: optionShape.measure, orientation: optionShape.orientation, unit: z.string().optional().describe('Values of one unit for every pair of periods') }),
    },
    wrap((a: { project: string; index?: Options['index']; unit?: string } & Opt) => {
      const { p, keep } = withOptions(a.project, a, a.index ? { index: a.index } : {});
      const m = productivity(p);
      const o = (x: { m: number | null; ec: number | null; tc: number | null; pec: number | null; sec: number | null }) => ({ tfp: r4(x.m), efficiency_change: r4(x.ec), technical_change: r4(x.tc), pure_efficiency_change: r4(x.pec), scale_change: r4(x.sec) });
      const sbm = p.options.measure === 'sbm';
      const ddf = p.options.measure === 'ddf';
      const head = () => ({ index: `${sbm || p.options.index === 'global' ? 'global (one frontier over all periods)' : `adjacent periods ${ddf ? '(Chung, Färe and Grosskopf 1997)' : '(Färe et al. 1994)'}`}, ${ddf ? `directional distance function (${indexName(p)})` : sbm ? 'SBM' : 'radial'}, ${{ in: 'input-oriented', out: 'output-oriented', non: 'non-oriented' }[p.options.orientation]}`, ...keep() });
      if (a.unit !== undefined) {
        const i = m.units.findIndex((u) => u.toLowerCase() === a.unit!.trim().toLowerCase());
        if (i < 0) throw new UserError(m.gone.some((u) => u.toLowerCase() === a.unit!.trim().toLowerCase()) ? `${a.unit} is not observed in every period, so it is not part of the index. Nothing was changed.` : `No unit “${a.unit}”. Units: ${m.units.slice(0, 40).join(', ')}. Nothing was changed.`);
        const l = m.changes.filter((c) => c.unit === i);
        return { ...head(), unit: m.units[i], by_period: l.map((c) => ({ from: m.periods[c.t], to: m.periods[c.t + 1], ...o(c) })), mean: o(m.byUnit[i]), cumulative_tfp: r4(chain(l.map((c) => c.m))) };
      }
      const cum = (k: 'm' | 'ec' | 'tc') => r4(chain(m.byPeriod.map((x) => x[k])));
      const lost = m.changes.some((c) => c.m === null);
      const units = m.byUnit.map((x, i) => ({ unit: x.unit, ...(lost ? { pairs_with_a_value: `${x.n} of ${m.byPeriod.length}` } : {}), ...o(x), cumulative_tfp: r4(chain(m.changes.filter((c) => c.unit === i).map((c) => c.m))) })).sort((x, y) => (y.tfp ?? 0) - (x.tfp ?? 0));
      // Units with all their values first: the others are averages over other years
      if (lost) units.sort((x, y) => Number(String((y as any).pairs_with_a_value).startsWith(`${m.byPeriod.length} `)) - Number(String((x as any).pairs_with_a_value).startsWith(`${m.byPeriod.length} `)));
      return { ...head(), units: m.units.length, ...(m.gone.length ? { left_out_for_missing_periods: m.gone } : {}), by_period: m.byPeriod.map((x) => ({ from: x.from, to: x.to, ...o(x) })), mean_per_period: o(m.total), cumulative: lost ? 'not given: the averages of the periods come from different sets of units. Use index global.' : { from: m.periods[0], to: m.periods[m.periods.length - 1], tfp: cum('m'), efficiency_change: cum('ec'), technical_change: cum('tc') }, ...(units.length > 100 ? { shown: `100 of ${units.length} units, highest first; one unit with unit, all with export` } : {}), by_unit: units.slice(0, 100), ...(m.notes.length ? { findings: notesOf(m.notes) } : {}) };
    }),
  );

  const coefs = (c: Coefficient[]) => c.map((x) => ({ variable: x.name, coefficient: r4(x.est), se: r4(x.se), z: r4(x.z), p: rp(x.p) }));
  server.registerTool(
    'explain_efficiency',
    { description: 'Regression of the scores on the environmental variables. tobit: scores pile up at 1 (common in the literature). truncated: only scores below 1, with bootstrap standard errors, as Simar and Wilson (2007) recommend. ols: least squares. The choice is saved for the report.', inputSchema: args({ project, method: z.enum(['tobit', 'truncated', 'ols']).optional(), cluster_by_unit: z.boolean().optional().describe('Panel data: standard errors that allow for repeated years of the same unit (default true; tobit and ols)') }) },
    wrap(({ project: ref, method, cluster_by_unit }: { project: string; method?: Options['second']; cluster_by_unit?: boolean }) => {
      const { p, keep } = withOptions(ref, {}, { ...(method ? { second: method } : {}), ...(cluster_by_unit !== undefined ? { cluster: cluster_by_unit } : {}) });
      const x = explain(p);
      const q = x.truncated;
      return { method: x.method, ...keep(), dependent: `score of the ${modelName(p, 'en')}`, n: x.n, ...(x.clusters && !q ? { standard_errors: `clustered by unit (${x.clusters} units)` } : {}), coefficients: q ? q.coef.map((c) => ({ variable: c.name, coefficient: r4(c.est), se: r4(c.se), ci_95: [r4(c.lo), r4(c.hi)], p: rp(c.p) })) : coefs(coefOf(x)), ...(x.tobit ? { censored_at_1: x.tobit.censored.high, sigma: r4(x.tobit.sigma), log_likelihood: r4(x.tobit.logLik), lr_test_p: rp(x.tobit.lrP) } : q ? { inefficient_units_used: q.used, efficient_units_not_used: q.left, sigma: r4(q.sigma), bootstrap_samples: q.times } : { r2: r4(x.ols!.r2) }), findings: notesOf(x.notes) };
    }),
  );

  server.registerTool(
    'three_stage',
    { description: 'Three-stage DEA (Fried et al. 2002): input slacks are regressed on the environmental variables with a stochastic frontier, inputs are adjusted to equal circumstances and luck, and efficiency is measured again. Always uses the input-oriented radial model, whatever model is saved, so its scores differ from measure_efficiency with another model.', inputSchema: args({ project, period: z.string().optional().describe('Panel data: the period whose scores are listed, or "all"; default the last'), limit: z.number().int().min(4).max(2000).optional().describe('Scores to return, default 100') }), annotations: { readOnlyHint: true } },
    wrap((a: { project: string; period?: string; limit?: number }) => {
      const { p } = open(a.project);
      const s = threeStage(p);
      const b = new Map(s.before.map((r) => [r.row, r]));
      const periods = [...new Set(s.after.map((r) => r.period))].sort((x, y) => (Number(x) - Number(y)) || x.localeCompare(y));
      const all = a.period?.trim().toLowerCase() === 'all';
      const period = all || (periods.length < 2 && !a.period) ? undefined : a.period ?? periods[periods.length - 1];
      const l = ofPeriod(s.after, period);
      const lim = a.limit ?? 100;
      const mean = (v: (number | null)[]) => { const x = v.filter((q): q is number => q !== null); return r4(x.reduce((c, d) => c + d, 0) / x.length); };
      const avg = (r: UnitResult[]) => ({ technical: mean(r.map((x) => x.crs)), pure: mean(r.map((x) => x.vrs)), scale: mean(r.map((x) => x.scale)) });
      const real = s.sfa.some((x) => x.fit && x.fit.gamma <= 0.9999);
      return {
        conclusion: s.moved < 0.001 ? 'The method changed nothing: circumstances and luck could not be separated from inefficiency. This is NOT evidence that circumstances do not matter; use explain_efficiency.' : `Inputs were adjusted by up to ${(100 * s.moved).toFixed(1)}%.${s.sfa.every((x) => !x.fit || x.fit.gamma > 0.9999) ? ' All second-stage regressions lie on the boundary (gamma = 1): the adjustment cannot be tested. Do not build a conclusion on it; use explain_efficiency.' : ''}`,
        model: 'input-oriented radial model' + (p.roles.bads.length ? ', undesirable outputs as inputs' : ''),
        averages: periods.map((t) => ({ ...(periods.length > 1 ? { period: t } : {}), before: avg(s.before.filter((r) => r.period === t)), after: avg(s.after.filter((r) => r.period === t)) })),
        slack_regressions: s.sfa.map((x) => ({ input: x.input, ...(x.period ? { period: x.period } : {}), ...(x.fit ? { ...(x.fit.gamma > 0.9999 ? { coefficients: 'not interpretable: the estimate lies on the boundary (gamma = 1), without standard errors' } : { coefficients: coefs(x.fit.coef) }), sigma2: r4(x.fit.sigma2), gamma: r4(x.fit.gamma), one_sided_lr: r4(x.fit.lr), p: rp(x.fit.lrP) } : { note: 'no slack' }) })),
        ...(real ? { reading_of_coefficients: 'positive: more waste of the input when the variable is larger' } : {}),
        shown: `${Math.min(lim, l.length)} of ${l.length} scores${period ? ` of ${period}; other periods with period` : ''}`,
        scores: l.slice(0, lim).map((r) => ({ unit: r.unit, ...(r.period ? { period: r.period } : {}), before: { technical: r4(b.get(r.row)!.crs), pure: r4(b.get(r.row)!.vrs), scale: r4(b.get(r.row)!.scale) }, after: { technical: r4(r.crs), pure: r4(r.vrs), scale: r4(r.scale), returns_to_scale: r.rts } })),
        findings: notesOf(s.notes),
      };
    }),
  );

  server.registerTool(
    'report',
    { description: 'Methods and results text for a paper in English or Chinese with the numbers filled in, for the saved model and options, and on request all tables as text. Text in square brackets must be settled by the author.', inputSchema: args({ project, language: z.enum(['en', 'zh']).optional(), tables: z.boolean().optional() }), annotations: { readOnlyHint: true } },
    wrap((a: { project: string; language?: 'en' | 'zh'; tables?: boolean }) => {
      const { p } = open(a.project);
      const lang = a.language ?? 'en';
      affordable(p);
      const r = everything(p);
      const t = a.tables ? allTables(p, r, lang) : [];
      const miss = r.skipped.length ? [`${lang === 'zh' ? '未能计算：' : 'Not computed: '}${r.skipped.map((x) => (lang === 'zh' ? x.zh : x.en)).join(' ')}`] : [];
      return [reportText(p, r, lang), ...miss, ...t.map(tableText)].join('\n\n');
    }),
  );

  server.registerTool(
    'export',
    { description: 'Save a file to the export folder (Downloads by default) and return its path: docx (report and tables), xlsx (all tables), csv (data with the scores), r (an R script that repeats the main results), project.', inputSchema: args({ project, kind: z.enum(EXPORT_KINDS as [string, ...string[]]), language: z.enum(['en', 'zh']).optional() }) },
    wrap(({ project: ref, kind, language }: { project: string; kind: string; language?: 'en' | 'zh' }) => {
      const { p } = open(ref);
      if (kind === 'docx' || kind === 'xlsx') affordable(p);
      const f = makeExport(p, kind as (typeof EXPORT_KINDS)[number], { lang: language ?? 'en' });
      return { saved: saveFile(f.fileName, f.data).path, ...(kind === 'docx' ? { note: 'The Word file made here has no charts; exporting from the app adds them.' } : {}) };
    }),
  );
  return server;
}
