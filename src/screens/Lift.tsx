import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { Route } from '../lib/router';
import { nav } from '../lib/router';
import { Icon } from '../components/Icon';
import { Bar, Seg, Empty } from '../components/ui';
import { TopBar, DateNav, useSwipe, Collapsible } from '../components/nav';
import { useToday, useCtx, usePlans, toast, act } from '../lib/hooks';
import { weekDates, monthGrid, fmtShort, fmtLong, DOW_SHORT, MONTHS_LONG, fromISO, addDays, weekStart, dow } from '../lib/dates';
import { findMissedSplits, type DayPlan, type Ctx } from '../lib/schedule';
import { MUSCLE_TARGETS, VTAPER_KEYS, SPLIT_BASE, SPLIT_PLANS, estMinutes } from '../data/exercises';
import { weeklyMuscleSets } from '../lib/analysis';
import { buildDraft, defaultSchoolTemplate } from '../lib/lift';
import { restToday, undoRest, resolveMissed } from '../lib/scheduleActions';
import { LoggerScreen } from './LiftLogger';
import { StartScreen, CustomStartScreen, CardioScreen, MaxesScreen, HistoryScreen, ExerciseHistoryScreen, TemplatesScreen } from './LiftMisc';
import { EventsScreen } from './LiftEvents';
import { Workout } from './Workout';
import { GymScreen } from './GymMode';
import { FiveChecks } from './Today5';
import { SignInBanner } from './Account';
import { PrimaryButton } from '../components/kit';
import { StreakCard } from './Streak';
import type { Session } from '../types';
import { CARDIO_CAP } from '../data/cardio';
import { dayTypeColor, DAY_TYPE_LEGEND } from '../lib/colors';

export function LiftRouter({ route }: { route: Route }) {
  const p = route.parts;
  switch (p[1]) {
    case 'session': return <LoggerScreen id={+p[2]} />;
    case 'gym': return <GymScreen date={route.q.get('date') ?? undefined} id={route.q.get('id') ? +route.q.get('id')! : undefined} />;
    case 'start': return <StartScreen date={route.q.get('date') ?? undefined} />;
    case 'custom': return <CustomStartScreen date={route.q.get('date') ?? undefined} />;
    case 'cardio': return <CardioScreen date={route.q.get('date') ?? undefined} />;
    case 'maxes': return <MaxesScreen />;
    case 'history': return p[2] ? <ExerciseHistoryScreen exId={decodeURIComponent(p[2])} /> : <HistoryScreen />;
    case 'templates': return <TemplatesScreen />;
    case 'events': return <EventsScreen />;
    case 'day': nav(`/lift?view=day&date=${p[2]}`, true); return null;
    default: return <LiftHome view={(route.q.get('view') as View) ?? 'day'} date={route.q.get('date') ?? undefined} />;
  }
}

type View = 'day' | 'week' | 'month';
const go = (view: View, date?: string) => nav(`/lift?view=${view}${date ? `&date=${date}` : ''}`, true);

function LiftHome({ view, date }: { view: View; date?: string }) {
  const today = useToday();
  const d = date ?? today;
  const ctx = useCtx(today);
  return (
    <div>
      <TopBar title="Lift" right={<button className="icon-btn" onClick={() => nav(`/lift/custom?date=${d}`)} aria-label="Log a different workout"><Icon name="plus" /></button>} />
      <div className="mb"><Seg value={view} onChange={(v) => go(v)} options={[{ v: 'day', label: 'Day' }, { v: 'week', label: 'Week' }, { v: 'month', label: 'Month' }]} /></div>
      {ctx && (view === 'week' ? <WeekView ctx={ctx} date={d} /> : view === 'month' ? <MonthView ctx={ctx} date={d} /> : <DayView ctx={ctx} date={d} />)}
    </div>
  );
}

