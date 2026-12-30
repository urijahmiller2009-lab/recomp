// Today: how you slept and recovered (WHOOP), today's workout, and food so far.
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { Session } from '../types';
import { BandChart, Bars, TickDial } from '../components/dash';
import { Icon } from '../components/Icon';
import { TopBar } from '../components/nav';
import { ProgressRing, Seg } from '../components/ui';
import { useWhoop } from '../components/WhoopCard';
import { estMinutes } from '../data/exercises';
import { dayLine, dayTitle, isDone, normalOf, placeOf, type Metric, type Normal } from '../lib/dash';
import { fmtDow, fmtLong, fmtShort } from '../lib/dates';
import { targetsFor, useCtx, useEngine, usePlans, useToday } from '../lib/hooks';
import { buildDraft } from '../lib/lift';
import { sumMacros } from '../lib/macros';
import { nav } from '../lib/router';
import type { Ctx, DayPlan } from '../lib/schedule';
import { sessionTotals } from '../lib/setpad';
import { dayToShow, fmtSleep, trend, type WhoopDay } from '../lib/whoop';

const whole = (v: number) => String(Math.round(v));
const METRICS: { key: Metric; label: string; long: string; unit: string; fmt: (v: number) => string }[] = [
  { key: 'hrv_ms', label: 'HRV', long: 'Heart rate variability', unit: 'ms', fmt: whole },
  { key: 'resting_hr', label: 'Resting HR', long: 'Resting heart rate', unit: 'bpm', fmt: whole },
  { key: 'asleep_minutes', label: 'Sleep', long: 'Time asleep', unit: '', fmt: fmtSleep },
  { key: 'sleep_performance_pct', label: 'Sleep score', long: 'Sleep score', unit: '%', fmt: whole },
];
const PLACE = { in: 'In range', above: 'Above your normal', below: 'Below your normal' };
const normalText = (m: (typeof METRICS)[number], n: Normal | null) => (n ? `Your normal is ${m.fmt(n.lo)} to ${m.fmt(n.hi)}.` : 'Your normal shows after 7 days.');

export function TodayScreen() {
  const today = useToday(), ctx = useCtx(today), plans = usePlans(ctx, [today]);
  const { data, signedIn, stale, failed } = useWhoop(today);
  const [metric, setMetric] = useState<Metric>('hrv_ms');
  if (!ctx || !plans) return <TopBar title="Today" sub={fmtLong(today)} />;
  const p = plans[today], rows = data?.rows ?? [], row = dayToShow(rows, today);
  const line = dayLine(row, row ? normalOf(rows, 'recovery_score', row.day) : null, today) ?? { lead: `${dayTitle(p)}.`, rest: isDone(p) ? 'Done for today.' : '' };
  return (
    <div>
      <TopBar title="Today" sub={fmtLong(today)} />
      <p className="day-line" data-testid="day-line">{line.lead} <span>{line.rest}</span></p>
      <div className="dash big-grid today">
        {row ? <Recovery row={row} rows={rows} today={today} savedAt={stale ? data!.at : null} />
          : <NoWhoop signedIn={signedIn} why={data ? 'No recovery data yet.' : failed ? "Couldn't load it. Try again in a bit." : stale ? "You're offline." : 'Loading...'} />}
        <Work ctx={ctx} p={p} />
        {row && <Ranges row={row} rows={rows} metric={metric} onMetric={setMetric} />}
        {row && <History rows={rows} today={today} metric={metric} day={row.day} />}
        {row && <Sleep rows={rows} row={row} today={today} />}
        <FoodToday ctx={ctx} p={p} today={today} />
      </div>
    </div>
  );
}

function NoWhoop({ signedIn, why }: { signedIn: boolean; why: string }) {
  return (
    <section className="card g-teal a-dial" data-testid="recovery">
      <div className="dash-h"><span>Recovery</span><span>WHOOP</span></div>
      <p className="small muted">{signedIn ? why : 'Sign in to see your recovery, heart rate and sleep here.'}</p>
      {!signedIn && <button className="btn primary" onClick={() => nav('/settings/account')}>Sign in</button>}
    </section>
  );
}

