// Streak rules (Fable-style). Pure: unit-tested in streaks.test.ts.
import type { ISODate } from '../types';

export type StreakMark = 'counted' | 'protected' | 'freeze' | 'missed' | 'pending' | 'none';
export interface StreakDay {
  date: ISODate;
  planDone: boolean;   // did the planned thing (lift / cardio / checked-off rest or practice) or a replacement
  proteinOk: boolean;  // logged food with protein >= 160 g
  protectedDay: boolean; // tournament/game, travel, sick, or checked-off rest day
  hasData?: boolean;
}
export const MILESTONES = [3, 7, 14, 30, 50, 75, 100, 150, 200, 365];

export interface StreakResult { marks: Record<ISODate, StreakMark>; current: number; longest: number; total: number; freezes: number; milestones: { n: number; date: ISODate }[] }

/**
 * days: consecutive dates ascending, ending today.
 * - counted: planDone && proteinOk (+1)
 * - protected: protected day that wasn't fully counted (streak survives, no +1)
 * - freeze: a missed day covered by a saved freeze (earn 1 per 7 counted days, max 2)
 * - missed: streak resets to 0
 * - today is 'pending' until it counts (never breaks the streak)
 */
export function computeStreak(days: StreakDay[], today: ISODate): StreakResult {
  const marks: Record<ISODate, StreakMark> = {};
  let cur = 0, longest = 0, total = 0, freezes = 0, earn = 0, started = false;
  const milestones: { n: number; date: ISODate }[] = [];
  for (const d of days) {
    const counted = d.planDone && d.proteinOk;
    if (!started && !counted && !d.hasData) { marks[d.date] = 'none'; continue; }
    started = true;
    if (counted) {
      cur++; total++; earn++;
      if (earn >= 7) { freezes = Math.min(2, freezes + 1); earn = 0; }
      marks[d.date] = 'counted';
      if (MILESTONES.includes(cur)) milestones.push({ n: cur, date: d.date });
    } else if (d.date >= today) marks[d.date] = 'pending';
    else if (d.protectedDay) marks[d.date] = 'protected';
    else if (cur > 0 && freezes > 0) { freezes--; marks[d.date] = 'freeze'; }
    else { marks[d.date] = 'missed'; cur = 0; earn = 0; }
    longest = Math.max(longest, cur);
  }
  return { marks, current: cur, longest, total, freezes, milestones };
}

/** Simple consecutive-run streak (mini streaks). ok(date) for each date ascending; today pending if not ok. */
export function runStreak(dates: ISODate[], ok: (d: ISODate) => boolean, skip: (d: ISODate) => boolean = () => false): { current: number; best: number } {
  let cur = 0, best = 0;
  dates.forEach((d, i) => {
    if (ok(d)) { cur++; best = Math.max(best, cur); }
    else if (skip(d) || i === dates.length - 1) { /* rest day or today: no break */ }
    else cur = 0;
  });
  return { current: cur, best };
}
