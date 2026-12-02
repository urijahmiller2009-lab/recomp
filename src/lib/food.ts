import { db } from '../db';
import type { Food, ISODate, Meal, MealRating } from '../types';
import { scaleMacros } from './macros';

export const fmtServ = (n: number) => (Math.round(n * 100) / 100).toString();

export async function foodsByKey(): Promise<Record<string, Food>> {
  const all = await db.foods.toArray();
  return Object.fromEntries(all.filter((f) => f.key).map((f) => [f.key!, f]));
}

/** "1.5 servings - 2 eggs" style amount label for a logged food. */
export function amountLabel(food: Food, servings: number): string {
  const s = food.serving;
  const n = s.qty * servings;
  const unitWord = s.unit === 'piece' ? (s.label?.replace(/^1\s+/, '').split('(')[0].trim() || 'piece') : s.unit;
  if (s.unit === 'serving') return s.label ? `${fmtServ(servings)} x ${s.label}` : `${fmtServ(servings)} serving${servings === 1 ? '' : 's'}`;
  return `${fmtServ(n)} ${unitWord === 'cup' && n !== 1 ? 'cups' : unitWord}`.trim();
}

export async function logFood(date: ISODate, meal: Meal, food: Food, servings: number, extra: { templateId?: string; planned?: boolean; recipeId?: string } = {}) {
  return db.diary.add({ date, meal, foodId: food.id, name: food.name, servings, macros: scaleMacros(food.macros, servings), ts: Date.now(), amountLabel: amountLabel(food, servings), ...extra });
}
export async function quickAdd(date: ISODate, meal: Meal, name: string, p: number, c: number, f: number) {
  return db.diary.add({ date, meal, name: name || 'Quick add', servings: 1, quick: true, macros: { kcal: Math.round(p * 4 + c * 4 + f * 9), p, c, f }, ts: Date.now(), amountLabel: 'Quick add' });
}

export function ratingOf(ratings: MealRating[], id: string): { avg: number | null; last: number | null; n: number } {
  const xs = ratings.filter((r) => r.key === id).sort((a, b) => a.date.localeCompare(b.date));
  if (!xs.length) return { avg: null, last: null, n: 0 };
  return { avg: xs.reduce((a, b) => a + b.rating, 0) / xs.length, last: xs[xs.length - 1].rating, n: xs.length };
}

export const RATING_TAGS = ['loved it', 'too much prep', 'still hungry', 'too sweet', 'too heavy', 'easy to pack'];
