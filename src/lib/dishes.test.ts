import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';
// @ts-expect-error -- node's fs, test-only (the app's tsconfig has no node types)
import { readFileSync } from 'fs';
import { db, seed } from '../db';
import { parseLine, parseText } from './parse';
import { findSource, draftFrom, resolveLines, rememberDishes, toDiary, setAmount, setMacros, suggestDishes, dishKey } from './dishes';
import { fitDinner } from './fit';

beforeAll(async () => {
  await seed();
  const rows = JSON.parse(readFileSync('public/data/usda.json', 'utf8'));
  await db.usda.bulkAdd(rows.map(([name, cat, kcal, p, c, f, fiber, sugar, sodium, portions]: any) => ({ name, cat, kcal, p, c, f, fiber, sugar, sodium, portions, n: name.toLowerCase() })));
});

const draft = async (s: string) => { const l = parseLine(s); return draftFrom(l, await findSource(l)); };

describe('lookup', () => {
  it('uses your own foods first (seeded Costco blueberries, 1 cup = 85 cal)', async () => {
    const d = await draft('1/2 cup blueberries');
    expect(d.src?.from).toBe('food');
    expect(d.est).toBe(false);
    expect(Math.round(d.macros.kcal)).toBe(43);
  });
  it('falls back to bundled USDA and converts cups by weight', async () => {
    const d = await draft('1 cup oats');
    expect(d.src?.from).toBe('usda');
    expect(d.src?.name).toMatch(/oats, regular and quick, not fortified, dry/i);
    expect(Math.round(d.macros.kcal)).toBeGreaterThan(280); // 81 g dry oats
    expect(Math.round(d.macros.kcal)).toBeLessThan(330);
    expect(d.est).toBe(false);
  });
  it('keeps a stated ounce amount exactly', async () => {
    const d = await draft('7 oz chicken thigh');
    expect([d.qty, d.unit, d.est]).toEqual([7, 'oz', false]);
    expect(d.macros.p).toBeGreaterThan(40);
  });
  it('estimates a default serving only when no amount is given, tagged est.', async () => {
    const d = await draft('chicken breast');
    expect([d.qty, d.unit, d.est]).toEqual([4, 'oz', true]);
    const e = await draft('2 large eggs');
    expect([e.qty, e.unit, e.est]).toEqual([2, 'piece', false]);
    expect(Math.round(e.macros.kcal)).toBeGreaterThan(130);
  });
  it('converts slices with the slice weight', async () => {
    const d = await draft('2 slices whole wheat bread');
    expect(d.est).toBe(false);
    expect(d.macros.kcal).toBeGreaterThan(140);
    expect(d.macros.kcal).toBeLessThan(200);
  });
  it('does not match "oats" to oat flour', async () => {
    const d = await draft('oats');
    expect(d.src?.name).not.toMatch(/flour/i);
  });
  it('returns nothing for unknown homemade dishes (left for the AI step)', async () => {
    const l = parseLine("grandma's chicken bog");
    expect(await findSource(l)).toBeNull();
    const { drafts, ai } = await resolveLines([l], { online: false, ai: false });
    expect(drafts[0].src).toBeUndefined();
    expect(ai).toBeUndefined();
  });
  it('changing the amount clears est.', async () => {
    const d = await draft('chicken breast');
    const e = setAmount(d, 6, 'oz');
    expect(e.est).toBe(false);
    expect(e.macros.kcal).toBeCloseTo(d.macros.kcal * 1.5, 5);
  });
});

describe('saved dishes', () => {
  it('saves each logged dish and finds it first next time', async () => {
    const { drafts } = await resolveLines(parseText('1 cup rice, 6 oz chicken thigh'), { online: false });
    await rememberDishes(drafts);
    const rice = await db.savedDishes.get(dishKey('rice'));
    expect(rice?.unit).toBe('cup');
    expect(rice?.timesUsed).toBe(1);
    expect(rice?.grams).toBeGreaterThan(100);
    const again = await draft('2 cups rice');
    expect(again.src?.from).toBe('saved');
    expect(again.macros.kcal).toBeCloseTo(rice!.macros.kcal * 2, 5);
    const inG = await draft('200 g rice'); // converts with the remembered grams per cup
    expect(inG.est).toBe(false);
    await rememberDishes([again]);
    expect((await db.savedDishes.get(dishKey('rice')))?.timesUsed).toBe(2);
    expect((await suggestDishes('1 cup ri')).map((d) => d.name)[0]).toBe('Rice');
    expect((await suggestDishes('ri')).map((d) => d.name)).not.toContain('Blueberries');
  });
  it('hand-typed macros are kept per unit', async () => {
    const l = parseLine('2 slices mom lasagna');
    const d = setMacros(draftFrom(l, null), { kcal: 700, p: 40, c: 60, f: 30 });
    await rememberDishes([d]);
    const next = await draft('1 slice mom lasagna');
    expect(next.macros.kcal).toBe(350);
  });
  it('writes diary rows with the amount and est. tag', async () => {
    const d = await draft('chicken breast');
    const [row] = toDiary([d], '2026-12-03', 'dinner');
    expect(row.amountLabel).toBe('4 oz (est.)');
    expect(row.meal).toBe('dinner');
  });
});

describe('fit to my macros', () => {
  it('hits protein first, fills calories within 5%, rounds to practical units', async () => {
    const lines = parseText('chicken thigh, rice, green beans');
    const srcs = await Promise.all(lines.map((l) => findSource(l)));
    const res = fitDinner(lines.map((l, i) => ({ name: l.name, src: srcs[i]! })), { kcal: 900, p: 55, c: 90, f: 30 });
    const [chicken, rice, beans] = res.items;
    expect(chicken.kind).toBe('protein');
    expect(chicken.unit).toBe('oz');
    expect((chicken.qty * 2) % 1).toBe(0); // half-ounce steps
    expect(Math.abs(chicken.macros.p + rice.macros.p + beans.macros.p - 55)).toBeLessThan(8);
    expect(rice.unit).toBe('cup');
    expect((rice.qty * 4) % 1).toBe(0); // quarter cups
    expect(beans.free).toBe(true);
    expect(res.within).toBe(true);
    expect(Math.abs(res.total.kcal - 900) / 900).toBeLessThanOrEqual(0.05);
  });
  it('keeps a stated amount fixed', async () => {
    const lines = parseText('6 oz chicken thigh, rice');
    const srcs = await Promise.all(lines.map((l) => findSource(l)));
    const res = fitDinner(lines.map((l, i) => ({ name: l.name, src: srcs[i]!, fixed: l.qty ? { qty: l.qty, unit: l.unit! } : undefined })), { kcal: 800, p: 60, c: 80, f: 25 });
    expect([res.items[0].qty, res.items[0].unit, res.items[0].fixed]).toEqual([6, 'oz', true]);
    expect(res.within).toBe(true);
  });
  it('says so when there are no calories left', async () => {
    const l = parseLine('broccoli');
    const res = fitDinner([{ name: 'broccoli', src: (await findSource(l))! }], { kcal: -50, p: 0, c: 0, f: 0 });
    expect(res.note).toMatch(/at your calories/);
    expect(res.items[0].free).toBe(true);
  });
});
