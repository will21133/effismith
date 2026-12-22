// Project format of Effismith (.effismith, JSON) and the changes that can be applied to it.
import { z } from 'zod';

export const APP_VERSION = '0.1.0';
export const FILE_EXT = '.effismith';

/** An error whose message is meant for the user (English and Chinese). */
export class UserError extends Error {
  zh?: string;
  status?: number;
  constructor(message: string, zh?: string) {
    super(message);
    this.zh = zh;
  }
}

const name = z.string().min(1).max(200);
export const columnSchema = z.object({ name, values: z.array(z.union([z.number(), z.string().max(500), z.null()])).max(20000) });
export type Column = z.infer<typeof columnSchema>;
export const dataSchema = z.object({ source: z.string().max(300).default(''), columns: z.array(columnSchema).max(200), /** Single values corrected by hand; the columns hold the new value */ edits: z.array(z.object({ row: z.number().int().min(0), column: name, from: z.union([z.number(), z.string(), z.null()]), to: z.union([z.number(), z.string(), z.null()]), /** Reason, for the report */ why: z.string().max(500).optional() })).max(5000).optional() });
export type Data = z.infer<typeof dataSchema>;

export const rolesSchema = z.object({
  /** Column with the names of the units (firms, provinces, banks …) */
  unit: name.nullable().default(null),
  period: name.nullable().default(null),
  inputs: z.array(name).max(30).default([]),
  outputs: z.array(name).max(30).default([]),
  /** Undesirable outputs: less is better (emissions, bad loans) */
  bads: z.array(name).max(10).default([]),
  /** Circumstances that may explain efficiency: second-stage regression, three-stage DEA */
  env: z.array(name).max(30).default([]),
});
export type Roles = z.infer<typeof rolesSchema>;

export const optionsSchema = z.object({
  /** ddf: directional distance function */
  measure: z.enum(['radial', 'sbm', 'ddf']).default('radial'),
  orientation: z.enum(['in', 'out', 'non']).default('in'),
  rts: z.enum(['crs', 'vrs', 'nirs', 'ndrs']).default('vrs'),
  super: z.boolean().default(false),
  /** Directional distance function: must outputs be given up to cut undesirable outputs (weak), or can those simply be lower (free)? */
  disposal: z.enum(['weak', 'free']).default('weak'),
  /** With several periods: a frontier for each, or one for all */
  frontier: z.enum(['period', 'pooled']).default('period'),
  /** Malmquist index against neighbouring periods or one global frontier */
  index: z.enum(['adjacent', 'global']).default('adjacent'),
  bootstrap: z.number().int().min(0).max(5000).default(0),
  seed: z.number().int().min(1).max(2147483646).default(20260101),
  /** Second stage: Tobit, least squares, or truncated regression with bootstrap (Simar and Wilson 2007) */
  second: z.enum(['tobit', 'ols', 'truncated']).default('tobit'),
  /** Panel data: standard errors of the second stage clustered by unit */
  cluster: z.boolean().default(true),
});
export type Options = z.infer<typeof optionsSchema>;

export const projectSchema = z.object({
  app: z.literal('effismith'),
  format: z.number().int().default(1),
  version: z.string().default(APP_VERSION),
  name: z.string().min(1).max(200),
  notes: z.string().max(100000).default(''),
  data: dataSchema.nullable().default(null),
  roles: rolesSchema.prefault({}),
  options: optionsSchema.prefault({}),
  /** Rows (from 0) left out by hand, with the reason */
  omit: z.array(z.object({ row: z.number().int().min(0), why: z.string().max(500).default('') })).max(1000).default([]),
});
export type Project = z.infer<typeof projectSchema>;

export const emptyProject = (n = 'New project'): Project => projectSchema.parse({ app: 'effismith', name: n });

/** Forget columns that are gone, so that a damaged or changed file still opens. */
function repair(p: Project): Project {
  const has = new Set(p.data?.columns.map((c) => c.name) ?? []);
  const r = p.roles;
  const seen = new Set<string>();
  const one = (c: string | null) => (c !== null && has.has(c) && !seen.has(c) ? (seen.add(c), c) : null);
  const many = (l: string[]) => l.filter((c) => has.has(c) && !seen.has(c) && seen.add(c));
  const roles = { unit: one(r.unit), period: one(r.period), inputs: many(r.inputs), outputs: many(r.outputs), bads: many(r.bads), env: many(r.env) };
  const rows = p.data?.columns[0]?.values.length ?? 0;
  const omit = p.omit.filter((o) => o.row < rows);
  // Proportional measures need a direction
  const o = p.options;
  const options = o.measure === 'radial' && o.orientation === 'non' ? { ...o, orientation: 'in' as const } : o.measure === 'ddf' && o.orientation === 'in' ? { ...o, orientation: 'out' as const } : o;
  const same = JSON.stringify(roles) === JSON.stringify(r) && omit.length === p.omit.length && options === p.options;
  return same ? p : { ...p, roles, omit, options };
}

