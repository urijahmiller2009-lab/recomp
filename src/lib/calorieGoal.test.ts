import { describe, expect, it } from 'vitest';
import { PLAN, type Mode } from '../config/plan';
import type { Session, WeighIn } from '../types';
import { addDays, daysBetween } from './dates';
import { answerNotice, avgWeight, clampGoalLb, droppingLifts, newPlan, notices, setInSeason, setManual, setMode, stepPlan, targetOf, whoopBurn, whyLines, type PlanInput, type PlanState } from './calorieGoal';
import type { WhoopDay } from './whoop';

const T = '2027-02-01', C = PLAN.calories;
let id = 0;
const cyc = (day: string, kcal: number | null, p: Partial<WhoopDay> = {}): WhoopDay => ({ day, cycle_id: ++id, recovery_score: 60, resting_hr: 55, hrv_ms: 60, strain: 10, calories_burned: kcal, asleep_minutes: 450, sleep_performance_pct: 80, in_progress: false, ...p });
/** `n` days ending yesterday */
const burn = (kcal: number, n = 14, today = T) => Array.from({ length: n }, (_, i) => cyc(addDays(today, -1 - i), kcal));
/** a weigh-in every day for `days` days ending yesterday: weight = end - perWeek trend */
const weights = (endLb: number, perWeek: number, days = 35, today = T): WeighIn[] => Array.from({ length: days }, (_, i) => ({ date: addDays(today, -1 - i), lb: endLb - (perWeek / 7) * i }));
const fullLog = (today = T) => Object.fromEntries(Array.from({ length: 30 }, (_, i) => [addDays(today, -1 - i), 2800]));
const lift = (date: string, exId: string, w: number): Session => ({ date, kind: 'school', name: 'x', status: 'done', exercises: [{ exId, name: exId, sets: [{ w, r: 5, done: true }] }] });
const inp = (p: Partial<PlanInput> = {}): PlanInput => ({ today: T, whoop: [], weighIns: [], sessions: [], food: {}, goalLb: 175, ...p });
/** a plan that was set yesterday */
const plan = (p: Partial<PlanState> = {}): PlanState => ({ ...newPlan(addDays(T, -1)), start: '2027-01-01', modeSince: addDays(T, -10), base: 3300, baseSrc: 'whoop', avg: 3300, kcal: 3100, ...p });
/** run day by day until the goal settles */
const settle = (s: PlanState, i: PlanInput, days = 12) => { let x = s; for (let k = 0; k < days; k++) { const today = addDays(i.today, k); x = stepPlan(x, { ...i, today, whoop: i.whoop.map((r) => ({ ...r, day: addDays(r.day, k) })), weighIns: i.weighIns.map((w) => ({ ...w, date: addDays(w.date, k) })) }); } return x; };

describe('burn from WHOOP', () => {
  it('normal two weeks: the plain average of finished days', () => { expect(whoopBurn(burn(3300), T)).toEqual({ avg: 3300, good: 14 }); });
  it('skips the day in progress, unscored days, today and anything older than 14 days', () => {
    const rows = [...burn(3300, 10), cyc(T, 900, { in_progress: true }), cyc(T, 9000), cyc(addDays(T, -11), null), cyc(addDays(T, -12), 0), cyc(addDays(T, -15), 9000)];
    expect(whoopBurn(rows, T)).toEqual({ avg: 3300, good: 10 });
  });
  it('needs 7 good days', () => { expect(whoopBurn(burn(3300, 6), T).avg).toBeNull(); expect(whoopBurn(burn(3300, 7), T).avg).toBe(3300); });
  it('two cycles on one day count once', () => { const r = burn(3300, 8); expect(whoopBurn([...r, cyc(r[0].day, 3300)], T).good).toBe(8); });
});

