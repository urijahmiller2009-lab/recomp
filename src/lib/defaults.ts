// Smart defaults: pre-fill only, never log anything without a tap.
import type { DiaryEntry, Meal, Settings } from '../types';

export const DEFAULT_MEAL_TIMES = { lunch: '10:30', snack: '14:00', dinner: '17:00' };
const mins = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return (h || 0) * 60 + (m || 0); };
/** Before 10:30 breakfast, 10:30-2 lunch, 2-5 snack, after 5 dinner (times editable in Settings). */
let currentTimes = DEFAULT_MEAL_TIMES;
/** App keeps this in sync with Settings so every picker uses the edited times. */
export function setMealTimesCache(t?: Partial<typeof DEFAULT_MEAL_TIMES>) { currentTimes = { ...DEFAULT_MEAL_TIMES, ...(t ?? {}) }; }
export function mealForTime(d: Date = new Date(), times: { lunch: string; snack: string; dinner: string } = currentTimes): Meal {
  const t = d.getHours() * 60 + d.getMinutes();
  return t < mins(times.lunch) ? 'breakfast' : t < mins(times.snack) ? 'lunch' : t < mins(times.dinner) ? 'snack' : 'dinner';
}
export const mealTimes = (s?: Settings) => ({ ...DEFAULT_MEAL_TIMES, ...(s?.mealTimes ?? {}) });

/** Servings used last time for this food (newest diary entry), else 1. */
export function lastServings(entries: DiaryEntry[], foodId?: number): number {
  if (foodId == null) return 1;
  let best: DiaryEntry | undefined;
  for (const e of entries) if (e.foodId === foodId && (!best || e.ts > best.ts)) best = e;
  return best?.servings && best.servings > 0 ? best.servings : 1;
}

/** Recent / frequent foods ranked by what I usually eat at this time of day (same meal counts 3x). */
export function rankByTimeOfDay(entries: DiaryEntry[], meal: Meal, mode: 'recent' | 'frequent'): number[] {
  const score: Record<number, number> = {};
  const last: Record<number, number> = {};
  for (const e of entries) {
    if (e.foodId == null) continue;
    score[e.foodId] = (score[e.foodId] ?? 0) + (e.meal === meal ? 3 : 1);
    last[e.foodId] = Math.max(last[e.foodId] ?? 0, e.ts + (e.meal === meal ? 14 * 864e5 : 0));
  }
  const ids = Object.keys(score).map(Number);
  return mode === 'frequent' ? ids.sort((a, b) => score[b] - score[a] || last[b] - last[a]) : ids.sort((a, b) => last[b] - last[a]);
}

/** Water buttons: most-used first (+16 oz by default). */
export function waterOrder(counts: Record<string, number>, sizes = [16, 12, 8, 24]): number[] {
  return [...sizes].sort((a, b) => (counts[b] ?? 0) - (counts[a] ?? 0) || sizes.indexOf(a) - sizes.indexOf(b));
}

/** Low end of a rep target: "8-10" -> 8, "7-10" -> 7, "8+" -> 8, "5" -> 5. */
export function repLow(reps?: string): number { const m = String(reps ?? '').match(/\d+/); return m ? +m[0] : 8; }
