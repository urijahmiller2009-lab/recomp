import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';
import { nav } from '../lib/router';
import { addDays, fmtLong } from '../lib/dates';

export function GearButton() {
  return <button className="icon-btn" onClick={() => nav('/settings')} aria-label="Settings"><Icon name="settings" /></button>;
}

export function TopBar({ title, sub, right }: { title: ReactNode; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="topbar">
      <div style={{ minWidth: 0 }}>{sub && <div className="small muted">{sub}</div>}<h1 className="ellip">{title}</h1></div>
      <div className="row" style={{ gap: 6 }}>{right}<GearButton /></div>
    </div>
  );
}

/** Route-based sub-tabs (pills). */
export function SubTabs({ tabs, active }: { tabs: { id: string; label: string; path: string }[]; active: string }) {
  return (
    <div className="toptabs" role="tablist">
      {tabs.map((t) => <button key={t.id} role="tab" aria-selected={t.id === active} className={t.id === active ? 'on' : ''} onClick={() => nav(t.path, true)}>{t.label}</button>)}
    </div>
  );
}

/** Date header with < > and a Today button. */
export function DateNav({ date, today, onChange, label }: { date: string; today: string; onChange: (d: string) => void; label?: string }) {
  return (
    <div className="datenav">
      <button className="icon-btn" onClick={() => onChange(addDays(date, -1))} aria-label="Previous day"><Icon name="left" /></button>
      <button className="label" onClick={() => onChange(today)}>{label ?? (date === today ? `Today, ${fmtLong(date).split(', ')[1]}` : fmtLong(date))}</button>
      <button className="icon-btn" onClick={() => onChange(addDays(date, 1))} aria-label="Next day"><Icon name="right" /></button>
      {date !== today && <button className="btn sm primary" onClick={() => onChange(today)}>Today</button>}
    </div>
  );
}

/** Horizontal swipe on an element (change day). */
export function useSwipe(onLeft: () => void, onRight: () => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: React.TouchEvent) => { const t = e.touches[0]; start.current = t.clientX > 28 ? { x: t.clientX, y: t.clientY } : null; },
    onTouchEnd: (e: React.TouchEvent) => {
      if (!start.current) return;
      const t = e.changedTouches[0]; const dx = t.clientX - start.current.x, dy = t.clientY - start.current.y;
      start.current = null;
      const tgt = e.target as HTMLElement;
      if (tgt.closest('input, textarea, .toptabs, .pill-nav')) return;
      if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 1.8) (dx < 0 ? onLeft : onRight)();
    },
  };
}

export function Collapsible({ title, children, defaultOpen = false, right }: { title: ReactNode; children: ReactNode; defaultOpen?: boolean; right?: ReactNode }) {
  return (
    <details className="card collapsible" open={defaultOpen}>
      <summary><span>{title}</span><span className="row" style={{ gap: 8 }}>{right}<span className="chev muted" style={{ display: 'inline-flex' }}><Icon name="down" /></span></span></summary>
      <div className="mt">{children}</div>
    </details>
  );
}

export function MoreMenu({ items }: { items: { label: string; icon: string; onClick: () => void }[] }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!open) return; const f = () => setOpen(false); setTimeout(() => document.addEventListener('click', f, { once: true })); return () => document.removeEventListener('click', f); }, [open]);
  return (
    <div style={{ position: 'relative' }}>
      <button className="icon-btn" onClick={() => setOpen(!open)} aria-label="More"><Icon name="more" /></button>
      {open && <div className="menu">{items.map((i) => <button key={i.label} onClick={i.onClick}><Icon name={i.icon} size={20} />{i.label}</button>)}</div>}
    </div>
  );
}

export function Confetti({ show }: { show: boolean }) {
  if (!show) return null;
  const colors = ['#FF8A3D', '#5AA9FF', '#F2C14E', '#7FD29B', '#E8EAED'];
  return <div className="confetti" aria-hidden>{Array.from({ length: 50 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, background: colors[i % 5], animationDelay: `${(i % 10) * 0.06}s` }} />)}</div>;
}
