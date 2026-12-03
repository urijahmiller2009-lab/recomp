// How each local (Dexie) table maps to a Supabase fit_ table.
// Simple tables are declarative specs; sessions, recipes, body metrics and settings are handled in engine.ts.
import type { Dexie } from 'dexie';
import { nameId } from './ids';

export interface Ctx {
  user: string;
  db: Dexie;
  /** local food id -> remote uuid, and back */
  foodUid: Map<number, string>;
  foodLocal: Map<string, number>;
}
const nat = (c: Ctx, k: string) => nameId(`${c.user}:${k}`);
export const natId = nat;
const iso = (ms?: number) => (ms ? new Date(ms).toISOString() : null);
const ms = (s?: string | null) => (s ? Date.parse(s) : undefined);
const nn = <T>(v: T | undefined | null) => (v === undefined ? null : v);

export interface Spec {
  local: string; remote: string;
  /** rows of `remote` that belong to this spec (tables shared by two local tables) */
  kind?: string;
  /** remote id for a local row */
  id(row: any, c: Ctx): Promise<string>;
  toR(row: any, c: Ctx): any;
  /** existing local row for a remote row */
  find(r: any, c: Ctx): Promise<any | undefined>;
  /** local row (without sync fields) from a remote row */
  fromR(r: any, c: Ctx, existing?: any): any;
}

const byUid = (table: string) => async (r: any, c: Ctx) => c.db.table(table).where('uid').equals(r.id).first();
const stored = (table: string) => ({ id: async (row: any) => row.uid as string, find: byUid(table) });

export const FOOD_SPEC: Spec = {
  local: 'foods', remote: 'fit_foods',
  id: async (f, c) => (f.key ? nat(c, `food:${f.key}`) : f.uid),
  toR: (f) => ({
    name: f.name, brand: nn(f.brand), store: nn(f.store), barcode: nn(f.barcode), serving_desc: f.serving?.label ?? `${f.serving?.qty} ${f.serving?.unit}`,
    calories: f.macros.kcal, protein_g: f.macros.p, carbs_g: f.macros.c, fat_g: f.macros.f, favorite: !!f.favorite,
    food_key: nn(f.key), serving_qty: f.serving?.qty ?? 1, serving_unit: f.serving?.unit ?? 'serving', serving_grams: nn(f.serving?.grams), serving_label: nn(f.serving?.label),
    fiber_g: nn(f.fiber), sugar_g: nn(f.sugar), sodium_mg: nn(f.sodium), tags: f.tags ?? [], pkg: nn(f.pkg), section: nn(f.section),
    is_custom: !!f.custom, source: nn(f.source), nova_group: f.nova >= 1 && f.nova <= 4 ? f.nova : null, ingredients_text: nn(f.ingredients), allergens: nn(f.allergens), own_recipe: nn(f.recipe),
  }),
  find: async (r, c) => (r.food_key ? c.db.table('foods').where('key').equals(r.food_key).first() : undefined) ?? c.db.table('foods').where('uid').equals(r.id).first(),
  fromR: (r) => ({
    name: r.name, brand: r.brand ?? undefined, store: r.store ?? undefined, barcode: r.barcode ?? undefined, key: r.food_key ?? undefined,
    serving: { qty: +r.serving_qty || 1, unit: r.serving_unit ?? 'serving', grams: r.serving_grams ?? undefined, label: r.serving_label ?? undefined },
    macros: { kcal: +r.calories, p: +r.protein_g, c: +r.carbs_g, f: +r.fat_g }, fiber: r.fiber_g ?? undefined, sugar: r.sugar_g ?? undefined, sodium: r.sodium_mg ?? undefined,
    tags: r.tags ?? [], pkg: r.pkg ?? undefined, section: r.section ?? undefined, custom: r.is_custom || undefined, favorite: r.favorite || undefined,
    source: r.source ?? undefined, nova: r.nova_group ?? undefined, ingredients: r.ingredients_text ?? undefined, allergens: r.allergens ?? undefined, recipe: r.own_recipe ?? undefined,
  }),
};

