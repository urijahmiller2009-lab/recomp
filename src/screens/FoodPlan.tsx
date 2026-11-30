import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getKV, setKV } from '../db';
import type { Recipe, RecipeIngredient, RecipeTag, Meal, Food, RecipePlan } from '../types';
import { MEALS, MEAL_LABEL } from '../types';
import { Icon } from '../components/Icon';
import { NumInput, Sheet, SubHeader, Empty, Bar, LineChart, Seg } from '../components/ui';
import { useToday, useCtx, useEngine, targetsFor, toast, act } from '../lib/hooks';
import { addDays, weekStart, fmtShort, DOW_SHORT, dow, weekDates } from '../lib/dates';
import { buildPlans } from '../lib/schedule';
import { sumMacros, dailyTotals, streak, scaleMacros } from '../lib/macros';
import { quickAdd, ratingOf, fmtServ } from '../lib/food';
import { allRecipes, foodLookup, recipeMacros, recipeGrams, scaleAmount, logRecipe, favorites, toggleFavorite, buildGrocery, groceryText, buildPrep, recipeAllowed, ingFood } from '../lib/recipes';
import { ALL_TAGS } from '../data/recipes';
import { DEFAULT_DISLIKES, isDisliked } from '../data/foods';
import { searchUsda, usdaToFood } from '../lib/fooddb';
import { nav } from '../lib/router';
import { askRating } from '../components/RateMeal';
import { FoodHeader } from './Food';
import { orderText } from '../lib/receipt';
import { mealForTime } from '../lib/defaults';

const wsFor = (today: string, week: string) => (week === 'next' ? weekStart(addDays(today, 7)) : weekStart(today));

// ---------------- Recipe Book ----------------
export function RecipeBook({ tag: tag0 }: { tag?: string }) {
  const recipes = useLiveQuery(() => allRecipes(), []) ?? [];
  const l = useLiveQuery(() => foodLookup(), []);
  const favs = useLiveQuery(() => favorites(), []) ?? [];
  const ratings = useLiveQuery(() => db.ratings.toArray(), []) ?? [];
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const [q, setQ] = useState('');
  const [tag, setTag] = useState<RecipeTag | 'Favorites' | null>((tag0 as RecipeTag) ?? null);
  if (!l || !settings) return <FoodHeader active="recipes" />;
  const xs = recipes.filter((r) => (!q || `${r.name} ${r.ingredients.map((i) => i.amount).join(' ')}`.toLowerCase().includes(q.toLowerCase()))
    && (!tag || (tag === 'Favorites' ? favs.includes(r.id) : r.tags.includes(tag))));
  return (
    <div>
      <FoodHeader active="recipes" />
      <div className="row mb"><input className="input" placeholder="Search recipes or ingredients" value={q} onChange={(e) => setQ(e.target.value)} /><button className="icon-btn" onClick={() => nav('/food/recipe/new')} aria-label="Add your own recipe"><Icon name="plus" /></button></div>
      <div className="pill-nav">
        <button className={`chip ${tag === null ? 'on' : ''}`} onClick={() => setTag(null)}>All</button>
        <button className={`chip ${tag === 'Favorites' ? 'on' : ''}`} onClick={() => setTag('Favorites')}><Icon name="star" size={13} />Favorites</button>
        <button className={`chip ${tag === 'Restaurant' ? 'on' : ''}`} onClick={() => setTag(tag === 'Restaurant' ? null : 'Restaurant')}><Icon name="receipt" size={13} />Restaurants</button>
        {ALL_TAGS.map((t) => <button key={t} className={`chip ${tag === t ? 'on' : ''}`} onClick={() => setTag(tag === t ? null : t)}>{t}</button>)}
      </div>
      <button className="card row" style={{ width: '100%', textAlign: 'left' }} onClick={() => nav('/food/plan')}><Icon name="cal" /><div className="grow"><div className="b">Weekly plan (optional)</div><div className="small muted">Put recipes on days; Grocery List and Prep Day build from it</div></div><Icon name="right" /></button>
      {tag === 'Restaurant' ? (
        <>
          <button className="card row" style={{ width: '100%', textAlign: 'left', borderColor: 'rgba(255,138,61,0.45)' }} onClick={() => nav('/food/receipt')}><span className="recipe-icon"><Icon name="receipt" size={26} /></span><div className="grow"><div className="b" style={{ fontSize: 17 }}>Scan receipt</div><div className="small muted">Photo or screenshot of a takeout order becomes a one-tap meal</div></div><Icon name="right" /></button>
          {[...new Set(xs.map((r) => r.restaurant?.name).filter(Boolean) as string[])].sort().map((name) => (
            <div key={name}>
              <div className="rest-group"><Icon name="bowl" size={18} />{name}</div>
              {xs.filter((r) => r.restaurant?.name === name).sort((a, b) => (b.restaurant!.timesOrdered - a.restaurant!.timesOrdered)).map((r) => <RecipeCard key={r.id} r={r} l={l} fav={favs.includes(r.id)} rating={ratingOf(ratings, r.id).avg} allowed={recipeAllowed(r, l, settings.dislikes, ratings)} />)}
            </div>
          ))}
          {!xs.length && <Empty>No restaurant meals yet. Scan a receipt from your next takeout order.</Empty>}
        </>
      ) : xs.map((r) => <RecipeCard key={r.id} r={r} l={l} fav={favs.includes(r.id)} rating={ratingOf(ratings, r.id).avg} allowed={recipeAllowed(r, l, settings.dislikes, ratings)} />)}
      {!xs.length && tag !== 'Restaurant' && <Empty>No recipes match.</Empty>}
    </div>
  );
}

