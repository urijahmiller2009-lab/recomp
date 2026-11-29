// Auto-progression rules (pure functions, unit-tested in progression.test.ts).
import type { ExerciseDef } from '../types';

export interface SetLite { w: number; r: number }
export interface SessionLite { date: string; sets: SetLite[] }
export interface NextTarget { weight: number; reps: string; why: string; kind: 'add' | 'reps' | 'hold' | 'drop' | 'baseline' }

export const REP_LO = 7, REP_HI = 10;

export function defaultStep(ex: Pick<ExerciseDef, 'id' | 'equip' | 'step'>, overrides: Record<string, number> = {}): number {
  if (overrides[ex.id] != null) return overrides[ex.id];
  if (ex.step != null) return ex.step;
  return 5; // upper body, cables, machines with small plates, next dumbbell pair
}

export function roundTo(w: number, step: number, mode: 'near' | 'down' | 'up' = 'near'): number {
  if (step <= 0) return Math.round(w);
  const q = w / step;
  const n = mode === 'down' ? Math.floor(q + 1e-9) : mode === 'up' ? Math.ceil(q - 1e-9) : Math.round(q);
  return +(n * step).toFixed(2);
}

/** Working weight of a session = heaviest completed set. */
export function workingWeight(s: SessionLite): number { return s.sets.length ? Math.max(...s.sets.map((x) => x.w)) : 0; }
function setsAt(s: SessionLite) { const w = workingWeight(s); return s.sets.filter((x) => x.w === w); }

/**
 * Double progression in the 7-10 range.
 * history is oldest -> newest; only completed sets should be passed in.
 */
export function nextTarget(history: SessionLite[], step: number): NextTarget | null {
  const sessions = history.filter((s) => s.sets.length > 0);
  if (!sessions.length) return null;
  const last = sessions[sessions.length - 1];
  const w = workingWeight(last);
  const sets = setsAt(last);
  const reps = sets.map((s) => s.r);
  const minR = Math.min(...reps);
  if (sessions.length === 1 && history.length === 1 && minR >= REP_LO && minR < REP_HI) {
    // first session = baseline, then same rules apply
  }
  if (reps.every((r) => r >= REP_HI)) {
    return { weight: roundTo(w + step, step), reps: '7-8', why: `All sets hit ${REP_HI}+ at ${w} lb - add weight.`, kind: 'add' };
  }
  if (reps.some((r) => r < REP_LO)) {
    const prev = sessions.length > 1 ? sessions[sessions.length - 2] : null;
    const prevUnder = prev ? setsAt(prev).some((s) => s.r < REP_LO) : false;
    if (prevUnder) {
      const dropped = roundTo(w * 0.925, step, 'down');
      const floor = roundTo(w * 0.9, step, 'up');
      const nw = Math.max(Math.min(dropped, w - step), Math.min(floor, w - step));
      return { weight: Math.max(0, nw), reps: '8-10', why: 'Under 7 reps two sessions in a row - drop ~5-10% and build back up.', kind: 'drop' };
    }
    return { weight: w, reps: '7+', why: 'A set fell under 7 reps - keep the weight once.', kind: 'hold' };
  }
  const goal = Math.min(REP_HI, minR + 1);
  return { weight: w, reps: `${goal}+`, why: `Reps in range (${reps.join(', ')}) - same weight, add 1 rep to at least one set.`, kind: 'reps' };
}

/** Epley estimated 1RM. */
export function e1rm(w: number, r: number): number {
  if (w <= 0 || r <= 0) return 0;
  if (r === 1) return w;
  return Math.round(w * (1 + r / 30));
}
export function bestE1rm(sets: SetLite[]): number { return sets.reduce((m, s) => Math.max(m, e1rm(s.w, s.r)), 0); }

