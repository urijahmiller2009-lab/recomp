import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { mealForTime, lastServings, rankByTimeOfDay, waterOrder, repLow } from './defaults';
import { db } from '../db';
import { undoable, undoLast, undoDepth, _resetUndo } from './undo';
import type { DiaryEntry } from '../types';

describe('meal by time of day', () => {
  const at = (h: number, m = 0) => new Date(2026, 10, 30, h, m);
  it('uses 10:30 / 2 pm / 5 pm by default', () => {
    expect(mealForTime(at(7))).toBe('breakfast');
    expect(mealForTime(at(10, 29))).toBe('breakfast');
    expect(mealForTime(at(10, 30))).toBe('lunch');
    expect(mealForTime(at(13, 59))).toBe('lunch');
    expect(mealForTime(at(14))).toBe('snack');
    expect(mealForTime(at(17))).toBe('dinner');
    expect(mealForTime(at(23))).toBe('dinner');
  });
  it('follows edited times', () => {
    expect(mealForTime(at(10, 45), { lunch: '11:00', snack: '15:00', dinner: '18:00' })).toBe('breakfast');
    expect(mealForTime(at(17, 30), { lunch: '11:00', snack: '15:00', dinner: '18:00' })).toBe('snack');
  });
});

describe('smart defaults', () => {
  const e = (foodId: number, meal: any, servings: number, ts: number) => ({ date: '2026-11-29', meal, foodId, name: String(foodId), servings, macros: { kcal: 0, p: 0, c: 0, f: 0 }, ts }) as DiaryEntry;
  it('servings default to last time', () => {
    expect(lastServings([e(1, 'lunch', 2, 10), e(1, 'lunch', 1.5, 20), e(2, 'lunch', 3, 30)], 1)).toBe(1.5);
    expect(lastServings([], 1)).toBe(1);
  });
  it('recent/frequent put this meal first', () => {
    const xs = [e(1, 'dinner', 1, 100), e(2, 'breakfast', 1, 50), e(1, 'dinner', 1, 101), e(3, 'breakfast', 1, 40)];
    expect(rankByTimeOfDay(xs, 'breakfast', 'recent').slice(0, 2)).toEqual([2, 3]);
    expect(rankByTimeOfDay(xs, 'breakfast', 'frequent')[0]).not.toBe(1);
  });
  it('water: +16 first, then most used', () => {
    expect(waterOrder({})).toEqual([16, 12, 8, 24]);
    expect(waterOrder({ 24: 5, 16: 2 })).toEqual([24, 16, 12, 8]);
  });
  it('reps start at the low end of the target', () => { expect(repLow('8-10')).toBe(8); expect(repLow('7-10')).toBe(7); expect(repLow('8+')).toBe(8); });
});

describe('undo stack', () => {
  beforeEach(async () => { _resetUndo(); await db.diary.clear(); await db.waterLog.clear(); await db.dayChecks.clear(); });
  it('undoes an add', async () => {
    await undoable('add', () => db.waterLog.add({ date: '2026-11-30', oz: 16, ts: 1 }));
    expect(await db.waterLog.count()).toBe(1);
    expect(await undoLast()).toBe(true);
    expect(await db.waterLog.count()).toBe(0);
  });
  it('restores exactly the previous state after edits and deletes', async () => {
    const id = await db.diary.add({ date: '2026-11-30', meal: 'lunch', name: 'Chobani drink', servings: 1, macros: { kcal: 140, p: 20, c: 10, f: 2 }, ts: 1 });
    await undoable('edit', () => db.diary.update(id, { servings: 2, macros: { kcal: 280, p: 40, c: 20, f: 4 } }));
    await undoable('remove', () => db.diary.delete(id));
    expect(await db.diary.get(id)).toBeUndefined();
    await undoLast();
    expect((await db.diary.get(id))?.servings).toBe(2);
    await undoLast();
    expect((await db.diary.get(id))?.servings).toBe(1);
    expect(undoDepth()).toBe(0);
  });
  it('one action with several writes undoes as one (put over existing + add)', async () => {
    await db.dayChecks.put({ date: '2026-11-30', restDone: false });
    await undoable('combo', async () => { await db.dayChecks.put({ date: '2026-11-30', restDone: true, sleepHours: 8 }); await db.waterLog.add({ date: '2026-11-30', oz: 8, ts: 2 }); });
    await undoLast();
    const back = await db.dayChecks.get('2026-11-30');
    expect({ date: back?.date, restDone: back?.restDone, sleepHours: back?.sleepHours }).toEqual({ date: '2026-11-30', restDone: false, sleepHours: undefined });
    expect((back as any).dirty).toBe(1); // the undo itself is a change that will sync
    expect(await db.waterLog.count()).toBe(0);
  });
  it('writes outside undoable are not recorded', async () => {
    await db.waterLog.add({ date: '2026-11-30', oz: 8, ts: 3 });
    expect(undoDepth()).toBe(0);
    expect(await undoLast()).toBe(false);
  });
});


import { bodyComp, weightNear } from './bodycomp';
describe('body composition', () => {
  it('lean, fat and RMR from weight + body fat', () => {
    const t = bodyComp([{ date: '2026-12-01', bodyFatPct: 15, bfSource: 'Bod Pod' }], [{ date: '2026-12-01', lb: 186 }])[0];
    expect(t.lean).toBeCloseTo(158.1, 1);
    expect(t.fat).toBeCloseTo(27.9, 1);
    expect(t.rmr).toBe(Math.round(370 + 21.6 * (158.1 / 2.20462)));
    expect(t.source).toBe('Bod Pod');
  });
  it('uses the closest weigh-in within a week', () => {
    expect(weightNear([{ date: '2026-11-28', lb: 187 }, { date: '2026-12-10', lb: 190 }], '2026-12-01')).toBe(187);
    expect(weightNear([{ date: '2026-11-01', lb: 187 }], '2026-12-01')).toBeUndefined();
  });
});
