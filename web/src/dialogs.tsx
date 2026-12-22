// Connect an AI assistant (MCP), logo, saved-file toast, copy block.
import { useEffect, useState } from 'react';
import { Copy } from 'lucide-react';
import { api, type Info, type Saved } from './api.ts';
import { t, errText } from './i18n.ts';
import { Modal, toast } from './ui.tsx';

export function Logo({ small }: { small?: boolean }) {
  return (
    <span className={`logo${small ? ' small' : ''}`}>
      <svg width={small ? 18 : 22} height={small ? 18 : 22} viewBox="0 0 32 32" aria-hidden>
        <rect x="1" y="1" width="30" height="30" rx="7" fill="#0f5f59" />
        <path d="M8 24 C9 15 14 10 25 8.5" fill="none" stroke="#e7f4f2" strokeWidth="2" strokeLinecap="round" />
        <circle cx="9.5" cy="17.5" r="2.3" fill="#f3c44f" />
        <circle cx="15" cy="11.6" r="2.3" fill="#f3c44f" />
        <circle cx="16.5" cy="20" r="1.9" fill="#a9d3ce" />
        <circle cx="22" cy="15.5" r="1.9" fill="#a9d3ce" />
        <circle cx="23" cy="23" r="1.9" fill="#a9d3ce" />
      </svg>
      {!small && <span className="logo-text">Effismith</span>}
    </span>
  );
}

export function savedToast(r: Saved) {
  toast(t('savedTo', { name: r.name }), 'info', { label: t('showInFolder'), run: () => void api.reveal(r.path) });
}

export function CopyBlock({ text }: { text: string }) {
  const copy = () => {
    const done = () => toast(t('copied'));
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => toast(t('copyFailed'), 'error'));
    else toast(t('copyFailed'), 'error');
  };
  return (
    <div className="code">
      <pre>{text}</pre>
      <button type="button" className="icon-btn" title={t('copy')} aria-label={t('copy')} onClick={copy}>
        <Copy size={13} />
      </button>
    </div>
  );
}

export function AIDialog({ onClose }: { onClose: () => void }) {
  const [info, setInfo] = useState<Info | null>(null);
  useEffect(() => {
    api.info().then(setInfo, (e) => toast(errText(e), 'error'));
  }, []);
  const json = info ? JSON.stringify({ mcpServers: { effismith: { command: info.mcp.command, args: info.mcp.args, env: info.mcp.env } } }, null, 2) : '';
  const q = (s: string) => (/[\s"'\\]/.test(s) ? `"${s.replace(/(["\\])/g, '\\$1')}"` : s);
  const cli = info ? `claude mcp add effismith ${Object.entries(info.mcp.env).map(([k, v]) => `-e ${k}=${q(v)}`).join(' ')} -- ${[info.mcp.command, ...info.mcp.args].map(q).join(' ')}` : '';
  return (
    <Modal title={t('aiTitle')} onClose={onClose} width={660}>
      <p>{t('aiIntro')}</p>
      <p className="muted small">{t('aiPrivacy')}</p>
      {info && (
        <>
          <h3>{t('claudeDesktop')}</h3>
          <p className="muted small">{t('claudeDesktopHint')}</p>
          <CopyBlock text={json} />
          <h3>{t('claudeCode')}</h3>
          <CopyBlock text={cli} />
          <h3>{t('tryAsking')}</h3>
          <p className="quote">{t('aiExample1')}</p>
          <p className="quote">{t('aiExample2')}</p>
        </>
      )}
    </Modal>
  );
}

