// Builds public/data/usda.json from USDA FoodData Central (public domain) SR Legacy + Foundation JSON.
// Usage: node scripts/build-usda.mjs <dir-with-unzipped-json>
// Row format (per 100 g): [name, category, kcal, protein, carbs, fat, fiber, sugar, sodiumMg, [[portionLabel, grams], ...]]
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.argv[2];
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
const r1 = (n) => Math.round((n ?? 0) * 10) / 10;
const rows = [];
const seen = new Set();
for (const f of files) {
  const j = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  const list = j.SRLegacyFoods ?? j.FoundationFoods ?? [];
  for (const food of list) {
    const n = {};
    for (const fn of food.foodNutrients ?? []) { const num = fn.nutrient?.number; if (num && fn.amount != null && n[num] == null) n[num] = fn.amount; }
    const kcal = n['208'] ?? n['958'] ?? n['957'] ?? (n['203'] != null ? (n['203'] ?? 0) * 4 + (n['205'] ?? 0) * 4 + (n['204'] ?? 0) * 9 : null);
    if (kcal == null || n['203'] == null) continue;
    const name = String(food.description).trim();
    if (seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    const portions = (food.foodPortions ?? []).filter((p) => p.gramWeight > 0).slice(0, 6).map((p) => {
      const unit = p.measureUnit?.name && p.measureUnit.name !== 'undetermined' ? p.measureUnit.name : '';
      const label = [p.amount ?? p.value ?? 1, unit, p.modifier ?? p.portionDescription ?? ''].filter((x) => x !== '' && x != null).join(' ').replace(/\s+/g, ' ').trim();
      return [label, r1(p.gramWeight)];
    });
    rows.push([name, food.foodCategory?.description ?? '', Math.round(kcal), r1(n['203']), r1(n['205']), r1(n['204']), r1(n['291']), r1(n['269']), Math.round(n['307'] ?? 0), portions]);
  }
}
rows.sort((a, b) => a[0].localeCompare(b[0]));
mkdirSync('public/data', { recursive: true });
writeFileSync('public/data/usda.json', JSON.stringify(rows));
console.log(`${rows.length} foods written`);
