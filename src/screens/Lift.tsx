// Lift: five tabs. Workout (log sets for the day), Week, Calendar, Muscles, History.
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { Route } from '../lib/router';
import { nav } from '../lib/router';
import { Icon } from '../components/Icon';
import { Empty, Bar, Seg } from '../components/ui';
import { ExerciseCard } from '../components/kit';
import { cardioBlocks, fmtSec, fmtClock } from '../lib/cardioBlocks';
import { TopBar, DateNav, useSwipe } from '../components/nav';
import { useToday, useCtx, usePlans, act } from '../lib/hooks';
import { weekDates, fmtShort, DOW_SHORT, addDays, dow } from '../lib/dates';
import type { DayPlan, Ctx } from '../lib/schedule';
import { SPLIT_BASE } from '../data/exercises';
import { dayTitle } from '../lib/dash';
import { MonthCalendar } from '../components/MonthCalendar';
import { Training } from '../components/Training';
import { buildDraft } from '../lib/lift';
import { LoggerScreen } from './LiftLogger';
import { CustomStartScreen, CardioScreen, MaxesScreen, HistoryScreen, ExerciseHistoryScreen, TemplatesScreen } from './LiftMisc';
import { EventsScreen } from './LiftEvents';
import { Workout } from './Workout';
import { BodySheet, MuscleMap, type BodyItem } from '../components/MuscleViews';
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
    default: return <LiftHome date={route.q.get('date') ?? undefined} tab={TABS.find((t) => t.v === route.q.get('tab'))?.v ?? 'workout'} />;
  }
}

type Tab = 'workout' | 'week' | 'calendar' | 'muscles' | 'history';
const TABS: { v: Tab; label: string }[] = [{ v: 'workout', label: 'Workout' }, { v: 'week', label: 'Week' }, { v: 'calendar', label: 'Calendar' }, { v: 'muscles', label: 'Muscles' }, { v: 'history', label: 'History' }];

export const slotColor = dayTypeColor;

