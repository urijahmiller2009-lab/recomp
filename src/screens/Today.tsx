import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, setKV, getKV } from '../db';
import { Icon } from '../components/Icon';
import { NumInput, Sheet } from '../components/ui';
import { MacroRings, PhysiqueCard } from '../components/shared';
import { askRating } from '../components/RateMeal';
import { useToday, useCtx, usePlans, useEngine, targetsFor, toast } from '../lib/hooks';
import { fmtLong, fmtShort, dow, addDays, weekStart } from '../lib/dates';
import { findMissedSplits, type DayPlan } from '../lib/schedule';
import { restToday, undoRest, resolveMissed } from '../lib/scheduleActions';
import { sumMacros } from '../lib/macros';
import { getDayPlan, swapSuggestion, logSuggestion } from '../lib/plannerStore';
import { parsePick, templateMacros, type PlannerInput } from '../lib/food';
import { SPLIT_BASE, EX_BY_ID } from '../data/exercises';
import { nav } from '../lib/router';
import { MEALS, MEAL_LABEL, type PlanDay } from '../types';
import { repsDroppingTwice } from '../lib/progression';
import { exerciseHistory } from '../lib/analysis';

const TYPE_CHIP: Record<string, string> = { Practice: 'on', Lift: 'on', Cardio: '', Rest: '', Tournament: 'warn', Game: 'warn', Travel: 'custom', Sick: 'bad' };

export function TodayScreen() {
  const today = useToday();
  const ctx = useCtx(today);
  const plans = usePlans(ctx, [today]);
  const engine = useEngine(today);
  const plan = plans?.[today];
  const diary = useLiveQuery(() => db.diary.where('date').equals(today).toArray(), [today]) ?? [];
  const water = useLiveQuery(() => db.water.get(today), [today]);
  const weighIn = useLiveQuery(() => db.weighIns.get(today), [today]);
  const targets = useLiveQuery(() => db.targets.toArray(), []) ?? [];
  const [msg, setMsg] = useState<string | null>(null);
  const [lastSeen, setLastSeen] = useState<string | null>(null);

  useEffect(() => { getKV<string | null>('lastOpen', null).then((v) => { setLastSeen(v); setKV('lastOpen', today); }); }, [today]);

  if (!ctx || !plan) return <div className="muted center mt2">Loading...</div>;
  const t = targetsFor(ctx.settings, plan, engine);
  const eaten = sumMacros(diary);
  const missed = findMissedSplits(ctx);
  const hour = new Date().getHours();
  const d = dow(today);

  return (
    <div>
      <div className="header">
        <div>
          <div className="small muted">{fmtLong(today)}</div>
          <div className="row" style={{ gap: 8, marginTop: 2 }}>
            <h1>Today</h1>
            <span className={`chip ${TYPE_CHIP[plan.dayType] ?? ''}`}>{plan.restDay ? 'Rest' : plan.dayType}</span>
          </div>
        </div>
        <button className="icon-btn" onClick={() => nav('/settings')} aria-label="Settings"><Icon name="settings" /></button>
      </div>

      {missed.map((m) => (
        <div key={m.date} className="card warn">
          <div className="b">You missed Day {m.splitDay} ({fmtShort(m.date)})</div>
          <div className="small muted">It stays next in line. What do you want to do?</div>
          <div className="row wrap mt" style={{ gap: 8 }}>
            <button className="btn sm primary" onClick={async () => toast(await resolveMissed(ctx, m, 'today'))}>Do it today</button>
            <button className="btn sm" onClick={async () => toast(await resolveMissed(ctx, m, 'move'))}>Move to next free day</button>
            <button className="btn sm ghost" onClick={async () => toast(await resolveMissed(ctx, m, 'skip'))}>Skip it</button>
          </div>
        </div>
      ))}

      {engine?.guard.active && (
        <div className="card warn"><div className="row"><Icon name="alert" /><div className="grow"><div className="b">Eat more - you're cutting too fast</div><div className="small muted">{engine.guard.reason} Calories are raised by {ctx.settings.guardrailBoost} (from carbs) until the trend is back in range.</div></div></div></div>
      )}

      {plan.banners.map((b, i) => <div key={i} className="card accent small">{b}{b.startsWith('Sushi') && <button className="btn sm primary mt block" onClick={() => nav('/food/sushi')}>Open sushi mode</button>}</div>)}

      <Prompts today={today} plan={plan} hour={hour} weighed={!!weighIn} lastSeen={lastSeen} />

      <RestSuggestion today={today} />

      <LiftCard plan={plan} targets={targets} onRest={async () => setMsg(await restToday(ctx, today))} onUndoRest={() => undoRest(today)} />
      {msg && <div className="card small good">{msg}</div>}

      {(plan.practice || plan.reminders.length > 0 || plan.optional || plan.mobility) && (
        <div className="card">
          {plan.practice && <div className="row b mb"><Icon name="run" size={20} />{plan.practiceNote ?? 'Practice'}</div>}
          {plan.mobility && <div className="small mb">{plan.mobility}</div>}
          {plan.reminders.map((r, i) => <div key={i} className="small muted" style={{ padding: '3px 0' }}>- {r}</div>)}
          {plan.optional && <div className="small muted">- {plan.optional}</div>}
        </div>
      )}

      <MacroRings eaten={eaten} t={t} logged={diary.length > 0} />

      <Suggestions plan={plan} t={t} diaryCount={diary.length} />

      <div className="card">
        <div className="card-h"><h3>Food diary</h3><button className="btn sm" onClick={() => nav(`/food?date=${today}`)}>Open</button></div>
        <div className="list">
          {MEALS.map((m) => {
            const xs = diary.filter((e) => e.meal === m);
            const mm = sumMacros(xs);
            return (
              <button key={m} className="li" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left' }} onClick={() => nav(`/food/add?meal=${m}&date=${today}`)}>
                <div className="grow"><div className="b">{MEAL_LABEL[m]}</div><div className="small muted ellip">{xs.length ? xs.map((x) => x.name).join(', ') : m === 'dinner' ? "Mom's dinner: quick-add macros" : 'Tap to log'}</div></div>
                <div className="small num muted">{xs.length ? `${Math.round(mm.kcal)} kcal | ${Math.round(mm.p)} P` : ''}</div>
                <Icon name="plus" size={18} />
              </button>
            );
          })}
        </div>
      </div>

      <div className="card">
        <div className="row between">
          <div className="row"><Icon name="water" /><div><div className="b">Water</div><div className="small muted num">{water?.oz ?? 0} / {t.water} oz</div></div></div>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn sm" onClick={() => db.water.put({ date: today, oz: Math.max(0, (water?.oz ?? 0) - 16) })}>-16</button>
            <button className="btn sm primary" onClick={() => db.water.put({ date: today, oz: (water?.oz ?? 0) + 16 })}>+16 oz</button>
          </div>
        </div>
        <div className="bar mt"><i style={{ width: `${Math.min(100, ((water?.oz ?? 0) / t.water) * 100)}%`, background: 'var(--carbs)' }} /></div>
      </div>

      <PhysiqueCard today={today} />
      <BackupReminder lastExport={ctx.settings.lastExport} />
      <div className="tiny muted center mt">Maintenance {t.maintenance} kcal{engine?.tdee ? ' (adaptive)' : ' (starting estimate)'} | {plan.tier === 'practice' ? 'Practice-day macros' : 'Maintenance - 250'}</div>
    </div>
  );
}

