// The project: from the data to the report in six steps.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Undo2, Redo2, Download, Languages, Home as HomeIcon, Plug } from 'lucide-react';
import type { Change, Project } from '../../core/model.ts';
import { Boundary } from './Boundary.tsx';
import { api, fileBase64 } from './api.ts';
import { errText, getLang, L, setLang, t, useLang } from './i18n.ts';
import { Menu, toast } from './ui.tsx';
import { useProject, useProjectState, type ProjectState } from './state.ts';
import { AIDialog, Logo, savedToast } from './dialogs.tsx';
import { DataPage } from './DataPage.tsx';
import { EfficiencyPage, EnvPage, ReportPage, TimePage, UnitsPage } from './ResultPages.tsx';
import { reportFigures } from './figures.tsx';
import { run } from './compute.ts';
import { DesktopLink, ONLINE } from './online.tsx';

export type Step = 'data' | 'efficiency' | 'units' | 'time' | 'env' | 'report';

export interface Ctx {
  s: ProjectState;
  p: Project;
  apply: (c: Change, label?: string, merge?: string) => boolean;
  dialog: (d: ReactNode) => void;
  go: (s: Step) => void;
  exportFile: (kind: string) => void;
  importFile: () => void;
  /** Unit looked at in detail */
  unit: string;
  setUnit: (name: string) => void;
}

export function Workspace({ id, onClose }: { id: string; onClose: () => void }) {
  useLang();
  const { state, error } = useProjectState(id);
  if (error)
    return (
      <div className="center-msg">
        <p className="error">{error}</p>
        <button type="button" className="btn" onClick={onClose}>
          {L('All projects', '所有项目')}
        </button>
      </div>
    );
  if (!state) return <div className="center-msg muted">{L('Loading…', '载入中…')}</div>;
  return <Loaded s={state} onClose={onClose} />;
}

