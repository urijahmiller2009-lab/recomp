import { describe, it, expect } from 'vitest';
import { splitPlan, SPLIT_PLANS, SPLIT_BASE, ANCHORS, ANKLE_SWAPS, EX_BY_ID, blockOf } from '../data/exercises';
import { cardioList, ALL_CARDIO } from '../data/cardio';
import { buildPlans, type Ctx } from './schedule';
import { DEFAULT_SCHEDULE, PRELOADED_EVENTS } from '../data/schedule';
import { DEFAULT_SETTINGS } from '../db';

const DAYS = [1, 2, 3, 4] as const;
const ctx = (today: string, ankleSafe: boolean): Ctx => ({
  settings: { ...DEFAULT_SETTINGS, schedule: DEFAULT_SCHEDULE, ankleSafe }, events: PRELOADED_EVENTS.map((e, i) => ({ ...e, id: i + 1 })),
  overrides: [], sessions: [], resolutions: [], today,
});

describe('accessory rotation', () => {
  it('blocks are 4 weeks', () => { expect([0, 3, 4, 7, 8].map(blockOf)).toEqual([0, 0, 1, 1, 2]); });
  it('every rotated exercise exists, no repeats in a day, anchors and set counts kept', () => {
    for (const block of [0, 1, 2, 3, 4, 5]) for (const d of DAYS) {
      const p = splitPlan(d, { block });
      const orig = SPLIT_PLANS[d];
      expect(p).toHaveLength(orig.length);
      expect(new Set(p.map((x) => x.exId)).size).toBe(p.length);
      p.forEach((x, i) => {
        expect(EX_BY_ID[x.exId], x.exId).toBeTruthy();
        expect(x.sets).toBe(orig[i].sets);
        if (ANCHORS.has(orig[i].exId)) expect(x.exId).toBe(orig[i].exId);
      });
    }
  });
  it('actually mixes things up from block to block', () => {
    for (const d of DAYS) {
      const a = splitPlan(d, { block: 0 }).map((x) => x.exId), b = splitPlan(d, { block: 1 }).map((x) => x.exId);
      expect(a.filter((x, i) => x !== b[i]).length).toBeGreaterThanOrEqual(3);
    }
  });
  it('the same exercise on two days in a block gets different picks (curls)', () => {
    const curls = [1, 2, 4].map((d) => splitPlan(d as 1 | 2 | 4, { block: 1 }).find((x) => EX_BY_ID[x.exId].muscles[0] === 'biceps')!.exId);
    expect(new Set(curls).size).toBeGreaterThan(1);
  });
});

describe('ankle-safe mode', () => {
  it('lower days have no ankle-loading moves, in any block', () => {
    for (const block of [undefined, 0, 1, 2, 3]) for (const d of [2, 4] as const) {
      const p = splitPlan(d, { block, ankleSafe: true });
      for (const x of p) expect(ANKLE_SWAPS[x.exId], `${x.exId} day ${d} block ${block}`).toBeUndefined();
      expect(new Set(p.map((x) => x.exId)).size).toBe(p.length);
    }
  });
  it('upper days are untouched', () => {
    expect(splitPlan(1, { block: 1, ankleSafe: true })).toEqual(splitPlan(1, { block: 1 }));
  });
  it('swaps are marked and unilateral notes follow the new exercise', () => {
    const p = splitPlan(2, { ankleSafe: true });
    expect(p[0]).toMatchObject({ exId: 'leg-press', ankle: true });
    expect(p.find((x) => x.exId === 'sl-leg-press')?.note).toBe('each leg');
    expect(SPLIT_BASE[2].lower).toBe(true);
  });
  it('cardio is elliptical or walking only', () => {
    expect(cardioList('cardio1', true).map((x) => x.id)).toEqual(['c1d']);
    for (const o of [...cardioList('cardio1', true), ...cardioList('cardio2', true)]) expect(o.machine).toMatch(/Elliptical|Treadmill/);
    expect(cardioList('cardio1', false).map((x) => x.id)).toEqual(['c1a', 'c1b', 'c1c']);
    expect(ALL_CARDIO.find((x) => x.id === 'c2d')!.settings).toMatch(/3-5%/);
  });
  it('Friday Dec 4 plans ankle-safe cardio; off = the normal intervals', () => {
    expect(buildPlans(ctx('2026-12-01', true), ['2026-12-04'])['2026-12-04'].cardio?.id).toBe('c1d');
    expect(buildPlans(ctx('2026-12-01', false), ['2026-12-04'])['2026-12-04'].cardio?.id).toBe('c1a');
    expect(buildPlans(ctx('2026-12-01', true), ['2026-12-06'])['2026-12-06'].walkingCounts).toBe(true);
  });
});

describe('upper/lower swap each week', () => {
  const on = (today: string, sessions: import('../types').Session[] = []): Ctx => ({ ...ctx(today, true), sessions, events: [] });
  const done = (date: string, splitDay: 1 | 2 | 3 | 4): import('../types').Session => ({ date, kind: 'split', splitDay, name: '', status: 'done', exercises: [], finishedAt: 1 });
  it('Tue/Sat trade upper and lower every other week', () => {
    const days = ['2026-12-01', '2026-12-05', '2026-12-08', '2026-12-12', '2026-12-15', '2026-12-19'];
    const p = buildPlans(on('2026-11-30'), days);
    expect(days.map((d) => p[d].slot)).toEqual(['upper', 'lower', 'lower', 'upper', 'upper', 'lower']);
    expect(p['2026-12-08'].label).toMatch(/Lower|Day 2|Day 4/);
  });
  it('upper and lower day numbers keep rotating 1/3 and 2/4', () => {
    const p = buildPlans(on('2026-12-07', [done('2026-12-01', 1), done('2026-12-05', 2)]), ['2026-12-08', '2026-12-12']);
    expect(p['2026-12-08'].splitDay).toBe(4);
    expect(p['2026-12-12'].splitDay).toBe(3);
  });
  it('switch off = Tuesday is always upper', () => {
    const c = { ...on('2026-11-30'), settings: { ...on('2026-11-30').settings, alternateSplits: false } };
    expect(buildPlans(c, ['2026-12-08'])['2026-12-08'].slot).toBe('upper');
  });
});
