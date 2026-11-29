import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { Food, Meal, DiaryEntry, Unit, Macros } from '../types';
import { MEALS, MEAL_LABEL } from '../types';
import type { Route } from '../lib/router';
import { nav } from '../lib/router';
import { Icon } from '../components/Icon';
import { NumInput, Seg, Sheet, SubHeader, Empty, Bar } from '../components/ui';
import { askRating } from '../components/RateMeal';
import { useToday, useCtx, usePlans, useEngine, targetsFor, toast, useOnline } from '../lib/hooks';
import { addDays, fmtLong, fmtShort } from '../lib/dates';
import { sumMacros, scaleMacros, kcalFrom } from '../lib/macros';
import { logFood, quickAdd, fmtServ } from '../lib/food';
import { isDisliked } from '../data/foods';
import { PlannerScreen, GroceryScreen, PrepScreen, SushiScreen, LikesScreen, ReportsScreen, PantryScreen } from './FoodPlan';

export function FoodRouter({ route }: { route: Route }) {
  const p = route.parts, q = route.q;
  switch (p[1]) {
    case 'add': return <AddFood meal={(q.get('meal') as Meal) ?? 'snack'} date={q.get('date') ?? undefined} tab={q.get('tab') ?? undefined} />;
    case 'food': return <FoodEditor id={p[2] === 'new' ? undefined : +p[2]} barcode={q.get('barcode') ?? undefined} />;
    case 'scan': return <ScanScreen meal={(q.get('meal') as Meal) ?? 'snack'} date={q.get('date') ?? undefined} />;
    case 'recipes': return <RecipesScreen />;
    case 'recipe': return <RecipeBuilder id={p[2] === 'new' ? undefined : +p[2]} />;
    case 'myfoods': return <MyFoods />;
    case 'plan': return <PlannerScreen week={q.get('week') ?? 'this'} />;
    case 'grocery': return <GroceryScreen week={q.get('week') ?? 'this'} />;
    case 'prep': return <PrepScreen week={q.get('week') ?? 'this'} />;
    case 'sushi': return <SushiScreen />;
    case 'likes': return <LikesScreen />;
    case 'reports': return <ReportsScreen />;
    case 'pantry': return <PantryScreen />;
    default: return <Diary date={q.get('date') ?? undefined} />;
  }
}

