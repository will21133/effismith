// Steps 2 to 6: scores, single units, change over time, circumstances, report.
import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import type { Options } from '../../core/model.ts';
import { isEfficient, type ThreeStage, type UnitResult } from '../../core/analysis.ts';
import { explainTable, indexName, modelName, num, productivityTables, reportText, rtsName, scoreTable, sig, summaryTable, threeStageTables } from '../../core/report.ts';
import { errText, getLang, L } from './i18n.ts';
import { Check, Segmented, Select, toast } from './ui.tsx';
import type { Ctx } from './Workspace.tsx';
import { useResult, type Computed } from './compute.ts';
import { Figure } from './charts.tsx';
import * as G from './figures.tsx';
import { Notes, TableView, TextBlock } from './parts.tsx';

/** The model in one line of controls, shared by all result pages. */
/** `three`: the direction and measure are fixed. `time`: only what the index depends on. */
export function ModelBar({ ctx, three, time }: { ctx: Ctx; three?: boolean; time?: boolean }) {
  const [help, setHelp] = useState(false);
  const { p, apply } = ctx;
  const o = p.options;
  const set = (x: Partial<Options>) => apply({ options: x }, L('Model', '模型'));
  const panel = !!p.roles.period;
  const measure = (m: Options['measure']) => {
    const orientation = m === 'sbm' ? 'non' : m === 'ddf' ? 'out' : o.orientation === 'non' ? 'in' : o.orientation;
    set({ measure: m, orientation });
    if (orientation !== o.orientation) toast(m === 'sbm' ? L('Direction set to “Both”, the usual choice for SBM.', '导向已设为“非导向”，这是 SBM 的常用设定。') : L('The direction was changed to fit the model.', '导向已随模型调整。'));
  };
  return (
    <>
    <div className="model-bar2">
      {!three && (
        <label className="inline-field" title={L('Proportional: all inputs shrink by the same share (CCR, BCC). Slacks-based: looks at every indicator separately and handles undesirable outputs.', '径向：所有投入按同一比例缩减（CCR、BCC）。SBM：逐个指标考虑松弛，可处理非期望产出。')}>
          {L('Model', '模型')}
          <Select<Options['measure']> value={o.measure} options={[{ value: 'radial', label: L('Proportional (CCR / BCC)', '径向（CCR / BCC）') }, { value: 'sbm', label: L('Slacks-based (SBM)', '基于松弛（SBM）') }, { value: 'ddf', label: L('Directional distance (DDF)', '方向距离函数（DDF）') }]} onChange={measure} />
        </label>
      )}
      {!three && (
        <label className="inline-field" title={L('Input: how much less could be used for the same results. Output: how much more could be achieved with the same resources.', '投入导向：同样的产出最少需要多少投入。产出导向：同样的投入最多能有多少产出。')}>
          {L('Direction', '导向')}
          <Select<Options['orientation']> value={o.orientation} options={o.measure === 'ddf' ? [{ value: 'out', label: p.roles.bads.length ? L('Outputs up, undesirable down', '增产出、减非期望产出') : L('Raise outputs', '产出导向') }, { value: 'non', label: L('Inputs down as well', '同时减少投入') }] : [{ value: 'in', label: L('Reduce inputs', '投入导向') }, { value: 'out', label: L('Raise outputs', '产出导向') }, ...(o.measure === 'sbm' ? [{ value: 'non' as const, label: L('Both', '非导向') }] : [])]} onChange={(orientation) => set({ orientation })} />
        </label>
      )}
      {!three && o.measure === 'ddf' && p.roles.bads.length > 0 && (
        <label className="inline-field" title={L('Weak: a unit can cut undesirable outputs only by giving up output; usual in the literature, but units with the most of them can then look efficient. Free: they can simply be lower.', '弱可处置：减少非期望产出必须牺牲产出，文献中常用，但排放最多的单元也可能显得有效。强可处置：非期望产出可以自由减少。')}>
          {L('Undesirable outputs', '非期望产出')}
          <Select<Options['disposal']> value={o.disposal} options={[{ value: 'weak', label: L('cutting them costs output (weak)', '减少要付出代价（弱可处置）') }, { value: 'free', label: L('can simply be lower (free)', '可以自由减少（强可处置）') }]} onChange={(disposal) => set({ disposal })} />
        </label>
      )}
      {!time && <label className="inline-field" title={L('Variable: units are compared with others of similar size. Constant: size is no excuse.', '可变：只与规模相近的单元比较。不变：不考虑规模差异。')}>
        {L('Returns to scale', '规模报酬')}
        <Select<Options['rts']> value={o.rts} options={[{ value: 'vrs', label: L('Variable (BCC)', '可变（BCC）') }, { value: 'crs', label: L('Constant (CCR)', '不变（CCR）') }, { value: 'nirs', label: L('Non-increasing', '非递增') }, { value: 'ndrs', label: L('Non-decreasing', '非递减') }]} onChange={(rts) => set({ rts })} />
      </label>}
      {!three && !time && <Check checked={o.super} onChange={(v) => set({ super: v })} label={L('Super-efficiency', '超效率')} />}
      {panel && !time && (
        <label className="inline-field" title={L('One for each period: scores compare units of the same year. One for all: scores can be compared over the years.', '每个时期一个：得分只在同一年内可比。所有时期共用：不同年份的得分也可比较。')}>
          {L('Frontier', '前沿面')}
          <Select<Options['frontier']> value={o.frontier} options={[{ value: 'period', label: L('one for each period', '每个时期一个') }, { value: 'pooled', label: L('one for all periods', '所有时期共用') }]} onChange={(frontier) => set({ frontier })} />
        </label>
      )}
      {!three && !time && o.measure === 'radial' && (
        <label className="inline-field" title={L('How sure are the scores? Corrects their optimistic bias and gives intervals (Simar and Wilson, 1998).', '得分有多可靠？校正偏高的估计并给出区间（Simar 和 Wilson，1998）。')}>
          {L('Bootstrap', '自助法')}
          <Select value={String(o.bootstrap)} options={[...new Set([0, 200, 1000, 2000, o.bootstrap])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: n ? L(`${n} samples`, `${n} 次`) : L('off', '关') }))} onChange={(v) => set({ bootstrap: Number(v) })} />
        </label>
      )}
      <button type="button" className="link small" aria-expanded={help} onClick={() => setHelp(!help)}>
        {help ? L('Close the help', '收起说明') : L('What to choose?', '怎么选？')}
      </button>
    </div>
    {help && <ModelHelp bads={p.roles.bads.length > 0} three={three} time={time} panel={panel} />}
    </>
  );
}

