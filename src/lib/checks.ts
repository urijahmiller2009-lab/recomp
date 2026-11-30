// Today's 5 checkmarks (pure). A "perfect day" is all five; the streak rule itself stays workout + 160 g protein.
import type { Meal } from '../types';

export type CheckKey = 'workout' | 'protein' | 'water' | 'food' | 'sleep';
export interface CheckInput { workoutDone: boolean; protein: number; proteinGoal?: number; waterOz: number; waterGoal: number; meals: Meal[]; sleepLogged: boolean }
export interface Check { key: CheckKey; label: string; icon: string; done: boolean; progress: number }

export const PROTEIN_CHECK = 160;
export function todayChecks(i: CheckInput): Check[] {
  const pg = i.proteinGoal ?? PROTEIN_CHECK;
  const meals = new Set(i.meals);
  const mainMeals = (['breakfast', 'lunch', 'dinner'] as Meal[]).filter((m) => meals.has(m)).length;
  const foodDone = mainMeals === 3 || meals.size >= 3;
  return [
    { key: 'workout', label: 'Workout', icon: 'lift', done: i.workoutDone, progress: i.workoutDone ? 1 : 0 },
    { key: 'protein', label: 'Protein', icon: 'bolt', done: i.protein >= pg, progress: Math.min(1, i.protein / pg) },
    { key: 'water', label: 'Water', icon: 'water', done: i.waterGoal > 0 && i.waterOz >= i.waterGoal, progress: i.waterGoal > 0 ? Math.min(1, i.waterOz / i.waterGoal) : 0 },
    { key: 'food', label: 'Food', icon: 'food', done: foodDone, progress: Math.min(1, Math.max(mainMeals, meals.size) / 3) },
    { key: 'sleep', label: 'Sleep', icon: 'moon', done: i.sleepLogged, progress: i.sleepLogged ? 1 : 0 },
  ];
}
export const isPerfect = (c: Check[]) => c.every((x) => x.done);
export const SLEEP_OPTIONS = Array.from({ length: 11 }, (_, i) => 5 + i * 0.5);
