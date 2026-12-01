// Food: MyFitnessPal-style diary + one Add Food screen (search, restaurants, barcode, photo).
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getKV, setKV } from '../db';
import type { Food, Meal, DiaryEntry, UsdaFood } from '../types';
import { MEALS, MEAL_LABEL } from '../types';
import type { Route } from '../lib/router';
import { nav } from '../lib/router';
import { Icon } from '../components/Icon';
import { NumInput, Seg, Sheet, SubHeader, Empty } from '../components/ui';
import { TopBar, DateNav, useSwipe } from '../components/nav';
import { useToday, useCtx, usePlans, useEngine, targetsFor, useOnline, act, useHasCamera } from '../lib/hooks';
import { addDays } from '../lib/dates';
import { sumMacros, scaleMacros, kcalFrom } from '../lib/macros';
import { logFood, quickAdd, fmtServ, amountLabel } from '../lib/food';
import { searchUsda, usdaToFood, searchOFF, searchUsdaBranded, loadUsda, usdaReady } from '../lib/fooddb';
import { loadRestaurants, searchMenus, menuToFood, categories, type Restaurant } from '../lib/restaurants';
import { mealForTime, lastServings, rankByTimeOfDay, waterOrder } from '../lib/defaults';
import { FoodEditor, MyFoods, ScanScreen } from './FoodExtra';
import { FoodDetailSheet } from './FoodDetail';
import { FoodPhotoScreen } from './FoodPhoto';

export function FoodRouter({ route }: { route: Route }) {
  const p = route.parts, q = route.q;
  switch (p[1]) {
    case 'add': return <AddFood key={q.toString()} meal={(q.get('meal') as Meal) ?? mealForTime()} date={q.get('date') ?? undefined} />;
    case 'food': return <FoodEditor id={p[2] === 'new' ? undefined : +p[2]} barcode={q.get('barcode') ?? undefined} />;
    case 'scan': return <ScanScreen meal={(q.get('meal') as Meal) ?? mealForTime()} date={q.get('date') ?? undefined} />;
    case 'photo': return <FoodPhotoScreen meal={(q.get('meal') as Meal) ?? undefined} date={q.get('date') ?? undefined} />;
    case 'myfoods': return <MyFoods />;
    default: return <Diary date={q.get('date') ?? undefined} />;
  }
}

// ---------------- Diary ----------------
function Diary({ date }: { date?: string }) {
  const today = useToday();
  const d = date ?? today;
  const ctx = useCtx(today);
  const plans = usePlans(ctx, [d]);
  const engine = useEngine(today);
  const entries = useLiveQuery(() => db.diary.where('date').equals(d).toArray(), [d]) ?? [];
  const yesterday = useLiveQuery(() => db.diary.where('date').equals(addDays(d, -1)).toArray(), [d]) ?? [];
  const water = useLiveQuery(() => db.waterLog.where('date').equals(d).toArray(), [d]) ?? [];
  const [edit, setEdit] = useState<DiaryEntry | null>(null);
  const setDate = (x: string) => nav(x === today ? '/food' : `/food?date=${x}`, true);
  const swipe = useSwipe(() => setDate(addDays(d, 1)), () => setDate(addDays(d, -1)));
  useEffect(() => { usdaReady().then((ok) => { if (!ok) ((window as any).requestIdleCallback ?? setTimeout)(() => loadUsda(() => {})); }); }, []);
  if (!ctx || !plans) return <TopBar title="Food" />;
  const plan = plans[d];
  const t = targetsFor(ctx.settings, plan, engine);
  const eaten = sumMacros(entries);
  const waterGoal = plan.practice ? ctx.settings.waterGoalPractice : ctx.settings.waterGoal;
  return (
    <div {...swipe}>
      <TopBar title="Food" />
      <DateNav date={d} today={today} onChange={setDate} />
      <SummaryBar t={t} e={eaten} />
      {MEALS.map((m) => {
        const xs = entries.filter((e) => e.meal === m);
        const yest = yesterday.filter((e) => e.meal === m);
        return (
          <section key={m} id={`meal-${m}`} className="group">
            <div className="group-h"><span>{MEAL_LABEL[m]}</span><span className="num">{xs.length ? Math.round(sumMacros(xs).kcal) : ''}</span></div>
            <div className="group-body">
              {xs.map((e) => (
                <button key={e.id} className="row-item" onClick={() => setEdit(e)}>
                  <div className="grow" style={{ minWidth: 0 }}><div className="ellip">{e.name}</div><div className="sub ellip">{e.amountLabel ?? `${fmtServ(e.servings)} serving${e.servings === 1 ? '' : 's'}`}</div></div>
                  <div className="num right">{Math.round(e.macros.kcal)}<div className="sub" style={{ color: 'var(--protein)' }}>{Math.round(e.macros.p)}g P</div></div>
                </button>
              ))}
              <div className="row-actions">
                <button className="text-btn" onClick={() => nav(`/food/add?meal=${m}&date=${d}`)} data-testid={`add-${m}`}>ADD FOOD</button>
                {!xs.length && yest.length > 0 && <button className="text-btn muted-btn" data-testid={`same-${m}`} onClick={() => act(`Copied yesterday's ${MEAL_LABEL[m].toLowerCase()}`, () => db.diary.bulkAdd(yest.map(({ id, uid, dirty, mAt, ...e }: any) => ({ ...e, date: d, ts: Date.now() }))))}>Same as yesterday</button>}
              </div>
            </div>
          </section>
        );
      })}
      <WaterRow date={d} entries={water} goal={waterGoal} />
      <EntrySheet entry={edit} onClose={() => setEdit(null)} />
    </div>
  );
}