// ---------------- diary ----------------
function Diary({ date }: { date?: string }) {
  const today = useToday();
  const [d, setD] = useState(date ?? today);
  useEffect(() => { if (date) setD(date); }, [date]);
  const ctx = useCtx(today);
  const plans = usePlans(ctx, [d]);
  const engine = useEngine(today);
  const entries = useLiveQuery(() => db.diary.where('date').equals(d).toArray(), [d]) ?? [];
  const water = useLiveQuery(() => db.water.get(d), [d]);
  const [edit, setEdit] = useState<DiaryEntry | null>(null);
  const [copyOpen, setCopyOpen] = useState<Meal | null>(null);
  const touch = useRef<number | null>(null);
  if (!ctx || !plans) return null;
  const t = targetsFor(ctx.settings, plans[d], engine);
  const eaten = sumMacros(entries);
  const logged = entries.length > 0;
  const cols: [string, number, number, string][] = [['Calories', t.kcal, eaten.kcal, 'var(--text)'], ['Protein', t.p, eaten.p, 'var(--protein)'], ['Carbs', t.c, eaten.c, 'var(--carbs)'], ['Fat', t.f, eaten.f, 'var(--fat)']];
  const go = (n: number) => setD(addDays(d, n));
  return (
    <div onTouchStart={(e) => (touch.current = e.touches[0].clientX)} onTouchEnd={(e) => { if (touch.current == null) return; const dx = e.changedTouches[0].clientX - touch.current; if (Math.abs(dx) > 70) go(dx < 0 ? 1 : -1); touch.current = null; }}>
      <div className="header">
        <button className="icon-btn plain" onClick={() => go(-1)}><Icon name="left" /></button>
        <button className="center" style={{ background: 'none', border: 0 }} onClick={() => setD(today)}><div className="b">{d === today ? 'Today' : fmtLong(d)}</div><div className="tiny muted">{plans[d].tier === 'practice' ? 'Practice-day macros' : 'Maintenance - 250'}</div></button>
        <button className="icon-btn plain" onClick={() => go(1)}><Icon name="right" /></button>
      </div>
      <div className="pill-nav">
        <button className="chip" onClick={() => nav('/food/plan')}><Icon name="cal" size={14} />Meal plan</button>
        <button className="chip" onClick={() => nav('/food/grocery')}><Icon name="cart" size={14} />Grocery</button>
        <button className="chip" onClick={() => nav('/food/prep')}><Icon name="bowl" size={14} />Prep</button>
        <button className="chip" onClick={() => nav('/food/sushi')}>Sushi mode</button>
        <button className="chip" onClick={() => nav('/food/recipes')}>Recipes</button>
        <button className="chip" onClick={() => nav('/food/myfoods')}>My foods</button>
        <button className="chip" onClick={() => nav('/food/reports')}><Icon name="chart" size={14} />Reports</button>
        <button className="chip" onClick={() => nav('/food/likes')}><Icon name="heart" size={14} />What I like</button>
      </div>
      <div className="card">
        <div className="grid4 center">
          {cols.map(([l, g, e, c]) => (
            <div key={l}><div className="tiny muted">{l}</div><div className="b num" style={{ color: c, fontSize: l === 'Protein' ? 20 : 16 }}>{logged ? Math.round(g - e) : '--'}</div><div className="tiny muted num">{Math.round(g)} - {Math.round(e)}</div></div>
          ))}
        </div>
        <div className="tiny muted center mt">Goal - Food = Remaining{!logged && ' | Not logged'}</div>
        <div className="mt"><Bar value={eaten.p} goal={t.p} color="var(--protein)" /></div>
        <div className="tiny muted mt center">Protein {Math.round(eaten.p)} / {t.p} g (aim 160-185)</div>
      </div>
      {MEALS.map((m) => {
        const xs = entries.filter((e) => e.meal === m);
        const mm = sumMacros(xs);
        return (
          <div key={m} className="card">
            <div className="card-h"><h3>{MEAL_LABEL[m]}</h3><span className="small muted num">{xs.length ? `${Math.round(mm.kcal)} kcal | ${Math.round(mm.p)} P` : ''}</span></div>
            <div className="list">
              {xs.map((e) => (
                <button key={e.id} className="li" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left' }} onClick={() => setEdit(e)}>
                  <div className="grow" style={{ minWidth: 0 }}><div className="ellip">{e.name}</div><div className="tiny muted">{e.quick ? 'Quick add' : `${fmtServ(e.servings)} serving${e.servings === 1 ? '' : 's'}`}</div></div>
                  <div className="tiny muted num right">{Math.round(e.macros.kcal)} kcal<br />{Math.round(e.macros.p)}P {Math.round(e.macros.c)}C {Math.round(e.macros.f)}F</div>
                </button>
              ))}
            </div>
            <div className="row mt" style={{ gap: 6 }}>
              <button className="btn sm primary" onClick={() => nav(`/food/add?meal=${m}&date=${d}`)}><Icon name="plus" size={16} />Add food</button>
              <button className="btn sm ghost" onClick={() => setCopyOpen(m)}><Icon name="copy" size={16} />Copy</button>
              {m === 'dinner' && <button className="btn sm ghost" onClick={() => nav(`/food/add?meal=dinner&date=${d}&tab=quick`)}>Mom's dinner</button>}
            </div>
          </div>
        );
      })}
      <div className="card row between">
        <div className="row"><Icon name="water" /><span className="num">{water?.oz ?? 0} / {t.water} oz</span></div>
        <div className="row" style={{ gap: 6 }}><button className="btn sm" onClick={() => db.water.put({ date: d, oz: Math.max(0, (water?.oz ?? 0) - 16) })}>-16</button><button className="btn sm primary" onClick={() => db.water.put({ date: d, oz: (water?.oz ?? 0) + 16 })}>+16 oz</button></div>
      </div>
      <EntrySheet entry={edit} onClose={() => setEdit(null)} />
      <CopySheet meal={copyOpen} date={d} onClose={() => setCopyOpen(null)} />
    </div>
  );
}

function EntrySheet({ entry, onClose }: { entry: DiaryEntry | null; onClose: () => void }) {
  const [serv, setServ] = useState<number | ''>(1);
  const [meal, setMeal] = useState<Meal>('snack');
  useEffect(() => { if (entry) { setServ(entry.servings); setMeal(entry.meal); } }, [entry]);
  if (!entry) return null;
  const per = scaleMacros(entry.macros, 1 / (entry.servings || 1));
  return (
    <Sheet open onClose={onClose} title={entry.name}>
      <div className="col">
        {!entry.quick && <label className="field">Servings<NumInput value={serv} onChange={setServ} /></label>}
        <select className="input" value={meal} onChange={(e) => setMeal(e.target.value as Meal)}>{MEALS.map((m) => <option key={m} value={m}>{MEAL_LABEL[m]}</option>)}</select>
        <div className="small muted num">{Math.round(per.kcal * (+serv || 0))} kcal | {Math.round(per.p * (+serv || 0))} P | {Math.round(per.c * (+serv || 0))} C | {Math.round(per.f * (+serv || 0))} F</div>
        <button className="btn primary" onClick={async () => { await db.diary.update(entry.id!, { servings: +serv || entry.servings, meal, macros: entry.quick ? entry.macros : scaleMacros(per, +serv || entry.servings) }); onClose(); }}>Save</button>
        <button className="btn" onClick={() => { askRating({ key: entry.templateId ?? `food:${entry.foodId ?? entry.name}`, name: entry.name, date: entry.date }); onClose(); }}>Rate</button>
        <button className="btn ghost danger" onClick={async () => { await db.diary.delete(entry.id!); onClose(); }}><Icon name="trash" size={18} />Delete</button>
      </div>
    </Sheet>
  );
}

function CopySheet({ meal, date, onClose }: { meal: Meal | null; date: string; onClose: () => void }) {
  const [from, setFrom] = useState(addDays(date, -1));
  const [fromMeal, setFromMeal] = useState<Meal>('breakfast');
  useEffect(() => { setFrom(addDays(date, -1)); if (meal) setFromMeal(meal); }, [meal, date]);
  const src = useLiveQuery(() => (meal ? db.diary.where('[date+meal]').equals([from, fromMeal]).toArray() : Promise.resolve([] as DiaryEntry[])), [from, fromMeal, meal]) ?? [];
  if (!meal) return null;
  return (
    <Sheet open onClose={onClose} title={`Copy into ${MEAL_LABEL[meal]}`}>
      <div className="col">
        <div className="grid2"><label className="field">From date<input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="field">Meal<select className="input" value={fromMeal} onChange={(e) => setFromMeal(e.target.value as Meal)}>{MEALS.map((m) => <option key={m} value={m}>{MEAL_LABEL[m]}</option>)}</select></label></div>
        <div className="small muted">{src.length ? src.map((e) => e.name).join(', ') : 'Nothing logged there.'}</div>
        <button className="btn primary" disabled={!src.length} onClick={async () => { await db.diary.bulkAdd(src.map(({ id, ...e }) => ({ ...e, date, meal, ts: Date.now() }))); toast(`Copied ${src.length} item${src.length > 1 ? 's' : ''}`); onClose(); }}>Copy {src.length} item{src.length === 1 ? '' : 's'}</button>
        <button className="btn" onClick={() => setFrom(addDays(date, -1))}>Yesterday</button>
      </div>
    </Sheet>
  );
}

// ---------------- add food ----------------
type AddTab = 'search' | 'recent' | 'frequent' | 'mine' | 'meals' | 'quick';
function AddFood({ meal: meal0, date, tab: tab0 }: { meal: Meal; date?: string; tab?: string }) {
  const today = useToday();
  const d = date ?? today;
  const [meal, setMeal] = useState<Meal>(meal0);
  const [tab, setTab] = useState<AddTab>((tab0 as AddTab) ?? 'search');
  const [q, setQ] = useState('');
  const foods = useLiveQuery(() => db.foods.toArray(), []) ?? [];
  const recentEntries = useLiveQuery(() => db.diary.orderBy('id').reverse().limit(400).toArray(), []) ?? [];
  const savedMeals = useLiveQuery(() => db.savedMeals.toArray(), []) ?? [];
  const [sel, setSel] = useState<Food | null>(null);
  const [qa, setQa] = useState({ name: '', p: '' as number | '', c: '' as number | '', f: '' as number | '' });
  const [saveMealOpen, setSaveMealOpen] = useState(false);
  const byId = useMemo(() => Object.fromEntries(foods.map((f) => [f.id!, f])), [foods]);
  const recent = useMemo(() => { const seen = new Set<number>(); const out: Food[] = []; for (const e of recentEntries) if (e.foodId && !seen.has(e.foodId) && byId[e.foodId]) { seen.add(e.foodId); out.push(byId[e.foodId]); } return out.slice(0, 40); }, [recentEntries, byId]);
  const frequent = useMemo(() => { const c: Record<number, number> = {}; for (const e of recentEntries) if (e.foodId) c[e.foodId] = (c[e.foodId] ?? 0) + 1; return Object.entries(c).sort((a, b) => b[1] - a[1]).map(([id]) => byId[+id]).filter(Boolean).slice(0, 40); }, [recentEntries, byId]);
  const ql = q.toLowerCase();
  const filter = (xs: Food[]) => (q ? xs.filter((f) => `${f.name} ${f.brand ?? ''} ${f.store ?? ''}`.toLowerCase().includes(ql)) : xs);
  const list = tab === 'search' ? filter(foods).sort((a, b) => a.name.localeCompare(b.name)) : tab === 'recent' ? filter(recent) : tab === 'frequent' ? filter(frequent) : tab === 'mine' ? filter(foods.filter((f) => f.custom || f.recipe || f.barcode || f.favorite)) : [];
  return (
    <div>
      <SubHeader title={`Add to ${MEAL_LABEL[meal]}`} right={<button className="icon-btn" onClick={() => nav(`/food/scan?meal=${meal}&date=${d}`)} aria-label="Scan barcode"><Icon name="scan" /></button>} />
      <div className="row mb" style={{ gap: 6 }}>
        <select className="input" value={meal} onChange={(e) => setMeal(e.target.value as Meal)} style={{ flex: 1 }}>{MEALS.map((m) => <option key={m} value={m}>{MEAL_LABEL[m]}</option>)}</select>
        <span className="small muted">{fmtShort(d)}</span>
      </div>
      <div className="pill-nav">
        {([['search', 'All foods'], ['recent', 'Recent'], ['frequent', 'Frequent'], ['mine', 'My foods'], ['meals', 'Saved meals'], ['quick', 'Quick add']] as [AddTab, string][]).map(([v, l]) => <button key={v} className={`chip ${tab === v ? 'on' : ''}`} onClick={() => setTab(v)}>{l}</button>)}
      </div>
      {tab !== 'quick' && tab !== 'meals' && (
        <>
          <div className="row mb"><input className="input" placeholder="Search foods" value={q} onChange={(e) => setQ(e.target.value)} /><button className="icon-btn" onClick={() => nav('/food/food/new')} aria-label="New food"><Icon name="plus" /></button></div>
          <div className="card list">
            {list.map((f) => (
              <button key={f.id} className="li" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left' }} onClick={() => setSel(f)}>
                <div className="grow" style={{ minWidth: 0 }}><div className="ellip">{f.name}</div><div className="tiny muted ellip">{f.serving.label ?? `${f.serving.qty} ${f.serving.unit}`}{f.store && f.store !== 'Any' ? ` | ${f.store}` : ''}{f.recipe ? ' | recipe' : ''}</div></div>
                <div className="tiny muted num right">{Math.round(f.macros.kcal)} kcal<br />{Math.round(f.macros.p)} g P</div>
              </button>
            ))}
            {!list.length && <Empty>{tab === 'search' ? 'No match. Tap + to create it, or scan the barcode.' : 'Nothing here yet.'}</Empty>}
          </div>
        </>
      )}
      {tab === 'meals' && (
        <div className="card list">
          {savedMeals.map((m) => {
            const mac = m.items.reduce((a, it) => { const f = byId[it.foodId]; return f ? { kcal: a.kcal + f.macros.kcal * it.servings, p: a.p + f.macros.p * it.servings } : a; }, { kcal: 0, p: 0 });
            return <div key={m.id} className="li"><div className="grow"><div className="b">{m.name}</div><div className="tiny muted">{Math.round(mac.kcal)} kcal | {Math.round(mac.p)} P</div></div>
              <button className="btn sm primary" onClick={async () => { for (const it of m.items) if (byId[it.foodId]) await logFood(d, meal, byId[it.foodId], it.servings); toast('Logged'); askRating({ key: `meal:${m.id}`, name: m.name, date: d }); history.back(); }}>Log</button>
              <button className="icon-btn plain" onClick={() => db.savedMeals.delete(m.id!)}><Icon name="trash" size={18} /></button></div>;
          })}
          {!savedMeals.length && <Empty>No saved meals. Log foods into a meal, then save them as one.</Empty>}
          <button className="btn sm mt" onClick={() => setSaveMealOpen(true)}>Save today's {MEAL_LABEL[meal]} as a meal</button>
        </div>
      )}
      {tab === 'quick' && (
        <div className="card col">
          <div className="small muted">{meal === 'dinner' ? "Mom's dinner: estimate protein, carbs and fat. Calories are computed (4/4/9)." : 'Enter macros; calories are computed (4/4/9).'}</div>
          <input className="input" placeholder={meal === 'dinner' ? "Mom's dinner" : 'Name (optional)'} value={qa.name} onChange={(e) => setQa({ ...qa, name: e.target.value })} />
          <div className="grid3">
            <label className="field">Protein g<NumInput value={qa.p} onChange={(v) => setQa({ ...qa, p: v })} /></label>
            <label className="field">Carbs g<NumInput value={qa.c} onChange={(v) => setQa({ ...qa, c: v })} /></label>
            <label className="field">Fat g<NumInput value={qa.f} onChange={(v) => setQa({ ...qa, f: v })} /></label>
          </div>
          <div className="b center">{kcalFrom(+qa.p || 0, +qa.c || 0, +qa.f || 0)} kcal</div>
          {meal === 'dinner' && <div className="row wrap" style={{ gap: 6 }}>{[['Light', 40, 50, 20], ['Typical', 50, 70, 30], ['Big', 60, 100, 35]].map(([l, p, c, f]) => <button key={l} className="chip" onClick={() => setQa({ ...qa, p: +p, c: +c, f: +f })}>{l}: {p}P {c}C {f}F</button>)}</div>}
          <button className="btn primary" disabled={!(+qa.p || +qa.c || +qa.f)} onClick={async () => { const name = qa.name || (meal === 'dinner' ? "Mom's dinner" : 'Quick add'); await quickAdd(d, meal, name, +qa.p || 0, +qa.c || 0, +qa.f || 0); toast('Logged'); askRating({ key: `quick:${name.toLowerCase()}`, name, date: d }); history.back(); }}>Log</button>
        </div>
      )}
      <FoodDetailSheet food={sel} meal={meal} date={d} onClose={() => setSel(null)} onLogged={() => { setSel(null); history.back(); }} />
      <SaveMealSheet open={saveMealOpen} date={d} meal={meal} onClose={() => setSaveMealOpen(false)} />
    </div>
  );
}

function SaveMealSheet({ open, date, meal, onClose }: { open: boolean; date: string; meal: Meal; onClose: () => void }) {
  const [name, setName] = useState('');
  const xs = useLiveQuery(() => db.diary.where('[date+meal]').equals([date, meal]).toArray(), [date, meal]) ?? [];
  if (!open) return null;
  const items = xs.filter((e) => e.foodId).map((e) => ({ foodId: e.foodId!, servings: e.servings }));
  return (
    <Sheet open onClose={onClose} title="Save as meal">
      <div className="col"><div className="small muted">{items.length} foods from {MEAL_LABEL[meal]} on {fmtShort(date)}</div>
        <input className="input" placeholder="Meal name" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn primary" disabled={!name || !items.length} onClick={async () => { await db.savedMeals.add({ name, items }); toast('Meal saved'); onClose(); }}>Save</button></div>
    </Sheet>
  );
}

const UNIT_G: Partial<Record<Unit, number>> = { g: 1, oz: 28.35 };
export function FoodDetailSheet({ food, meal, date, onClose, onLogged }: { food: Food | null; meal: Meal; date: string; onClose: () => void; onLogged: () => void }) {
  const [amt, setAmt] = useState<number | ''>(1);
  const [mode, setMode] = useState<'serv' | 'g' | 'oz'>('serv');
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  useEffect(() => { setAmt(1); setMode('serv'); }, [food?.id]);
  if (!food) return null;
  const g = food.serving.grams ?? (UNIT_G[food.serving.unit] ? food.serving.qty * UNIT_G[food.serving.unit]! : undefined);
  const servings = mode === 'serv' ? +amt || 0 : g ? ((+amt || 0) * (mode === 'oz' ? 28.35 : 1)) / g : 0;
  const m = scaleMacros(food.macros, servings);
  const bad = settings ? isDisliked(food.name, food.tags, settings.dislikes) : null;
  return (
    <Sheet open onClose={onClose} title={food.name}>
      {bad && <div className="card warn small">Heads up: this contains {bad}, which is on your dislike list.</div>}
      <NutritionLabel food={food} servings={servings} />
      <div className="row mt">
        <NumInput value={amt} onChange={setAmt} />
        {g ? <Seg value={mode} onChange={(v) => { setMode(v); setAmt(v === 'serv' ? 1 : v === 'g' ? Math.round(g) : Math.round((g / 28.35) * 10) / 10); }} options={[{ v: 'serv', label: 'servings' }, { v: 'g', label: 'g' }, { v: 'oz', label: 'oz' }]} /> : <span className="muted small">servings</span>}
      </div>
      <div className="small muted mt">1 serving = {food.serving.label ?? `${food.serving.qty} ${food.serving.unit}`}{g ? ` (${Math.round(g)} g)` : ''}</div>
      <div className="b mt num">{Math.round(m.kcal)} kcal | {Math.round(m.p)} P | {Math.round(m.c)} C | {Math.round(m.f)} F</div>
      <div className="row mt"><button className="btn ghost" onClick={() => nav(`/food/food/${food.id}`)}><Icon name="edit" size={18} /></button><button className="btn ghost" onClick={() => db.foods.update(food.id!, { favorite: !food.favorite })}><Icon name="star" size={18} />{food.favorite ? 'Saved' : 'Save'}</button>
        <button className="btn primary grow" disabled={!servings} onClick={async () => { await logFood(date, meal, food, servings); toast('Logged'); askRating({ key: `food:${food.id}`, name: food.name, date }); onLogged(); }}>Log to {MEAL_LABEL[meal]}</button></div>
    </Sheet>
  );
}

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
      <div className="tiny" style={{ marginTop: 4, color: '#555' }}>Approximate values{food.store && food.store !== 'Any' ? ` | ${food.store}` : ''}</div>
    </div>
  );
}

