// Lift: TeamBuildr-style. Today's workout right on the screen (log sets), this week, recent workouts.
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { Route } from '../lib/router';
import { nav } from '../lib/router';
import { Icon } from '../components/Icon';
import { Empty } from '../components/ui';
import { TopBar, DateNav, useSwipe } from '../components/nav';
import { useToday, useCtx, usePlans, act } from '../lib/hooks';
import { weekDates, fmtShort, DOW_SHORT, addDays, dow } from '../lib/dates';
import type { DayPlan, Ctx } from '../lib/schedule';
import { SPLIT_BASE } from '../data/exercises';
import { buildDraft } from '../lib/lift';
import { LoggerScreen } from './LiftLogger';
import { CustomStartScreen, CardioScreen, MaxesScreen, HistoryScreen, ExerciseHistoryScreen, TemplatesScreen } from './LiftMisc';
import { EventsScreen } from './LiftEvents';
import { Workout } from './Workout';
import type { Session } from '../types';
import { dayTypeColor } from '../lib/colors';

export function LiftRouter({ route }: { route: Route }) {
  const p = route.parts;
  switch (p[1]) {
    case 'session': return <LoggerScreen id={+p[2]} />;
    case 'custom': return <CustomStartScreen date={route.q.get('date') ?? undefined} />;
    case 'cardio': return <CardioScreen date={route.q.get('date') ?? undefined} />;
    case 'maxes': return <MaxesScreen />;
    case 'history': return p[2] ? <ExerciseHistoryScreen exId={decodeURIComponent(p[2])} /> : <HistoryScreen />;
    case 'templates': return <TemplatesScreen />;
    case 'events': return <EventsScreen />;
    default: return <LiftHome date={route.q.get('date') ?? undefined} />;
  }
}

export const slotColor = dayTypeColor;
function dayTitle(p: DayPlan): string {
  if (p.restDay) return 'Rest day';
  if ((p.slot === 'upper' || p.slot === 'lower') && p.splitDay) return SPLIT_BASE[p.splitDay].name;
  if (p.slot === 'school') return 'School lift';
  if (p.cardio) return `Cardio: ${p.cardio.name}`;
  if (p.events.length) return p.events[0].title;
  return p.practice ? 'Practice' : 'Rest day';
}

function LiftHome({ date }: { date?: string }) {
  const today = useToday();
  const d = date ?? today;
  const ctx = useCtx(today);
  const week = weekDates(d);
  const plans = usePlans(ctx, week.includes(d) ? week : [...week, d]);
  const setDate = (x: string) => nav(x === today ? '/lift' : `/lift?date=${x}`, true);
  const swipe = useSwipe(() => setDate(addDays(d, 1)), () => setDate(addDays(d, -1)));
  if (!ctx || !plans) return <TopBar title="Lift" />;
  const p = plans[d];
  const recent = ctx.sessions.filter((s) => s.status === 'done').sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  return (
    <div {...swipe}>
      <TopBar title="Lift" right={<button className="icon-btn" onClick={() => nav(`/lift/custom?date=${d}`)} aria-label="Log a different workout"><Icon name="plus" /></button>} />
      <DateNav date={d} today={today} onChange={setDate} />
      {p.isLift && !p.restDay && p.status !== 'replaced' ? <LiftDay ctx={ctx} p={p} /> : p.cardio && !p.restDay ? <CardioDay p={p} /> : <RestDay ctx={ctx} p={p} />}
      {p.sessions.filter((s) => s.kind === 'custom' || s.relation === 'extra').map((s) => (
        <button key={s.id} className="row-item card-row" onClick={() => nav(`/lift/session/${s.id}`)}><div className="grow"><div>{s.name}</div><div className="sub">{s.exercises.length} exercises</div></div><Icon name="right" size={18} /></button>
      ))}
      <section className="group">
        <div className="group-h"><span>This week</span></div>
        <div className="group-body">
          {week.map((x) => { const q = plans[x]; const done = q.status === 'done' || q.status === 'replaced'; return (
            <button key={x} className={`row-item ${x === d ? 'sel' : ''}`} onClick={() => setDate(x)}>
              <span className="dot" style={{ background: dayTypeColor(q), width: 9, height: 9 }} />
              <div className="grow"><span className="sub" style={{ display: 'inline-block', width: 40 }}>{DOW_SHORT[dow(x)]}</span>{dayTitle(q)}</div>
              {done && <span style={{ color: 'var(--good)' }}><Icon name="check" size={18} stroke={3} /></span>}
            </button>); })}
        </div>
      </section>
      <section className="group">
        <div className="group-h"><span>Recent workouts</span><button className="text-btn" onClick={() => nav('/lift/history')}>All</button></div>
        <div className="group-body">
          {recent.map((s) => <button key={s.id} className="row-item" onClick={() => nav(`/lift/session/${s.id}`)}><div className="grow"><div>{s.name}</div><div className="sub">{fmtShort(s.date)}{s.kind === 'cardio' ? `, ${s.cardio?.minutes} min` : `, ${s.exercises.length} exercises`}</div></div><Icon name="right" size={18} /></button>)}
          {!recent.length && <Empty>No workouts logged yet.</Empty>}
        </div>
      </section>
    </div>
  );
}