// ---------------- colors / labels ----------------
export const slotColor = dayTypeColor;
function dayTitle(p: DayPlan): string {
  if (p.restDay) return 'Rest day';
  if ((p.slot === 'upper' || p.slot === 'lower') && p.splitDay) return SPLIT_BASE[p.splitDay].name;
  if (p.slot === 'school') return p.practice ? 'School lift + practice' : 'School lift';
  if (p.cardio) return `${p.slot === 'cardio1' ? 'Cardio 1' : 'Cardio 2'} - ${p.cardio.name}`;
  if (p.events.length) return p.label;
  if (p.mobility) return 'Mobility';
  return p.practice ? 'Practice day' : 'Rest';
}
function useSchoolCount() { return useLiveQuery(async () => { const t = await defaultSchoolTemplate(); return t ? { n: t.exercises.length, sets: t.exercises.reduce((a, e) => a + e.sets, 0) } : null; }, []); }
function dayLine(p: DayPlan, school: { n: number; sets: number } | null | undefined): string {
  if (p.restDay) return 'Recover';
  if ((p.slot === 'upper' || p.slot === 'lower') && p.splitDay) { const pl = SPLIT_PLANS[p.splitDay]; const sets = pl.reduce((a, x) => a + x.sets, 0); return `${pl.length} exercises - ~${estMinutes(sets)} min`; }
  if (p.slot === 'school') return school ? `${school.n} exercises - ~${estMinutes(school.sets)} min` : 'Log what your coach assigns';
  if (p.cardio) return `${p.cardio.minutes} min - goal ~${p.cardio.goalKcal} cal`;
  if (p.mobility) return p.mobility;
  if (p.walkingCounts) return 'Walking counts as cardio';
  return p.practice ? (p.practiceNote ?? 'Practice') : 'Recover';
}
function StatusMark({ p }: { p: DayPlan }) {
  if (p.status === 'done') return <span style={{ color: 'var(--good)' }}><Icon name="check" size={22} stroke={3} /></span>;
  if (p.status === 'replaced') return <span className="chip custom">Replaced</span>;
  if (p.status === 'skipped' || p.status === 'moved') return <span className="muted b" style={{ fontSize: 22 }}>-</span>;
  if (p.status === 'missed') return <span className="chip bad">Missed</span>;
  return null;
}

// ---------------- Day ----------------
function DayView({ ctx, date }: { ctx: Ctx; date: string }) {
  const today = ctx.today;
  const plans = usePlans(ctx, [date]);
  const p = plans?.[date];
  const swipe = useSwipe(() => go('day', addDays(date, 1)), () => go('day', addDays(date, -1)));
  const missed = date === today ? findMissedSplits(ctx) : [];
  if (!p) return null;
  return (
    <div {...swipe}>
      <DateNav date={date} today={today} onChange={(x) => go('day', x === today ? undefined : x)} />
      <SignInBanner />
      {date === today && <FiveChecks />}
      {date === today && <StreakCard />}
      {missed.map((m) => (
        <div key={m.date} className="card warn">
          <div className="b">You missed Day {m.splitDay} ({fmtShort(m.date)})</div>
          <div className="small muted">It stays next in line. What do you want to do?</div>
          <div className="row wrap mt" style={{ gap: 8 }}>
            <button className="btn sm primary" onClick={() => act('Moved it to today', () => resolveMissed(ctx, m, 'today'))}>Do it today</button>
            <button className="btn sm" onClick={() => act('Moved to the next free day', () => resolveMissed(ctx, m, 'move'))}>Move to next free day</button>
            <button className="btn sm ghost" onClick={() => act('Skipped it', () => resolveMissed(ctx, m, 'skip'))}>Skip it</button>
          </div>
        </div>
      ))}
      {p.banners.map((b, i) => <div key={i} className="card accent small">{b}</div>)}
      {(p.practice || p.reminders.length > 0 || p.optional) && (
        <div className="card small">
          {p.practice && <div className="row b" style={{ fontSize: 16 }}><Icon name="run" size={20} />{p.practiceNote ?? 'Practice'}</div>}
          {p.reminders.map((r, i) => <div key={i} className="muted" style={{ padding: '3px 0' }}>{r}</div>)}
          {p.optional && <div className="muted">{p.optional}</div>}
        </div>
      )}
      {p.isLift && !p.restDay ? <LiftDay ctx={ctx} p={p} /> : p.cardio && !p.restDay ? <CardioCard p={p} /> : <RestCard ctx={ctx} p={p} />}
      <OtherSessions p={p} />
      <div className="row wrap mb" style={{ gap: 8 }}>
        <button className="btn sm" onClick={() => nav(`/lift/custom?date=${date}`)}>Log a different workout</button>
        {date >= today && (p.isLift || p.cardio) && !p.restDay && p.status !== 'done' && <button className="btn sm ghost" onClick={() => act(date === today ? 'Marked today as rest' : 'Marked as rest', () => restToday(ctx, date))}><Icon name="moon" size={16} />{date === today ? 'Rest today' : 'Rest this day'}</button>}
        {p.restDay && <button className="btn sm ghost" onClick={() => act('Rest removed', () => undoRest(date))}>Undo rest</button>}
      </div>
      <BelowDay ctx={ctx} date={date} />
      <DayAction ctx={ctx} p={p} />
    </div>
  );
}