function RecipeCard({ r, l, fav, rating, allowed }: { r: Recipe; l: Awaited<ReturnType<typeof foodLookup>>; fav: boolean; rating: number | null; allowed: boolean }) {
  const m = recipeMacros(r, l);
  const today = useToday();
  const meal: Meal = r.restaurant ? mealForTime() : r.tags.includes('Breakfast') ? 'breakfast' : r.tags.includes('Lunch') ? 'lunch' : r.tags.includes('Dinner') ? 'dinner' : 'snack';
  if (r.restaurant) return (
    <div className="card">
      <button className="row" style={{ background: 'none', border: 0, padding: 0, width: '100%', textAlign: 'left', color: 'var(--text)', alignItems: 'flex-start' }} onClick={() => nav(`/food/recipe/${r.id}`)}>
        <span className="recipe-icon"><Icon name="receipt" size={26} /></span>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="b" style={{ fontSize: 17 }}>{r.name}{fav && <span style={{ color: 'var(--fat)' }}> <Icon name="star" size={14} /></span>}</div>
          <div className="small muted">{r.restaurant.items.map((i) => `${i.qty} ${i.name}`).join(', ')}</div>
          <div className="row mt" style={{ gap: 12, marginTop: 4 }}><span className="b" style={{ color: 'var(--protein)' }}>{Math.round(m.p)} g protein</span><span className="b">{Math.round(m.kcal)} cal</span><span className="small muted">1 order</span></div>
          <div className="small muted">{r.restaurant.timesOrdered ? `Ordered ${r.restaurant.timesOrdered} time${r.restaurant.timesOrdered === 1 ? '' : 's'}` : 'Not logged yet'}{r.restaurant.lastHad ? ` | last ${fmtShort(r.restaurant.lastHad)}` : ''}</div>
        </div>
      </button>
      <div className="row mt" style={{ gap: 8 }}>
        <button className="btn sm grow" onClick={() => nav(`/food/recipe/${r.id}`)}>View order</button>
        <button className="btn sm primary grow" onClick={async () => { await act(`Logged 1 order to ${MEAL_LABEL[meal]}`, () => logRecipe(today, meal, r, 1)); askRating({ key: r.id, name: r.name, date: today }); }}>Log it</button>
      </div>
    </div>
  );
  return (
    <div className="card" style={{ opacity: allowed ? 1 : 0.6 }}>
      <button className="row" style={{ background: 'none', border: 0, padding: 0, width: '100%', textAlign: 'left', color: 'var(--text)', alignItems: 'flex-start' }} onClick={() => nav(`/food/recipe/${r.id}`)}>
        <span className="recipe-icon"><Icon name={meal === 'breakfast' ? 'today' : meal === 'snack' ? 'bolt' : 'bowl'} size={26} /></span>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="b" style={{ fontSize: 17 }}>{r.name}{fav && <span style={{ color: 'var(--fat)' }}> <Icon name="star" size={14} /></span>}</div>
          <div className="small muted ellip">{r.ingredients.slice(0, 4).map((i) => i.amount.replace(/^[\d/.\s]+(oz|lb|cups?|tbsp|tsp|slices?|scoops?|large|medium|small)?\s*/i, '').split(',')[0]).join(', ')}</div>
          <div className="row mt" style={{ gap: 12, marginTop: 4 }}><span className="b" style={{ color: 'var(--protein)' }}>{Math.round(m.p)} g protein</span><span className="b">{Math.round(m.kcal)} cal</span><span className="small muted">{r.prepMin + r.cookMin} min</span>{rating != null && <span className="small muted">{rating.toFixed(1)}/5</span>}</div>
        </div>
      </button>
      <div className="row wrap mt" style={{ gap: 6 }}>{r.tags.slice(0, 4).map((t) => <span key={t} className="chip">{t}</span>)}</div>
      {!allowed && <div className="small mt" style={{ color: 'var(--fat)' }}>Hidden from suggestions (dislike list or rated 1).</div>}
      <div className="row mt" style={{ gap: 8 }}>
        <button className="btn sm grow" onClick={() => nav(`/food/recipe/${r.id}`)}>View recipe</button>
        <button className="btn sm primary grow" onClick={async () => { await act(`Logged 1 serving to ${MEAL_LABEL[meal]}`, () => logRecipe(today, meal, r, 1)); askRating({ key: r.id, name: r.name, date: today }); }}>Log it</button>
      </div>
    </div>
  );
}