function LiftHome({ date, tab }: { date?: string; tab: Tab }) {
  const today = useToday();
  const d = date ?? today;
  const ctx = useCtx(today);
  const week = weekDates(d);
  const plans = usePlans(ctx, week.includes(d) ? week : [...week, d]);
  // The day and the tab live in the address, so Back from a workout returns to the same place.
  const go = (x: string, t: Tab) => { const q = [x !== today && `date=${x}`, t !== 'workout' && `tab=${t}`].filter(Boolean).join('&'); nav(q ? `/lift?${q}` : '/lift', true); };
  const setDate = (x: string) => go(x, tab);
  const [body, setBody] = useState<BodyItem[]>([]);
  const custom = useLiveQuery(() => db.customExercises.toArray(), []);
  const swipe = useSwipe(() => setDate(addDays(d, 1)), () => setDate(addDays(d, -1)));
  if (!ctx || !plans) return <TopBar title="Lift" />;
  const p = plans[d];
  const recent = ctx.sessions.filter((s) => s.status === 'done').sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  return (
    <div {...swipe}>
      <TopBar title="Lift" right={<button className="icon-btn" onClick={() => nav(`/lift/custom?date=${d}`)} aria-label="Log a different workout"><Icon name="plus" /></button>} />
      <DateNav date={d} today={today} onChange={setDate} />
      <div className="lift-tabs"><Seg value={tab} onChange={(t) => go(d, t)} options={TABS} /></div>
      {/* hidden, not removed, so a workout in progress keeps its place while you look at another tab */}
      <div hidden={tab !== 'workout'}>
      {p.isLift && !p.restDay && p.status !== 'replaced' ? <LiftDay ctx={ctx} p={p} /> : p.cardio && !p.restDay ? <CardioDay p={p} /> : <RestDay ctx={ctx} p={p} />}
      {p.sessions.filter((s) => s.kind === 'custom' || s.relation === 'extra').map((s) => (
        <button key={s.id} className="row-item card-row" onClick={() => nav(`/lift/session/${s.id}`)}><div className="grow"><div>{s.name}</div><div className="sub">{s.exercises.length} exercises</div></div><Icon name="right" size={18} /></button>
      ))}
      </div>
      {tab === 'week' && <section className="group week-list">
        <div className="group-h"><span>This week</span></div>
        <div className="group-body">
          {week.map((x) => { const q = plans[x]; const done = q.status === 'done' || q.status === 'replaced'; return (
            <button key={x} className={`row-item ${x === d ? 'sel' : ''}`} onClick={() => go(x, 'workout')}>
              <span className="dot" style={{ background: dayTypeColor(q), width: 9, height: 9 }} />
              <div className="grow"><span className="sub" style={{ display: 'inline-block', width: 40 }}>{DOW_SHORT[dow(x)]}</span>{dayTitle(q)}</div>
              {done && <span style={{ color: 'var(--good)' }}><Icon name="check" size={18} stroke={3} /></span>}
            </button>); })}
        </div>
      </section>}
      {tab === 'calendar' && <MonthCalendar ctx={ctx} date={d} onDate={setDate} />}
      {tab === 'muscles' && custom && <div className="dash big-grid training"><div className="a-map"><MuscleMap sessions={ctx.sessions} today={today} date={d} custom={custom} onPick={(m) => setBody([{ m }])} /></div><Training sessions={ctx.sessions} today={today} custom={custom} /></div>}
      {tab === 'history' && <section className="group">
        <div className="group-h"><span>Recent workouts</span><button className="text-btn" onClick={() => nav('/lift/history')}>All</button></div>
        <div className="group-body">
          {recent.map((s) => <button key={s.id} className="row-item" onClick={() => nav(`/lift/session/${s.id}`)}><div className="grow"><div>{s.name}</div><div className="sub">{fmtShort(s.date)}{s.kind === 'cardio' ? `, ${s.cardio?.minutes} min` : `, ${s.exercises.length} exercises`}</div></div><Icon name="right" size={18} /></button>)}
          {!recent.length && <Empty>No workouts logged yet.</Empty>}
        </div>
      </section>}
      <BodySheet items={body} onChange={setBody} today={today} />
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

/** Cardio laid out like a lift: numbered cards for warm-up, intervals and cool-down, each round a row to check off. */
function CardioDay({ p }: { p: DayPlan }) {
  const c = p.cardio!;
  const done = p.sessions.find((s) => s.kind === 'cardio' && s.status === 'done');
  const key = `cardioChecks:${p.date}:${c.id}`;
  const [checks, setChecks] = useState<Record<string, boolean>>(() => { try { return JSON.parse(localStorage.getItem(key) || '{}'); } catch { return {}; } });
  useEffect(() => { try { setChecks(JSON.parse(localStorage.getItem(key) || '{}')); } catch { setChecks({}); } }, [key]);
  const toggle = (k: string) => { const n = { ...checks, [k]: !checks[k] }; setChecks(n); try { localStorage.setItem(key, JSON.stringify(n)); } catch { /* private mode */ } };
  const blocks = cardioBlocks(c);
  const rows = blocks.flatMap((b, bi) => Array.from({ length: b.rounds }, (_, r) => `${bi}-${r}`));
  const doneRows = done ? rows.length : rows.filter((k) => checks[k]).length;
  const blockDone = (bi: number) => !!done || blocks[bi] && Array.from({ length: blocks[bi].rounds }, (_, r) => checks[`${bi}-${r}`]).every(Boolean);
  return (
    <div className="mid">
      <div className="card accent">
        <div className="row between"><h2 style={{ fontSize: 22 }}>{c.name}</h2>{done && <span className="chip good"><Icon name="check" size={14} />Logged</span>}</div>
        <div className="small muted mt" style={{ marginTop: 4 }}>{c.machine} | {c.minutes} min | goal ~{c.goalKcal} cal</div>
        <div className="row between small mt"><span>{doneRows} of {rows.length} done</span></div>
        <div className="mt" style={{ marginTop: 6 }}><Bar value={doneRows} goal={rows.length} color="var(--good)" /></div>
        <div className="small muted mt" style={{ lineHeight: 1.5 }}>{c.settings}</div>
      </div>
      {blocks.map((b, bi) => (
        <ExerciseCard key={bi} index={bi} name={b.rounds > 1 ? `${b.name} x ${b.rounds}` : b.name} done={blockDone(bi)}
          sub={b.rounds > 1 ? `${b.round.map((x) => `${fmtSec(x.sec)} ${x.label.toLowerCase()}`).join(' + ')}, ${fmtSec(b.totalSec)} total` : fmtSec(b.totalSec)}>
          {b.rounds > 1 && <div className="small mt" style={{ lineHeight: 1.5 }}>{b.round.map((x) => <div key={x.label}><b style={x.work ? { color: 'var(--accent)' } : undefined}>{x.label}</b> {fmtSec(x.sec)}: {x.detail}</div>)}</div>}
          {b.rounds === 1 && <div className="small mt">{b.round[0].detail}</div>}
          {Array.from({ length: b.rounds }, (_, r) => {
            const k = `${bi}-${r}`;
            return (
              <div key={k} className="row" style={{ padding: '5px 0', gap: 10 }}>
                <span className="b center" style={{ width: 30 }}>{b.rounds > 1 ? r + 1 : ''}</span>
                <div className="grow small num" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.rounds > 1 ? b.round.map((x) => `${x.label} ${fmtClock(x.sec)}`).join(' · ') : 'Mark done'}</div>
                <button className={`check ${done || checks[k] ? 'on' : ''}`} onClick={() => toggle(k)} aria-label={b.rounds > 1 ? `Round ${r + 1} done` : `${b.name} done`}><Icon name="check" size={24} stroke={2.6} /></button>
              </div>
            );
          })}
        </ExerciseCard>
      ))}
      {done ? <div className="card small">Logged: {done.cardio?.minutes} min{done.cardio?.whoopKcal || done.cardio?.machineKcal ? `, ${done.cardio?.whoopKcal ?? done.cardio?.machineKcal} cal` : ''}</div>
        : <button className={`btn block ${doneRows ? 'primary' : ''}`} onClick={() => nav(`/lift/cardio?date=${p.date}`)}>{doneRows ? 'Finish and log cardio' : 'Log cardio / pick a different one'}</button>}
    </div>
  );
}

function RestDay({ ctx, p }: { ctx: Ctx; p: DayPlan }) {
  const check = useLiveQuery(() => db.dayChecks.get(p.date), [p.date]);
  const done = p.practice ? !!check?.practiceDone : !!check?.restDone;
  return (
    <div className="card mid">
      <h2>{dayTitle(p)}</h2>
      {p.practiceNote && <div className="sub mt">{p.practiceNote}</div>}
      {p.date <= ctx.today && <button className={`btn block mt ${done ? 'good' : ''}`} onClick={() => act(done ? 'Unchecked' : p.practice ? 'Practice checked off' : 'Rest day checked off', () => db.dayChecks.put({ ...(check ?? { date: p.date }), date: p.date, ...(p.practice ? { practiceDone: !done } : { restDone: !done }) }))}>
        <Icon name="check" size={18} />{done ? 'Done' : p.practice ? 'Check off practice' : 'Check off rest day'}</button>}
      <button className="btn ghost block mt" onClick={() => nav(`/lift/custom?date=${p.date}`)}>Log a workout anyway</button>
    </div>
  );
}