export function parseProject(raw: unknown): Project {
  if (raw && typeof raw === 'object' && (raw as any).app && (raw as any).app !== 'effismith') throw new UserError('This is not an Effismith project.', '这不是 Effismith 项目。');
  if (raw && typeof raw === 'object' && Number((raw as any).format) > 1) throw new UserError('This project was made with a newer version of Effismith.', '这个项目由更新版本的 Effismith 创建。');
  const r = projectSchema.safeParse(raw);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new UserError(`The project is not valid (${i?.path.join('.')}: ${i?.message}).`, `项目内容无效（${i?.path.join('.')}：${i?.message}）。`);
  }
  return repair(r.data);
}

// ---------- Changes ----------

/** Fields without their defaults: a change must carry only what was given, or it would reset everything else. */
const given = <T extends z.ZodRawShape>(o: z.ZodObject<T>) =>
  z.object(Object.fromEntries(Object.entries(o.shape).map(([k, v]) => [k, ((v instanceof z.ZodDefault ? v.unwrap() : v) as z.ZodType).optional()]))) as unknown as z.ZodType<Partial<z.infer<typeof o>>>;

export const changeSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  notes: z.string().max(100000).optional(),
  data: dataSchema.nullable().optional(),
  roles: given(rolesSchema).optional(),
  options: given(optionsSchema).optional(),
  omit: projectSchema.shape.omit.unwrap().optional(),
});
export type Change = z.infer<typeof changeSchema>;
export const isEmptyChange = (c: Change) => !Object.values(c).some((v) => v !== undefined);

/** Apply a change; returns the new project and the change that undoes it. */
export function applyChange(p: Project, c: Change): { project: Project; inverse: Change } {
  const next: Project = { ...p };
  const inverse: Change = {};
  for (const k of ['name', 'notes', 'data', 'omit'] as const)
    if (c[k] !== undefined) {
      (inverse as any)[k] = p[k];
      (next as any)[k] = c[k];
    }
  if (c.roles) {
    inverse.roles = p.roles;
    // A column has one role: taking it here frees it elsewhere
    const taken = new Set(Object.values(c.roles).flat().filter((v): v is string => typeof v === 'string'));
    const r = { ...p.roles };
    for (const k of ['unit', 'period'] as const) if (r[k] && taken.has(r[k]!)) r[k] = null;
    for (const k of ['inputs', 'outputs', 'bads', 'env'] as const) r[k] = r[k].filter((v) => !taken.has(v));
    next.roles = { ...r, ...c.roles } as Roles;
  }
  if (c.options) {
    inverse.options = p.options;
    next.options = { ...p.options, ...c.options };
  }
  const project = repair(next);
  // What repair dropped must come back with undo
  if (project !== next) {
    if (!inverse.roles && project.roles !== next.roles) inverse.roles = p.roles;
    if (!inverse.omit && project.omit !== next.omit) inverse.omit = p.omit;
    if (!inverse.options && project.options !== next.options) inverse.options = p.options;
  }
  return { project, inverse };
}

/** Correct one value; what it was is kept for the report and the R script. */
export function editValue(d: Data, row: number, column: string, to: number | string | null, why?: string): Data {
  const c = d.columns.find((x) => x.name === column);
  if (!c || row >= c.values.length || c.values[row] === to) return d;
  const old = d.edits?.find((e) => e.row === row && e.column === column);
  const from = old ? old.from : c.values[row];
  const rest = (d.edits ?? []).filter((e) => e !== old);
  const edits = from === to ? rest : [...rest, { row, column, from, to, ...(why ?? old?.why ? { why: why ?? old?.why } : {}) }];
  return { ...d, columns: d.columns.map((x) => (x === c ? { ...x, values: x.values.map((v, i) => (i === row ? to : v)) } : x)), edits: edits.length ? edits : undefined };
}