function ModelHelp({ bads, three, time, panel }: { bads: boolean; three?: boolean; time?: boolean; panel: boolean }) {
  const rows: [string, string][] = [
    ...(three
      ? []
      : ([
          [L('Model', '模型'), L(`Proportional (CCR, BCC) is the classic: one share by which all inputs shrink or all outputs grow. Slacks-based (SBM) looks at every indicator and is stricter. Directional distance (DDF) raises outputs and cuts undesirable outputs together; its index over time is the Malmquist–Luenberger index.${bads ? ' You have undesirable outputs: SBM or DDF treat them as what they are, the proportional model only as inputs.' : ''}`, `径向（CCR、BCC）最经典：所有投入按同一比例缩减，或所有产出按同一比例增加。SBM 逐个指标考察松弛，更严格。方向距离函数（DDF）让产出增加、非期望产出同时减少，对应的动态指数是 Malmquist–Luenberger 指数。${bads ? '你的数据有非期望产出：SBM 和 DDF 能直接处理，径向模型只能把它当作投入。' : ''}`)],
          [L('Direction', '导向'), L('Reduce inputs when results are given and resources can be changed (public services, banks). Raise outputs when resources are fixed for now (regions, farms, schools).', '产出既定、投入可以调整时选投入导向（公共服务、银行）；投入短期内固定时选产出导向（地区、农场、学校）。')],
        ] as [string, string][])),
    ...(time ? [] : ([[L('Returns to scale', '规模报酬'), L('Variable when units differ in size and small ones should not be blamed for it; the usual start. Constant for the long run, or when all could reach the best size. The page shows both in any case, and their ratio, scale efficiency.', '单元规模差别大、不想因规模小而受罚时选可变，一般先用这个。考察长期、或认为都能达到最佳规模时选不变。页面总会同时给出两者及其比值，即规模效率。')]] as [string, string][])),
    ...(three || time ? [] : ([[L('Super-efficiency', '超效率'), L('Lets efficient units score above 1, so that they can be ranked. Not for the regression on circumstances in most papers.', '让有效单元的得分可以超过 1，便于给它们排名。多数论文做影响因素回归时不用它。')], [L('Bootstrap', '自助法'), L('Shows how sure the scores are. Worth it with few units.', '显示得分有多可靠，单元较少时尤其值得做。')]] as [string, string][])),
    ...(panel && !time ? ([[L('Frontier', '前沿面'), L('One for each period: scores compare units of the same year. One for all periods: scores can be compared over the years, but progress of the best counts against earlier years.', '每个时期一个：得分只在同一年内可比。所有时期共用：不同年份也可比较，但最佳实践的进步会使早期得分偏低。')]] as [string, string][]) : []),
  ];
  return (
    <dl className="model-help">
      {rows.map(([a, b]) => (
        <div key={a}>
          <dt>{a}</dt>
          <dd>{b}</dd>
        </div>
      ))}
    </dl>
  );
}

