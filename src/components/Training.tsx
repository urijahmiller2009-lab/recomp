// Under the muscle map: how recovered each area is, its sets per week, and this week against your usual.
import { useMemo, useState } from 'react';
import type { ExerciseDef, ISODate, Session } from '../types';
import { GROUPS, groupWeeks, recovered, trainingLoad } from '../lib/dash';
import { fmtShort } from '../lib/dates';
import { Bars } from './dash';
import { ProgressRing } from './ui';

export function Training({ sessions, today, custom }: { sessions: Session[]; today: ISODate; custom: ExerciseDef[] }) {
  const rec = useMemo(() => recovered(sessions, today, custom), [sessions, today, custom]);
  const [pick, setPick] = useState<string | null>(null);
  const g = GROUPS.find((x) => x.id === pick) ?? GROUPS.reduce((a, b) => (rec[b.id] < rec[a.id] ? b : a)); // starts on the most worked
  const weeks = useMemo(() => groupWeeks(sessions, g.muscles, today, custom), [sessions, g, today, custom]);
  const load = useMemo(() => trainingLoad(sessions, today), [sessions, today]);
  const max = Math.max(4, ...weeks.map((w) => w.sets)), dayMax = Math.max(4, ...load.days.map((d) => d.sets));
  const dot = Math.PI * (1 - Math.min(2, load.ratio ?? 0) / 2);
  return (
    <>
      <section className="card" data-testid="recovered">
        <div className="dash-h"><span>Recovered</span><span>Right now, estimate</span></div>
        <div className="rec-grid">{GROUPS.map((x) => (
          <button key={x.id} className={x.id === g.id ? 'on' : ''} aria-pressed={x.id === g.id} aria-label={`${x.label}, ${rec[x.id]}% recovered`} onClick={() => setPick(x.id)}>
            <ProgressRing value={rec[x.id]} goal={100} color={rec[x.id] >= 85 ? 'var(--good)' : 'var(--accent)'} size={74} stroke={6}><div className="ring-mid num"><b>{rec[x.id]}</b></div></ProgressRing>{x.label}
          </button>))}</div>
      </section>
      <section className="card" data-testid="weeks">
        <div className="dash-h"><span>{g.label}</span><span>Sets per week</span></div>
        <div className="big num" style={{ margin: '6px 0 10px' }}>{weeks.at(-1)!.sets} <small>sets so far this week</small></div>
        <div style={{ color: 'var(--teal)' }}><Bars rows={weeks.map((w, i) => ({ key: w.week, cap: i % 2 ? fmtShort(w.week) : '', v: w.sets }))} max={max} height={120} bright={(i) => i === weeks.length - 1} label={`${g.label}, sets per week: ${weeks.map((w) => `week of ${fmtShort(w.week)} ${w.sets}`).join(', ')}`} /></div>
      </section>
      <section className="card" data-testid="load">
        <div className="dash-h"><span>Training load</span><span>Last 14 days</span></div>
        <div className="row" style={{ gap: 18, marginTop: 8 }}>
          <svg width="120" height="68" viewBox="0 0 120 68" aria-hidden="true" style={{ flex: 'none' }}>
            <path d="M12 60A48 48 0 0 1 108 60" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="9" strokeLinecap="round" />
            {load.ratio != null && <circle cx={60 + 48 * Math.cos(dot)} cy={60 - 48 * Math.sin(dot)} r="7.5" fill="#fff" />}
          </svg>
          <div><div className="big num">{load.ratio == null ? load.week : load.ratio.toFixed(2)} <small>{load.ratio == null ? 'sets in 7 days' : 'x usual'}</small></div><div className="small">{load.label}</div></div>
        </div>
        <div style={{ color: 'var(--accent)', marginTop: 10 }}><Bars rows={load.days.map((d) => ({ key: d.day, cap: '', v: d.sets }))} max={dayMax} height={70} bright={(i) => i >= 7} label={`Sets per day: ${load.days.map((d) => `${fmtShort(d.day)} ${d.sets}`).join(', ')}`} /></div>
      </section>
    </>
  );
}
