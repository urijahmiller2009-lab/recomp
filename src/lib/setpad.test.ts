import { describe, expect, it } from 'vitest';
import type { ExerciseLog } from '../types';
import { afterSet, repLow, sessionTotals, suggestSet } from './setpad';
const ex = (done: number, sets = 2, more: Partial<ExerciseLog> = {}): ExerciseLog => ({ exId: 'x', name: 'X', sets: Array.from({ length: sets }, (_, i) => ({ w: 0, r: 0, done: i < done })), ...more });
describe('set pad', () => {
  it('reads the low end of a rep goal', () => { expect(['7-8', '9+', '10-15 (ab wheel 8-12)', '', 'AMRAP'].map(repLow)).toEqual([7, 9, 10, 0, 0]); });
  it('starts from what is typed, then the target, then last time', () => {
    const last = [{ w: 90, r: 9, done: true }], t = { weight: 100, reps: '8+' };
    expect(suggestSet(ex(0), 1, t, last)).toEqual({ w: 100, r: 8 });
    expect(suggestSet(ex(0), 1, null, last)).toEqual({ w: 90, r: 9 });
    expect(suggestSet(ex(0), 0, null, null)).toEqual({ w: 0, r: 0 });
    const e = ex(0); e.sets[0].w = 95; e.sets[0].r = 6;
    expect(suggestSet(e, 0, t, last)).toEqual({ w: 95, r: 6 });
  });
  it('a school percent lift ignores the split target', () => {
    const e = ex(0, 1, { pctNote: '5 x 3 @ 75%', reps: '3' }); e.sets[0].w = 185;
    expect(suggestSet(e, 0, { weight: 135, reps: '8+' }, null)).toEqual({ w: 185, r: 3 });
  });
  it('rests between sets, then moves on; skipped exercises come back at the end', () => {
    expect(afterSet([ex(1), ex(0)], 0)).toEqual({ next: 0, rest: true, finished: false });
    expect(afterSet([ex(2), ex(0)], 0)).toEqual({ next: 1, rest: true, finished: false });
    expect(afterSet([ex(0), ex(2)], 1)).toEqual({ next: 0, rest: true, finished: false });
    expect(afterSet([ex(2), ex(2)], 1)).toEqual({ next: 1, rest: false, finished: true });
  });
  it('supersets alternate and rest after the pair', () => {
    const g = { group: 'A' };
    expect(afterSet([ex(1, 2, g), ex(0, 2, g), ex(0)], 0)).toEqual({ next: 1, rest: false, finished: false });
    expect(afterSet([ex(1, 2, g), ex(1, 2, g), ex(0)], 1)).toEqual({ next: 0, rest: true, finished: false });
    expect(afterSet([ex(2, 2, g), ex(2, 2, g), ex(0)], 1)).toEqual({ next: 2, rest: true, finished: false });
  });
  it('totals count finished sets only', () => {
    const e = ex(1); e.sets[0] = { w: 100, r: 8, done: true, pr: 'rep' }; e.sets[1] = { w: 100, r: 8, done: false };
    expect(sessionTotals({ exercises: [e] })).toEqual({ sets: 1, planned: 2, volume: 800, prs: [{ name: 'X', w: 100, r: 8, kind: 'rep' }] });
  });
});
