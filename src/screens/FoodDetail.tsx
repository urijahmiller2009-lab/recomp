// Food detail sheet: amount (servings / g / oz), macros, Add to meal. Used by search, restaurants and the scanner.
import { useEffect, useRef, useState } from 'react';
import { db } from '../db';
import type { Food, Meal, UsdaFood } from '../types';
import { MEAL_LABEL } from '../types';
import { Icon } from '../components/Icon';
import { NumInput, Seg, Sheet } from '../components/ui';
import { act } from '../lib/hooks';
import { scaleMacros } from '../lib/macros';
import { logFood } from '../lib/food';
import { usdaToFood } from '../lib/fooddb';
import { lastServings } from '../lib/defaults';
import { NutritionLabel } from './FoodExtra';

const UNIT_G: Record<string, number> = { g: 1, oz: 28.35 };
/** How many cups one unit is, for foods measured by volume (so they can be logged in cups). */
const UNIT_CUPS: Record<string, number> = { cup: 1, tbsp: 1 / 16, 'fl oz': 1 / 8, ml: 1 / 236.6 };
export function FoodDetailSheet({ food, usda, meal, date, onClose, onLogged }: { food: Food | null; usda?: UsdaFood; meal: Meal; date: string; onClose: () => void; onLogged: () => void }) {
  const [amt, setAmt] = useState<number | ''>(1);
  const [mode, setMode] = useState<'serv' | 'g' | 'oz' | 'cup'>('serv');
  const [portion, setPortion] = useState(0);
  const key = food ? `${food.id ?? ''}${food.key ?? ''}${food.name}${food.barcode ?? ''}` : '';
  const ref = useRef(key); ref.current = key;
  useEffect(() => {
    setAmt(1); setMode('serv'); setPortion(0);
    (async () => {
      const id = food?.id ?? (food?.key ? (await db.foods.where('key').equals(food.key).first())?.id : undefined);
      if (id != null) { const xs = await db.diary.where('foodId').equals(id).toArray(); if (ref.current === key) setAmt(lastServings(xs, id)); }
    })();
  }, [key]);
  if (!food) return null;
  const f = usda ? usdaToFood(usda, usda.portions[portion] ?? ['100 g', 100]) : food;
  const g = f.serving.grams ?? (UNIT_G[f.serving.unit] ? f.serving.qty * UNIT_G[f.serving.unit] : undefined);
  const cupsPer = UNIT_CUPS[f.serving.unit] ? f.serving.qty * UNIT_CUPS[f.serving.unit] : undefined; // cups in one serving
  const servings = mode === 'serv' ? +amt || 0 : mode === 'cup' ? (cupsPer ? (+amt || 0) / cupsPer : 0) : g ? ((+amt || 0) * (mode === 'oz' ? 28.35 : 1)) / g : 0;
  const m = scaleMacros(f.macros, servings);
  const step = mode === 'g' ? 10 : mode === 'cup' ? 0.25 : 0.5;
  return (
    <Sheet open onClose={onClose} title={f.name}>
      {f.brand && <div className="small muted mb">{f.brand}</div>}
      <div className="eq num mb" style={{ justifyContent: 'space-around' }}>
        <div><b>{Math.round(m.kcal)}</b><span>cal</span></div><div><b style={{ color: 'var(--protein)' }}>{Math.round(m.p)}</b><span>protein</span></div><div><b style={{ color: 'var(--carbs)' }}>{Math.round(m.c)}</b><span>carbs</span></div><div><b style={{ color: 'var(--fat)' }}>{Math.round(m.f)}</b><span>fat</span></div>
      </div>
      {usda && usda.portions.length > 1 && <select className="input mb" value={portion} onChange={(e) => setPortion(+e.target.value)}>{usda.portions.map((p, i) => <option key={i} value={i}>{p[0]} ({Math.round(p[1])} g)</option>)}<option value={usda.portions.length}>100 g</option></select>}
      <div className="row">
        <button className="icon-btn" onClick={() => setAmt(Math.max(0, +((+amt || 0) - step).toFixed(2)))} aria-label="Less"><Icon name="minus" /></button>
        <NumInput value={amt} onChange={setAmt} className="center" aria-label="Amount" />
        <button className="icon-btn" onClick={() => setAmt(+((+amt || 0) + step).toFixed(2))} aria-label="More"><Icon name="plus" /></button>
        {g || cupsPer ? <Seg value={mode} onChange={(v) => { setMode(v); setAmt(v === 'serv' ? 1 : v === 'cup' ? Math.round((cupsPer ?? 1) * 100) / 100 : v === 'g' ? Math.round(g ?? 0) : Math.round(((g ?? 0) / 28.35) * 10) / 10); }}
          options={[{ v: 'serv', label: 'serv' }, ...(cupsPer ? [{ v: 'cup' as const, label: 'cups' }] : []), ...(g ? [{ v: 'g' as const, label: 'g' }, { v: 'oz' as const, label: 'oz' }] : [])]} /> : null}
      </div>
      <div className="small muted mt">1 serving = {f.serving.label ?? `${f.serving.qty} ${f.serving.unit}`}</div>
      {f.ingredients && <div className="small muted mt">{f.ingredients}</div>}
      <button className="btn primary block mt" disabled={!servings} onClick={async () => {
        let id = f.id ?? (f.key ? (await db.foods.where('key').equals(f.key).first())?.id : undefined);
        if (id == null) id = await db.foods.add({ ...f });
        await act(`Logged ${f.name}`, () => logFood(date, meal, { ...f, id }, servings)); onLogged();
      }}>Add to {MEAL_LABEL[meal]}</button>
      <details className="mt"><summary className="small muted">Nutrition label</summary><NutritionLabel food={f} servings={servings} /></details>
    </Sheet>
  );
}
