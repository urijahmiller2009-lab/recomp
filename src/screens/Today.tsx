// Today: how recovered you are (WHOOP), today's workout, the week, what is left to do, and food so far.
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getKV } from '../db';
import type { CalEvent, Session } from '../types';
import { BandChart, BarRow } from '../components/dash';
import { Icon } from '../components/Icon';
import { BOTH_SIDES, freshColors, MuscleBody, workColors } from '../components/MuscleBody';
import { ProgressRing, Seg } from '../components/ui';
import { useWhoop } from '../components/WhoopCard';
import { estMinutes } from '../data/exercises';
import { EVENT_LABEL } from '../data/schedule';
import { dayLine, dayTitle, isDone, nextEvent, normalOf, placeOf, toneOf, trains, worked, type Metric } from '../lib/dash';
import { daysBetween, fmtDow, fmtLong, fmtShort, weekDates } from '../lib/dates';
import { dailySupps, suppItems } from '../lib/daydata';
import { targetsFor, useCtx, useEngine, usePlans, useToday } from '../lib/hooks';
import { buildDraft } from '../lib/lift';
import { sumMacros } from '../lib/macros';
import { freshness, workoutLevels } from '../lib/muscles';
import { nav } from '../lib/router';
import type { Ctx, DayPlan } from '../lib/schedule';
import { sessionTotals } from '../lib/setpad';
import { dayToShow, fmtSleep, onePerDay, recoveryColor, trend, type WhoopDay } from '../lib/whoop';

const whole = (v: number) => String(Math.round(v));
const METRICS: { key: Metric; label: string; long: string; unit: string; fmt: (v: number) => string }[] = [
  { key: 'hrv_ms', label: 'HRV', long: 'Heart rate variability', unit: 'ms', fmt: whole },
  { key: 'resting_hr', label: 'Resting HR', long: 'Resting heart rate', unit: 'bpm', fmt: whole },
  { key: 'asleep_minutes', label: 'Sleep', long: 'Time asleep', unit: '', fmt: fmtSleep },
  { key: 'sleep_performance_pct', label: 'Sleep score', long: 'Sleep score', unit: '%', fmt: whole },
];
const PLACE = { in: 'In range, normal', above: 'Above your normal of', below: 'Below your normal of' };

export function TodayScreen() {
  const today = useToday(), ctx = useCtx(today), week = weekDates(today), plans = usePlans(ctx, week);
  const { data, signedIn, stale, failed } = useWhoop(today);
  const [metric, setMetric] = useState<Metric>('hrv_ms');
  if (!ctx || !plans) return <div className="small muted">{fmtLong(today)}</div>;
  const p = plans[today], rows = data?.rows ?? [], row = dayToShow(rows, today);
  const line = dayLine(row, row ? normalOf(rows, 'recovery_score', row.day) : null, today) ?? { lead: `${dayTitle(p)}.`, rest: isDone(p) ? 'Done for today.' : '' };
  const next = nextEvent(ctx.events, today), hrv = row && normalOf(rows, 'hrv_ms', row.day);
  const facts = row && row.day === today ? [
    row.hrv_ms != null && `HRV ${whole(row.hrv_ms)} ms${hrv ? ` against a normal of ${whole(hrv.mean)}` : ''}`,
    row.asleep_minutes != null && `Slept ${fmtSleep(row.asleep_minutes)}`,
    row.strain != null && `Strain ${row.strain.toFixed(1)}${row.in_progress ? ' so far' : ''}`,
  ].filter(Boolean) as string[] : [];
  const countdown = <Countdown key="next" ev={next} today={today} />;
  return (
    <div className="today-page">
      <header className="today-head">
        <div className="small">{fmtLong(today)}</div>
        <h1 className="day-line" data-testid="day-line">{line.lead} <em>{line.rest}</em></h1>
        {facts.length > 0 && <div className="facts">{facts.map((f) => <span key={f}>{f}</span>)}</div>}
      </header>
      <div className="dash today">
        {row ? <Readiness row={row} rows={rows} today={today} savedAt={stale ? data!.at : null} metric={metric} onMetric={setMetric} />
          : <NoWhoop signedIn={signedIn} why={data ? 'No recovery data yet.' : failed ? "Couldn't load it. Try again in a bit." : stale ? "You're offline." : 'Loading...'} />}
        <Work ctx={ctx} p={p} />
        <Week plans={week.map((d) => plans[d])} rows={rows} today={today} />
        {next && countdown}
        <Checklist ctx={ctx} p={p} today={today} />
        <FoodToday ctx={ctx} p={p} today={today} />
        {row && <History rows={rows} today={today} metric={metric} day={row.day} />}
        {row && <Sleep rows={rows} row={row} today={today} />}
        {!next && countdown}
      </div>
    </div>
  );
}

