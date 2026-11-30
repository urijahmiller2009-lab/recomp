import { describe, it, expect } from 'vitest';
import { parseReceiptAI, cleanReceiptLines, applyNutritionAnswer, eatenTotals, orderSignature, findSameOrder, neverWarning, mealForTime, blankItem, modeAReceiptPrompt } from './receipt';
import { suggestRecipes, buildGrocery, buildPrep } from './recipes';
import { DEFAULT_DISLIKES } from '../data/foods';
import type { Recipe } from '../types';

const AI = `{"readable": true, "restaurant": "Viva Chicken", "date": "2026-11-29", "items": [
 {"name": "1/4 Chicken Dark", "quantity": 1, "modifiers": ["Lomo saltado sauce"], "price": 9.49, "serving": "quarter chicken", "kcal": 520, "protein_g": 42, "carbs_g": 2, "fat_g": 37, "confidence": "medium", "assumes": "quarter chicken, dark meat, skin on"},
 {"name": "Yuca Fries", "quantity": "2", "modifiers": [], "price": 4.29, "kcal": 380, "protein_g": 2, "carbs_g": 58, "fat_g": 15, "confidence": "low", "assumes": "regular side"},
 {"name": "Sales Tax", "quantity": 1, "price": 1.12},
 {"name": "", "quantity": 1},
 {"name": "Chicha Morada", "quantity": 1, "kcal": 9000, "protein_g": 0, "carbs_g": 40, "fat_g": 0, "confidence": "high"}
]}`;

describe('parseReceiptAI (strict validation)', () => {
  it('keeps food items, drops tax/blank lines, coerces numbers', () => {
    const r = parseReceiptAI('Here you go:\n```json\n' + AI + '\n```');
    expect(r.readable).toBe(true);
    expect(r.data.restaurant).toBe('Viva Chicken');
    expect(r.data.date).toBe('2026-11-29');
    expect(r.data.items.map((i) => i.name)).toEqual(['1/4 Chicken Dark', 'Yuca Fries', 'Chicha Morada']);
    expect(r.data.items[1].qty).toBe(2);
    expect(r.data.items[0].modifiers).toEqual(['Lomo saltado sauce']);
    expect(r.data.items[0].estimated).toBe(true);
    expect(r.problems.some((p) => p.includes('no name'))).toBe(true);
  });
  it('flags numbers that do not add up as low confidence', () => {
    const r = parseReceiptAI(AI);
    const drink = r.data.items.find((i) => i.name === 'Chicha Morada')!;
    expect(drink.confidence).toBe('low');
    expect(drink.note).toMatch(/don't add up/);
  });
  it('fails softly on bad JSON / unreadable photos', () => {
    expect(parseReceiptAI('sorry, I cannot read this').ok).toBe(false);
    expect(parseReceiptAI('{"items": [ {"name": "x"').ok).toBe(false);
    const blurry = parseReceiptAI('{"readable": false, "restaurant": "", "date": null, "items": []}');
    expect(blurry.readable).toBe(false);
    const partial = parseReceiptAI('{"restaurant": "Chipotle", "items": [{"name": "Chicken Bowl"}]}');
    expect(partial.readable).toBe(true);
    expect(partial.ok).toBe(false); // missing nutrition is reported, item still usable
    expect(partial.data.items[0].kcal).toBe('');
  });
});

describe('cleanReceiptLines (on-device text)', () => {
  const printed = `VIVA CHICKEN
1234 Park Rd Charlotte NC 28209
(704) 555-0199
11/29/2026 6:42 PM   Order #4471
1 1/4 Chicken Dark        9.49
  - Lomo Saltado Sauce
2 Yuca Fries              8.58
1 Kids Mac & Cheese       5.99
1 Chicha Morada           3.29
Subtotal                 27.35
Sales Tax                 2.01
Total                    29.36
VISA ************4421    29.36
Viva Rewards: 290 points`;
  it('finds restaurant, date, food lines and modifiers; drops totals/payment', () => {
    const c = cleanReceiptLines(printed);
    expect(c.restaurant).toBe('Viva Chicken');
    expect(c.date).toBe('2026-11-29');
    expect(c.items.map((i) => i.name)).toEqual(['1/4 Chicken Dark', 'Yuca Fries', 'Kids Mac & Cheese', 'Chicha Morada']);
    expect(c.items[0].modifiers).toEqual(['Lomo Saltado Sauce']);
    expect(c.items[1].qty).toBe(2);
    expect(c.items[1].price).toBe(8.58);
  });
  it('handles an online order confirmation layout', () => {
    const c = cleanReceiptLines(`Your order is confirmed!
Viva Chicken - Park Road
Pickup at 12:15 PM
2x Pollo Saltado Bowl $25.98
Add: Avocado
1x Plantains $3.99
Subtotal $29.97
Tax $2.17
Tip $4.50
Total $36.64`);
    expect(c.items.map((i) => `${i.qty} ${i.name}`)).toEqual(['2 Pollo Saltado Bowl', '1 Plantains']);
    expect(c.items[0].modifiers).toEqual(['Add: Avocado']);
  });
});

describe('Ask Claude paste-back', () => {
  it('fills items in order and keeps the rest', () => {
    const items = [blankItem('1/4 Chicken Dark'), blankItem('Yuca Fries'), blankItem('Plantains')];
    const prompt = modeAReceiptPrompt('Viva Chicken', items);
    expect(prompt).toContain('2. 1 x Yuca Fries');
    const r = applyNutritionAnswer('{"items":[{"n":1,"name":"1/4 Chicken Dark","kcal":520,"protein_g":42,"carbs_g":2,"fat_g":37,"confidence":"medium"},{"n":2,"name":"Yuca Fries","kcal":380,"protein_g":2,"carbs_g":58,"fat_g":15}]}', items);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.filled).toBe(2);
    expect(r.items[0].p).toBe(42);
    expect(r.items[2].kcal).toBe('');
    expect(applyNutritionAnswer('nope', items).ok).toBe(false);
  });
});

