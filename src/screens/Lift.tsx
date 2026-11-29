import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { Route } from '../lib/router';
import { nav } from '../lib/router';
import { Icon } from '../components/Icon';
import { Bar, Seg, Sheet, SubHeader, Empty } from '../components/ui';
import { useToday, useCtx, usePlans, toast } from '../lib/hooks';
import { weekDates, monthGrid, fmtShort, fmtLong, DOW_SHORT, MONTHS_LONG, fromISO, addDays, weekStart, dow } from '../lib/dates';
import { type DayPlan, isCardioSlot } from '../lib/schedule';
import { MUSCLE_TARGETS, VTAPER_KEYS, SPLIT_BASE } from '../data/exercises';
import { EVENT_LABEL } from '../data/schedule';
import { weeklyMuscleSets } from '../lib/analysis';
import { LoggerScreen } from './LiftLogger';
import { StartScreen, CustomStartScreen, CardioScreen, MaxesScreen, HistoryScreen, ExerciseHistoryScreen, TemplatesScreen } from './LiftMisc';
import type { CalEvent, EventType } from '../types';
import { restToday, undoRest } from '../lib/scheduleActions';

export function LiftRouter({ route }: { route: Route }) {
  const p = route.parts;
  switch (p[1]) {
    case 'session': return <LoggerScreen id={+p[2]} />;
    case 'start': return <StartScreen date={route.q.get('date') ?? undefined} />;
    case 'custom': return <CustomStartScreen date={route.q.get('date') ?? undefined} />;
    case 'cardio': return <CardioScreen date={route.q.get('date') ?? undefined} />;
    case 'maxes': return <MaxesScreen />;
    case 'history': return p[2] ? <ExerciseHistoryScreen exId={decodeURIComponent(p[2])} /> : <HistoryScreen />;
    case 'templates': return <TemplatesScreen />;
    case 'events': return <EventsScreen />;
    case 'day': return <DayScreen date={p[2]} />;
    default: return <LiftHome />;
  }
}

export function statusColor(p: DayPlan): string {
  if (p.status === 'replaced' || p.sessions.some((s) => s.kind === 'custom' && s.status === 'done')) return 'var(--custom)';
  if (p.status === 'done') return 'var(--good)';
  if (p.status === 'missed') return 'var(--bad)';
  if (p.status === 'skipped' || p.status === 'moved') return 'var(--muted)';
  if (p.events.length) return 'var(--fat)';
  if (p.isLift) return 'var(--accent)';
  if (p.cardio) return 'var(--carbs)';
  return '#3a4350';
}
export function shortLabel(p: DayPlan): string {
  if (p.restDay) return 'Rest';
  if (p.slot === 'school') return 'Schl';
  if ((p.slot === 'upper' || p.slot === 'lower') && p.splitDay) return `D${p.splitDay}`;
  if (p.slot === 'upper') return 'Up';
  if (p.slot === 'lower') return 'Low';
  if (p.slot === 'cardio1') return 'Int';
  if (p.slot === 'cardio2') return 'Cardio';
  if (p.events.length) return p.events[0].type === 'travel' ? 'Trip' : p.events[0].type === 'sushi' ? 'Sushi' : p.events[0].type === 'sick' ? 'Sick' : 'Game';
  if (p.mobility) return 'Mob';
  return 'Rest';
}

