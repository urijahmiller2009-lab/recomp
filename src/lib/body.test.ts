import { describe, expect, it } from 'vitest';
import type { Session } from '../types';
import { addDays } from './dates';
import { goodWeek, isDue, liftSeries, strengthCheck, waistCheck, weightCheck, type Check } from './body';
const T = '2027-03-01';
const w = (perWeek: number, days = 21) => Array.from({ length: days }, (_, i) => ({ date: addDays(T, -i), lb: 185 - (perWeek * i) / 7 }));
const s = (ago: number, lb: number, r = 5, exId = 'bench', status: any = 'done'): Session => ({ date: addDays(T, -ago), kind: 'school', name: 's', status, relation: 'planned', exercises: [{ exId, name: exId, sets: [{ w: lb, r, done: true }] }] } as Session);
const c = (...ok: (boolean | null)[]) => ok.map((x) => ({ ok: x }) as Check);
describe('body trends', () => {
  it('weight: the right pace depends on the mode', () => {
    expect(weightCheck(w(-0.5), T, 'lean')).toMatchObject({ ok: true, text: '-0.5 lb this week' });
    expect(weightCheck(w(-1.6), T, 'lean').ok).toBe(false);
    expect(weightCheck(w(0), T, 'lean').ok).toBe(false);
    expect(weightCheck(w(0), T, 'maintain')).toMatchObject({ ok: true, text: 'Steady this week' });
    expect(weightCheck(w(-0.5, 2), T, 'lean').ok).toBe(null);
  });
  it('waist: compares the last two, ignores old ones', () => {
    const m = (ago: number, waist: number) => ({ date: addDays(T, -ago), waist });
    expect(waistCheck([m(1, 33), m(15, 33.5)], T)).toMatchObject({ ok: true, text: '-0.5 in since last time' });
    expect(waistCheck([m(1, 33.6), m(15, 33.5)], T).ok).toBe(true);
    expect(waistCheck([m(1, 34), m(15, 33.5)], T).ok).toBe(false);
    expect(waistCheck([m(40, 33), m(60, 33.5)], T).ok).toBe(null);
    expect(waistCheck([m(1, 33)], T).ok).toBe(null);
  });
  it('strength: holding counts, a real drop does not, unfinished workouts are ignored', () => {
    expect(strengthCheck([s(3, 185), s(20, 185)], T)).toMatchObject({ ok: true, text: 'Holding' });
    expect(strengthCheck([s(3, 165), s(20, 185)], T).ok).toBe(false);
    expect(strengthCheck([s(3, 185)], T).ok).toBe(null);
    expect(strengthCheck([s(3, 100, 5, 'bench', 'in-progress'), s(20, 185)], T).ok).toBe(null);
    expect(liftSeries([s(3, 185), s(200, 135)], 'bench', T)).toHaveLength(1);
  });
  it('a good week is two of three', () => {
    expect([goodWeek(c(true, true, false)), goodWeek(c(true, false, false)), goodWeek(c(true, null, false)), goodWeek(c(null, null, null))]).toEqual([true, false, null, null]);
  });
  it('measurements come due every two weeks', () => { expect([isDue(undefined, T, 14), isDue(addDays(T, -13), T, 14), isDue(addDays(T, -14), T, 14)]).toEqual([true, false, true]); });
});
