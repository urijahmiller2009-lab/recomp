// "Fit to my macros" for dinner: plain math, no AI.
// Protein first: protein dishes are sized to cover the protein still needed. Then the other dishes fill
// the calories that are left, aiming for within 5%. Amounts are rounded to oz / cups / pieces.
// Low-calorie vegetables get a normal portion and are marked "eat freely".
import type { Macros } from '../types';
import { scaleMacros } from './macros';
import type { PUnit } from './parse';
import { macrosFor, unitGrams, type Source } from './dishes';

export type FitKind = 'protein' | 'veg' | 'other';
export interface FitIn {
  name: string;
  src: Source;
  /** a stated amount stays exactly as typed */
  fixed?: { qty: number; unit: PUnit };
}
export interface FitOut { name: string; src: Source; kind: FitKind; qty: number; unit: PUnit; macros: Macros; fixed: boolean; free: boolean }
export interface FitResult { items: FitOut[]; total: Macros; target: Macros; within: boolean; note?: string }

const VEG = /\b(broccoli|green bean|bean sprout|asparagus|spinach|lettuce|salad|greens|kale|zucchini|squash|cucumber|pepper|cauliflower|carrot|brussels|cabbage|mushroom|tomato|celery|onion|snap pea|snow pea|okra|eggplant|arugula|bok choy|collard|radish|cole ?slaw)/i;
const kcalPerG = (s: Source) => { const g = unitGrams(s, s.unit); return g ? s.per.kcal / g : undefined; };

export function classify(s: Source, name: string): FitKind {
  const d = kcalPerG(s);
  const veg = VEG.test(name) || /vegetable/i.test(s.cat ?? '');
  if (veg && (d == null || d < 0.6)) return 'veg';
  if (d != null && d < 0.35) return 'veg';
  if (s.per.kcal > 0 && (s.per.p * 4) / s.per.kcal >= 0.4) return 'protein';
  return 'other';
}

/** The unit people actually measure this in, and how finely to round it. */
export function practicalUnit(s: Source, kind: FitKind): { unit: PUnit; step: number } {
  const u = s.unitG;
  if (s.unit === 'piece' || s.unit === 'slice' || s.unit === 'scoop') return { unit: s.unit, step: 1 };
  if (s.defUnit === 'piece' && kind !== 'protein' && kind !== 'veg') return { unit: 'piece', step: 1 };
  if (kind === 'protein' && u.oz) return { unit: 'oz', step: 0.5 };
  if (u.cup) return { unit: 'cup', step: 0.25 };
  if (u.oz) return { unit: 'oz', step: 0.5 };
  if (s.unit === 'serving') return { unit: 'serving', step: 0.5 };
  return { unit: s.unit, step: s.unit === 'g' ? 10 : 0.25 };
}

const per1 = (s: Source, unit: PUnit) => macrosFor(s, 1, unit).macros;
const add = (a: Macros, b: Macros): Macros => ({ kcal: a.kcal + b.kcal, p: a.p + b.p, c: a.c + b.c, f: a.f + b.f });
const ZERO: Macros = { kcal: 0, p: 0, c: 0, f: 0 };
const roundTo = (x: number, step: number) => Math.round(x / step) * step;

export function fitDinner(items: FitIn[], remaining: Macros, band = 0.05): FitResult {
  const target = { kcal: Math.max(0, remaining.kcal), p: Math.max(0, remaining.p), c: Math.max(0, remaining.c), f: Math.max(0, remaining.f) };
  const rows = items.map((it) => {
    const kind = classify(it.src, it.name);
    const pu = it.fixed ? { unit: it.fixed.unit, step: 0 } : practicalUnit(it.src, kind);
    return { it, kind, unit: pu.unit, step: pu.step, m1: per1(it.src, pu.unit), qty: it.fixed?.qty ?? 0 };
  });
  // vegetables: one normal portion (1 cup, or 3.5 oz / 1 piece when cups don't apply)
  for (const r of rows) if (r.kind === 'veg' && !r.it.fixed) r.qty = r.unit === 'cup' ? 1 : r.unit === 'oz' ? 3.5 : r.unit === 'g' ? 100 : 1;
  const sum = () => rows.reduce((a, r) => add(a, scaleMacros(r.m1, r.qty)), ZERO);

  // protein first
  const prot = rows.filter((r) => r.kind === 'protein' && !r.it.fixed);
  const others = rows.filter((r) => r.kind === 'other' && !r.it.fixed);
  // a few passes, because the sides carry some protein too
  for (let pass = 0; pass < 6; pass++) {
    for (const r of prot) r.qty = 0;
    const base = sum(); // veg, fixed items and sides
    const needP = Math.max(0, target.p - base.p);
    for (const r of prot) r.qty = r.m1.p > 0 ? needP / prot.length / r.m1.p : 0;
    // never let protein alone overshoot the calories
    const pk = prot.reduce((a, r) => a + r.m1.kcal * r.qty, 0);
    for (const r of others) r.qty = 0;
    const roomK = Math.max(0, target.kcal - sum().kcal + pk);
    if (pk > roomK && pk > 0) for (const r of prot) r.qty *= roomK / pk;
    // then fill the calories that are left
    const leftK = Math.max(0, target.kcal - sum().kcal);
    for (const r of others) r.qty = r.m1.kcal > 0 ? leftK / others.length / r.m1.kcal : 0;
  }

  // round to practical units (at least one step of anything listed, if there is room)
  for (const r of [...prot, ...others]) r.qty = Math.max(target.kcal > 0 ? r.step : 0, roundTo(r.qty, r.step));
  for (const r of rows) if (r.kind === 'veg' && !r.it.fixed) r.qty = roundTo(r.qty, r.step) || r.step;

  // nudge into the +-5% calorie band: adjust "other" dishes first, protein only if there are none
  const movable = others.length ? others : prot;
  const lo = target.kcal * (1 - band), hi = target.kcal * (1 + band);
  for (let i = 0; i < 60 && movable.length; i++) {
    const k = sum().kcal;
    if (k >= lo && k <= hi) break;
    const dir = k < lo ? 1 : -1;
    let bestR: (typeof rows)[number] | null = null, bestD = Math.abs(k - target.kcal);
    for (const r of movable) {
      const q = r.qty + dir * r.step;
      if (q < r.step - 1e-9) continue;
      const d = Math.abs(k + dir * r.step * r.m1.kcal - target.kcal);
      if (d < bestD) { bestD = d; bestR = r; }
    }
    if (!bestR) break;
    bestR.qty = +(bestR.qty + dir * bestR.step).toFixed(3);
  }

  const out: FitOut[] = rows.map((r) => ({ name: r.it.name, src: r.it.src, kind: r.kind, qty: +r.qty.toFixed(2), unit: r.unit, macros: scaleMacros(r.m1, r.qty), fixed: !!r.it.fixed, free: r.kind === 'veg' }));
  const total = out.reduce((a, o) => add(a, o.macros), ZERO);
  const within = target.kcal > 0 && total.kcal >= lo && total.kcal <= hi;
  let note: string | undefined;
  if (target.kcal <= 0) note = "You're at your calories for today. Vegetables are still fine.";
  else if (!prot.length && !rows.some((r) => r.kind === 'protein')) note = 'No protein dish listed, so protein will come up short.';
  else if (!within && total.kcal < lo) note = others.length ? undefined : `About ${Math.round(target.kcal - total.kcal)} cal still open. Add a side (rice, potatoes, bread) to fill it.`;
  else if (!within && total.kcal > hi) note = `${Math.round(total.kcal - target.kcal)} cal over even at the smallest portions.`;
  return { items: out, total, target, within, note };
}
