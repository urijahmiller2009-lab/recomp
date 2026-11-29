import { describe, it, expect } from 'vitest';
import { planDay, planMacros, type PlannerInput } from './food';
import { SEED_FOODS, MEAL_TEMPLATES, DEFAULT_DISLIKES } from '../data/foods';
import { addDays } from './dates';

const fk = Object.fromEntries(SEED_FOODS.map((f) => [f.key!, f]));
const inp: PlannerInput = { templates: MEAL_TEMPLATES, fk, ratings: [], dislikes: DEFAULT_DISLIKES, recent: {}, swapOuts: {}, triedIds: new Set() };
const dinner = { kcal: 850, p: 50, c: 70, f: 32 };
const needs = (date: string, kcal = 3100) => ({ date, kcal, p: 175, practice: true, slot: 'school', sushi: false, novelty: false, dinner });

describe('meal planner', () => {
  it('fits each day within ~12% kcal and 160-215 g protein incl. dinner', () => {
    const used = { b: new Set<string>(), l: new Set<string>() };
    for (let i = 0; i < 7; i++) {
      const d = planDay(inp, needs(addDays('2026-11-30', i)), used);
      const m = planMacros(inp, d);
      expect(Math.abs(m.kcal + dinner.kcal - 3100) / 3100).toBeLessThan(0.12);
      expect(m.p + dinner.p).toBeGreaterThanOrEqual(160);
      expect(m.p + dinner.p).toBeLessThanOrEqual(215);
    }
  });
  it('never repeats a breakfast or lunch within 7 days; weekend meals only on weekends', () => {
    const used = { b: new Set<string>(), l: new Set<string>() };
    const days = Array.from({ length: 7 }, (_, i) => planDay(inp, needs(addDays('2026-11-30', i), 2850), used));
    expect(new Set(days.map((d) => d.breakfast.split('*')[0])).size).toBe(7);
    expect(new Set(days.map((d) => d.lunch.split('*')[0])).size).toBe(7);
    for (const d of days.slice(0, 5)) expect(['b-steak-eggs', 'b-eggs-hashbrown']).not.toContain(d.breakfast.split('*')[0]);
  });
  it('never plans a meal rated 1', () => {
    const r = { ...inp, ratings: [{ key: 'l-chicken-rice', name: 'x', date: '2026-11-01', rating: 1, tags: [] }] };
    const used = { b: new Set<string>(), l: new Set<string>() };
    for (let i = 0; i < 7; i++) expect(planDay(r, needs(addDays('2026-11-30', i)), used).lunch).not.toMatch(/^l-chicken-rice/);
  });
});