function SummaryBar({ t, e }: { t: { kcal: number; p: number; c: number; f: number }; e: { kcal: number; p: number; c: number; f: number } }) {
  const left = Math.round(t.kcal - e.kcal);
  const macro = (label: string, v: number, g: number, color: string) => (
    <div className="mac"><div className="mac-bar"><i style={{ width: `${Math.min(100, (v / Math.max(1, g)) * 100)}%`, background: color }} /></div><div className="sub"><b style={{ color }}>{label}</b> {Math.round(g - v) >= 0 ? `${Math.round(g - v)}g left` : `${Math.round(v - g)}g over`}</div></div>
  );
  return (
    <div className="summary" data-testid="summary">
      <div className="eq num">
        <div><b>{Math.round(t.kcal)}</b><span>Goal</span></div><i>-</i>
        <div><b>{Math.round(e.kcal)}</b><span>Food</span></div><i>=</i>
        <div className={left < 0 ? 'over' : 'left'}><b>{left}</b><span>{left < 0 ? 'Over' : 'Remaining'}</span></div>
      </div>
      <div className="macs">{macro('Protein', e.p, t.p, 'var(--protein)')}{macro('Carbs', e.c, t.c, 'var(--carbs)')}{macro('Fat', e.f, t.f, 'var(--fat)')}</div>
    </div>
  );
}

function WaterRow({ date, entries, goal }: { date: string; entries: { id?: number; oz: number }[]; goal: number }) {
  const counts = useLiveQuery(() => getKV<Record<string, number>>('waterBtn', {}), []) ?? {};
  const oz = entries.reduce((a, w) => a + w.oz, 0);
  const add = async (n: number) => { await act(`Added ${n} oz water`, () => db.waterLog.add({ date, oz: n, ts: Date.now() })); await setKV('waterBtn', { ...counts, [n]: (counts[n] ?? 0) + 1 }); };
  return (
    <section id="water" className="group">
      <div className="group-h"><span>Water</span><span className="num">{oz} / {goal} oz</span></div>
      <div className="group-body"><div className="row-item static">
        <div className="mac-bar grow"><i style={{ width: `${Math.min(100, (oz / goal) * 100)}%`, background: 'var(--water)' }} /></div>
        {waterOrder(counts).slice(0, 3).map((n) => <button key={n} className="text-btn" data-testid={`water-${n}`} onClick={() => add(n)}>+{n} oz</button>)}
      </div></div>
    </section>
  );
}

function EntrySheet({ entry, onClose }: { entry: DiaryEntry | null; onClose: () => void }) {
  const [serv, setServ] = useState<number | ''>(1);
  const [meal, setMeal] = useState<Meal>('snack');
  useEffect(() => { if (entry) { setServ(entry.servings); setMeal(entry.meal); } }, [entry]);
  if (!entry) return null;
  const per = scaleMacros(entry.macros, 1 / (entry.servings || 1));
  const n = +serv || entry.servings;
  return (
    <Sheet open onClose={onClose} title={entry.name}>
      <div className="col">
        {!entry.quick && <label className="field">Servings<NumInput value={serv} onChange={setServ} /></label>}
        <Seg value={meal} onChange={setMeal} options={MEALS.map((m) => ({ v: m, label: MEAL_LABEL[m] }))} />
        <div className="small muted num">{Math.round(per.kcal * n)} cal | {Math.round(per.p * n)} g protein | {Math.round(per.c * n)} C | {Math.round(per.f * n)} F</div>
        <button className="btn primary" onClick={async () => {
          const label = entry.foodId ? await db.foods.get(entry.foodId).then((f) => (f ? amountLabel(f, n) : entry.amountLabel)) : entry.amountLabel;
          await act(`Updated ${entry.name}`, () => db.diary.update(entry.id!, { servings: n, meal, macros: entry.quick ? entry.macros : scaleMacros(per, n), amountLabel: label })); onClose();
        }}>Save</button>
        <button className="btn ghost danger" onClick={async () => { onClose(); await act(`Removed ${entry.name}`, () => db.diary.delete(entry.id!)); }}><Icon name="trash" size={18} />Remove</button>
      </div>
    </Sheet>
  );
}

