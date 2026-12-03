// Macro lookup for the Log tab. Order: 1) saved dishes + your own foods, 2) bundled USDA / Open Food Facts,
// 3) AI estimate through the Supabase Edge Function (only for lines nothing else matched).
// Every logged line is saved as a dish so it autocompletes and skips the lookup next time.
import { db } from '../db';
import type { Food, Macros, UsdaFood, DiaryEntry, Meal, ISODate } from '../types';
import { scaleMacros } from './macros';
import { type PUnit, type ParsedLine, COUNT_UNITS, fmtAmount } from './parse';
import { searchOFF, offToFood } from './fooddb';

export interface SavedDish {
  key: string; // normalized name
  name: string;
  unit: PUnit;
  grams?: number; // grams in one unit, when known
  macros: Macros; // for ONE unit
  timesUsed: number;
  source?: Source['from'] | 'preset';
  lastUsed?: number;
}

export interface Source {
  name: string;
  from: 'saved' | 'food' | 'usda' | 'off' | 'ai' | 'manual';
  unit: PUnit;
  per: Macros; // macros for one `unit`
  /** grams in one of each unit, where known */
  unitG: Partial<Record<PUnit, number>>;
  defQty: number; defUnit: PUnit;
  foodId?: number; food?: Food; cat?: string;
}

export interface Draft {
  id: string;
  line: ParsedLine;
  name: string;
  src?: Source;
  qty: number; unit: PUnit;
  macros: Macros;
  /** amount was not stated (default serving) or could not be converted exactly */
  est: boolean;
  /** user typed the macros by hand */
  manual?: boolean;
}

// ---------------- units ----------------
const MASS: Partial<Record<PUnit, number>> = { g: 1, oz: 28.35, lb: 453.6 };
const VOL: Partial<Record<PUnit, number>> = { cup: 1, tbsp: 1 / 16, tsp: 1 / 48, ml: 1 / 236.6 }; // in cups
const isCount = (u: PUnit) => COUNT_UNITS.includes(u);

function withKnown(unitG: Partial<Record<PUnit, number>>, cupG?: number): Partial<Record<PUnit, number>> {
  const out = { ...unitG };
  for (const [u, g] of Object.entries(MASS)) out[u as PUnit] = g;
  const cg = cupG ?? (Object.entries(VOL).map(([u, c]) => (unitG[u as PUnit] ? unitG[u as PUnit]! / c! : 0)).find((x) => x > 0) || undefined);
  if (cg) for (const [u, c] of Object.entries(VOL)) out[u as PUnit] ??= cg * c!;
  return out;
}

/** Macros for `qty unit` of a source. ok=false when the unit had to be guessed. */
export function macrosFor(src: Source, qty: number, unit: PUnit): { macros: Macros; ok: boolean } {
  if (unit === src.unit) return { macros: scaleMacros(src.per, qty), ok: true };
  const gA = unitGrams(src, unit), gB = unitGrams(src, src.unit);
  if (gA && gB) return { macros: scaleMacros(src.per, (qty * gA) / gB), ok: true };
  if (VOL[unit] && VOL[src.unit]) return { macros: scaleMacros(src.per, (qty * VOL[unit]!) / VOL[src.unit]!), ok: true };
  if (isCount(unit) && isCount(src.unit)) return { macros: scaleMacros(src.per, qty), ok: true };
  return { macros: scaleMacros(src.per, qty), ok: false };
}
/** Grams in one unit. Count units stand in for each other ("2 slices" of something weighed per piece). */
export function unitGrams(src: Source, unit: PUnit): number | undefined {
  const g = src.unitG;
  return g[unit] ?? (isCount(unit) ? g.piece ?? g.slice ?? g.scoop ?? g.serving : undefined);
}