export function RecipeDetail({ id, meal: meal0, date, servings: s0 }: { id: string; meal?: Meal; date?: string; servings?: number }) {
  const today = useToday();
  const recipes = useLiveQuery(() => allRecipes(), []);
  const l = useLiveQuery(() => foodLookup(), []);
  const favs = useLiveQuery(() => favorites(), []) ?? [];
  const ratings = useLiveQuery(() => db.ratings.where('key').equals(id).toArray(), [id]) ?? [];
  const r = recipes?.find((x) => x.id === id);
  const [servings, setServings] = useState<number>(0);
  const [logOpen, setLogOpen] = useState(false);
  const [meal, setMeal] = useState<Meal>(meal0 ?? 'lunch');
  const [logN, setLogN] = useState<number | ''>(s0 ?? 1);
  useEffect(() => { if (r && !servings) setServings(r.servings); }, [r]);
  if (!recipes || !l) return null;
  if (!r) return <div><SubHeader title="Recipe" /><Empty>Recipe not found.</Empty></div>;
  if (r.restaurant) return <RestaurantDetail r={r} fav={favs.includes(r.id)} myRating={ratings.at(-1)?.rating} meal0={meal0} date={date ?? today} />;
  const n = servings || r.servings;
  const k = n / r.servings;
  const m = recipeMacros(r, l);
  const myRating = ratings.at(-1)?.rating;
  return (
    <div>
      <SubHeader title={r.name} right={r.custom ? <button className="icon-btn" onClick={() => nav(`/food/recipe/${r.id}/edit`)}><Icon name="edit" /></button> : undefined} />
      <div className="card accent">
        <div className="b">{r.servingSize}</div>
        <div className="small muted">Makes {r.servings} serving{r.servings === 1 ? '' : 's'} | Prep {r.prepMin} min | Cook {r.cookMin} min</div>
        <div className="grid4 mt center">
          <div><div className="big-key" style={{ fontSize: 26, color: 'var(--protein)' }}>{Math.round(m.p)}</div><div className="small muted">g protein</div></div>
          <div><div className="big-key" style={{ fontSize: 26 }}>{Math.round(m.kcal)}</div><div className="small muted">cal</div></div>
          <div><div className="big-key" style={{ fontSize: 26, color: 'var(--carbs)' }}>{Math.round(m.c)}</div><div className="small muted">g carbs</div></div>
          <div><div className="big-key" style={{ fontSize: 26, color: 'var(--fat)' }}>{Math.round(m.f)}</div><div className="small muted">g fat</div></div>
        </div>
        <div className="small muted center">per serving</div>
        <div className="row wrap mt" style={{ gap: 6 }}>{r.tags.map((t) => <span key={t} className="chip">{t}</span>)}</div>
      </div>
      <div className="col mb" style={{ gap: 8 }}>
        <button className="btn primary block" onClick={() => setLogOpen(true)}><Icon name="plus" size={18} />Log a serving</button>
        <button className="btn block" onClick={async () => {
          const ws = weekStart(today);
          for (const ing of r.ingredients) { const f = ingFood(l, ing); await db.groceryItems.add({ weekStart: ws, name: f?.name ?? ing.amount, foodKey: f?.key ?? (f?.id != null ? `id:${f.id}` : undefined), servings: (ing.servings * n) / r.servings, amount: scaleAmount(ing.amount, k) }); }
          toast('Ingredients added to this week\'s grocery list');
        }}><Icon name="cart" size={18} />Add ingredients to grocery list</button>
      </div>
      <div className="row mb" style={{ gap: 8 }}>
        <button className={`btn sm ${favs.includes(r.id) ? 'primary' : ''}`} onClick={() => toggleFavorite(r.id)}><Icon name="star" size={16} />{favs.includes(r.id) ? 'Favorite' : 'Favorite'}</button>
        <div className="row grow" style={{ gap: 4, justifyContent: 'flex-end' }}>{[1, 2, 3, 4, 5].map((x) => <button key={x} className={`btn sm ${myRating === x ? 'primary' : ''}`} style={{ padding: '0 10px' }} onClick={async () => { await db.ratings.add({ key: r.id, name: r.name, date: today, rating: x, tags: [] }); toast('Rated'); }}>{x}</button>)}</div>
      </div>
      <div className="card">
        <div className="row between mb"><h2>Ingredients</h2>
          <div className="row" style={{ gap: 6 }}><button className="icon-btn" onClick={() => setServings(Math.max(1, n - 1))} aria-label="Fewer servings"><Icon name="minus" size={18} /></button><span className="b" style={{ minWidth: 70, textAlign: 'center' }}>{n} serving{n === 1 ? '' : 's'}</span><button className="icon-btn" onClick={() => setServings(n + 1)} aria-label="More servings"><Icon name="plus" size={18} /></button></div></div>
        <div className="list">
          {r.ingredients.map((ing, i) => { const f = ingFood(l, ing); const g = recipeGrams(r, l, i, n); return (
            <div key={i} className="li"><div className="grow"><div style={{ fontSize: 16 }}>{scaleAmount(ing.amount, k)}</div><div className="small muted">{[g != null ? `${g} g` : null, f?.store && f.store !== 'Any' ? f.store : null].filter(Boolean).join(' | ')}</div></div></div>); })}
        </div>
      </div>
      <div className="card">
        <h2 className="mb">Steps</h2>
        <ol style={{ paddingLeft: 22, margin: 0 }}>{r.steps.map((s, i) => <li key={i} style={{ fontSize: 16, lineHeight: 1.55, marginBottom: 10 }}>{s}</li>)}</ol>
      </div>
      <div className="card small"><b>Storage:</b> {r.storage}</div>
      <Sheet open={logOpen} onClose={() => setLogOpen(false)} title="Log a serving">
        <div className="col">
          <select className="input" value={meal} onChange={(e) => setMeal(e.target.value as Meal)}>{MEALS.map((x) => <option key={x} value={x}>{MEAL_LABEL[x]}</option>)}</select>
          <label className="field">Number of servings<NumInput value={logN} onChange={setLogN} /></label>
          <div className="small muted">{Math.round(m.kcal * (+logN || 0))} cal | {Math.round(m.p * (+logN || 0))} g protein</div>
          <button className="btn primary" disabled={!logN} onClick={async () => { await act(`Logged ${r.name}`, () => logRecipe(date ?? today, meal, r, +logN)); setLogOpen(false); askRating({ key: r.id, name: r.name, date: date ?? today }); }}>Log to {MEAL_LABEL[meal]}</button>
        </div>
      </Sheet>
    </div>
  );
}