function LiftCard({ plan, targets, onRest, onUndoRest }: { plan: DayPlan; targets: { exId: string; weight: number; reps: string; why: string }[]; onRest: () => void; onUndoRest: () => void }) {
  const done = plan.sessions.filter((s) => s.status === 'done');
  const inProg = plan.sessions.find((s) => s.status === 'in-progress');
  const split = plan.splitDay && (plan.slot === 'upper' || plan.slot === 'lower') ? SPLIT_BASE[plan.splitDay] : null;
  const tmap = Object.fromEntries(targets.map((t) => [t.exId, t]));
  const nexts = split ? split.ex.map((id) => ({ id, t: tmap[id] })).filter((x) => x.t).slice(0, 4) : [];
  const canRest = (plan.isLift || plan.cardio) && plan.status !== 'done' && !plan.restDay;
  return (
    <div className="card accent">
      <div className="card-h">
        <div className="grow"><div className="small muted">{plan.isLift ? 'Lift' : plan.cardio ? 'Cardio' : 'Training'}</div><h2>{plan.restDay ? 'Rest day' : plan.label}</h2></div>
        {plan.status === 'done' && <span className="chip good"><Icon name="check" size={14} />Done</span>}
        {plan.status === 'replaced' && <span className="chip custom">Replaced</span>}
      </div>
      {plan.note && <div className="small muted mb">{plan.note}</div>}
      {plan.walkingCounts && <div className="small muted mb">Walking around campus counts as today's cardio.</div>}
      {split && plan.status !== 'done' && (
        <div className="small mb">
          {nexts.length ? nexts.map((x) => <div key={x.id} className="row between" style={{ padding: '2px 0' }}><span className="muted ellip">{EX_BY_ID[x.id]?.name}</span><span className="b num">Next: {x.t!.weight} lb x {x.t!.reps}</span></div>)
            : <span className="muted">{split.focus}. First time: pick weights you can do 8-10 times.</span>}
        </div>
      )}
      {plan.cardio && plan.status !== 'done' && <div className="small muted mb">{plan.cardio.name}: {plan.cardio.summary}</div>}
      <div className="row wrap" style={{ gap: 8 }}>
        {inProg && <button className="btn primary" onClick={() => nav(`/lift/session/${inProg.id}`)}>Resume workout</button>}
        {!inProg && plan.isLift && plan.status !== 'done' && !plan.restDay && <button className="btn primary" onClick={() => nav(`/lift/start?date=${plan.date}`)}><Icon name="play" size={18} />Start</button>}
        {!inProg && plan.cardio && plan.status !== 'done' && !plan.restDay && <button className="btn primary" onClick={() => nav(`/lift/cardio?date=${plan.date}`)}><Icon name="timer" size={18} />Start cardio</button>}
        <button className="btn sm" onClick={() => nav(`/lift/custom?date=${plan.date}`)}>Log a different workout</button>
        {canRest && <button className="btn sm ghost" onClick={onRest}><Icon name="moon" size={16} />Rest today</button>}
        {plan.restDay && <button className="btn sm ghost" onClick={onUndoRest}>Undo rest</button>}
      </div>
      {done.length > 0 && <div className="small muted mt">{done.map((s) => `${s.name}${s.relation === 'extra' ? ' (extra)' : ''}`).join(', ')}</div>}
    </div>
  );
}

function Prompts({ today, plan, hour, weighed, lastSeen }: { today: string; plan: DayPlan; hour: number; weighed: boolean; lastSeen: string | null }) {
  const [lb, setLb] = useState<number | ''>('');
  const skipKey = `skipWeigh:${today}`;
  const skipped = useLiveQuery(() => db.kv.get(skipKey), [skipKey]);
  const checkin = useLiveQuery(() => db.checkins.get(weekStart(addDays(today, -0))), [today]);
  const meas = useLiveQuery(() => db.measurements.get(today), [today]);
  const wp = useLiveQuery(() => db.plans.where('weekStart').equals(weekStart(addDays(today, 7))).last(), [today]);
  const d = dow(today);
  const items: JSX.Element[] = [];
  if (!weighed && !skipped && hour < 12) items.push(
    <div key="w" className="card">
      <div className="b">Morning weigh-in</div>
      <div className="small muted">After the bathroom, before eating. 3-4 mornings a week is plenty.</div>
      <div className="row mt"><NumInput value={lb} onChange={setLb} placeholder="lb" /><button className="btn primary" disabled={!lb} onClick={() => { db.weighIns.put({ date: today, lb: +lb }); toast('Saved'); }}>Save</button><button className="btn ghost" onClick={() => setKV(skipKey, true)}>Skip</button></div>
    </div>);
  if (d === 0 && hour < 14 && !meas) items.push(
    <div key="m" className="card accent"><div className="b">Sunday measurements</div><div className="small muted">Waist at the navel, shoulders at the widest point, plus optional photos.</div><button className="btn sm primary mt" onClick={() => nav('/goal/measure')}>Measure now</button></div>);
  if (d === 0 && hour >= 16 && !checkin?.done) items.push(
    <div key="c" className="card accent"><div className="b">Weekly check-in</div><div className="small muted">Review the week, 3 quick questions, and back up your data.</div><button className="btn sm primary mt" onClick={() => nav('/goal/checkin')}>Start check-in</button></div>);
  if (d === 5 && hour >= 15 && !wp) items.push(
    <div key="p" className="card"><div className="b">Plan next week</div><div className="small muted">Build Mon-Sun meals, then lock it.</div><button className="btn sm mt" onClick={() => nav('/food/plan?week=next')}>Plan next week</button></div>);
  if (d === 6 && wp?.locked) items.push(
    <div key="g" className="card"><div className="b">Grocery list is ready</div><button className="btn sm mt" onClick={() => nav('/food/grocery?week=next')}>Open grocery list</button></div>);
  if (d === 0 && hour < 18) items.push(
    <div key="prep" className="card"><div className="b">Prep day</div><div className="small muted">Batch-cook this week's lunches (under ~90 min).</div><button className="btn sm mt" onClick={() => nav('/food/prep?week=next')}>Open prep checklist</button></div>);
  if (plan.events.some((e) => e.type === 'sushi') && hour < 15) { /* banner already shown */ }
  return <>{items}</>;
}

function RestSuggestion({ today }: { today: string }) {
  const data = useLiveQuery(async () => {
    const sessions = await db.sessions.where('date').aboveOrEqual(addDays(today, -21)).toArray();
    const done = sessions.filter((s) => s.status === 'done' && s.kind !== 'cardio');
    const ids = [...new Set(done.flatMap((s) => s.exercises.map((e) => e.exId)))];
    const dropping = ids.filter((id) => repsDroppingTwice(exerciseHistory(done, id))).length;
    const last = done.sort((a, b) => b.date.localeCompare(a.date))[0];
    const r = last?.readiness;
    const poor = r && ((r.sleep ?? 8) < 6 || (r.soreness ?? 0) >= 4 || (r.whoopRecovery ?? 100) < 34) && last.date >= addDays(today, -1);
    return { dropping, poor };
  }, [today]);
  if (!data || (!data.poor && data.dropping < 2)) return null;
  return <div className="card warn small"><b>Consider a rest day.</b> {data.poor ? 'Your last check-in showed poor sleep, high soreness or low recovery.' : `${data.dropping} exercises dropped reps two sessions in a row.`} Tap "Rest today" below if you need it.</div>;
}

function Suggestions({ plan, t, diaryCount }: { plan: DayPlan; t: ReturnType<typeof targetsFor>; diaryCount: number }) {
  const [state, setState] = useState<{ day: PlanDay; fromWeek: boolean; inp: PlannerInput } | null>(null);
  const [v, setV] = useState(0);
  useEffect(() => { getDayPlan(plan, t).then(setState); }, [plan.date, t.kcal, v, plan.events.length]);
  const rows = useMemo(() => {
    if (!state) return [];
    const { day } = state;
    return [
      { slot: 'breakfast', label: 'Breakfast', pick: day.breakfast },
      { slot: 'lunch', label: 'Lunch (pack it)', pick: day.lunch },
      ...day.snacks.map((s, i) => ({ slot: `snack:${i}`, label: s.label, pick: s.t })),
    ];
  }, [state]);
  if (!state) return null;
  const { day, fromWeek, inp } = state;
  return (
    <div className="card">
      <div className="card-h"><h3>Suggested meals</h3><span className="tiny muted">{fromWeek ? 'From your weekly plan' : 'Fits today\'s macros'}</span></div>
      <div className="list">
        {rows.map((r) => {
          const { id, factor } = parsePick(r.pick);
          const tpl = inp.templates.find((x) => x.id === id);
          if (!tpl) return null;
          const m = templateMacros(tpl, inp.fk, factor);
          const logged = day.logged[r.slot];
          return (
            <div key={r.slot} className="li">
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="tiny muted">{r.label}</div>
                <div className="b ellip">{tpl.name}{factor !== 1 ? ` (x${factor})` : ''}</div>
                <div className="tiny muted num">{Math.round(m.kcal)} kcal | {Math.round(m.p)} P | {Math.round(m.c)} C | {Math.round(m.f)} F</div>
              </div>
              {logged ? <span className="chip good">Logged</span> : <>
                <button className="icon-btn" aria-label="Swap" onClick={async () => { await swapSuggestion(plan, t, day, r.slot, fromWeek); setV(v + 1); }}><Icon name="swap" size={18} /></button>
                <button className="icon-btn" aria-label="Log" style={{ color: 'var(--accent)' }} onClick={async () => { const id2 = await logSuggestion(day, r.slot, fromWeek); setV(v + 1); toast('Logged'); if (id2) askRating({ key: id2, name: tpl.name, date: plan.date }); }}><Icon name="plus" size={18} /></button>
              </>}
            </div>
          );
        })}
        <div className="li"><div className="grow"><div className="tiny muted">Dinner</div><div className="b">{day.dinner === 'sushi' ? 'Sushi (macros reserved)' : "Mom's dinner"}</div><div className="tiny muted">{day.dinner === 'sushi' ? 'Use sushi mode at the restaurant' : 'Quick-add macros after you eat'}</div></div>
          <button className="btn sm" onClick={() => nav(day.dinner === 'sushi' ? '/food/sushi' : `/food/add?meal=dinner&date=${plan.date}&tab=quick`)}>{day.dinner === 'sushi' ? 'Sushi mode' : 'Quick add'}</button></div>
      </div>
      {diaryCount === 0 && <div className="tiny muted mt">Nothing logged yet today.</div>}
    </div>
  );
}

function BackupReminder({ lastExport }: { lastExport?: number }) {
  const [hide, setHide] = useState(false);
  if (hide || (lastExport && Date.now() - lastExport < 7 * 86400000)) return null;
  return <div className="card small"><div className="row between"><span>Back up your data (weekly).</span><div className="row" style={{ gap: 6 }}><button className="btn sm" onClick={() => nav('/settings/data')}>Export</button><button className="icon-btn plain" onClick={() => setHide(true)}><Icon name="x" size={18} /></button></div></div></div>;
}
