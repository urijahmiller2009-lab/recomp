// Food search: My Foods / Recent first, then offline USDA (FoodData Central SR Legacy + Foundation), then online brands.
import { db } from '../db';
import type { Food, UsdaFood } from '../types';

type Row = [string, string, number, number, number, number, number, number, number, [string, number][]];

export async function usdaReady(): Promise<boolean> { return (await db.usda.count()) > 0; }

/** First launch: load bundled USDA JSON (precached by the service worker) into IndexedDB. */
export async function loadUsda(onProgress: (pct: number) => void): Promise<number> {
  if (await usdaReady()) { onProgress(100); return db.usda.count(); }
  const res = await fetch(`${import.meta.env.BASE_URL}data/usda.json`);
  const rows: Row[] = await res.json();
  const CH = 400;
  for (let i = 0; i < rows.length; i += CH) {
    await db.usda.bulkAdd(rows.slice(i, i + CH).map(([name, cat, kcal, p, c, f, fiber, sugar, sodium, portions]) => ({ name, cat, kcal, p, c, f, fiber, sugar, sodium, portions, n: name.toLowerCase() })));
    onProgress(Math.round(((i + CH) / rows.length) * 100));
  }
  onProgress(100);
  cache = null;
  return rows.length;
}

let cache: UsdaFood[] | null = null;
async function all(): Promise<UsdaFood[]> { if (!cache) cache = await db.usda.toArray(); return cache; }

export async function searchUsda(q: string, limit = 30): Promise<UsdaFood[]> {
  const words = q.toLowerCase().split(/[\s,]+/).filter(Boolean);
  if (!words.length) return [];
  const rows = await all();
  const hits = rows.filter((r) => words.every((w) => r.n.includes(w)));
  const score = (r: UsdaFood) => (r.n.startsWith(words[0]) ? 0 : 1) * 100 + (/\braw\b|\bcooked\b|\broasted\b/.test(r.n) ? 0 : 10) + r.n.length / 10;
  return hits.sort((a, b) => score(a) - score(b)).slice(0, limit);
}

/** USDA row -> Food using a portion (or 100 g). Values in the dataset are per 100 g. */
export function usdaToFood(r: UsdaFood, portion?: [string, number]): Food {
  const [label, g] = portion ?? r.portions[0] ?? ['100 g', 100];
  const k = g / 100;
  return {
    name: r.name, store: 'Any', section: 'pantry', source: 'usda', nova: 1, custom: true,
    serving: { qty: 1, unit: 'serving', grams: g, label: `${label} (${Math.round(g)} g)` },
    macros: { kcal: Math.round(r.kcal * k), p: +(r.p * k).toFixed(1), c: +(r.c * k).toFixed(1), f: +(r.f * k).toFixed(1) },
    fiber: +(r.fiber * k).toFixed(1), sugar: +(r.sugar * k).toFixed(1), sodium: Math.round(r.sodium * k), tags: [r.cat.toLowerCase()],
  };
}

/** Open Food Facts product -> Food (per serving when available). */
export function offToFood(p: any, code?: string): Food {
  const n = p.nutriments ?? {};
  const sq = Number(p.serving_quantity) || null;
  const hasServ = n['energy-kcal_serving'] != null || n['proteins_serving'] != null;
  const per = (k: string) => (hasServ ? Number(n[`${k}_serving`]) || 0 : sq ? ((Number(n[`${k}_100g`]) || 0) * sq) / 100 : Number(n[`${k}_100g`]) || 0);
  const kcal = per('energy-kcal') || Math.round(per('energy') / 4.184);
  return {
    name: p.product_name || `Product ${code ?? ''}`.trim(), brand: Array.isArray(p.brands) ? p.brands.map((b: string) => b.replace(/^[a-z]{2}:/, '')).join(', ') : p.brands, barcode: code ?? p.code, custom: true, store: 'Any', section: 'pantry', source: 'off',
    serving: sq || hasServ ? { qty: 1, unit: 'serving', grams: sq ?? undefined, label: p.serving_size || `${sq} g` } : { qty: 100, unit: 'g', grams: 100, label: '100 g' },
    macros: { kcal: Math.round(kcal), p: Math.round(per('proteins') * 10) / 10, c: Math.round(per('carbohydrates') * 10) / 10, f: Math.round(per('fat') * 10) / 10 },
    sugar: per('sugars') || undefined, fiber: per('fiber') || undefined, sodium: n['sodium_serving'] != null ? Math.round(Number(n['sodium_serving']) * 1000) : undefined,
    nova: p.nova_group ? Number(p.nova_group) : undefined, ingredients: p.ingredients_text || undefined,
    allergens: (p.allergens_tags ?? []).map((a: string) => a.replace(/^en:/, '')).join(', ') || undefined,
    tags: (p.categories_tags ?? []).slice(0, 6).map((t: string) => t.replace(/^en:/, '')),
  };
}

const OFF_FIELDS = 'code,product_name,brands,serving_size,serving_quantity,nutriments,categories_tags,ingredients_text,allergens_tags,nova_group';
/** Brand search: Open Food Facts' fast search service first, the classic endpoint as a fallback. */
export async function searchOFF(q: string, signal?: AbortSignal): Promise<Food[]> {
  const keep = (ps: any[]) => ps.filter((p: any) => p.product_name && p.nutriments && (p.nutriments['energy-kcal_100g'] != null || p.nutriments['energy-kcal_serving'] != null)).map((p: any) => offToFood(p));
  try {
    const res = await fetch(`https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&page_size=25&fields=${OFF_FIELDS}`, { signal });
    if (res.ok) { const j = await res.json(); const out = keep(j.hits ?? []); if (out.length) return out; }
  } catch (e: any) { if (e?.name === 'AbortError') throw e; }
  const res = await fetch(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=25&fields=${OFF_FIELDS}`, { signal });
  if (!res.ok) return [];
  return keep((await res.json()).products ?? []);
}
export async function lookupBarcode(code: string): Promise<Food | null> {
  const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`);
  if (!res.ok) return null;
  const j = await res.json();
  return j.status === 1 && j.product ? offToFood(j.product, code) : null;
}

/** Optional USDA branded search (needs a free api.data.gov key in Settings). */
export async function searchUsdaBranded(q: string, key: string, signal?: AbortSignal): Promise<Food[]> {
  const res = await fetch(`https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(key)}&query=${encodeURIComponent(q)}&dataType=Branded&pageSize=15`, { signal });
  if (!res.ok) return [];
  const j = await res.json();
  return (j.foods ?? []).map((f: any) => {
    const get = (id: number) => f.foodNutrients?.find((n: any) => n.nutrientId === id)?.value ?? 0;
    const g = f.servingSize && /g|ml/i.test(f.servingSizeUnit ?? '') ? f.servingSize : 100;
    const k = g / 100;
    return { name: f.description, brand: f.brandOwner ?? f.brandName, store: 'Any', section: 'pantry', source: 'usda', custom: true, barcode: f.gtinUpc,
      serving: { qty: 1, unit: 'serving', grams: g, label: f.householdServingFullText ? `${f.householdServingFullText} (${g} g)` : `${g} g` },
      macros: { kcal: Math.round(get(1008) * k), p: +(get(1003) * k).toFixed(1), c: +(get(1005) * k).toFixed(1), f: +(get(1004) * k).toFixed(1) },
      ingredients: f.ingredients, tags: [] } as Food;
  });
}
