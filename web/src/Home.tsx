// Start page: projects on this computer, open a data file or project, example.
import { useEffect, useRef, useState } from 'react';
import { FolderOpen, Plus, FileUp, Sparkles, MoreHorizontal, BookOpen, Languages } from 'lucide-react';
import { api, fileBase64, type ProjectInfo } from './api.ts';
import { t, errText, getLang, setLang, useLang, L, fmtDate } from './i18n.ts';
import { Confirm, Menu, toast } from './ui.tsx';
import { AIDialog, Logo } from './dialogs.tsx';

export function Home({ onOpen }: { onOpen: (id: string) => void }) {
  useLang();
  const [list, setList] = useState<ProjectInfo[] | null>(null);
  const [dialog, setDialog] = useState<null | 'ai' | { del: ProjectInfo }>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const refresh = () => api.list().then(setList, (e) => toast(errText(e), 'error'));
  useEffect(() => {
    void refresh();
  }, []);

  const create = () => api.create({ lang: getLang() }).then((r) => onOpen(r.id), (e) => toast(errText(e), 'error'));
  const importFile = async (f: File) => {
    try {
      onOpen((await api.importProject({ data: await fileBase64(f) })).id);
    } catch (e) {
      toast(errText(e), 'error');
    }
  };


  return (
    <div
      className="home"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const f = e.dataTransfer.files[0];
        if (f) void importFile(f);
      }}
    >
      <header className="home-top">
        <Logo />
        <span className="spacer" />
        <button type="button" className="btn ghost" onClick={() => setDialog('ai')}>
          <Sparkles size={14} /> {L('Connect AI', '连接 AI')}
        </button>
        <button type="button" className="btn ghost" title={L('Language', '语言')} onClick={() => setLang(getLang() === 'zh' ? 'en' : 'zh')}>
          <Languages size={14} /> {getLang() === 'zh' ? 'English' : '中文'}
        </button>
      </header>
      <main className="home-main">
        <div className="home-intro">
          <h1>{L('Who does most with what they have?', '谁用同样的投入做得最好？')}</h1>
          <p className="muted">{L('Data envelopment analysis (DEA) compares firms, banks, provinces or schools by what they use and what they achieve: scores, targets, productivity over time, and the reasons behind them.', '数据包络分析（DEA）按投入和产出比较企业、银行、省份或学校：给出效率得分、改进目标、生产率变化和背后的原因。')}</p>
          <div className="home-actions">
            <button type="button" className="btn primary" onClick={create}>
              <Plus size={14} /> {L('New project', '新建项目')}
            </button>
            <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
              <FileUp size={14} /> {L('Open a project file', '打开项目文件')}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() =>
                api.example(getLang()).then(
                  (r) => onOpen(r.id),
                  (e) => toast(errText(e), 'error'),
                )
              }
            >
              <BookOpen size={14} /> {L('Try the example', '试试示例')}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".effismith"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void importFile(f);
              }}
            />
          </div>
          <p className="muted small">{L('Your data: one row per unit, or per unit and year, as Excel, CSV or SPSS.', '数据格式：每行一个单元，或每行一个单元的一年数据；支持 Excel、CSV、SPSS。')}</p>
        </div>
        <section className="home-list">
          <h2>{L('Projects', '项目')}</h2>
          {list === null ? (
            <p className="muted">{L('Loading…', '载入中…')}</p>
          ) : list.length === 0 ? (
            <p className="muted empty">{L('No projects yet. Start one, or try the example.', '还没有项目。新建一个，或试试示例。')}</p>
          ) : (
            <ul className="project-cards">
              {list.map((p) => (
                <li key={p.id} className="project-card">
                  <button type="button" className="project-open" onClick={() => onOpen(p.id)}>
                    <span className="project-name">{p.name}</span>
                    <span className="project-meta">
{p.rows ? L(`${p.rows} rows`, `${p.rows} 行`) : L('no data yet', '还没有数据')}{p.inputs ? L(` · ${p.inputs} inputs, ${p.outputs} outputs`, ` · ${p.inputs} 个投入，${p.outputs} 个产出`) : ''}{p.periods ? L(' · panel', ' · 面板数据') : ''}
                    </span>
                    <span className="project-date">
                      {fmtDate(p.modified, true)}
                    </span>
                  </button>
                  <Menu
                    align="right"
                    trigger={(open) => (
                      <button type="button" className="icon-btn" aria-label={L('More', '更多')} title={L('More', '更多')} onClick={open}>
                        <MoreHorizontal size={15} />
                      </button>
                    )}
                    items={[
                      { label: L('Duplicate', '复制'), run: () => api.duplicate(p.id, getLang()).then(refresh, (e) => toast(errText(e), 'error')) },
                      { label: t('delete'), danger: true, run: () => setDialog({ del: p }) },
                    ]}
                  />
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="link small data-folder" onClick={() => api.openDataFolder()}>
            <FolderOpen size={12} /> {L('Open the projects folder', '打开项目文件夹')}
          </button>
        </section>
      </main>
      {dialog === 'ai' && <AIDialog onClose={() => setDialog(null)} />}
      {dialog && typeof dialog === 'object' && 'del' in dialog && (
        <Confirm
          title={L(`Delete “${dialog.del.name}”?`, `删除“${dialog.del.name}”？`)}
          body={L('The project moves to the .trash folder inside the projects folder, where it can be recovered.', '项目会移到项目文件夹里的 .trash 文件夹，可以找回。')}
          danger
          onClose={() => setDialog(null)}
          onConfirm={() => api.remove(dialog.del.id).then(refresh, (e) => toast(errText(e), 'error'))}
        />
      )}
    </div>
  );
}