describe('daily goal', () => {
  it('starts at 3100 in Lean out', () => { const s = stepPlan(null, inp({ whoop: burn(3300) })); expect([s.kcal, s.mode]).toEqual([3100, 'lean']); });
  it('stays at 3100 until WHOOP has 7 good days', () => { expect(settle(newPlan(addDays(T, -1)), inp({ whoop: burn(3300, 5) })).kcal).toBe(3100); });
  it.each([['lean', 3100], ['maintain', 3300], ['build', 3500]] as [Mode, number][])('%s = average burn with its offset', (mode, want) => { expect(settle(plan({ mode }), inp({ whoop: burn(3300) })).kcal).toBe(want); });
  it('rounds to the nearest 50', () => { expect(settle(plan(), inp({ whoop: burn(3333) })).kcal).toBe(3150); });
  it('very high burn stops at 3700, very low burn never goes under 2900', () => {
    expect(settle(plan({ mode: 'build' }), inp({ whoop: burn(5400) })).kcal).toBe(3700);
    expect(settle(plan(), inp({ whoop: burn(2950) })).kcal).toBe(2900);
  });
  it('WHOOP too low to believe: 3100 stands in as Maintain, so the modes stay different', () => {
    const low = inp({ whoop: burn(1686) });
    expect((['lean', 'maintain', 'build'] as Mode[]).map((mode) => settle(plan({ mode, base: null, baseSrc: 'start' }), low).kcal)).toEqual([2900, 3100, 3300]);
    expect(settle(plan(), low).baseSrc).toBe('low');
  });
  it('one huge game day moves the goal by at most 100', () => {
    const s = settle(plan(), inp({ whoop: burn(3300) })); const rows = burn(3300, 14, addDays(T, 12)); rows[0].calories_burned = 7500;
    expect(stepPlan(s, inp({ today: addDays(T, 12), whoop: rows })).kcal).toBe(3200);
  });
  it('changes by at most 100 a day', () => {
    let s = plan({ mode: 'build', kcal: 2900 }); const seen = [s.kcal];
    for (let k = 0; k < 8; k++) { const today = addDays(T, k); s = stepPlan(s, inp({ today, whoop: burn(3300, 14, today) })); seen.push(s.kcal); }
    expect(seen.slice(1).every((x, i) => Math.abs(x - seen[i]) <= 100)).toBe(true); expect(s.kcal).toBe(3500);
  });
  it('missing WHOOP days keep the last goal', () => {
    const s = stepPlan(plan({ kcal: 3100 }), inp()); expect([s.kcal, s.fresh]).toEqual([3100, false]);
  });
  it('is set once a day: later data the same day changes nothing', () => {
    const s = stepPlan(plan(), inp({ whoop: burn(3300) }));
    expect(stepPlan(s, inp({ whoop: burn(2900), weighIns: weights(185, 1) }))).toBe(s);
  });
  it('ignores recovery', () => {
    const low = burn(3300).map((r) => ({ ...r, recovery_score: 5 }));
    expect(stepPlan(plan(), inp({ whoop: low })).kcal).toBe(stepPlan(plan(), inp({ whoop: burn(3300) })).kcal);
  });
  it('a new mode waits for the next morning', () => {
    const s = stepPlan(plan(), inp({ whoop: burn(3300) })); setMode(s, 'maintain', T);
    expect(s.kcal).toBe(3100); expect(stepPlan(s, inp({ today: addDays(T, 1), whoop: burn(3300, 14, addDays(T, 1)) })).kcal).toBe(3200);
  });
  it('manual number works right away, stays inside 2900-3700, and ignores WHOOP', () => {
    const s = stepPlan(plan(), inp({ whoop: burn(3300) })); setManual(s, 3400); expect(s.kcal).toBe(3400);
    expect(stepPlan(s, inp({ today: addDays(T, 1), whoop: burn(5000), weighIns: weights(180, -2) })).kcal).toBe(3400);
    setManual(s, 1500); expect(s.kcal).toBe(2900); setManual(s, 9000); expect(s.kcal).toBe(3700);
  });
});

describe('weight trend', () => {
  it('needs 3 weigh-ins in the 7 days', () => { expect(avgWeight(weights(185, 0, 2), addDays(T, -1))).toBeNull(); expect(avgWeight(weights(185, 0, 3), addDays(T, -1))).toBe(185); });
  it('losing more than 1 lb a week: up by 150, once a week, never over the maximum', () => {
    const s = stepPlan(plan(), inp({ whoop: burn(3300), weighIns: weights(184, -1.6) })); expect([s.adj, s.target, s.kcal]).toEqual([150, 3250, 3200]);
    const next = stepPlan(s, inp({ today: addDays(T, 1), whoop: burn(3300, 14, addDays(T, 1)), weighIns: weights(184, -1.6, 35, addDays(T, 1)) })); expect([next.adj, next.kcal]).toEqual([150, 3250]);
    const top = settle(plan({ mode: 'build', base: 3600 }), inp({ whoop: burn(3600), weighIns: weights(184, -1.6) }), 40); expect([top.kcal, top.adj]).toEqual([3700, 0]);
  });
  it('losing 0.5 lb a week changes nothing', () => { expect(stepPlan(plan(), inp({ whoop: burn(3300), weighIns: weights(184, -0.5) })).adj).toBe(0); });
  it('flat for 3 weeks: checks food logging before lowering by 100', () => {
    const old = plan({ modeSince: addDays(T, -30) }), flat = { whoop: burn(3300), weighIns: weights(184, 0) };
    const patchy = inp({ ...flat, food: { [addDays(T, -1)]: 2800 } }), s = stepPlan(old, patchy);
    expect(s.adj).toBe(0); expect(notices(s, patchy).find((n) => n.id === 'stall')?.body).toMatch(/1 of the last 21 days/);
    expect(stepPlan(old, inp({ ...flat, food: fullLog() })).adj).toBe(-100);
  });
  it('flat for 3 weeks at 2900 stays at 2900', () => {
    const i = inp({ whoop: burn(1686), weighIns: weights(184, 0), food: fullLog() });
    const s = stepPlan(plan({ modeSince: addDays(T, -30), kcal: 2900, base: 3100, baseSrc: 'low' }), i); expect([s.kcal, s.adj]).toEqual([2900, 0]);
    expect(notices(s, i).find((n) => n.id === 'stall')?.body).toMatch(/minimum/);
  });
});

