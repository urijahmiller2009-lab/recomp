import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { Food, Meal, Unit, Macros } from '../types';
import { MEAL_LABEL } from '../types';
import { nav } from '../lib/router';
import { Icon } from '../components/Icon';
import { NumInput, Seg, SubHeader } from '../components/ui';
import { askRating } from '../components/RateMeal';
import { useToday, toast, useOnline, act } from '../lib/hooks';
import { scaleMacros, kcalFrom } from '../lib/macros';
import { logFood, fmtServ } from '../lib/food';
import { lookupBarcode } from '../lib/fooddb';
import { isDisliked } from '../data/foods';
import { setUsualSlot } from '../lib/usual';

export function NutritionLabel({ food, servings }: { food: Food; servings: number }) {
  const m = scaleMacros(food.macros, servings || 1);
  return (
    <div className="label-card">
      <div style={{ fontWeight: 800, fontSize: 22, fontFamily: 'Space Grotesk' }}>Nutrition Facts</div>
      <div className="tiny">{fmtServ(servings || 1)} x {food.serving.label ?? `${food.serving.qty} ${food.serving.unit}`}</div>
      <div className="lrow thick"><b>Calories</b><b style={{ fontSize: 20 }}>{Math.round(m.kcal)}</b></div>
      <div className="lrow"><span><b>Total Fat</b> {Math.round(m.f)} g</span></div>
      <div className="lrow"><span><b>Total Carbohydrate</b> {Math.round(m.c)} g</span></div>
      {food.fiber != null && <div className="lrow"><span>&nbsp;&nbsp;Fiber {Math.round(food.fiber * (servings || 1))} g</span></div>}
      {food.sugar != null && <div className="lrow"><span>&nbsp;&nbsp;Sugars {Math.round(food.sugar * (servings || 1))} g</span></div>}
      <div className="lrow"><span><b>Protein</b> {Math.round(m.p)} g</span></div>
      {food.sodium != null && <div className="lrow"><span><b>Sodium</b> {Math.round(food.sodium * (servings || 1))} mg</span></div>}
      <div className="tiny" style={{ marginTop: 4, color: '#555' }}>Approximate values{food.store && food.store !== 'Any' ? ` | ${food.store}` : ''}{food.source === 'usda' ? ' | USDA generic' : food.source === 'off' ? ' | Open Food Facts' : ''}</div>
    </div>
  );
}