function LiftDay({ ctx, p }: { ctx: Ctx; p: DayPlan }) {
  const existing = p.sessions.find((s) => (s.kind === 'split' || s.kind === 'school') && s.relation !== 'extra');
  const [draft, setDraft] = useState<Session | null>(null);
  useEffect(() => { let on = true; setDraft(null); if (!existing) buildDraft(ctx, p.date, p.slot, p.splitDay).then((d) => on && setDraft(d)); return () => { on = false; }; }, [p.date, p.slot, p.splitDay, !!existing]);
  if (p.status === 'replaced') return <div className="card"><h2>{dayTitle(p)}</h2><div className="small muted mt">{p.note}</div></div>;
  const s = existing ?? draft;
  if (!s) return <div className="card muted">Loading workout...</div>;
  const title = p.splitDay && (p.slot === 'upper' || p.slot === 'lower') ? SPLIT_BASE[p.splitDay].title : s.name;
  return <Workout key={p.date} initial={s} title={title} />;
}

export function CardioCard({ p }: { p: DayPlan }) {
  const c = p.cardio!;
  const done = p.sessions.find((s) => s.kind === 'cardio' && s.status === 'done');
  const prog = useLiveQuery(() => db.kv.get('cardioProg'), [])?.value ?? {};
  const extra = prog[p.slot] ?? 0;
  const minutes = Math.min(CARDIO_CAP[p.slot as 'cardio1' | 'cardio2'] ?? 60, c.minutes + extra);
  return (
    <div className="card accent">
      <div className="row between"><div className="small muted">{p.slot === 'cardio1' ? 'Cardio 1 - intervals' : 'Cardio 2 - steady'}</div>{done && <span className="chip good"><Icon name="check" size={14} />Done</span>}</div>
      <h2 style={{ fontSize: 24 }}>{c.name}</h2>
      <div className="row mt" style={{ gap: 18 }}>
        <div><div className="big-key" style={{ fontSize: 30 }}>{minutes}</div><div className="small muted">min</div></div>
        <div><div className="big-key" style={{ fontSize: 30 }}>~{c.goalKcal}</div><div className="small muted">cal goal</div></div>
        <div><div className="big-key" style={{ fontSize: 30 }}>{c.machine.split(' + ')[0]}</div><div className="small muted">machine</div></div>
      </div>
      <div className="mt" style={{ fontSize: 17, lineHeight: 1.55 }}>{c.settings.split('. ').filter(Boolean).map((l, i) => <div key={i}>{l.replace(/\.$/, '')}</div>)}</div>
      <div className="small muted mt">{c.summary}</div>
      {extra > 0 && <div className="small mt" style={{ color: 'var(--good)' }}>Progression: +{extra} min (or +1 level) since it felt easy.</div>}
      {done ? <div className="small mt">{done.cardio?.minutes} min | {done.cardio?.whoopKcal ?? done.cardio?.machineKcal ?? '?'} cal{done.cardio?.avgHr ? ` | ${done.cardio.avgHr} bpm` : ''}</div>
        : null}
    </div>
  );
}

