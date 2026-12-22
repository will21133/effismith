// The MCP server as an assistant uses it, over stdio.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { exampleProject } from '../core/example.ts';
import { makeExport } from '../app/exporters.ts';
import { Store } from '../app/store.ts';

let dir: string;
let client: Client;
let csv: string;
const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r: any = await client.callTool({ name, arguments: args });
  const text = r.content.map((c: any) => c.text).join('');
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    /* plain text */
  }
  return { text, data, error: !!r.isError };
};
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'effismith-mcp-'));
  csv = join(dir, 'buses.csv');
  const p = exampleProject('en');
  writeFileSync(csv, p.data!.columns.map((c) => c.name).join(',') + '\n' + p.data!.columns[0].values.map((_, i) => p.data!.columns.map((c) => c.values[i]).join(',')).join('\n'));
  client = new Client({ name: 'test', version: '1' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL('../mcp/main.ts', import.meta.url))], env: { ...(process.env as Record<string, string>), EFFISMITH_DATA_DIR: join(dir, 'data'), EFFISMITH_EXPORT_DIR: join(dir, 'exports') } }));
});
after(async () => {
  await client.close();
  rmSync(dir, { recursive: true, force: true });
});

test('from a file to a report, saved for the app', async () => {
  const { tools } = await client.listTools();
  assert.equal(tools.length, 16);
  for (const t of tools) assert.ok(t.description && t.description.length > 20, t.name);
  await call('create_project', { name: 'Buses' });
  let r = await call('import_data', { project: 'Buses', path: csv });
  assert.equal(r.data.rows, 88);
  r = await call('measure_efficiency', { project: 'Buses' });
  assert.match(r.text, /Choose at least one input and one output/);
  r = await call('set_roles', { project: 'Buses', unit: 'company', period: 'Year', inputs: ['Drivers', 'Buses', 'Fuel'], outputs: ['Passengers', 'Trips on time'], environmental: ['Density', 'Hills'] });
  assert.equal(r.data.roles.unit, 'Company');
  r = await call('check_data', { project: 'Buses' });
  assert.equal(r.data.units, 22);
  assert.deepEqual(r.data.periods, ['2021', '2022', '2023', '2024']);
  r = await call('measure_efficiency', { project: 'Buses', returns_to_scale: 'vrs', limit: 10 });
  assert.equal(r.data.scores.length, 10);
  assert.equal(r.data.averages.length, 4);
  assert.match(r.data.model, /BCC/);
  r = await call('unit_details', { project: 'Buses', unit: 'north buses', period: '2024' });
  const d = r.data.details[0];
  assert.ok(d.score < 0.8 && d.targets.find((t: any) => t.indicator === 'Drivers').change_percent < -20 && d.compared_with.length > 0);
  r = await call('productivity_change', { project: 'Buses' });
  assert.equal(r.data.by_period.length, 3);
  const mm = r.data.mean_per_period;
  assert.ok(Math.abs(mm.tfp - mm.efficiency_change * mm.technical_change) < 1e-3);
  assert.ok(Math.abs(r.data.cumulative.tfp - r.data.by_period.reduce((a: number, x: any) => a * x.tfp, 1)) < 1e-3);
  r = await call('explain_efficiency', { project: 'Buses' });
  assert.ok(r.data.coefficients.find((c: any) => c.variable === 'Density').p < 0.05 || r.data.coefficients.find((c: any) => c.variable === 'Density').p === '<0.0001');
  r = await call('three_stage', { project: 'Buses' });
  assert.equal(r.data.scores.length, 22);
  assert.ok(r.data.scores.every((x: any) => x.period === '2024'));
  assert.equal((await call('three_stage', { project: 'Buses', period: 'all' })).data.scores.length, 88);
  assert.equal(r.data.slack_regressions.length, 12);
  // SBM with an undesirable output and super-efficiency; saved, so the app shows the same
  await call('set_roles', { project: 'Buses', undesirable_outputs: ['CO2'] });
  r = await call('measure_efficiency', { project: 'Buses', measure: 'sbm', super_efficiency: true });
  assert.match(r.data.model, /non-oriented super-efficiency SBM model with undesirable outputs/);
  assert.ok(r.data.scores[0].score > 1);
  const p = new Store(join(dir, 'data')).read(new Store(join(dir, 'data')).list()[0].id);
  assert.equal(p.options.measure, 'sbm');
  r = await call('report', { project: 'Buses', language: 'zh', tables: true });
  assert.match(r.text, /采用考虑非期望产出的非导向超效率 SBM 模型（/);
  assert.match(r.text, /第二阶段/);
  r = await call('export', { project: 'Buses', kind: 'r' });
  assert.match(readFileSync(r.data.saved, 'utf8'), /lpSolve::lp/);
  for (const kind of ['docx', 'xlsx', 'csv', 'project']) assert.ok(existsSync((await call('export', { project: 'Buses', kind })).data.saved), kind);
});