export function FoodEditor({ id, barcode }: { id?: number; barcode?: string }) {
  const existing = useLiveQuery(async () => (id ? await db.foods.get(id) : undefined), [id]);
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const [f, setF] = useState<Food>({ name: '', serving: { qty: 1, unit: 'serving', label: '1 serving' }, macros: { kcal: 0, p: 0, c: 0, f: 0 }, tags: [], custom: true, barcode, store: 'Any' });
  useEffect(() => { if (existing) setF(existing); }, [existing]);
  const bad = settings && f.name ? isDisliked(f.name, f.tags, settings.dislikes) : null;
  const setM = (k: keyof Macros, v: number | '') => setF({ ...f, macros: { ...f.macros, [k]: v === '' ? 0 : v } });
  return (
    <div>
      <SubHeader title={id ? 'Edit food' : 'New food'} />
      {barcode && <div className="card small muted">Barcode {barcode}. Enter the macros from the label; it'll work offline next time you scan it.</div>}
      <div className="card col">
        <input className="input" placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        {bad && <div className="small" style={{ color: 'var(--fat)' }}>Contains {bad} (on your dislike list). The planner and coach will never suggest it.</div>}
        <input className="input" placeholder="Brand (optional)" value={f.brand ?? ''} onChange={(e) => setF({ ...f, brand: e.target.value })} />
        <div className="grid3">
          <label className="field">Amount<NumInput value={f.serving.qty} onChange={(v) => setF({ ...f, serving: { ...f.serving, qty: v === '' ? 1 : v } })} /></label>
          <label className="field">Unit<select className="input" value={f.serving.unit} onChange={(e) => setF({ ...f, serving: { ...f.serving, unit: e.target.value as Unit } })}>{(['serving', 'g', 'oz', 'cup', 'piece', 'tbsp', 'slice', 'ml', 'fl oz'] as Unit[]).map((u) => <option key={u}>{u}</option>)}</select></label>
          <label className="field">Grams<NumInput value={f.serving.grams ?? ''} onChange={(v) => setF({ ...f, serving: { ...f.serving, grams: v === '' ? undefined : v } })} /></label>
        </div>
        <input className="input" placeholder='Serving label (e.g. "1 cup (227 g)")' value={f.serving.label ?? ''} onChange={(e) => setF({ ...f, serving: { ...f.serving, label: e.target.value } })} />
        <div className="grid4">
          <label className="field">Protein<NumInput value={f.macros.p} onChange={(v) => setM('p', v)} /></label>
          <label className="field">Carbs<NumInput value={f.macros.c} onChange={(v) => setM('c', v)} /></label>
          <label className="field">Fat<NumInput value={f.macros.f} onChange={(v) => setM('f', v)} /></label>
          <label className="field">kcal<NumInput value={f.macros.kcal} onChange={(v) => setM('kcal', v)} /></label>
        </div>
        <button className="btn sm" onClick={() => setF({ ...f, macros: { ...f.macros, kcal: kcalFrom(f.macros.p, f.macros.c, f.macros.f) } })}>Compute calories from macros</button>
        <div className="grid2">
          <label className="field">Store<select className="input" value={f.store ?? 'Any'} onChange={(e) => setF({ ...f, store: e.target.value as Food['store'] })}><option>Any</option><option>Publix</option><option>Costco</option></select></label>
          <label className="field">Section<select className="input" value={f.section ?? 'pantry'} onChange={(e) => setF({ ...f, section: e.target.value as Food['section'] })}>{['meat', 'dairy', 'produce', 'bread', 'frozen', 'pantry', 'snacks', 'drinks'].map((s) => <option key={s}>{s}</option>)}</select></label>
        </div>
        <label className="field">Ingredients (from the label)<textarea className="input" value={f.ingredients ?? ''} onChange={(e) => setF({ ...f, ingredients: e.target.value })} /></label>
        <label className="field">Allergens<input className="input" value={f.allergens ?? ''} onChange={(e) => setF({ ...f, allergens: e.target.value })} /></label>
        <label className="field">Ingredient tags (comma separated)<input className="input" value={f.tags.join(', ')} onChange={(e) => setF({ ...f, tags: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} /></label>
        <button className="btn primary" disabled={!f.name} onClick={async () => { const nid = await db.foods.put(f); toast('Saved'); if (!id) nav(`/food/add?meal=snack`, true); else history.back(); void nid; }}>Save food</button>
        {id && <button className="btn ghost danger" onClick={async () => { history.back(); await act('Food deleted', () => db.foods.delete(id)); }}>Delete food</button>}
      </div>
    </div>
  );
}

export function MyFoods() {
  const foods = useLiveQuery(() => db.foods.toArray(), []) ?? [];
  const [q, setQ] = useState('');
  const [store, setStore] = useState<'all' | 'Publix' | 'Costco' | 'mine'>('all');
  const xs = foods.filter((f) => (store === 'all' || (store === 'mine' ? f.custom || f.barcode : f.store === store)) && f.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div>
      <SubHeader title="My foods" right={<button className="btn sm" onClick={() => nav('/food/food/new')}><Icon name="plus" size={16} />New</button>} />
      <Seg value={store} onChange={setStore} options={[{ v: 'all', label: 'All' }, { v: 'Publix', label: 'Publix' }, { v: 'Costco', label: 'Costco' }, { v: 'mine', label: 'Mine' }]} />
      <input className="input mt" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="card list mt">{xs.map((f) => <button key={f.id} className="li" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left' }} onClick={() => nav(`/food/food/${f.id}`)}><div className="grow"><div>{f.name}</div><div className="tiny muted">{f.serving.label} | {f.store}</div></div><span className="tiny muted">{Math.round(f.macros.kcal)} kcal | {f.macros.p} P</span></button>)}</div>
    </div>
  );
}

export function ScanScreen({ meal, date, usual }: { meal: Meal; date?: string; usual?: number }) {
  const today = useToday();
  const d = date ?? today;
  const video = useRef<HTMLVideoElement>(null);
  const online = useOnline();
  const [code, setCode] = useState<string | null>(null);
  const [status, setStatus] = useState('Point the camera at a barcode or QR code');
  const [found, setFound] = useState<Food | null>(null);
  const [manual, setManual] = useState('');
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  useEffect(() => {
    let controls: { stop: () => void } | null = null; let cancelled = false;
    (async () => {
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser');
        const reader = new BrowserMultiFormatReader();
        controls = await reader.decodeFromVideoDevice(undefined, video.current!, (res) => { if (res && !cancelled) { cancelled = true; controls?.stop(); handle(res.getText()); } });
      } catch (e: any) { setStatus(`Camera unavailable (${e?.name ?? 'error'}). Type the barcode number below.`); }
    })();
    return () => { cancelled = true; controls?.stop(); };
  }, []);
  const handle = async (c: string) => {
    setCode(c);
    const local = await db.foods.where('barcode').equals(c).first();
    if (local) { setFound(local); setStatus('Found in your foods'); return; }
    if (!navigator.onLine) { setStatus('Offline and not in your foods. Saved the barcode - enter macros from the label.'); nav(`/food/food/new?barcode=${encodeURIComponent(c)}`, true); return; }
    setStatus('Looking up Open Food Facts...');
    try {
      const f = await lookupBarcode(c);
      if (f) { setFound(f); setStatus('Confirm the serving size and macros, then save.'); }
      else { setStatus('Not found. Enter it manually.'); nav(`/food/food/new?barcode=${encodeURIComponent(c)}`, true); }
    } catch { setStatus('Lookup failed. Enter it manually.'); nav(`/food/food/new?barcode=${encodeURIComponent(c)}`, true); }
  };
  const bad = found && settings ? isDisliked(`${found.name} ${found.tags.join(' ')}`, [], settings.dislikes) : null;
  return (
    <div>
      <SubHeader title="Scan" />
      {!found && <div className="scanner"><video ref={video} playsInline muted /></div>}
      <div className="small muted mt center">{status}{!online && ' (offline)'}</div>
      {!found && <div className="row mt"><input className="input" inputMode="numeric" placeholder="Or type the barcode" value={manual} onChange={(e) => setManual(e.target.value)} /><button className="btn" disabled={!manual} onClick={() => handle(manual.trim())}>Look up</button></div>}
      {found && (
        <div className="card col">
          {bad && <div className="small" style={{ color: 'var(--fat)' }}>Contains {bad} (dislike list).</div>}
          <input className="input" value={found.name} onChange={(e) => setFound({ ...found, name: e.target.value })} />
          <div className="grid2">
            <label className="field">Serving label<input className="input" value={found.serving.label ?? ''} onChange={(e) => setFound({ ...found, serving: { ...found.serving, label: e.target.value } })} /></label>
            <label className="field">Serving grams<NumInput value={found.serving.grams ?? ''} onChange={(v) => setFound({ ...found, serving: { ...found.serving, grams: v === '' ? undefined : v } })} /></label>
          </div>
          <div className="grid4">
            {(['p', 'c', 'f', 'kcal'] as const).map((k) => <label key={k} className="field">{k === 'kcal' ? 'kcal' : k.toUpperCase()}<NumInput value={found.macros[k]} onChange={(v) => setFound({ ...found, macros: { ...found.macros, [k]: v === '' ? 0 : v } })} /></label>)}
          </div>
          <div className="tiny muted">Barcode {code}</div>
          {usual != null && <button className="btn primary" onClick={async () => { const fid = found.id ?? (await db.foods.add(found)); await setUsualSlot(usual, fid); toast('Saved to My usual breakfast'); history.back(); }}>Use for my usual breakfast</button>}
          <button className="btn primary" onClick={async () => { const fid = found.id ?? (await db.foods.add(found)); const f = { ...found, id: fid }; await logFood(d, meal, f, 1); toast(`Saved and logged to ${MEAL_LABEL[meal]}`); askRating({ key: `food:${fid}`, name: f.name, date: d }); nav(`/food?date=${d}`, true); }}>Save + log 1 serving</button>
          <button className="btn" onClick={async () => { if (!found.id) await db.foods.add(found); toast('Saved to my foods'); history.back(); }}>Just save</button>
        </div>
      )}
    </div>
  );
}