function RestCard({ ctx, p }: { ctx: Ctx; p: DayPlan }) {
  const check = useLiveQuery(() => db.dayChecks.get(p.date), [p.date]);
  const next = useMemo(() => {
    const ds = Array.from({ length: 14 }, (_, i) => addDays(p.date, i + 1));
    return ds;
  }, [p.date]);
  const plans = usePlans(ctx, next);
  const nextLift = plans ? next.map((d) => plans[d]).find((x) => x.isLift && !x.restDay) : undefined;
  const done = !!check?.restDone || !!check?.practiceDone || p.restDay;
  return (
    <div className="card accent">
      <div className="small muted">{p.dayType}</div>
      <h2 style={{ fontSize: 24 }}>{p.practice ? 'Practice day' : dayTitle(p)}</h2>
      {p.label !== dayTitle(p) && <div className="small muted mt">{p.label}</div>}
      {p.mobility && <div className="mt" style={{ fontSize: 17 }}>{p.mobility}</div>}
      {p.walkingCounts && <div className="mt" style={{ fontSize: 17 }}>Walking around counts as today's cardio.</div>}
      {nextLift && <div className="small mt">Next lift: <b>{fmtLong(nextLift.date)}</b> - {dayTitle(nextLift)}</div>}
      {p.date <= ctx.today && <button className={`btn block mt ${done ? 'good' : 'primary'}`} onClick={() => toggleRestCheck(p, check)}>
        <Icon name="check" size={18} />{done ? (p.practice ? 'Practice checked off' : 'Rest day checked off') : (p.practice ? 'Check off practice' : 'Check off rest day')}</button>}
      {p.date <= ctx.today && <button className="btn sm ghost mt" onClick={() => act(check?.sick ? 'Sick day removed' : 'Marked as sick day', () => db.dayChecks.put({ ...(check ?? { date: p.date }), date: p.date, sick: !check?.sick }))}>{check?.sick ? 'Marked sick (tap to undo)' : 'Mark as sick day'}</button>}
    </div>
  );
}

function toggleRestCheck(p: DayPlan, check?: import('../types').DayCheck) {
  const on = p.practice ? !check?.practiceDone : !check?.restDone;
  return act(on ? (p.practice ? 'Practice checked off' : 'Rest day checked off') : 'Unchecked', () => db.dayChecks.put({ ...(check ?? { date: p.date }), date: p.date, ...(p.practice ? { practiceDone: on } : { restDone: on }) }));
}

/** The Day view's one main action, always in the same spot. */
function DayAction({ ctx, p }: { ctx: Ctx; p: DayPlan }) {
  const check = useLiveQuery(() => db.dayChecks.get(p.date), [p.date]);
  if (p.restDay || p.date > addDays(ctx.today, 0) && !(p.isLift || p.cardio)) return null;
  if (p.isLift && p.status !== 'replaced') {
    const s = p.sessions.find((x) => (x.kind === 'split' || x.kind === 'school') && x.relation !== 'extra');
    if (s?.status === 'done') return <PrimaryButton icon="list" onClick={() => nav(`/lift/gym?id=${s.id}`)}>Workout summary</PrimaryButton>;
    const started = s?.exercises.some((e) => e.sets.some((x) => x.done));
    return <PrimaryButton icon="play" testId="start-workout" onClick={() => nav(`/lift/gym?date=${p.date}`)}>{started ? 'Resume workout' : 'Start workout'}</PrimaryButton>;
  }
  if (p.cardio) return p.status === 'done' ? null : <PrimaryButton icon="play" onClick={() => nav(`/lift/cardio?date=${p.date}`)}>Start cardio</PrimaryButton>;
  if (p.date > ctx.today) return null;
  const done = p.practice ? !!check?.practiceDone : !!check?.restDone;
  return <PrimaryButton icon="check" variant={done ? 'good' : 'primary'} onClick={() => toggleRestCheck(p, check)}>{done ? (p.practice ? 'Practice checked off' : 'Rest day checked off') : (p.practice ? 'Check off practice' : 'Check off rest day')}</PrimaryButton>;
}

function OtherSessions({ p }: { p: DayPlan }) {
  const xs = p.sessions.filter((s) => s.kind === 'custom' || s.relation === 'extra');
  if (!xs.length) return null;
  return <>{xs.map((s) => (
    <button key={s.id} className="card" style={{ width: '100%', textAlign: 'left', borderColor: 'rgba(179,140,255,0.5)' }} onClick={() => nav(`/lift/session/${s.id}`)}>
      <div className="row between"><div className="b">{s.name}</div><span className="chip custom">{s.relation === 'replaced' ? 'Replaced plan' : 'Extra'}</span></div>
      <div className="small muted">{s.exercises.map((e) => e.name).join(', ') || 'No exercises yet'}</div>
    </button>))}</>;
}

function BelowDay({ ctx, date }: { ctx: Ctx; date: string }) {
  const week = weekDates(date);
  const plans = usePlans(ctx, week);
  const maxes = useLiveQuery(() => db.maxes.toArray(), []) ?? [];
  const custom = useLiveQuery(() => db.customExercises.toArray(), []) ?? [];
  const recent = ctx.sessions.filter((s) => s.status === 'done').sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  const cardioWeek = ctx.sessions.filter((s) => s.kind === 'cardio' && s.status === 'done' && week.includes(s.date));
  const sets = weeklyMuscleSets(ctx.sessions, date, custom);
  if (!plans) return null;
  const cardioDays = week.map((d) => plans[d]).filter((x) => x.cardio);
  return (
    <>
      <Collapsible title="Cardio" right={<span className="small muted">{cardioWeek.reduce((a, s) => a + (s.cardio?.minutes ?? 0), 0)} min this week</span>}>
        {cardioDays.length === 0 && <div className="small muted">No cardio planned this week.</div>}
        {cardioDays.map((c) => (
          <button key={c.date} className="li" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left' }} onClick={() => go('day', c.date)}>
            <div className="grow"><div className="b">{DOW_SHORT[dow(c.date)]} - {c.cardio!.name}</div><div className="small muted">{c.cardio!.minutes} min - goal ~{c.cardio!.goalKcal} cal</div></div><StatusMark p={c} />
          </button>
        ))}
      </Collapsible>
      <Collapsible title="Maxes" right={<button className="btn sm" onClick={(e) => { e.preventDefault(); nav('/lift/maxes'); }}>Open</button>}>
        {maxes.map((m) => <div key={m.exId} className="li"><div className="grow b">{m.name}</div><div className="right"><div className="b" style={{ fontSize: 20 }}>{m.current} lb</div>{m.goal && <div className="small muted">Goal {m.goal}</div>}</div></div>)}
      </Collapsible>
      <Collapsible title="History" right={<button className="btn sm" onClick={(e) => { e.preventDefault(); nav('/lift/history'); }}>All</button>}>
        {recent.length === 0 && <Empty>No workouts logged yet.</Empty>}
        {recent.map((s) => <button key={s.id} className="li" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left' }} onClick={() => nav(`/lift/session/${s.id}`)}><div className="grow"><div className="b">{s.name}</div><div className="small muted">{fmtShort(s.date)}{s.kind === 'cardio' ? ` - ${s.cardio?.minutes} min` : ` - ${s.exercises.length} exercises`}</div></div><Icon name="right" size={18} /></button>)}
      </Collapsible>
      <Collapsible title="Weekly sets (V-taper)">
        {MUSCLE_TARGETS.filter((m) => VTAPER_KEYS.includes(m.key)).concat(MUSCLE_TARGETS.filter((m) => !VTAPER_KEYS.includes(m.key))).map((m) => {
          const n = sets[m.key] ?? 0;
          return <div key={m.key} className="mb"><div className="row between small"><span>{m.label}</span><span className="num muted">{n} / {m.lo}-{m.hi}</span></div><Bar value={n} goal={m.hi} color={n >= m.lo && n <= m.hi ? 'var(--good)' : n > m.hi ? 'var(--fat)' : 'var(--accent)'} lo={m.lo} hi={m.hi} /></div>;
        })}
      </Collapsible>
      <div className="row wrap" style={{ gap: 8 }}>
        <button className="btn sm" onClick={() => nav('/lift/events')}><Icon name="cal" size={16} />Events</button>
        <button className="btn sm" onClick={() => nav('/lift/templates')}><Icon name="list" size={16} />Templates</button>
      </div>
    </>
  );
}

// ---------------- Week ----------------
function WeekView({ ctx, date }: { ctx: Ctx; date: string }) {
  const today = ctx.today;
  const ws = weekStart(date);
  const days = weekDates(ws);
  const plans = usePlans(ctx, days);
  const school = useSchoolCount();
  const lighter = useLiveQuery(() => db.kv.get('lighterWeek'), []);
  if (!plans) return null;
  const list = days.map((d) => plans[d]);
  const planned = list.filter((p) => (p.isLift || p.cardio) && !p.restDay).length;
  const done = list.filter((p) => p.status === 'done' || p.status === 'replaced').length;
  return (
    <div>
      <div className="datenav">
        <button className="icon-btn" onClick={() => go('week', addDays(ws, -7))} aria-label="Previous week"><Icon name="left" /></button>
        <div className="label" style={{ fontSize: 18 }}>{fmtShort(ws)} - {fmtShort(addDays(ws, 6))}</div>
        <button className="icon-btn" onClick={() => go('week', addDays(ws, 7))} aria-label="Next week"><Icon name="right" /></button>
        {!days.includes(today) && <button className="btn sm primary" onClick={() => go('week')}>Today</button>}
      </div>
      {lighter?.value?.week === ws && <div className="card warn small">Lighter week suggested: 1 set each, stop 2-3 reps short.</div>}
      <div className="card tight"><div className="row between small"><span>{done} of {planned} done</span><span className="muted">{planned ? Math.round((done / planned) * 100) : 0}%</span></div><div className="mt" style={{ marginTop: 6 }}><Bar value={done} goal={Math.max(1, planned)} color="var(--good)" /></div></div>
      {list.map((p) => (
        <button key={p.date} className="card row" style={{ width: '100%', textAlign: 'left', borderColor: p.date === today ? 'var(--accent)' : undefined }} onClick={() => go('day', p.date === today ? undefined : p.date)}>
          <div className="center" style={{ width: 46 }}><div className="small muted">{DOW_SHORT[dow(p.date)]}</div><div className="b" style={{ fontSize: 22, color: p.date === today ? 'var(--accent)' : undefined }}>{fromISO(p.date).getDate()}</div></div>
          <span className="dot" style={{ background: slotColor(p), width: 10, height: 10 }} />
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="b ellip" style={{ fontSize: 17 }}>{dayTitle(p)}{p.practice && p.slot !== 'school' ? ' + practice' : ''}</div>
            <div className="small muted ellip">{dayLine(p, school)}{p.events.length ? ` | ${p.events.map((e) => e.title).join(', ')}` : ''}</div>
          </div>
          <StatusMark p={p} />
        </button>
      ))}
    </div>
  );
}

// ---------------- Month ----------------
function MonthView({ ctx, date }: { ctx: Ctx; date: string }) {
  const today = ctx.today;
  const d0 = fromISO(date);
  const y = d0.getFullYear(), m = d0.getMonth();
  const grid = useMemo(() => monthGrid(y, m), [y, m]);
  const plans = usePlans(ctx, grid);
  const prs = useLiveQuery(() => db.prs.toArray(), []) ?? [];
  if (!plans) return null;
  const inMonth = grid.filter((d) => fromISO(d).getMonth() === m);
  const planned = inMonth.filter((d) => (plans[d].isLift || plans[d].cardio) && !plans[d].restDay && d <= today).length;
  const done = inMonth.filter((d) => plans[d].status === 'done' || plans[d].status === 'replaced').length;
  const mk = (n: number) => { const x = new Date(y, m + n, 1, 12); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-01`; };
  const monthPrs = prs.filter((p) => p.date.slice(0, 7) === inMonth[0].slice(0, 7)).length;
  return (
    <div>
      <div className="datenav">
        <button className="icon-btn" onClick={() => go('month', mk(-1))} aria-label="Previous month"><Icon name="left" /></button>
        <div className="label">{MONTHS_LONG[m]} {y}</div>
        <button className="icon-btn" onClick={() => go('month', mk(1))} aria-label="Next month"><Icon name="right" /></button>
        {!inMonth.includes(today) && <button className="btn sm primary" onClick={() => go('month')}>Today</button>}
      </div>
      <div className="card">
        <div className="cal">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((x) => <div key={x} className="cal-h" style={{ fontSize: 13 }}>{x}</div>)}
          {grid.map((d) => {
            const p = plans[d]; const out = fromISO(d).getMonth() !== m;
            const ok = p.status === 'done' || p.status === 'replaced';
            return (
              <button key={d} className="cal-d" style={{ opacity: out ? 0.3 : 1, alignItems: 'center', justifyContent: 'center', minHeight: 52, borderColor: d === today ? 'var(--accent)' : undefined, borderWidth: d === today ? 2 : 1, borderRadius: d === today ? 999 : 10 }} onClick={() => go('day', d === today ? undefined : d)}>
                <span className="b" style={{ fontSize: 15 }}>{fromISO(d).getDate()}</span>
                {ok ? <span style={{ color: 'var(--good)' }}><Icon name="check" size={14} stroke={3} /></span> : <span className="dot" style={{ background: slotColor(p), width: 9, height: 9 }} />}
              </button>
            );
          })}
        </div>
        <div className="row wrap small muted mt" style={{ gap: 12 }}>
          {DAY_TYPE_LEGEND.map(([c, l]) => <span key={l} className="row" style={{ gap: 5 }}><span className="dot" style={{ background: c, width: 9, height: 9 }} />{l}</span>)}
        </div>
      </div>
      <div className="grid2">
        <div className="card"><div className="small muted">Workouts this month</div><div className="big-key" style={{ fontSize: 32 }}>{done}<span className="small muted"> / {planned}</span></div><div className="small muted">done vs planned so far</div></div>
        <div className="card"><div className="small muted">PRs this month</div><div className="big-key" style={{ fontSize: 32 }}>{monthPrs}</div></div>
      </div>
    </div>
  );
}
