import { describe, expect, it } from 'vitest';
import map from '../data/bodyMap.json';
import { EXERCISES, EX_BY_ID, ROTATIONS, SPLIT_PLANS } from '../data/exercises';
import type { ExerciseLog, Session } from '../types';
import { BODY_MUSCLES, exerciseLevels, freshness, roles, weekLevels, workoutLevels } from './muscles';

const ex = (exId: string, done: number, n = 2): ExerciseLog => ({ exId, name: EX_BY_ID[exId].name, sets: Array.from({ length: n }, (_, i) => ({ w: 50, r: 8, done: i < done })) });
const ses = (date: string, exercises: ExerciseLog[], p: Partial<Session> = {}): Session => ({ date, kind: 'split', name: 'x', status: 'done', exercises, ...p });

describe('body map', () => {
  it('has cells for every muscle, and no cell in two muscles', () => {
    expect(Object.keys(map.muscles).sort()).toEqual([...BODY_MUSCLES].sort());
    const cells = Object.values(map.muscles).flat(); expect(new Set(cells).size).toBe(cells.length);
  });
});
describe('roles', () => {
  it('gives every exercise in the plan a main muscle', () => {
    for (const id of new Set([...Object.values(SPLIT_PLANS).flat().map((x) => x.exId), ...Object.values(ROTATIONS).flat()])) expect(roles(EX_BY_ID[id]).main.length, id).toBeGreaterThan(0);
  });
  it('never lists a muscle as both', () => { for (const e of EXERCISES) { const r = roles(e); expect(r.main.filter((m) => r.help.includes(m)), e.id).toEqual([]); } });
  it('knows the common ones', () => {
    const r = (id: string) => roles(EX_BY_ID[id]);
    expect(r('plate-chest-press')).toEqual({ main: ['chest'], help: ['triceps', 'frontDelts'] });
    expect(r('bench').main).toEqual(['chest']);
    expect(r('lat-row')).toEqual({ main: ['lats', 'upperBack'], help: ['biceps', 'rearDelts', 'forearms'] });
    expect(r('hack-squat')).toEqual({ main: ['quads', 'glutes'], help: ['adductors', 'hams'] });
    expect(r('hack-sissy').help).toEqual([]); expect(r('leg-press-calf')).toEqual({ main: ['calves'], help: [] });
    expect(r('cable-curl')).toEqual({ main: ['biceps'], help: ['forearms'] }); expect(r('seated-ham-curl')).toEqual({ main: ['hams'], help: ['calves'] });
    expect(r('lateral-raise').main).toEqual(['sideDelts']); expect(r('ohp').main).toEqual(['frontDelts']);
    expect(r('treadmill')).toEqual({ main: [], help: [] });
    expect(r('man-maker').help.length).toBe(BODY_MUSCLES.length);
  });
});
describe('levels', () => {
  it('helpers glow softer', () => { const l = exerciseLevels(roles(EX_BY_ID['cable-curl'])); expect(l.biceps).toBe(1); expect(l.forearms!).toBeLessThan(0.5); });
  it('fills with each set', () => {
    const at = (d: number) => workoutLevels([ex('leg-extension', d)]).quads!;
    expect(at(0)).toBeGreaterThan(0); expect(at(1)).toBeGreaterThan(at(0)); expect(at(2)).toBe(1);
    expect(workoutLevels([ex('leg-extension', 0), ex('cable-curl', 1)], [], true).quads).toBeUndefined();
  });
  it('week reaches full at the goal', () => { const l = weekLevels({ chest: 8, lats: 4, glutes: 20 }); expect(l.chest).toBe(1); expect(l.lats!).toBeLessThan(1); expect(l.glutes).toBe(0.5); expect(l.abs).toBeUndefined(); });
});
describe('freshness', () => {
  const s = [ses('2026-12-28', [ex('leg-extension', 6, 6)])];
  it('fades over three days', () => {
    const f = (d: string) => freshness(s, d).quads.state;
    expect([f('2026-12-28'), f('2026-12-29'), f('2026-12-30'), f('2026-12-31')]).toEqual(['worked', 'worked', 'recovering', 'rested']);
    expect(freshness(s, '2026-12-31').quads.last).toBe('2026-12-28');
  });
  it('ignores unchecked sets, future days and cardio', () => {
    expect(freshness([ses('2026-12-28', [ex('leg-extension', 0)])], '2026-12-28').quads).toEqual({ load: 0, state: 'rested', last: undefined });
    expect(freshness(s, '2026-12-27').quads.state).toBe('rested');
    expect(freshness([ses('2026-12-28', [ex('leg-extension', 6, 6)], { kind: 'cardio' })], '2026-12-28').quads.state).toBe('rested');
  });
});
