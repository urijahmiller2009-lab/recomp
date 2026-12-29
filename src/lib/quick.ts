// Quick-add: favorites first, then the foods you log most at this meal. One tap logs the same portion again.
import type { DiaryEntry, ISODate, Meal } from '../types';
import { daysBetween } from './dates';

export const QUICK_FAVS = 'quickFavs'; // kv: list of quickKey names, synced with settings
export const quickKey = (name: string) => name.trim().toLowerCase();

/** Newest entry of each food, best guess first. Pure. */
export function quickFoods(entries: DiaryEntry[], favs: string[], meal: Meal, today: ISODate, limit = 10): DiaryEntry[] {
  const m = new Map<string, { last: DiaryEntry; score: number }>();
  for (const e of entries) {
    if (e.planned || !(e.macros.kcal > 0)) continue;
    const k = quickKey(e.name), age = Math.max(0, daysBetween(e.date, today));
    const score = (e.meal === meal ? 3 : 1) * 0.5 ** (age / 14); // a log loses half its weight every two weeks
    const x = m.get(k);
    if (!x) m.set(k, { last: e, score });
    else { x.score += score; if (e.date > x.last.date || (e.date === x.last.date && e.ts > x.last.ts)) x.last = e; }
  }
  const fav = new Set(favs);
  return [...m].sort(([a, x], [b, y]) => +fav.has(b) - +fav.has(a) || y.score - x.score).slice(0, limit).map(([, x]) => x.last);
}
/** The same food again on another day or meal: a new row, so none of the old row's ids come along. */
export function again(e: DiaryEntry, date: ISODate, meal: Meal): DiaryEntry {
  const { id: _i, uid: _u, dirty: _d, mAt: _m, ...rest } = e as DiaryEntry & { uid?: string; dirty?: number; mAt?: number };
  return { ...rest, date, meal, ts: Date.now() };
}
