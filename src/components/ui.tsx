import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from './Icon';

export function Ring({ value, goal, color, size = 92, stroke = 9, label, sub }: { value: number; goal: number; color: string; size?: number; stroke?: number; label?: ReactNode; sub?: ReactNode }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const pct = goal > 0 ? Math.min(1, value / goal) : 0;
  const over = goal > 0 && value > goal * 1.08;
  return (
    <div className="ring-wrap" style={{ width: size, height: size }}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--track)" strokeWidth={stroke} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - pct)} transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ transition: 'stroke-dashoffset .4s', opacity: over ? 0.75 : 1 }} />
      </svg>
      <div className="ring-label">{label}{sub && <div className="tiny muted">{sub}</div>}</div>
    </div>
  );
}

export function Bar({ value, goal, color = 'var(--accent)', lo, hi }: { value: number; goal: number; color?: string; lo?: number; hi?: number }) {
  const pct = goal > 0 ? Math.max(0, Math.min(100, (value / goal) * 100)) : 0;
  return (
    <div className="bar" style={{ position: 'relative' }}>
      <i style={{ width: `${pct}%`, background: color }} />
      {lo != null && hi != null && goal > 0 && <span style={{ position: 'absolute', top: 0, bottom: 0, left: `${(lo / goal) * 100}%`, width: `${((hi - lo) / goal) * 100}%`, borderLeft: '1px dashed #9AA3AE66', borderRight: '1px dashed #9AA3AE66' }} />}
    </div>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      // Enter saves: press the sheet's main button (not inside a textarea, not when a button has focus)
      if (e.key === 'Enter' && !e.shiftKey) {
        const el = e.target as HTMLElement;
        if (el.tagName === 'TEXTAREA' || (el.tagName === 'BUTTON' && el.closest('.sheet')) || el.closest('form')) return;
        const btn = [...document.querySelectorAll<HTMLButtonElement>('.sheet .btn.primary')].pop();
        if (btn && !btn.disabled) { e.preventDefault(); btn.click(); }
      }
    };
    addEventListener('keydown', key);
    return () => { document.body.style.overflow = prev; removeEventListener('keydown', key); };
  }, [open]);
  if (!open) return null;
  return (
    <div className="sheet-back" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog">
        <div className="sheet-grip" />
        {title && <div className="row between mb"><h2>{title}</h2><button className="icon-btn plain" onClick={onClose} aria-label="Close"><Icon name="x" /></button></div>}
        {children}
      </div>
    </div>
  );
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return <div className="seg">{options.map((o) => <button key={o.v} className={o.v === value ? 'on' : ''} onClick={() => onChange(o.v)}>{o.label}</button>)}</div>;
}

/** Plain SVG ring. The arc glides to its new length when the value changes. */
export function ProgressRing({ value, goal, color, size, stroke, children }: { value: number; goal: number; color: string; size: number; stroke: number; children?: ReactNode }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const share = goal > 0 ? Math.min(1, Math.max(0, value / goal)) : 0;
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--track)" strokeWidth={stroke} fill="none" />
        {/* a zero-length arc would still draw its round cap, so it fades out at 0 */}
        <circle className="arc" cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - share)} opacity={share > 0 ? 1 : 0} />
      </svg>
      {children}
    </div>
  );
}

export function NumInput({ value, onChange, step = 1, placeholder, className = '', inputMode = 'decimal', ...rest }: { value: number | '' | undefined; onChange: (v: number | '') => void; step?: number; placeholder?: string; className?: string; inputMode?: 'decimal' | 'numeric'; [k: string]: any }) {
  const [txt, setTxt] = useState(value === undefined || value === '' ? '' : String(value));
  useEffect(() => { const s = value === undefined || value === '' ? '' : String(value); if (parseFloat(txt) !== value) setTxt(s); }, [value]);
  return <input className={`input num ${className}`} inputMode={inputMode} placeholder={placeholder} value={txt} step={step}
    onFocus={(e) => e.target.select()}
    onChange={(e) => { const t = e.target.value.replace(',', '.'); setTxt(t); if (t === '') onChange(''); else if (!isNaN(+t)) onChange(+t); }} {...rest} />;
}