/** "5 x 3 @ 75%" -> { sets: 5, reps: 3, pct: 75 } */
export function parsePct(s: string): { sets: number; reps: number; pct?: number } | null {
  const m = s.trim().match(/^(\d+)\s*[xX×]\s*(\d+)(?:\s*@\s*(\d+(?:\.\d+)?)\s*%?)?$/);
  if (!m) return null;
  return { sets: +m[1], reps: +m[2], pct: m[3] ? +m[3] : undefined };
}
export function pctWeight(max: number, pct: number): number { return roundTo((max * pct) / 100, 5); }

/** Plates per side for a 45 lb bar. */
export function platesPerSide(total: number, bar = 45): { plates: number[]; leftover: number } {
  let side = (total - bar) / 2;
  const plates: number[] = [];
  if (side <= 0) return { plates, leftover: 0 };
  for (const p of [45, 35, 25, 10, 5, 2.5]) while (side >= p - 1e-9) { plates.push(p); side -= p; }
  return { plates, leftover: +side.toFixed(2) };
}

/** Clamp an AI-suggested weight: max +10% and +10 lb, never below 70% of last, rounded to step. */
export function validateAiWeight(ai: number, last: number, step: number): number {
  if (!isFinite(ai) || ai < 0) return last;
  if (last <= 0) return roundTo(ai, step);
  const cap = Math.min(last * 1.1, last + 10);
  const floor = last * 0.7;
  const clamped = Math.min(cap, Math.max(floor, ai));
  let r = roundTo(clamped, step);
  if (r > cap) r = roundTo(clamped, step, 'down');
  if (r < floor) r = roundTo(clamped, step, 'up');
  return r;
}

/**
 * Comeback after time off: 10+ days without lifting -> 90% of last weights for one week.
 * liftDates = dates of completed lifting sessions (any order).
 */
export function comebackActive(liftDates: string[], today: string): boolean {
  const ms = (d: string) => new Date(d + 'T12:00:00').getTime();
  const DAY = 86400000;
  const sorted = [...new Set(liftDates)].filter((d) => d <= today).sort();
  const before = sorted.filter((d) => d < today);
  if (!before.length) return false;
  const lastBefore = before[before.length - 1];
  if ((ms(today) - ms(lastBefore)) / DAY >= 10) return true; // first session back
  // any 10+ day gap whose return date is within the last 7 days
  for (let i = sorted.length - 1; i > 0; i--) {
    const back = sorted[i];
    if ((ms(today) - ms(back)) / DAY >= 7) break;
    if ((ms(back) - ms(sorted[i - 1])) / DAY >= 10) return true;
  }
  return false;
}
export function comebackWeight(w: number, step: number) { return roundTo(w * 0.9, step, 'down'); }

/** Did total reps drop two sessions in a row (newest last)? */
export function repsDroppingTwice(history: SessionLite[]): boolean {
  if (history.length < 3) return false;
  const tot = history.slice(-3).map((s) => s.sets.reduce((a, b) => a + b.r * (b.w || 1), 0));
  return tot[1] < tot[0] && tot[2] < tot[1];
}

/** Suggest a lighter week when many exercises stall/drop. */
export function suggestLighterWeek(kinds: NextTarget['kind'][]): boolean {
  const bad = kinds.filter((k) => k === 'hold' || k === 'drop').length;
  return kinds.length >= 4 && bad >= Math.max(3, Math.ceil(kinds.length * 0.4));
}

export type PRKind = 'weight' | 'rep' | 'e1rm';
/** Detect PRs for a new set vs all previous sets of that exercise. */
export function detectPR(prev: SetLite[], set: SetLite): PRKind | null {
  if (set.r <= 0 || set.w < 0) return null;
  if (!prev.length) return null; // first time is a baseline, not a PR
  const maxW = Math.max(...prev.map((s) => s.w));
  if (set.w > maxW) return 'weight';
  const bestRepsAtW = Math.max(0, ...prev.filter((s) => s.w >= set.w).map((s) => s.r));
  if (set.r > bestRepsAtW) return 'rep';
  if (e1rm(set.w, set.r) > bestE1rm(prev)) return 'e1rm';
  return null;
}
