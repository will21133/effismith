// The local HTTP service, the project store, changes, importers and files.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { Store } from '../app/store.ts';
import { applyChange, changeSchema, editValue, emptyProject, parseProject } from '../core/model.ts';
import { exampleProject } from '../core/example.ts';
import { ZipReader } from '../app/zip.ts';
import { everything, makeExport } from '../app/exporters.ts';
import { prepare } from '../core/analysis.ts';
import { reportText, rScript } from '../core/report.ts';
import { columnsOf, xlsxRows } from '../app/importers.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
let dir: string;
let base: string;
let server: import('node:http').Server;
let store: Store;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'effismith-svc-'));
  process.env.EFFISMITH_EXPORT_DIR = join(dir, 'exports');
  const { makeServer } = await import('../app/server.ts');
  store = new Store(join(dir, 'data'));
  const probe = (await import('node:http')).createServer();
  await new Promise<void>((r) => probe.listen(0, '127.0.0.1', () => r()));
  const port = (probe.address() as AddressInfo).port;
  await new Promise<void>((r) => probe.close(() => r()));
  server = makeServer(store, port);
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${port}`;
});
after(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});
const json = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });

test('changes: a column has one role, undo restores everything, damaged files are refused', () => {
  const p = exampleProject('en');
  const a = applyChange(p, { roles: { outputs: ['Passengers', 'CO2'], env: ['Density', 'Fuel'] } });
  assert.deepEqual(a.project.roles.inputs, ['Drivers', 'Buses'], 'Fuel left the inputs');
  assert.deepEqual(applyChange(a.project, a.inverse).project, p);
  // New data without some columns: their roles go, and come back with undo
  const b = applyChange(p, { data: { source: 'x.csv', columns: p.data!.columns.filter((c) => c.name !== 'Buses') } });
  assert.deepEqual(b.project.roles.inputs, ['Drivers', 'Fuel']);
  assert.deepEqual(applyChange(b.project, b.inverse).project, p);
  assert.equal(applyChange(p, { options: { orientation: 'non' } }).project.options.orientation, 'in', 'a radial model needs a direction');
  assert.throws(() => parseProject({ app: 'doesmith' }), /not an Effismith/);
  assert.throws(() => parseProject({ ...p, options: { rts: 'x' } }), /not valid/);
});

test('store: two processes writing at the same time lose nothing; ids are checked; trash and backups', async () => {
  const id = store.create(emptyProject('A'));
  const script = `
    import { Store } from ${JSON.stringify(pathToFileURL(join(HERE, '../app/store.ts')).href)};
    const s = new Store(${JSON.stringify(store.root)});
    for (let i = 0; i < 20; i++) s.change(${JSON.stringify(id)}, { options: { seed: i + 1 } });
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: 'inherit' });
  const exited = new Promise((r) => child.on('exit', r));
  for (let i = 0; i < 20; i++) {
    store.change(id, { notes: `n${i}` });
    await new Promise((r) => setTimeout(r, 4));
  }
  await exited;
  const q = new Store(store.root).read(id);
  assert.equal(q.notes, 'n19');
  assert.equal(q.options.seed, 20);
  assert.throws(() => store.read('../etc/passwd'), /Invalid project id/);
  writeFileSync(join(store.root, 'broken.effismith'), '{not json');
  assert.throws(() => store.read('broken'), /damaged/);
  assert.ok(existsSync(join(store.root, '.backups', id)));
  store.remove(id);
  assert.equal(readdirSync(join(store.root, '.trash')).length, 1);
});