test('mistakes are explained', async () => {
  await call('create_project', { name: 'M' });
  const f = join(dir, 'm.csv');
  writeFileSync(f, 'Bank,Staff,Loans,Profit,City\nA,10,100,5,X\nB,20,150,-3,Y\nC,15,,4,Z\nD,12,90,2,X\nE,30,200,6,Y\n');
  await call('import_data', { project: 'M', path: f });
  assert.match((await call('set_roles', { project: 'M', inputs: ['Staff'], outputs: ['Loan'] })).text, /No column “Loan”.*Loans/);
  assert.match((await call('set_roles', { project: 'M', inputs: ['Staff'], outputs: ['Staff'] })).text, /two roles/);
  await call('set_roles', { project: 'M', unit: 'Bank', inputs: ['Staff'], outputs: ['Profit'] });
  assert.match((await call('check_data', { project: 'M' })).text, /Profit has negative values \(B\)/);
  assert.match((await call('set_roles', { project: 'M', outputs: ['City'] })).text, /City contains text.*Nothing was changed/);
  await call('set_roles', { project: 'M', outputs: ['Loans'] });
  const r = await call('check_data', { project: 'M' });
  assert.equal(r.data.usable_rows, 4);
  assert.match(r.text, /1 row was left out because a number is missing \(row 3, C\)/);
  assert.match(r.text, /Few units/);
  assert.match((await call('productivity_change', { project: 'M' })).text, /needs a period column/);
  assert.match((await call('explain_efficiency', { project: 'M' })).text, /environmental variable/);
  assert.match((await call('measure_efficiency', { project: 'M', measure: 'radial', orientation: 'non' })).text, /needs a direction/);
  assert.match((await call('unit_details', { project: 'M', unit: 'Q' })).text, /No unit “Q”.*A, B/);
  await call('leave_out_rows', { project: 'M', rows: [{ row: 2, reason: 'merged in 2024' }] });
  assert.match((await call('report', { project: 'M' })).text, /1 row was left out \(B: merged in 2024\)/);
  assert.match((await call('import_data', { project: 'M', path: 'x.csv' })).text, /absolute path/);
  assert.match((await call('get_project', { project: 'nope' })).text, /No project “nope”/);
});

test('a value in the wrong unit is pointed out', async () => {
  const p = exampleProject('en');
  const c = p.data!.columns;
  const f = join(dir, 'odd.csv');
  writeFileSync(f, c.map((x) => x.name).join(',') + '\n' + c[0].values.map((_, i) => c.map((x) => (x.name === 'Fuel' && i === 30 ? (x.values[i] as number) * 1000 : x.values[i])).join(',')).join('\n'));
  await call('create_project', { name: 'Odd' });
  await call('import_data', { project: 'Odd', path: f });
  await call('set_roles', { project: 'Odd', unit: 'Company', period: 'Year', inputs: ['Drivers', 'Fuel'], outputs: ['Passengers'] });
  const r = await call('check_data', { project: 'Odd' });
  assert.equal(r.data.findings.length, 1);
  assert.match(r.data.findings[0], /Fuel = \d+ \(Iris Buses 2022, row 31\)/);
});

