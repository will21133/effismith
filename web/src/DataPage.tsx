// Step 1: what the columns mean, and whether the data can carry the analysis.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, FileUp } from 'lucide-react';
import { editValue, type Change, type Project } from '../../core/model.ts';
import { sig } from '../../core/report.ts';
import { errText, L } from './i18n.ts';
import { Select, TextInput, toast } from './ui.tsx';
import type { Ctx } from './Workspace.tsx';
import { useResult } from './compute.ts';
import { Notes } from './parts.tsx';

type Role = '' | 'unit' | 'period' | 'inputs' | 'outputs' | 'bads' | 'env';
const roleOf = (p: Project, c: string): Role => {
  const r = p.roles;
  return r.unit === c ? 'unit' : r.period === c ? 'period' : r.inputs.includes(c) ? 'inputs' : r.outputs.includes(c) ? 'outputs' : r.bads.includes(c) ? 'bads' : r.env.includes(c) ? 'env' : '';
};
const CLS: Record<Role, string> = { '': '', unit: '', period: '', inputs: 'in', outputs: 'out', bads: 'bad', env: 'env' };

export function DataPage({ ctx }: { ctx: Ctx }) {
  const { p, apply, go } = ctx;
  const d = p.data;
  const ready = p.roles.inputs.length > 0 && p.roles.outputs.length > 0;
  const check = useResult(p, 'check', ready);
  /** Rows a warning is about: shown on their own, to be corrected or left out */
  const [only, setOnly] = useState<number[] | null>(null);
  const stats = useMemo(
    () => {
      const gone = new Set(p.omit.map((o) => o.row));
      return (d?.columns ?? []).map((c) => {
        const v = c.values.filter((x, i) => x !== null && x !== '' && !gone.has(i));
        const n = v.filter((x): x is number => typeof x === 'number');
        // A stray word in a column of numbers is a slip to correct, not a column of text
        const odd = c.values.flatMap((x, i) => (typeof x === 'string' && x !== '' && !gone.has(i) ? [i] : []));
        const text = odd.length > 0.1 * v.length;
        const s = [...n].sort((a, b) => a - b);
        return { name: c.name, text, odd: text ? [] : odd, missing: c.values.filter((x, i) => (x === null || x === '') && !gone.has(i)).length, distinct: new Set(v.map(String)).size, example: String(v[0] ?? ''), min: s[0], mean: n.reduce((a, b) => a + b, 0) / (n.length || 1), max: s[s.length - 1] };
      });
    },
    [d, p.omit],
  );
  if (!d)
    return (
      <div className="empty-view">
        <h2>{L('Start with your data', '先导入数据')}</h2>
        <p className="muted">{L('Excel, CSV or SPSS: one row per unit (firm, bank, province, school …), or one row per unit and year. Column names in the first row.', 'Excel、CSV 或 SPSS：每行一个单元（企业、银行、省份、学校……），或每行一个单元的一年数据。第一行是列名。')}</p>
        <button type="button" className="btn primary" onClick={ctx.importFile}>
          <FileUp size={14} /> {L('Import data', '导入数据')}
        </button>
      </div>
    );
  const set = (c: string, role: Role) => {
    const r = p.roles;
    // Free the column, then give it its new role
    const base = { unit: r.unit === c ? null : r.unit, period: r.period === c ? null : r.period, inputs: r.inputs.filter((x) => x !== c), outputs: r.outputs.filter((x) => x !== c), bads: r.bads.filter((x) => x !== c), env: r.env.filter((x) => x !== c) };
    const order = d.columns.map((x) => x.name);
    const add = (l: string[]) => [...l, c].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    const roles: Change['roles'] = role === 'unit' || role === 'period' ? { ...base, [role]: c } : role ? { ...base, [role]: add(base[role]) } : base;
    apply({ roles }, L('Role', '角色'));
  };
  return (
    <div className="page">
      <div className="page-head">
        <h2>{d.source || L('Data', '数据')}</h2>
        <span className="muted">{L(`${d.columns[0]?.values.length} rows, ${d.columns.length} columns`, `${d.columns[0]?.values.length} 行，${d.columns.length} 列`)}</span>
        <span className="spacer" />
        <button type="button" className="btn small" onClick={ctx.importFile}>
          {L('Replace the data', '更换数据')}
        </button>
      </div>
      <p className="muted small">{L('Say what each column means. Inputs: resources used, less is better. Outputs: results, more is better. Undesirable outputs: emissions, bad loans. Environment: circumstances the units cannot control.', '请说明每一列的含义。投入：耗用的资源，越少越好；产出：成果，越多越好；非期望产出：排放、不良贷款等；环境变量：单元自身无法控制的外部条件。')}</p>
      <div className="table-wrap">
        <table className="roles">
          <thead>
            <tr>
              <th>{L('Column', '列')}</th>
              <th>{L('Role', '角色')}</th>
              <th className="num">{L('Min', '最小')}</th>
              <th className="num">{L('Mean', '均值')}</th>
              <th className="num">{L('Max', '最大')}</th>
              <th className="num">{L('Missing', '缺失')}</th>
              <th>{L('Example', '示例')}</th>
            </tr>
          </thead>
          <tbody>
            {stats.map((s) => {
              const role = roleOf(p, s.name);
              return (
                <tr key={s.name} className={CLS[role]}>
                  <td>
                    <b>{s.name}</b>
                    {s.odd.length > 0 && (
                      <button type="button" className="link small warn-link" onClick={() => setOnly(s.odd)}>
                        {L(`${s.odd.length} cell${s.odd.length > 1 ? 's' : ''} with text: show`, `${s.odd.length} 个单元格是文字：查看`)}
                      </button>
                    )}
                  </td>
                  <td>
                    <Select<Role>
                      value={role}
                      options={[
                        { value: '', label: L('not used', '不使用') },
                        { value: 'unit', label: L('Name of the unit', '单元名称') },
                        { value: 'period', label: L('Year or period', '年份或时期') },
                        ...(s.text
                          ? []
                          : ([
                              { value: 'inputs', label: L('Input', '投入') },
                              { value: 'outputs', label: L('Output', '产出') },
                              { value: 'bads', label: L('Undesirable output', '非期望产出') },
                              { value: 'env', label: L('Environment', '环境变量') },
                            ] as const)),
                      ]}
                      onChange={(v) => set(s.name, v)}
                    />
                  </td>
                  {s.text ? (
                    <td colSpan={3} className="muted">
                      {L(`text, ${s.distinct} different`, `文字，${s.distinct} 个不同取值`)}
                    </td>
                  ) : (
                    [s.min, s.mean, s.max].map((v, i) => (
                      <td key={i} className="num">
                        {/\./.test(sig(v, 5)) ? sig(v, 5).replace(/0+$/, '').replace(/\.$/, '') : sig(v, 5)}
                      </td>
                    ))
                  )}
                  <td className="num">{s.missing || ''}</td>
                  <td className="muted small">{s.example.slice(0, 28)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!ready && <p>{L('Choose at least one input and one output to go on.', '至少选择一个投入和一个产出才能继续。')}</p>}
      {check.error && <p className="error">{errText(check.error)}</p>}
      {check.value && (
        <>
          <h3>{L('Check of the data', '数据检查')}</h3>
          <p className="small">
            {L(`${new Set(check.value.rows.map((r) => r.unit)).size} units${check.value.periods.length > 1 ? ` in ${check.value.periods.length} periods (${check.value.periods[0]} to ${check.value.periods[check.value.periods.length - 1]})` : ''}, ${check.value.rows.length} rows in use.`, `${new Set(check.value.rows.map((r) => r.unit)).size} 个单元${check.value.periods.length > 1 ? `，${check.value.periods.length} 个时期（${check.value.periods[0]} 至 ${check.value.periods[check.value.periods.length - 1]}）` : ''}，使用 ${check.value.rows.length} 行。`)}
          </p>
          {check.value.notes.length ? <Notes list={check.value.notes} onRows={setOnly} /> : <p className="muted small">{L('No problems found.', '没有发现问题。')}</p>}
        </>
      )}
      {ready && !check.error && (
        <p>
          <button type="button" className="btn primary" onClick={() => go('efficiency')}>
            {L('Measure efficiency', '测算效率')} <ArrowRight size={14} />
          </button>
        </p>
      )}
      <Rows ctx={ctx} only={only} setOnly={setOnly} />
    </div>
  );
}

const PAGE = 50;
/** The data themselves: a value can be corrected, a row left out with a reason. */
function Rows({ ctx, only, setOnly }: { ctx: Ctx; only: number[] | null; setOnly: (l: number[] | null) => void }) {
  const { p, apply } = ctx;
  const [at, setAt] = useState<number | null>(null);
  const [cell, setCell] = useState<{ row: number; column: string } | null>(null);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!only) return;
    setAt((x) => x ?? 0);
    requestAnimationFrame(() => box.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }, [only]);
  const d = p.data!;
  const n = d.columns[0]?.values.length ?? 0;
  const omit = new Map(p.omit.map((o) => [o.row, o]));
  const edits = new Map((d.edits ?? []).map((e) => [`${e.row}|${e.column}`, e]));
  const save = (l: Project['omit']) => apply({ omit: [...l].sort((a, b) => a.row - b.row) }, L('Leave out rows', '剔除行'));
  const numeric = new Map(d.columns.map((c) => [c.name, c.values.filter((v) => typeof v === 'number').length > c.values.filter((v) => typeof v === 'string' && v !== '').length]));
  const change = (row: number, column: string, text: string) => {
    setCell(null);
    const t = text.trim();
    const old = d.columns.find((c) => c.name === column)!.values[row];
    if (t === (old === null ? '' : String(old))) return;
    let to: number | string | null = t || null;
    if (t && numeric.get(column)) {
      to = Number(t.replace(/\u2212/g, '-').replace(/^(-?\d+),(\d+)$/, '$1.$2'));
      if (!Number.isFinite(to)) return toast(L(`“${t}” is not a number.`, `“${t}”不是数字。`), 'error');
    }
    apply({ data: editValue(d, row, column, to) }, L('Correct a value', '更正数值'));
  };
  const why = (row: number, column: string, text: string) => apply({ data: { ...d, edits: d.edits!.map((e) => (e.row === row && e.column === column ? { ...e, why: text.slice(0, 500) || undefined } : e)) } }, L('Reason', '原因'));
  const nameOf = (row: number) => [p.roles.unit, p.roles.period].map((c) => (c ? d.columns.find((x) => x.name === c)?.values[row] : null)).filter((x) => x !== null && x !== undefined).join(' ');
  const list = only ? only.filter((i) => i < n) : at === null ? [] : Array.from({ length: Math.min(PAGE, n - at) }, (_, k) => at + k);
  return (
    <section className="result-table" ref={box}>
      <header>
        <h3>{L('Rows', '数据行')}</h3>
        <button type="button" className="link small" onClick={() => (setOnly(null), setAt(at === null ? 0 : null))}>
          {at === null ? L('Show', '显示') : L('Hide', '隐藏')}
        </button>
        {omit.size > 0 && <span className="tag">{L(`${omit.size} left out`, `已剔除 ${omit.size} 行`)}</span>}
        {edits.size > 0 && <span className="tag">{L(`${edits.size} corrected`, `已更正 ${edits.size} 处`)}</span>}
        {only && at !== null && (
          <button type="button" className="btn small" onClick={() => setOnly(null)}>
            {L(`Show all ${n} rows`, `显示全部 ${n} 行`)}
          </button>
        )}
        {!only && at !== null && n > PAGE && (
          <span className="small">
            <button type="button" className="btn small" aria-label={L('Previous rows', '前几行')} disabled={at === 0} onClick={() => setAt(at - PAGE)}>
              ‹
            </button>{' '}
            {at + 1}–{Math.min(n, at + PAGE)} / {n}{' '}
            <button type="button" className="btn small" aria-label={L('Next rows', '后几行')} disabled={at + PAGE >= n} onClick={() => setAt(at + PAGE)}>
              ›
            </button>
          </span>
        )}
      </header>
      {at !== null && (
        <>
          <p className="muted small">{L('Click a value to correct it. Your file stays as it is; the report says what was changed. Row 1 is the first row below the column names, so it is row 2 in Excel.', '点击数值即可更正。原文件不会改动，报告会写明改了什么。第 1 行指列名下面的第一行，即 Excel 中的第 2 行。')}</p>
          {edits.size > 0 && (
            <ul className="edits">
              {[...edits.values()].map((e) => (
                <li key={`${e.row}|${e.column}`}>
                  <span>
                    {L('Row', '第')} {e.row + 1}{L('', ' 行')} {nameOf(e.row)}, <b>{e.column}</b>: {String(e.from ?? L('missing', '缺失'))} → {String(e.to ?? L('missing', '缺失'))}
                  </span>
                  <TextInput value={e.why ?? ''} placeholder={L('Why is this right? For the report', '为什么这样改？写入报告')} onChange={(x) => why(e.row, e.column, x)} />
                  <button type="button" className="link small" onClick={() => apply({ data: editValue(d, e.row, e.column, e.from) }, L('Correct a value', '更正数值'))}>
                    {L('Put back', '还原')}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="table-wrap rows-view">
            <table className="table">
              <thead>
                <tr>
                  <th>{L('Row', '行')}</th>
                  {d.columns.map((c) => (
                    <th key={c.name} className={numeric.get(c.name) ? 'num' : ''}>
                      {c.name}
                    </th>
                  ))}
                  <th>{L('Leave out, reason', '剔除及原因')}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((i) => {
                  const o = omit.get(i);
                  return (
                    <tr key={i} className={o ? 'left-out' : ''}>
                      <th>{i + 1}</th>
                      {d.columns.map((c) => {
                        const e = edits.get(`${i}|${c.name}`);
                        const v = c.values[i];
                        const text = v === null ? '' : String(v);
                        return (
                          <td key={c.name} className={`${numeric.get(c.name) ? 'num' : ''}${e ? ' edited' : ''}`} title={e ? L(`was ${e.from ?? 'missing'}`, `原为 ${e.from ?? '缺失'}`) : undefined}>
                            {cell?.row === i && cell.column === c.name ? (
                              <input
                                className="input cell-in"
                                autoFocus
                                defaultValue={text}
                                aria-label={`${c.name}, ${i + 1}`}
                                onFocus={(x) => x.target.select()}
                                onBlur={(x) => change(i, c.name, x.target.value)}
                                onKeyDown={(x) => {
                                  if (x.key === 'Enter') (x.target as HTMLInputElement).blur();
                                  if (x.key === 'Escape') ((x.target as HTMLInputElement).value = text), (x.target as HTMLInputElement).blur();
                                }}
                              />
                            ) : (
                              <button type="button" className={`cell${text ? '' : ' empty'}`} onClick={() => setCell({ row: i, column: c.name })}>
                                {text || L('missing', '缺失')}
                              </button>
                            )}
                          </td>
                        );
                      })}
                      <td style={{ textDecoration: 'none' }}>
                        <span className="inline-field">
                          <input type="checkbox" checked={!!o} aria-label={L(`Leave out row ${i + 1}`, `剔除第 ${i + 1} 行`)} onChange={(e) => save(e.target.checked ? [...p.omit, { row: i, why: '' }] : p.omit.filter((x) => x.row !== i))} />
                          {o && <TextInput value={o.why} placeholder={L('reason', '原因')} onChange={(why) => save(p.omit.map((x) => (x.row === i ? { ...x, why: why.slice(0, 500) } : x)))} />}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