function Loaded({ s, onClose }: { s: ProjectState; onClose: () => void }) {
  useProject(s);
  const p = s.project;
  const [step, go] = useState<Step>(() => (p.data && p.roles.inputs.length && p.roles.outputs.length ? 'efficiency' : 'data'));
  const [dialogNode, dialog] = useState<ReactNode>(null);
  const [unit, setUnit] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    s.onExternal = () => toast(L('Updated by an AI assistant or another window', '已由 AI 助手或另一个窗口更新'));
    return () => {
      s.onExternal = undefined;
    };
  }, [s]);
  const apply = useCallback((c: Change, label = '', merge?: string) => s.apply(c, label, merge), [s]);
  const busy = useRef(false);
  const exportFile = useCallback(
    async (kind: string) => {
      if (busy.current) return toast(L('The last export is still being written.', '上一个导出还没有完成。'));
      busy.current = true;
      // Intervals and long tables can take a while: say so instead of leaving the button dead
      const slow = setTimeout(() => toast(L('Writing the file. With bootstrap intervals this can take half a minute.', '正在生成文件。含自助法区间时可能需要半分钟。')), 1200);
      try {
        let figures;
        if (kind === 'docx') {
          const e = await run(s.project, 'efficiency').result;
          const m = s.project.roles.period ? await run(s.project, 'productivity').result.catch(() => null) : null;
          figures = await reportFigures(s.project, e, m);
        }
        savedToast(await api.export(s.id, { kind, lang: getLang(), figures }));
      } catch (e) {
        toast(errText(e), 'error');
      } finally {
        clearTimeout(slow);
        busy.current = false;
      }
    },
    [s],
  );
  const importTable = async (f: File) => {
    try {
      const { columns } = await api.readTable(f.name, await fileBase64(f));
      if (!columns.length || !columns[0].values.length) return toast(L('The table is empty.', '表格是空的。'), 'error');
      // A project without a name of its own takes that of the file
      const old = s.project;
      const base = (n: string) => n.replace(/\.[^.]+$/, '');
      const own = /^(New project|新项目)( \(?\d+\)?)?$/.test(old.name) || (old.data && old.name === base(old.data.source)) ? { name: f.name.replace(/\.[^.]+$/, '').slice(0, 200) || s.project.name } : {};
      apply({ data: { source: f.name, columns }, omit: [], roles: guessRoles(columns, s.project.roles), ...own }, L('Import data', '导入数据'));
      go('data');
      if (old.data) {
        const names = new Set(columns.map((c) => c.name));
        const lost = [old.roles.unit, old.roles.period, ...old.roles.inputs, ...old.roles.outputs, ...old.roles.bads, ...old.roles.env].filter((c) => c && !names.has(c)).length;
        const gone = [lost ? L(`the roles of ${lost} columns that are not in the new file`, `${lost} 个新文件中没有的列的角色`) : '', old.omit.length ? L(`${old.omit.length} left-out rows`, `${old.omit.length} 行剔除记录`) : '', old.data.edits?.length ? L(`${old.data.edits.length} corrections`, `${old.data.edits.length} 处更正`) : ''].filter(Boolean);
        toast(gone.length ? L(`Data replaced. Gone with the old data: ${gone.join(', ')}. Undo brings everything back.`, `数据已更换。随旧数据清除：${gone.join('、')}。可以撤销。`) : L('Data replaced. The roles were kept.', '数据已更换，角色保持不变。'));
      }
    } catch (e) {
      toast(errText(e), 'error');
    }
  };
  const ctx: Ctx = useMemo(() => ({ s, p, apply, dialog, go, exportFile: (k) => void exportFile(k), importFile: () => fileRef.current?.click(), unit, setUnit }), [s, p, apply, exportFile, unit]);

  useEffect(() => {
    const cmd = (c: string) => {
      if (c === 'undo') s.undo();
      else if (c === 'redo') s.redo();
      else if (c === 'import') fileRef.current?.click();
      else if (c === 'exportResults') void exportFile('docx');
      else if (c === 'exportProject') void exportFile('project');
    };
    (window as any).__effismithEditor = cmd;
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || !(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'z') (e.preventDefault(), e.shiftKey ? s.redo() : s.undo());
      else if (k === 'y') (e.preventDefault(), s.redo());
    };
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      (window as any).__effismithEditor = undefined;
    };
  }, [s, exportFile]);

  const ok = !!p.data && p.roles.inputs.length > 0 && p.roles.outputs.length > 0;
  const steps: { id: Step; label: string; sub?: string; ok: boolean }[] = [
    { id: 'data', label: L('Data', '数据'), sub: p.data ? L(`${p.data.columns[0]?.values.length ?? 0} rows`, `${p.data.columns[0]?.values.length ?? 0} 行`) : undefined, ok },
    { id: 'efficiency', label: L('Efficiency', '效率'), ok: false },
    { id: 'units', label: L('Improvement', '改进方向'), ok: false },
    { id: 'time', label: L('Over time', '随时间变化'), ok: false },
    { id: 'env', label: L('Circumstances', '环境因素'), ok: false },
    { id: 'report', label: L('Report', '报告'), ok: false },
  ];
  return (
    <div
      className="ws"
      onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        void importTable(e.dataTransfer.files[0]);
      }}
    >
      <header className="topbar">
        <button type="button" className="icon-btn" title={L('All projects', '所有项目')} aria-label={L('All projects', '所有项目')} onClick={onClose}>
          <HomeIcon size={15} />
        </button>
        <Logo small />
        <ProjectName p={p} apply={apply} />
        <button type="button" className="icon-btn" title={`${L('Undo', '撤销')}${s.undoLabel ? ': ' + s.undoLabel : ''}`} aria-label={L('Undo', '撤销')} disabled={!s.canUndo} onClick={() => s.undo()}>
          <Undo2 size={15} />
        </button>
        <button type="button" className="icon-btn" title={L('Redo', '重做')} aria-label={L('Redo', '重做')} disabled={!s.canRedo} onClick={() => s.redo()}>
          <Redo2 size={15} />
        </button>
        <span className={`save-status ${s.status}`}>{s.status === 'saving' ? L('Saving…', '保存中…') : s.status === 'error' ? t('saveFailed') : L('Saved', '已保存')}</span>
        <span className="spacer" />
        {ONLINE ? <DesktopLink app="effismith" className="btn ghost" size={14} /> : (<button type="button" className="btn ghost" onClick={() => dialog(<AIDialog onClose={() => dialog(null)} />)}>
          <Plug size={14} /> {L('Connect AI', '连接 AI')}
        </button>)}
        <Menu
          align="right"
          trigger={(open) => (
            <button type="button" className="btn ghost" onClick={open}>
              <Download size={14} /> {L('Export', '导出')}
            </button>
          )}
          items={[
            { label: L('Report with tables and charts (Word)', '报告：文字、表格和图（Word）'), run: () => void exportFile('docx') },
            { label: L('All tables (Excel)', '所有表格（Excel）'), run: () => void exportFile('xlsx') },
            { label: L('Data with scores (CSV)', '数据和得分（CSV）'), run: () => void exportFile('csv') },
            { label: L('R script', 'R 脚本'), run: () => void exportFile('r') },
            { label: L('Project file (.effismith)', '项目文件（.effismith）'), run: () => void exportFile('project') },
          ]}
        />
        <button type="button" className="icon-btn" title={L('Language: 中文', '语言：English')} aria-label={L('Language', '语言')} onClick={() => setLang(getLang() === 'zh' ? 'en' : 'zh')}>
          <Languages size={15} />
        </button>
      </header>
      <nav className="steps" role="tablist">
        {steps.map((x, i) => (
          <button key={x.id} type="button" role="tab" aria-selected={step === x.id} className={`step${step === x.id ? ' on' : ''}${x.ok ? ' done' : ''}`} onClick={() => go(x.id)}>
            <span className="n">{i + 1}</span>
            {x.label}
            {x.sub && <span className="small">{x.sub}</span>}
          </button>
        ))}
      </nav>
      <main className="ws-main" key={step}>
        <Boundary key={step} onUndo={s.canUndo ? () => s.undo() : undefined}>
          {step === 'data' && <DataPage ctx={ctx} />}
          {step === 'efficiency' && <EfficiencyPage ctx={ctx} />}
          {step === 'units' && <UnitsPage ctx={ctx} />}
          {step === 'time' && <TimePage ctx={ctx} />}
          {step === 'env' && <EnvPage ctx={ctx} />}
          {step === 'report' && <ReportPage ctx={ctx} />}
        </Boundary>
      </main>
      <input
        ref={fileRef}
        type="file"
        accept=".csv,.tsv,.txt,.xlsx,.sav"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void importTable(f);
        }}
      />
      {dialogNode}
    </div>
  );
}

