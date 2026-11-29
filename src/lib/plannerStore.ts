import { db, getKV, setKV } from '../db';
import type { PlanDay, WeekPlan, ISODate, Meal } from '../types';
import { plannerInput, planDay, parsePick, momDinner, logTemplate, type DayNeeds, type PlannerInput } from './food';
import { weekStart, addDays } from './dates';
import type { DayPlan } from './schedule';
import type { Targets } from './macros';

export async function weekPlanFor(date: ISODate): Promise<WeekPlan | undefined> {
  return db.plans.where('weekStart').equals(weekStart(date)).last();
}

export function needsFrom(plan: DayPlan, t: Targets, dinner: { kcal: number; p: number; c: number; f: number }, novelty: boolean): DayNeeds {
  return { date: plan.date, kcal: t.kcal, p: t.p, practice: plan.practice, slot: plan.slot, sushi: plan.events.some((e) => e.type === 'sushi'), novelty, dinner };
}

/** Today's suggestions: locked weekly plan first, otherwise a stored auto plan, otherwise generate one. */
export async function getDayPlan(plan: DayPlan, t: Targets): Promise<{ day: PlanDay; fromWeek: boolean; inp: PlannerInput }> {
  const inp = await plannerInput();
  const wp = await weekPlanFor(plan.date);
  const sushi = plan.events.some((e) => e.type === 'sushi');
  const fromWeek = wp?.locked ? wp.days.find((d) => d.date === plan.date) : undefined;
  if (fromWeek && !!fromWeek.sushi === sushi) return { day: fromWeek, fromWeek: true, inp };
  const key = `dayplan:${plan.date}`;
  const stored = await getKV<PlanDay | null>(key, null);
  if (stored && !!stored.sushi === sushi) return { day: stored, fromWeek: false, inp };
  const dinner = await momDinner();
  const novelty = new Date(plan.date + 'T12:00:00').getDay() % 3 === 0; // ~2x/week
  const used = { b: new Set<string>(), l: new Set<string>() };
  const day = planDay(inp, needsFrom(plan, t, dinner, novelty), used);
  await setKV(key, day);
  return { day, fromWeek: false, inp };
}

async function saveDay(day: PlanDay, fromWeek: boolean) {
  if (fromWeek) {
    const wp = await weekPlanFor(day.date);
    if (wp) { wp.days = wp.days.map((d) => (d.date === day.date ? day : d)); await db.plans.put(wp); return; }
  }
  await setKV(`dayplan:${day.date}`, day);
}

/** Swap one suggestion. slot: 'breakfast' | 'lunch' | 'snack:<i>' */
export async function swapSuggestion(plan: DayPlan, t: Targets, cur: PlanDay, slot: string, fromWeek: boolean) {
  const inp = await plannerInput();
  const dinner = await momDinner();
  const oldPick = slot === 'breakfast' ? cur.breakfast : slot === 'lunch' ? cur.lunch : cur.snacks[+slot.split(':')[1]]?.t;
  if (!oldPick) return;
  const oldId = parsePick(oldPick).id;
  await db.swaps.add({ templateId: oldId, date: plan.date });
  const prevEx: string[] = (await getKV<string[]>(`swapx:${plan.date}`, []));
  const exclude = [...new Set([...prevEx, oldId])];
  await setKV(`swapx:${plan.date}`, exclude);
  const used = { b: new Set<string>(), l: new Set<string>() };
  const fresh = planDay(inp, needsFrom(plan, t, dinner, false), used, exclude);
  const next: PlanDay = { ...cur, logged: { ...cur.logged } };
  if (slot === 'breakfast') next.breakfast = fresh.breakfast;
  else if (slot === 'lunch') next.lunch = fresh.lunch;
  else { const i = +slot.split(':')[1]; const alt = fresh.snacks[i] ?? fresh.snacks[0]; if (alt) next.snacks = next.snacks.map((s, j) => (j === i ? { ...s, t: alt.t } : s)); }
  await saveDay(next, fromWeek);
}

export async function logSuggestion(cur: PlanDay, slot: string, fromWeek: boolean) {
  const meal: Meal = slot === 'breakfast' ? 'breakfast' : slot === 'lunch' ? 'lunch' : 'snack';
  const p = slot === 'breakfast' ? cur.breakfast : slot === 'lunch' ? cur.lunch : cur.snacks[+slot.split(':')[1]]?.t;
  if (!p) return;
  await logTemplate(cur.date, meal, p, true);
  await saveDay({ ...cur, logged: { ...cur.logged, [slot]: true } }, fromWeek);
  return parsePick(p).id;
}

export function weekDatesFrom(ws: ISODate) { return Array.from({ length: 7 }, (_, i) => addDays(ws, i)); }