function State({ r }: { r: Computed<unknown> }) {
  if (r.error) return <p className="error">{errText(r.error)}</p>;
  if (r.running) return <p className="muted">{L('Calculating…', '计算中……')}{r.progress !== null ? ` ${Math.round(r.progress * 100)}%` : ''}</p>;
  return null;
}
function NeedRoles({ ctx }: { ctx: Ctx }) {
  return (
    <div className="empty-view">
      <p className="muted">{ctx.p.data ? L('Choose inputs and outputs first.', '请先选择投入和产出。') : L('Import data first.', '请先导入数据。')}</p>
      <button type="button" className="btn primary" onClick={() => ctx.go('data')}>
        {L('Go to the data', '去设置数据')}
      </button>
    </div>
  );
}
const ready = (ctx: Ctx) => !!ctx.p.data && ctx.p.roles.inputs.length > 0 && ctx.p.roles.outputs.length > 0;

/** Chooses one period when there are several. */
function Periods({ list, value, onChange }: { list: string[]; value: string; onChange: (v: string) => void }) {
  if (list.length < 2) return null;
  return (
    <label className="inline-field">
      {L('Period', '时期')}
      <Select value={value} options={list.map((v) => ({ value: v, label: v }))} onChange={onChange} />
    </label>
  );
}

export function EfficiencyPage({ ctx }: { ctx: Ctx }) {
  const { p } = ctx;
  const on = ready(ctx);
  const r = useResult(p, 'efficiency', on);
  const [per, setPer] = useState('');
  const [all, setAll] = useState(false);
  if (!on) return <NeedRoles ctx={ctx} />;
  const e = r.value;
  const lang = getLang();
  const periods = e?.summary.map((s) => s.period) ?? [];
  const now = periods.includes(per) ? per : (periods[periods.length - 1] ?? '');
  const list = e?.results.filter((x) => x.period === now) ?? [];
  const s = e?.summary.find((x) => x.period === now);
  const table = e ? scoreTable(p, all || periods.length < 2 ? e : { ...e, results: list }, lang) : null;
  const pickUnit = (row: string[]) => (ctx.setUnit(row[0]), ctx.go('units'));
  return (
    <div className="page">
      <ModelBar ctx={ctx} />
      <State r={r} />
      {e && s && (
        <>
          <div className="query-bar">
            <h2 style={{ margin: 0 }}>{modelName(p, lang).replace(/^./, (c) => c.toUpperCase())}</h2>
            <Periods list={periods} value={now} onChange={setPer} />
          </div>
          <div className="stats">
            <div>
              <b>{num(s.mean)}</b>
              <span>{list.some((x) => x.eff === null) ? L(`mean score of ${list.filter((x) => x.eff !== null).length}`, `${list.filter((x) => x.eff !== null).length} 个单元的平均得分`) : L('mean score', '平均得分')}</span>
            </div>
            <div>
              <b>
                {s.efficient} / {s.n}
              </b>
              <span>{L('efficient', '有效单元')}</span>
            </div>
            <div>
              <b>{num(s.min)}</b>
              <span>{L('lowest', '最低')}</span>
            </div>
            <div>
              <b>{num(s.crs)}</b>
              <span>{L('technical (CRS)', '综合效率（CRS）')}</span>
            </div>
            <div>
              <b>{num(s.vrs)}</b>
              <span>{L('pure technical (VRS)', '纯技术效率（VRS）')}</span>
            </div>
            <div>
              <b>{num(s.scale)}</b>
              <span>{L('scale', '规模效率')}</span>
            </div>
          </div>
          <Notes list={e.notes} />
          <div className="figures">
            {list.length <= 80 && (
              <Figure title={L('Scores; dark: efficient', '效率得分；深色为有效')} name={`${p.name} scores ${now}`} wide>
                <G.ScoreBars list={list} />
              </Figure>
            )}
            {periods.length > 1 && (
              <Figure title={L('Mean efficiency over time', '平均效率的变化')} name={`${p.name} trend`} wide>
                <G.Trend e={e} period={p.roles.period!} />
              </Figure>
            )}
          </div>
          {periods.length > 1 && <Check checked={all} onChange={setAll} label={L('Table with all periods', '表格显示所有时期')} />}
          <TableView x={table!} onRow={pickUnit} />
          <p className="muted small">{L('Click a row to see what the unit could improve.', '点击一行查看该单元可以改进什么。')}</p>
          {periods.length > 1 && <TableView x={summaryTable(p, e, lang)} />}
          <Compare ctx={ctx} />
        </>
      )}
    </div>
  );
}