/** First guess at roles for a new table: names, years; the rest is for the user to say. */
function guessRoles(columns: { name: string; values: (string | number | null)[] }[], old: Project['roles']): Project['roles'] {
  const has = (c: string | null) => c !== null && columns.some((x) => x.name === c);
  if (old.inputs.some(has) && old.outputs.some(has)) return old;
  const text = columns.find((c) => c.values.filter((v) => typeof v === 'string').length > 0.5 * c.values.length && !/^(year|date|period|年|年份|时期)/i.test(c.name.trim()));
  const year = columns.find((c) => {
    const v = c.values.filter((x) => x !== null);
    const u = new Set(v);
    return /^(year|period|time|年|年份|时期|期)/i.test(c.name.trim()) || (u.size > 1 && u.size < v.length && u.size <= 60 && v.every((x) => typeof x === 'number' && Number.isInteger(x) && x >= 1950 && x <= 2100));
  });
  return { unit: text?.name ?? null, period: year && year !== text ? year.name : null, inputs: [], outputs: [], bads: [], env: [] };
}

function ProjectName({ p, apply }: { p: Project; apply: Ctx['apply'] }) {
  const [v, setV] = useState(p.name);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setV(p.name);
  }, [p.name, editing]);
  return (
    <input
      className="project-title"
      value={v}
      aria-label={L('Project name', '项目名称')}
      title={p.name}
      style={{ width: `calc(${Math.min(48, Math.max(10, [...v].reduce((n, ch) => n + (ch > '⿿' ? 2 : 1), 0) + 2))}ch + 12px)` }}
      onFocus={() => setEditing(true)}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => {
        setEditing(false);
        const n = v.trim();
        if (n && n !== p.name) apply({ name: n.slice(0, 200) }, L('Rename', '重命名'));
        else setV(p.name);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}