function RestaurantDetail({ r, fav, myRating, meal0, date }: { r: Recipe; fav: boolean; myRating?: number; meal0?: Meal; date: string }) {
  const info = r.restaurant!;
  const m = r.macros ?? { kcal: 0, p: 0, c: 0, f: 0 };
  const [meal, setMeal] = useState<Meal>(meal0 ?? mealForTime());
  const [orders, setOrders] = useState(1);
  const photos = useLiveQuery(() => db.receipts.where('recipeId').equals(r.id).toArray(), [r.id]) ?? [];
  const urls = useMemo(() => photos.map((p) => URL.createObjectURL(p.blob)), [photos]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  const today = useToday();
  return (
    <div>
      <SubHeader title={info.name} right={<button className="icon-btn" onClick={() => nav(`/food/receipt?edit=${encodeURIComponent(r.id)}`)} aria-label="Edit order"><Icon name="edit" /></button>} />
      <div className="card accent">
        <div className="b" style={{ fontSize: 17 }}>{r.name}</div>
        <div className="small muted">1 order | {info.timesOrdered ? `ordered ${info.timesOrdered} time${info.timesOrdered === 1 ? '' : 's'}` : 'not logged yet'}{info.lastHad ? ` | last had ${fmtShort(info.lastHad)}` : ''}</div>
        <div className="grid4 mt center">
          <div><div className="big-key" style={{ fontSize: 26, color: 'var(--protein)' }}>{Math.round(m.p)}</div><div className="small muted">g protein</div></div>
          <div><div className="big-key" style={{ fontSize: 26 }}>{Math.round(m.kcal)}</div><div className="small muted">cal</div></div>
          <div><div className="big-key" style={{ fontSize: 26, color: 'var(--carbs)' }}>{Math.round(m.c)}</div><div className="small muted">g carbs</div></div>
          <div><div className="big-key" style={{ fontSize: 26, color: 'var(--fat)' }}>{Math.round(m.f)}</div><div className="small muted">g fat</div></div>
        </div>
        <div className="small muted center">per order{info.items.some((i) => i.confidence) ? ' (estimates)' : ''}</div>
      </div>
      <div className="card col">
        <div className="row between"><span className="b">Log</span>
          <div className="row" style={{ gap: 6 }}>{[0.5, 1, 1.5].map((n) => <button key={n} className={`btn sm ${orders === n ? 'primary' : ''}`} onClick={() => setOrders(n)}>{n} order{n === 1 ? '' : 's'}</button>)}</div></div>
        <select className="input" value={meal} onChange={(e) => setMeal(e.target.value as Meal)}>{MEALS.map((x) => <option key={x} value={x}>{MEAL_LABEL[x]}</option>)}</select>
        <button className="btn primary block big-btn" onClick={async () => { await act(`Logged ${orders} order${orders === 1 ? '' : 's'} to ${MEAL_LABEL[meal]}`, () => logRecipe(date, meal, r, orders)); askRating({ key: r.id, name: r.name, date }); }}><Icon name="plus" size={18} />Log {Math.round(m.kcal * orders)} cal, {Math.round(m.p * orders)} g protein</button>
      </div>
      <div className="row mb" style={{ gap: 8 }}>
        <button className={`btn sm ${fav ? 'primary' : ''}`} onClick={() => toggleFavorite(r.id)}><Icon name="star" size={16} />Favorite</button>
        <div className="row grow" style={{ gap: 4, justifyContent: 'flex-end' }}>{[1, 2, 3, 4, 5].map((x) => <button key={x} className={`btn sm ${myRating === x ? 'primary' : ''}`} style={{ padding: '0 10px' }} onClick={async () => { await db.ratings.add({ key: r.id, name: r.name, date: today, rating: x, tags: [] }); toast('Rated'); }}>{x}</button>)}</div>
      </div>
      {!fav && <div className="small muted mb">Restaurant meals only show up in "Suggest a meal" when you favorite them.</div>}
      <div className="card">
        <h2 className="mb">Order it like this</h2>
        <ol style={{ paddingLeft: 22, margin: 0 }}>{orderText(info.items).map((t, i) => <li key={i} style={{ fontSize: 17, lineHeight: 1.5, marginBottom: 8 }}>{t}</li>)}</ol>
      </div>
      <div className="card">
        <h2 className="mb">Items</h2>
        <div className="list">{info.items.map((it, i) => { const k = it.qty * it.portion; return (
          <div key={i} className="li" style={{ alignItems: 'flex-start' }}>
            <div className="grow" style={{ minWidth: 0 }}>
              <div style={{ fontSize: 16 }}>{it.qty} x {it.name}{it.portion !== 1 ? ` (${Math.round(it.portion * 100)}%)` : ''}</div>
              {it.modifiers.length > 0 && <div className="small muted">{it.modifiers.join(', ')}</div>}
              {it.note && <div className="small muted">{it.confidence ? `Estimate (${it.confidence}): ` : ''}{it.note}</div>}
            </div>
            <div className="right"><div className="b num">{Math.round(it.macros.kcal * k)} cal</div><div className="small num" style={{ color: 'var(--protein)' }}>{Math.round(it.macros.p * k)} g P</div></div>
          </div>); })}</div>
        <div className="small muted mt">Each item is also in My Foods as "{info.name} - ..." so you can mix and match.</div>
      </div>
      {urls.length > 0 && <div className="card"><h2 className="mb">Receipt</h2><div className="row wrap" style={{ gap: 8 }}>{urls.map((u, i) => <img key={i} src={u} alt="Receipt" style={{ maxWidth: '100%', borderRadius: 10 }} />)}</div></div>}
    </div>
  );
}

export function RecipeEditor({ id }: { id?: string }) {
  const existing = useLiveQuery(async () => (id ? db.recipes.get(id) : undefined), [id]);
  const l = useLiveQuery(() => foodLookup(), []);
  const [r, setR] = useState<Recipe>({ id: `my-${Date.now()}`, name: '', tags: ['Dinner'], servings: 4, servingSize: '1 serving = 1 plate', prepMin: 10, cookMin: 20, ingredients: [], steps: [''], storage: 'Fridge 3-4 days.', custom: true });
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Food[]>([]);
  useEffect(() => { if (existing) setR(existing); }, [existing]);
  useEffect(() => { let on = true; (async () => {
    if (q.length < 2) { setHits([]); return; }
    const mine = (await db.foods.toArray()).filter((f) => f.name.toLowerCase().includes(q.toLowerCase())).slice(0, 6);
    const gen = (await searchUsda(q, 6)).map((u) => usdaToFood(u));
    if (on) setHits([...mine, ...gen]);
  })(); return () => { on = false; }; }, [q]);
  if (!l) return null;
  const m = recipeMacros(r, l);
  const addIng = async (f: Food) => {
    const fid = f.id ?? (await db.foods.add({ ...f }));
    const ing: RecipeIngredient = { food: f.key ?? '', foodId: f.key ? undefined : fid, servings: 1, amount: `1 x ${f.serving.label ?? f.name}`, grams: f.serving.grams };
    setR({ ...r, ingredients: [...r.ingredients, ing] }); setQ('');
  };
  return (
    <div>
      <SubHeader title={id ? 'Edit recipe' : 'New recipe'} />
      <div className="card col">
        <input className="input" placeholder="Recipe name (e.g. Mom's chicken and rice)" value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} />
        <div className="grid3">
          <label className="field">Servings<NumInput value={r.servings} onChange={(v) => setR({ ...r, servings: +v || 1 })} /></label>
          <label className="field">Prep min<NumInput value={r.prepMin} onChange={(v) => setR({ ...r, prepMin: +v || 0 })} /></label>
          <label className="field">Cook min<NumInput value={r.cookMin} onChange={(v) => setR({ ...r, cookMin: +v || 0 })} /></label>
        </div>
        <input className="input" placeholder="Serving size, e.g. 1 serving = 1 bowl, about 450 g" value={r.servingSize} onChange={(e) => setR({ ...r, servingSize: e.target.value })} />
        <div className="row wrap" style={{ gap: 6 }}>{ALL_TAGS.map((t) => <button key={t} className={`chip ${r.tags.includes(t) ? 'on' : ''}`} onClick={() => setR({ ...r, tags: r.tags.includes(t) ? r.tags.filter((x) => x !== t) : [...r.tags, t] })}>{t}</button>)}</div>
      </div>
      <div className="card">
        <h2 className="mb">Ingredients (whole recipe)</h2>
        <div className="list">{r.ingredients.map((ing, i) => { const f = ingFood(l, ing); return (
          <div key={i} className="li" style={{ flexWrap: 'wrap' }}>
            <div className="grow" style={{ minWidth: 160 }}><input className="input" value={ing.amount} onChange={(e) => setR({ ...r, ingredients: r.ingredients.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)) })} /><div className="small muted">{f?.name} | 1 serving = {f?.serving.label}</div></div>
            <div style={{ width: 80 }}><NumInput value={ing.servings} onChange={(v) => setR({ ...r, ingredients: r.ingredients.map((x, j) => (j === i ? { ...x, servings: +v || 0, grams: f?.serving.grams ? f.serving.grams * (+v || 0) : x.grams } : x)) })} /><div className="tiny muted center">servings</div></div>
            <button className="icon-btn plain" onClick={() => setR({ ...r, ingredients: r.ingredients.filter((_, j) => j !== i) })}><Icon name="x" size={18} /></button>
          </div>); })}</div>
        <input className="input mt" placeholder="Add ingredient (search the food database)" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="col mt" style={{ gap: 4 }}>{hits.map((f, i) => <button key={i} className="btn sm" style={{ justifyContent: 'flex-start' }} onClick={() => addIng(f)}>{f.name}<span className="muted small"> | {Math.round(f.macros.kcal)} cal</span></button>)}</div>
      </div>
      <div className="card col">
        <h2>Steps</h2>
        {r.steps.map((s, i) => <div key={i} className="row"><span className="badge-num">{i + 1}</span><textarea className="input" style={{ minHeight: 60 }} value={s} onChange={(e) => setR({ ...r, steps: r.steps.map((x, j) => (j === i ? e.target.value : x)) })} /></div>)}
        <button className="btn sm" onClick={() => setR({ ...r, steps: [...r.steps, ''] })}><Icon name="plus" size={16} />Step</button>
        <label className="field">Storage notes<input className="input" value={r.storage} onChange={(e) => setR({ ...r, storage: e.target.value })} /></label>
      </div>
      <div className="card small"><b>Per serving (calculated):</b> {Math.round(m.kcal)} cal | {Math.round(m.p)} g protein | {Math.round(m.c)} C | {Math.round(m.f)} F</div>
      <button className="btn primary block" disabled={!r.name || !r.ingredients.length} onClick={async () => { await db.recipes.put({ ...r, steps: r.steps.filter(Boolean), macros: m }); toast('Recipe saved'); nav(`/food/recipe/${r.id}`, true); }}>Save recipe</button>
      {id && <button className="btn ghost danger block mt" onClick={async () => { if (!confirm(`Delete the recipe "${r.name}"? This can't be undone.`)) return; await db.recipes.delete(id); nav('/food/recipes', true); }}>Delete recipe</button>}
    </div>
  );
}