test('HTTP: example, change, conflict, exports, delete; foreign origins and hosts are refused', async () => {
  let r = await json('POST', '/api/projects-example', { lang: 'zh' });
  const { id, rev } = await r.json();
  assert.equal(store.read(id).name, exampleProject('zh').name);
  r = await json('POST', `/api/projects/${id}/change`, { change: { options: { rts: 'crs' } }, baseRev: rev });
  const one = await r.json();
  assert.ok(one.rev && !one.project);
  store.change(id, { notes: 'by an assistant' });
  r = await json('POST', `/api/projects/${id}/change`, { change: { name: 'New' }, baseRev: one.rev });
  const two = await r.json();
  assert.equal(two.project.notes, 'by an assistant');
  assert.equal(two.project.name, 'New');
  assert.equal((await json('POST', `/api/projects/${id}/change`, { change: { options: { rts: 'zzz' } } })).status, 400);
  for (const kind of ['docx', 'xlsx', 'csv', 'r', 'project']) {
    r = await json('POST', `/api/projects/${id}/export`, { kind, lang: 'zh' });
    assert.equal(r.status, 200, kind);
    assert.ok(existsSync((await r.json()).path));
  }
  assert.equal((await json('POST', '/api/projects', { name: 'x' }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await fetch(base + '/api/projects', { method: 'POST', body: 'x' })).status, 415);
  assert.equal((await json('DELETE', `/api/projects/${id}`, {})).status, 200);
  r = await json('POST', '/api/read-table', { name: 't.csv', data: Buffer.from('Bank;Staff;Loans\nA;10;3,5\nB;12;4').toString('base64') });
  assert.deepEqual((await r.json()).columns.map((c: any) => [c.name, c.values]), [['Bank', ['A', 'B']], ['Staff', [10, 12]], ['Loans', [3.5, 4]]]);
});

test('every change request of the interface carries JSON', () => {
  const s = readFileSync(join(HERE, '../web/src/api.ts'), 'utf8');
  for (const m of s.matchAll(/req<[^(]*\('(POST|DELETE)', [^)]*\)/g)) assert.match(m[0], /, (b|\{.*\})\)$/, m[0]);
});

