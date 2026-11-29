import { db, getKV, setKV } from '../db';
import type { Food, Macros, MealTemplate, PlanDay, PlanSnack, ISODate, Meal, MealRating, WeekPlan, PantryItem } from '../types';
import { MEAL_TEMPLATES, isDisliked } from '../data/foods';
import { addDays, dow } from './dates';
import { scaleMacros } from './macros';

export const fmtServ = (n: number) => (Math.round(n * 100) / 100).toString();
export const TPL: Record<string, MealTemplate> = Object.fromEntries(MEAL_TEMPLATES.map((t) => [t.id, t]));

export async function foodsByKey(): Promise<Record<string, Food>> {
  const all = await db.foods.toArray();
  return Object.fromEntries(all.filter((f) => f.key).map((f) => [f.key!, f]));
}

/** "id*1.25" -> { id, factor } */
export function parsePick(s: string): { id: string; factor: number } { const [id, f] = s.split('*'); return { id, factor: f ? +f : 1 }; }
export const pick = (id: string, factor: number) => `${id}*${factor}`;

export function templateMacros(t: MealTemplate, fk: Record<string, Food>, factor = 1): Macros {
  const m = { kcal: 0, p: 0, c: 0, f: 0 };
  for (const it of t.items) { const f = fk[it.food]; if (!f) continue; const k = it.servings * factor; m.kcal += f.macros.kcal * k; m.p += f.macros.p * k; m.c += f.macros.c * k; m.f += f.macros.f * k; }
  return m;
}
export function templateLines(t: MealTemplate, fk: Record<string, Food>, factor = 1): string[] {
  return t.items.map((it) => { const f = fk[it.food]; if (!f) return it.food; const k = it.servings * factor; return `${f.name}: ${fmtServ(k)} x ${f.serving.label ?? f.serving.qty + ' ' + f.serving.unit}`; });
}

export async function logFood(date: ISODate, meal: Meal, food: Food, servings: number, extra: { templateId?: string; planned?: boolean } = {}) {
  return db.diary.add({ date, meal, foodId: food.id, name: food.name, servings, macros: scaleMacros(food.macros, servings), ts: Date.now(), ...extra });
}
export async function logTemplate(date: ISODate, meal: Meal, tplPick: string, planned = true) {
  const { id, factor } = parsePick(tplPick);
  const t = TPL[id] ?? (await customTemplates()).find((x) => x.id === id);
  if (!t) return;
  const fk = await foodsByKey();
  for (const it of t.items) { const f = fk[it.food]; if (f) await logFood(date, meal, f, it.servings * factor, { templateId: id, planned }); }
}
export async function quickAdd(date: ISODate, meal: Meal, name: string, p: number, c: number, f: number) {
  return db.diary.add({ date, meal, name: name || 'Quick add', servings: 1, quick: true, macros: { kcal: Math.round(p * 4 + c * 4 + f * 9), p, c, f }, ts: Date.now() });
}
export async function customTemplates(): Promise<MealTemplate[]> { return getKV('customTemplates', []); }

// ---------------- planner ----------------
function rng(seed: string) { let h = 2166136261; for (const ch of seed) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; }; }

export interface PlannerInput {
  templates: MealTemplate[]; fk: Record<string, Food>; ratings: MealRating[]; dislikes: string[];
  recent: Record<string, ISODate>; // template id -> last date used (diary or plan)
  swapOuts: Record<string, number>; triedIds: Set<string>;
}
export interface DayNeeds { date: ISODate; kcal: number; p: number; practice: boolean; slot: string; sushi: boolean; novelty: boolean; dinner: Macros }

export async function plannerInput(): Promise<PlannerInput> {
  const fk = await foodsByKey();
  const s = (await db.settings.get('main'))!;
  const ratings = await db.ratings.toArray();
  const since = addDays(new Date().toISOString().slice(0, 10), -21);
  const diary = await db.diary.where('date').aboveOrEqual(addDays(since, -60)).toArray();
  const recent: Record<string, ISODate> = {};
  const triedIds = new Set<string>();
  for (const e of diary) if (e.templateId) { triedIds.add(e.templateId); if (!recent[e.templateId] || recent[e.templateId] < e.date) recent[e.templateId] = e.date; }
  const swaps = await db.swaps.where('date').aboveOrEqual(since).toArray();
  const swapOuts: Record<string, number> = {};
  for (const w of swaps) swapOuts[w.templateId] = (swapOuts[w.templateId] ?? 0) + 1;
  // a logged meal after a swap resets "stop planning"
  for (const [id, d] of Object.entries(recent)) if (swaps.some((w) => w.templateId === id && w.date < d)) swapOuts[id] = 0;
  return { templates: [...MEAL_TEMPLATES, ...(await customTemplates())], fk, ratings, dislikes: s.dislikes, recent, swapOuts, triedIds };
}

