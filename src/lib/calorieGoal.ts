// The daily calorie goal. Pure functions: yesterday's plan + the data so far = today's plan.
// Set once a day, on the first open. Nothing here reads recovery, and nothing changes a goal that is already set for today.
import { MAIN_LIFTS, MODE_LABEL, PLAN, type Mode } from '../config/plan';
import type { ISODate, Session, WeighIn } from '../types';
import { addDays, daysBetween } from './dates';
import { bestE1rm } from './progression';
import { onePerDay, type WhoopDay } from './whoop';

export const PLAN_KEY = 'caloriePlan';
export interface PlanState {
  v: 1;
  start: ISODate;
  mode: Mode; modeSince: ISODate;
  /** Goal weight, if it was changed from the one in config/plan.ts. */
  goalLb?: number;
  inSeason: boolean;
  manual: number | null;
  /** Daily burn the goal is built on. null until WHOOP has enough days. */
  base: number | null; baseSrc: 'start' | 'whoop' | 'low';
  /** Last WHOOP average, and how many days were in it. fresh = worked out on `date`. */
  avg: number | null; good: number; fresh: boolean;
  /** Weight-trend correction on top of the mode. */
  adj: number; adjAt: ISODate | null; adjWhy: string;
  /** Today's goal, the day it was set, and where it is heading. */
  kcal: number; date: ISODate; target: number;
  history: Record<ISODate, number>;
  /** Set while on a planned Maintain break from Lean out. */
  breakUntil?: ISODate;
  /** The day the goal weight was reached and Maintain switched on by itself. */
  reachedAt?: ISODate;
  /** Checkpoints already answered. */
  checkpoints: number[];
  snoozed: Record<string, ISODate>;
}
export interface PlanInput {
  today: ISODate; whoop: WhoopDay[]; weighIns: WeighIn[]; sessions: Session[];
  /** Calories logged per day. */
  food: Record<ISODate, number>;
  goalLb: number;
}

const C = PLAN.calories, B = PLAN.body;
export const clampKcal = (n: number) => Math.min(C.max, Math.max(C.min, Math.round(n / C.roundTo) * C.roundTo));
export const clampGoalLb = (n: number) => Math.max(B.minGoalLb, n);
export const effectiveMode = (s: Pick<PlanState, 'mode' | 'inSeason'>): Mode => (s.inSeason ? 'maintain' : s.mode);

/** Average weight over the 7 days ending on `end`; null with too few weigh-ins to trust. */
export function avgWeight(weighIns: WeighIn[], end: ISODate): number | null {
  const from = addDays(end, -(B.avgDays - 1));
  const xs = weighIns.filter((w) => w.date >= from && w.date <= end);
  return xs.length < B.minWeighIns ? null : xs.reduce((a, w) => a + w.lb, 0) / xs.length;
}
/** Change in the 7-day average over `weeks` weeks (total lb, negative = lost). */
export function weightChange(weighIns: WeighIn[], end: ISODate, weeks: number): number | null {
  const now = avgWeight(weighIns, end), then = avgWeight(weighIns, addDays(end, -7 * weeks));
  return now == null || then == null ? null : now - then;
}

/** Burn from finished, scored days before today. Workouts are already inside a day's number, so they are never added. */
export function whoopBurn(rows: WhoopDay[], today: ISODate): { avg: number | null; good: number } {
  const from = addDays(today, -C.windowDays);
  const days = onePerDay(rows.filter((r) => !r.in_progress && r.calories_burned != null && r.calories_burned > 0)).filter((r) => r.day >= from && r.day < today);
  return { good: days.length, avg: days.length >= C.minGoodDays ? days.reduce((a, r) => a + r.calories_burned!, 0) / days.length : null };
}