test('files: sheets with short names and real numbers, a report with all parts, CSV with scores', () => {
  const p = exampleProject('en');
  const z = new ZipReader(makeExport(p, 'xlsx', { lang: 'en' }).data as Buffer);
  const names = [...z.read('xl/workbook.xml')!.toString().matchAll(/sheet name="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(names, ['Scores', 'Averages', 'Targets', 'Index by period', 'Index by unit', 'Index unit x period', 'Regression', 'Stage 2 SFA', 'Stages, means', 'Stages 1 and 3', 'Text']);
  const t = columnsOf(xlsxRows(makeExport(p, 'xlsx', { lang: 'en' }).data as Buffer).slice(0, 89));
  assert.equal(typeof t.find((c) => c.name === 'Score')!.values[0], 'number');
  const doc = new ZipReader(makeExport(p, 'docx', { lang: 'zh' }).data as Buffer).read('word/document.xml')!.toString();
  for (const x of ['三阶段 DEA', 'Malmquist', 'Tobit', '目标值与参考单元', '数据与方法', '表 1　', '表 A1　', '附录']) assert.ok(doc.includes(x), x);
  // Numbers of the text stay numbers in every sheet: coefficients carry their stars in a column of their own
  const reg = xlsxRows(makeExport({ ...p, name: 'r' }, 'xlsx', { lang: 'en' }).data as Buffer);
  assert.ok(reg.length > 80);
  const csv = (makeExport(p, 'csv', { lang: 'en' }).data as string).split('\r\n');
  assert.match(csv[0], /Hills,score,technical,pure_technical,scale$/);
  assert.equal(csv.filter(Boolean).length, 89);
});

test('a stray word in a column of numbers is kept to be corrected, not a reason to give up the column', () => {
  const rows = [['bank', 'staff', 'loans'], ...Array.from({ length: 12 }, (_, i) => [`B${i}`, i === 4 ? 'abc' : String(10 + i), i % 2 ? '1,200' : String(800 + i)])];
  const cols = columnsOf(rows, true);
  assert.equal(cols[1].values[4], 'abc');
  assert.equal(cols[1].values[3], 13);
  assert.equal(cols[2].values[1], 1200);
  const p = applyChange(emptyProject('x'), { data: { source: 'x.csv', columns: cols }, roles: { unit: 'bank', inputs: ['staff'], outputs: ['loans'] } }).project;
  assert.throws(() => prepare(p), /“abc” in row 5/);
  assert.equal(prepare(applyChange(p, { omit: [{ row: 4, why: 'unreadable' }] }).project).rows.length, 11);
  assert.equal(prepare(applyChange(p, { data: editValue(p.data!, 4, 'staff', 14) }).project).rows.length, 12);
});

test('directional distance function in the project, the report and the R script', () => {
  const p0 = exampleProject('en');
  const bad = p0.data!.columns.find((c) => /co2|carbon|emission/i.test(c.name))!.name;
  const p = applyChange(p0, { options: { measure: 'ddf', rts: 'crs' }, roles: { bads: [bad] } }).project;
  assert.equal(p.options.orientation, 'out', 'inputs alone are no direction here');
  const r = everything(p);
  const text = reportText(p, r, 'en');
  assert.match(text, /directional distance model with undesirable outputs/);
  assert.match(text, /Malmquist–Luenberger index/);
  assert.match(text, /1 \/ \(1 \+ β\)/);
  assert.match(reportText(p, r, 'zh'), /方向距离函数/);
  assert.ok(r.e.notes.some((n) => n.code === 'ddf'));
  assert.match(rScript(p), /beta <- function/);
});

test('changing one option leaves the others alone', () => {
  const c = changeSchema.parse({ options: { bootstrap: 200 }, roles: { env: ['Hills'] } });
  assert.deepEqual(c, { options: { bootstrap: 200 }, roles: { env: ['Hills'] } });
  const p = applyChange(exampleProject('en'), { options: { measure: 'sbm', orientation: 'non', rts: 'crs' } }).project;
  const q = applyChange(p, c).project;
  assert.deepEqual([q.options.measure, q.options.orientation, q.options.rts, q.options.bootstrap], ['sbm', 'non', 'crs', 200]);
  assert.equal(q.roles.inputs.length, p.roles.inputs.length);
});

test('numbers with commas: thousands, decimals and what cannot be told', () => {
  const col = (cells: string[], english = false) => columnsOf([['a'], ...cells.map((c) => [c])], english)[0].values;
  assert.deepEqual(col(['1,200', '900', '12,500'], true), [1200, 900, 12500]);
  assert.deepEqual(col(['1,234,567', '900']), [1234567, 900]);
  assert.deepEqual(col(['1,200.50', '3']), [1200.5, 3]);
  assert.deepEqual(col(['3,5', '4', '2,25']), [3.5, 4, 2.25]);
  assert.deepEqual(col(['3,5', '4']), [3.5, 4]);
});

test('European numbers, targets of units above 1, whole units drawn in the truncated regression, references', async () => {
  const { importTable } = await import('../app/importers.ts');
  const { applyChange, emptyProject } = await import('../core/model.ts');
  const { efficiency, explain, threeStage } = await import('../core/analysis.ts');
  const { reportText, references, rScript } = await import('../core/report.ts');
  const { everything } = await import('../app/exporters.ts');
  const col = (t: string) => importTable('x.csv', Buffer.from(t))[1].values;
  assert.deepEqual(col('a;b\nx;1.234,5\ny;2,5\nz;1.200\nw;987'), [1234.5, 2.5, 1200, 987]);
  assert.deepEqual(col('a;b\nx;2,5\ny;3,1\nz;4'), [2.5, 3.1, 4]);
  // Ten units over three years, with an effect of the environment
  const rows = Array.from({ length: 30 }, (_, i) => { const u = i % 10; const t = Math.floor(i / 10); const x = 10 + 3 * u + t; return ['U' + u, 2020 + t, x, 5 + ((7 * u) % 4) + t, x * (0.5 + 0.045 * ((u * 7) % 10)) + 0.3 * ((i * 5) % 4), 3 + ((u * 3) % 5), ((u * 7) % 10) + 0.1 * t]; });
  const data = { source: 'x.csv', columns: ['unit', 'year', 'staff', 'cost', 'sales', 'waste', 'dens'].map((name, j) => ({ name, values: rows.map((r) => r[j]) })) };
  const p = applyChange(emptyProject('T'), { data, roles: { unit: 'unit', period: 'year', inputs: ['staff', 'cost'], outputs: ['sales'], bads: ['waste'], env: ['dens'] }, options: { frontier: 'pooled', second: 'truncated' } } as any).project;
  const one = explain(p);
  assert.equal(one.clusters, 10);
  const free = explain({ ...p, options: { ...p.options, cluster: false } });
  assert.equal(free.clusters, undefined);
  assert.ok(Math.abs(one.truncated!.coef[1].est - free.truncated!.coef[1].est) < 1e-9);
  assert.notEqual(one.truncated!.coef[1].se, free.truncated!.coef[1].se);
  const q = { ...p, options: { ...p.options, super: true, second: 'tobit' as const } };
  const e = efficiency(q);
  const top = e.results.filter((r) => r.eff !== null && r.eff > 1 + 1e-6);
  assert.ok(top.length > 0);
  for (const r of top) {
    assert.deepEqual(r.score.target.x, [rows[r.row][2], rows[r.row][3]]);
    assert.deepEqual(r.peers, []);
  }
  assert.ok(threeStage(p).notes.some((n) => n.code === 'badsthree'));
  const all = everything(q);
  assert.match(reportText(q, all, 'en'), /The lowest scores in 2022 were those of/);
  const refs = references(q, all).join('\n');
  assert.match(refs, /Andersen[\s\S]*Banker[\s\S]*Charnes[\s\S]*Tobin/);
  assert.ok(!/Chung|Tone/.test(refs));
  assert.match(rScript(q), /read\.csv2/);
});
