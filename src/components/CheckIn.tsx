// The check-in cards at the bottom of Log: water, protein, energy. Supplements are in SuppCheck.tsx.
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getKV, setKV } from '../db';
import type { Meal, WaterEntry } from '../types';
import { MEAL_LABEL } from '../types';
import { waterOrder } from '../lib/defaults';
import { quickAdd } from '../lib/food';
import { act } from '../lib/hooks';
import { Shaker, Tumbler } from './dash';
import { Icon } from './Icon';

export function WaterCard({ date, entries, goal }: { date: string; entries: WaterEntry[]; goal: number }) {
  const counts = useLiveQuery(() => getKV<Record<string, number>>('waterBtn', {}), []) ?? {};
  const oz = entries.reduce((a, w) => a + w.oz, 0), last = [...entries].sort((a, b) => a.ts - b.ts).at(-1);
  const add = async (n: number) => { await act(`Added ${n} oz water`, () => db.waterLog.add({ date, oz: n, ts: Date.now() })); await setKV('waterBtn', { ...counts, [n]: (counts[n] ?? 0) + 1 }); };
  return (
    <section id="water" className="card g-navy" data-testid="water">
      <div className="dash-h"><span>Water</span></div>
      <div className="big num">{oz} <small>of {goal} oz</small></div>
      <Tumbler share={goal > 0 ? oz / goal : 0} />
      <div className="pad2">
        {waterOrder(counts).slice(0, 3).map((n) => <button key={n} data-testid={`water-${n}`} aria-label={`Add ${n} ounces of water`} onClick={() => add(n)}>+{n} oz</button>)}
        <button aria-label="Take off the last water" disabled={!last} onClick={() => act(`Took off ${last!.oz} oz water`, () => db.waterLog.delete(last!.id!))}><Icon name="minus" size={18} /></button>
      </div>
    </section>
  );
}

export function ProteinCard({ date, meal, eaten, goal }: { date: string; meal: Meal; eaten: number; goal: number }) {
  return (
    <section className="card g-deep" data-testid="protein">
      <div className="dash-h"><span>Protein</span></div>
      <div className="big num">{Math.round(eaten)} <small>of {Math.round(goal)} g</small></div>
      <Shaker grams={eaten} goal={goal} />
      <div className="pad2">
        {[10, 20, 30, 40].map((g) => <button key={g} aria-label={`Add ${g} grams of protein to ${MEAL_LABEL[meal].toLowerCase()}`} onClick={() => act(`Added ${g} g protein to ${MEAL_LABEL[meal].toLowerCase()}`, () => quickAdd(date, meal, 'Protein', g, 0, 0))}>+{g} g</button>)}
      </div>
    </section>
  );
}

const WORDS = ['', 'Drained', 'Low', 'Okay', 'Good', 'Great'];
/** One tap a day, kept under one settings key so it syncs without a new table. */
export function EnergyCard({ date }: { date: string }) {
  const saved = useLiveQuery(() => getKV<Record<string, number>>('energy', {}).then((x) => x[date] ?? 0), [date]);
  const [v, setV] = useState(0);
  useEffect(() => { if (saved !== undefined) setV(saved); }, [saved, date]);
  const save = (n: number) => { setV(n); void db.transaction('rw', db.kv, async () => setKV('energy', { ...(await getKV<Record<string, number>>('energy', {})), [date]: n })); };
  const n = v || 3;
  return (
    <section className="card g-teal wide energy" data-testid="energy">
      <div className="dash-h"><span>Energy</span><span>How do you feel?</span></div>
      <div className="blob" style={{ transform: `scale(${0.68 + n * 0.09}) rotate(${n * 24}deg)`, opacity: v ? 0.5 + n * 0.1 : 0.35 }} aria-hidden="true" />
      <div className="big" style={{ fontSize: 24 }}>{v ? WORDS[v] : 'Slide to set'}</div>
      <input className="slide" type="range" min={1} max={5} step={1} value={n} aria-label="Energy" aria-valuetext={v ? WORDS[v] : 'Not set'} onChange={(e) => save(+e.target.value)} onClick={(e) => { if (!v) save(+e.currentTarget.value); }} data-swiped />
    </section>
  );
}