/** Would another model tell another story? */
function Compare({ ctx }: { ctx: Ctx }) {
  const { p } = ctx;
  const [on, setOn] = useState(false);
  const r = useResult(p, 'compare', on);
  const lang = getLang();
  const c = r.value;
  const many = new Set(c?.rows.map((x) => x.period)).size > 1;
  const low = c ? Math.min(...c.models.slice(1).map((m) => m.rho ?? 1)) : 1;
  return (
    <section className="compare">
      <header>
        <h3>{L('Does the model matter?', '结论是否取决于模型？')}</h3>
        <button type="button" className="link small" onClick={() => setOn(!on)}>
          {on ? L('Hide', '隐藏') : L('Compare with other models', '与其他模型比较')}
        </button>
      </header>
      {on && <State r={r} />}
      {on && c && (
        <>
          <p className="small">{low >= 0.9 ? L('The order of the units stays much the same in the other models, so conclusions about who is better do not hang on this choice.', '换用其他模型后，单元的排序基本不变，因此“谁更有效率”的结论不依赖模型的选择。') : L('The order of the units changes with the model. Say in the paper why your model suits the question, and mention what changes.', '单元的排序会随模型而变。请在文中说明为什么你的模型适合研究问题，并指出哪些结论会变。')}</p>
          <TableView
            x={{
              title: L('Models compared', '模型比较'),
              rows: [
                [L('Model', '模型'), L('Mean score', '平均得分'), L('Efficient', '有效单元数'), L('Rank correlation with yours', '与所选模型的秩相关')],
                ...c.models.map((m, i) => [`${modelName(m.p, lang)}${i ? '' : L(' (yours)', '（所选）')}`, num(m.mean), String(m.efficient), i ? num(m.rho) : '–']),
              ],
              note: L('Spearman correlation of the scores: 1 means the same order. Scores of different models cannot be compared with each other, only the order.', '得分的 Spearman 相关：1 表示排序完全相同。不同模型的得分不能直接比较，只能比较排序。'),
            }}
          />
          {c.rows[0]?.move > 0 && (
            <TableView
              x={{
                title: L('Units whose rank changes most', '排名变化最大的单元'),
                rows: [[p.roles.unit ?? L('Unit', '单元'), ...(many ? [p.roles.period!] : []), ...c.models.map((m, i) => `${i ? '' : '★ '}${m.p.options.measure === 'sbm' ? 'SBM' : m.p.options.measure === 'ddf' ? 'DDF' : m.p.options.rts === 'crs' ? 'CCR' : 'BCC'} ${{ in: L('in', '投入'), out: L('out', '产出'), non: '' }[m.p.options.orientation]} ${m.p.options.measure !== 'radial' ? m.p.options.rts.toUpperCase() : ''}`.trim())], ...c.rows.slice(0, 8).map((x) => [x.unit, ...(many ? [x.period] : []), ...x.rank.map(String)])],
                note: L(`Ranks${many ? ' within the period' : ''}; ★ your model.`, `表中为${many ? '同一时期内的' : ''}排名；★ 为所选模型。`),
              }}
            />
          )}
        </>
      )}
    </section>
  );
}