test('nothing is dropped or changed in silence', async () => {
  const all = (await call('get_project', { project: 'Odd' })).data;
  let r = await call('leave_out_rows', { project: 'Odd', rows: [{ row: 5, reason: 'closed down' }] });
  r = await call('leave_out_rows', { project: 'Odd', rows: [{ row: 9, reason: 'merged' }] });
  assert.deepEqual(r.data.all_rows_left_out.map((x: any) => x.row), [5, 9]);
  r = await call('leave_out_rows', { project: 'Odd', use_again: [5] });
  assert.deepEqual(r.data.all_rows_left_out.map((x: any) => x.row), [9]);
  assert.match((await call('leave_out_rows', { project: 'Odd', rows: [{ row: 5, reason: '' }] })).text, /reason/);
  assert.match((await call('measure_efficiency', { project: 'Odd', orientaton: 'out' })).text, /orientaton/);
  assert.match((await call('measure_efficiency', { project: 'Odd', period: '1999' })).text, /Periods: 2021/);
  // A value is corrected, and the report says so
  const fuel = all.columns.indexOf('Fuel');
  assert.ok(fuel > 0);
  r = await call('correct_values', { project: 'Odd', corrections: [{ row: 31, column: 'fuel', value: 100 }] });
  assert.equal(r.data.corrected[0].name, 'Iris Buses 2022');
  assert.match((await call('report', { project: 'Odd' })).text, /1 value was corrected before the analysis \(Fuel of Iris Buses 2022 from \d+ to 100: \[give the reason\]\)/);
  assert.match(readFileSync((await call('export', { project: 'Odd', kind: 'r' })).data.saved, 'utf8'), /d\[31, "Fuel"\] <- 100/);
  // A column that changes sides is named
  r = await call('set_roles', { project: 'Odd', outputs: ['Passengers', 'Fuel'] });
  assert.deepEqual(r.data.columns_that_lost_their_earlier_role, ['Fuel: inputs → outputs']);
  await call('set_roles', { project: 'Odd', inputs: ['Drivers', 'Fuel'], outputs: ['Passengers'] });
  // Options that a call changes are named; comparing models saves nothing
  r = await call('productivity_change', { project: 'Odd', orientation: 'out' });
  assert.match(r.data.options_changed[0], /orientation: in → out/);
  r = await call('compare_models', { project: 'Odd', models: [{ returns_to_scale: 'crs' }, { without: ['Fuel'] }], period: '2023' });
  assert.equal(r.data.models.length, 3);
  assert.ok(r.data.models[1].rank_correlation_with_A < 1 && r.data.models[1].rank_correlation_with_A > 0.3);
  assert.equal((await call('get_project', { project: 'Odd' })).data.options.rts, 'vrs');
});

test('a call that fails leaves the model as it was; dirty units are not praised', async () => {
  const before = (await call('get_project', { project: 'Odd' })).data.options;
  for (const [tool, a] of [
    ['productivity_change', { index: 'global', unit: 'Nowhere' }],
    ['productivity_change', { measure: 'sbm', orientation: 'non', unit: 'Nowhere' }],
    ['measure_efficiency', { measure: 'ddf', bootstrap: 1000 }],
    ['measure_efficiency', { bootstrap: 5 }],
    ['measure_efficiency', { undesirable_disposal: 'free' }],
    ['measure_efficiency', { returns_to_scale: 'crs', period: '1999' }],
  ] as const) assert.ok((await call(tool, { project: 'Odd', ...a })).error, `${tool} ${JSON.stringify(a)}`);
  assert.deepEqual((await call('get_project', { project: 'Odd' })).data.options, before);
  const f = join(dir, 'dirty.csv');
  // F makes as much as the others, with far more smoke
  writeFileSync(f, 'plant,staff,goods,smoke\nA,10,10,5\nB,10,9,6\nC,20,18,9\nD,15,11,8\nE,12,8,7\nF,10,9.5,40\n');
  await call('create_project', { name: 'Smoke' });
  await call('import_data', { project: 'Smoke', path: f });
  await call('set_roles', { project: 'Smoke', unit: 'plant', inputs: ['staff'], outputs: ['goods'], undesirable_outputs: ['smoke'] });
  let r = await call('measure_efficiency', { project: 'Smoke', measure: 'ddf', returns_to_scale: 'crs' });
  assert.equal(r.data.scores.find((x: any) => x.unit === 'F').score, 1);
  assert.match(r.data.findings.join(' '), /weak disposability.*F \(0\.95/);
  r = await call('measure_efficiency', { project: 'Smoke', undesirable_disposal: 'free' });
  assert.ok(r.data.scores.find((x: any) => x.unit === 'F').score < 0.96);
  assert.ok(!/weak disposability/.test(r.data.findings.join(' ')));
});

test('super-efficiency leaves scale efficiency and its conclusion alone', async () => {
  const plain = (await call('measure_efficiency', { project: 'Odd', orientation: 'in', super_efficiency: false, period: '2024' })).data;
  const sup = (await call('measure_efficiency', { project: 'Odd', super_efficiency: true, period: '2024' })).data;
  assert.ok(sup.scores.some((x: any) => x.score > 1));
  for (const x of sup.scores) {
    const y = plain.scores.find((q: any) => q.unit === x.unit);
    assert.deepEqual([x.technical, x.pure_technical, x.scale, x.returns_to_scale], [y.technical, y.pure_technical, y.scale, y.returns_to_scale]);
  }
});
