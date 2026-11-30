import { db, getKV, setKV } from '../db';
import type { Food, Macros, Meal, MealRating, Recipe, RecipePlan, GroceryItem, ISODate, PantryItem } from '../types';
import { RECIPES } from '../data/recipes';
import { isDisliked, isUltraProcessed } from '../data/foods';
import { foodsByKey, ratingOf, fmtServ } from './food';
import { scaleMacros } from './macros';
import { dow } from './dates';

export async function allRecipes(): Promise<Recipe[]> { return [...RECIPES, ...(await db.recipes.toArray())]; }

export type FoodLookup = { byKey: Record<string, Food>; byId: Record<number, Food> };
export async function foodLookup(): Promise<FoodLookup> {
  const all = await db.foods.toArray();
  return { byKey: Object.fromEntries(all.filter((f) => f.key).map((f) => [f.key!, f])), byId: Object.fromEntries(all.map((f) => [f.id!, f])) };
}
export function ingFood(l: FoodLookup, ing: { food: string; foodId?: number }): Food | undefined { return ing.foodId != null ? l.byId[ing.foodId] : l.byKey[ing.food]; }

/** Macros per serving. */
export function recipeMacros(r: Recipe, l: FoodLookup): Macros {
  if (r.restaurant && r.macros) return r.macros; // restaurant orders keep their reviewed totals
  if (r.macros && r.custom && !r.ingredients.length) return r.macros;
  const tot = { kcal: 0, p: 0, c: 0, f: 0 };
  for (const ing of r.ingredients) { const f = ingFood(l, ing); if (!f) continue; tot.kcal += f.macros.kcal * ing.servings; tot.p += f.macros.p * ing.servings; tot.c += f.macros.c * ing.servings; tot.f += f.macros.f * ing.servings; }
  return scaleMacros(tot, 1 / Math.max(1, r.servings));
}
export function recipeGrams(r: Recipe, l: FoodLookup, ingI: number, servings: number): number | null {
  const ing = r.ingredients[ingI]; const f = ingFood(l, ing);
  const g = ing.grams ?? (f?.serving.grams ? f.serving.grams * ing.servings : null);
  return g == null ? null : Math.round((g * servings) / r.servings);
}

// ---------- amount scaling ("1 1/4 cups" x 1.5 -> "1 3/4 cups") ----------
function parseNum(s: string): number | null {
  const m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/); if (m) return +m[1] + +m[2] / +m[3];
  const f = s.match(/^(\d+)\/(\d+)$/); if (f) return +f[1] / +f[2];
  return isFinite(+s) ? +s : null;
}
export function fmtQty(n: number): string {
  const whole = Math.floor(n + 1e-9), frac = n - whole;
  const fr: [number, string][] = [[0, ''], [0.25, '1/4'], [1 / 3, '1/3'], [0.5, '1/2'], [2 / 3, '2/3'], [0.75, '3/4'], [1, '']];
  let best = fr[0]; for (const x of fr) if (Math.abs(x[0] - frac) < Math.abs(best[0] - frac)) best = x;
  if (Math.abs(best[0] - frac) > 0.09 && n < 10) return (Math.round(n * 10) / 10).toString();
  const w = best[0] === 1 ? whole + 1 : whole;
  return [w || (best[1] ? '' : '0'), best[1]].filter(Boolean).join(' ') || '0';
}
export function scaleAmount(text: string, k: number): string {
  if (Math.abs(k - 1) < 1e-6) return text;
  const m = text.match(/^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)(.*)$/);
  if (!m) return `${text} (x${fmtServ(k)})`;
  const n = parseNum(m[1].trim());
  return n == null ? text : `${fmtQty(n * k)}${m[2]}`;
}

// ---------- suggestions ----------
export const MEAL_TAG: Record<Meal, Recipe['tags'][number][]> = { breakfast: ['Breakfast'], lunch: ['Lunch'], snack: ['Snack', 'Pre-practice', 'Post-lift'], dinner: ['Dinner', 'Lunch'] };