export function UnitsPage({ ctx }: { ctx: Ctx }) {
  const { p, unit, setUnit } = ctx;
  const on = ready(ctx);
  // Intervals are not needed here
  const q = useMemo(() => (p.options.bootstrap ? { ...p, options: { ...p.options, bootstrap: 0 } } : p), [p]);
  const r = useResult(q, 'efficiency', on);
  const [per, setPer] = useState('');
  const [find, setFind] = useState('');
  const [ax, setAx] = useState<[number, number]>([0, 0]);
  if (!on) return <NeedRoles ctx={ctx} />;
  const e = r.value;
  const lang = getLang();
  const periods = e?.summary.map((s) => s.period) ?? [];
  const now = periods.includes(per) ? per : (periods[periods.length - 1] ?? '');
  const list = [...(e?.results.filter((x) => x.period === now) ?? [])].sort((a, b) => (a.eff ?? 9) - (b.eff ?? 9));
  const x = list.find((q2) => q2.unit === unit) ?? list[0];
  const [ix, iy] = [Math.min(ax[0], p.roles.inputs.length - 1), Math.min(ax[1], p.roles.outputs.length - 1)];
  return (
    <div className="page">
      <ModelBar ctx={ctx} />
      <State r={r} />
      {e && x && (
        <>
          <div className="query-bar">
            <Periods list={periods} value={now} onChange={setPer} />
          </div>
          <div className="unit-cols">
            <div>
              <input className="input" placeholder={L('Find a unit', '查找单元')} value={find} onChange={(ev) => setFind(ev.target.value)} />
              <ul className="resp-list unit-list">
                {list
                  .filter((q2) => q2.unit.toLowerCase().includes(find.trim().toLowerCase()))
                  .slice(0, 400)
                  .map((q2) => (
                    <li key={q2.row}>
                      <button type="button" className={q2 === x ? 'on' : ''} onClick={() => setUnit(q2.unit)}>
                        <span>{q2.unit}</span>
                        <span className="muted small">{num(q2.eff)}</span>
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
            <div>
              <UnitCard ctx={ctx} r={x} />
              <h3>{L('Where it stands', '所处位置')}</h3>
              <div className="query-bar">
                {p.roles.inputs.length > 1 && <label className="inline-field">{L('Across', '横轴')} <Select value={String(ix)} options={p.roles.inputs.map((c, i) => ({ value: String(i), label: c }))} onChange={(v) => setAx([Number(v), iy])} /></label>}
                {p.roles.outputs.length > 1 && <label className="inline-field">{L('Up', '纵轴')} <Select value={String(iy)} options={p.roles.outputs.map((c, i) => ({ value: String(i), label: c }))} onChange={(v) => setAx([ix, Number(v)])} /></label>}
              </div>
              <div className="figures">
                <Figure title={`${p.roles.outputs[iy]} / ${p.roles.inputs[ix]}`} name={`${p.name} frontier`} wide>
                  <G.FrontierPlot list={list} p={p} input={ix} output={iy} pick={x.unit} onPick={setUnit} />
                </Figure>
              </div>
              <p className="muted small">{L('The line is the best practice for these two indicators alone; the scores use all of them, so an efficient (dark) unit may lie below it. Click a point to choose a unit.', '曲线只表示这两个指标下的最佳实践；得分使用了所有指标，所以有效（深色）单元也可能在曲线下方。点击圆点可选择单元。')}</p>
            </div>
          </div>
          <p className="muted small">{modelName(p, lang)}</p>
        </>
      )}
    </div>
  );
}

/** 122 rather than 122.00 */
const plain = (v: number) => (/\./.test(sig(v, 5)) ? sig(v, 5).replace(/0+$/, '').replace(/\.$/, '') : sig(v, 5));

function UnitCard({ ctx, r }: { ctx: Ctx; r: UnitResult }) {
  const { p, setUnit } = ctx;
  const val = (c: string) => p.data!.columns.find((x) => x.name === c)!.values[r.row] as number;
  const rows = [...p.roles.inputs.map((c, i) => ({ c, role: L('input', '投入'), t: r.score.target.x[i], s: -r.score.slack.x[i] })), ...p.roles.outputs.map((c, i) => ({ c, role: L('output', '产出'), t: r.score.target.y[i], s: r.score.slack.y[i] })), ...p.roles.bads.map((c, i) => ({ c, role: L('undesirable', '非期望'), t: r.score.target.b[i], s: -r.score.slack.b[i] }))];
  const peers = r.peers.filter((q) => q.unit !== r.unit || q.period !== r.period);
  const eff = isEfficient(r);
  const above = r.eff !== null && r.eff > 1 + 1e-6;
  const { measure, orientation } = p.options;
  // As in DEAP: the part every indicator shares, and what remains on top
  const split = p.options.measure !== 'sbm' && !eff && r.eff !== null && rows.some((x) => Math.abs(x.s) > 1e-6 * Math.max(1, Math.abs(val(x.c))));
  const pct = (d: number) => (Math.abs(d) < 0.05 ? '–' : `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(1)}%`);
  const big = eff ? null : rows.map((x) => ({ ...x, d: val(x.c) ? (x.t - val(x.c)) / val(x.c) : 0 })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d))[0];
  return (
    <>
      <h2>{r.unit}</h2>
      <div className="stats">
        <div>
          <b>{num(r.eff)}</b>
          <span>{L('score', '得分')}</span>
        </div>
        <div>
          <b>{r.rank ?? '–'}</b>
          <span>{L('rank', '排名')}</span>
        </div>
        <div>
          <b>{num(r.vrs)}</b>
          <span>{L('pure technical', '纯技术效率')}</span>
        </div>
        <div>
          <b>{num(r.scale)}</b>
          <span>{L('scale', '规模效率')}</span>
        </div>
        <div>
          <b>{rtsName(r.rts, getLang())}</b>
          <span>{L('returns to scale', '规模报酬')}</span>
        </div>
      </div>
      <p>
        {r.eff === null
          ? r.top
            ? L('This unit is efficient, but no combination of the others can match it, so it has no super-efficiency score and cannot be ranked.', '这个单元有效，但其他单元的任何组合都达不到它的水平，因此没有超效率值，无法排名。')
            : L('This unit has no score in this model.', '这个单元在当前模型下没有得分。')
          : eff
            ? L(`No other unit does better on all counts${r.used ? `; it is a reference for ${r.used} other${r.used > 1 ? 's' : ''}` : ''}. That does not mean nothing can be improved.`, `没有其他单元在所有方面都做得更好${r.used ? `；它是 ${r.used} 个单元的参考对象` : ''}。这不代表没有改进余地。`) + (!above ? '' : measure === 'radial' && orientation === 'in' ? L(` With ${num(r.eff)} it would stay efficient even if it used ${num(r.eff, 2)} times as much of every input.`, `得分 ${num(r.eff)} 表示：即使每项投入都增加到现在的 ${num(r.eff, 2)} 倍，它仍然有效。`) : measure !== 'sbm' && orientation === 'out' ? L(` With ${num(r.eff)} it would stay efficient even if its outputs fell by ${(100 - 100 / r.eff!).toFixed(1)}%.`, `得分 ${num(r.eff)} 表示：即使产出减少 ${(100 - 100 / r.eff!).toFixed(1)}%，它仍然有效。`) : L(' The further above 1, the more it could lose and still be efficient.', '得分高出 1 越多，说明它变差后仍能保持有效的余地越大。'))
            : L(`Units doing comparable work ${p.options.orientation === 'out' ? 'get more out of no more input' : p.options.orientation === 'in' ? 'get the same results with less' : 'use less and achieve more'}${big && Math.abs(big.d) > 0.0005 ? `; the largest gap is in ${big.c} (${big.d > 0 ? '+' : '−'}${Math.abs(big.d * 100).toFixed(1)}%)` : ''}.`, `情况相近的单元${p.options.orientation === 'out' ? '用不多于它的投入得到了更多产出' : p.options.orientation === 'in' ? '用更少的投入得到了同样的产出' : '投入更少、产出更多'}${big && Math.abs(big.d) > 0.0005 ? `；差距最大的是${big.c}（${big.d > 0 ? '+' : '−'}${Math.abs(big.d * 100).toFixed(1)}%）` : ''}。`)}{' '}
        {!eff && r.rts === 'increasing' && L('It is too small for its best scale.', '它的规模偏小。')}
        {!eff && r.rts === 'decreasing' && L('It is larger than its best scale.', '它的规模偏大。')}
      </p>
      {r.eff !== null && !above && (
        <TableView
          x={{
            title: L('Present values and targets', '现值与目标值'),
            rows: [[L('Indicator', '指标'), L('Role', '角色'), L('Now', '现值'), L('Target', '目标值'), L('Change', '变化'), ...(split ? [L('proportional', '其中：同比例部分'), L('slack', '松弛部分')] : [])], ...rows.map((x) => { const a = val(x.c); const k = a ? 100 / a : 0; return [x.c, x.role, plain(a), plain(x.t), pct(k * (x.t - a)), ...(split ? [pct(k * (x.t - a - x.s)), pct(k * x.s)] : [])]; })],
            note: split ? L('Proportional: the share by which all these indicators move together. Slack: what this one could improve on top of that.', '同比例部分：各指标按同一比例变动；松弛部分：该指标还能额外改进的量。') : undefined,
          }}
        />
      )}
      {peers.length > 0 && (
        <p>
          <b>{L('Learn from: ', '可以学习：')}</b>
          {peers.map((q, i) => (
            <span key={i}>
              {i > 0 && ', '}
              <button type="button" className="link" onClick={() => setUnit(q.unit)}>
                {q.unit}
                {p.options.frontier === 'pooled' && q.period ? ` (${q.period})` : ''}
              </button>{' '}
              <span className="muted small">{num(q.w, 2)}</span>
            </span>
          ))}
        </p>
      )}
    </>
  );
}

export function TimePage({ ctx }: { ctx: Ctx }) {
  const { p, apply } = ctx;
  const on = ready(ctx) && !!p.roles.period;
  const r = useResult(p, 'productivity', on);
  if (!ready(ctx)) return <NeedRoles ctx={ctx} />;
  if (!on)
    return (
      <div className="empty-view">
        <p className="muted">{L('Change over time needs panel data: give one column the role “Year or period”.', '分析随时间的变化需要面板数据：请把一列设为“年份或时期”。')}</p>
        <button type="button" className="btn" onClick={() => ctx.go('data')}>
          {L('Go to the data', '去设置数据')}
        </button>
      </div>
    );
  const m = r.value;
  return (
    <div className="page">
      <ModelBar ctx={ctx} time />
      <div className="query-bar">
        <h2 style={{ margin: 0 }}>{L(`${indexName(p)} productivity index`, `${indexName(p)} 生产率指数`)}</h2>
        {p.options.measure !== 'sbm' && (
          <span className="seg-wrap" style={{ width: 330 }}>
            <Segmented<Options['index']> value={p.options.index} options={[{ value: 'adjacent', label: L('Neighbouring periods', '相邻时期') }, { value: 'global', label: L('Global frontier', '全局前沿') }]} onChange={(index) => apply({ options: { index } }, L('Index', '指数'))} />
          </span>
        )}
      </div>
      <p className="muted small">{L('Did the units get more out of what they use? Efficiency change: catching up with the best. Technical change: the best moving ahead. The index uses constant returns to scale, as is usual.', '单元是否用同样的投入做出了更多？技术效率变化：追赶最佳实践；技术进步：最佳实践本身前移。按惯例，指数在规模报酬不变下计算。')}{p.options.measure === 'sbm' && L(' With SBM the index is measured against one global frontier over all periods.', '使用 SBM 时，指数以所有时期共同的全局前沿面为基准。')}</p>
      <State r={r} />
      {m && (
        <>
          <Notes list={m.notes} />
          <div className="figures">
            <Figure title={L('Since the first period', '累计变化')} name={`${p.name} productivity`} wide>
              <G.IndexTrend m={m} period={p.roles.period!} />
            </Figure>
            {m.byUnit.length <= 80 && (
              <Figure title={L('Mean index by unit; above 1: improvement', '各单元平均指数；大于 1 为提高')} name={`${p.name} index by unit`} wide>
                <G.IndexBars m={m} />
              </Figure>
            )}
          </div>
          {productivityTables(p, m, getLang()).map((x) => (
            <TableView key={x.title} x={x} />
          ))}
        </>
      )}
    </div>
  );
}

export function EnvPage({ ctx }: { ctx: Ctx }) {
  const { p, apply } = ctx;
  const [tab, setTab] = useState<'explain' | 'three'>('explain');
  const on = ready(ctx) && p.roles.env.length > 0;
  const a = useResult(p, 'explain', on && tab === 'explain');
  const b = useResult(p, 'three', on && tab === 'three');
  if (!ready(ctx)) return <NeedRoles ctx={ctx} />;
  if (!on)
    return (
      <div className="empty-view">
        <p className="muted">{L('Why are some units more efficient? Give one or more columns the role “Environment”, for example population density or ownership.', '为什么有些单元更有效率？请把一列或多列设为“环境变量”，例如人口密度、所有制。')}</p>
        <button type="button" className="btn" onClick={() => ctx.go('data')}>
          {L('Go to the data', '去设置数据')}
        </button>
      </div>
    );
  const lang = getLang();
  return (
    <div className="page">
      <div className="query-bar">
        <span className="seg-wrap" style={{ width: 380 }}>
          <Segmented value={tab} options={[{ value: 'explain', label: L('What goes with efficiency', '影响因素回归') }, { value: 'three', label: L('Three-stage DEA', '三阶段 DEA') }]} onChange={setTab} />
        </span>
      </div>
      <ModelBar ctx={ctx} three={tab === 'three'} />
      {tab === 'explain' ? (
        <>
          <div className="query-bar">
            <label className="inline-field">
              {L('Regression', '回归方法')}
              <Select<Options['second']> value={p.options.second} options={[{ value: 'tobit', label: L('Tobit (scores pile up at 1)', 'Tobit（得分在 1 处截尾）') }, { value: 'truncated', label: L('Truncated, with bootstrap (Simar–Wilson)', '截断回归 + 自助法（Simar–Wilson）') }, { value: 'ols', label: L('Ordinary least squares', '普通最小二乘') }]} onChange={(second) => apply({ options: { second } }, L('Regression', '回归方法'))} />
            </label>
            {!!p.roles.period && !!p.roles.unit && p.options.second !== 'truncated' && <span title={L('The same unit in several years is not new evidence every time. Without this, standard errors are usually too small.', '同一单元的多年数据并不是每年都提供全新的证据。不聚类时标准误通常偏小。')}><Check checked={p.options.cluster} onChange={(cluster) => apply({ options: { cluster } }, L('Standard errors', '标准误'))} label={L('Standard errors clustered by unit', '标准误按单元聚类')} /></span>}
          </div>
          <p className="muted small" style={{ maxWidth: 860 }}>{p.options.second === 'truncated' ? L('Uses only the scores below 1, with standard errors from 1,000 simulated samples. Reviewers in economics often ask for this one.', '只使用小于 1 的得分，标准误来自 1000 次模拟。经济学审稿人常要求用这种方法。') : p.options.second === 'tobit' ? L('Treats the many scores of exactly 1 as cut off at 1. The most common choice in applied papers.', '把恰好等于 1 的得分当作在 1 处截尾。应用类论文中最常用。') : L('Simple, but ignores that scores cannot exceed 1. Good as a check of the other two.', '简单，但忽略了得分不会超过 1。适合用来核对另外两种方法。')}</p>
          <State r={a} />
          {a.value && (
            <>
              <TableView x={explainTable(p, a.value, lang)} />
              <Notes list={a.value.notes} />
              <p className="muted small">{L('A positive coefficient means higher efficiency. A regression shows what goes together, not what causes what.', '系数为正表示效率更高。回归只说明相关，不说明因果。')}</p>
            </>
          )}
        </>
      ) : (
        <>
          <p className="muted small" style={{ maxWidth: 860 }}>{L('Units in difficult circumstances look less efficient than they are. Stage 1 measures efficiency; stage 2 splits the excess of every input into circumstances, luck and management; stage 3 puts all units into the same (least favourable) circumstances and measures again. Always input-oriented.', '处于不利环境的单元看起来比实际更无效。第一阶段测算效率；第二阶段把各投入的浪费分解为环境、运气和管理三部分；第三阶段把所有单元调整到同样（最不利）的环境后重新测算。固定为投入导向。')}</p>
          <State r={b} />
          {b.value && (
            <>
              <Notes list={b.value.notes} />
              <StageTables p={p} s={b.value} />
            </>
          )}
        </>
      )}
    </div>
  );
}

/** The table of all units can be long: one period at a time. */
function StageTables({ p, s }: { p: Ctx['p']; s: ThreeStage }) {
  const [per, setPer] = useState('');
  const tables = threeStageTables(p, s, getLang());
  const periods = [...new Set(s.after.map((x) => x.period))].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
  const now = periods.includes(per) ? per : periods[periods.length - 1];
  const long = tables[tables.length - 1];
  return (
    <>
      {tables.slice(0, -1).map((x) => (
        <TableView key={x.title} x={x} />
      ))}
      {periods.length > 1 && (
        <div className="query-bar" style={{ marginTop: 16 }}>
          <Periods list={periods} value={now} onChange={setPer} />
        </div>
      )}
      <TableView x={periods.length > 1 ? { ...long, rows: [long.rows[0], ...long.rows.slice(1).filter((r) => r[1] === now)] } : long} />
    </>
  );
}

export function ReportPage({ ctx }: { ctx: Ctx }) {
  const { p, exportFile } = ctx;
  const on = ready(ctx);
  const e = useResult(p, 'efficiency', on);
  const m = useResult(p, 'productivity', on && !!p.roles.period);
  const x = useResult(p, 'explain', on && p.roles.env.length > 0);
  const s = useResult(p, 'three', on && p.roles.env.length > 0);
  if (!on) return <NeedRoles ctx={ctx} />;
  const wait = e.running || m.running || x.running || s.running;
  return (
    <div className="page report-page">
      <div className="page-head">
        <h2>{L('For your paper', '用于论文')}</h2>
        <span className="spacer" />
        {(
          [
            ['docx', L('Report (Word)', '报告（Word）')],
            ['xlsx', L('All tables (Excel)', '所有表格（Excel）')],
            ['csv', L('Data with scores (CSV)', '数据和得分（CSV）')],
            ['r', L('R script', 'R 脚本')],
          ] as const
        ).map(([k, name]) => (
          <button key={k} type="button" className="btn small" onClick={() => exportFile(k)}>
            <Download size={13} /> {name}
          </button>
        ))}
      </div>
      <State r={e} />
      {e.value && !wait && <TextBlock title={L('Text with the numbers filled in', '填好数字的文字')} text={reportText(p, { e: e.value, m: m.value, x: x.value, s: s.value }, getLang())} />}
      {e.value && wait && <p className="muted">{L('Calculating…', '计算中……')}</p>}
      <p className="muted small" style={{ maxWidth: 860 }}>{L('Check that the text says what you did, and add why you chose these indicators: that is the part readers question most. The R script repeats the scores with the package Benchmarking.', '请核对文字是否符合你的实际做法，并补充为什么选择这些指标：这是读者最常质疑的部分。R 脚本用 Benchmarking 包重新计算得分。')}</p>
    </div>
  );
}
