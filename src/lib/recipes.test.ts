import { describe, it, expect } from 'vitest';
import { RECIPES } from '../data/recipes';
import { SEED_FOODS, isDisliked, isUltraProcessed, DEFAULT_DISLIKES } from '../data/foods';
import { recipeMacros, suggestRecipes, scaleAmount, buildGrocery, groceryText, type FoodLookup } from './recipes';

const l: FoodLookup = { byKey: Object.fromEntries(SEED_FOODS.map((f, i) => [f.key!, { ...f, id: i + 1 }])), byId: {} };

describe('recipe book', () => {
  it('has 40+ recipes and 15+ breakfasts, all with real ingredients and steps', () => {
    expect(RECIPES.length).toBeGreaterThanOrEqual(40);
    expect(RECIPES.filter((r) => r.tags.includes('Breakfast')).length).toBeGreaterThanOrEqual(15);
    for (const r of RECIPES) {
      expect(r.steps.length).toBeGreaterThan(0);
      for (const i of r.ingredients) expect(l.byKey[i.food], `${r.id}: ${i.food}`).toBeTruthy();
    }
  });
  it('no recipe contains a disliked or ultra-processed food', () => {
    for (const r of RECIPES) {
      expect(isDisliked(r.name, [], DEFAULT_DISLIKES), r.name).toBeNull();
      for (const i of r.ingredients) expect(isUltraProcessed(l.byKey[i.food].name), `${r.id} ${i.food}`).toBeNull();
    }
    expect(SEED_FOODS.some((f) => /eggo|frozen waffle|breakfast burrito/i.test(f.name))).toBe(false);
  });
  it('breakfasts are high-protein', () => {
    for (const r of RECIPES.filter((x) => x.tags.includes('Breakfast') && !x.tags.includes('Snack'))) expect(recipeMacros(r, l).p, r.name).toBeGreaterThanOrEqual(25);
  });
  it('suggests 3 recipes for the meal, protein first', () => {
    const s = suggestRecipes(RECIPES, l, 'breakfast', { kcal: 2400, p: 160 }, DEFAULT_DISLIKES, [], [], '2026-12-01');
    expect(s).toHaveLength(3);
    for (const x of s) expect(x.r.tags).toContain('Breakfast');
    expect(s.some((x) => x.r.id === 'b-steak-eggs')).toBe(false); // weekend only
  });
  it('scales amounts', () => {
    expect(scaleAmount('1 1/4 cups plain Greek yogurt', 2)).toBe('2 1/2 cups plain Greek yogurt');
    expect(scaleAmount('3 large eggs', 0.5)).toBe('1 1/2 large eggs');
    expect(scaleAmount('2 lb lean ground beef', 1)).toBe('2 lb lean ground beef');
  });
  it('builds a grocery list with combined amounts and package sizes', () => {
    const plan = { weekStart: '2026-12-07', days: { '2026-12-07': [{ recipeId: 'l-beef-rice-bowl', servings: 4, meal: 'lunch' as const }], '2026-12-08': [{ recipeId: 'l-beef-burrito-bowl', servings: 4, meal: 'lunch' as const }] } };
    const lines = buildGrocery(plan, [{ weekStart: '2026-12-07', name: 'Paper towels', amount: '1 pack', store: 'Costco', section: 'other' }], RECIPES, l, []);
    const beef = lines.find((x) => x.key === 'ground-beef')!;
    expect(beef.servings).toBe(14); // 8 + 6
    expect(beef.packages).toBe(2);
    const txt = groceryText(lines, 'Groceries - week of Dec 7');
    expect(txt.startsWith('Groceries - week of Dec 7')).toBe(true);
    expect(txt).toContain('PUBLIX'); expect(txt).toContain('COSTCO');
    expect(txt).toContain('- 1 pack Paper towels');
  });
});