/** Best estimated max per lift in the 7 days ending on `end`. */
function weekBest(sessions: Session[], exId: string, end: ISODate): number | null {
  const from = addDays(end, -6);
  const sets = sessions.filter((s) => s.status === 'done' && s.date >= from && s.date <= end).flatMap((s) => s.exercises.filter((e) => e.exId === exId).flatMap((e) => e.sets.filter((x) => x.done && x.w > 0 && x.r > 0)));
  return sets.length ? bestE1rm(sets) : null;
}
/** Main lifts that went down every week for two weeks in a row. */
export function droppingLifts(sessions: Session[], end: ISODate): { dropping: string[]; measured: number } {
  const dropping: string[] = []; let measured = 0;
  for (const l of MAIN_LIFTS) {
    const w = Array.from({ length: C.strengthDropWeeks + 1 }, (_, i) => weekBest(sessions, l.id, addDays(end, -7 * i)));
    if (w.some((x) => x == null)) continue;
    measured++;
    if (w.every((x, i) => i === 0 || w[i - 1]! < x!)) dropping.push(l.label);
  }
  return { dropping, measured };
}

/** Is the food log complete enough to trust before lowering anything? */
export function loggingOk(food: Record<ISODate, number>, today: ISODate): { ok: boolean; full: number; days: number } {
  const days = C.stallWeeks * 7;
  const full = Array.from({ length: days }, (_, i) => food[addDays(today, -1 - i)] ?? 0).filter((k) => k >= C.fullDayKcal).length;
  return { ok: full >= days * C.loggedShare, full, days };
}

/** Not losing for 3 weeks while in Lean out. */
function stalled(s: PlanState, i: PlanInput): boolean {
  if (effectiveMode(s) !== 'lean' || daysBetween(s.modeSince, i.today) < C.stallWeeks * 7) return false;
  const ch = weightChange(i.weighIns, addDays(i.today, -1), C.stallWeeks);
  return ch != null && ch > -C.stallLb;
}

export function newPlan(today: ISODate): PlanState {
  return { v: 1, start: today, mode: 'lean', modeSince: today, inSeason: false, manual: null, base: null, baseSrc: 'start', avg: null, good: 0, fresh: false,
    adj: 0, adjAt: null, adjWhy: '', kcal: C.start, date: today, target: C.start, history: { [today]: C.start }, checkpoints: [], snoozed: {} };
}

/** The goal for a day: today's, the one that was set back then, or null for days before the plan began. */
export function goalOn(s: PlanState, date: ISODate): number | null {
  if (date >= s.date) return s.kcal;
  if (date < s.start) return null;
  const d = Object.keys(s.history).filter((x) => x <= date).sort().pop();
  return d ? s.history[d] : null;
}

/** Where the goal should end up, before the 100-a-day limit. */
export function targetOf(s: PlanState): number {
  if (s.manual != null) return clampKcal(s.manual);
  if (s.base == null) return clampKcal(C.start + s.adj);
  return clampKcal(s.base + C.offset[effectiveMode(s)] + s.adj);
}

/** The morning step. Does nothing if today's goal is already set. */
export function stepPlan(prev: PlanState | null, i: PlanInput): PlanState {
  const first = !prev;
  if (prev && prev.date >= i.today) return prev;
  const s: PlanState = structuredClone(prev ?? newPlan(i.today));
  const yesterday = addDays(i.today, -1);

  // 1. Burn: a fresh average if there is enough data, otherwise keep the last one.
  const w = whoopBurn(i.whoop, i.today);
  s.good = w.good; s.fresh = w.avg != null;
  if (w.avg != null) {
    s.avg = Math.round(w.avg);
    const low = w.avg < C.min;
    s.base = low ? C.lowWhoopMaintain : w.avg; s.baseSrc = low ? 'low' : 'whoop';
  }

  // 2. Goal weight reached: Maintain switches on by itself.
  const avg = avgWeight(i.weighIns, yesterday);
  if (s.mode === 'lean' && avg != null && avg <= clampGoalLb(i.goalLb)) { setMode(s, 'maintain', i.today); s.reachedAt = i.today; }

  // 3. Weight trend.
  if (s.manual == null) {
    const week = weightChange(i.weighIns, yesterday, 1);
    const since = s.adjAt ? daysBetween(s.adjAt, i.today) : Infinity;
    if (week != null && week < -C.fastLossLbPerWeek && since >= C.raiseEveryDays) adjust(s, C.fastLossRaise, i.today, `losing ${Math.abs(week).toFixed(1)} lb a week, faster than ${C.fastLossLbPerWeek}`);
    else if (since >= C.stallWeeks * 7 && stalled(s, i) && loggingOk(i.food, i.today).ok) adjust(s, -C.stallDrop, i.today, `no real change in ${C.stallWeeks} weeks with food fully logged`);
  }

  // 4. Move toward the target, at most 100 a day. The very first goal is the starting number.
  s.target = targetOf(s);
  if (s.manual != null) s.kcal = s.target;
  else if (!first) {
    const room = C.maxChangePerDay * Math.max(1, daysBetween(s.date, i.today));
    s.kcal = clampKcal(s.kcal + Math.max(-room, Math.min(room, s.target - s.kcal)));
  }
  s.date = i.today;
  s.history[i.today] = s.kcal;
  const keep = addDays(i.today, -200);
  for (const d of Object.keys(s.history)) if (d < keep) delete s.history[d];
  return s;
}

