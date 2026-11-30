import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getKV, setKV } from '../db';
import { Icon } from '../components/Icon';
import { SubHeader } from '../components/ui';
import type { DayPlan } from '../lib/schedule';
import { dayTypeColor } from '../lib/colors';
import { useToday, useCtx } from '../lib/hooks';
import { streakData } from '../lib/daydata';
import { MILESTONES, type StreakMark } from '../lib/streaks';
import { weekDates, DOW_SHORT, dow, fmtShort, monthGrid, fromISO, MONTHS_LONG } from '../lib/dates';
import { nav } from '../lib/router';
import type { Ctx } from '../lib/schedule';

export function useStreak(ctx: Ctx | undefined) {
  return useLiveQuery(async () => (ctx ? streakData(ctx) : undefined), [ctx]);
}

const ICON: Record<StreakMark, string | null> = { counted: 'check', protected: 'shield', freeze: 'snowflake', missed: null, pending: null, none: null };

export function StreakStrip({ marks, today, perfect, plans }: { marks: Record<string, StreakMark>; today: string; perfect?: Record<string, boolean>; plans?: Record<string, DayPlan> }) {
  return (
    <div className="streak-strip">
      {weekDates(today).map((d) => {
        const m: StreakMark = d > today ? 'none' : marks[d] ?? 'none';
        const gold = !!perfect?.[d];
        const cls = gold ? 'perfect' : d === today && m !== 'counted' ? 'pending' : m === 'none' ? '' : m;
        const icon = gold ? 'flame' : ICON[m];
        return (
          <div key={d} className="center">
            <div className="tiny muted" style={{ marginBottom: 4 }}>{DOW_SHORT[dow(d)][0]}</div>
            <div className={`streak-dot ${cls}`} title={gold ? 'Perfect day' : m}>{icon && <Icon name={icon} size={16} stroke={2.4} />}</div>
            {plans?.[d] && <div className="type-bar" style={{ background: dayTypeColor(plans[d]) }} />}
          </div>
        );
      })}
    </div>
  );
}

/** Fable-style streak card (top of Lift Day view and Food > Meals). */
export function StreakCard() {
  const today = useToday();
  const ctx = useCtx(today);
  const s = useStreak(ctx);
  if (!s) return null;
  const n = s.main.current;
  const todayDone = s.main.marks[today] === 'counted';
  const evening = new Date().getHours() >= 17;
  const risk = !todayDone && evening && n > 0;
  const protein = Math.round(s.todayTotals?.p ?? 0);
  return (
    <button className="card" style={{ width: '100%', textAlign: 'left' }} onClick={() => nav('/goal/streak')}>
      <div className="row">
        <span style={{ color: n > 0 ? 'var(--accent)' : 'var(--muted)' }}><Icon name="flame" size={34} stroke={2} /></span>
        <div className="grow">
          <div className="big-key" style={{ fontSize: 30 }}>{n} day streak</div>
          <div className="small muted">{todayDone ? 'Today counts. Nice work.' : s.todayNeed}</div>
        </div>
        {s.main.freezes > 0 && <span className="chip" style={{ color: 'var(--carbs)' }}><Icon name="snowflake" size={14} />{s.main.freezes}</span>}
      </div>
      <StreakStrip marks={s.main.marks} today={today} perfect={s.perfect} plans={s.plans} />
      {risk && <div className="small mt" style={{ color: 'var(--fat)' }}>{protein < 160 ? `Log dinner to keep your ${n}-day streak.` : `Finish today's plan to keep your ${n}-day streak.`}</div>}
    </button>
  );
}