export function ratingOf(ratings: MealRating[], id: string): { avg: number | null; last: number | null; n: number } {
  const xs = ratings.filter((r) => r.key === id).sort((a, b) => a.date.localeCompare(b.date));
  if (!xs.length) return { avg: null, last: null, n: 0 };
  return { avg: xs.reduce((a, b) => a + b.rating, 0) / xs.length, last: xs[xs.length - 1].rating, n: xs.length };
}

export function allowed(inp: PlannerInput, t: MealTemplate): boolean {
  for (const it of t.items) { const f = inp.fk[it.food]; if (f && isDisliked(f.name, f.tags, inp.dislikes)) return false; }
  if (isDisliked(t.name, t.tags, inp.dislikes)) return false;
  const r = ratingOf(inp.ratings, t.id);
  if (r.last === 1 || (r.avg != null && r.avg < 1.6)) return false;
  if ((inp.swapOuts[t.id] ?? 0) >= 3) return false;
  return true;
}

function choose(inp: PlannerInput, meal: 'breakfast' | 'lunch' | 'snack', budget: { kcal: number; p: number }, date: ISODate, used: Set<string>, opts: { novelty?: boolean; pre?: boolean; proteinFirst?: boolean; exclude?: string[]; rnd: () => number }): string | null {
  const factors = meal === 'snack' ? [1, 1.5] : [0.75, 1, 1.25, 1.5];
  let best: { s: number; v: string } | null = null;
  for (const t of inp.templates) {
    if (t.meal !== meal || used.has(t.id) || opts.exclude?.includes(t.id) || !allowed(inp, t)) continue;
    if (meal !== 'snack') { const last = inp.recent[t.id]; if (last && last > addDays(date, -7) && last < date) continue; }
    if (opts.pre != null && meal === 'snack' && !!t.preWorkout !== opts.pre) continue;
    if (t.tags.includes('weekend') && dow(date) !== 0 && dow(date) !== 6) continue;
    const r = ratingOf(inp.ratings, t.id);
    for (const k of factors) {
      const m = templateMacros(t, inp.fk, k);
      let s = -Math.abs(m.kcal - budget.kcal) / Math.max(150, budget.kcal) * 2 - Math.max(0, budget.p - m.p) / Math.max(10, budget.p) * 2
        - Math.max(0, m.p - budget.p * 1.2) / Math.max(10, budget.p) * 2.5;
      if (r.avg != null) s += (r.avg - 3) * 0.35;
      const tried = inp.triedIds.has(t.id) || r.n > 0;
      if (meal !== 'snack') s += opts.novelty ? (tried ? 0 : 0.8) : (tried ? 0.1 : -0.25);
      if (opts.proteinFirst) s += (m.p * 4) / Math.max(1, m.kcal) * 1.5 - (m.f * 9) / Math.max(1, m.kcal) * 0.8;
      s += opts.rnd() * 0.35;
      if (!best || s > best.s) best = { s, v: pick(t.id, k) };
    }
  }
  return best?.v ?? null;
}

/** Snack slots for a day: pre-lift, between lift + practice, after. */
export function snackSlots(needs: DayNeeds): { label: string; pre: boolean | null }[] {
  const d = dow(needs.date);
  if (needs.sushi) return [{ label: 'Afternoon snack', pre: false }];
  if (needs.practice && d === 2) return [{ label: 'After school (before lifting)', pre: null }, { label: 'Between lift and practice', pre: true }, { label: 'After practice', pre: false }];
  if (needs.practice) return [{ label: 'Before the lift', pre: null }, { label: 'Between lift and practice', pre: true }, { label: 'After practice', pre: false }];
  if (needs.slot === 'school' || needs.slot === 'upper' || needs.slot === 'lower') return [{ label: 'Before the lift', pre: null }, { label: 'After the lift', pre: false }];
  return [{ label: 'Afternoon snack', pre: null }, { label: 'Evening snack', pre: false }];
}