export function Stepper({ value, onChange, min = 1, max = 5, labels }: { value?: number; onChange: (v: number) => void; min?: number; max?: number; labels?: [string, string] }) {
  const xs = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  return (
    <div>
      <div className="row" style={{ gap: 6 }}>{xs.map((x) => <button key={x} className={`btn sm grow ${value === x ? 'primary' : ''}`} onClick={() => onChange(x)}>{x}</button>)}</div>
      {labels && <div className="row between tiny muted mt" style={{ marginTop: 4 }}><span>{labels[0]}</span><span>{labels[1]}</span></div>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) { return <div className="muted small center" style={{ padding: '18px 8px' }}>{children}</div>; }

export function SubHeader({ title, onBack, right }: { title: ReactNode; onBack?: () => void; right?: ReactNode }) {
  return (
    <div className="header">
      <div className="row" style={{ minWidth: 0 }}>
        <button className="icon-btn plain" onClick={onBack ?? (() => history.back())} aria-label="Back"><Icon name="left" /></button>
        <h2 className="ellip">{title}</h2>
      </div>
      {right}
    </div>
  );
}

/** Minimal SVG line chart with optional band and second series. */
export function LineChart({ data, height = 150, color = 'var(--accent)', band, unit = '', series2, yFmt }: {
  data: { x: string; y: number }[]; height?: number; color?: string; band?: [number, number]; unit?: string;
  series2?: { data: { x: string; y: number }[]; color: string }; yFmt?: (n: number) => string;
}) {
  if (data.length < 1) return <Empty>No data yet</Empty>;
  const W = 340, H = height, pl = 34, pr = 8, pt = 10, pb = 20;
  const all = [...data, ...(series2?.data ?? [])];
  const xs = [...new Set(all.map((d) => d.x))].sort();
  let lo = Math.min(...all.map((d) => d.y)), hi = Math.max(...all.map((d) => d.y));
  if (band) { lo = Math.min(lo, band[0]); hi = Math.max(hi, band[1]); }
  if (hi === lo) { hi += 1; lo -= 1; }
  const padv = (hi - lo) * 0.1; lo -= padv; hi += padv;
  const X = (x: string) => pl + (xs.length === 1 ? (W - pl - pr) / 2 : (xs.indexOf(x) / (xs.length - 1)) * (W - pl - pr));
  const Y = (y: number) => pt + (1 - (y - lo) / (hi - lo)) * (H - pt - pb);
  const path = (ds: { x: string; y: number }[]) => ds.map((d, i) => `${i ? 'L' : 'M'}${X(d.x).toFixed(1)},${Y(d.y).toFixed(1)}`).join(' ');
  const f = yFmt ?? ((n: number) => (Math.abs(n) >= 100 ? n.toFixed(0) : n.toFixed(1)));
  const ticks = [lo + padv, (lo + hi) / 2, hi - padv];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: 'block' }}>
      {band && <rect x={pl} width={W - pl - pr} y={Y(band[1])} height={Math.max(0, Y(band[0]) - Y(band[1]))} fill="rgba(127,210,155,0.10)" />}
      {ticks.map((t, i) => <g key={i}><line x1={pl} x2={W - pr} y1={Y(t)} y2={Y(t)} stroke="var(--border)" /><text x={pl - 4} y={Y(t) + 4} fontSize="10" fill="var(--muted)" textAnchor="end">{f(t)}</text></g>)}
      <text x={pl} y={H - 4} fontSize="10" fill="var(--muted)">{xs[0]?.slice(5)}</text>
      <text x={W - pr} y={H - 4} fontSize="10" fill="var(--muted)" textAnchor="end">{xs[xs.length - 1]?.slice(5)}</text>
      {series2 && <path d={path(series2.data)} stroke={series2.color} strokeWidth="1.5" fill="none" opacity="0.6" />}
      <path d={path(data)} stroke={color} strokeWidth="2.2" fill="none" strokeLinejoin="round" />
      {data.map((d) => <circle key={d.x} cx={X(d.x)} cy={Y(d.y)} r="2.6" fill={color} />)}
      <title>{unit}</title>
    </svg>
  );
}

export function MacroLine({ label, value, goal, color, unit = 'g' }: { label: string; value: number; goal: number; color: string; unit?: string }) {
  return (
    <div className="col" style={{ gap: 4 }}>
      <div className="row between small"><span className="b" style={{ color }}>{label}</span><span className="num muted">{Math.round(value)} / {Math.round(goal)} {unit}</span></div>
      <Bar value={value} goal={goal} color={color} />
    </div>
  );
}