export function recipeAllowed(r: Recipe, l: FoodLookup, dislikes: string[], ratings: MealRating[]): boolean {
  if (isDisliked(r.name, [], dislikes) || isUltraProcessed(r.name)) return false;
  for (const ing of r.ingredients) { const f = ingFood(l, ing); const text = `${ing.amount} ${f?.name ?? ''}`; if (isDisliked(text, f?.tags ?? [], dislikes) || (f && isUltraProcessed(f.name, f.source === 'off' ? f.nova : undefined))) return false; }
  const rt = ratingOf(ratings, r.id);
  return !(rt.last === 1 || (rt.avg != null && rt.avg < 1.6));
}

/** 3 recipes that fit what's left today (protein first) and likes/dislikes. */
export function suggestRecipes(recipes: Recipe[], l: FoodLookup, meal: Meal, left: { kcal: number; p: number }, dislikes: string[], ratings: MealRating[], favs: string[] = [], date?: ISODate): { r: Recipe; m: Macros; servings: number }[] {
  const tags = MEAL_TAG[meal];
  const share = meal === 'snack' ? 0.2 : meal === 'dinner' ? 0.9 : 0.4;
  const target = { kcal: Math.max(250, left.kcal * share), p: Math.max(20, left.p * (meal === 'dinner' ? 0.9 : 0.4)) };
  const weekend = date ? dow(date) === 0 || dow(date) === 6 : true;
  // restaurant orders are only suggested when favorited
  const scored = recipes.filter((r) => (!r.restaurant || favs.includes(r.id)) && r.tags.some((t) => tags.includes(t)) && recipeAllowed(r, l, dislikes, ratings))
    .filter((r) => weekend || r.id !== 'b-steak-eggs')
    .map((r) => {
      const m = recipeMacros(r, l);
      const servings = meal === 'snack' ? 1 : Math.max(1, Math.min(2, Math.round((target.kcal / Math.max(1, m.kcal)) * 2) / 2));
      const sm = scaleMacros(m, servings);
      const rt = ratingOf(ratings, r.id);
      let s = -Math.max(0, target.p - sm.p) / target.p * 3 - Math.abs(sm.kcal - target.kcal) / target.kcal * 1.5 - Math.max(0, sm.kcal - left.kcal) / 200;
      s += (sm.p * 4) / Math.max(1, sm.kcal); // protein density
      if (rt.avg != null) s += (rt.avg - 3) * 0.3;
      if (favs.includes(r.id)) s += 0.4;
      return { r, m: sm, servings, s };
    }).sort((a, b) => b.s - a.s);
  return scored.slice(0, 3).map(({ r, m, servings }) => ({ r, m, servings }));
}

export async function logRecipe(date: ISODate, meal: Meal, r: Recipe, servings: number) {
  const l = await foodLookup();
  const m = scaleMacros(recipeMacros(r, l), servings);
  if (r.restaurant) { const { logRestaurantOrder } = await import('./restaurant'); return logRestaurantOrder(r, date, meal, servings); }
  return db.diary.add({ date, meal, name: r.name, servings, macros: m, ts: Date.now(), recipeId: r.id, templateId: r.id, amountLabel: `${fmtServ(servings)} serving${servings === 1 ? '' : 's'} - ${r.servingSize.replace(/^1 serving = /, '')}` });
}

export async function favorites(): Promise<string[]> { return getKV('recipeFavs', []); }
export async function toggleFavorite(id: string) { const f = await favorites(); await setKV('recipeFavs', f.includes(id) ? f.filter((x) => x !== id) : [...f, id]); }

// ---------- grocery ----------
export interface GroceryLine { key: string; name: string; store: string; section: string; amount: string; servings: number; packages: number; pkgLabel: string; have: boolean; manualId?: number }

