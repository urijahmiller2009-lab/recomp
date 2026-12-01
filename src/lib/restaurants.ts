// Restaurant menus (bundled public/data/restaurants.json, built from research/menus-*.json by scripts/build-restaurants.mjs).
// Loaded on first use, kept in memory, searchable and grouped by restaurant.
import type { Food } from '../types';

/** [name, category, serving, kcal, p, c, f, fiber, sugar, sodium, est(0|1), note] */
export type MenuRow = [string, string, string, number, number, number, number, number | null, number | null, number | null, 0 | 1, string?];
export interface Restaurant { name: string; area: string; source?: string; items: MenuRow[] }
export interface MenuHit { r: Restaurant; i: MenuRow }

let data: Promise<Restaurant[]> | null = null;
export function loadRestaurants(): Promise<Restaurant[]> {
  data ??= fetch(`${import.meta.env.BASE_URL}data/restaurants.json`).then((r) => (r.ok ? r.json() : { restaurants: [] })).then((j) => j.restaurants as Restaurant[]).catch(() => { data = null; return []; });
  return data;
}
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const slug = (s: string) => norm(s).replace(/ /g, '-');

/** Matches "chipotle chicken" (restaurant + item words) or just item words. */
export function searchMenus(all: Restaurant[], q: string, limit = 40): MenuHit[] {
  const words = norm(q).split(' ').filter(Boolean);
  if (!words.length) return [];
  const out: { h: MenuHit; s: number }[] = [];
  for (const r of all) {
    const rn = norm(r.name);
    const restWords = words.filter((w) => rn.includes(w));
    const rest = words.filter((w) => !rn.includes(w));
    for (const i of r.items) {
      const t = norm(`${i[0]} ${i[1]}`);
      if (rest.every((w) => t.includes(w)) && (rest.length || restWords.length)) {
        const s = (restWords.length ? 0 : 50) + (rest[0] && t.startsWith(rest[0]) ? 0 : 10) + t.length / 20;
        out.push({ h: { r, i }, s });
      }
    }
  }
  return out.sort((a, b) => a.s - b.s).slice(0, limit).map((x) => x.h);
}

export function menuToFood(r: Restaurant, i: MenuRow): Food {
  const [name, cat, serving, kcal, p, c, f, fiber, sugar, sodium, est, note] = i;
  return {
    key: `rest:${slug(r.name)}:${slug(name)}`, name: norm(name).includes(norm(r.name).split(' ')[0]) ? name : `${r.name} - ${name}`, brand: r.name, store: 'Any', source: 'custom', custom: true,
    serving: { qty: 1, unit: 'serving', label: serving || '1 serving' }, macros: { kcal, p, c, f },
    fiber: fiber ?? undefined, sugar: sugar ?? undefined, sodium: sodium ?? undefined, tags: ['restaurant', cat.toLowerCase()],
    ingredients: est ? `Estimate${note ? `: ${note}` : ''} (no official nutrition published)` : undefined,
  };
}
export function categories(r: Restaurant): string[] { return [...new Set(r.items.map((i) => i[1]))]; }