// ---------------- food editor ----------------
function FoodEditor({ id, barcode }: { id?: number; barcode?: string }) {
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
        <label className="field">Ingredient tags (comma separated)<input className="input" value={f.tags.join(', ')} onChange={(e) => setF({ ...f, tags: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} /></label>
        <button className="btn primary" disabled={!f.name} onClick={async () => { const nid = await db.foods.put(f); toast('Saved'); if (!id) nav(`/food/add?meal=snack`, true); else history.back(); void nid; }}>Save food</button>
        {id && <button className="btn ghost danger" onClick={async () => { await db.foods.delete(id); history.back(); }}>Delete food</button>}
      </div>
    </div>
  );
}

function MyFoods() {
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

// ---------------- recipes ----------------
function RecipesScreen() {
  const recipes = useLiveQuery(() => db.foods.filter((f) => !!f.recipe).toArray(), []) ?? [];
  const today = useToday();
  return (
    <div>
      <SubHeader title="Recipes" right={<button className="btn sm" onClick={() => nav('/food/recipe/new')}><Icon name="plus" size={16} />New</button>} />
      <p className="small muted">Build Mom's dinners from ingredients once, then log a serving in one tap.</p>
      {!recipes.length && <Empty>No recipes yet.</Empty>}
      {recipes.map((r) => (
        <div key={r.id} className="card row between">
          <div className="grow"><div className="b">{r.name}</div><div className="tiny muted">{r.recipe!.servings} servings | per serving {Math.round(r.macros.kcal)} kcal, {Math.round(r.macros.p)} P</div></div>
          <button className="icon-btn plain" onClick={() => nav(`/food/recipe/${r.id}`)}><Icon name="edit" size={18} /></button>
          <button className="btn sm primary" onClick={async () => { await logFood(today, 'dinner', r, 1); toast('Logged 1 serving to dinner'); askRating({ key: `food:${r.id}`, name: r.name, date: today }); }}>Log 1</button>
        </div>
      ))}
    </div>
  );
}

function RecipeBuilder({ id }: { id?: number }) {
  const existing = useLiveQuery(async () => (id ? await db.foods.get(id) : undefined), [id]);
  const foods = useLiveQuery(() => db.foods.filter((f) => !f.recipe).toArray(), []) ?? [];
  const [name, setName] = useState('');
  const [servings, setServings] = useState<number | ''>(4);
  const [items, setItems] = useState<{ foodId: number; servings: number }[]>([]);
  const [q, setQ] = useState('');
  useEffect(() => { if (existing?.recipe) { setName(existing.name); setServings(existing.recipe.servings); setItems(existing.recipe.ingredients); } }, [existing]);
  const byId = Object.fromEntries(foods.map((f) => [f.id!, f]));
  const total = items.reduce((a, it) => { const f = byId[it.foodId]; return f ? { kcal: a.kcal + f.macros.kcal * it.servings, p: a.p + f.macros.p * it.servings, c: a.c + f.macros.c * it.servings, f: a.f + f.macros.f * it.servings } : a; }, { kcal: 0, p: 0, c: 0, f: 0 });
  const per = scaleMacros(total, 1 / (+servings || 1));
  const matches = q ? foods.filter((f) => f.name.toLowerCase().includes(q.toLowerCase())).slice(0, 8) : [];
  return (
    <div>
      <SubHeader title={id ? 'Edit recipe' : 'New recipe'} />
      <div className="card col">
        <input className="input" placeholder="Recipe name (e.g. Mom's chicken and rice)" value={name} onChange={(e) => setName(e.target.value)} />
        <label className="field">Makes how many servings?<NumInput value={servings} onChange={setServings} /></label>
      </div>
      <div className="card">
        <h3 className="mb">Ingredients (whole recipe)</h3>
        <div className="list">{items.map((it, i) => <div key={i} className="li"><div className="grow small">{byId[it.foodId]?.name}<div className="tiny muted">{byId[it.foodId]?.serving.label}</div></div><div style={{ width: 80 }}><NumInput value={it.servings} onChange={(v) => setItems(items.map((x, j) => (j === i ? { ...x, servings: v === '' ? 0 : v } : x)))} /></div><button className="icon-btn plain" onClick={() => setItems(items.filter((_, j) => j !== i))}><Icon name="x" size={18} /></button></div>)}</div>
        <input className="input mt" placeholder="Add ingredient" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="col mt" style={{ gap: 4 }}>{matches.map((f) => <button key={f.id} className="btn sm" style={{ justifyContent: 'flex-start' }} onClick={() => { setItems([...items, { foodId: f.id!, servings: 1 }]); setQ(''); }}>{f.name}</button>)}</div>
      </div>
      <div className="card small"><b>Per serving:</b> {Math.round(per.kcal)} kcal | {Math.round(per.p)} P | {Math.round(per.c)} C | {Math.round(per.f)} F</div>
      <button className="btn primary block" disabled={!name || !items.length} onClick={async () => {
        const food: Food = { ...(existing ?? {}), name, serving: { qty: 1, unit: 'serving', label: '1 serving' }, macros: per, tags: [...new Set(items.flatMap((it) => byId[it.foodId]?.tags ?? []))], recipe: { ingredients: items, servings: +servings || 1 }, custom: true, section: 'pantry', store: 'Any' };
        await db.foods.put(food); toast('Recipe saved'); nav('/food/recipes', true);
      }}>Save recipe</button>
    </div>
  );
}

// ---------------- barcode scanner ----------------
async function lookupOFF(code: string): Promise<Food | null> {
  const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,brands,serving_size,serving_quantity,nutriments,categories_tags,ingredients_text`);
  if (!res.ok) return null;
  const j = await res.json();
  if (j.status !== 1 || !j.product) return null;
  const p = j.product, n = p.nutriments ?? {};
  const sq = Number(p.serving_quantity) || null;
  const hasServ = n['energy-kcal_serving'] != null || n['proteins_serving'] != null;
  const per = (k: string) => (hasServ ? Number(n[`${k}_serving`]) || 0 : sq ? ((Number(n[`${k}_100g`]) || 0) * sq) / 100 : Number(n[`${k}_100g`]) || 0);
  const kcal = per('energy-kcal') || Math.round(per('energy') / 4.184);
  return {
    name: p.product_name || `Product ${code}`, brand: p.brands, barcode: code, custom: true, store: 'Any', section: 'pantry',
    serving: sq || hasServ ? { qty: 1, unit: 'serving', grams: sq ?? undefined, label: p.serving_size || `${sq} g` } : { qty: 100, unit: 'g', grams: 100, label: '100 g' },
    macros: { kcal: Math.round(kcal), p: Math.round(per('proteins') * 10) / 10, c: Math.round(per('carbohydrates') * 10) / 10, f: Math.round(per('fat') * 10) / 10 },
    sugar: per('sugars') || undefined, fiber: per('fiber') || undefined, sodium: n['sodium_serving'] != null ? Number(n['sodium_serving']) * 1000 : undefined,
    tags: [...(p.categories_tags ?? []).slice(0, 6).map((t: string) => t.replace(/^en:/, '')), ...(p.ingredients_text ? [String(p.ingredients_text).toLowerCase().slice(0, 200)] : [])],
  };
}

function ScanScreen({ meal, date }: { meal: Meal; date?: string }) {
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
      const f = await lookupOFF(c);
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
          <button className="btn primary" onClick={async () => { const fid = found.id ?? (await db.foods.add(found)); const f = { ...found, id: fid }; await logFood(d, meal, f, 1); toast(`Saved and logged to ${MEAL_LABEL[meal]}`); askRating({ key: `food:${fid}`, name: f.name, date: d }); nav(`/food?date=${d}`, true); }}>Save + log 1 serving</button>
          <button className="btn" onClick={async () => { if (!found.id) await db.foods.add(found); toast('Saved to my foods'); history.back(); }}>Just save</button>
        </div>
      )}
    </div>
  );
}
