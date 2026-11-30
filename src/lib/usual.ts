import { db, getKV, setKV } from '../db';
import type { ISODate } from '../types';
import { logFood } from './food';

export interface UsualSlot { label: string; foodId?: number }
export const USUAL_DEFAULT: UsualSlot[] = [{ label: 'Chobani drinkable Greek yogurt' }, { label: 'Protein bar' }, { label: 'Spindrift' }];
export async function usualSlots(): Promise<UsualSlot[]> { return getKV('usualBreakfast', USUAL_DEFAULT); }
export async function setUsualSlot(i: number, foodId: number) {
  const s = await usualSlots(); s[i] = { ...s[i], foodId }; await setKV('usualBreakfast', s);
  if (s.every((x) => x.foodId)) {
    const items = s.map((x) => ({ foodId: x.foodId!, servings: 1 }));
    const existing = await db.savedMeals.filter((m) => m.name === 'My usual breakfast').first();
    await db.savedMeals.put({ ...(existing ?? {}), name: 'My usual breakfast', items });
  }
}
export async function logUsual(date: ISODate) {
  const s = await usualSlots();
  for (const x of s) { const f = x.foodId ? await db.foods.get(x.foodId) : undefined; if (f) await logFood(date, 'breakfast', f, 1); }
}
