// WHOOP daily numbers (read-only, from the whoop_daily view): which day to show, the 14-day trend, and the
// offline copy. Recovery is display only; the daily burn also feeds the calorie goal (lib/calorieGoal.ts).
import { addDays } from './dates';

export const WHOOP_COLS = 'cycle_id,day,recovery_score,resting_hr,hrv_ms,strain,calories_burned,asleep_minutes,sleep_performance_pct,in_progress';
export interface WhoopDay {
  cycle_id: number; day: string; recovery_score: number | null; resting_hr: number | null; hrv_ms: number | null; strain: number | null;
  calories_burned: number | null; asleep_minutes: number | null; sleep_performance_pct: number | null; in_progress: boolean;
}

/** One row per day, oldest first. Two cycles can land on one day: the highest cycle_id wins. */
export function onePerDay(rows: WhoopDay[]): WhoopDay[] {
  const m = new Map<string, WhoopDay>();
  for (const r of rows) { const x = m.get(r.day); if (!x || r.cycle_id > x.cycle_id) m.set(r.day, r); }
  return [...m.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/** Today if it has a recovery score, else the latest day that does. */
export function dayToShow(rows: WhoopDay[], today: string): WhoopDay | undefined {
  return onePerDay(rows).filter((r) => r.day <= today && r.recovery_score != null).pop();
}

/** The last `n` days ending today. Days with no row stay in the list so gaps show as gaps. */
export function trend(rows: WhoopDay[], today: string, n = 14): { day: string; row?: WhoopDay }[] {
  const by = new Map(onePerDay(rows).map((r) => [r.day, r]));
  return Array.from({ length: n }, (_, i) => { const day = addDays(today, i - n + 1); return { day, row: by.get(day) }; });
}

export function recoveryColor(score: number) { const s = Math.round(score); return s >= 67 ? 'var(--good)' : s >= 34 ? 'var(--warn)' : 'var(--bad)'; }
export function fmtSleep(min: number | null) { if (min == null) return '--'; const m = Math.round(min); return `${Math.floor(m / 60)}h ${m % 60}m`; }

// ---------------- offline copy (this device only: not synced, not in backups) ----------------
const KEY = 'recomp.whoop';
export interface WhoopCache { at: number; rows: WhoopDay[] }
export function readWhoopCache(): WhoopCache | null {
  try { const c = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return Array.isArray(c?.rows) ? c : null; } catch { return null; }
}
export function writeWhoopCache(c: WhoopCache) { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* private mode */ } }
export function clearWhoopCache() { try { localStorage.removeItem(KEY); } catch { /* private mode */ } }