export function planDay(inp: PlannerInput, needs: DayNeeds, used: { b: Set<string>; l: Set<string> }, exclude: string[] = []): PlanDay {
  const rnd = rng(needs.date + exclude.join(','));
  const reserve = needs.sushi ? { kcal: Math.max(1000, needs.kcal * 0.4), p: 40 } : needs.dinner;
  const left = { kcal: needs.kcal - reserve.kcal, p: needs.p - reserve.p };
  const bShare = needs.sushi ? 0.38 : 0.32, lShare = needs.sushi ? 0.42 : 0.38;
  const b = choose(inp, 'breakfast', { kcal: left.kcal * bShare, p: left.p * 0.3 }, needs.date, used.b, { novelty: needs.novelty, proteinFirst: needs.sushi, exclude, rnd }) ?? 'b-scramble-toast*1';
  const l = choose(inp, 'lunch', { kcal: left.kcal * lShare, p: left.p * 0.38 }, needs.date, used.l, { novelty: false, proteinFirst: needs.sushi, exclude, rnd }) ?? 'l-chicken-rice*1';
  used.b.add(parsePick(b).id); used.l.add(parsePick(l).id);
  const bm = templateMacros(TPL[parsePick(b).id] ?? inp.templates.find((t) => t.id === parsePick(b).id)!, inp.fk, parsePick(b).factor);
  const lm = templateMacros(TPL[parsePick(l).id] ?? inp.templates.find((t) => t.id === parsePick(l).id)!, inp.fk, parsePick(l).factor);
  const slots = snackSlots(needs);
  const snackK = Math.max(150, left.kcal - bm.kcal - lm.kcal), snackP = Math.max(10, left.p - bm.p - lm.p);
  const sUsed = new Set<string>();
  const snacks: PlanSnack[] = [];
  for (const sl of slots) {
    const v = choose(inp, 'snack', { kcal: snackK / slots.length, p: snackP / slots.length }, needs.date, sUsed, { pre: sl.pre ?? undefined, exclude, rnd });
    if (v) { sUsed.add(parsePick(v).id); snacks.push({ label: sl.label, t: v }); }
  }
  return { date: needs.date, breakfast: b, lunch: l, snacks, dinner: needs.sushi ? 'sushi' : 'mom', logged: {}, sushi: needs.sushi };
}

export function planMacros(inp: PlannerInput, p: PlanDay): Macros {
  const xs = [p.breakfast, p.lunch, ...p.snacks.map((s) => s.t)].map((x) => { const { id, factor } = parsePick(x); const t = inp.templates.find((y) => y.id === id); return t ? templateMacros(t, inp.fk, factor) : { kcal: 0, p: 0, c: 0, f: 0 }; });
  return xs.reduce((a, b) => ({ kcal: a.kcal + b.kcal, p: a.p + b.p, c: a.c + b.c, f: a.f + b.f }), { kcal: 0, p: 0, c: 0, f: 0 });
}

export async function momDinner(): Promise<Macros> { return getKV('momDinner', { kcal: 850, p: 50, c: 70, f: 32 }); }

// ---------------- grocery ----------------
export interface GroceryLine { key: string; name: string; store: string; section: string; servings: number; packages: number; pkgLabel: string; unitLabel: string; have: boolean }
export function groceryList(plan: WeekPlan, inp: PlannerInput, pantry: PantryItem[]): GroceryLine[] {
  const tot: Record<string, number> = {};
  for (const d of plan.days) for (const x of [d.breakfast, d.lunch, ...d.snacks.map((s) => s.t)]) {
    const { id, factor } = parsePick(x); const t = inp.templates.find((y) => y.id === id); if (!t) continue;
    for (const it of t.items) tot[it.food] = (tot[it.food] ?? 0) + it.servings * factor;
  }
  const out: GroceryLine[] = [];
  for (const [key, n] of Object.entries(tot)) {
    const f = inp.fk[key]; if (!f) continue;
    const have = pantry.some((p) => p.have && (p.name.toLowerCase() === f.name.toLowerCase() || f.name.toLowerCase().includes(p.name.toLowerCase())));
    const per = f.pkg?.qty ?? 1;
    out.push({ key, name: f.name, store: f.store ?? 'Any', section: f.section ?? 'pantry', servings: n, packages: Math.max(1, Math.ceil(n / per - 0.05)), pkgLabel: f.pkg?.label ?? 'package', unitLabel: f.serving.label ?? `${f.serving.qty} ${f.serving.unit}`, have });
  }
  return out.sort((a, b) => a.store.localeCompare(b.store) || a.section.localeCompare(b.section) || a.name.localeCompare(b.name));
}

