// Tables, warnings and copy buttons shared by the result pages.
import { AlertTriangle, Copy, Info } from 'lucide-react';
import type { Note } from '../../core/analysis.ts';
import type { Table } from '../../core/report.ts';
import { L, t } from './i18n.ts';
import { toast } from './ui.tsx';

export const copyText = (s: string) =>
  navigator.clipboard?.writeText(s).then(
    () => toast(t('copied')),
    () => toast(t('copyFailed'), 'error'),
  );

export function TableView({ x, cls, onRow }: { x: Table; cls?: (row: string[], j: number) => string; onRow?: (row: string[]) => void }) {
  // Tab-separated, so it pastes into Word and Excel as a table
  const tsv = [x.title, ...x.rows.map((r) => r.join('\t'))].join('\n');
  const nums = x.rows[0].map((_, j) => j > 0 && x.rows.slice(1).filter((r) => r[j]).every((r) => /^[−+<>.\d[\s–]/.test(r[j])));
  return (
    <section className="result-table">
      <header>
        <h3>{x.title}</h3>
        <button type="button" className="icon-btn" title={L('Copy the table', '复制表格')} aria-label={L('Copy the table', '复制表格')} onClick={() => copyText(tsv)}>
          <Copy size={13} />
        </button>
      </header>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              {x.rows[0].map((c, j) => (
                <th key={j} className={nums[j] ? 'num' : ''}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {x.rows.slice(1).map((r, i) => (
              <tr key={i} className={onRow ? 'pick' : ''} onClick={onRow ? () => onRow(r) : undefined}>
                {r.map((c, j) => (
                  <td key={j} className={`${nums[j] ? 'num' : ''} ${cls?.(r, j) ?? ''}`}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {x.note && <p className="muted small">{x.note}</p>}
    </section>
  );
}

/** `onRows`: show the rows of the data that a note is about. */
export function Notes({ list, onRows }: { list: Note[]; onRows?: (rows: number[]) => void }) {
  if (!list.length) return null;
  return (
    <ul className="notes">
      {list.map((n, i) => (
        <li key={i} className={n.level}>
          {n.level === 'warn' ? <AlertTriangle size={14} /> : <Info size={14} />}
          <span>
            {L(n.en, n.zh)}
            {onRows && !!n.rows?.length && (
              <>
                {' '}
                <button type="button" className="link" onClick={() => onRows(n.rows!)}>
                  {n.rows.length > 1 ? L('Show the rows', '查看这些行') : L('Show the row', '查看该行')}
                </button>
              </>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function TextBlock({ title, text }: { title: string; text: string }) {
  return (
    <section className="report-text">
      <header>
        <h3>{title}</h3>
        <button type="button" className="icon-btn" title={t('copy')} aria-label={t('copy')} onClick={() => copyText(text)}>
          <Copy size={13} />
        </button>
      </header>
      {text.split('\n\n').map((x, i) => (
        <p key={i}>{x}</p>
      ))}
    </section>
  );
}