export const SPECS: Spec[] = [
  FOOD_SPEC,
  { local: 'diary', remote: 'fit_food_log', ...stored('diary'),
    toR: async (e, c) => ({ log_date: e.date, meal: e.meal, food_id: e.foodId != null ? c.foodUid.get(e.foodId) ?? null : null, custom_name: e.name, servings: e.servings,
      calories: e.macros.kcal, protein_g: e.macros.p, carbs_g: e.macros.c, fat_g: e.macros.f, amount_label: nn(e.amountLabel), is_quick: !!e.quick,
      recipe_id: e.recipeId ? await nat(c, `recipe:${e.recipeId}`) : null, template_id: nn(e.templateId ?? e.recipeId), planned: !!e.planned, logged_at: iso(e.ts) }),
    fromR: (r, c) => ({ date: r.log_date, meal: r.meal === 'pre_workout' || r.meal === 'post_workout' ? 'snack' : r.meal, foodId: r.food_id ? c.foodLocal.get(r.food_id) : undefined, name: r.custom_name ?? 'Food',
      servings: +r.servings, macros: { kcal: +r.calories, p: +r.protein_g, c: +r.carbs_g, f: +r.fat_g }, amountLabel: r.amount_label ?? undefined, quick: r.is_quick || undefined,
      recipeId: r.recipe_id ? r.template_id ?? undefined : undefined, templateId: r.template_id ?? undefined, planned: r.planned || undefined, ts: ms(r.logged_at) ?? Date.now() }) },
  { local: 'ratings', remote: 'fit_meal_ratings', ...stored('ratings'),
    toR: (x) => ({ rated_on: x.date, item_key: x.key, name: nn(x.name), rating: x.rating, tags: x.tags ?? [] }),
    fromR: (r) => ({ date: r.rated_on, key: r.item_key, name: r.name ?? '', rating: r.rating, tags: r.tags ?? [] }) },
  { local: 'savedMeals', remote: 'fit_saved_meals', ...stored('savedMeals'),
    toR: (m, c) => ({ name: m.name, items: (m.items ?? []).map((i: any) => ({ food: c.foodUid.get(i.foodId) ?? null, servings: i.servings })).filter((i: any) => i.food) }),
    fromR: (r, c) => ({ name: r.name, items: (r.items ?? []).map((i: any) => ({ foodId: c.foodLocal.get(i.food), servings: i.servings })).filter((i: any) => i.foodId != null) }) },
  { local: 'groceryItems', remote: 'fit_grocery_items', ...stored('groceryItems'),
    toR: (g) => ({ week_start: nn(g.weekStart), name: g.name, amount: nn(g.amount), store: nn(g.store), section: nn(g.section), food_key: nn(g.foodKey), servings: nn(g.servings) }),
    fromR: (r) => ({ weekStart: r.week_start, name: r.name, amount: r.amount ?? undefined, store: r.store ?? undefined, section: r.section ?? undefined, foodKey: r.food_key ?? undefined, servings: r.servings ?? undefined }) },
  { local: 'waterLog', remote: 'fit_water_log', ...stored('waterLog'),
    toR: (w) => ({ log_date: w.date, oz: w.oz, logged_at: iso(w.ts) }),
    fromR: (r) => ({ date: r.log_date, oz: +r.oz, ts: ms(r.logged_at) ?? Date.now() }) },
  { local: 'events', remote: 'fit_events', ...stored('events'),
    toR: (e) => ({ type: e.type, title: e.title, start_date: e.start, end_date: e.end, note: nn(e.note) }),
    fromR: (r) => ({ type: r.type, title: r.title, start: r.start_date, end: r.end_date, note: r.note ?? undefined }) },
  { local: 'resolutions', remote: 'fit_plan_overrides', kind: 'resolution', ...stored('resolutions'),
    toR: (x) => ({ kind: 'resolution', plan_date: x.date, split_day: nn(x.splitDay), status: x.status, moved_to: nn(x.movedTo), note: nn(x.note) }),
    fromR: (r) => ({ date: r.plan_date, splitDay: r.split_day ?? undefined, status: r.status, movedTo: r.moved_to ?? undefined, note: r.note ?? undefined }) },
  { local: 'overrides', remote: 'fit_plan_overrides', kind: 'override',
    id: (o, c) => nat(c, `override:${o.date}`), find: (r, c) => c.db.table('overrides').get(r.plan_date),
    toR: (o) => ({ kind: 'override', plan_date: o.date, slot: o.slot === null ? 'none' : nn(o.slot), rest_day: nn(o.restDay), note: nn(o.note) }),
    fromR: (r) => ({ date: r.plan_date, ...(r.slot === 'none' ? { slot: null } : r.slot ? { slot: r.slot } : {}), restDay: r.rest_day ?? undefined, note: r.note ?? undefined }) },
  { local: 'prs', remote: 'fit_prs', ...stored('prs'),
    toR: (p) => ({ exercise_slug: p.exId, name: nn(p.name), pr_date: p.date, kind: p.kind, weight_lb: p.w, reps: p.r, est_1rm: p.e1rm }),
    fromR: (r) => ({ exId: r.exercise_slug, name: r.name ?? '', date: r.pr_date, kind: r.kind, w: +r.weight_lb, r: +r.reps, e1rm: +r.est_1rm }) },
  { local: 'templates', remote: 'fit_templates', ...stored('templates'),
    toR: (t) => ({ name: t.name, kind: t.kind, category: nn(t.category), exercises: t.exercises ?? [] }),
    fromR: (r) => ({ name: r.name, kind: r.kind, category: r.category ?? undefined, exercises: r.exercises ?? [] }) },
  { local: 'macroChanges', remote: 'fit_macro_changes', ...stored('macroChanges'),
    toR: (m) => ({ change_date: m.date, from_kcal: m.from, to_kcal: m.to, reason: nn(m.reason), approved: !!m.approved }),
    fromR: (r) => ({ date: r.change_date, from: r.from_kcal, to: r.to_kcal, reason: r.reason ?? '', approved: r.approved }) },
  { local: 'coach', remote: 'fit_coach_messages', ...stored('coach'),
    toR: (m) => ({ sent_at: iso(m.ts), role: m.role, body: m.text, json: nn(m.json) }),
    fromR: (r) => ({ ts: ms(r.sent_at) ?? Date.now(), role: r.role, text: r.body, json: r.json ?? undefined }) },
  { local: 'dayChecks', remote: 'fit_checkins', kind: 'day',
    id: (d, c) => nat(c, `day:${d.date}`), find: (r, c) => c.db.table('dayChecks').get(r.checkin_date),
    toR: (d) => ({ kind: 'day', checkin_date: d.date, sleep_hours: nn(d.sleepHours), whoop_sleep_hours: nn(d.whoopSleep), rest_done: nn(d.restDone), practice_done: nn(d.practiceDone), sick: nn(d.sick) }),
    fromR: (r) => ({ date: r.checkin_date, sleepHours: r.sleep_hours ?? undefined, whoopSleep: r.whoop_sleep_hours ?? undefined, restDone: r.rest_done ?? undefined, practiceDone: r.practice_done ?? undefined, sick: r.sick ?? undefined }) },
  { local: 'checkins', remote: 'fit_checkins', kind: 'week',
    id: (w, c) => nat(c, `week:${w.weekStart}`), find: (r, c) => c.db.table('checkins').get(r.checkin_date),
    toR: (w) => ({ kind: 'week', checkin_date: w.weekStart, energy: nn(w.energy), hunger: nn(w.hunger), sleep_rating: nn(w.sleep), waist_in: nn(w.waist), done: !!w.done }),
    fromR: (r, _c, ex) => ({ weekStart: r.checkin_date, energy: r.energy ?? undefined, hunger: r.hunger ?? undefined, sleep: r.sleep_rating ?? undefined, waist: r.waist_in ?? undefined, done: !!r.done, ts: ex?.ts ?? Date.now() }) },
  { local: 'targets', remote: 'fit_targets',
    id: (t, c) => nat(c, `target:${t.exId}`), find: (r, c) => c.db.table('targets').get(r.exercise_slug),
    toR: (t) => ({ exercise_slug: t.exId, weight_lb: t.weight, reps: t.reps, why: nn(t.why), source: t.source, set_on: nn(t.updated), ai: nn(t.ai), ai_pending: !!t.aiPending }),
    fromR: (r) => ({ exId: r.exercise_slug, weight: +r.weight_lb, reps: r.reps, why: r.why ?? '', source: r.source ?? 'rule', updated: r.set_on, ai: r.ai ?? undefined, aiPending: r.ai_pending || undefined }) },
  { local: 'maxes', remote: 'fit_maxes',
    id: (m, c) => nat(c, `max:${m.exId}`), find: (r, c) => c.db.table('maxes').get(r.exercise_slug),
    toR: (m) => ({ exercise_slug: m.exId, name: m.name, current_lb: m.current, measured_on: nn(m.date), locked: !!m.locked, goal_lb: nn(m.goal) }),
    fromR: (r) => ({ exId: r.exercise_slug, name: r.name, current: +r.current_lb, date: r.measured_on, locked: !!r.locked, goal: r.goal_lb ?? undefined }) },
  { local: 'maxHistory', remote: 'fit_max_history',
    id: (m, c) => nat(c, `maxhist:${m.exId}:${m.date}:${m.source}`),
    find: (r, c) => c.db.table('maxHistory').where('exId').equals(r.exercise_slug).filter((m: any) => m.date === r.measured_on && m.source === r.source).first(),
    toR: (m) => ({ exercise_slug: m.exId, value_lb: m.value, measured_on: m.date, source: m.source }),
    fromR: (r) => ({ exId: r.exercise_slug, value: +r.value_lb, date: r.measured_on, source: r.source }) },
  { local: 'suppLog', remote: 'fit_supplement_log',
    id: (s, c) => nat(c, `supplog:${s.key}`), find: (r, c) => c.db.table('suppLog').get(`${r.log_date}:${r.item_key}`),
    toR: (s) => ({ log_date: s.date, item_key: s.itemId, taken_at: iso(s.takenAt) }),
    fromR: (r) => ({ key: `${r.log_date}:${r.item_key}`, date: r.log_date, itemId: r.item_key, takenAt: ms(r.taken_at) ?? Date.now() }) },
  { local: 'recipePlans', remote: 'fit_meal_plans',
    id: (p, c) => nat(c, `plan:${p.weekStart}`), find: (r, c) => c.db.table('recipePlans').get(r.week_start),
    toR: (p) => ({ week_start: p.weekStart, days: p.days ?? {} }),
    fromR: (r) => ({ weekStart: r.week_start, days: r.days ?? {} }) },
  { local: 'pantry', remote: 'fit_pantry',
    id: (p, c) => nat(c, `pantry:${String(p.name).toLowerCase().trim()}`),
    find: (r, c) => c.db.table('pantry').filter((p: any) => String(p.name).toLowerCase().trim() === String(r.name).toLowerCase().trim()).first(),
    toR: (p) => ({ name: p.name, have: !!p.have }),
    fromR: (r) => ({ name: r.name, have: !!r.have }) },
  { local: 'savedDishes', remote: 'fit_saved_dishes',
    id: (d, c) => nat(c, `dish:${d.key}`), find: (r, c) => c.db.table('savedDishes').get(r.dish_key),
    toR: (d) => ({ dish_key: d.key, name: d.name, serving_unit: d.unit, grams_per_unit: nn(d.grams), calories: d.macros.kcal, protein_g: d.macros.p, carbs_g: d.macros.c, fat_g: d.macros.f,
      times_used: d.timesUsed ?? 0, source: nn(d.source), last_used_at: iso(d.lastUsed) }),
    fromR: (r) => ({ key: r.dish_key, name: r.name, unit: r.serving_unit, grams: r.grams_per_unit ?? undefined, macros: { kcal: +r.calories, p: +r.protein_g, c: +r.carbs_g, f: +r.fat_g },
      timesUsed: r.times_used ?? 0, source: r.source ?? undefined, lastUsed: ms(r.last_used_at) }) },
  { local: 'customExercises', remote: 'fit_exercises',
    id: (e, c) => nat(c, `ex:${e.id}`), find: (r, c) => (r.slug ? c.db.table('customExercises').get(r.slug) : Promise.resolve(undefined)),
    toR: (e) => ({ name: e.name, slug: e.id, category: 'lift', muscle_group: nn(e.muscles?.[0]), muscles: e.muscles ?? [], equipment: nn(e.equip), weight_step: nn(e.step), how_to: nn(e.howTo), substitutes: e.substitutes ?? [], notes: 'custom' }),
    fromR: (r) => ({ id: r.slug, name: r.name, equip: r.equipment ?? 'machine', muscles: r.muscles ?? [], step: r.weight_step ?? undefined, howTo: r.how_to ?? undefined, substitutes: r.substitutes ?? [] }) },
];

/** Session kind <-> fit_sessions.kind (existing check values). */
export function sessionKind(s: any): string {
  if (s.kind === 'school') return 'school_lift';
  if (s.kind === 'cardio') return 'cardio';
  if (s.kind === 'split') return s.category === 'lower' || (s.splitDay && s.splitDay % 2 === 0) ? 'split_lower' : 'split_upper';
  return 'other';
}
export function localKind(k: string): string { return k === 'school_lift' ? 'school' : k === 'cardio' ? 'cardio' : k === 'split_upper' || k === 'split_lower' ? 'split' : 'custom'; }
export { iso, ms, nn };