// ---------------- Add Food ----------------
type Tab = 'all' | 'mine' | 'restaurants' | 'meals';
const Row = memo(function Row({ name, sub, kcal, p, onClick }: { name: string; sub: string; kcal: number; p: number; onClick: () => void }) {
  return (
    <button className="row-item" onClick={onClick}>
      <div className="grow" style={{ minWidth: 0 }}><div className="ellip">{name}</div><div className="sub ellip">{sub}</div></div>
      <div className="num right">{Math.round(kcal)}<div className="sub" style={{ color: 'var(--protein)' }}>{Math.round(p)}g P</div></div>
    </button>
  );
});

function AddFood({ meal: meal0, date }: { meal: Meal; date?: string }) {
  const today = useToday();
  const d = date ?? today;
  const online = useOnline();
  const hasCam = useHasCamera();
  const [meal, setMeal] = useState<Meal>(meal0);
  const [tab, setTab] = useState<Tab>('all');
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  const [foods, setFoods] = useState<Food[]>([]);
  const [recentEntries, setRecent] = useState<DiaryEntry[]>([]);
  const [rests, setRests] = useState<Restaurant[]>([]);
  const [usda, setUsda] = useState<UsdaFood[]>([]);
  const [brands, setBrands] = useState<Food[] | null>(null);
  const [sel, setSel] = useState<{ food: Food; usda?: UsdaFood } | null>(null);
  const [rest, setRest] = useState<Restaurant | null>(null);
  const [qaOpen, setQaOpen] = useState(false);
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const saved = useLiveQuery(() => db.savedMeals.toArray(), []) ?? [];
  useEffect(() => { db.foods.toArray().then(setFoods); db.diary.orderBy('id').reverse().limit(400).toArray().then(setRecent); loadRestaurants().then(setRests); }, []);
  useEffect(() => { const t = setTimeout(() => setDq(q.trim().toLowerCase()), 150); return () => clearTimeout(t); }, [q]);
  useEffect(() => { let on = true; if (dq.length < 2) { setUsda([]); return; } searchUsda(dq, 25).then((r) => on && setUsda(r)); return () => { on = false; }; }, [dq]);
  useEffect(() => {
    setBrands(null);
    if (dq.length < 3 || !online || tab !== 'all') return;
    const ac = new AbortController();
    const t = setTimeout(async () => {
      try { const [off, fdc] = await Promise.all([searchOFF(dq, ac.signal), settings?.usdaApiKey ? searchUsdaBranded(dq, settings.usdaApiKey, ac.signal).catch(() => []) : Promise.resolve([] as Food[])]); setBrands([...fdc, ...off].slice(0, 20)); } catch { /* offline or aborted */ }
    }, 400);
    return () => { clearTimeout(t); ac.abort(); };
  }, [dq, online, tab, settings?.usdaApiKey]);

  const byId = useMemo(() => new Map(foods.map((f) => [f.id!, f])), [foods]);
  const recent = useMemo(() => rankByTimeOfDay(recentEntries, meal, 'recent').map((id) => byId.get(id)).filter(Boolean).slice(0, 30) as Food[], [recentEntries, byId, meal]);
  const words = dq.split(/\s+/).filter(Boolean);
  const match = (f: Food) => words.every((w) => `${f.name} ${f.brand ?? ''}`.toLowerCase().includes(w));
  const mine = useMemo(() => (dq ? foods.filter(match).slice(0, 15) : []), [dq, foods]);
  const menuHits = useMemo(() => (dq.length >= 2 ? searchMenus(rests, dq, 25) : []), [dq, rests]);
  const myFoods = foods.filter((f) => f.custom && !f.key?.startsWith('rest:') && f.source !== 'usda');
  const open = (food: Food, u?: UsdaFood) => setSel({ food, usda: u });
  const sub = (f: Food) => [f.brand, f.serving.label ?? `${f.serving.qty} ${f.serving.unit}`].filter(Boolean).join(', ');
  const toDiary = () => nav(d === today ? '/food' : `/food?date=${d}`, true);

  return (
    <div>
      <SubHeader title={<select className="title-select" value={meal} onChange={(e) => setMeal(e.target.value as Meal)} aria-label="Meal">{MEALS.map((m) => <option key={m} value={m}>{MEAL_LABEL[m]}</option>)}</select>} />
      <div className="search-row">
        <div className="search"><Icon name="search" size={18} /><input placeholder="Search foods and restaurants" value={q} onChange={(e) => setQ(e.target.value)} autoFocus={!('ontouchstart' in window)} aria-label="Search" /></div>
        {hasCam && <button className="icon-btn" onClick={() => nav(`/food/scan?meal=${meal}&date=${d}`)} aria-label="Scan barcode"><Icon name="scan" /></button>}
        <button className="icon-btn" onClick={() => nav(`/food/photo?meal=${meal}&date=${d}`)} aria-label="Photo of food"><Icon name="camera" /></button>
      </div>
      <div className="mb"><Seg value={tab} onChange={(v) => { setTab(v); setRest(null); }} options={[{ v: 'all', label: 'All' }, { v: 'mine', label: 'My Foods' }, { v: 'restaurants', label: 'Restaurants' }, { v: 'meals', label: 'Meals' }]} /></div>

      {tab === 'all' && (
        <div className="group-body">
          {!dq && <>{recent.length ? <div className="list-h">Recent</div> : null}{recent.map((f) => <Row key={f.id} name={f.name} sub={sub(f)} kcal={f.macros.kcal} p={f.macros.p} onClick={() => open(f)} />)}{!recent.length && <Empty>Search for a food, a restaurant item, or scan a barcode.</Empty>}</>}
          {dq && <>
            {mine.map((f) => <Row key={`m${f.id}`} name={f.name} sub={sub(f)} kcal={f.macros.kcal} p={f.macros.p} onClick={() => open(f)} />)}
            {menuHits.map(({ r, i }) => <Row key={`r${r.name}${i[0]}`} name={i[0]} sub={`${r.name}, ${i[2]}${i[10] ? ', estimate' : ''}`} kcal={i[3]} p={i[4]} onClick={() => open(menuToFood(r, i))} />)}
            {usda.map((u) => { const f = usdaToFood(u); return <Row key={`u${u.id}`} name={u.name} sub={`Generic, ${f.serving.label}`} kcal={f.macros.kcal} p={f.macros.p} onClick={() => open(f, u)} />; })}
            {brands?.map((f, i) => <Row key={`b${i}`} name={f.name} sub={sub(f)} kcal={f.macros.kcal} p={f.macros.p} onClick={() => open(f)} />)}
            {dq.length >= 3 && online && brands === null && <div className="sub center" style={{ padding: 10 }}>Searching brands...</div>}
            <button className="row-item" onClick={() => setQaOpen(true)}><Icon name="plus" size={18} /><div className="grow">Quick add calories</div></button>
          </>}
        </div>
      )}

      {tab === 'mine' && (
        <div className="group-body">
          {myFoods.filter((f) => !dq || match(f)).map((f) => <Row key={f.id} name={f.name} sub={sub(f)} kcal={f.macros.kcal} p={f.macros.p} onClick={() => open(f)} />)}
          {!myFoods.length && <Empty>Foods you scan or create show up here.</Empty>}
          <button className="row-item" onClick={() => nav('/food/food/new')}><Icon name="plus" size={18} /><div className="grow">Create a food</div></button>
        </div>
      )}

      {tab === 'restaurants' && !rest && (
        <div className="group-body">
          {rests.filter((r) => !dq || r.name.toLowerCase().includes(dq) || r.items.some((i) => i[0].toLowerCase().includes(dq))).map((r) => (
            <button key={r.name} className="row-item" onClick={() => setRest(r)}><div className="grow"><div>{r.name}</div><div className="sub">{r.items.length} items{r.area && r.area !== 'chain' ? `, ${r.area}` : ''}</div></div><Icon name="right" size={18} /></button>
          ))}
          {!rests.length && <Empty>Restaurant menus are loading.</Empty>}
        </div>
      )}
      {tab === 'restaurants' && rest && <RestaurantMenu r={rest} q={dq} onBack={() => setRest(null)} onPick={(f) => open(f)} />}

      {tab === 'meals' && (
        <div className="group-body">
          {saved.map((m) => {
            const fs = m.items.map((i) => ({ f: byId.get(i.foodId), s: i.servings })).filter((x) => x.f);
            const tot = fs.reduce((a, x) => ({ kcal: a.kcal + x.f!.macros.kcal * x.s, p: a.p + x.f!.macros.p * x.s }), { kcal: 0, p: 0 });
            return <Row key={m.id} name={m.name} sub={fs.map((x) => x.f!.name).join(', ')} kcal={tot.kcal} p={tot.p} onClick={async () => { await act(`Logged ${m.name}`, async () => { for (const x of fs) await logFood(d, meal, x.f!, x.s); }); toDiary(); }} />;
          })}
          {!saved.length && <Empty>Save a meal from the diary to log it in one tap.</Empty>}
          <SaveMealRow date={d} meal={meal} />
        </div>
      )}

      <FoodDetailSheet food={sel?.food ?? null} usda={sel?.usda} meal={meal} date={d} onClose={() => setSel(null)} onLogged={() => { setSel(null); toDiary(); }} />
      <QuickAddSheet open={qaOpen} meal={meal} date={d} onClose={() => setQaOpen(false)} onDone={() => toDiary()} />
    </div>
  );
}

