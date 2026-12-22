// Plots as self-contained SVG (styles inline), so that what is on screen can be saved as it is.
import { useRef, type ReactNode } from 'react';
import { Download } from 'lucide-react';
import { api } from './api.ts';
import { errText, L } from './i18n.ts';
import { savedToast } from './dialogs.tsx';
import { Menu, toast } from './ui.tsx';

/** "Nice" values between min and max. */
export function ticks(min: number, max: number, n = 6): number[] {
  if (!(max - min > 1e-9 * Math.max(Math.abs(min), Math.abs(max)))) return [min];
  const raw = (max - min) / n;
  const e = 10 ** Math.floor(Math.log10(raw));
  const s = [1, 2, 2.5, 5, 10].map((v) => v * e).find((v) => v >= raw * 0.999)!;
  const out: number[] = [];
  for (let v = Math.ceil(min / s - 1e-9) * s; v <= max + 1e-9 * s; v += s) out.push(Math.abs(v) < s * 1e-9 ? 0 : Number(v.toPrecision(12)));
  return out;
}

const FONT = "Arial, Helvetica, 'PingFang SC', 'Microsoft YaHei', sans-serif";
const INK = '#1f2328';
export const COLORS = ['#12706a', '#c55a11', '#3b7d3b', '#8e44ad', '#b8860b', '#c0392b'];

export const tick = (v: number) => {
  const a = Math.abs(v);
  return (v < 0 ? '−' : '') + (a !== 0 && (a >= 1e6 || a < 1e-4) ? a.toExponential(1) : String(Number(a.toPrecision(5))));
};

export async function svgPng(svg: SVGSVGElement, scale = 3): Promise<{ data: string; w: number; h: number }> {
  const [, , w, h] = svg.getAttribute('viewBox')!.split(' ').map(Number);
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText(svg));
  await img.decode();
  const c = document.createElement('canvas');
  c.width = w * scale;
  c.height = h * scale;
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return { data: c.toDataURL('image/png').split(',')[1], w, h };
}
export function svgText(svg: SVGSVGElement): string {
  const [, , w, h] = svg.getAttribute('viewBox')!.split(' ');
  const c = svg.cloneNode(true) as SVGSVGElement;
  c.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  c.setAttribute('width', w);
  c.setAttribute('height', h);
  c.removeAttribute('class');
  c.removeAttribute('style');
  return c.outerHTML;
}