export function StreakScreen() {
  const today = useToday();
  const ctx = useCtx(today);
  const s = useStreak(ctx);
  const earned = useLiveQuery(() => getKV<{ n: number; date: string }[]>('milestones', []), []) ?? [];
  const [month, setMonth] = useState(0);
  if (!s) return null;
  const d0 = fromISO(today); d0.setMonth(d0.getMonth() + month, 1);
  const grid = monthGrid(d0.getFullYear(), d0.getMonth());
  const mini = [['Protein (160 g+)', s.protein], ['Logging', s.logged], ['Workouts', s.workout], ['Weekly weigh-in', s.weigh]] as const;
  return (
    <div>
      <SubHeader title="Streak" />
      <div className="card accent center">
        <span style={{ color: 'var(--accent)' }}><Icon name="flame" size={48} /></span>
        <div className="big-key">{s.main.current}</div>
        <div className="muted">day streak</div>
        <div className="grid3 mt">
          <div><div className="b" style={{ fontSize: 22 }}>{s.main.longest}</div><div className="small muted">Longest</div></div>
          <div><div className="b" style={{ fontSize: 22 }}>{s.main.total}</div><div className="small muted">On-plan days</div></div>
          <div><div className="b" style={{ fontSize: 22 }}>{s.main.freezes}/2</div><div className="small muted">Freezes</div></div>
        </div>
        <StreakStrip marks={s.main.marks} today={today} perfect={s.perfect} plans={s.plans} />
        <div className="row mt" style={{ justifyContent: 'center', gap: 8 }} data-testid="perfect-days"><span style={{ color: 'var(--gold)' }}><Icon name="flame" size={20} /></span><span className="b">{s.perfectCount} perfect day{s.perfectCount === 1 ? '' : 's'}</span><span className="small muted">(all 5 checkmarks)</span></div>
      </div>
      <div className="card small">
        A day counts when you do the day's plan (lift, cardio, or check off rest/practice) <b>and</b> hit 160 g protein. Games, tournaments, travel, sick days and checked-off rest days are protected (shield). Every 7 counted days earns a freeze (max 2), used automatically on a missed day. A gold flame is a perfect day: all 5 of today's checkmarks (workout, protein, water, food, sleep). Water and sleep never break the streak.
      </div>
      <div className="card">
        <div className="row between mb"><button className="icon-btn plain" onClick={() => setMonth(month - 1)}><Icon name="left" /></button><b>{MONTHS_LONG[d0.getMonth()]} {d0.getFullYear()}</b><button className="icon-btn plain" onClick={() => setMonth(month + 1)}><Icon name="right" /></button></div>
        <div className="cal">
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <div key={i} className="cal-h">{d}</div>)}
          {grid.map((d) => {
            const m = s.main.marks[d] ?? 'none';
            const out = fromISO(d).getMonth() !== d0.getMonth();
            return <div key={d} className="center" style={{ opacity: out ? 0.3 : 1, padding: '4px 0' }}>
              <div className={`streak-dot ${d === today && m !== 'counted' ? 'pending' : m === 'none' ? '' : m}`} style={{ maxWidth: 34 }}>{ICON[m] ? <Icon name={m === 'counted' ? 'flame' : ICON[m]!} size={15} /> : <span className="tiny">{fromISO(d).getDate()}</span>}</div>
            </div>;
          })}
        </div>
      </div>
      <h3 className="mb">Mini streaks</h3>
      <div className="grid2">{mini.map(([l, v]) => <div key={l} className="card"><div className="small muted">{l}</div><div className="big-key" style={{ fontSize: 30 }}>{v.current}</div><div className="small muted">Best {v.best}</div></div>)}</div>
      <h3 className="mb">Milestones</h3>
      <div className="card">
        <div className="grid4">
          {MILESTONES.map((n) => {
            const e = earned.find((x) => x.n === n);
            return <div key={n} className="center" style={{ opacity: e ? 1 : 0.35, padding: '6px 0' }}><div style={{ color: e ? 'var(--accent)' : 'var(--muted)' }}><Icon name="trophy" size={26} /></div><div className="b">{n}</div><div className="tiny muted">{e ? fmtShort(e.date) : 'days'}</div></div>;
          })}
        </div>
      </div>
    </div>
  );
}

/** Watches for newly reached milestones and celebrates once (subtle, no sound). */
export function MilestoneHost() {
  const today = useToday();
  const ctx = useCtx(today);
  const s = useStreak(ctx);
  const [show, setShow] = useState<number | null>(null);
  useEffect(() => {
    if (!s) return;
    (async () => {
      const earned = await getKV<{ n: number; date: string }[]>('milestones', []);
      const fresh = s.main.milestones.filter((m) => !earned.some((e) => e.n === m.n && e.date === m.date));
      if (!fresh.length) return;
      await setKV('milestones', [...earned.filter((e) => !fresh.some((f) => f.n === e.n)), ...fresh]);
      const latest = fresh[fresh.length - 1];
      if (latest.date === today) { setShow(latest.n); setTimeout(() => setShow(null), 3200); }
    })();
  }, [s?.main.current]);
  if (show == null) return null;
  // no confetti or animation: a plain note
  return <div className="toast" role="status" style={{ bottom: 'calc(var(--safe-bottom) + 140px)' }}><span style={{ color: 'var(--accent)' }}><Icon name="flame" size={18} /></span>{show}-day streak</div>;
}

export { db };
