import { describe, it, expect } from 'vitest';
import { buildPlans, findMissedSplits, planMove, nextInRotation, type Ctx } from './schedule';
import { DEFAULT_SCHEDULE, PRELOADED_EVENTS } from '../data/schedule';
import { DEFAULT_SETTINGS } from '../db';
import type { Session } from '../types';

const ctx = (today: string, sessions: Session[] = [], extra: Partial<Ctx> = {}): Ctx => ({
  settings: { ...DEFAULT_SETTINGS, schedule: DEFAULT_SCHEDULE }, events: PRELOADED_EVENTS.map((e, i) => ({ ...e, id: i + 1 })),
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
  it('college visit: skips Fri cardio, Sat lower, Sun cardio; Day 2 stays next', () => {
    const p = buildPlans(ctx('2026-11-29', [split('2026-12-01', 1)]), ['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-08', '2026-12-12', '2026-12-19']);
    expect(p['2026-12-04'].walkingCounts).toBe(true);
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