// ---------------- names ----------------
const ALIAS: [RegExp, string][] = [[/\bpb\b/g, 'peanut butter'], [/\bchx\b/g, 'chicken'], [/\bgr(ee)?k yog(urt)?\b/g, 'greek yogurt'], [/\bevoo\b/g, 'olive oil'], [/\bpj\b/g, 'peanut butter jelly'], [/\boatmeal\b/g, 'oats']];
export function stem(w: string): string {
  if (w.length <= 3) return w;
  if (w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.endsWith('oes')) return w.slice(0, -2);
  if (/(ss|sh|ch|x|z)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}
/** Lower-case stems; aliases ("pb" -> peanut butter) only for what the user typed. */
export function words(name: string, query = true): string[] {
  let s = name.toLowerCase();
  if (query) for (const [re, to] of ALIAS) s = s.replace(re, to);
  return s.split(/[^a-z0-9]+/).filter((w) => w && !['of', 'the', 'a', 'an', 'with', 'and', 'my'].includes(w)).map(stem);
}
export const dishKey = (name: string) => words(name).join(' ');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** extra words in candidate beyond the query; null when a query word is missing */
function extra(q: string[], cand: string[]): number | null {
  const set = new Set(cand);
  for (const w of q) if (!set.has(w)) return null;
  return cand.length - q.length;
}

// ---------------- sources ----------------
export function dishSource(d: SavedDish): Source {
  return { name: d.name, from: 'saved', unit: d.unit, per: d.macros, unitG: withKnown(d.grams ? { [d.unit]: d.grams } : {}), defQty: 1, defUnit: d.unit };
}

export function foodSource(f: Food, from: Source['from'] = 'food'): Source {
  const s = f.serving;
  let unit: PUnit = s.unit === 'fl oz' ? 'ml' : (s.unit as PUnit);
  let qty = s.unit === 'fl oz' ? s.qty * 29.57 : s.qty || 1;
  if (unit === 'serving') {
    const m = (s.label ?? '').toLowerCase().match(/^([\d.\/]+)\s*(scoops?|slices?|pieces?|bars?|eggs?|cookies?|patty|patties|tortillas?|wraps?|bagels?|muffins?|links?|strips?|wings?|tenders?|nuggets?|sandwich(es)?|burritos?|pancakes?|waffles?)\b/);
    if (m) { unit = /^scoop/.test(m[2]) ? 'scoop' : /^slice/.test(m[2]) ? 'slice' : 'piece'; qty = parseFloat(m[1]) || 1; }
  }
  const g1 = s.grams ? s.grams / qty : undefined;
  return { name: f.name, from, unit, per: scaleMacros(f.macros, 1 / qty), unitG: withKnown(g1 ? { [unit]: g1 } : {}), defQty: qty, defUnit: unit, foodId: f.id, food: f };
}

const MEAT_CATS = /poultry|beef|pork|lamb|finfish|sausage/i;
const VOL_RE = /^([\d.\/]+)\s*(cup|tbsp|tsp|fl oz)\b/;
export function usdaSource(r: UsdaFood, size?: string): Source {
  const unitG: Partial<Record<PUnit, number>> = { g: 1 };
  let cupG: number | undefined;
  const counts: { label: string; g: number }[] = [];
  for (const [label, g] of r.portions) {
    const l = label.toLowerCase();
    const n = parseFloat(l) || 1;
    const v = l.match(VOL_RE);
    if (v) { if (!cupG) cupG = (g / n) / (v[2] === 'cup' ? 1 : v[2] === 'tbsp' ? 1 / 16 : v[2] === 'tsp' ? 1 / 48 : 1 / 8); continue; }
    if (/^\d[\d.\/]*\s*(oz|g|lb)\b/.test(l) || /yield from/.test(l)) continue;
    if (/\bslice\b/.test(l)) unitG.slice ??= g / n;
    else if (/\bscoop\b/.test(l)) unitG.scoop ??= g / n;
    else counts.push({ label: l, g: g / n });
  }
  const pick = (size && counts.find((c) => c.label.includes(size))) || counts.find((c) => /\blarge\b/.test(c.label)) || counts.find((c) => /\bmedium\b/.test(c.label)) || counts[0];
  if (pick) unitG.piece = pick.g;
  const meat = MEAT_CATS.test(r.cat);
  const def: [number, PUnit] = meat ? [4, 'oz'] : pick ? [1, 'piece'] : unitG.slice ? [1, 'slice'] : cupG ? [1, 'cup'] : [100, 'g'];
  return {
    name: r.name, from: 'usda', unit: 'g', per: { kcal: r.kcal / 100, p: r.p / 100, c: r.c / 100, f: r.f / 100 },
    unitG: withKnown(unitG, cupG), defQty: def[0], defUnit: def[1], cat: r.cat,
  };
}

// ---------------- matching ----------------
const PREP = /\b(cooked|roasted|boiled|baked|grilled|broiled|braised|steamed|stewed|pan-fried|raw|dry)\b/;
const COOKED_CATS = /cereal grains|poultry|beef|pork|lamb|finfish|legume/i;
/** USDA names lead with a category word ("Cereals, oats", "Beef, ground"); the food itself may sit in the next part. */
const GENERIC = new Set(['cereal', 'fish', 'crustacean', 'mollusk', 'beverage', 'spice', 'nut', 'seed', 'beef', 'pork', 'chicken', 'turkey', 'lamb', 'veal', 'game', 'cheese', 'yogurt', 'vegetable', 'fruit', 'pasta', 'bread']);
/** Lower is better; null = not a match. */
export function scoreUsda(q: string[], r: UsdaFood, unit?: PUnit): number | null {
  const segs = r.name.split(',').map((x) => words(x, false));
  const all = segs.flat();
  const e = extra(q, all);
  if (e == null) return null;
  let s = e * 0.4;
  const seg0 = segs[0];
  if (q.some((w) => seg0.includes(w))) s += seg0.filter((w) => !q.includes(w)).length * 4; // "Rice crackers" for "rice"
  else if (seg0.every((w) => GENERIC.has(w))) { const i = segs.findIndex((x) => q.some((w) => x.includes(w))); s += 1 + i; }
  else s += 10;
  const n = r.n, qs = q.join(' ');
  if (!PREP.test(qs)) {
    if ((COOKED_CATS.test(r.cat) || /potato|quinoa|lentil/.test(qs)) && !q.includes('oat') && !/\b(cooked|roasted|boiled|baked|grilled|broiled|braised|steamed)\b/.test(n)) s += 4;
    if (/fruits|vegetables/i.test(r.cat) && !/\b(raw|cooked|boiled)\b/.test(n)) s += 1;
  }
  if (/[A-Z]{3,}/.test(r.name)) s += 5; // brand names in capitals
  if (!/fri(ed|es)|batter|bread/.test(qs) && /\b(fried|batter|breaded)\b/.test(n)) s += 4;
  if (/baby ?food|infant|toddler/i.test(n + r.cat)) s += 8;
  if (/luncheon/i.test(r.cat) && !/deli|lunch|roll/.test(qs)) s += 3;
  if (/\bwith salt\b|\bcanned\b|\bfrozen\b|\bprepared\b|\bdehydrated\b|\bimitation\b|restaurant|fast food/.test(n)) s += 2;
  // prefer rows that can convert the amount that was typed ("1/2 cup oats" needs a cup weight)
  if (unit && VOL[unit] && !r.portions.some(([l]) => VOL_RE.test(l.toLowerCase()))) s += 3;
  if (unit && isCount(unit)) {
    const counts = r.portions.map(([l]) => l.toLowerCase()).filter((l) => !VOL_RE.test(l) && !/^\d[\d.\/]*\s*(oz|g|lb)\b/.test(l));
    if (!counts.length) s += 3;
    else if ((unit === 'slice' || unit === 'scoop') && !counts.some((l) => l.includes(unit))) s += 3;
  }
  if (/\b(dried|powder|dehydrated|sulfured|freeze-dried)\b/.test(n) && !/dri|powder/.test(qs)) s += 3;
  if (/\b(sheep|goat|human|buffalo|camel|emu|ostrich|squab|wild|buttermilk|low sodium|omelet|french|vienna)\b/.test(n) && !/sheep|goat|buffalo|wild|french|vienna/.test(qs)) s += 3;
  if (/\b(chocolate|strawberry|vanilla|sweetened|candied|honey|flavored)\b/.test(n) && !/chocolate|strawberr|vanilla|sweet|honey|flavor/.test(qs)) s += 2;
  if (/\bdry\b/.test(n) && !/dry|oat|powder/.test(qs)) s += 2;
  if (/alaska native|american indian/i.test(r.cat)) s += 3;
  if (/^egg, (white|yolk)/.test(n) && !/white|yolk/.test(qs)) s += 2;
  if (segs.some((x) => x[0] === 'skin') && !q.includes('skin')) s += 4;
  if (/\bmeat and skin\b|\bskin\b|\bseparable fat\b|\bfat only\b|\bglutinous\b/.test(n)) s += 1;
  return s;
}

let usdaCache: UsdaFood[] | null = null;
async function usdaRows() { if (!usdaCache || !usdaCache.length) usdaCache = await db.usda.toArray(); return usdaCache; }

/** Steps 1-2 of the lookup (no AI). null when nothing matched. */
export async function findSource(line: ParsedLine, opts: { online: boolean; signal?: AbortSignal } = { online: false }): Promise<Source | null> {
  const q = words(line.name);
  if (!q.length) return null;
  const key = q.join(' ');
  // 1a) saved dishes
  const exact = await db.savedDishes.get(key);
  if (exact) return dishSource(exact);
  const dishes = await db.savedDishes.toArray();
  const dHit = best(dishes, (d) => headScore(q, d.key.split(' '), 2));
  if (dHit) return dishSource(dHit);
  // 1b) your own foods (seeded Publix/Costco foods, scanned and created foods)
  const foods = await db.foods.toArray();
  const fHit = best(foods, (f) => headScore(q, words(f.name, false), 4));
  if (fHit) return foodSource(fHit);
  // 2a) bundled USDA
  const rows = await usdaRows();
  const uHit = best(rows, (r) => { const s = scoreUsda(q, r, line.unit); return s != null && s <= 9 ? s : null; });
  if (uHit) return usdaSource(uHit, line.size);
  // 2b) Open Food Facts (online only)
  if (opts.online) {
    try {
      const off = await searchOFF(line.name, opts.signal);
      const hit = best(off, (f) => headScore(q, words(f.name, false), 5));
      if (hit) return foodSource(hit, 'off');
    } catch { /* offline or blocked */ }
  }
  return null;
}

/** All query words present, and the candidate's last word (its head noun) is one of them: "rice" matches
 *  "Jasmine rice" but "oats" does not match "Oat flour". */
function headScore(q: string[], cand: string[], max: number): number | null {
  const e = extra(q, cand);
  if (e == null || e > max) return null;
  if (e > 0 && !q.includes(cand[cand.length - 1])) return null;
  return e;
}

function best<T>(xs: T[], score: (x: T) => number | null): T | undefined {
  let out: T | undefined, bs = Infinity;
  for (const x of xs) { const s = score(x); if (s != null && s < bs) { bs = s; out = x; } }
  return out;
}

// ---------------- drafts ----------------
let seq = 0;
export const newId = () => `d${Date.now().toString(36)}${(seq++).toString(36)}`;
export function draftFrom(line: ParsedLine, src: Source | null): Draft {
  const name = displayName(line, src);
  if (!src) return { id: newId(), line, name, qty: line.qty ?? 1, unit: line.unit ?? 'serving', macros: { kcal: 0, p: 0, c: 0, f: 0 }, est: true };
  const qty = line.qty ?? src.defQty, unit = line.unit ?? src.defUnit;
  const { macros, ok } = macrosFor(src, qty, unit);
  return { id: newId(), line, name, src, qty, unit, macros, est: line.qty == null || !ok };
}
function displayName(line: ParsedLine, src: Source | null): string {
  if (src && (src.from === 'saved' || src.from === 'food')) return src.name;
  return cap(line.name);
}
/** New amount for a draft; a stated amount clears "est.". */
export function setAmount(d: Draft, qty: number, unit: PUnit): Draft {
  if (!d.src) return { ...d, qty, unit, macros: d.manual ? scaleMacros(d.macros, d.qty ? qty / d.qty : 1) : d.macros };
  const { macros, ok } = macrosFor(d.src, qty, unit);
  return { ...d, qty, unit, macros, est: !ok };
}
/** User typed the macros for this amount: becomes its own source. */
export function setMacros(d: Draft, m: Macros): Draft {
  const per = scaleMacros(m, 1 / (d.qty || 1));
  const grams = d.src ? unitGrams(d.src, d.unit) : undefined;
  const src: Source = { name: d.name, from: 'manual', unit: d.unit, per, unitG: withKnown(grams ? { [d.unit]: grams } : {}), defQty: d.qty, defUnit: d.unit };
  return { ...d, src, macros: m, manual: true, est: false };
}

// ---------------- AI fallback (Supabase Edge Function) ----------------
export interface AiItem { name: string; qty: number; unit: PUnit; grams?: number; kcal: number; p: number; c: number; f: number }
export type AiResult = { ok: true; items: (AiItem | null)[] } | { ok: false; reason: 'signedOut' | 'offline' | 'error'; message?: string };

/** Estimates for lines nothing matched. The API key lives in the Edge Function, never in the app. */
export async function aiEstimate(lines: ParsedLine[]): Promise<AiResult> {
  if (!lines.length) return { ok: true, items: [] };
  if (!navigator.onLine) return { ok: false, reason: 'offline' };
  const { supabase } = await import('./sync');
  const sb = supabase();
  const { data: s } = await sb.auth.getSession();
  if (!s.session) return { ok: false, reason: 'signedOut' };
  const { data, error } = await sb.functions.invoke('fit-estimate-macros', { body: { items: lines.map((l) => l.raw.slice(0, 160)) } });
  if (error || !Array.isArray(data?.items)) return { ok: false, reason: 'error', message: error?.message };
  return { ok: true, items: lines.map((_, i) => sanitizeAi(data.items[i])) };
}
function sanitizeAi(x: any): AiItem | null {
  if (!x || typeof x !== 'object') return null;
  const n = (v: any) => (Number.isFinite(+v) && +v >= 0 ? +v : 0);
  const unit = (['g', 'oz', 'lb', 'cup', 'tbsp', 'tsp', 'ml', 'scoop', 'slice', 'piece', 'serving'] as PUnit[]).includes(x.unit) ? x.unit : 'serving';
  const qty = n(x.qty) || 1;
  if (!n(x.kcal) && !n(x.p) && !n(x.c) && !n(x.f)) return null;
  return { name: String(x.name ?? '').slice(0, 80), qty, unit, grams: n(x.grams) || undefined, kcal: n(x.kcal), p: n(x.p), c: n(x.c), f: n(x.f) };
}
export function aiSource(a: AiItem): Source {
  const per = scaleMacros({ kcal: a.kcal, p: a.p, c: a.c, f: a.f }, 1 / a.qty);
  return { name: a.name, from: 'ai', unit: a.unit, per, unitG: withKnown(a.grams ? { [a.unit]: a.grams / a.qty } : {}), defQty: a.qty, defUnit: a.unit };
}

/** Parse + look up every line (AI only for the leftovers). */
export async function resolveLines(lines: ParsedLine[], opts: { online: boolean; ai?: boolean }): Promise<{ drafts: Draft[]; ai?: AiResult }> {
  const srcs = await Promise.all(lines.map((l) => findSource(l, { online: opts.online })));
  const missing = lines.map((l, i) => (srcs[i] ? -1 : i)).filter((i) => i >= 0);
  let ai: AiResult | undefined;
  if (missing.length && opts.ai !== false) {
    try { ai = await aiEstimate(missing.map((i) => lines[i])); } catch (e: any) { ai = { ok: false, reason: 'error', message: e?.message }; }
    if (ai.ok) missing.forEach((i, k) => { const it = (ai as any).items[k] as AiItem | null; if (it) srcs[i] = aiSource(it); });
  }
  return { drafts: lines.map((l, i) => draftFrom(l, srcs[i])), ai };
}

// ---------------- saving ----------------
/** Remember each logged dish: name, unit, macros per unit, times used. */
export async function rememberDishes(drafts: Draft[]) {
  const now = Date.now();
  for (const d of drafts) {
    if (!d.src || d.qty <= 0 || !(d.macros.kcal || d.macros.p)) continue;
    const key = dishKey(d.line.name || d.name);
    if (!key) continue;
    const old = await db.savedDishes.get(key);
    const per = scaleMacros(d.macros, 1 / d.qty);
    const round = (m: Macros): Macros => ({ kcal: +m.kcal.toFixed(2), p: +m.p.toFixed(3), c: +m.c.toFixed(3), f: +m.f.toFixed(3) });
    const g = unitGrams(d.src, d.unit);
    const name = old?.name ?? (d.src.from === 'food' || d.src.from === 'saved' ? d.src.name : cap(d.line.name || d.name));
    await db.savedDishes.put({ key, name, unit: d.unit, grams: g ? +g.toFixed(2) : undefined, macros: round(per), timesUsed: (old?.timesUsed ?? 0) + 1, source: d.src.from === 'saved' ? old?.source ?? 'saved' : d.src.from, lastUsed: now });
  }
}

/** Diary rows for confirmed drafts. */
export function toDiary(drafts: Draft[], date: ISODate, meal: Meal): DiaryEntry[] {
  const ts = Date.now();
  return drafts.filter((d) => d.qty > 0 && (d.macros.kcal > 0 || d.macros.p > 0)).map((d, i) => {
    const f = d.src?.food;
    const sameUnit = f && d.src && d.unit === d.src.defUnit;
    const label = fmtAmount(d.qty, d.unit) + (d.est ? ' (est.)' : '');
    return {
      date, meal, name: d.name, macros: d.macros, ts: ts + i, amountLabel: label,
      ...(sameUnit && f?.id != null ? { foodId: f.id, servings: d.qty / (d.src!.defQty || 1) } : { servings: d.qty }),
    } as DiaryEntry;
  });
}

/** Autocomplete: saved dishes matching the word being typed, most used first. */
export async function suggestDishes(fragment: string, limit = 4): Promise<SavedDish[]> {
  const f = fragment.toLowerCase().replace(/^[\d\s.\/½¼¾⅓⅔]+(cups?|oz|g|tbsp|tsp|scoops?|slices?|pieces?)?\s*(of\s+)?/, '').trim();
  if (f.length < 2) return [];
  const all = await db.savedDishes.toArray();
  const starts = (d: SavedDish) => d.name.toLowerCase().startsWith(f);
  const wordStart = (d: SavedDish) => d.name.toLowerCase().split(/[^a-z0-9]+/).some((w) => w.startsWith(f));
  return all.filter((d) => starts(d) || wordStart(d) || d.key.startsWith(f))
    .sort((a, b) => +starts(b) - +starts(a) || b.timesUsed - a.timesUsed).slice(0, limit);
}