/** Frame with a title and a save menu around one plot. */
export function Figure({ title, name, children, wide }: { title: string; name: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const save = async (kind: 'png' | 'svg') => {
    const svg = ref.current?.querySelector('svg.plot') as SVGSVGElement | null;
    if (!svg) return;
    try {
      savedToast(await api.saveImage(kind === 'svg' ? { fileName: name, svg: svgText(svg) } : { fileName: name, png: (await svgPng(svg)).data }));
    } catch (e) {
      toast(errText(e), 'error');
    }
  };
  return (
    <figure className={`figure${wide ? ' wide' : ''}`} ref={ref} data-title={title}>
      <figcaption>
        <span>{title}</span>
        <Menu
          align="right"
          trigger={(open) => (
            <button type="button" className="icon-btn" title={L('Save the plot', '保存图')} aria-label={L('Save the plot', '保存图')} onClick={open}>
              <Download size={13} />
            </button>
          )}
          items={[
            { label: L('PNG, high resolution', 'PNG，高分辨率'), run: () => void save('png') },
            { label: L('SVG, editable', 'SVG，可编辑'), run: () => void save('svg') },
          ]}
        />
      </figcaption>
      {children}
    </figure>
  );
}

export interface Scale {
  (v: number): number;
  min: number;
  max: number;
}
export function scale(min: number, max: number, a: number, b: number): Scale {
  const f = ((v: number) => a + ((v - min) / (max - min || 1)) * (b - a)) as Scale;
  f.min = min;
  f.max = max;
  return f;
}
export function extent(v: number[], pad = 0.06): [number, number] {
  const f = v.filter(Number.isFinite);
  if (!f.length) return [0, 1];
  let a = Math.min(...f);
  let b = Math.max(...f);
  if (a === b) (a -= Math.abs(a) * 0.05 || 1), (b += Math.abs(b) * 0.05 || 1);
  const d = (b - a) * pad;
  return [a - d, b + d];
}

export interface Axis {
  label: string;
  domain: [number, number];
  /** Fixed tick positions with their labels */
  marks?: { v: number; t: string }[];
}
export function Plot({ x, y, w = 380, h = 300, children, frame = true, grid = false }: { x: Axis; y: Axis; w?: number; h?: number; children: (sx: Scale, sy: Scale) => ReactNode; frame?: boolean; grid?: boolean }) {
  const ty = y.marks ?? ticks(y.domain[0], y.domain[1], 5).map((v) => ({ v, t: tick(v) }));
  const tx = x.marks ?? ticks(x.domain[0], x.domain[1], 5).map((v) => ({ v, t: tick(v) }));
  const left = 26 + Math.max(16, ...ty.map((m) => m.t.length * 6.3));
  const sx = scale(x.domain[0], x.domain[1], left, w - 12);
  const sy = scale(y.domain[0], y.domain[1], h - 40, 10);
  return (
    <svg className="plot" viewBox={`0 0 ${w} ${h}`} fontFamily={FONT} fontSize={11}>
      <rect x={0} y={0} width={w} height={h} fill="#ffffff" />
      {grid && ty.map((m) => <line key={m.v} x1={left} x2={w - 12} y1={sy(m.v)} y2={sy(m.v)} stroke="#ebedf0" />)}
      {children(sx, sy)}
      {frame && <rect x={left} y={10} width={w - 12 - left} height={h - 50} fill="none" stroke="#9aa0a8" />}
      {tx.map((m) => (
        <g key={m.v}>
          <line x1={sx(m.v)} x2={sx(m.v)} y1={h - 40} y2={h - 36} stroke="#9aa0a8" />
          <text x={sx(m.v)} y={h - 25} textAnchor="middle" fill={INK}>
            {m.t}
          </text>
        </g>
      ))}
      {ty.map((m) => (
        <g key={m.v}>
          <line x1={left - 4} x2={left} y1={sy(m.v)} y2={sy(m.v)} stroke="#9aa0a8" />
          <text x={left - 7} y={sy(m.v) + 3.8} textAnchor="end" fill={INK}>
            {m.t}
          </text>
        </g>
      ))}
      <text x={(left + w - 12) / 2} y={h - 7} textAnchor="middle" fill={INK} fontSize={12}>
        {x.label}
      </text>
      <text transform={`translate(13 ${(h - 30) / 2}) rotate(-90)`} textAnchor="middle" fill={INK} fontSize={12}>
        {y.label}
      </text>
    </svg>
  );
}

export const poly = (pts: [number, number][]) => pts.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)} ${b.toFixed(1)}`).join('');

/** Points with an optional reference line. */
export function Scatter({ pts, x, y, line, zero, limits, w, h }: { pts: { x: number; y: number; label?: string; bad?: boolean }[]; x: Axis; y: Axis; line?: [[number, number], [number, number]]; zero?: boolean; limits?: number; w?: number; h?: number }) {
  return (
    <Plot x={x} y={y} w={w} h={h}>
      {(sx, sy) => (
        <>
          {zero && <line x1={sx(x.domain[0])} x2={sx(x.domain[1])} y1={sy(0)} y2={sy(0)} stroke="#9aa0a8" />}
          {limits !== undefined &&
            [limits, -limits].filter((v) => v > y.domain[0] && v < y.domain[1]).map((v) => <line key={v} x1={sx(x.domain[0])} x2={sx(x.domain[1])} y1={sy(v)} y2={sy(v)} stroke="#c0392b" strokeDasharray="4 3" />)}
          {line && <line x1={sx(line[0][0])} y1={sy(line[0][1])} x2={sx(line[1][0])} y2={sy(line[1][1])} stroke="#9aa0a8" strokeDasharray="5 3" />}
          {pts.map((p, i) => (
            <circle key={i} cx={sx(p.x)} cy={sy(p.y)} r={3.8} fill={p.bad ? '#c0392b' : COLORS[0]} fillOpacity={0.85} stroke="#ffffff" strokeWidth={0.7}>
              {p.label && <title>{p.label}</title>}
            </circle>
          ))}
        </>
      )}
    </Plot>
  );
}

/** Fitted lines over a factor, with confidence bands. */
export function LinePlot({ series, x, y, w, h, legend }: { series: { name: string; pts: { x: number; y: number; lo: number | null; hi: number | null }[]; discrete?: boolean }[]; x: Axis; y: Axis; w?: number; h?: number; legend?: string }) {
  return (
    <Plot x={x} y={y} w={w} h={h} grid>
      {(sx, sy) => (
        <>
          {series.map((s, i) => {
            const c = COLORS[i % COLORS.length];
            const band = s.pts.every((p) => p.lo !== null);
            const line = s.pts.map((p): [number, number] => [sx(p.x), sy(p.y)]);
            return (
              <g key={i}>
                {band && !s.discrete && <path d={`${poly(s.pts.map((p) => [sx(p.x), sy(p.hi!)]))}${poly([...s.pts].reverse().map((p) => [sx(p.x), sy(p.lo!)])).replace('M', 'L')}Z`} fill={c} fillOpacity={0.13} />}
                <path d={poly(line)} fill="none" stroke={c} strokeWidth={2} />
                {s.discrete && s.pts.map((p, j) => <g key={j}>{band && <line x1={sx(p.x)} x2={sx(p.x)} y1={sy(p.lo!)} y2={sy(p.hi!)} stroke={c} strokeWidth={1.3} />}<circle cx={sx(p.x)} cy={sy(p.y)} r={4} fill={c} /></g>)}
              </g>
            );
          })}
          {legend !== undefined && (
            <g>
              {series.map((s, i) => (
                <g key={i} transform={`translate(${sx(x.domain[0]) + 10} ${24 + i * 16})`}>
                  <line x1={0} x2={18} y1={0} y2={0} stroke={COLORS[i % COLORS.length]} strokeWidth={2.4} />
                  <text x={24} y={4} fill={INK} stroke="#ffffff" strokeWidth={3} paintOrder="stroke">
                    {s.name}
                  </text>
                </g>
              ))}
            </g>
          )}
        </>
      )}
    </Plot>
  );
}

/** Horizontal bars for many units, with an optional reference line. `base`: bars start there, to both sides, and the axis covers only what is needed. */
export function Bars({ bars, max, line, label, base, w = 520 }: { bars: { name: string; v: number; color?: string; text: string; lo?: number; hi?: number }[]; max: number; line?: number; label: string; base?: number; w?: number }) {
  const rowH = bars.length > 40 ? 14 : 18;
  const width = (s: string) => [...s].reduce((n, c) => n + (c > '\u2fff' ? 11 : 6.2), 0);
  const left = Math.min(190, 14 + Math.max(30, ...bars.map((b) => width(b.name))));
  const h = bars.length * rowH + 44;
  const [d0, d1] = base === undefined ? [0, max] : (() => { const v = [base, ...bars.map((b) => b.v)]; const [a, b] = [Math.min(...v), Math.max(...v)]; const pad = Math.max(0.005, (b - a) * 0.06); return [a - pad, b + pad]; })();
  const X = (v: number) => left + ((Math.min(v, d1) - d0) / (d1 - d0)) * (w - left - 52);
  const from = X(base ?? 0);
  const cut = (s: string) => { let t = s; while (width(t) > left - 14 && t.length > 2) t = t.slice(0, -1); return t === s ? s : `${t.slice(0, -1)}…`; };
  return (
    <svg className="plot" viewBox={`0 0 ${w} ${h}`} fontFamily={FONT} fontSize={11}>
      <rect x={0} y={0} width={w} height={h} fill="#ffffff" />
      {bars.map((b, i) => {
        const y = 8 + i * rowH;
        return (
          <g key={i}>
            <text x={left - 7} y={y + rowH / 2 + 3.5} textAnchor="end" fill={INK}>
              {cut(b.name)}
              <title>{b.name}</title>
            </text>
            <rect x={Math.min(from, X(b.v))} y={y + 2} width={Math.max(0.5, Math.abs(X(b.v) - from))} height={rowH - 4} fill={b.color ?? COLORS[0]} rx={1.5} />
            {b.lo !== undefined && b.hi !== undefined && <path d={`M${X(b.lo)} ${y + rowH / 2}H${X(b.hi)}M${X(b.lo)} ${y + 5}v${rowH - 10}M${X(b.hi)} ${y + 5}v${rowH - 10}`} stroke={INK} strokeWidth={1.1} fill="none" />}
          </g>
        );
      })}
      {line !== undefined && <line x1={X(line)} x2={X(line)} y1={4} y2={h - 34} stroke="#c0392b" strokeDasharray="4 3" />}
      {base !== undefined && <line x1={from} x2={from} y1={4} y2={h - 34} stroke="#9aa0a8" />}
      {bars.map((b, i) => (
        <text key={i} x={Math.max(from, X(b.v), b.hi !== undefined ? X(b.hi) : 0) + 5} y={8 + i * rowH + rowH / 2 + 3.5} fill={INK} stroke="#ffffff" strokeWidth={3} paintOrder="stroke">
          {b.text}
        </text>
      ))}
      <line x1={left} x2={w - 52} y1={h - 34} y2={h - 34} stroke="#9aa0a8" />
      {ticks(d0, d1, 5).map((v) => (
        <g key={v}>
          <line x1={X(v)} x2={X(v)} y1={h - 34} y2={h - 30} stroke="#9aa0a8" />
          <text x={X(v)} y={h - 19} textAnchor="middle" fill={INK}>
            {tick(v)}
          </text>
        </g>
      ))}
      <text x={(left + w - 52) / 2} y={h - 4} textAnchor="middle" fill={INK} fontSize={12}>
        {label}
      </text>
    </svg>
  );
}
