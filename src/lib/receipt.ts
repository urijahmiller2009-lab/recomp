// Receipt photo -> restaurant meal. Pure helpers (parsing, validation, cleanup, matching) are unit tested;
// image + OCR + API helpers run in the browser only.
import type { ISODate, Macros, Meal, Recipe, RestaurantItem, Settings } from '../types';
import { MEAL_LABEL } from '../types';
import { isDisliked } from '../data/foods';
import { extractJSON, callClaude, blobToB64 } from './coach';

export type Confidence = 'high' | 'medium' | 'low';
/** One line on the review screen. Macros are for ONE of the item. */
export interface ReviewItem {
  key: string; name: string; qty: number; modifiers: string[]; price?: number;
  kcal: number | ''; p: number | ''; c: number | ''; f: number | '';
  confidence?: Confidence; note?: string; serving?: string;
  ate: boolean; portion: number; // 1 = all of it, 0.5 = half, 0.25 steps
  estimated: boolean; // macros came from an estimate (AI / Claude), not typed or matched
}
export interface ParsedReceipt { restaurant: string; date: ISODate | null; items: ReviewItem[] }

let seq = 0;
export const itemKey = () => `i${Date.now().toString(36)}${(seq++).toString(36)}`;
export function blankItem(name = ''): ReviewItem {
  return { key: itemKey(), name, qty: 1, modifiers: [], kcal: '', p: '', c: '', f: '', ate: true, portion: 1, estimated: false };
}

