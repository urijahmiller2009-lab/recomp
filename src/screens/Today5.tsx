// Today's 5 checkmarks (top of Food > Meals and Lift > Day) + the once-a-morning sleep check-in.
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getKV, setKV } from '../db';
import { Icon } from '../components/Icon';
import { Sheet, NumInput } from '../components/ui';
import { useToday, useCtx, act } from '../lib/hooks';
import { nav } from '../lib/router';
import { SLEEP_OPTIONS, type Check } from '../lib/checks';
import { useStreak } from './Streak';

const bus = new EventTarget();
export const openSleep = (date?: string) => bus.dispatchEvent(new CustomEvent('open', { detail: date }));

function go(path: string, anchor?: string) {
  nav(path);
  if (anchor) setTimeout(() => document.getElementById(anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 350);
}

export function FiveChecks() {
  const today = useToday();
  const ctx = useCtx(today);
  const s = useStreak(ctx);
  if (!s) return <div className="card" style={{ minHeight: 96 }} />;
  const checks: Check[] = s.todayChecks;
  const tap: Record<Check['key'], () => void> = {
    workout: () => go('/lift'), protein: () => go('/food', 'meal-breakfast'), water: () => go('/food', 'water'),
    food: () => go('/food', 'meal-breakfast'), sleep: () => openSleep(today),
  };
  const ringColor: Record<Check['key'], string> = { workout: 'var(--good)', protein: 'var(--protein)', water: 'var(--water)', food: 'var(--good)', sleep: 'var(--good)' };
  const n = checks.filter((c) => c.done).length;
  return (
    <div className="card" data-testid="five-checks">
      <div className="row between mb"><span className="small b">Today</span><span className="small muted">{n === 5 ? 'Perfect day' : `${n} of 5`}</span></div>
      <div className="five">
        {checks.map((c) => {
          const r = 24, len = 2 * Math.PI * r;
          return (
            <button key={c.key} className={c.done ? 'done' : ''} onClick={tap[c.key]} aria-label={`${c.label}: ${c.done ? 'done' : 'not done'}`}>
              <span className={`check-circle ${c.done ? 'done' : ''}`}>
                {!c.done && c.progress > 0 && (
                  <svg width="54" height="54" viewBox="0 0 54 54" style={{ position: 'absolute', inset: -3, transform: 'rotate(-90deg)' }} aria-hidden>
                    <circle cx="27" cy="27" r={r} fill="none" stroke={ringColor[c.key]} strokeWidth="3" strokeLinecap="round" strokeDasharray={`${len * c.progress} ${len}`} />
                  </svg>
                )}
                <Icon name={c.done ? 'check' : c.icon} size={c.done ? 26 : 22} stroke={c.done ? 3 : 1.8} />
              </span>
              <span className="lbl">{c.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Quick sleep picker. Opens itself once each morning if last night's sleep isn't in yet. */
export function SleepHost() {
  const today = useToday();
  const [date, setDate] = useState<string | null>(null);
  const check = useLiveQuery(() => (date ? db.dayChecks.get(date) : undefined), [date]);
  const [whoop, setWhoop] = useState<number | ''>('');
  useEffect(() => { const f = (e: Event) => setDate((e as CustomEvent).detail ?? today); bus.addEventListener('open', f); return () => bus.removeEventListener('open', f); }, [today]);
  useEffect(() => {
    if (new Date().getHours() >= 12) return;
    (async () => {
      const asked = await getKV<string>('sleepAsked', '');
      const c = await db.dayChecks.get(today);
      if (asked !== today && c?.sleepHours == null && !location.hash.includes('/gym')) { await setKV('sleepAsked', today); setDate(today); }
    })();
  }, [today]);
  useEffect(() => { setWhoop(check?.whoopSleep ?? ''); }, [check?.date]);
  if (!date) return null;
  const save = async (h: number) => {
    await act(`Sleep logged: ${h} h`, async () => { const c = (await db.dayChecks.get(date)) ?? { date }; await db.dayChecks.put({ ...c, date, sleepHours: h, whoopSleep: whoop === '' ? undefined : whoop }); });
    setDate(null);
  };
  return (
    <Sheet open onClose={() => setDate(null)} title="How long did you sleep?">
      <div className="small muted mb">Last night. Tap one.</div>
      <label className="field mb">WHOOP sleep hours (optional, fill in first)<NumInput value={whoop} onChange={setWhoop} placeholder="e.g. 7.4" /></label>
      <div className="grid4" style={{ gap: 8 }}>
        {SLEEP_OPTIONS.map((h) => <button key={h} className={`btn ${check?.sleepHours === h ? 'primary' : ''}`} style={{ minHeight: 52, fontSize: 18 }} onClick={() => save(h)}>{h}</button>)}
      </div>
    </Sheet>
  );
}
