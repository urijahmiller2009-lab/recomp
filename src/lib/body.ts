// Body screen: is each trend on track, and what the charts draw. Pure, tested in body.test.ts.
import { MAIN_LIFTS, PLAN, type Mode } from '../config/plan';
import type { ISODate, Measurement, Session, WeighIn } from '../types';
import { addDays, daysBetween } from './dates';
import { rollingAvg } from './macros';
import { bestE1rm } from './progression';
import { exerciseHistory } from './analysis';
import { weightChange } from './calorieGoal';

const B = PLAN.body;
export interface Check { key: 'weight' | 'waist' | 'strength'; label: string; ok: boolean | null; text: string }
const sign = (n: number, d = 1) => `${n > 0 ? '+' : n < 0 ? '-' : ''}${Math.abs(n).toFixed(d)}`;

export function weightCheck(weighIns: WeighIn[], today: ISODate, mode: Mode): Check {
  const ch = weightChange(weighIns, today, 1), [lo, hi] = B.onTrack[mode];
  const base = { key: 'weight', label: 'Weight' } as const;
  if (ch == null) return { ...base, ok: null, text: `Needs ${B.minWeighIns} weigh-ins a week, two weeks running` };
  const r = Math.round(ch * 10) / 10;
  return { ...base, ok: r >= lo && r <= hi, text: r === 0 ? 'Steady this week' : `${sign(r)} lb this week` };
}

/** Latest waist against the one before it. Too old to say anything after two missed rounds. */
export function waistCheck(meas: Measurement[], today: ISODate): Check {
  const xs = meas.filter((m) => m.waist != null && m.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const last = xs.at(-1), prev = xs.at(-2), base = { key: 'waist', label: 'Waist' } as const;
  if (!last || !prev || daysBetween(last.date, today) > B.measureEveryDays * 2) return { ...base, ok: null, text: xs.length === 1 ? 'Needs a second measurement' : 'Needs a new measurement' };
  const d = last.waist! - prev.waist!;
  return { ...base, ok: d <= B.waistSlackIn + 1e-9, text: Math.abs(d) < 0.05 ? 'Same as last time' : `${sign(d)} in since last time` };
}

export function strengthCheck(sessions: Session[], today: ISODate): Check {
  const best = (id: string, from: ISODate, to: ISODate) => { const s = exerciseHistory(sessions, id).filter((x) => x.date >= from && x.date <= to).flatMap((x) => x.sets).filter((x) => x.w > 0); return s.length ? bestE1rm(s) : null; };
  const cut = addDays(today, -B.strengthDays), ratios: number[] = [];
  for (const l of MAIN_LIFTS) {
    const now = best(l.id, addDays(cut, 1), today), then = best(l.id, addDays(cut, -B.strengthBeforeDays + 1), cut);
    if (now != null && then) ratios.push(now / then);
  }
  const base = { key: 'strength', label: 'Strength' } as const;
  if (!ratios.length) return { ...base, ok: null, text: 'Needs bench, squat or clean logged two weeks apart' };
  const ch = ratios.reduce((a, x) => a + x, 0) / ratios.length - 1;
  return { ...base, ok: ch >= -B.strengthSlack - 1e-9, text: Math.abs(ch) < 0.005 ? 'Holding' : `${sign(ch * 100, 0)}% on your main lifts` };
}

/** "A good week" = two of three on track. null while there is not enough logged to say either way. */
export function goodWeek(checks: Check[]): boolean | null {
  const yes = checks.filter((c) => c.ok === true).length, unknown = checks.filter((c) => c.ok == null).length;
  return yes >= B.goodWeekNeeds ? true : yes + unknown >= B.goodWeekNeeds ? null : false;
}

export interface Point { x: ISODate; y: number }
export const weightSeries = (w: WeighIn[], today: ISODate): Point[] =>
  w.filter((x) => x.date > addDays(today, -B.trendDays) && x.date <= today).sort((a, b) => a.date.localeCompare(b.date)).map((x) => ({ x: x.date, y: Math.round(rollingAvg(w, x.date, B.avgDays)! * 10) / 10 }));
export const waistSeries = (m: Measurement[], today: ISODate): Point[] =>
  m.filter((x) => x.waist != null && x.date > addDays(today, -B.trendDays) && x.date <= today).sort((a, b) => a.date.localeCompare(b.date)).map((x) => ({ x: x.date, y: x.waist! }));
export const liftSeries = (s: Session[], exId: string, today: ISODate): Point[] =>
  exerciseHistory(s, exId).filter((x) => x.date > addDays(today, -B.trendDays) && x.date <= today).map((x) => ({ x: x.date, y: bestE1rm(x.sets) })).filter((p) => p.y > 0);

/** Something optional that comes around every `every` days. */
export const isDue = (last: ISODate | undefined, today: ISODate, every: number) => !last || daysBetween(last, today) >= every;
