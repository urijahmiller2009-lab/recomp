import { describe, expect, it } from 'vitest';
import type { Session } from '../types';
import { addDays } from './dates';
import { dayLine, groupWeeks, monthCount, normalOf, placeOf, recovered, trainingLoad } from './dash';
import type { DayPlan } from './schedule';
import type { WhoopDay } from './whoop';

const T = '2026-12-30'; // a Wednesday
const row = (ago: number, p: Partial<WhoopDay> = {}): WhoopDay => ({ day: addDays(T, -ago), cycle_id: 1000 - ago, recovery_score: 60, resting_hr: 50, hrv_ms: 70, strain: 8, calories_burned: 2400, asleep_minutes: 450, sleep_performance_pct: 80, in_progress: ago === 0, ...p });
const lift = (ago: number, sets: number, exId = 'chin-up'): Session => ({ date: addDays(T, -ago), kind: 'split', name: 'x', status: 'done', exercises: [{ exId, name: exId, sets: Array.from({ length: sets }, () => ({ w: 10, r: 8, done: true })) }] });

describe('your normal', () => {
  it('is the average give or take one standard deviation, today left out', () => {
    const rows = [row(0, { hrv_ms: 200 }), ...[60, 80, 60, 80, 60, 80, 60, 80].map((v, i) => row(i + 1, { hrv_ms: v }))];
    expect(normalOf(rows, 'hrv_ms', T)).toMatchObject({ mean: 70, sd: 10, lo: 60, hi: 80 });
  });
  it('needs 7 days, and only looks back 30', () => {
    expect(normalOf(Array.from({ length: 6 }, (_, i) => row(i + 1)), 'hrv_ms', T)).toBeNull();
    expect(normalOf(Array.from({ length: 20 }, (_, i) => row(i + 31)), 'hrv_ms', T)).toBeNull();
    expect(normalOf(Array.from({ length: 10 }, (_, i) => row(i + 1, { hrv_ms: null })), 'hrv_ms', T)).toBeNull();
  });
  it('compares the numbers as shown', () => {
    const n = { mean: 70, sd: 10, lo: 60.4, hi: 80.4 };
    expect([60, 59, 80.4, 81].map((v) => placeOf(v, n))).toEqual(['in', 'below', 'in', 'above']);
  });
  it('headline only speaks about today', () => {
    const n = { mean: 60, sd: 5, lo: 55, hi: 65 };
    expect(dayLine(row(0, { recovery_score: 72 }), n, T)).toEqual({ lead: 'Ready to push.', rest: '12 points above your normal.' });
    expect(dayLine(row(0, { recovery_score: 59 }), n, T)).toEqual({ lead: 'A steady day.', rest: '1 point below your normal.' });
    expect(dayLine(row(0, { recovery_score: 20 }), null, T)).toEqual({ lead: 'Take it easy.', rest: 'Recovery is 20%.' });
    expect(dayLine(row(1), n, T)).toBeNull();
  });
});

describe('training', () => {
  it('a hard back day empties back, legs stay full', () => {
    const r = recovered([lift(0, 6)], T);
    expect(r.back).toBe(0); expect(r.legs).toBe(100);
    expect(recovered([lift(3, 6)], T).back).toBe(100);
  });
  it('weekly sets land in the right week, once each', () => {
    const w = groupWeeks([lift(0, 3), lift(2, 2), lift(3, 4), lift(-1, 9)], ['lats', 'upperBack', 'lowerBack'], T);
    expect(w).toHaveLength(8); expect(w.at(-1)).toEqual({ week: '2026-12-28', sets: 5 }); expect(w.at(-2)!.sets).toBe(4);
  });
  it('load compares this week with the usual week', () => {
    const steady = Array.from({ length: 35 }, (_, i) => lift(i, 2));
    expect(trainingLoad(steady, T)).toMatchObject({ week: 14, usual: 14, ratio: 1, label: 'Steady' });
    expect(trainingLoad([...steady, lift(0, 14)], T)).toMatchObject({ ratio: 2, label: 'Big jump' });
    expect(trainingLoad(steady.slice(0, 21), T).usual).toBe(14); // two weeks of history is enough
    expect(trainingLoad([lift(0, 5), lift(5, 5)], T)).toMatchObject({ week: 10, ratio: null });
    expect(trainingLoad([], T).ratio).toBeNull();
  });
});

it('month count: done, still to come, and missed days in neither', () => {
  const p = (day: number, status: string, x = {}) => ({ date: `2026-12-${String(day).padStart(2, '0')}`, status, isLift: true, restDay: false, sessions: [], ...x }) as unknown as DayPlan;
  expect(monthCount([p(1, 'done'), p(2, 'replaced'), p(3, 'missed'), p(30, 'planned'), p(31, 'planned'), p(29, 'planned', { restDay: true }), { ...p(1, 'done'), date: '2027-01-01' }], '2026-12', T)).toEqual({ done: 2, left: 2 });
  // something else was logged on a planned day, and on a day with nothing planned
  expect(monthCount([p(4, 'missed', { sessions: [{ status: 'done' }] }), p(5, 'none', { isLift: false, sessions: [{ status: 'done' }] })], '2026-12', T)).toEqual({ done: 2, left: 0 });
});
