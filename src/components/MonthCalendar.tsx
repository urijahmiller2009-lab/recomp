// The Calendar tab on Lift: a month of workouts. Tap a day to see what you did, or what is planned.
import { useMemo, useState } from 'react';
import { dayTypeColor } from '../lib/colors';
import { dayTitle, dayWord, monthCount, trains, worked } from '../lib/dash';
import { fmtLong, fromISO, monthGrid, MONTHS_LONG } from '../lib/dates';
import { usePlans } from '../lib/hooks';
import { nav } from '../lib/router';
import type { Ctx, DayPlan } from '../lib/schedule';
import { sessionTotals } from '../lib/setpad';
import type { Session } from '../types';
import { Icon } from './Icon';
import { ProgressRing } from './ui';

export function MonthCalendar({ ctx, date, onDate }: { ctx: Ctx; date: string; onDate: (d: string) => void }) {
  const [at, setAt] = useState(date.slice(0, 7));
  const [from, setFrom] = useState(date); if (from !== date) { setFrom(date); setAt(date.slice(0, 7)); } // follow the day picker
  const [y, m] = at.split('-').map(Number), grid = useMemo(() => monthGrid(y, m - 1), [at]);
  const plans = usePlans(ctx, grid.includes(date) ? grid : [...grid, date]);
  if (!plans) return null;
  const move = (n: number) => { const d = new Date(y, m - 1 + n, 1, 12); setAt(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); };
  const { done, left } = monthCount(grid.map((d) => plans[d]), at, ctx.today), name = MONTHS_LONG[m - 1];
  return (
    <div className="dash big-grid calendar" data-testid="calendar">
      <section className="card g-navy a-month" style={{ padding: 10 }}>
        <div className="row between mb"><button className="icon-btn plain" aria-label="Previous month" onClick={() => move(-1)}><Icon name="left" /></button><h2>{name} {y}</h2><button className="icon-btn plain" aria-label="Next month" onClick={() => move(1)}><Icon name="right" /></button></div>
        <div className="month num">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((x) => <div key={x} className="dow">{x}</div>)}
          {grid.map((d) => { const p = plans[d], w = dayWord(p), ok = worked(p); return (
            <button key={d} className={`${ok ? 'done' : w ? '' : 'none'} ${d.startsWith(at) ? '' : 'out'} ${d === date ? 'sel' : ''} ${d === ctx.today ? 'today' : ''}`} aria-pressed={d === date} aria-label={`${fmtLong(d)}: ${dayTitle(p)}${ok ? ', done' : ''}`} onClick={() => onDate(d)}>
              <span className="top"><span className="n">{fromISO(d).getDate()}</span>{ok && <Icon name="check" size={13} stroke={3} />}</span>
              <span className="kind"><span className="dot" style={{ background: dayTypeColor(p) }} /><span className="ellip">{w}</span></span>
            </button>); })}
        </div>
      </section>
      <section className="card g-ice row between" data-testid="month-count">
        <div><div className="dash-h"><span>{name}</span></div><div className="big num">{done} <small>workout{done === 1 ? '' : 's'} done</small></div><div className="small muted">{left ? `${left} more to go` : 'None left to do'}</div></div>
        <ProgressRing value={done} goal={done + left} color="#07496B" size={84} stroke={9}><div className="ring-mid num"><b style={{ fontSize: 18 }}>{done}/{done + left}</b></div></ProgressRing>
      </section>
      <Day p={plans[date]} />
    </div>
  );
}

function Day({ p }: { p: DayPlan }) {
  const logged = p.sessions.filter((s) => s.kind === 'cardio' || s.exercises.some((e) => e.sets.some((x) => x.done)));
  return (
    <section className="card g-deep cal-day" data-testid="cal-day">
      <div className="small muted">{fmtLong(p.date)}</div>
      {logged.map((s) => <Logged key={s.id} s={s} />)}
      {!logged.length && <><div className="big" style={{ fontSize: 25, margin: '4px 0' }}>{dayTitle(p)}</div><div className="small muted">{trains(p) ? 'Nothing logged.' : p.practiceNote ?? 'No workout on this day.'}</div>
        <button className="btn block mt" onClick={() => nav(`/lift?date=${p.date}`)}>Open this day</button></>}
    </section>
  );
}

function Logged({ s }: { s: Session }) {
  const t = sessionTotals(s), mins = s.cardio?.minutes ?? (s.startedAt && s.finishedAt ? Math.max(1, Math.round((s.finishedAt - s.startedAt) / 60000)) : null);
  const cell = (v: string | number, l: string) => <div><b>{v}</b><span>{l}</span></div>;
  return (
    <div className="mb">
      <div className="big" style={{ fontSize: 25, margin: '4px 0' }}>{s.name}</div>
      <div className="stats num">{mins != null && cell(mins, 'min')}{t.sets > 0 && <>{cell(t.sets, 'sets')}{cell(t.volume.toLocaleString('en-US'), 'lb lifted')}</>}{s.cardio?.avgHr ? cell(s.cardio.avgHr, 'avg bpm') : null}</div>
      {t.sets > 0 && <table className="num mt"><thead><tr><th>Exercise</th><th>Sets</th><th>Best set</th></tr></thead><tbody>
        {s.exercises.map((e, i) => { const d = e.sets.filter((x) => x.done), top = [...d].sort((a, b) => b.w - a.w || b.r - a.r)[0]; return top && <tr key={i}><td>{e.name}</td><td>{d.length}</td><td style={{ whiteSpace: 'nowrap' }}>{top.w} x {top.r}</td></tr>; })}
      </tbody></table>}
      {s.id != null && <button className="btn block mt" onClick={() => nav(`/lift/session/${s.id}`)}>{s.kind === 'cardio' ? 'Open' : 'Edit sets'}</button>}
    </div>
  );
}
