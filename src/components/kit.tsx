// Shared component library: every screen uses these so cards, buttons and headers can't drift apart.
import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
export { Ring } from './ui';
export { DateNav as DateHeader } from './nav';

export function StatusChip({ status, children, icon }: { status: 'good' | 'warn' | 'bad'; children: ReactNode; icon?: string }) {
  return <span className={`status-chip ${status}`}>{icon && <Icon name={icon} size={14} />}{children}</span>;
}

/** The one main action of a screen: full width, at the bottom, above the tab bar. */
export function PrimaryButton({ children, onClick, icon, disabled, variant = 'primary', testId }: { children: ReactNode; onClick: () => void; icon?: string; disabled?: boolean; variant?: 'primary' | 'good'; testId?: string }) {
  useEffect(() => { document.documentElement.style.setProperty('--dock-h', '72px'); return () => { document.documentElement.style.setProperty('--dock-h', '0px'); }; }, []);
  return createPortal(
    <div className="primary-dock"><button className={`btn ${variant}`} onClick={onClick} disabled={disabled} data-testid={testId}>{icon && <Icon name={icon} size={20} />}{children}</button></div>,
    document.body,
  );
}

/** A number with a label (Goal tab, Lift stats, streak page). */
export function MetricCard({ label, value, unit, sub, status, onClick, color, right, children, accent }: { label: ReactNode; value: ReactNode; unit?: string; sub?: ReactNode; status?: 'good' | 'warn' | 'bad'; onClick?: () => void; color?: string; right?: ReactNode; children?: ReactNode; accent?: boolean }) {
  const body = (
    <>
      <div className="row between"><span className="small muted b">{label}</span>{status ? <StatusChip status={status}>{status === 'good' ? 'On track' : status === 'warn' ? 'Close' : 'Needs work'}</StatusChip> : right}</div>
      <div className="metric-value mt" style={{ color, marginTop: 6 }}>{value}{unit && <span className="small muted" style={{ fontWeight: 500 }}> {unit}</span>}</div>
      {sub && <div className="small muted" style={{ marginTop: 2 }}>{sub}</div>}
      {children}
    </>
  );
  const cls = `card metric-card${accent ? ' accent' : ''}`;
  return onClick ? <button className={cls} onClick={onClick}>{body}</button> : <div className={cls}>{body}</div>;
}

/** Frame for one meal (Breakfast / Lunch / Snack / Dinner). */
export function MealCard({ id, title, kcal, protein, action, children }: { id?: string; title: string; kcal?: number; protein?: number; action?: ReactNode; children: ReactNode }) {
  return (
    <div id={id} className="card meal-card">
      <div className="row between mb">
        <h2>{title}{kcal != null && kcal > 0 && <span className="muted" style={{ fontSize: 16, fontWeight: 500 }}> - {Math.round(kcal)} cal - <span style={{ color: 'var(--protein)' }}>{Math.round(protein ?? 0)} g protein</span></span>}</h2>
        {action}
      </div>
      {children}
    </div>
  );
}

/** Frame for one exercise (logger list and history). */
export function ExerciseCard({ index, name, done, sub, onOptions, superset, children, cardRef }: { index: number; name: ReactNode; done?: boolean; sub?: ReactNode; onOptions?: () => void; superset?: boolean; children?: ReactNode; cardRef?: (el: HTMLDivElement | null) => void }) {
  return (
    <div ref={cardRef} className="card ex-card" style={{ borderLeft: superset ? '3px solid var(--type-school)' : undefined }}>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <span className={`badge-num ${done ? 'done' : ''}`}>{index + 1}</span>
        <div className="grow" style={{ minWidth: 0 }}><div className="ex-name">{name}</div>{sub && <div className="small muted">{sub}</div>}</div>
        {onOptions && <button className="icon-btn plain" onClick={onOptions} aria-label="Options"><Icon name="more" size={20} /></button>}
      </div>
      {children}
    </div>
  );
}
