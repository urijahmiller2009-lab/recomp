import type { Settings, Macros, DiaryEntry, WeighIn, ISODate, MacroTier } from '../types';
import { addDays, daysBetween } from './dates';

export const sumMacros = (xs: { macros: Macros }[]): Macros =>
  xs.reduce((a, b) => ({ kcal: a.kcal + b.macros.kcal, p: a.p + b.macros.p, c: a.c + b.macros.c, f: a.f + b.macros.f }), { kcal: 0, p: 0, c: 0, f: 0 });
export const scaleMacros = (m: Macros, k: number): Macros => ({ kcal: m.kcal * k, p: m.p * k, c: m.c * k, f: m.f * k });
export const kcalFrom = (p: number, c: number, f: number) => Math.round(p * 4 + c * 4 + f * 9);
export const r0 = (n: number) => Math.round(n);

/** 7-day rolling average weight ending on date (uses only days weighed in). */
export function rollingAvg(weighIns: WeighIn[], date: ISODate, days = 7): number | null {
  const from = addDays(date, -(days - 1));
  const xs = weighIns.filter((w) => w.date >= from && w.date <= date);
  if (!xs.length) return null;
  return xs.reduce((a, b) => a + b.lb, 0) / xs.length;
}

/** lb/week change of 7-day average over the last `weeks` weeks. */
export function weeklyRate(weighIns: WeighIn[], date: ISODate, weeks = 1): number | null {
  const now = rollingAvg(weighIns, date);
  const then = rollingAvg(weighIns, addDays(date, -7 * weeks));
  if (now == null || then == null) return null;
  return (now - then) / weeks;
}

export function dailyTotals(diary: DiaryEntry[]): Record<ISODate, Macros> {
  const out: Record<ISODate, Macros> = {};
  for (const e of diary) {
    const t = out[e.date] ?? (out[e.date] = { kcal: 0, p: 0, c: 0, f: 0 });
    t.kcal += e.macros.kcal; t.p += e.macros.p; t.c += e.macros.c; t.f += e.macros.f;
  }
  return out;
}

/** Adaptive TDEE from 14-21 days of logged intake + 7-day avg weight change. null if not enough data. */
export function adaptiveTDEE(diary: DiaryEntry[], weighIns: WeighIn[], today: ISODate): number | null {
  const end = addDays(today, -1);
  const start = addDays(end, -20);
  const totals = dailyTotals(diary.filter((e) => e.date >= start && e.date <= end));
  const logged = Object.entries(totals).filter(([, m]) => m.kcal > 800);
  if (logged.length < 14) return null;
  const avgIntake = logged.reduce((a, [, m]) => a + m.kcal, 0) / logged.length;
  const wStart = rollingAvg(weighIns, addDays(start, 6));
  const wEnd = rollingAvg(weighIns, end);
  if (wStart == null || wEnd == null) return null;
  const span = Math.max(7, daysBetween(addDays(start, 3), addDays(end, -3)));
  const lbPerDay = (wEnd - wStart) / span;
  const tdee = avgIntake - lbPerDay * 3500;
  return Math.round(Math.min(4500, Math.max(2500, tdee)) / 25) * 25;
}

export interface Targets extends Macros { tier: MacroTier; maintenance: number; guardrail: boolean; water: number }

export function maintenanceOf(s: Settings, tdee: number | null): number {
  return s.maintenanceOverride ?? tdee ?? s.maintenanceStart;
}

/** Targets for a day with a calorie plan: protein and fat stay put, carbs take up every change. */
export function planTargets(s: Settings, kcal: number, tier: MacroTier, practice: boolean): Targets {
  const p = s.proteinTarget, f = s.fatTarget;
  return { kcal, p, f, c: Math.max(0, Math.round((kcal - p * 4 - f * 9) / 4)), tier, maintenance: kcal, guardrail: false, water: practice ? s.waterGoalPractice : s.waterGoal };
}

/** Days before the calorie plan began. practice tier = maintenance; everything else = maintenance - 250. */
export function dayTargets(s: Settings, tier: MacroTier, tdee: number | null, guardrail: boolean, practice: boolean): Targets {
  const maint = maintenanceOf(s, tdee) + s.calorieAdjust;
  let kcal = tier === 'practice' ? maint : maint - 250;
  kcal = Math.max(kcal, maint - 400, s.floor);
  if (guardrail) kcal += s.guardrailBoost;
  const p = s.proteinTarget, f = s.fatTarget;
  const c = Math.max(0, Math.round((kcal - p * 4 - f * 9) / 4));
  return { kcal: Math.round(kcal), p, c, f, tier, maintenance: maint, guardrail, water: practice ? s.waterGoalPractice : s.waterGoal };
}

/** Consecutive days (ending yesterday or today) meeting a predicate over logged days. */
export function streak(dates: ISODate[], ok: (d: ISODate) => boolean, today: ISODate): { current: number; best: number } {
  const set = new Set(dates.filter(ok));
  let current = 0;
  let d = set.has(today) ? today : addDays(today, -1);
  while (set.has(d)) { current++; d = addDays(d, -1); }
  const sorted = [...set].sort();
  let best = 0, run = 0, prev: string | null = null;
  for (const x of sorted) { run = prev && daysBetween(prev, x) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = x; }
  return { current, best: Math.max(best, current) };
}