/** Only records a correction that actually moves the goal, so nothing piles up behind the minimum or maximum. */
function adjust(s: PlanState, by: number, today: ISODate, why: string) {
  const before = targetOf(s), t = structuredClone(s); t.adj += by;
  const after = targetOf(t);
  if (after === before) return;
  s.adj += after - before; s.adjAt = today; s.adjWhy = why;
}

// ---------------- things the person changes ----------------
/** A new mode starts tomorrow morning: today's goal stays as it is. */
export function setMode(s: PlanState, mode: Mode, today: ISODate) {
  if (s.mode === mode) return;
  s.mode = mode; s.modeSince = today; s.adj = 0; s.adjAt = null; s.adjWhy = ''; delete s.breakUntil; delete s.reachedAt;
  s.target = targetOf(s);
}
export function setInSeason(s: PlanState, on: boolean, today: ISODate) { s.inSeason = on; s.modeSince = today; s.target = targetOf(s); }
/** Your own number works right away; going back to automatic starts tomorrow. */
export function setManual(s: PlanState, kcal: number | null) {
  s.manual = kcal == null ? null : clampKcal(kcal);
  s.target = targetOf(s);
  if (s.manual != null) { s.kcal = s.manual; s.history[s.date] = s.kcal; }
}

// ---------------- suggestions (never applied without a tap) ----------------
export type NoticeAct = 'maintain' | 'lean' | 'break' | 'keep' | 'snooze' | 'log';
export interface Notice { id: string; title: string; body: string; checkpoint?: number; actions: { label: string; act: NoticeAct }[] }

export function notices(s: PlanState, i: PlanInput): Notice[] {
  const out: Notice[] = [];
  const y = addDays(i.today, -1), mode = effectiveMode(s), avg = avgWeight(i.weighIns, y);
  const quiet = (id: string) => !!s.snoozed[id] && daysBetween(s.snoozed[id], i.today) < C.snoozeDays;
  if (s.reachedAt && !s.snoozed.reached) out.push({ id: 'reached', title: `You reached ${clampGoalLb(i.goalLb)} lb`, body: 'Maintain is on now, so your calories go back up.', actions: [{ label: 'Got it', act: 'snooze' }] });
  if (mode === 'lean' && avg != null) {
    // two passed at once: ask once, about the lower one
    const cp = B.checkpointsLb.filter((c) => avg <= c && !s.checkpoints.includes(c)).sort((a, b) => a - b)[0];
    if (cp) out.push({ id: `cp${cp}`, checkpoint: cp, title: `Checkpoint: ${cp} lb`, body: 'Look at your waist, strength and photos, then decide.', actions: [{ label: 'Keep going', act: 'keep' }, { label: 'Switch to Maintain', act: 'maintain' }] });
  }
  if (mode === 'lean') {
    const d = droppingLifts(i.sessions, y);
    if (d.dropping.length && d.dropping.length * 2 >= d.measured && !quiet('strength')) out.push({ id: 'strength', title: 'Strength is slipping', body: `${d.dropping.join(' and ')} went down two weeks in a row. Eating at Maintain for a while should help.`, actions: [{ label: 'Switch to Maintain', act: 'maintain' }, { label: 'Not now', act: 'snooze' }] });
    if (daysBetween(s.modeSince, i.today) >= C.leanWeeks * 7 && !quiet('break')) out.push({ id: 'break', title: `${C.leanWeeks} weeks of Lean out`, body: `Take ${C.breakWeeks} weeks at Maintain before you go on.`, actions: [{ label: `Start ${C.breakWeeks}-week break`, act: 'break' }, { label: 'Not now', act: 'snooze' }] });
    if (s.manual == null && stalled(s, i) && !quiet('stall')) {
      const l = loggingOk(i.food, i.today);
      if (!l.ok) out.push({ id: 'stall', title: `Weight is flat for ${C.stallWeeks} weeks`, body: `Only ${l.full} of the last ${l.days} days have a full food log. Log every meal first, then the goal can adjust.`, actions: [{ label: 'Got it', act: 'snooze' }] });
      else if (targetOf(s) <= C.min) out.push({ id: 'stall', title: `Weight is flat for ${C.stallWeeks} weeks`, body: `Your goal is already at its ${C.min.toLocaleString('en-US')} minimum, so it stays there.`, actions: [{ label: 'Got it', act: 'snooze' }] });
    }
  }
  if (s.breakUntil && i.today >= s.breakUntil && s.mode === 'maintain' && !s.inSeason && !quiet('back') && (avg == null || avg > clampGoalLb(i.goalLb))) out.push({ id: 'back', title: 'Your Maintain break is done', body: 'Go back to Lean out when you feel ready.', actions: [{ label: 'Back to Lean out', act: 'lean' }, { label: 'Stay on Maintain', act: 'snooze' }] });
  return out;
}