function Recovery({ row, rows, today, savedAt }: { row: WhoopDay; rows: WhoopDay[]; today: string; savedAt: number | null }) {
  const n = normalOf(rows, 'recovery_score', row.day), v = Math.round(row.recovery_score!);
  return (
    <section className="card g-teal a-dial" data-testid="recovery">
      <div className="dash-h"><span>Recovery</span><span>{row.day !== today ? `Latest: ${fmtDow(row.day)}, ${fmtShort(row.day)}` : savedAt ? `Saved ${new Date(savedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'WHOOP'}</span></div>
      <TickDial value={v}><b className="num">{v}</b><span className="small muted">out of 100</span></TickDial>
      <div className="stats num">
        <div><b>{n ? Math.round(n.mean) : '--'}</b><span>your normal</span></div>
        <div><b>{row.strain == null ? '--' : row.strain.toFixed(1)}</b><span>{row.in_progress ? 'strain so far' : 'strain'}</span></div>
        <div><b>{row.calories_burned == null ? '--' : Math.round(row.calories_burned).toLocaleString('en-US')}</b><span>{row.in_progress ? 'cal burned so far' : 'cal burned'}</span></div>
      </div>
    </section>
  );
}

/** Each number against your own last 30 days. Tap one to chart it. */
function Ranges({ row, rows, metric, onMetric }: { row: WhoopDay; rows: WhoopDay[]; metric: Metric; onMetric: (m: Metric) => void }) {
  return (
    <section className="card g-teal ranges a-ranges" data-testid="ranges" aria-label="Your numbers against your normal">
      {METRICS.map((m) => {
        const v = row[m.key], n = normalOf(rows, m.key, row.day);
        // the track runs three standard deviations each way
        const at = (x: number) => (n && n.sd ? Math.max(2, Math.min(98, 50 + ((x - n.mean) / (n.sd * 6)) * 100)) : 50);
        const place = v != null && n ? placeOf(v, n) : null;
        return (
          <button key={m.key} className={`range ${m.key === metric ? 'on' : ''}`} aria-pressed={m.key === metric} onClick={() => onMetric(m.key)}>
            <span className="range-top"><span>{m.label}<span className="sub">{place ? PLACE[place] : v == null ? 'No reading' : 'Learning your normal'}</span></span><b className="num">{v == null ? '--' : m.fmt(v)}{m.unit && v != null && <small className="sub" style={{ display: 'inline' }}> {m.unit}</small>}</b></span>
            {n && v != null && <span className="range-line" style={{ display: 'block' }}><i style={{ left: `${at(n.lo)}%`, right: `${100 - at(n.hi)}%` }} /><u style={{ left: `${at(v)}%` }} /></span>}
          </button>
        );
      })}
    </section>
  );
}

function History({ rows, today, metric, day }: { rows: WhoopDay[]; today: string; metric: Metric; day: string }) {
  const [span, setSpan] = useState<'14' | '30' | '90'>('30');
  const [as, setAs] = useState<'chart' | 'table'>('chart');
  const m = METRICS.find((x) => x.key === metric)!, n = normalOf(rows, metric, day);
  const xs = trend(rows, today, +span).map((t) => ({ day: t.day, v: t.row?.[metric] ?? null }));
  return (
    <section className="card g-navy a-chart chart" data-testid="history">
      <div className="dash-h"><span>{m.long}</span><span>WHOOP</span></div>
      <div className="small muted" style={{ marginTop: 4 }}>{normalText(m, n)}</div>
      <div className="dash-seg" style={{ gridTemplateColumns: '3fr 2fr' }}>
        <Seg value={span} onChange={setSpan} options={[{ v: '14', label: '14 d' }, { v: '30', label: '30 d' }, { v: '90', label: '90 d' }]} />
        <Seg value={as} onChange={setAs} options={[{ v: 'chart', label: 'Chart' }, { v: 'table', label: 'Table' }]} />
      </div>
      {as === 'chart' ? <BandChart rows={xs} band={n} label={`${m.long}, last ${span} days. ${normalText(m, n)}`} />
        : <div className="mini-table num"><table><tbody>{[...xs].reverse().filter((x) => x.v != null).map((x) => <tr key={x.day}><td>{fmtDow(x.day)}, {fmtShort(x.day)}</td><td>{m.fmt(x.v!)} {m.unit}</td></tr>)}</tbody></table></div>}
    </section>
  );
}

function Sleep({ rows, row, today }: { rows: WhoopDay[]; row: WhoopDay; today: string }) {
  const xs = trend(rows, today, 14), week = xs.slice(-7).map((t) => t.row?.asleep_minutes).filter((v): v is number => v != null);
  const avg = week.length ? week.reduce((a, b) => a + b, 0) / week.length : null;
  return (
    <section className="card g-violet a-sleep" data-testid="sleep">
      <div className="dash-h"><span>Sleep</span><span>{avg == null ? '' : `7-day average ${fmtSleep(avg)}`}</span></div>
      <div className="big num" style={{ margin: '8px 0 10px' }}>{fmtSleep(row.asleep_minutes)} {row.sleep_performance_pct != null && <small>score {Math.round(row.sleep_performance_pct)}%</small>}</div>
      <div style={{ color: '#C9CEFF' }}>
        <Bars rows={xs.map((t) => ({ key: t.day, cap: fmtDow(t.day)[0], v: t.row?.asleep_minutes ?? null }))} max={600} label={`Sleep, last 14 nights: ${xs.map((t) => `${fmtShort(t.day)} ${fmtSleep(t.row?.asleep_minutes ?? null)}`).join(', ')}`} />
      </div>
    </section>
  );
}

function Work({ ctx, p }: { ctx: Ctx; p: DayPlan }) {
  const s = p.sessions.find((x) => x.status === 'done' && x.relation !== 'extra') ?? p.sessions.find((x) => x.kind !== 'cardio' && x.relation !== 'extra') ?? p.sessions[0];
  const lift = p.isLift && !p.restDay, [draft, setDraft] = useState<Session | null>(null);
  useEffect(() => { let on = true; setDraft(null); if (!s && lift) buildDraft(ctx, p.date, p.slot, p.splitDay).then((x) => on && setDraft(x)); return () => { on = false; }; }, [p.date, p.slot, p.splitDay, !!s]);
  const show = s ?? draft, tot = show && show.kind !== 'cardio' ? sessionTotals(show) : null, done = s?.status === 'done';
  const mins = s?.cardio?.minutes ?? (done && s!.startedAt && s!.finishedAt ? Math.max(1, Math.round((s!.finishedAt - s!.startedAt) / 60000)) : null);
  const cell = (v: string | number, l: string) => <div><b>{v}</b><span>{l}</span></div>;
  return (
    <button className="card g-navy a-work" data-testid="today-work" onClick={() => nav('/lift')}>
      <span className="dash-h"><span>Today's workout</span><span><Icon name="right" size={18} /></span></span>
      <span className="big" style={{ display: 'block', fontSize: 25, marginTop: 8 }}>{s && s.kind !== 'cardio' && !lift ? s.name : dayTitle(p)}</span>
      <span className="small muted" style={{ display: 'block' }}>{done ? 'Done. Nice work.' : tot?.sets ? 'In progress.' : p.restDay || (!lift && !p.cardio) ? p.practiceNote ?? 'Nothing to log.' : 'Not started yet.'}</span>
      <div className="stats num">
        {tot && tot.planned > 0 && <>{cell(done || tot.sets ? `${tot.sets}/${tot.planned}` : tot.planned, 'sets')}{tot.volume > 0 ? cell(tot.volume.toLocaleString('en-US'), 'lb moved') : cell(show!.exercises.length, 'exercises')}</>}
        {tot && done ? cell(tot.prs.length, tot.prs.length === 1 ? 'PR' : 'PRs') : tot && tot.planned > 0 ? cell(`~${estMinutes(tot.planned)}`, 'min') : null}
        {(done && mins != null || s?.cardio) && cell(mins ?? '--', 'min')}
        {!s && !lift && p.cardio && !p.restDay && cell(p.cardio.minutes, 'min planned')}
      </div>
    </button>
  );
}

function FoodToday({ ctx, p, today }: { ctx: Ctx; p: DayPlan; today: string }) {
  const engine = useEngine(today);
  const eaten = useLiveQuery(() => db.diary.where('date').equals(today).toArray().then(sumMacros), [today]);
  if (!engine || !eaten) return <section className="card g-ice a-food" />;
  const t = targetsFor(ctx.settings, p, engine), left = Math.round(t.kcal - eaten.kcal);
  return (
    <button className="card g-ice a-food ring-center" data-testid="today-food" onClick={() => nav('/log')}>
      <span className="dash-h" style={{ width: '100%' }}><span>Food</span><span><Icon name="right" size={18} /></span></span>
      <ProgressRing value={eaten.kcal} goal={t.kcal} color="#07496B" size={138} stroke={11}><div className="ring-mid num"><b style={{ fontSize: 30, fontWeight: 600 }}>{Math.round(eaten.kcal).toLocaleString('en-US')}</b><span>of {t.kcal.toLocaleString('en-US')} cal</span></div></ProgressRing>
      <span className="small num center">{left >= 0 ? `${left.toLocaleString('en-US')} left` : `${(-left).toLocaleString('en-US')} over`} · {Math.round(eaten.p)} of {Math.round(t.p)} g protein</span>
    </button>
  );
}
