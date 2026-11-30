// Saving restaurant orders (from a receipt) into the Recipe Book + My Foods, and logging them.
import { db } from '../db';
import type { Food, ISODate, Meal, Recipe, RestaurantItem } from '../types';
import { scaleMacros } from './macros';
import { fmtServ } from './food';
import { itemMacros, orderSignature, norm, type ReviewItem } from './receipt';

const slug = (s: string) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'order';
const portionWord = (p: number) => (p === 1 ? '' : p === 0.5 ? ', half' : `, ${fmtServ(p)} of it`);

/** Each item also becomes a My Foods entry ("Viva Chicken - 1/4 Chicken Dark"), reused if it already exists. */
async function upsertItemFood(restaurant: string, it: ReviewItem): Promise<number> {
  const name = `${restaurant} - ${it.name}${it.modifiers.length ? ` (${it.modifiers.join(', ')})` : ''}`;
  const macros = itemMacros(it);
  const existing = (await db.foods.where('name').equals(name).toArray()).find((f) => f.brand === restaurant);
  const food: Food = {
    ...(existing ?? {}), name, brand: restaurant, store: 'Any',
    serving: { qty: 1, unit: 'serving', label: it.serving ? `1 ${it.serving}` : '1 order item' },
    macros, tags: ['restaurant'], custom: true, source: 'custom',
    ingredients: it.note ? `Estimate: ${it.note}` : existing?.ingredients,
  };
  if (existing?.id != null) { await db.foods.put({ ...food, id: existing.id }); return existing.id; }
  return db.foods.add(food);
}

export async function saveRestaurantMeal(restaurant: string, items: ReviewItem[], opts: { existingId?: string; date?: ISODate; mealHint?: Meal } = {}): Promise<Recipe> {
  const name = restaurant.trim() || 'Restaurant';
  const eaten = items.filter((i) => i.ate && i.name.trim());
  const prev = opts.existingId ? await db.recipes.get(opts.existingId) : undefined;
  const ritems: RestaurantItem[] = [];
  for (const it of eaten) {
    const foodId = await upsertItemFood(name, it);
    ritems.push({ name: it.name.trim(), qty: it.qty, portion: it.portion, modifiers: it.modifiers, foodId, macros: itemMacros(it), confidence: it.confidence, note: it.note, price: it.price });
  }
  const sig = orderSignature(name, ritems);
  const mealTag = opts.mealHint === 'breakfast' ? 'Breakfast' : opts.mealHint === 'snack' ? 'Snack' : opts.mealHint === 'lunch' ? 'Lunch' : 'Dinner';
  const title = prev?.name && prev.restaurant?.name === name ? prev.name : `${name}: ${ritems.slice(0, 2).map((i) => i.name).join(' + ')}${ritems.length > 2 ? ` + ${ritems.length - 2} more` : ''}`;
  const r: Recipe = {
    id: prev?.id ?? `rest-${slug(name)}-${Date.now().toString(36)}`,
    name: title,
    tags: prev?.tags ?? ['Restaurant', mealTag],
    servings: 1, servingSize: '1 serving = 1 order',
    prepMin: 0, cookMin: 0,
    ingredients: ritems.map((i) => ({ food: '', foodId: i.foodId, servings: i.qty * i.portion, amount: `${i.qty} x ${i.name}${i.modifiers.length ? ` (${i.modifiers.join(', ')})` : ''}${portionWord(i.portion)}` })),
    steps: [], storage: 'Leftovers: fridge up to 3 days.', custom: true,
    macros: scaleMacros(ritems.reduce((a, i) => { const k = i.qty * i.portion; return { kcal: a.kcal + i.macros.kcal * k, p: a.p + i.macros.p * k, c: a.c + i.macros.c * k, f: a.f + i.macros.f * k }; }, { kcal: 0, p: 0, c: 0, f: 0 }), 1),
    restaurant: { name, items: ritems, timesOrdered: prev?.restaurant?.timesOrdered ?? 0, lastHad: prev?.restaurant?.lastHad ?? opts.date, signature: sig, created: prev?.restaurant?.created ?? Date.now() },
  };
  await db.recipes.put(r);
  return r;
}

/** Log a saved restaurant order (0.5 / 1 / 1.5 orders) and count it. */
export async function logRestaurantOrder(r: Recipe, date: ISODate, meal: Meal, orders = 1) {
  const m = scaleMacros(r.macros ?? { kcal: 0, p: 0, c: 0, f: 0 }, orders);
  await db.diary.add({ date, meal, name: r.name, servings: orders, macros: m, ts: Date.now(), recipeId: r.id, templateId: r.id, amountLabel: `${fmtServ(orders)} order${orders === 1 ? '' : 's'} - ${r.restaurant?.items.map((i) => `${i.qty} ${i.name}`).join(', ')}` });
  await bumpOrder(r.id, date);
}
export async function bumpOrder(id: string, date: ISODate) {
  const cur = await db.recipes.get(id);
  if (cur?.restaurant) await db.recipes.put({ ...cur, restaurant: { ...cur.restaurant, timesOrdered: cur.restaurant.timesOrdered + 1, lastHad: !cur.restaurant.lastHad || date > cur.restaurant.lastHad ? date : cur.restaurant.lastHad } });
}

/** "Log once, don't save": one diary line per item eaten. */
export async function logItemsOnce(restaurant: string, items: ReviewItem[], date: ISODate, meal: Meal) {
  const ts = Date.now();
  await db.diary.bulkAdd(items.filter((i) => i.ate && i.name.trim()).map((it, n) => ({
    date, meal, name: `${restaurant || 'Restaurant'} - ${it.name}`, servings: it.qty * it.portion, quick: true,
    macros: scaleMacros(itemMacros(it), it.qty * it.portion), ts: ts + n,
    amountLabel: `${it.qty} x${portionWord(it.portion)}${it.modifiers.length ? ` | ${it.modifiers.join(', ')}` : ''}`.replace('x, ', 'x ').trim(),
  })));
}