export function buildGrocery(plan: RecipePlan | undefined, extras: GroceryItem[], recipes: Recipe[], l: FoodLookup, pantry: PantryItem[]): GroceryLine[] {
  const tot: Record<string, number> = {};
  const add = (key: string, n: number) => { tot[key] = (tot[key] ?? 0) + n; };
  if (plan) for (const items of Object.values(plan.days)) for (const it of items) {
    const r = recipes.find((x) => x.id === it.recipeId); if (!r || r.restaurant) continue; // takeout has no groceries
    for (const ing of r.ingredients) { const f = ingFood(l, ing); if (f) add(f.key ?? `id:${f.id}`, (ing.servings * it.servings) / r.servings); }
  }
  for (const e of extras) if (e.foodKey && e.servings) add(e.foodKey, e.servings);
  const out: GroceryLine[] = [];
  for (const [key, n] of Object.entries(tot)) {
    const f = key.startsWith('id:') ? l.byId[+key.slice(3)] : l.byKey[key]; if (!f) continue;
    const have = pantry.some((p) => p.have && (p.name.toLowerCase() === f.name.toLowerCase() || f.name.toLowerCase().includes(p.name.toLowerCase())));
    const per = f.pkg?.qty ?? 1;
    const packages = Math.max(1, Math.ceil(n / per - 0.05));
    const pkg = f.pkg?.label ?? 'package';
    out.push({ key, name: f.name, store: f.store && f.store !== 'Any' ? f.store : 'Publix', section: f.section ?? 'pantry', servings: n, packages, pkgLabel: pkg, amount: `${packages > 1 ? packages + ' x ' : ''}${pkg}`, have });
  }
  for (const e of extras) if (!e.foodKey) out.push({ key: `m:${e.id}`, name: e.name, store: e.store ?? 'Publix', section: e.section ?? 'other', servings: 0, packages: 1, pkgLabel: '', amount: e.amount ?? '', have: false, manualId: e.id });
  return out.sort((a, b) => a.store.localeCompare(b.store) || a.section.localeCompare(b.section) || a.name.localeCompare(b.name));
}

export function groceryText(lines: GroceryLine[], title: string): string {
  const stores = [...new Set(lines.map((l) => l.store))].sort();
  return [title, '', ...stores.flatMap((s) => [s.toUpperCase(), ...[...new Set(lines.filter((l) => l.store === s).map((l) => l.section))].flatMap((sec) => [`  ${sec[0].toUpperCase()}${sec.slice(1)}`, ...lines.filter((l) => l.store === s && l.section === sec).map((l) => `  - ${l.amount ? l.amount + ' ' : ''}${l.name}`)]), ''])].join('\n').trim();
}

// ---------- prep day ----------
export interface PrepTask { id: string; text: string; min: number; fresh?: boolean }
export function buildPrep(plan: RecipePlan | undefined, recipes: Recipe[]): { tasks: PrepTask[]; containers: { day: string; text: string; fresh: boolean }[]; total: number } {
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const tasks: PrepTask[] = []; const containers: { day: string; text: string; fresh: boolean }[] = [];
  if (!plan) return { tasks, containers, total: 0 };
  const batch: Record<string, { r: Recipe; servings: number; days: string[]; fresh: boolean }> = {};
  for (const [date, items] of Object.entries(plan.days).sort()) {
    const d = dow(date); if (d === 0 || d === 6) continue;
    for (const it of items) {
      const r = recipes.find((x) => x.id === it.recipeId); if (!r || r.restaurant) continue; // nothing to prep for takeout
      const perishable = r.ingredients.some((i) => i.food === 'salmon') || (r.id.includes('egg') && r.id !== 'b-egg-muffins');
      const fresh = perishable && d >= 4;
      const k = r.id + (fresh ? ':fresh' : '');
      const b = batch[k] ?? (batch[k] = { r, servings: 0, days: [], fresh });
      b.servings += it.servings; b.days.push(DOW[d]);
      if (it.meal === 'lunch' || r.tags.includes('Packable for school')) containers.push({ day: DOW[d], text: `${r.name} (${fmtServ(it.servings)} serving${it.servings === 1 ? '' : 's'})`, fresh });
    }
  }
  for (const [k, b] of Object.entries(batch)) {
    const batches = Math.max(1, Math.ceil(b.servings / b.r.servings));
    const min = Math.round((b.r.prepMin + b.r.cookMin) * (batches > 1 ? 1.4 : 1));
    tasks.push({ id: k, text: `${b.fresh ? 'Wednesday night: ' : ''}${b.r.name}: make ${batches > 1 ? batches + ' batches' : '1 batch'} (${fmtServ(b.servings)} servings for ${b.days.join(', ')}).`, min, fresh: b.fresh });
  }
  if (containers.length) tasks.push({ id: 'portion', text: `Portion into ${containers.length} labeled containers.`, min: 10 });
  const total = Math.round(tasks.filter((t) => !t.fresh).reduce((a, t) => a + t.min, 0) * 0.7);
  return { tasks, containers, total };
}
