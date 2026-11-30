// Builds streak inputs and mini streaks from the schedule, diary and check-offs.
import { db, getKV } from '../db';
import type { ISODate, SuppItem, Meal } from '../types';
import { todayChecks, isPerfect } from './checks';
import { buildPlans, type Ctx } from './schedule';
import { addDays, daysBetween, dow, weekStart } from './dates';
import { dailyTotals } from './macros';
import { computeStreak, runStreak, type StreakDay } from './streaks';

export async function streakData(ctx: Ctx) {
  const today = ctx.today;
  const [diary, checks, weighIns, water] = await Promise.all([db.diary.where('date').aboveOrEqual(addDays(today, -400)).toArray(), db.dayChecks.toArray(), db.weighIns.toArray(), db.waterLog.where('date').aboveOrEqual(addDays(today, -400)).toArray()]);
  const tot = dailyTotals(diary);
  const firstData = [...Object.keys(tot), ...ctx.sessions.map((s) => s.date), ...checks.map((c) => c.date), today].filter((d) => d <= today).sort()[0];
  const start = daysBetween(firstData, today) > 400 ? addDays(today, -400) : firstData;
  const dates: ISODate[] = [];
  for (let d = start; d <= today; d = addDays(d, 1)) dates.push(d);
  const plans = buildPlans(ctx, dates);
  const chk = Object.fromEntries(checks.map((c) => [c.date, c]));
  const days: StreakDay[] = dates.map((d) => {
    const p = plans[d], c = chk[d];
    const evProtected = p.events.some((e) => e.type === 'tournament' || e.type === 'game' || e.type === 'travel' || e.type === 'sick') || !!c?.sick;
    const restLike = p.slot === 'rest' || p.restDay;
    const restDone = restLike && (!!c?.restDone || p.restDay || (p.practice && !!c?.practiceDone));
    const planDone = p.status === 'done' || p.status === 'replaced' || restDone || (p.isLift === false && !p.cardio && !!c?.practiceDone);
    return { date: d, planDone, proteinOk: (tot[d]?.p ?? 0) >= 160, protectedDay: evProtected || restDone, hasData: (tot[d]?.kcal ?? 0) > 0 || p.sessions.length > 0 || !!c };
  });
  const main = computeStreak(days, today);
  // perfect days: all 5 checkmarks (never affects the streak itself)
  const oz: Record<string, number> = {}; for (const w of water) oz[w.date] = (oz[w.date] ?? 0) + w.oz;
  const mealsBy: Record<string, Meal[]> = {}; for (const e of diary) (mealsBy[e.date] ??= []).push(e.meal);
  const checksFor = (d: ISODate) => { const p = plans[d]; return todayChecks({ workoutDone: days.find((x) => x.date === d)?.planDone ?? false, protein: tot[d]?.p ?? 0, waterOz: oz[d] ?? 0, waterGoal: p.practice ? ctx.settings.waterGoalPractice : ctx.settings.waterGoal, meals: mealsBy[d] ?? [], sleepLogged: chk[d]?.sleepHours != null }); };
  const perfect: Record<ISODate, boolean> = {};
  for (const d of dates) perfect[d] = isPerfect(checksFor(d));
  const perfectCount = Object.values(perfect).filter(Boolean).length;
  const logged = runStreak(dates, (d) => (tot[d]?.kcal ?? 0) > 0);
  const protein = runStreak(dates, (d) => (tot[d]?.p ?? 0) >= 160);
  const workout = runStreak(dates, (d) => plans[d].status === 'done' || plans[d].status === 'replaced', (d) => !plans[d].isLift && !plans[d].cardio);
  const weeks = [...new Set(dates.map(weekStart))];
  const wset = new Set(weighIns.map((w) => weekStart(w.date)));
  const weigh = runStreak(weeks, (w) => wset.has(w));
  const t = plans[today];
  const need: string[] = [];
  if (t.isLift || t.cardio) need.push(t.status === 'done' || t.status === 'replaced' ? `${t.cardio ? 'Cardio' : 'Lift'} done` : `${t.cardio ? 'Cardio' : 'Lift'} to do`);
  else need.push(chk[today]?.restDone || t.restDay ? 'Rest day checked off' : 'Check off your rest/practice day');
  need.push(`Protein ${Math.round(tot[today]?.p ?? 0)} / 160 g`);
  return { main, days, plans, perfect, perfectCount, todayChecks: checksFor(today), logged, protein, workout, weigh, todayNeed: need.join('. '), todayTotals: tot[today] };
}

export const DEFAULT_SUPPS: SuppItem[] = [
  { id: 'adderall', name: 'Adderall', kind: 'med', when: 'daily', on: true },
  { id: 'protein', name: 'Protein powder', kind: 'supp', when: 'needProtein', on: true, note: 'Only on days you need it to reach your protein.' },
  { id: 'electrolytes', name: 'Electrolytes / sports drink', kind: 'supp', when: 'practiceCardio', on: true, note: 'Practice and cardio days.' },
  { id: 'vitd', name: 'Vitamin D3', kind: 'supp', when: 'optional', on: true, note: 'Ask your doctor before starting.' },
  { id: 'omega3', name: 'Omega-3 (fish oil)', kind: 'supp', when: 'optional', on: true, note: 'Ask your doctor before starting.' },
];
export async function suppItems(): Promise<SuppItem[]> { return getKV('supps', DEFAULT_SUPPS); }
export const BLOCKED_SUPPS = /pre-?workout|energy drink|fat burner|burner|caffeine pill|testosterone|test booster|sarm|ostarine|rad ?140|lgd|steroid|dmaa|ephedr|clenbuterol|yohimb/i;
export function suppWarning(name: string): string | null {
  if (BLOCKED_SUPPS.test(name)) return 'Not recommended: stimulants, testosterone boosters, SARMs and banned substances are unsafe for a high-school athlete and can break sports rules. Talk to your doctor.';
  if (/creatine/i.test(name)) return 'Check with your doctor and parents before taking creatine.';
  return null;
}
export const isPracticeOrCardio = (dowN: number, practice: boolean, cardio: boolean) => practice || cardio || dowN < 0;
export { dow };
