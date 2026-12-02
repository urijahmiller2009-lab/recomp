import { describe, it, expect } from 'vitest';
import { buildPlans, findMissedSplits, planMove, nextInRotation, type Ctx } from './schedule';
import { DEFAULT_SCHEDULE, PRELOADED_EVENTS } from '../data/schedule';
import { DEFAULT_SETTINGS } from '../db';
import type { Session } from '../types';

const ctx = (today: string, sessions: Session[] = [], extra: Partial<Ctx> = {}): Ctx => ({
  settings: { ...DEFAULT_SETTINGS, schedule: DEFAULT_SCHEDULE, alternateSplits: false }, events: PRELOADED_EVENTS.map((e, i) => ({ ...e, id: i + 1 })),
  overrides: [], sessions, resolutions: [], today, ...extra,
});
const split = (date: string, splitDay: 1 | 2 | 3 | 4): Session => ({ date, kind: 'split', splitDay, name: '', status: 'done', exercises: [], finishedAt: 1 });

describe('rotation', () => {
  it('week of Nov 30 starts with Day 1 + Day 2', () => {
    const p = buildPlans(ctx('2026-11-29'), ['2026-12-01', '2026-12-05']);
    expect(p['2026-12-01'].splitDay).toBe(1);
    // Sat Dec 5 is during the college visit: lower skipped
    expect(p['2026-12-05'].slot).toBe('rest');
  });
  it('college visit (leave Sat): Fri is ankle-safe cardio, skips Sat lower and Sun cardio; Day 2 stays next', () => {
    const p = buildPlans(ctx('2026-11-29', [split('2026-12-01', 1)]), ['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-08', '2026-12-12', '2026-12-19']);
    expect(p['2026-12-04'].slot).toBe('cardio1');
    expect(p['2026-12-04'].cardio?.id).toBe('c1d');
    expect(p['2026-12-05'].slot).toBe('rest');
    expect(p['2026-12-06'].walkingCounts).toBe(true);
    expect(p['2026-12-08'].splitDay).toBe(3);
    // tournament Dec 12-13: no lower; lower waits until Dec 19 as Day 2
    expect(p['2026-12-12'].slot).toBe('rest');
    expect(p['2026-12-19'].splitDay).toBe(2);
  });
  it('Fri Dec 11 (day before games) is mobility, no intervals', () => {
    const p = buildPlans(ctx('2026-12-07'), ['2026-12-11']);
    expect(p['2026-12-11'].slot).toBe('rest');
    expect(p['2026-12-11'].mobility).toBeTruthy();
  });
  it('alternates by completed sessions, not calendar', () => {
    const c = ctx('2026-12-14', [split('2026-12-01', 1)]);
    expect(nextInRotation(c, 'upper')).toBe(3);
    expect(nextInRotation(c, 'lower')).toBe(2);
  });
});

describe('missed + moves', () => {
  it('detects a missed split day', () => {
    const m = findMissedSplits(ctx('2026-12-02'));
    expect(m).toEqual([{ date: '2026-12-01', kind: 'upper', splitDay: 1 }]);
  });
  it('moving a lift onto a cardio day swaps / never stacks lifts', () => {
    const c = ctx('2026-12-15');
    const mv = planMove(c, 'upper', '2026-12-15', { searchFrom: '2026-12-16', restFrom: true });
    // Wed/Thu are school lifts -> next free is Fri cardio
    expect(mv.target).toBe('2026-12-18');
  });
  it('never moves a lower day onto the day before a game', () => {
    const c = ctx('2026-12-07');
    const mv = planMove(c, 'lower', '2026-12-08', { searchFrom: '2026-12-09' });
    expect(mv.target).not.toBe('2026-12-11');
  });
});

import { SPLIT_PLANS, splitPlan } from '../data/exercises';
import { weekStart, weekDates, addDays as add } from './dates';