// ---------------- prep ----------------
export interface PrepTask { id: string; text: string; min: number; fresh?: boolean }
export function prepPlan(plan: WeekPlan, inp: PlannerInput): { tasks: PrepTask[]; containers: { day: string; text: string; fresh: boolean }[]; total: number } {
  const weekdays = plan.days.filter((d) => { const w = dow(d.date); return w >= 1 && w <= 5; });
  const amt: Record<string, number> = {}, freshAmt: Record<string, number> = {};
  const containers: { day: string; text: string; fresh: boolean }[] = [];
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  for (const d of weekdays) {
    const late = dow(d.date) >= 4; // Thu/Fri: salmon and eggs keep 3-4 days
    for (const [x, isLunch] of [[d.lunch, true], [d.breakfast, false]] as [string, boolean][]) {
      const { id, factor } = parsePick(x); const t = inp.templates.find((y) => y.id === id); if (!t) continue;
      let fresh = false;
      for (const it of t.items) {
        const k = it.servings * factor;
        const perishable = it.food === 'salmon' || (it.food === 'egg' && (id === 'b-grab-go' || id === 'l-egg-salad' || isLunch));
        if (perishable && late) { freshAmt[it.food] = (freshAmt[it.food] ?? 0) + k; fresh = true; }
        else if (isLunch || id === 'b-grab-go') amt[it.food] = (amt[it.food] ?? 0) + k;
      }
      if (isLunch) containers.push({ day: DOW[dow(d.date)], text: `${t.name}: ${templateLines(t, inp.fk, factor).join('; ')}`, fresh });
    }
  }
  const tasks: PrepTask[] = [];
  const lb = (oz: number) => Math.round((oz / 16) * 4) / 4;
  if (amt['chicken-breast']) tasks.push({ id: 'chicken', text: `Grill or bake ${lb((amt['chicken-breast'] * 4) / 0.75)} lb raw chicken breast (season, 425 F for ~22 min).`, min: 30 });
  if (amt['ground-beef']) tasks.push({ id: 'beef', text: `Brown ${lb(amt['ground-beef'] * 4)} lb lean ground beef, drain, season.`, min: 15 });
  if (amt['ground-turkey']) tasks.push({ id: 'turkey', text: `Brown ${lb(amt['ground-turkey'] * 4)} lb ground turkey, season.`, min: 15 });
  if (amt['sirloin']) tasks.push({ id: 'steak', text: `Sear ${lb(amt['sirloin'] * 4 / 0.75)} lb sirloin, slice thin.`, min: 15 });
  if (amt['rotisserie']) tasks.push({ id: 'rotis', text: `Shred ${Math.ceil(amt['rotisserie'] / 6)} Costco rotisserie chicken (skin off).`, min: 10 });
  if (amt['rice']) tasks.push({ id: 'rice', text: `Cook ${Math.ceil(amt['rice'])} cups cooked rice (~${Math.ceil(amt['rice'] / 3)} cups dry) in the rice cooker.`, min: 5 });
  if (amt['pasta']) tasks.push({ id: 'pasta', text: `Boil ${Math.ceil(amt['pasta'])} cups cooked pasta (~${Math.round(amt['pasta'] / 8 * 10) / 10} lb dry).`, min: 15 });
  if (amt['sweet-potato']) tasks.push({ id: 'sp', text: `Bake ${Math.ceil(amt['sweet-potato'])} sweet potatoes, cubed (oven with the chicken).`, min: 5 });
  if (amt['egg']) tasks.push({ id: 'eggs', text: `Hard-boil ${Math.ceil(amt['egg'])} eggs (12 min, ice bath). Good for Mon-Wed.`, min: 15 });
  if (amt['salmon']) tasks.push({ id: 'salmon', text: `Bake salmon for ${Math.ceil(amt['salmon'])} lunch${amt['salmon'] > 1 ? 'es' : ''} (400 F, 12-15 min).`, min: 15 });
  tasks.push({ id: 'portion', text: `Portion into ${containers.length} labeled containers (Mon-${containers[containers.length - 1]?.day ?? 'Fri'}).`, min: 10 });
  if (freshAmt['salmon']) tasks.push({ id: 'salmon-fresh', text: `Wednesday night: bake salmon for ${Math.ceil(freshAmt['salmon'])} Thu/Fri lunch${freshAmt['salmon'] > 1 ? 'es' : ''} (salmon keeps 3-4 days).`, min: 15, fresh: true });
  if (freshAmt['egg']) tasks.push({ id: 'eggs-fresh', text: `Wednesday night: hard-boil ${Math.ceil(freshAmt['egg'])} eggs for Thu/Fri.`, min: 15, fresh: true });
  const sunday = tasks.filter((t) => !t.fresh);
  // oven/rice cooker run in parallel with the stove: count ~60% of passive items
  const total = Math.round(sunday.reduce((a, t) => a + t.min, 0) * 0.75);
  return { tasks, containers, total };
}

export const RATING_TAGS = ['loved it', 'too much prep', 'still hungry', 'too sweet', 'too heavy', 'easy to pack'];