function RestaurantMenu({ r, q, onBack, onPick }: { r: Restaurant; q: string; onBack: () => void; onPick: (f: Food) => void }) {
  const items = r.items.filter((i) => !q || `${i[0]} ${i[1]}`.toLowerCase().includes(q));
  return (
    <>
      <button className="row-item" onClick={onBack}><Icon name="left" size={18} /><div className="grow b">{r.name}</div><span className="sub">{r.items.length} items</span></button>
      {categories(r).map((c) => { const xs = items.filter((i) => i[1] === c); if (!xs.length) return null; return (
        <section key={c} className="group"><div className="group-h"><span>{c}</span></div><div className="group-body">
          {xs.map((i) => <Row key={i[0]} name={i[0]} sub={`${i[2]}${i[10] ? ', estimate' : ''}`} kcal={i[3]} p={i[4]} onClick={() => onPick(menuToFood(r, i))} />)}
        </div></section>); })}
      {items.some((i) => i[10]) && <div className="sub center mt">"Estimate" means this restaurant doesn't publish nutrition; the numbers are based on typical portions.</div>}
    </>
  );
}

function SaveMealRow({ date, meal }: { date: string; meal: Meal }) {
  const [name, setName] = useState('');
  const xs = useLiveQuery(() => db.diary.where('[date+meal]').equals([date, meal]).toArray(), [date, meal]) ?? [];
  const items = xs.filter((e) => e.foodId).map((e) => ({ foodId: e.foodId!, servings: e.servings }));
  if (!items.length) return null;
  return <div className="row-item static"><input className="input grow" placeholder={`Save this ${MEAL_LABEL[meal].toLowerCase()} as...`} value={name} onChange={(e) => setName(e.target.value)} /><button className="text-btn" disabled={!name} onClick={async () => { await act('Meal saved', () => db.savedMeals.add({ name, items })); setName(''); }}>Save</button></div>;
}

function QuickAddSheet({ open, meal, date, onClose, onDone }: { open: boolean; meal: Meal; date: string; onClose: () => void; onDone: () => void }) {
  const [qa, setQa] = useState({ name: '', p: '' as number | '', c: '' as number | '', f: '' as number | '' });
  useEffect(() => { if (open) setQa({ name: '', p: '', c: '', f: '' }); }, [open]);
  return (
    <Sheet open={open} onClose={onClose} title="Quick add">
      <div className="col">
        <input className="input" placeholder="Name (optional)" value={qa.name} onChange={(e) => setQa({ ...qa, name: e.target.value })} />
        <div className="grid3">
          <label className="field">Protein g<NumInput value={qa.p} onChange={(v) => setQa({ ...qa, p: v })} /></label>
          <label className="field">Carbs g<NumInput value={qa.c} onChange={(v) => setQa({ ...qa, c: v })} /></label>
          <label className="field">Fat g<NumInput value={qa.f} onChange={(v) => setQa({ ...qa, f: v })} /></label>
        </div>
        <div className="b center" style={{ fontSize: 20 }}>{kcalFrom(+qa.p || 0, +qa.c || 0, +qa.f || 0)} cal</div>
        <button className="btn primary" disabled={!(+qa.p || +qa.c || +qa.f)} onClick={async () => { const name = qa.name || 'Quick add'; await act(`Logged ${name}`, () => quickAdd(date, meal, name, +qa.p || 0, +qa.c || 0, +qa.f || 0)); onClose(); onDone(); }}>Log to {MEAL_LABEL[meal]}</button>
      </div>
    </Sheet>
  );
}

export { FoodDetailSheet } from './FoodDetail';