describe('prebuilt schedule', () => {
  it('every date for the next 8 weeks has a session or a rest/event day, and the rotation alternates', () => {
    const c = ctx('2026-11-29');
    const dates = Array.from({ length: 56 }, (_, i) => add('2026-11-30', i));
    const p = buildPlans(c, dates);
    for (const d of dates) expect(p[d]).toBeTruthy();
    const uppers = dates.filter((d) => p[d].slot === 'upper').map((d) => p[d].splitDay);
    const lowers = dates.filter((d) => p[d].slot === 'lower').map((d) => p[d].splitDay);
    uppers.forEach((x, i) => expect(x).toBe(i % 2 ? 3 : 1));
    lowers.forEach((x, i) => expect(x).toBe(i % 2 ? 4 : 2));
    expect(p['2026-12-07'].slot).toBe('school'); // Mon
    expect(p['2026-12-18'].cardio?.slot).toBe('cardio1'); // Fri
    expect(p['2026-12-20'].cardio?.slot).toBe('cardio2'); // Sun
  });
  it('a missed split day stays next in line for future dates', () => {
    const c = ctx('2026-12-02', [], { resolutions: [{ date: '2026-12-01', status: 'skipped' }] });
    const p = buildPlans(c, ['2026-12-08']);
    expect(p['2026-12-08'].splitDay).toBe(1);
  });
  it('a replaced split day stays next in line', () => {
    const custom: Session = { date: '2026-12-01', kind: 'custom', relation: 'replaced', name: 'Crunch with Dad', status: 'done', exercises: [] };
    const p = buildPlans(ctx('2026-12-02', [custom]), ['2026-12-01', '2026-12-08']);
    expect(p['2026-12-01'].status).toBe('replaced');
    expect(p['2026-12-08'].splitDay).toBe(1);
  });
  it('weeks start on Monday', () => {
    expect(weekStart('2026-11-29')).toBe('2026-11-23'); // Sunday -> previous Monday
    expect(weekStart('2026-11-30')).toBe('2026-11-30');
    expect(weekDates('2026-12-03')[0]).toBe('2026-11-30');
    expect(weekDates('2026-12-03')[6]).toBe('2026-12-06');
  });
  it('split plans match the prescribed exercises, sets and reps', () => {
    const fmt = (d: 1 | 2 | 3 | 4) => splitPlan(d).map((x) => `${x.exId}:${x.sets}x${x.reps}${x.note ? ' ' + x.note : ''}`);
    expect(fmt(1)).toEqual(['plate-chest-press:2x7-10', 'incline-press:2x7-10', 'upper-chest-fly:2x7-10', 'mid-chest-fly:2x7-10', 'pull-up:2x7-10', 'sa-pulldown:2x7-10 each arm', 'lying-lat-pullover:2x7-10', 'lateral-raise:5x7-10', 'incline-tri-pushdown:2x7-10', 'cable-curl:2x7-10', 'hanging-leg-raise:3x10-15']);
    expect(fmt(3)).toEqual(['lat-row:2x7-10', 'pull-up:2x7-10', 'sa-pulldown:2x7-10 each arm', 'sa-low-row:2x7-10 each arm', 'incline-press:2x7-10', 'lateral-raise:5x7-10', 'cable-y-raise:2x7-10', 'reverse-fly:2x7-10', 'incline-db-curl:2x7-10', 'rope-pushdown:2x7-10', 'ab-wheel:3x8-12']);
    expect(fmt(2)).toEqual(['hack-squat:2x7-10', 'hack-sissy:2x7-10', 'bulgarian:2x7-10 each leg', 'seated-ham-curl:2x7-10', 'hack-calf:2x7-10', 'lateral-raise:5x7-10', 'cable-curl:2x7-10', 'rope-pushdown:2x7-10', 'cable-crunch:3x10-15']);
    expect(fmt(4)).toEqual(['leg-extension:2x7-10', 'leg-press-heels:2x7-10', 'deficit-rdl:2x7-10', 'ghr-back-ext:2x7-10', 'db-stretch-fly:2x7-10', 'cable-front-raise:2x7-10', 'lateral-raise:5x7-10', 'oh-tri-ext:2x7-10', 'cable-curl:2x7-10', 'hanging-leg-raise:3x10-15 (ab wheel 8-12)']);
    expect(Object.keys(SPLIT_PLANS)).toHaveLength(4);
  });
});