function NoWhoop({ signedIn, why }: { signedIn: boolean; why: string }) {
  return (
    <section className="card s2" data-testid="recovery">
      <div className="dash-h"><span>Readiness</span><span className="pill">WHOOP</span></div>
      <p className="small muted">{signedIn ? why : 'Sign in to see your recovery, heart rate and sleep here.'}</p>
      {!signedIn && <button className="btn primary" style={{ alignSelf: 'flex-start' }} onClick={() => nav('/settings/account')}>Sign in</button>}
    </section>
  );
}

/** The ring, each number against your own last 30 days (tap one to chart it), and two weeks of recovery. */
function Readiness({ row, rows, today, savedAt, metric, onMetric }: { row: WhoopDay; rows: WhoopDay[]; today: string; savedAt: number | null; metric: Metric; onMetric: (m: Metric) => void }) {
  const v = Math.round(row.recovery_score!), tone = v >= 67 ? 'good' : v >= 34 ? 'warn' : 'bad', days = trend(rows, today, 14);
  return (
    <section className="card s2" data-testid="recovery">
      <div className="dash-h"><span>Readiness</span><span className={`pill ${tone}`}>{row.day !== today ? `Latest: ${fmtDow(row.day)}, ${fmtShort(row.day)}` : v >= 67 ? 'Ready day' : v >= 34 ? 'Steady day' : 'Easy day'}</span></div>
      <div className="split">
        <ProgressRing value={v} goal={100} color={recoveryColor(v)} size={148} stroke={11}><div className="ring-mid num"><b>{v}</b><span>of 100</span></div></ProgressRing>
        <div className="ranges" data-testid="ranges" role="group" aria-label="Your numbers against your normal">
          {METRICS.map((m) => {
            const x = row[m.key], n = normalOf(rows, m.key, row.day), place = x != null && n ? placeOf(x, n) : null;
            return (
              <button key={m.key} className={`range ${m.key === metric ? 'on' : ''}`} aria-pressed={m.key === metric} onClick={() => onMetric(m.key)}>
                <i className={`st ${place ? toneOf(m.key, place) : ''}`} />
                <span>{m.label}<em>{place ? `${PLACE[place]} ${m.fmt(n!.mean)}` : x == null ? 'No reading' : 'Learning your normal'}</em></span>
                <b>{x == null ? '--' : m.fmt(x)}{m.unit && x != null ? ` ${m.unit}` : ''}</b>
              </button>
            );
          })}
          <div className="range"><i className="st" /><span>Strain<em>{row.in_progress ? 'So far today' : 'Whole day'}</em></span><b>{row.strain == null ? '--' : row.strain.toFixed(1)}</b></div>
          <div className="range"><i className="st" /><span>Burned<em>{row.in_progress ? 'So far today' : 'Whole day'}</em></span><b>{row.calories_burned == null ? '--' : `${Math.round(row.calories_burned).toLocaleString('en-US')} cal`}</b></div>
        </div>
      </div>
      <div className="fill">
        <div className="small muted">Last 14 days</div>
        <BarRow rows={days.map((t) => ({ key: t.day, v: t.row?.recovery_score ?? null }))} max={100} height={64} color="var(--good)" on={(i) => i === 13} caps={[0, 6, 13].map((i) => fmtShort(days[i].day))} label={`Recovery, last 14 days: ${days.map((t) => `${fmtShort(t.day)} ${t.row?.recovery_score == null ? 'none' : Math.round(t.row.recovery_score)}`).join(', ')}`} />
      </div>
      <div className="foot"><i className={`st ${savedAt ? '' : 'good'}`} />{savedAt ? `WHOOP, saved ${new Date(savedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'From your WHOOP.'}</div>
    </section>
  );
}

function Work({ ctx, p }: { ctx: Ctx; p: DayPlan }) {
  const s = p.sessions.find((x) => x.status === 'done' && x.relation !== 'extra') ?? p.sessions.find((x) => x.kind !== 'cardio' && x.relation !== 'extra') ?? p.sessions[0];
  const lift = p.isLift && !p.restDay, [draft, setDraft] = useState<Session | null>(null);
  useEffect(() => { let on = true; setDraft(null); if (!s && lift) buildDraft(ctx, p.date, p.slot, p.splitDay).then((x) => on && setDraft(x)); return () => { on = false; }; }, [p.date, p.slot, p.splitDay, !!s]);
  const custom = useLiveQuery(() => db.customExercises.toArray(), []) ?? [];
  const recent = useLiveQuery(() => db.sessions.toArray(), []) ?? [];
  const show = s ?? draft, tot = show && show.kind !== 'cardio' ? sessionTotals(show) : null, done = s?.status === 'done';
  const mins = s?.cardio?.minutes ?? (done && s!.startedAt && s!.finishedAt ? Math.max(1, Math.round((s!.finishedAt - s!.startedAt) / 60000)) : null);
  // what the workout hits; with no exercises to go on, how rested you are
  const { colors, hits } = useMemo(() => {
    const lv = show && show.kind !== 'cardio' ? workoutLevels(show.exercises, custom, false) : {};
    return Object.keys(lv).length ? { colors: workColors(lv), hits: true } : { colors: freshColors(freshness(recent, p.date, custom)), hits: false };
  }, [show, custom, recent, p.date]);
  const bits = [
    tot && tot.planned > 0 && (done || tot.sets ? `${tot.sets} of ${tot.planned} sets` : `${tot.planned} sets`),
    tot && tot.volume > 0 ? `${tot.volume.toLocaleString('en-US')} lb moved` : tot && show!.exercises.length > 0 && `${show!.exercises.length} exercises`,
    mins != null ? `${mins} min` : tot && tot.planned > 0 ? `about ${estMinutes(tot.planned)} min` : !s && !lift && p.cardio && !p.restDay && `${p.cardio.minutes} min planned`,
    tot && done && tot.prs.length > 0 && `${tot.prs.length} PR${tot.prs.length === 1 ? '' : 's'}`,
  ].filter(Boolean) as string[];
  const state = done ? 'Done' : tot?.sets ? 'In progress' : p.restDay || (!lift && !p.cardio) ? 'Nothing to log' : 'Not started yet';
  return (
    <button className="card s2" data-testid="today-work" onClick={() => nav('/lift')}>
      <span className="dash-h"><span>Today's workout</span><span className={`pill ${done ? 'good' : tot?.sets ? 'warn' : ''}`}>{state}</span></span>
      <span className="big">{s && s.kind !== 'cardio' && !lift ? s.name : dayTitle(p)}</span>
      <span className="facts small">{(bits.length ? bits : [p.practiceNote ?? 'No workout planned']).map((b) => <span key={b}>{b}</span>)}</span>
      <span className="well"><MuscleBody fixed colors={colors} views={BOTH_SIDES} height={250} label={hits ? "Muscles in today's workout, front and back" : 'How rested your muscles are, front and back'} /></span>
      <span className="foot"><i className="st work" />{hits ? 'Muscles this workout hits, front and back.' : 'How rested each muscle is, from the sets you logged.'}</span>
    </button>
  );
}

function Week({ plans, rows, today }: { plans: DayPlan[]; rows: WhoopDay[]; today: string }) {
  const by = new Map(onePerDay(rows).map((r) => [r.day, r.strain])), n = plans.filter((p) => p.date <= today && worked(p)).length;
  const left = plans.filter((p) => p.date >= today && trains(p) && !worked(p)).length, whoop = plans.some((p) => by.get(p.date) != null);
  const sets = (p: DayPlan) => p.sessions.reduce((a, s) => a + (s.kind === 'cardio' ? 0 : sessionTotals(s).sets), 0);
  const xs = plans.map((p) => ({ key: p.date, v: p.date > today ? null : whoop ? by.get(p.date) ?? null : sets(p) || null }));
  const what = whoop ? 'Strain each day' : 'Sets each day';
  return (
    <section className="card s2" data-testid="week">
      <div className="dash-h"><span>This week</span><span className="pill">Week of {fmtShort(plans[0].date)}</span></div>
      <div className="big num">{n} <small>workout{n === 1 ? '' : 's'} so far</small></div>
      <div className="small muted">{left ? `${left} more planned` : 'Nothing left on the plan'}</div>
      <div className="fill">
        <div className="small muted">{what}</div>
        <BarRow rows={xs} max={whoop ? 21 : Math.max(10, ...xs.map((x) => x.v ?? 0))} height={92} color="var(--teal)" on={(i) => plans[i].date === today} caps={plans.map((p) => fmtDow(p.date))} label={`${what}: ${xs.map((x) => `${fmtDow(x.key)} ${x.v == null ? 'none' : Math.round(x.v)}`).join(', ')}`} />
      </div>
    </section>
  );
}

function Countdown({ ev, today }: { ev: CalEvent | null; today: string }) {
  const n = ev ? daysBetween(today, ev.start) : 0;
  return (
    <button className="card" data-testid="countdown" onClick={() => nav('/lift/events')}>
      <span className="dash-h"><span>Countdown</span>{ev && <span className="pill">{EVENT_LABEL[ev.type]}</span>}</span>
      {ev ? <><span className="big num">{n} <small>day{n === 1 ? '' : 's'}</small></span><span className="small">{ev.title}, {fmtShort(ev.start)}</span></>
        : <><span className="small muted">No games or trips coming up.</span><span className="fill link">Add one</span></>}
    </button>
  );
}

/** Ticks itself from what you log. Tapping a line goes to where you log it. */
function Checklist({ ctx, p, today }: { ctx: Ctx; p: DayPlan; today: string }) {
  const engine = useEngine(today);
  const got = useLiveQuery(async () => {
    const [food, water, items, taken, energy] = await Promise.all([db.diary.where('date').equals(today).toArray(), db.waterLog.where('date').equals(today).toArray(), suppItems(), db.suppLog.where('date').equals(today).toArray(), getKV<Record<string, number>>('energy', {})]);
    const ids = new Set(taken.map((x) => x.itemId)), supps = dailySupps(items);
    return { p: sumMacros(food).p, oz: water.reduce((a, w) => a + w.oz, 0), supps: supps.length, taken: supps.filter((x) => ids.has(x.id)).length, energy: !!energy[today] };
  }, [today]);
  if (!engine || !got) return <section className="card" />;
  const protein = Math.round(targetsFor(ctx.settings, p, engine).p), oz = p.practice ? ctx.settings.waterGoalPractice : ctx.settings.waterGoal;
  const xs = [
    ...(trains(p) || worked(p) ? [{ t: 'Workout done', ok: worked(p), to: '/lift', at: '' }] : []),
    { t: `${protein} g protein`, ok: Math.round(got.p) >= protein, to: '/log', at: String(Math.round(got.p)) },
    { t: `${oz} oz water`, ok: got.oz >= oz, to: '/log', at: String(got.oz) },
    ...(got.supps ? [{ t: 'Supplements', ok: got.taken === got.supps, to: '/log', at: `${got.taken}/${got.supps}` }] : []),
    { t: 'Energy check-in', ok: got.energy, to: '/log', at: '' },
  ];
  return (
    <section className="card" data-testid="checklist">
      <div className="dash-h"><span>Daily checklist</span><span className="pill num">{xs.filter((x) => x.ok).length} of {xs.length}</span></div>
      <div className="todo">
        {xs.map((x) => <button key={x.t} className={x.ok ? 'ok' : ''} aria-label={`${x.t}, ${x.ok ? 'done' : 'not done'}`} onClick={() => nav(x.to)}><i>{x.ok && <Icon name="check" size={13} stroke={3} />}</i><span>{x.t}</span>{!x.ok && x.at && <em className="num">{x.at}</em>}</button>)}
      </div>
    </section>
  );
}

function FoodToday({ ctx, p, today }: { ctx: Ctx; p: DayPlan; today: string }) {
  const engine = useEngine(today);
  const eaten = useLiveQuery(() => db.diary.where('date').equals(today).toArray().then(sumMacros), [today]);
  if (!engine || !eaten) return <section className="card" />;
  const t = targetsFor(ctx.settings, p, engine), left = Math.round(t.kcal - eaten.kcal);
  return (
    <button className="card ring-center" data-testid="today-food" onClick={() => nav('/log')}>
      <span className="dash-h" style={{ width: '100%' }}><span>Food</span><Icon name="right" size={18} /></span>
      <ProgressRing value={eaten.kcal} goal={t.kcal} color="var(--accent)" size={138} stroke={10}><div className="ring-mid num"><b style={{ fontSize: 30 }}>{Math.round(eaten.kcal).toLocaleString('en-US')}</b><span>of {t.kcal.toLocaleString('en-US')} cal</span></div></ProgressRing>
      <span className="small num center">{left >= 0 ? `${left.toLocaleString('en-US')} left` : `${(-left).toLocaleString('en-US')} over`} · {Math.round(eaten.p)} of {Math.round(t.p)} g protein</span>
    </button>
  );
}

function History({ rows, today, metric, day }: { rows: WhoopDay[]; today: string; metric: Metric; day: string }) {
  const [span, setSpan] = useState<'14' | '30' | '90'>('30');
  const [as, setAs] = useState<'chart' | 'table'>('chart');
  const m = METRICS.find((x) => x.key === metric)!, n = normalOf(rows, metric, day);
  const normal = n ? `Your normal is ${m.fmt(n.lo)} to ${m.fmt(n.hi)}.` : 'Your normal shows after 7 days.';
  const xs = trend(rows, today, +span).map((t) => ({ day: t.day, v: t.row?.[metric] ?? null }));
  return (
    <section className="card s2 chart" data-testid="history">
      <div className="dash-h"><span>{m.long}</span><span className="pill">WHOOP</span></div>
      <div className="small muted">{normal}</div>
      <div className="dash-seg" style={{ gridTemplateColumns: '3fr 2fr' }}>
        <Seg value={span} onChange={setSpan} options={[{ v: '14', label: '14 d' }, { v: '30', label: '30 d' }, { v: '90', label: '90 d' }]} />
        <Seg value={as} onChange={setAs} options={[{ v: 'chart', label: 'Chart' }, { v: 'table', label: 'Table' }]} />
      </div>
      {as === 'chart' ? <BandChart rows={xs} band={n} label={`${m.long}, last ${span} days. ${normal}`} />
        : <div className="mini-table num"><table><tbody>{[...xs].reverse().filter((x) => x.v != null).map((x) => <tr key={x.day}><td>{fmtDow(x.day)}, {fmtShort(x.day)}</td><td>{m.fmt(x.v!)} {m.unit}</td></tr>)}</tbody></table></div>}
    </section>
  );
}

function Sleep({ rows, row, today }: { rows: WhoopDay[]; row: WhoopDay; today: string }) {
  const xs = trend(rows, today, 14), week = xs.slice(-7).map((t) => t.row?.asleep_minutes).filter((v): v is number => v != null);
  const avg = week.length ? week.reduce((a, b) => a + b, 0) / week.length : null;
  return (
    <section className="card" data-testid="sleep">
      <div className="dash-h"><span>Sleep</span>{row.sleep_performance_pct != null && <span className="pill">score {Math.round(row.sleep_performance_pct)}%</span>}</div>
      <div className="big num">{fmtSleep(row.asleep_minutes)}</div>
      <div className="small muted">{avg == null ? '' : `7-day average ${fmtSleep(avg)}`}</div>
      <div className="fill"><BarRow rows={xs.map((t) => ({ key: t.day, v: t.row?.asleep_minutes ?? null }))} max={600} height={92} color="var(--accent)" on={(i) => i === 13} caps={[fmtShort(xs[0].day), fmtShort(xs[13].day)]} label={`Sleep, last 14 nights: ${xs.map((t) => `${fmtShort(t.day)} ${fmtSleep(t.row?.asleep_minutes ?? null)}`).join(', ')}`} /></div>
    </section>
  );
}
