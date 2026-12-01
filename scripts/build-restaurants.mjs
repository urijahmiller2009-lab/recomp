// Builds public/data/restaurants.json (compact rows) from research/menus-*.json.
// Row: [name, category, serving, kcal, p, c, f, fiber, sugar, sodium, est(0|1), note]
import { readFileSync, writeFileSync } from 'node:fs';
const files = ['research/menus-chains-1.json', 'research/menus-local.json', 'research/menus-chains-2.json'];
const ratio = (cat, name) => { // only for chains that publish calories only (MOD): split kcal into P/C/F by food type
  const t = `${cat} ${name}`.toLowerCase();
  if (/drink|soda|lemonade|tea|juice|water|beverage/.test(t)) return [0.02, 0.97, 0.01];
  if (/dessert|cookie|brownie|cinnamon|shake|sweet/.test(t)) return [0.05, 0.6, 0.35];
  if (/dressing|sauce|oil|pesto/.test(t)) return [0.02, 0.18, 0.8];
  if (/salad/.test(t)) return [0.16, 0.3, 0.54];
  if (/meat|chicken|sausage|pepperoni|bacon|steak|ham|beef/.test(t)) return [0.3, 0.06, 0.64];
  if (/cheese|mozz|parm|feta|gorgonzola|ricotta/.test(t)) return [0.25, 0.05, 0.7];
  if (/veg|topping|pepper|onion|olive|tomato|spinach|mushroom|jalape|garlic|basil|arugula|pineapple/.test(t)) return [0.12, 0.6, 0.28];
  if (/dough|crust/.test(t)) return [0.12, 0.72, 0.16];
  return [0.17, 0.47, 0.36]; // pizzas, sides
};
const out = [];
for (const f of files) {
  let j; try { j = JSON.parse(readFileSync(f, 'utf8')); } catch { console.warn('skip', f); continue; }
  for (const r of j.restaurants) {
    const items = [];
    for (const i of r.items) {
      if (!i.name || i.kcal == null || !isFinite(+i.kcal)) continue;
      let { p, c, f: fat } = i, est = i.est ? 1 : 0, note = i.note ?? '';
      if (p == null || c == null || fat == null) {
        const [rp, rc, rf] = ratio(i.category ?? '', i.name);
        p = Math.round((i.kcal * rp) / 4); c = Math.round((i.kcal * rc) / 4); fat = Math.round((i.kcal * rf) / 9);
        est = 1; note = `${r.name} publishes calories only; protein/carbs/fat estimated`;
      }
      items.push([i.name, i.category ?? 'Menu', i.serving ?? '1 serving', Math.round(+i.kcal), +(+p).toFixed(1), +(+c).toFixed(1), +(+fat).toFixed(1), i.fiber ?? null, i.sugar ?? null, i.sodium ?? null, est, note || undefined].filter((x, k) => k < 11 || x !== undefined));
    }
    if (/viva chicken/i.test(r.name)) { // official rotisserie numbers are edible meat only; add skin-on estimates next to them
      items.unshift(
        ['1/4 Chicken (dark meat), skin on', 'Rotisserie Chicken', '1 quarter chicken, skin on', 430, 38, 1, 30, 0, 0, 900, 1, 'Typical skin-on quarter leg + thigh; Viva\'s official 120 cal is meat only'],
        ['1/4 Chicken (white meat), skin on', 'Rotisserie Chicken', '1 quarter chicken, skin on', 380, 46, 1, 21, 0, 0, 850, 1, 'Typical skin-on quarter breast + wing; Viva\'s official 120 cal is meat only'],
        ['1/2 Chicken, skin on', 'Rotisserie Chicken', '1 half chicken, skin on', 810, 84, 2, 51, 0, 0, 1750, 1, 'Typical skin-on half chicken'],
      );
      for (const it of items) if (/^1\/[24] Chicken \((dark|white)|^1\/2 Chicken \(dark\/white\)|Whole Chicken|No Sides/.test(it[0]) && !/skin on/.test(it[0])) it[2] = `${it[2]} (official: meat only)`;
    }
    if (items.length) out.push({ name: r.name.replace(/Freddy's Frozen Custard & Steakburgers/, "Freddy's"), area: r.area ?? 'chain', source: r.source ?? r.nutritionSource, items });
  }
}
out.sort((a, b) => a.name.localeCompare(b.name));
writeFileSync('public/data/restaurants.json', JSON.stringify({ built: new Date().toISOString().slice(0, 10), restaurants: out }));
console.log(out.map((r) => `${r.name}: ${r.items.length}`).join('\n'), '\ntotal', out.reduce((a, r) => a + r.items.length, 0));
