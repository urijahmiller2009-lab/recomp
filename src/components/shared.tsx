import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { Icon } from './Icon';
import { Ring, Sheet, Bar } from './ui';
import type { Macros } from '../types';
import type { Targets } from '../lib/macros';
import { physiqueScore } from '../lib/analysis';
import { streak } from '../lib/macros';
import { dailyTotals } from '../lib/macros';
import { addDays } from '../lib/dates';

export function MacroRings({ eaten, t, logged = true }: { eaten: Macros; t: Targets; logged?: boolean }) {
  const left = t.kcal - eaten.kcal;
  return (
    <div className="card">
      <div className="row between small muted mb">
        <span>Goal {t.kcal}</span><span>-</span><span>Food {Math.round(eaten.kcal)}</span><span>=</span>
        <span className="b" style={{ color: left < 0 ? 'var(--fat)' : 'var(--text)' }}>{logged ? `${Math.round(left)} left` : 'Not logged'}</span>
      </div>
      <Bar value={eaten.kcal} goal={t.kcal} color={eaten.kcal > t.kcal * 1.05 ? 'var(--fat)' : 'var(--accent)'} />
      <div className="row mt" style={{ justifyContent: 'space-around', alignItems: 'center' }}>
        <Ring value={eaten.p} goal={t.p} color="var(--protein)" size={118} stroke={12}
          label={<><div className="big-num num">{Math.round(eaten.p)}</div><div className="tiny muted">of {t.p} g protein</div></>} />
        <div className="col" style={{ gap: 10 }}>
          <Ring value={eaten.c} goal={t.c} color="var(--carbs)" size={64} stroke={7} label={<div className="small b num">{Math.round(eaten.c)}</div>} />
          <div className="tiny muted center" style={{ marginTop: -6 }}>Carbs {t.c} g</div>
        </div>
        <div className="col" style={{ gap: 10 }}>
          <Ring value={eaten.f} goal={t.f} color="var(--fat)" size={64} stroke={7} label={<div className="small b num">{Math.round(eaten.f)}</div>} />
          <div className="tiny muted center" style={{ marginTop: -6 }}>Fat {t.f} g</div>
        </div>
      </div>
      <div className="tiny muted center mt">Protein {Math.max(0, Math.round(t.p - eaten.p))} g to go{t.guardrail ? ' | guardrail calorie boost on' : ''}</div>
    </div>
  );
}

export function useProteinStreak(today: string) {
  return useLiveQuery(async () => {
    const diary = await db.diary.where('date').aboveOrEqual(addDays(today, -365)).toArray();
    const tot = dailyTotals(diary);
    const dates = Object.keys(tot);
    const p = streak(dates, (d) => tot[d].p >= 160, today);
    const logged = streak(dates, (d) => tot[d].kcal > 0, today);
    return { protein: p, logged };
  }, [today]);
}

export function PhysiqueCard({ today }: { today: string }) {
  const [open, setOpen] = useState(false);
  const st = useProteinStreak(today);
  const data = useLiveQuery(async () => ({ meas: await db.measurements.toArray(), prs: await db.prs.toArray() }), []);
  if (!data || !st) return null;
  const { score, parts } = physiqueScore(data.meas, st.protein.current, data.prs, today);
  return (
    <>
      <button className="card" style={{ width: '100%', textAlign: 'left' }} onClick={() => setOpen(true)}>
        <div className="row between">
          <div><div className="small muted">Physique score</div><div className="big-num num">{score ?? '--'}<span className="small muted"> / 100</span></div></div>
          <Icon name="info" className="muted" />
        </div>
        <div className="grid2 mt">
          {parts.map((p) => (
            <div key={p.key} className="row" style={{ gap: 6 }}>
              <span style={{ color: p.good == null ? 'var(--muted)' : p.good ? 'var(--good)' : 'var(--fat)' }}><Icon name={p.arrow === 'up' ? 'arrowUp' : p.arrow === 'down' ? 'arrowDown' : 'arrowRight'} size={18} /></span>
              <div className="grow"><div className="tiny muted">{p.label}</div><div className="small b">{p.value}</div></div>
            </div>
          ))}
        </div>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="How the score works">
        <p className="small muted">Four parts, 25 points each. It only compares you to your own past numbers, never to anyone else.</p>
        <div className="list">
          {parts.map((p) => <div key={p.key} className="li" style={{ alignItems: 'flex-start' }}><div className="grow"><div className="b">{p.label}: {Math.round(p.points)}/25</div><div className="small muted">{p.explain}</div></div></div>)}
        </div>
        <p className="tiny muted">Parts with no data yet count as 12.5 (neutral).</p>
      </Sheet>
    </>
  );
}