// ---------------- Weekly plan (optional) ----------------
export function WeeklyPlan({ week }: { week: string }) {
  const today = useToday();
  const [which, setWhich] = useState(week);
  const ws = wsFor(today, which);
  const plan = useLiveQuery(() => db.recipePlans.get(ws), [ws]);
  const recipes = useLiveQuery(() => allRecipes(), []) ?? [];
  const l = useLiveQuery(() => foodLookup(), []);
  const [pick, setPick] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [meal, setMeal] = useState<Meal>('lunch');
  const days = weekDates(ws);
  const p: RecipePlan = plan ?? { weekStart: ws, days: {} };
  const save = (np: RecipePlan) => db.recipePlans.put(np);
  return (
    <div>
      <SubHeader title="Weekly plan" />
      <Seg value={which} onChange={setWhich} options={[{ v: 'this', label: 'This week' }, { v: 'next', label: 'Next week' }]} />
      <p className="small muted">Optional. Nothing is planned unless you add it. Grocery List and Prep Day are built from this.</p>
      {l && days.map((d) => {
        const items = p.days[d] ?? [];
        return (
          <div key={d} className="card">
            <div className="row between"><h3>{DOW_SHORT[dow(d)]} {fmtShort(d)}</h3><button className="btn sm" onClick={() => setPick(d)}><Icon name="plus" size={16} />Add recipe</button></div>
            {items.map((it, i) => { const r = recipes.find((x) => x.id === it.recipeId); return r ? (
              <div key={i} className="li"><button className="grow" style={{ background: 'none', border: 0, textAlign: 'left', color: 'var(--text)', padding: 0 }} onClick={() => nav(`/food/recipe/${r.id}`)}><div>{r.name}</div><div className="small muted">{MEAL_LABEL[it.meal]} | {fmtServ(it.servings)} serving{it.servings === 1 ? '' : 's'} | {Math.round(recipeMacros(r, l).p * it.servings)} g protein</div></button>
                <button className="icon-btn plain" onClick={() => save({ ...p, days: { ...p.days, [d]: items.filter((_, j) => j !== i) } })}><Icon name="x" size={18} /></button></div>) : null; })}
          </div>
        );
      })}
      <div className="row" style={{ gap: 8 }}><button className="btn grow" onClick={() => nav(`/food/grocery?week=${which}`)}><Icon name="cart" size={18} />Grocery List</button><button className="btn grow" onClick={() => nav(`/food/prep?week=${which}`)}><Icon name="bowl" size={18} />Prep Day</button></div>
      <Sheet open={!!pick} onClose={() => setPick(null)} title={pick ? `Add to ${DOW_SHORT[dow(pick)]} ${fmtShort(pick)}` : ''}>
        <div className="col">
          <select className="input" value={meal} onChange={(e) => setMeal(e.target.value as Meal)}>{MEALS.map((x) => <option key={x} value={x}>{MEAL_LABEL[x]}</option>)}</select>
          <input className="input" placeholder="Search recipes" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="list">{recipes.filter((r) => r.name.toLowerCase().includes(q.toLowerCase())).map((r) => <button key={r.id} className="li" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left', color: 'var(--text)' }} onClick={() => { const items = p.days[pick!] ?? []; save({ ...p, days: { ...p.days, [pick!]: [...items, { recipeId: r.id, servings: 1, meal }] } }); setPick(null); setQ(''); }}><span className="grow">{r.name}</span><Icon name="plus" size={18} /></button>)}</div>
        </div>
      </Sheet>
    </div>
  );
}

// ---------------- Grocery List ----------------
export function GroceryScreen({ week }: { week: string }) {
  const today = useToday();
  const [which, setWhich] = useState(week);
  const ws = wsFor(today, which);
  const plan = useLiveQuery(() => db.recipePlans.get(ws), [ws]);
  const extras = useLiveQuery(() => db.groceryItems.where('weekStart').equals(ws).toArray(), [ws]) ?? [];
  const pantry = useLiveQuery(() => db.pantry.toArray(), []) ?? [];
  const checks = useLiveQuery(() => db.groceryChecks.where('key').startsWith(ws).toArray(), [ws]) ?? [];
  const recipes = useLiveQuery(() => allRecipes(), []) ?? [];
  const l = useLiveQuery(() => foodLookup(), []);
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const [includeAll, setIncludeAll] = useState(false);
  const [add, setAdd] = useState({ name: '', amount: '', store: 'Publix', section: 'other' });
  if (!l || !settings) return <FoodHeader active="grocery" />;
  const lines = buildGrocery(plan, extras, recipes, l, pantry).filter((x) => !x.have);
  const checked = new Set(checks.filter((c) => c.checked).map((c) => c.key));
  const isChecked = (k: string) => checked.has(`${ws}:${k}`);
  const forText = includeAll ? lines : lines.filter((x) => !isChecked(x.key));
  const title = `Groceries - week of ${fmtShort(ws)}`;
  const text = groceryText(forText, title);
  const share = async () => {
    try { if (navigator.share) await navigator.share({ title, text }); else { await navigator.clipboard.writeText(text); toast('Copied'); } }
    catch (e: any) { if (e?.name !== 'AbortError') { await navigator.clipboard.writeText(text).catch(() => {}); toast('Copied'); } }
  };
  const sendMom = () => {
    if (!settings.momPhone) { toast("Add Mom's phone in Settings first"); nav('/settings/food'); return; }
    location.href = `sms:${settings.momPhone.replace(/[^\d+]/g, '')}&body=${encodeURIComponent(text)}`;
  };
  const stores = [...new Set(lines.map((x) => x.store))].sort();
  return (
    <div>
      <div className="no-print"><FoodHeader active="grocery" /></div>
      <div className="no-print">
        <Seg value={which} onChange={setWhich} options={[{ v: 'this', label: 'This week' }, { v: 'next', label: 'Next week' }]} />
        <button className="btn primary block mt" onClick={sendMom}><Icon name="message" size={18} />Send to Mom</button>
        <div className="grid2 mt">
          <button className="btn" onClick={share}><Icon name="share" size={18} />Share</button>
          <button className="btn" onClick={() => window.print()}><Icon name="printer" size={18} />Save as PDF / Print</button>
        </div>
        <label className="row small mt"><input type="checkbox" checked={includeAll} onChange={(e) => setIncludeAll(e.target.checked)} style={{ width: 22, height: 22 }} />Include checked items when sending</label>
        <div className="row mt" style={{ gap: 6 }}><button className="btn sm ghost" onClick={() => nav(`/food/plan?week=${which}`)}>Weekly plan</button><button className="btn sm ghost" onClick={() => nav('/food/pantry')}>Already have at home</button></div>
      </div>
      <h1 className="print-only">{title}</h1>
      {!lines.length && <Empty>Your list is empty. Add recipes to the weekly plan, tap "Add to grocery list" on a recipe, or add items below.</Empty>}
      {stores.map((s) => (
        <div key={s} className="card">
          <h2 className="mb">{s.toUpperCase()}</h2>
          {[...new Set(lines.filter((x) => x.store === s).map((x) => x.section))].map((sec) => (
            <div key={sec} className="mb">
              <div className="small muted b" style={{ textTransform: 'uppercase', letterSpacing: '0.05em' }}>{sec}</div>
              {lines.filter((x) => x.store === s && x.section === sec).map((x) => {
                const on = isChecked(x.key);
                return (
                  <div key={x.key} className="li" style={{ opacity: on ? 0.5 : 1 }}>
                    <button className={`check no-print ${on ? 'on' : ''}`} onClick={() => db.groceryChecks.put({ key: `${ws}:${x.key}`, checked: !on })} aria-label="Check off"><Icon name="check" size={22} /></button>
                    <div className="grow" style={{ textDecoration: on ? 'line-through' : undefined, fontSize: 16 }}><b>{x.amount}</b> {x.name}</div>
                    {x.manualId != null && <button className="icon-btn plain no-print" onClick={() => act(`Removed ${x.name}`, () => db.groceryItems.delete(x.manualId!))}><Icon name="trash" size={18} /></button>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ))}
      <div className="card col no-print">
        <h3>+ Add item</h3>
        <div className="grid2"><input className="input" placeholder="Item" value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} /><input className="input" placeholder="Amount (e.g. 2 lb)" value={add.amount} onChange={(e) => setAdd({ ...add, amount: e.target.value })} /></div>
        <div className="grid2"><select className="input" value={add.store} onChange={(e) => setAdd({ ...add, store: e.target.value })}><option>Publix</option><option>Costco</option></select>
          <select className="input" value={add.section} onChange={(e) => setAdd({ ...add, section: e.target.value })}>{['meat', 'dairy', 'produce', 'bread', 'frozen', 'pantry', 'snacks', 'drinks', 'other'].map((x) => <option key={x}>{x}</option>)}</select></div>
        <button className="btn" disabled={!add.name} onClick={async () => { await db.groceryItems.add({ weekStart: ws, ...add }); setAdd({ ...add, name: '', amount: '' }); }}>Add</button>
      </div>
    </div>
  );
}

// ---------------- Prep Day ----------------
export function PrepScreen({ week }: { week: string }) {
  const today = useToday();
  const [which, setWhich] = useState(week);
  const ws = wsFor(today, which);
  const plan = useLiveQuery(() => db.recipePlans.get(ws), [ws]);
  const recipes = useLiveQuery(() => allRecipes(), []) ?? [];
  const done = useLiveQuery(() => getKV<string[]>(`prep:${ws}`, []), [ws]) ?? [];
  const p = buildPrep(plan, recipes);
  const toggle = (id: string) => setKV(`prep:${ws}`, done.includes(id) ? done.filter((x) => x !== id) : [...done, id]);
  return (
    <div>
      <SubHeader title="Prep Day" />
      <Seg value={which} onChange={setWhich} options={[{ v: 'this', label: 'This week' }, { v: 'next', label: 'Next week' }]} />
      {!p.tasks.length && <Empty>Add recipes to the weekly plan first. <button className="btn sm mt" onClick={() => nav(`/food/plan?week=${which}`)}>Open weekly plan</button></Empty>}
      {p.tasks.length > 0 && (
        <>
          <div className="card accent mt"><div className="b" style={{ fontSize: 18 }}>Sunday prep: about {p.total} min</div><div className="small muted">Start the rice cooker and oven first, then do stove work while they run.{p.total > 90 ? ' Over 90 min: move a recipe to Wednesday night.' : ''}</div></div>
          <div className="card list">{p.tasks.map((t) => (
            <button key={t.id} className="li" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left', color: 'var(--text)' }} onClick={() => toggle(t.id)}>
              <span className={`check ${done.includes(t.id) ? 'on' : ''}`}><Icon name="check" size={22} /></span>
              <div className="grow"><div style={{ fontSize: 16, textDecoration: done.includes(t.id) ? 'line-through' : undefined }}>{t.text}</div><div className="small muted">~{t.min} min{t.fresh ? ' | mid-week (salmon and eggs keep 3-4 days)' : ''}</div></div>
            </button>))}</div>
          {p.containers.length > 0 && <><h3 className="mb">Containers</h3><div className="card list">{p.containers.map((c, i) => <div key={i} className="li"><span className="chip">{c.day}</span><div className="grow">{c.text}{c.fresh && <div className="small" style={{ color: 'var(--fat)' }}>Cook fresh mid-week</div>}</div></div>)}</div></>}
        </>
      )}
    </div>
  );
}

export function PantryScreen() {
  const items = useLiveQuery(() => db.pantry.toArray(), []) ?? [];
  const [n, setN] = useState('');
  return (
    <div>
      <SubHeader title="Already have at home" />
      <div className="row mb"><input className="input" placeholder="Add item (e.g. Peanut butter)" value={n} onChange={(e) => setN(e.target.value)} /><button className="btn" disabled={!n} onClick={async () => { await db.pantry.add({ name: n, have: true }); setN(''); }}>Add</button></div>
      <div className="card list">{items.map((i) => <div key={i.id} className="li"><button className={`check ${i.have ? 'on' : ''}`} onClick={() => db.pantry.update(i.id!, { have: !i.have })}><Icon name="check" size={18} /></button><span className="grow">{i.name}</span><button className="icon-btn plain" onClick={() => act(`Removed ${i.name}`, () => db.pantry.delete(i.id!))}><Icon name="trash" size={18} /></button></div>)}</div>
      <p className="tiny muted">Checked items are left off the grocery list.</p>
    </div>
  );
}

// ---------------- sushi mode ----------------
const SUSHI = [
  { id: 'sar', name: 'Salmon avocado roll, 6 pc', kcal: 250, p: 10, c: 38, f: 7, tip: 'Go-to' },
  { id: 'miso', name: 'Miso soup', kcal: 40, p: 3, c: 5, f: 1, tip: 'Order first' },
  { id: 'edamame', name: 'Edamame, 1 cup', kcal: 190, p: 17, c: 14, f: 8, tip: 'Order first' },
  { id: 'sashimi', name: 'Salmon sashimi, 1 pc', kcal: 35, p: 6, c: 0, f: 1.5, tip: '' },
  { id: 'nigiri', name: 'Salmon nigiri, 1 pc', kcal: 60, p: 5, c: 9, f: 1, tip: '' },
  { id: 'roll', name: 'Basic salmon roll, 6 pc', kcal: 225, p: 10, c: 36, f: 5, tip: '' },
  { id: 'special', name: 'Specialty / tempura roll (salmon)', kcal: 450, p: 12, c: 55, f: 20, tip: 'Max one' },
];
export function SushiScreen() {
  const today = useToday();
  const ctx = useCtx(today);
  const engine = useEngine(today);
  const ev = useLiveQuery(() => db.events.filter((e) => e.type === 'sushi' && e.start <= today && e.end >= today).first(), [today]);
  const counts = useLiveQuery(() => getKV<Record<string, number>>(`sushi:${today}`, {}), [today]) ?? {};
  const diary = useLiveQuery(() => db.diary.where('date').equals(today).toArray(), [today]) ?? [];
  if (!ctx) return null;
  const plans = buildPlans(ctx, [today]);
  const t = targetsFor(ctx.settings, plans[today], engine);
  const eaten = sumMacros(diary);
  const tot = SUSHI.reduce((a, s) => { const n = counts[s.id] ?? 0; return { kcal: a.kcal + s.kcal * n, p: a.p + s.p * n, c: a.c + s.c * n, f: a.f + s.f * n }; }, { kcal: 0, p: 0, c: 0, f: 0 });
  const left = { kcal: t.kcal - eaten.kcal, p: t.p - eaten.p };
  const set = (id: string, n: number) => setKV(`sushi:${today}`, { ...counts, [id]: Math.max(0, n) });
  return (
    <div>
      <SubHeader title="Sushi mode" />
      {!ev ? (
        <div className="card accent col"><div className="b">Sushi tonight?</div><div className="small muted">Keep breakfast and lunch protein-forward and a bit lighter on carbs and fat (never skip meals). The rest is saved for dinner.</div>
          <button className="btn primary" onClick={async () => { await db.events.add({ type: 'sushi', title: 'Sushi dinner', start: today, end: today }); toast('Sushi tonight is on'); }}>Sushi tonight</button></div>
      ) : <div className="card good small">Sushi tonight is on. Use Suggest a meal for protein-forward breakfast and lunch.</div>}
      <div className="card">
        <div className="row between"><div><div className="small muted">Left for dinner</div><div className="big-num num">{Math.round(left.kcal)}<span className="small muted"> kcal</span></div><div className="small num" style={{ color: 'var(--protein)' }}>{Math.round(left.p)} g protein</div></div>
          <div className="right"><div className="small muted">Ordered so far</div><div className="big-num num">{Math.round(tot.kcal)}</div><div className="small num" style={{ color: 'var(--protein)' }}>{Math.round(tot.p)} g P</div></div></div>
        <div className="mt"><Bar value={tot.kcal} goal={Math.max(1, left.kcal)} color={tot.kcal > left.kcal ? 'var(--fat)' : 'var(--accent)'} /></div>
      </div>
      <div className="card small"><b>Order tip:</b> miso + edamame first, then salmon avocado rolls and salmon nigiri. Max one tempura or specialty roll (never shrimp tempura). Salmon items only.</div>
      <div className="card list">
        {SUSHI.map((s) => (
          <div key={s.id} className="li">
            <div className="grow"><div className="small b">{s.name}</div><div className="tiny muted">~{s.kcal} kcal, {s.p} g P{s.tip ? ` | ${s.tip}` : ''}</div></div>
            <button className="icon-btn" onClick={() => set(s.id, (counts[s.id] ?? 0) - 1)}><Icon name="minus" size={18} /></button>
            <span className="b num center" style={{ width: 28 }}>{counts[s.id] ?? 0}</span>
            <button className="icon-btn" style={{ color: 'var(--accent)' }} disabled={s.id === 'special' && (counts.special ?? 0) >= 1} onClick={() => set(s.id, (counts[s.id] ?? 0) + 1)}><Icon name="plus" size={18} /></button>
          </div>
        ))}
      </div>
      <button className="btn primary block" disabled={!tot.kcal} onClick={async () => { await quickAdd(today, 'dinner', 'Sushi dinner (approx.)', Math.round(tot.p), Math.round(tot.c), Math.round(tot.f)); await setKV(`sushi:${today}`, {}); toast('Logged to dinner'); nav('/food'); }}>Log to dinner</button>
      <p className="tiny muted mt">All values are approximate.</p>
    </div>
  );
}

// ---------------- what I like ----------------
export function LikesScreen() {
  const ratings = useLiveQuery(() => db.ratings.toArray(), []) ?? [];
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const [newDis, setNewDis] = useState(''); const [newLike, setNewLike] = useState('');
  const keys = [...new Set(ratings.map((r) => r.key))];
  const rows = keys.map((k) => ({ k, name: ratings.filter((r) => r.key === k).at(-1)!.name, ...ratingOf(ratings, k) })).sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0));
  const tagCounts: Record<string, number> = {};
  for (const r of ratings) for (const t of r.tags) tagCounts[t] = (tagCounts[t] ?? 0) + 1;
  if (!settings) return null;
  return (
    <div>
      <SubHeader title="What I like" />
      <div className="card"><h3 className="mb">Top-rated</h3>{rows.filter((r) => (r.avg ?? 0) >= 4).slice(0, 10).map((r) => <div key={r.k} className="row between small" style={{ padding: '4px 0' }}><span className="ellip">{r.name}</span><span className="b num">{r.avg!.toFixed(1)} ({r.n})</span></div>)}{!rows.some((r) => (r.avg ?? 0) >= 4) && <Empty>Rate meals after logging and they'll show up here.</Empty>}</div>
      <div className="card"><h3 className="mb">Never again (rated 1)</h3><div className="small muted">{rows.filter((r) => r.last === 1).map((r) => r.name).join(', ') || 'None'}</div></div>
      <div className="card"><h3 className="mb">Tags</h3><div className="row wrap" style={{ gap: 6 }}>{Object.entries(tagCounts).sort((a, b) => b[1] - a[1]).map(([t, n]) => <span key={t} className="chip">{t} x{n}</span>)}{!Object.keys(tagCounts).length && <span className="small muted">No tags yet.</span>}</div></div>
      <div className="card">
        <h3 className="mb">Likes</h3>
        <div className="row wrap" style={{ gap: 6 }}>{settings.likes.map((l) => <button key={l} className="chip good" onClick={() => db.settings.put({ ...settings, likes: settings.likes.filter((x) => x !== l) })}>{l} <Icon name="x" size={12} /></button>)}</div>
        <div className="row mt"><input className="input" placeholder="Add a like" value={newLike} onChange={(e) => setNewLike(e.target.value)} /><button className="btn" disabled={!newLike} onClick={() => { db.settings.put({ ...settings, likes: [...settings.likes, newLike.toLowerCase()] }); setNewLike(''); }}>Add</button></div>
      </div>
      <div className="card">
        <h3 className="mb">Dislikes (auto-filtered)</h3>
        <div className="small muted mb">Any food, plan suggestion or AI meal containing these is filtered out. Salmon is the only seafood allowed.</div>
        <div className="row wrap" style={{ gap: 6 }}>{settings.dislikes.map((l) => <button key={l} className="chip bad" onClick={() => db.settings.put({ ...settings, dislikes: settings.dislikes.filter((x) => x !== l) })}>{l} <Icon name="x" size={12} /></button>)}</div>
        <div className="row mt"><input className="input" placeholder="Add a dislike" value={newDis} onChange={(e) => setNewDis(e.target.value)} /><button className="btn" disabled={!newDis} onClick={() => { db.settings.put({ ...settings, dislikes: [...settings.dislikes, newDis.toLowerCase()] }); setNewDis(''); }}>Add</button></div>
        <button className="btn sm ghost mt" onClick={() => db.settings.put({ ...settings, dislikes: DEFAULT_DISLIKES })}>Reset to survey defaults</button>
      </div>
    </div>
  );
}

// ---------------- reports ----------------
export function ReportsScreen() {
  const today = useToday();
  const ctx = useCtx(today);
  const engine = useEngine(today);
  const diary = useLiveQuery(() => db.diary.where('date').aboveOrEqual(addDays(today, -90)).toArray(), [today]) ?? [];
  const [range, setRange] = useState<'7' | '28'>('7');
  if (!ctx) return null;
  const tot = dailyTotals(diary);
  const n = +range;
  const dates = Array.from({ length: n }, (_, i) => addDays(today, -(n - 1) + i));
  const plans = buildPlans(ctx, dates);
  const logged = dates.filter((d) => tot[d]?.kcal > 0);
  const avg = (k: 'kcal' | 'p' | 'c' | 'f') => (logged.length ? logged.reduce((a, d) => a + tot[d][k], 0) / logged.length : 0);
  const onTarget = logged.filter((d) => tot[d].p >= 160).length;
  const st = streak(Object.keys(tot).filter((d) => tot[d].kcal > 0), () => true, today);
  return (
    <div>
      <SubHeader title="Nutrition reports" />
      <Seg value={range} onChange={setRange} options={[{ v: '7', label: 'Week' }, { v: '28', label: '4 weeks' }]} />
      <div className="grid2 mt">
        <div className="card tight"><div className="tiny muted">Avg protein</div><div className="big-num num" style={{ color: 'var(--protein)' }}>{Math.round(avg('p'))}<span className="small muted"> g</span></div></div>
        <div className="card tight"><div className="tiny muted">Avg calories</div><div className="big-num num">{Math.round(avg('kcal'))}</div></div>
        <div className="card tight"><div className="tiny muted">Days logged</div><div className="big-num num">{logged.length}/{n}</div></div>
        <div className="card tight"><div className="tiny muted">Protein 160+ days</div><div className="big-num num">{onTarget}</div></div>
        <div className="card tight"><div className="tiny muted">Logging streak</div><div className="big-num num">{st.current}</div></div>
        <div className="card tight"><div className="tiny muted">Best streak</div><div className="big-num num">{st.best}</div></div>
      </div>
      <div className="card"><div className="small muted mb">Daily protein (logged days only)</div><LineChart data={logged.map((d) => ({ x: d, y: Math.round(tot[d].p) }))} band={[160, 185]} color="var(--protein)" /></div>
      <div className="card"><div className="small muted mb">Daily calories vs goal</div><LineChart data={logged.map((d) => ({ x: d, y: Math.round(tot[d].kcal) }))} series2={{ data: dates.map((d) => ({ x: d, y: targetsFor(ctx.settings, plans[d], engine).kcal })), color: 'var(--muted)' }} /></div>
      <div className="card list">
        {[...dates].reverse().map((d) => {
          const t = targetsFor(ctx.settings, plans[d], engine), m = tot[d];
          return <div key={d} className="li"><div style={{ width: 70 }} className="small">{DOW_SHORT[dow(d)]} {fmtShort(d)}</div>
            {m?.kcal ? <div className="grow tiny num"><div>{Math.round(m.kcal)} / {t.kcal} kcal</div><div className="muted">{Math.round(m.p)}P {Math.round(m.c)}C {Math.round(m.f)}F</div></div> : <div className="grow tiny muted">Not logged</div>}
            {m?.kcal ? <span className={`chip ${m.p >= 160 ? 'good' : ''}`}>{m.p >= 160 ? 'P hit' : 'P low'}</span> : null}</div>;
        })}
      </div>
      <p className="tiny muted">Days with nothing logged are left out of averages and don't count as missing targets.</p>
    </div>
  );
}