function LiftDay({ ctx, p }: { ctx: Ctx; p: DayPlan }) {
  const existing = p.sessions.find((s) => (s.kind === 'split' || s.kind === 'school') && s.relation !== 'extra');
  const [draft, setDraft] = useState<Session | null>(null);
  useEffect(() => { let on = true; setDraft(null); if (!existing) buildDraft(ctx, p.date, p.slot, p.splitDay).then((x) => on && setDraft(x)); return () => { on = false; }; }, [p.date, p.slot, p.splitDay, !!existing]);
  const s = existing ?? draft;
  if (!s) return <div className="card muted">Loading workout...</div>;
  const title = p.splitDay && (p.slot === 'upper' || p.slot === 'lower') ? SPLIT_BASE[p.splitDay].title : s.name;
  return <Workout key={p.date} initial={s} title={title} />;
}

function CardioDay({ p }: { p: DayPlan }) {
  const c = p.cardio!;
  const done = p.sessions.find((s) => s.kind === 'cardio' && s.status === 'done');
  return (
    <div className="card">
      <div className="row between"><h2>{c.name}</h2>{done && <span style={{ color: 'var(--good)' }}><Icon name="check" size={20} stroke={3} /></span>}</div>
      <div className="sub mt">{c.minutes} min, {c.machine}</div>
      <div className="mt small" style={{ lineHeight: 1.5 }}>{c.settings}</div>
      {done ? <div className="sub mt">Logged: {done.cardio?.minutes} min{done.cardio?.whoopKcal || done.cardio?.machineKcal ? `, ${done.cardio?.whoopKcal ?? done.cardio?.machineKcal} cal` : ''}</div>
        : <button className="btn primary block mt" onClick={() => nav(`/lift/cardio?date=${p.date}`)}>Log cardio</button>}
    </div>
  );
}

function RestDay({ ctx, p }: { ctx: Ctx; p: DayPlan }) {
  const check = useLiveQuery(() => db.dayChecks.get(p.date), [p.date]);
  const done = p.practice ? !!check?.practiceDone : !!check?.restDone;
  return (
    <div className="card">
      <h2>{dayTitle(p)}</h2>
      {p.practiceNote && <div className="sub mt">{p.practiceNote}</div>}
      {p.date <= ctx.today && <button className={`btn block mt ${done ? 'good' : ''}`} onClick={() => act(done ? 'Unchecked' : p.practice ? 'Practice checked off' : 'Rest day checked off', () => db.dayChecks.put({ ...(check ?? { date: p.date }), date: p.date, ...(p.practice ? { practiceDone: !done } : { restDone: !done }) }))}>
        <Icon name="check" size={18} />{done ? 'Done' : p.practice ? 'Check off practice' : 'Check off rest day'}</button>}
      <button className="btn ghost block mt" onClick={() => nav(`/lift/custom?date=${p.date}`)}>Log a workout anyway</button>
    </div>
  );
}