const num = (v: any): number | null => { const n = typeof v === 'string' ? parseFloat(v.replace(/[^0-9.\-]/g, '')) : Number(v); return isFinite(n) ? n : null; };
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Lines that are never food: totals, payment, loyalty, fees. */
const NON_FOOD = /\b(sub\s*-?total|total|tax|tip|gratuity|change due|change|cash|visa|master\s*card|mastercard|amex|american express|discover|debit|credit|card|payment|paid|balance|auth|approval|approved|reward|rewards|points|loyalty|member|discount|coupon|promo|fee|fees|delivery|service charge|surcharge|donation|round ?up|thank|thanks|receipt|order\s*#|order number|check\s*#|chk|server|cashier|table|guest|guests|tel|phone|www|\.com|survey|feedback|store\s*#|transaction|trans|ref|terminal|merchant|signature|copy|customer|pickup|pick up|dine in|take ?out|to go|carry ?out|subtotal|items?:|qty|ordered|placed|estimated|ready|address|street|ave|suite|blvd|road|rd\.|charlotte|nc \d)/i;
const DATE_RE = /\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/;
const MOD_START = /^\s*(?:[-+*>]|add\b|no\b|extra\b|sub\b|side of\b|w\/|with\b|light\b|on the side\b)/i;

/** Clean OCR text from a receipt into candidate food items (prices, totals, card lines removed). */
export function cleanReceiptLines(text: string): { restaurant: string; date: ISODate | null; items: { name: string; qty: number; modifiers: string[]; price?: number }[] } {
  const raw = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  let date: ISODate | null = null;
  for (const l of raw) { const m = l.match(DATE_RE); if (m) { const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; const mo = +m[1], d = +m[2]; if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) { date = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`; break; } } }
  // restaurant: first line in the top few with real words that isn't an address/phone/date
  let restaurant = '';
  for (const l of raw.slice(0, 5)) {
    const letters = l.replace(/[^a-z]/gi, '');
    if (letters.length >= 4 && !/\d{3}/.test(l) && !NON_FOOD.test(l) && !DATE_RE.test(l)) { restaurant = titleCase(l.replace(/[^a-z0-9&' ]/gi, ' ').replace(/\s+/g, ' ').trim()); break; }
  }
  const items: { name: string; qty: number; modifiers: string[]; price?: number }[] = [];
  let stop = false;
  for (const l0 of raw) {
    if (stop) break;
    if (/^\s*(sub\s*-?total|total)\b/i.test(l0)) { stop = true; continue; } // everything after the total is payment info
    if (l0 === raw[0] && restaurant && titleCase(l0.replace(/[^a-z0-9&' ]/gi, ' ').replace(/\s+/g, ' ').trim()) === restaurant) continue;
    if (NON_FOOD.test(l0) || DATE_RE.test(l0) || /\d{1,2}:\d{2}/.test(l0) || /\*{3,}|x{4,}\d{2,}/i.test(l0)) continue;
    const isMod = MOD_START.test(l0) && items.length > 0;
    let l = l0;
    const priceM = l.match(/\$?\s?(\d{1,3}[.,]\d{2})\s*[A-Z]?\s*$/);
    const price = priceM ? parseFloat(priceM[1].replace(',', '.')) : undefined;
    if (priceM) l = l.slice(0, priceM.index).trim();
    let qty = 1;
    const q = l.match(/^(\d{1,2})\s*(?:x|@|\s)\s*(?=[a-z]|\d\/\d)/i);
    if (q && !/^\d\/\d/.test(l)) { qty = clamp(+q[1], 1, 20); l = l.slice(q[0].length).trim(); }
    l = l.replace(/^[-+*>.\s]+/, '').replace(/[|_=~]+/g, ' ').replace(/\s+/g, ' ').trim();
    const letters = l.replace(/[^a-z]/gi, '').length;
    if (letters < 3 || letters / Math.max(1, l.length) < 0.5) continue;
    if (isMod) { if (!price || price < 1) { items[items.length - 1].modifiers.push(l); continue; } }
    items.push({ name: l, qty, modifiers: [], price });
  }
  return { restaurant, date, items: items.slice(0, 25) };
}
const titleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

// ---------------- Claude (built-in AI) ----------------
export const RECEIPT_SYSTEM = `You read restaurant receipts and online order confirmations for a nutrition-tracking app used by a high-school athlete. You only return JSON.`;
export function receiptPrompt(today: ISODate) {
  return `Read the receipt or order confirmation in the image(s). Today is ${today}.
Return ONLY one JSON object (no prose, no markdown) with this exact shape:
{
  "readable": true,
  "restaurant": "Viva Chicken",
  "date": "YYYY-MM-DD" or null,
  "items": [
    { "name": "1/4 Chicken Dark", "quantity": 1, "modifiers": ["Lomo saltado sauce"], "price": 9.49,
      "serving": "quarter chicken, dark meat", "kcal": 520, "protein_g": 42, "carbs_g": 2, "fat_g": 37,
      "confidence": "high" | "medium" | "low", "assumes": "quarter chicken, dark meat, skin on" }
  ]
}
Rules:
- One entry per food or drink line. Put add-ons, sauces and changes ("no onions", "extra rice") in "modifiers" of the item they belong to.
- Ignore taxes, tips, fees, subtotals, totals, payment and card lines, loyalty/rewards lines, discounts and anything that is not food or a drink.
- "quantity" is how many of that item were ordered. Nutrition numbers are for ONE of the item including its modifiers (not multiplied by quantity).
- Use the restaurant's published nutrition if you know it; otherwise give a careful estimate from typical portions for that kind of restaurant. "confidence": high = published numbers, medium = good estimate, low = rough guess. "assumes" says in a few words what the estimate assumes.
- Keep item names as printed, but expand obvious abbreviations ("CHKN" -> "Chicken").
- If the image is too blurry, cut off, or not a receipt, return {"readable": false, "restaurant": "", "date": null, "items": []}.`;
}

/** Strictly validate the AI's JSON; keep whatever is usable. */
export function parseReceiptAI(text: string): { ok: boolean; readable: boolean; data: ParsedReceipt; problems: string[] } {
  const problems: string[] = [];
  const empty: ParsedReceipt = { restaurant: '', date: null, items: [] };
  const raw = extractJSON(text);
  if (!raw) return { ok: false, readable: false, data: empty, problems: ['No JSON in the answer.'] };
  let j: any;
  try { j = JSON.parse(raw); } catch (e: any) { return { ok: false, readable: false, data: empty, problems: [`The JSON did not parse (${e.message}).`] }; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return { ok: false, readable: false, data: empty, problems: ['The JSON was not an object.'] };
  const restaurant = typeof j.restaurant === 'string' ? j.restaurant.trim().slice(0, 60) : '';
  if (typeof j.restaurant !== 'string') problems.push('Missing restaurant name.');
  const date = typeof j.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(j.date) ? j.date : null;
  const items: ReviewItem[] = [];
  if (!Array.isArray(j.items)) problems.push('Missing items list.');
  for (const [i, it] of (Array.isArray(j.items) ? j.items : []).entries()) {
    if (!it || typeof it !== 'object') { problems.push(`Item ${i + 1} was not an object.`); continue; }
    const name = typeof it.name === 'string' ? it.name.trim().slice(0, 80) : '';
    if (!name) { problems.push(`Item ${i + 1} had no name.`); continue; }
    if (NON_FOOD.test(name) && !/\b(chicken|rice|bowl|fries|salad|drink|tea|soda|burrito|taco|sandwich|plate)\b/i.test(name)) continue; // a total/tax line slipped through
    const n = (k: string) => { const v = num(it[k]); return v == null || v < 0 ? '' : Math.round(v * 10) / 10; };
    const kcal = n('kcal'), p = n('protein_g'), c = n('carbs_g'), f = n('fat_g');
    let confidence: Confidence | undefined = ['high', 'medium', 'low'].includes(it.confidence) ? it.confidence : undefined;
    const hasMacros = kcal !== '' && p !== '' && c !== '' && f !== '';
    if ([kcal, p, c, f].some((x) => x === '')) problems.push(`"${name}" is missing some nutrition numbers.`);
    let note = typeof it.assumes === 'string' ? it.assumes.slice(0, 140) : undefined;
    // sanity: calories should roughly match 4P + 4C + 9F, and stay in a believable range for one item
    if (hasMacros) {
      const calc = 4 * (p as number) + 4 * (c as number) + 9 * (f as number);
      if ((kcal as number) > 2500 || (calc > 50 && Math.abs(calc - (kcal as number)) / calc > 0.35)) { confidence = 'low'; note = `${note ? note + '. ' : ''}Numbers don't add up, check them`; }
    } else if (!confidence) confidence = 'low';
    items.push({
      key: itemKey(), name, qty: clamp(Math.round(num(it.quantity) ?? 1), 1, 20),
      modifiers: Array.isArray(it.modifiers) ? it.modifiers.filter((m: any) => typeof m === 'string' && m.trim()).map((m: string) => m.trim().slice(0, 60)).slice(0, 8) : [],
      price: num(it.price) ?? undefined, serving: typeof it.serving === 'string' ? it.serving.slice(0, 80) : undefined,
      kcal, p, c, f, confidence, note, ate: true, portion: 1, estimated: hasMacros || kcal !== '',
    });
  }
  const readable = j.readable !== false && items.length > 0;
  return { ok: problems.length === 0 && readable, readable, data: { restaurant, date, items }, problems };
}

// ---------------- Ask Claude (Mode A, copy/paste) ----------------
export function modeAReceiptPrompt(restaurant: string, items: ReviewItem[]) {
  const list = items.map((it, i) => `${i + 1}. ${it.qty} x ${it.name}${it.modifiers.length ? ` (${it.modifiers.join(', ')})` : ''}`).join('\n');
  return `I got takeout from ${restaurant || 'a restaurant'}. Estimate the nutrition for ONE of each item below (not multiplied by quantity). Use the restaurant's published nutrition if you know it, otherwise a careful estimate from typical portions.

${list}

Reply with ONLY this JSON (same order, one entry per item):
{"restaurant": "${restaurant.replace(/"/g, "'")}", "items": [{"n": 1, "name": "...", "serving": "...", "kcal": 0, "protein_g": 0, "carbs_g": 0, "fat_g": 0, "confidence": "high|medium|low", "assumes": "what the estimate assumes"}]}`;
}

/** Apply pasted nutrition JSON to the current items (matched by number, then by name). Returns how many were filled. */
export function applyNutritionAnswer(text: string, items: ReviewItem[]): { ok: true; items: ReviewItem[]; filled: number; restaurant?: string } | { ok: false; error: string } {
  const parsed = parseReceiptAI(text);
  if (!parsed.data.items.length) return { ok: false, error: parsed.problems[0] ?? "Couldn't find any items in that answer. Copy Claude's whole reply and paste again." };
  let raw: any = {}; try { raw = JSON.parse(extractJSON(text) ?? '{}'); } catch { /* handled above */ }
  const rawItems: any[] = Array.isArray(raw.items) ? raw.items.filter((x: any) => x && typeof x.name === 'string' && x.name.trim()) : [];
  let filled = 0;
  const used = new Set<number>();
  const out = items.map((it, i) => {
    let idx = rawItems.findIndex((r, j) => !used.has(j) && Number(r.n) === i + 1);
    if (idx < 0) idx = parsed.data.items.findIndex((r, j) => !used.has(j) && norm(r.name) === norm(it.name));
    if (idx < 0 && parsed.data.items.length === items.length && !used.has(i)) idx = i;
    const r = idx >= 0 ? parsed.data.items[idx] : undefined;
    if (!r) return it;
    used.add(idx); filled++;
    return { ...it, kcal: r.kcal, p: r.p, c: r.c, f: r.f, confidence: r.confidence, note: r.note, serving: r.serving, estimated: true };
  });
  return { ok: true, items: out, filled, restaurant: parsed.data.restaurant || undefined };
}

// ---------------- totals, warnings, matching ----------------
export function itemMacros(it: Pick<ReviewItem, 'kcal' | 'p' | 'c' | 'f'>): Macros { return { kcal: +it.kcal || 0, p: +it.p || 0, c: +it.c || 0, f: +it.f || 0 }; }
export function eatenTotals(items: ReviewItem[]): Macros {
  const t = { kcal: 0, p: 0, c: 0, f: 0 };
  for (const it of items) if (it.ate) { const m = itemMacros(it); const k = it.qty * it.portion; t.kcal += m.kcal * k; t.p += m.p * k; t.c += m.c * k; t.f += m.f * k; }
  return t;
}
export function neverWarning(it: { name: string; modifiers: string[] }, dislikes: string[]): string | null { return isDisliked(`${it.name} ${it.modifiers.join(' ')}`, [], dislikes); }

export const norm = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9/ ]/g, ' ').replace(/\b(the|a|an|of)\b/g, ' ').replace(/\s+/g, ' ').trim();
/** Same restaurant + same items (and quantities) = same order, regardless of order on the receipt. */
export function orderSignature(restaurant: string, items: { name: string; qty: number; portion?: number }[]): string {
  return `${norm(restaurant)}|${items.map((i) => `${i.qty * (i.portion ?? 1)}x${norm(i.name)}`).sort().join(',')}`;
}
export function findSameOrder(recipes: Recipe[], restaurant: string, items: ReviewItem[]): Recipe | undefined {
  const eaten = items.filter((i) => i.ate);
  if (!eaten.length || !restaurant.trim()) return undefined;
  const sig = orderSignature(restaurant, eaten);
  return recipes.find((r) => r.restaurant && r.restaurant.signature === sig);
}
export function restaurantNames(recipes: Recipe[]): string[] { return [...new Set(recipes.filter((r) => r.restaurant).map((r) => r.restaurant!.name))].sort(); }