describe('switch rules', () => {
  it('at 175 it changes to Maintain by itself, and a goal under 175 is refused', () => {
    const s = stepPlan(plan(), inp({ whoop: burn(3300), weighIns: weights(174.7, -0.5) })); expect(s.mode).toBe('maintain'); expect(notices(s, inp()).map((n) => n.id)).toContain('reached');
    expect(clampGoalLb(160)).toBe(175); expect(stepPlan(plan(), inp({ goalLb: 160, weighIns: weights(174.9, 0) })).mode).toBe('maintain');
    expect(stepPlan(plan(), inp({ weighIns: weights(176, -0.5) })).mode).toBe('lean');
  });
  it('checkpoints at 183 and 179 ask once each', () => {
    const at = (lb: number) => inp({ weighIns: weights(lb, -0.5) }); const s = plan();
    expect(notices(s, at(184.5)).some((n) => n.checkpoint)).toBe(false);
    const n = notices(s, at(182.5)).find((x) => x.checkpoint)!; expect(n.checkpoint).toBe(183); answerNotice(s, n, 'keep', T); expect(s.mode).toBe('lean');
    expect(notices(s, at(182.4)).some((x) => x.checkpoint)).toBe(false);
    const m = notices(s, at(178.5)).find((x) => x.checkpoint)!; expect(m.checkpoint).toBe(179); answerNotice(s, m, 'maintain', T); expect(s.mode).toBe('maintain');
  });
  it('main lifts down two weeks in a row: suggests Maintain, does not switch', () => {
    const y = addDays(T, -1), drop = [lift(addDays(y, -14), 'bench', 165), lift(addDays(y, -7), 'bench', 160), lift(y, 'bench', 155)];
    expect(droppingLifts(drop, y)).toEqual({ dropping: ['Bench'], measured: 1 });
    const s = stepPlan(plan(), inp({ sessions: drop })); expect(s.mode).toBe('lean'); expect(notices(s, inp({ sessions: drop })).map((n) => n.id)).toContain('strength');
    expect(droppingLifts([drop[0], lift(addDays(y, -7), 'bench', 165), drop[2]], y).dropping).toEqual([]);
  });
  it('8 weeks of Lean out: suggests a 2-week break, then offers Lean out again', () => {
    const s = plan({ modeSince: addDays(T, -56) }), n = notices(s, inp()).find((x) => x.id === 'break')!; expect(n).toBeTruthy();
    expect(notices(plan({ modeSince: addDays(T, -55) }), inp()).some((x) => x.id === 'break')).toBe(false);
    answerNotice(s, n, 'break', T); expect(s.mode).toBe('maintain'); expect(daysBetween(T, s.breakUntil!)).toBe(14);
    expect(notices(s, inp({ today: addDays(T, 13) })).some((x) => x.id === 'back')).toBe(false); expect(notices(s, inp({ today: addDays(T, 14) })).some((x) => x.id === 'back')).toBe(true);
  });
  it('in season holds Maintain, and the old mode comes back after', () => {
    const s = plan(); setInSeason(s, true, T); expect(targetOf(s)).toBe(3300); expect(notices(s, inp({ weighIns: weights(182, -0.5) }))).toEqual([]);
    setInSeason(s, false, T); expect(targetOf(s)).toBe(3100);
  });
  it('"not now" hides a suggestion for a week', () => {
    const s = plan({ modeSince: addDays(T, -60) }); answerNotice(s, notices(s, inp())[0], 'snooze', T);
    expect(notices(s, inp({ today: addDays(T, 6) }))).toEqual([]); expect(notices(s, inp({ today: addDays(T, 7) }))).toHaveLength(1);
  });
});

describe('why this goal', () => {
  it('the lines add up to the goal', () => {
    const s = settle(plan(), inp({ whoop: burn(3300) })); const l = whyLines(s);
    expect(l.map((x) => x.value)).toEqual(['3,300', '- 200', '3,100']); expect(l.at(-1)!.total).toBe(true);
  });
  it('says so when WHOOP is too low or missing', () => {
    expect(whyLines(settle(plan(), inp({ whoop: burn(1686) })))[0].note).toMatch(/1,686.*too low/);
    expect(whyLines(stepPlan(plan(), inp()))[0].note).toMatch(/last average is kept/);
    expect(whyLines(newPlan(T))[0].label).toBe('Starting number');
  });
});