function LiftHome() {
  const today = useToday();
  const ctx = useCtx(today);
  const [view, setView] = useState<'week' | 'month'>('week');
  const [offset, setOffset] = useState(0);
  const [monthOff, setMonthOff] = useState(0);
  const wDates = useMemo(() => weekDates(addDays(today, offset * 7)), [today, offset]);
  const md = useMemo(() => { const d = fromISO(today); d.setMonth(d.getMonth() + monthOff, 1); return { y: d.getFullYear(), m: d.getMonth() }; }, [today, monthOff]);
  const mDates = useMemo(() => monthGrid(md.y, md.m), [md]);
  const preRotation = ctx ? weekDates(today)[6] < ctx.settings.rotationStart : false;
  const thisWeek = useMemo(() => weekDates(preRotation ? addDays(today, 7) : today), [today, preRotation]);
  const plans = usePlans(ctx, [...new Set([...wDates, ...mDates, ...thisWeek])]);
  const custom = useLiveQuery(() => db.customExercises.toArray(), []) ?? [];
  const lighter = useLiveQuery(() => db.kv.get('lighterWeek'), []);
  if (!ctx || !plans) return null;
  const tw = thisWeek.map((d) => plans[d]);
  const upper = tw.find((p) => p.slot === 'upper' && p.splitDay)?.splitDay ?? tw.find((p) => p.sessions.some((s) => s.kind === 'split' && s.splitDay && s.splitDay % 2))?.splitDay;
  const lower = tw.find((p) => p.slot === 'lower' && p.splitDay)?.splitDay ?? tw.find((p) => p.sessions.some((s) => s.kind === 'split' && s.splitDay && s.splitDay % 2 === 0))?.splitDay;
  const shown = wDates.map((d) => plans[d]);
  const plannedCount = shown.filter((p) => p.isLift || p.cardio || p.status === 'replaced').length;
  const doneCount = shown.filter((p) => p.status === 'done' || p.status === 'replaced').length;
  const sets = weeklyMuscleSets(ctx.sessions, today, custom);
  const latSets = sets.sideDelts ?? 0;
  const satDone = tw.find((p) => dow(p.date) === 6)?.status === 'done';

  return (
    <div>
      <div className="header">
        <div><div className="small muted">Lift</div><h1>{preRotation ? 'Next week' : 'This week'}: {upper ? `Day ${upper}` : 'upper skipped'} + {lower ? `Day ${lower}` : 'lower skipped'}</h1></div>
      </div>
      <div className="pill-nav">
        <button className="chip" onClick={() => nav('/lift/maxes')}><Icon name="trophy" size={14} />Maxes</button>
        <button className="chip" onClick={() => nav('/lift/history')}><Icon name="chart" size={14} />History</button>
        <button className="chip" onClick={() => nav('/lift/templates')}><Icon name="list" size={14} />Templates</button>
        <button className="chip" onClick={() => nav('/lift/events')}><Icon name="cal" size={14} />Events</button>
        <button className="chip" onClick={() => nav(`/lift/custom?date=${today}`)}><Icon name="plus" size={14} />Log a different workout</button>
      </div>

      {lighter?.value?.week === weekStart(today) && <div className="card warn small"><b>Lighter week suggested.</b> Many exercises stalled or dropped. Do 1 set each and stop 2-3 reps short this week instead of adding weight.</div>}

      <div className="card">
        <div className="row between mb">
          <Seg value={view} onChange={setView} options={[{ v: 'week', label: 'Week' }, { v: 'month', label: 'Month' }]} />
        </div>
        {view === 'week' ? (
          <>
            <div className="row between mb">
              <button className="icon-btn plain" onClick={() => setOffset(offset - 1)}><Icon name="left" /></button>
              <div className="center"><div className="b">{fmtShort(wDates[0])} - {fmtShort(wDates[6])}</div><div className="tiny muted">{doneCount}/{plannedCount} done ({plannedCount ? Math.round((doneCount / plannedCount) * 100) : 0}%)</div></div>
              <button className="icon-btn plain" onClick={() => setOffset(offset + 1)}><Icon name="right" /></button>
            </div>
            <Bar value={doneCount} goal={Math.max(1, plannedCount)} color="var(--good)" />
            <div className="list mt">
              {shown.map((p) => (
                <button key={p.date} className="li" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left' }} onClick={() => nav(`/lift/day/${p.date}`)}>
                  <div style={{ width: 40 }} className="center"><div className="tiny muted">{DOW_SHORT[dow(p.date)]}</div><div className={`b ${p.date === today ? '' : ''}`} style={{ color: p.date === today ? 'var(--accent)' : undefined }}>{fromISO(p.date).getDate()}</div></div>
                  <span className="dot" style={{ background: statusColor(p) }} />
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="b ellip">{p.restDay ? 'Rest day' : p.label}</div>
                    <div className="tiny muted ellip">{[p.practice ? 'Practice' : '', ...p.events.map((e) => e.title), p.note ?? ''].filter(Boolean).join(' | ')}</div>
                  </div>
                  <StatusChip p={p} />
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="row between mb">
              <button className="icon-btn plain" onClick={() => setMonthOff(monthOff - 1)}><Icon name="left" /></button>
              <div className="b">{MONTHS_LONG[md.m]} {md.y}</div>
              <button className="icon-btn plain" onClick={() => setMonthOff(monthOff + 1)}><Icon name="right" /></button>
            </div>
            <div className="cal">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="cal-h">{d}</div>)}
              {mDates.map((d) => {
                const p = plans[d];
                return (
                  <button key={d} className={`cal-d ${fromISO(d).getMonth() !== md.m ? 'out' : ''} ${d === today ? 'today' : ''}`} onClick={() => nav(`/lift/day/${d}`)}>
                    <div className="row between"><span className="b">{fromISO(d).getDate()}</span>{(p.status === 'done' || p.status === 'replaced') && <span style={{ color: statusColor(p) }}><Icon name="check" size={12} stroke={3} /></span>}</div>
                    <div className="row" style={{ gap: 3 }}><span className="dot" style={{ background: statusColor(p) }} /><span className="ellip" style={{ fontSize: 10.5 }}>{shortLabel(p)}</span></div>
                    {p.practice && <div style={{ fontSize: 9.5 }} className="muted">Prac</div>}
                  </button>
                );
              })}
            </div>
            <div className="row wrap tiny muted mt" style={{ gap: 10 }}>
              {[['var(--accent)', 'Lift'], ['var(--carbs)', 'Cardio'], ['var(--good)', 'Done'], ['var(--custom)', 'Outside / replaced'], ['var(--bad)', 'Missed'], ['var(--fat)', 'Event']].map(([c, l]) => <span key={l} className="row" style={{ gap: 4 }}><span className="dot" style={{ background: c }} />{l}</span>)}
            </div>
          </>
        )}
      </div>

      {satDone && latSets < 10 && <div className="card small"><b>Side delts at {latSets}/10 sets.</b> Optional: a 10-min lateral-raise finisher (3-4 sets) after Sunday cardio.</div>}

      <div className="card">
        <div className="card-h"><h3>V-taper sets this week</h3><span className="tiny muted">split + school + outside</span></div>
        {MUSCLE_TARGETS.filter((m) => VTAPER_KEYS.includes(m.key)).map((m) => <SetBar key={m.key} label={m.label} n={sets[m.key] ?? 0} lo={m.lo} hi={m.hi} />)}
      </div>
      <div className="card">
        <div className="card-h"><h3>All muscles</h3></div>
        {MUSCLE_TARGETS.filter((m) => !VTAPER_KEYS.includes(m.key)).map((m) => <SetBar key={m.key} label={m.label} n={sets[m.key] ?? 0} lo={m.lo} hi={m.hi} />)}
      </div>
    </div>
  );
}

function SetBar({ label, n, lo, hi }: { label: string; n: number; lo: number; hi: number }) {
  const color = n >= lo && n <= hi ? 'var(--good)' : n > hi ? 'var(--fat)' : 'var(--accent)';
  return (
    <div className="mb">
      <div className="row between small"><span>{label}</span><span className="num muted">{n} / {lo}-{hi}</span></div>
      <Bar value={n} goal={hi} color={color} lo={lo} hi={hi} />
    </div>
  );
}

export function StatusChip({ p }: { p: DayPlan }) {
  const map: Record<string, [string, string]> = { done: ['good', 'Done'], missed: ['bad', 'Missed'], replaced: ['custom', 'Replaced'], skipped: ['', 'Skipped'], moved: ['', 'Moved'], planned: ['', ''], rest: ['', ''], partial: ['warn', 'Partial'] };
  const [cls, txt] = map[p.status] ?? ['', ''];
  const extra = p.sessions.some((s) => s.relation === 'extra' && s.status === 'done');
  if (!txt && !extra) return null;
  return <span className={`chip ${extra && !txt ? 'custom' : cls}`}>{txt || 'Extra'}</span>;
}

function DayScreen({ date }: { date: string }) {
  const today = useToday();
  const ctx = useCtx(today);
  const plans = usePlans(ctx, [date]);
  const p = plans?.[date];
  if (!ctx || !p) return null;
  return (
    <div>
      <SubHeader title={fmtLong(date)} />
      <div className="card accent">
        <div className="small muted">{p.dayType}{p.practice && p.dayType !== 'Practice' ? ' | practice' : ''}</div>
        <h2>{p.restDay ? 'Rest day' : p.label}</h2>
        {p.note && <div className="small muted mt">{p.note}</div>}
        {p.cardio && <div className="small mt">{p.cardio.name}: {p.cardio.summary}<div className="muted tiny">{p.cardio.settings}</div></div>}
        {p.mobility && <div className="small mt">{p.mobility}</div>}
        <div className="row wrap mt" style={{ gap: 8 }}>
          {p.isLift && p.status !== 'done' && date >= today && <button className="btn primary sm" onClick={() => nav(`/lift/start?date=${date}`)}>Start</button>}
          {p.cardio && p.status !== 'done' && date <= today && <button className="btn primary sm" onClick={() => nav(`/lift/cardio?date=${date}`)}>Log cardio</button>}
          <button className="btn sm" onClick={() => nav(`/lift/custom?date=${date}`)}>Log a different workout</button>
          {date >= today && (p.isLift || p.cardio) && !p.restDay && <button className="btn sm ghost" onClick={async () => toast(await restToday(ctx, date))}>Rest this day</button>}
          {p.restDay && <button className="btn sm ghost" onClick={() => undoRest(date)}>Undo rest</button>}
        </div>
      </div>
      {p.events.map((e) => <div key={e.id} className="card small"><b>{e.title}</b> ({EVENT_LABEL[e.type]}) {e.note}</div>)}
      {p.banners.map((b, i) => <div key={i} className="card small muted">{b}</div>)}
      {p.splitDay && (p.slot === 'upper' || p.slot === 'lower') && (
        <div className="card"><h3 className="mb">{SPLIT_BASE[p.splitDay].name}</h3><div className="small muted">{SPLIT_BASE[p.splitDay].focus}. Every exercise 2 x 7-10, tempo 3-1-1-0, plus V-taper add-ons.</div></div>
      )}
      <h3 className="mb mt2">Sessions</h3>
      {p.sessions.length === 0 && <Empty>Nothing logged.</Empty>}
      {p.sessions.map((s) => (
        <button key={s.id} className="card" style={{ width: '100%', textAlign: 'left', borderColor: s.kind === 'custom' ? 'rgba(179,140,255,0.5)' : undefined }} onClick={() => nav(`/lift/session/${s.id}`)}>
          <div className="row between"><div className="b">{s.name}</div><span className={`chip ${s.kind === 'custom' ? 'custom' : s.status === 'done' ? 'good' : ''}`}>{s.relation === 'replaced' ? 'Replaced plan' : s.relation === 'extra' ? 'Extra' : s.status === 'done' ? 'Done' : 'In progress'}</span></div>
          <div className="small muted">{s.kind === 'cardio' ? `${s.cardio?.minutes} min | ${s.cardio?.whoopKcal ?? s.cardio?.machineKcal ?? '?'} kcal` : s.exercises.map((e) => e.name).join(', ')}</div>
        </button>
      ))}
    </div>
  );
}

function EventsScreen() {
  const events = useLiveQuery(() => db.events.orderBy('start').toArray(), []) ?? [];
  const [open, setOpen] = useState(false);
  const [ev, setEv] = useState<CalEvent>({ type: 'game', title: 'Game', start: '', end: '' });
  const today = useToday();
  return (
    <div>
      <SubHeader title="Events" right={<button className="btn sm primary" onClick={() => { setEv({ type: 'game', title: 'Game', start: today, end: today }); setOpen(true); }}><Icon name="plus" size={16} />Add</button>} />
      <p className="small muted">Events rewrite that week automatically: no lower lift or hard cardio the day before games, no Friday intervals in game weeks, travel skips lifts (walking counts), and sushi mode reserves dinner macros.</p>
      {events.length === 0 && <Empty>No events.</Empty>}
      <div className="list card">
        {events.map((e) => (
          <div key={e.id} className="li">
            <div className="grow"><div className="b">{e.title}</div><div className="small muted">{EVENT_LABEL[e.type]} | {fmtShort(e.start)}{e.end !== e.start ? ` - ${fmtShort(e.end)}` : ''}</div></div>
            <button className="icon-btn plain" onClick={() => { setEv(e); setOpen(true); }}><Icon name="edit" size={18} /></button>
            <button className="icon-btn plain" onClick={() => db.events.delete(e.id!)}><Icon name="trash" size={18} /></button>
          </div>
        ))}
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title={ev.id ? 'Edit event' : 'New event'}>
        <div className="col">
          <label className="field">Type
            <select className="input" value={ev.type} onChange={(e) => { const t = e.target.value as EventType; setEv({ ...ev, type: t, title: ev.title && !Object.values(EVENT_LABEL).includes(ev.title) && ev.title !== 'Game' ? ev.title : EVENT_LABEL[t] }); }}>
              {(Object.keys(EVENT_LABEL) as EventType[]).map((t) => <option key={t} value={t}>{EVENT_LABEL[t]}</option>)}
            </select>
          </label>
          <label className="field">Title<input className="input" value={ev.title} onChange={(e) => setEv({ ...ev, title: e.target.value })} /></label>
          <div className="grid2">
            <label className="field">Start<input className="input" type="date" value={ev.start} onChange={(e) => setEv({ ...ev, start: e.target.value, end: ev.end < e.target.value ? e.target.value : ev.end })} /></label>
            <label className="field">End<input className="input" type="date" value={ev.end} onChange={(e) => setEv({ ...ev, end: e.target.value })} /></label>
          </div>
          <label className="field">Note<input className="input" value={ev.note ?? ''} onChange={(e) => setEv({ ...ev, note: e.target.value })} /></label>
          <button className="btn primary block" disabled={!ev.start || !ev.end} onClick={async () => { await db.events.put(ev); setOpen(false); toast('Event saved - schedule updated'); }}>Save</button>
        </div>
      </Sheet>
    </div>
  );
}

export { isCardioSlot };