export function answerNotice(s: PlanState, n: Notice, act: NoticeAct, today: ISODate) {
  if (n.checkpoint) s.checkpoints = [...new Set([...s.checkpoints, ...B.checkpointsLb.filter((c) => c >= n.checkpoint!)])];
  if (act === 'maintain') setMode(s, 'maintain', today);
  if (act === 'lean') setMode(s, 'lean', today);
  if (act === 'break') { setMode(s, 'maintain', today); s.breakUntil = addDays(today, C.breakWeeks * 7); }
  if (act === 'snooze') s.snoozed[n.id] = today;
}

// ---------------- "Why this goal?" ----------------
const f = (n: number) => Math.round(n).toLocaleString('en-US');
const signed = (n: number) => (n < 0 ? `- ${f(-n)}` : `+ ${f(n)}`);
export interface WhyLine { label: string; value: string; note?: string; total?: boolean }
export function whyLines(s: PlanState): WhyLine[] {
  if (s.manual != null) return [{ label: 'Your own number', value: f(s.manual), note: 'Manual is on, so WHOOP and your weight trend do not change it.' }, { label: 'Goal today', value: f(s.kcal), total: true }];
  const mode = effectiveMode(s), out: WhyLine[] = [];
  if (s.base == null) out.push({ label: 'Starting number', value: f(C.start), note: `WHOOP has ${s.good} finished day${s.good === 1 ? '' : 's'} in the last ${C.windowDays}. It takes over at ${C.minGoodDays}.` });
  else {
    const stale = s.fresh ? '' : ` Only ${s.good} finished days in the last ${C.windowDays}, so the last average is kept.`;
    if (s.baseSrc === 'low') out.push({ label: 'Maintain', value: f(s.base), note: `WHOOP's average burn is ${f(s.avg!)}, below your ${f(C.min)} minimum. That is too low to use, so your ${f(C.lowWhoopMaintain)} starting number stands in.${stale}` });
    else out.push({ label: 'Average burn from WHOOP', value: f(s.base), note: s.fresh ? `${s.good} finished days out of the last ${C.windowDays}. Workouts are already counted.` : stale.trim() });
    out.push({ label: MODE_LABEL[mode] + (s.inSeason ? ' (in season)' : ''), value: signed(C.offset[mode]) });
  }
  if (s.adj) out.push({ label: 'Weight trend', value: signed(s.adj), note: s.adjWhy ? s.adjWhy[0].toUpperCase() + s.adjWhy.slice(1) + '.' : undefined });
  const raw = (s.base ?? C.start) + (s.base == null ? 0 : C.offset[mode]) + s.adj;
  if (s.target !== Math.round(raw)) out.push({ label: 'Rounded, inside your limits', value: f(s.target), note: `Nearest ${C.roundTo}, never below ${f(C.min)} or above ${f(C.max)}.` });
  if (s.kcal !== s.target) out.push({ label: 'Heading to', value: f(s.target), note: `It moves at most ${C.maxChangePerDay} a day.` });
  out.push({ label: 'Goal today', value: f(s.kcal), total: true });
  return out;
}
