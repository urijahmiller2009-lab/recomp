import { describe, expect, it } from 'vitest';
import type { DiaryEntry, Meal } from '../types';
import { again, quickFoods } from './quick';
const e = (date: string, meal: Meal, name: string, kcal = 100, ts = 1): DiaryEntry => ({ date, meal, name, servings: 1, macros: { kcal, p: 1, c: 1, f: 1 }, ts });
const T = '2027-02-01';
describe('quick-add', () => {
  it('foods from this meal come first, favorites before everything', () => {
    const xs = [e('2027-01-31', 'dinner', 'Rice'), e('2027-01-30', 'breakfast', 'Oats'), e('2027-01-20', 'snack', 'Banana')];
    expect(quickFoods(xs, [], 'breakfast', T).map((x) => x.name)).toEqual(['Oats', 'Rice', 'Banana']);
    expect(quickFoods(xs, ['banana'], 'breakfast', T)[0].name).toBe('Banana');
  });
  it('one chip per food, with the newest portion; skips empty and planned rows', () => {
    const xs = [e('2027-01-30', 'lunch', 'Oats', 300), e('2027-01-31', 'lunch', 'oats ', 450), e('2027-01-31', 'lunch', 'Water', 0), { ...e('2027-01-31', 'lunch', 'Plan'), planned: true }];
    expect(quickFoods(xs, [], 'lunch', T).map((x) => x.macros.kcal)).toEqual([450]);
  });
  it('logging again makes a fresh row', () => {
    const r = again({ ...e('2027-01-01', 'lunch', 'Oats'), id: 5, uid: 'u', dirty: 0 } as any, T, 'dinner');
    expect(r).toMatchObject({ date: T, meal: 'dinner', name: 'Oats' }); expect('id' in r || 'uid' in r || 'dirty' in r).toBe(false);
  });
});