export { mealForTime } from './defaults';
export function orderText(items: { name: string; qty: number; modifiers: string[]; portion?: number }[]): string[] {
  return items.map((i) => `${i.qty} x ${i.name}${i.modifiers.length ? `, ${i.modifiers.join(', ')}` : ''}${i.portion != null && i.portion !== 1 ? ` (I eat ${i.portion === 0.5 ? 'half' : Math.round(i.portion * 100) + '%'})` : ''}`);
}
export function reviewFromRecipe(r: Recipe): ParsedReceipt {
  return {
    restaurant: r.restaurant!.name, date: null,
    items: r.restaurant!.items.map((i: RestaurantItem) => ({ key: itemKey(), name: i.name, qty: i.qty, modifiers: i.modifiers, price: i.price, kcal: i.macros.kcal, p: i.macros.p, c: i.macros.c, f: i.macros.f, confidence: i.confidence, note: i.note, ate: true, portion: i.portion, estimated: !!i.confidence })),
  };
}
export const mealLabel = (m: Meal) => MEAL_LABEL[m];

// ---------------- browser-only: image + OCR + API ----------------
/** Downscale + compress on the device (max 1600 px long side, JPEG 0.8). */
export async function prepareImage(file: Blob, maxSide = 1600, quality = 0.8): Promise<Blob> {
  let src: CanvasImageSource & { width: number; height: number };
  try { src = await createImageBitmap(file, { imageOrientation: 'from-image' } as any); }
  catch {
    const url = URL.createObjectURL(file);
    try { src = await new Promise<HTMLImageElement>((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error("That file isn't a picture this phone can open. Try a screenshot or a JPEG.")); im.src = url; }); }
    finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  const k = Math.min(1, maxSide / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * k)), h = Math.max(1, Math.round(src.height * k));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d')!; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(src, 0, 0, w, h);
  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('Could not compress the photo.'))), 'image/jpeg', quality));
}

