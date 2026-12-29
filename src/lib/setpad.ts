// What the workout screen shows and adds up. Pure, tested in setpad.test.ts.
import type { ExerciseLog, Session, SetLog } from '../types';

/** First number in a rep goal: "7-8" -> 7, "9+" -> 9. */
export const repLow = (s?: string): number => +(s?.match(/\d+/)?.[0] ?? 0);

/** Numbers to start a set from: what is already typed, then today's target, then last time. */
export function suggestSet(e: ExerciseLog, si: number, target?: { weight: number; reps: string } | null, last?: SetLog[] | null): { w: number; r: number } {
  const set = e.sets[si], prev = last?.[Math.min(si, last.length - 1)];
  // a percent lift from school has its own weight, so the 7-10 rep target does not apply to it
  const t = e.pctNote ? null : target;
  return {
    w: set?.w || t?.weight || prev?.w || 0,
    r: set?.r || repLow(t?.reps) || repLow(e.reps) || prev?.r || 0,
  };
}

export const allSetsDone = (e: ExerciseLog) => e.sets.length > 0 && e.sets.every((x) => x.done);

/** Where to go after checking off a set. Supersets alternate with no rest between partners. */
export function afterSet(xs: ExerciseLog[], ei: number): { next: number; rest: boolean; finished: boolean } {
  const open = (i: number) => xs[i].sets.some((x) => !x.done);
  if (!xs.some((_, i) => open(i))) return { next: ei, rest: false, finished: true };
  const g = xs[ei].group;
  if (g) {
    const pals = xs.map((x, i) => (x.group === g ? i : -1)).filter((i) => i >= 0);
    const later = pals.find((i) => i > ei && open(i));
    if (later != null) return { next: later, rest: false, finished: false };
    const again = pals.find(open);
    if (again != null) return { next: again, rest: true, finished: false };
  }
  if (open(ei)) return { next: ei, rest: true, finished: false };
  const order = [...xs.keys()];
  return { next: order.slice(ei + 1).find(open) ?? order.find(open)!, rest: true, finished: false };
}

export interface Totals { sets: number; planned: number; volume: number; prs: { name: string; w: number; r: number; kind: string }[] }
export function sessionTotals(s: Pick<Session, 'exercises'>): Totals {
  const out: Totals = { sets: 0, planned: 0, volume: 0, prs: [] };
  for (const e of s.exercises) for (const x of e.sets) {
    out.planned++;
    if (!x.done) continue;
    out.sets++; out.volume += x.w * x.r;
    if (x.pr) out.prs.push({ name: e.name, w: x.w, r: x.r, kind: x.pr });
  }
  return out;
}