describe('review math, warnings and matching', () => {
  const items = parseReceiptAI(AI).data.items;
  it('totals only what I ate, with quantity and portion', () => {
    items[2].ate = false; // dad's drink
    items[1].portion = 0.5; // half the fries (2 orders)
    const t = eatenTotals(items);
    expect(Math.round(t.kcal)).toBe(520 + 380);
    expect(Math.round(t.p)).toBe(42 + 2);
  });
  it('warns on the Never list but salmon is fine', () => {
    expect(neverWarning({ name: 'Shrimp Saltado', modifiers: [] }, DEFAULT_DISLIKES)).toBe('shrimp');
    expect(neverWarning({ name: 'Bowl', modifiers: ['add spinach'] }, DEFAULT_DISLIKES)).toBe('spinach');
    expect(neverWarning({ name: 'Salmon Poke Bowl', modifiers: [] }, DEFAULT_DISLIKES)).toBeNull();
  });
  it('recognises the same order regardless of item order or case', () => {
    const sig = orderSignature('Viva Chicken', [{ name: '1/4 Chicken Dark', qty: 1 }, { name: 'Yuca Fries', qty: 2, portion: 0.5 }]);
    const saved = { id: 'rest-viva', name: 'x', tags: ['Restaurant', 'Dinner'], servings: 1, servingSize: '', prepMin: 0, cookMin: 0, ingredients: [], steps: [], storage: '', restaurant: { name: 'Viva Chicken', items: [], timesOrdered: 3, signature: sig, created: 0 } } as Recipe;
    const again = parseReceiptAI(AI).data.items.reverse().map((i) => ({ ...i, name: i.name.toUpperCase() }));
    again.find((i) => i.name === 'CHICHA MORADA')!.ate = false;
    again.find((i) => i.name === 'YUCA FRIES')!.portion = 0.5;
    expect(findSameOrder([saved], 'viva chicken', again)?.id).toBe('rest-viva');
    again.find((i) => i.name === 'YUCA FRIES')!.portion = 1;
    expect(findSameOrder([saved], 'Viva Chicken', again)).toBeUndefined();
  });
  it('picks the meal from the time of day', () => {
    expect(mealForTime(new Date('2026-11-30T07:30:00'))).toBe('breakfast');
    expect(mealForTime(new Date('2026-11-30T12:10:00'))).toBe('lunch');
    expect(mealForTime(new Date('2026-11-30T19:00:00'))).toBe('dinner');
  });
});

describe('restaurant meals stay out of suggestions, grocery and prep', () => {
  const rest: Recipe = { id: 'rest-x', name: 'Viva Chicken: big order', tags: ['Restaurant', 'Dinner', 'Lunch'], servings: 1, servingSize: '1 serving = 1 order', prepMin: 0, cookMin: 0, ingredients: [{ food: '', foodId: 999, servings: 1, amount: '1 x 1/4 Chicken Dark' }], steps: [], storage: '', custom: true, macros: { kcal: 700, p: 60, c: 20, f: 40 }, restaurant: { name: 'Viva Chicken', items: [], timesOrdered: 0, signature: 's', created: 0 } };
  const l = { byKey: {}, byId: { 999: { id: 999, name: 'Viva Chicken - 1/4 Chicken Dark', serving: { qty: 1, unit: 'serving' as const }, macros: { kcal: 520, p: 42, c: 2, f: 37 }, tags: [] } } };
  it('only suggested when favorited', () => {
    expect(suggestRecipes([rest], l, 'dinner', { kcal: 900, p: 70 }, [], []).length).toBe(0);
    expect(suggestRecipes([rest], l, 'dinner', { kcal: 900, p: 70 }, [], [], ['rest-x'])[0].r.id).toBe('rest-x');
  });
  it('never adds groceries or prep tasks', () => {
    const plan = { weekStart: '2026-11-30', days: { '2026-12-01': [{ recipeId: 'rest-x', servings: 1, meal: 'dinner' as const }] } };
    expect(buildGrocery(plan, [], [rest], l, []).length).toBe(0);
    expect(buildPrep(plan, [rest]).tasks.length).toBe(0);
  });
});