export async function readWithClaude(settings: Settings, imgs: Blob[], today: ISODate, signal?: AbortSignal): Promise<ReturnType<typeof parseReceiptAI>> {
  const images = await Promise.all(imgs.map(blobToB64));
  const text = await callClaude(settings, RECEIPT_SYSTEM, [{ role: 'user', content: receiptPrompt(today) }], images, { maxTokens: 8000, signal });
  return parseReceiptAI(text);
}

// ---------------- food photo -> estimate ----------------
export const PHOTO_SYSTEM = `You estimate the nutrition of food in photos for a high-school athlete's food log. You only return JSON.`;
export function photoPrompt(hint = '') {
  return `Identify each food or drink in the photo and estimate the portion shown and its nutrition.${hint ? ` The user says: "${hint.replace(/"/g, "'")}".` : ''}
Return ONLY one JSON object (no prose, no markdown):
{"readable": true, "restaurant": "restaurant name if obvious from packaging/plate, else empty", "date": null,
 "items": [{"name": "Grilled chicken breast", "quantity": 1, "modifiers": [], "serving": "about 6 oz cooked",
   "kcal": 280, "protein_g": 52, "carbs_g": 0, "fat_g": 6, "confidence": "high|medium|low", "assumes": "what the portion estimate is based on"}]}
Rules: one entry per distinct food (split a plate into its parts: protein, starch, vegetables, sauce). Nutrition is for the portion visible (quantity 1 = everything of that food in the photo). Use scale cues (plate ~10-11 in, fork, hand, packaging). If it's clearly a known restaurant or packaged item, use its published nutrition. If the photo isn't food or is too unclear, return {"readable": false, "restaurant": "", "date": null, "items": []}.`;
}
export async function readFoodPhoto(settings: Settings, img: Blob, hint: string, signal?: AbortSignal) {
  const image = await blobToB64(img);
  const text = await callClaude(settings, PHOTO_SYSTEM, [{ role: 'user', content: photoPrompt(hint) }], [image], { maxTokens: 6000, signal });
  return parseReceiptAI(text);
}
