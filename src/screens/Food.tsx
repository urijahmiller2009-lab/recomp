import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getKV } from '../db';
import type { Food, Meal, DiaryEntry, UsdaFood, Macros, SuppItem } from '../types';
import { MEALS, MEAL_LABEL } from '../types';
import type { Route } from '../lib/router';
import { nav } from '../lib/router';
import { Icon } from '../components/Icon';
import { NumInput, Seg, Sheet, SubHeader, Empty, Ring, Bar } from '../components/ui';
import { TopBar, SubTabs, DateNav, useSwipe, MoreMenu } from '../components/nav';
import { askRating } from '../components/RateMeal';
import { useToday, useCtx, usePlans, useEngine, targetsFor, toast, useOnline, act, useHasCamera } from '../lib/hooks';
import { addDays, fmtShort, today as todayISO } from '../lib/dates';
import { sumMacros, scaleMacros, kcalFrom } from '../lib/macros';
import { logFood, quickAdd, fmtServ, amountLabel } from '../lib/food';
import { searchUsda, usdaToFood, searchOFF, searchUsdaBranded, loadUsda, usdaReady } from '../lib/fooddb';
import { allRecipes, foodLookup, suggestRecipes, logRecipe, favorites } from '../lib/recipes';
import { suppItems } from '../lib/daydata';
import { usualSlots, logUsual } from '../lib/usual';
import { isDisliked } from '../data/foods';
import { StreakCard } from './Streak';
import { FiveChecks } from './Today5';
import { SignInBanner } from './Account';
import { MealCard, PrimaryButton } from '../components/kit';
import { mealForTime, mealTimes, lastServings, rankByTimeOfDay, waterOrder } from '../lib/defaults';
import { getKV as _getKV, setKV } from '../db';
import { FoodEditor, MyFoods, ScanScreen, NutritionLabel } from './FoodExtra';
import { ReceiptScreen } from './Receipt';
import { RecipeBook, RecipeDetail, RecipeEditor, WeeklyPlan, GroceryScreen, PrepScreen, SushiScreen, LikesScreen, ReportsScreen, PantryScreen } from './FoodPlan';

export const FOOD_TABS = [
  { id: 'meals', label: 'Meals', path: '/food' },
  { id: 'recipes', label: 'Recipe Book', path: '/food/recipes' },
  { id: 'grocery', label: 'Grocery List', path: '/food/grocery' },
];

export function FoodRouter({ route }: { route: Route }) {
  const p = route.parts, q = route.q;
  switch (p[1]) {
    case 'add': return <AddFood meal={(q.get('meal') as Meal) ?? mealForTime()} date={q.get('date') ?? undefined} tab={q.get('tab') ?? undefined} />;
    case 'food': return <FoodEditor id={p[2] === 'new' ? undefined : +p[2]} barcode={q.get('barcode') ?? undefined} />;
    case 'scan': return <ScanScreen meal={(q.get('meal') as Meal) ?? mealForTime()} date={q.get('date') ?? undefined} usual={q.get('usual') != null ? +q.get('usual')! : undefined} />;
    case 'receipt': return <ReceiptScreen key={q.toString()} meal={(q.get('meal') as Meal) ?? undefined} date={q.get('date') ?? undefined} editId={q.get('edit') ?? undefined} />;
    case 'recipes': return <RecipeBook tag={q.get('tag') ?? undefined} />;
    case 'recipe': return p[2] === 'new' || p[3] === 'edit' ? <RecipeEditor id={p[2] === 'new' ? undefined : decodeURIComponent(p[2])} /> : <RecipeDetail id={decodeURIComponent(p[2])} meal={(q.get('meal') as Meal) ?? undefined} date={q.get('date') ?? undefined} servings={q.get('servings') ? +q.get('servings')! : undefined} />;
    case 'plan': return <WeeklyPlan week={q.get('week') ?? 'this'} />;
    case 'myfoods': return <MyFoods />;
    case 'grocery': return <GroceryScreen week={q.get('week') ?? 'this'} />;
    case 'prep': return <PrepScreen week={q.get('week') ?? 'this'} />;
    case 'sushi': return <SushiScreen />;
    case 'likes': return <LikesScreen />;
    case 'reports': return <ReportsScreen />;
    case 'pantry': return <PantryScreen />;
    default: return <Meals date={q.get('date') ?? undefined} />;
  }
}

export function FoodHeader({ active }: { active: string }) {
  return (
    <>
      <TopBar title="Food" right={<MoreMenu items={[
        { label: 'Scan receipt', icon: 'receipt', onClick: () => nav('/food/receipt') },
        { label: 'Sushi Mode', icon: 'bowl', onClick: () => nav('/food/sushi') },
        { label: 'My Foods', icon: 'list', onClick: () => nav('/food/myfoods') },
        { label: 'Prep Day', icon: 'cal', onClick: () => nav('/food/prep') },
        { label: 'Reports', icon: 'chart', onClick: () => nav('/food/reports') },
        { label: 'Likes & dislikes', icon: 'heart', onClick: () => nav('/food/likes') },
      ]} />} />
      <SubTabs tabs={FOOD_TABS} active={active} />
    </>
  );
}

// ---------------- Meals (the day's food log) ----------------
function Meals({ date }: { date?: string }) {
  const today = useToday();
  const d = date ?? today;
  const ctx = useCtx(today);
  const plans = usePlans(ctx, [d]);
  const engine = useEngine(today);
  const entries = useLiveQuery(() => db.diary.where('date').equals(d).toArray(), [d]) ?? [];
  const water = useLiveQuery(() => db.waterLog.where('date').equals(d).toArray(), [d]) ?? [];
  const yesterday = useLiveQuery(() => db.diary.where('date').equals(addDays(d, -1)).toArray(), [d]) ?? [];
  const hasCamera = useHasCamera();
  const settingsMT = ctx?.settings;
  const [edit, setEdit] = useState<DiaryEntry | null>(null);
  const [copyOpen, setCopyOpen] = useState<Meal | null>(null);
  const [suggestFor, setSuggestFor] = useState<Meal | null>(null);
  const [qaFor, setQaFor] = useState<Meal | null>(null);
  const [usualOpen, setUsualOpen] = useState(false);
  const setDate = (x: string) => nav(x === today ? '/food' : `/food?date=${x}`, true);
  const swipe = useSwipe(() => setDate(addDays(d, 1)), () => setDate(addDays(d, -1)));
  if (!ctx || !plans) return <FoodHeader active="meals" />;
  const plan = plans[d];
  const t = targetsFor(ctx.settings, plan, engine);
  const eaten = sumMacros(entries);
  const oz = water.reduce((a, w) => a + w.oz, 0);
  const waterGoal = plan.practice ? ctx.settings.waterGoalPractice : ctx.settings.waterGoal;
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <div {...swipe}>
      <FoodHeader active="meals" />
      <DateNav date={d} today={today} onChange={setDate} />
      <UsdaSetup />
      {plan.banners.map((b, i) => <div key={i} className="card accent small">{b}{b.startsWith('Sushi') && <button className="btn sm primary mt block" onClick={() => nav('/food/sushi')}>Open Sushi Mode</button>}</div>)}
      {engine?.guard.active && <div className="card warn small"><b>Eat more - you're cutting too fast.</b> Calories are raised by {ctx.settings.guardrailBoost} until the trend is back in range.</div>}

      <SignInBanner />
      <div className="meals-wide">
      <div>
      <div className="only-narrow">
      {d === today && <FiveChecks />}
      {/* Rings */}
      <div className="card">
        <div className="ring-row">
          <button style={{ background: 'none', border: 0, padding: 0 }} onClick={() => jump('meal-breakfast')} aria-label="Protein">
            <Ring value={eaten.p} goal={t.p} color="var(--protein)" size={136} stroke={13} label={<><div className="big-key" style={{ fontSize: 34 }}>{Math.round(eaten.p)}</div><div className="small muted">of {t.p} g protein</div></>} />
          </button>
          <div className="col grow" style={{ gap: 10, paddingLeft: 8 }}>
            <MacroBar label="Calories" v={eaten.kcal} g={t.kcal} unit="" color="var(--text)" onClick={() => jump('meal-breakfast')} />
            <MacroBar label="Carbs" v={eaten.c} g={t.c} color="var(--carbs)" onClick={() => jump('meal-breakfast')} />
            <MacroBar label="Fat" v={eaten.f} g={t.f} color="var(--fat)" onClick={() => jump('meal-breakfast')} />
          </div>
        </div>
        <button className="row mt" style={{ background: 'none', border: 0, width: '100%', padding: 0, color: 'var(--text)' }} onClick={() => jump('water')}>
          <Ring value={oz} goal={waterGoal} color="var(--water)" size={52} stroke={6} label={<Icon name="water" size={18} />} />
          <div className="grow" style={{ textAlign: 'left' }}><div className="b">Water {oz} / {waterGoal} oz</div><div className="small muted">{Math.max(0, waterGoal - oz)} oz left</div></div>
          <span className="small muted">{Math.max(0, Math.round(t.p - eaten.p))} g protein to go</span>
        </button>
        {!entries.length && <div className="small muted mt">Not logged yet.</div>}
      </div>

      {d === today && <StreakCard />}
      </div>
      {d === today && <AppetiteHelper date={d} eaten={eaten} t={t} isLift={plan.isLift || plan.practice} onSuggest={() => setSuggestFor('snack')} />}

      {MEALS.map((m) => {
        const xs = entries.filter((e) => e.meal === m);
        const mm = sumMacros(xs);
        const yest = yesterday.filter((e) => e.meal === m);
        return (
          <MealCard key={m} id={`meal-${m}`} title={MEAL_LABEL[m]} kcal={mm.kcal} protein={mm.p}
            action={<button className="icon-btn plain" onClick={() => setCopyOpen(m)} aria-label="Copy from another day"><Icon name="copy" size={20} /></button>}>
            {!xs.length && (m === 'breakfast' || yest.length > 0) && (
              <div className="row wrap mb" style={{ gap: 8 }}>
                {m === 'breakfast' && <button className="chip on" style={{ minHeight: 40, fontSize: 14.5 }} onClick={async () => { const s = await usualSlots(); if (s.every((x) => x.foodId)) await act('Logged my usual breakfast', () => logUsual(d)); else setUsualOpen(true); }}><Icon name="star" size={15} />My usual breakfast</button>}
                {yest.length > 0 && <button className="chip" style={{ minHeight: 40, fontSize: 14.5, maxWidth: '100%' }} data-testid={`same-${m}`} onClick={() => act(`Copied yesterday's ${MEAL_LABEL[m].toLowerCase()}`, () => db.diary.bulkAdd(yest.map(({ id, ...e }) => ({ ...e, date: d, ts: Date.now() }))))}><Icon name="copy" size={15} /><span className="ellip">Same as yesterday: {yest.map((e) => e.name).join(', ')}</span></button>}
              </div>
            )}
            <div className="list">
              {xs.map((e) => (
                <button key={e.id} className="li" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left', color: 'var(--text)' }} onClick={() => setEdit(e)}>
                  <div className="grow" style={{ minWidth: 0 }}><div style={{ fontSize: 16 }}>{e.name}</div><div className="small muted">{e.amountLabel ?? (e.quick ? 'Quick add' : `${fmtServ(e.servings)} serving${e.servings === 1 ? '' : 's'}`)}</div></div>
                  <div className="right"><div className="b num">{Math.round(e.macros.kcal)} cal</div><div className="small num" style={{ color: 'var(--protein)' }}>{Math.round(e.macros.p)} g P</div></div>
                </button>
              ))}
            </div>
            <div className="grid2 mt" style={{ gap: 8 }}>
              <button className="btn sm primary" style={{ whiteSpace: 'nowrap', padding: '0 6px' }} onClick={() => nav(`/food/add?meal=${m}&date=${d}`)}><Icon name="search" size={16} />Search</button>
              {hasCamera ? <button className="btn sm" style={{ whiteSpace: 'nowrap', padding: '0 6px' }} onClick={() => nav(`/food/scan?meal=${m}&date=${d}`)}><Icon name="scan" size={16} />Scan barcode</button>
                : <button className="btn sm" style={{ whiteSpace: 'nowrap', padding: '0 6px' }} onClick={() => nav(`/food/add?meal=${m}&date=${d}&tab=recent`)}><Icon name="list" size={16} />Recent</button>}
              <button className="btn sm" style={{ whiteSpace: 'nowrap', padding: '0 6px' }} onClick={() => nav(`/food/receipt?meal=${m}&date=${d}`)}><Icon name="receipt" size={16} />Scan receipt</button>
              <button className="btn sm" style={{ whiteSpace: 'nowrap', padding: '0 6px' }} onClick={() => setQaFor(m)}><Icon name="plus" size={16} />Quick add</button>
            </div>
            <button className="btn sm ghost block mt" onClick={() => setSuggestFor(m)}><Icon name="book" size={16} />Suggest a meal</button>
          </MealCard>
        );
      })}

      <div className="only-narrow">
      <WaterCard date={d} entries={water} goal={waterGoal} practice={plan.practice} />
      <SuppCard date={d} practiceOrCardio={plan.practice || !!plan.cardio} proteinShort={t.p - eaten.p} />
      </div>
      </div>
      <aside className="only-wide">
      {d === today && <FiveChecks />}
      {/* Rings */}
      <div className="card">
        <div className="ring-row">
          <button style={{ background: 'none', border: 0, padding: 0 }} onClick={() => jump('meal-breakfast')} aria-label="Protein">
            <Ring value={eaten.p} goal={t.p} color="var(--protein)" size={136} stroke={13} label={<><div className="big-key" style={{ fontSize: 34 }}>{Math.round(eaten.p)}</div><div className="small muted">of {t.p} g protein</div></>} />
          </button>
          <div className="col grow" style={{ gap: 10, paddingLeft: 8 }}>
            <MacroBar label="Calories" v={eaten.kcal} g={t.kcal} unit="" color="var(--text)" onClick={() => jump('meal-breakfast')} />
            <MacroBar label="Carbs" v={eaten.c} g={t.c} color="var(--carbs)" onClick={() => jump('meal-breakfast')} />
            <MacroBar label="Fat" v={eaten.f} g={t.f} color="var(--fat)" onClick={() => jump('meal-breakfast')} />
          </div>
        </div>
        <button className="row mt" style={{ background: 'none', border: 0, width: '100%', padding: 0, color: 'var(--text)' }} onClick={() => jump('water')}>
          <Ring value={oz} goal={waterGoal} color="var(--water)" size={52} stroke={6} label={<Icon name="water" size={18} />} />
          <div className="grow" style={{ textAlign: 'left' }}><div className="b">Water {oz} / {waterGoal} oz</div><div className="small muted">{Math.max(0, waterGoal - oz)} oz left</div></div>
          <span className="small muted">{Math.max(0, Math.round(t.p - eaten.p))} g protein to go</span>
        </button>
        {!entries.length && <div className="small muted mt">Not logged yet.</div>}
      </div>

      {d === today && <StreakCard />}
      <WaterCard date={d} entries={water} goal={waterGoal} practice={plan.practice} />
      <SuppCard date={d} practiceOrCardio={plan.practice || !!plan.cardio} proteinShort={t.p - eaten.p} />
      </aside>
      </div>

      <EntrySheet entry={edit} onClose={() => setEdit(null)} />
      <CopySheet meal={copyOpen} date={d} onClose={() => setCopyOpen(null)} />
      <QuickAddSheet meal={qaFor} date={d} onClose={() => setQaFor(null)} />
      <SuggestSheet meal={suggestFor} date={d} left={{ kcal: t.kcal - eaten.kcal, p: t.p - eaten.p }} onClose={() => setSuggestFor(null)} />
      <UsualSheet open={usualOpen} date={d} onClose={() => setUsualOpen(false)} />
      <PrimaryButton icon="plus" testId="add-food" onClick={() => nav(`/food/add?meal=${mealForTime(new Date(), mealTimes(settingsMT))}&date=${d}`)}>Add food</PrimaryButton>
    </div>
  );
}

function MacroBar({ label, v, g, unit = ' g', color, onClick }: { label: string; v: number; g: number; unit?: string; color: string; onClick: () => void }) {
  return (
    <button style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', color: 'var(--text)' }} onClick={onClick}>
      <div className="row between small"><span className="b" style={{ color }}>{label}</span><span className="num">{Math.round(v)} / {Math.round(g)}{unit}</span></div>
      <Bar value={v} goal={g} color={color === 'var(--text)' ? 'var(--accent)' : color} />
      <div className="small muted">{Math.round(g - v) >= 0 ? `${Math.round(g - v)}${unit} left` : `${Math.round(v - g)}${unit} over`}</div>
    </button>
  );
}

function UsdaSetup() {
  const [pct, setPct] = useState<number | null>(null);
  useEffect(() => { usdaReady().then((ok) => { if (!ok) { setPct(0); loadUsda(setPct).then(() => setTimeout(() => setPct(null), 800)).catch(() => setPct(null)); } }); }, []);
  if (pct == null) return null;
  return <div className="card small"><div className="row between"><span>Setting up the offline food database (USDA)</span><span className="num">{Math.min(100, pct)}%</span></div><div className="mt" style={{ marginTop: 6 }}><Bar value={pct} goal={100} color="var(--carbs)" /></div></div>;
}

function AppetiteHelper({ date, eaten, t, isLift, onSuggest }: { date: string; eaten: Macros; t: { kcal: number }; isLift: boolean; onSuggest: () => void }) {
  const adderall = useLiveQuery(() => db.suppLog.get(`${date}:adderall`), [date]);
  const entries = useLiveQuery(() => db.diary.where('date').equals(date).toArray(), [date]) ?? [];
  const h = new Date().getHours();
  const lines: string[] = [];
  const hasBreakfast = entries.some((e) => e.meal === 'breakfast');
  const hasSnack = entries.some((e) => e.meal === 'snack');
  if (adderall && !hasBreakfast) lines.push('Medication can blunt appetite - try to eat a solid breakfast before or soon after taking it.');
  if (adderall && isLift && h >= 14 && h < 18 && !hasSnack) lines.push('Mid-afternoon snack time - your body needs fuel for the lift and practice.');
  const behind = h >= 19 && eaten.kcal < t.kcal - 900;
  if (!lines.length && !behind) return null;
  return (
    <div className="card small">
      {lines.map((l, i) => <div key={i} style={{ padding: '2px 0' }}>{l}</div>)}
      {behind && <><div>Still {Math.round(t.kcal - eaten.kcal)} cal to go today. An easy high-protein snack can close the gap.</div><button className="btn sm mt" onClick={onSuggest}>Show easy snack recipes</button></>}
    </div>
  );
}

// ---------------- Water ----------------
function WaterCard({ date, entries, goal, practice }: { date: string; entries: { id?: number; oz: number; ts: number }[]; goal: number; practice: boolean }) {
  const [custom, setCustom] = useState<number | ''>('');
  const counts = useLiveQuery(() => _getKV<Record<string, number>>('waterBtn', {}), []) ?? {};
  const oz = entries.reduce((a, w) => a + w.oz, 0);
  const add = async (n: number, btn = false) => {
    await act(`Added ${n} oz water`, () => db.waterLog.add({ date, oz: n, ts: Date.now() }));
    if (btn) await setKV('waterBtn', { ...counts, [n]: (counts[n] ?? 0) + 1 }); // remember the favorite button (not part of undo)
  };
  const order = waterOrder(counts);
  const remind = practice && new Date().getHours() >= 15 && oz < goal / 2 && date === todayISO();
  return (
    <div id="water" className="card">
      <h2 className="mb">Water for the Day</h2>
      <div className="row">
        <Ring value={oz} goal={goal} color="var(--water)" size={104} stroke={11} label={<><div className="big-key" style={{ fontSize: 28 }}>{oz}</div><div className="small muted">oz</div></>} />
        <div className="grow"><div className="b" style={{ fontSize: 18 }}>{oz} of {goal} oz</div><div className="small muted">{practice ? 'Practice-day goal' : 'Daily goal'} | {Math.max(0, goal - oz)} oz left</div></div>
      </div>
      {remind && <div className="small mt" style={{ color: 'var(--warn)' }}>Under half your water goal and practice is coming - drink up.</div>}
      <div className="grid4 mt" style={{ gap: 8 }}>
        {order.map((n, i) => <button key={n} className="btn primary" data-testid={`water-${n}`} style={i === 0 ? { gridColumn: 'span 2', minHeight: 56, fontSize: 19 } : { minHeight: 56 }} onClick={() => add(n, true)}>+{n} oz</button>)}
      </div>
      <div className="row mt"><NumInput value={custom} onChange={setCustom} placeholder="Custom oz" /><button className="btn" disabled={!custom} onClick={() => { add(+custom); setCustom(''); }}>Add</button></div>
      {entries.length > 0 && <div className="list mt">{[...entries].reverse().map((w) => <div key={w.id} className="li"><span className="grow">{w.oz} oz</span><span className="small muted">{new Date(w.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span><button className="btn sm ghost" onClick={() => act(`Removed ${w.oz} oz water`, () => db.waterLog.delete(w.id!))}>Remove</button></div>)}</div>}
    </div>
  );
}

// ---------------- Supplements & meds ----------------
function SuppCard({ date, practiceOrCardio, proteinShort }: { date: string; practiceOrCardio: boolean; proteinShort: number }) {
  const items = useLiveQuery(() => suppItems(), []) ?? [];
  const logs = useLiveQuery(() => db.suppLog.where('date').equals(date).toArray(), [date]) ?? [];
  const h = new Date().getHours();
  const show = (i: SuppItem) => i.on && (i.when !== 'practiceCardio' || practiceOrCardio);
  return (
    <div className="card">
      <div className="row between mb"><h2>Supplements & Meds</h2><button className="btn sm ghost" onClick={() => nav('/settings/meds')}>Edit</button></div>
      <div className="list">
        {items.filter(show).map((i) => {
          const log = logs.find((l) => l.itemId === i.id);
          const need = i.when === 'needProtein' && h >= 17 && proteinShort >= 30 && !log;
          return (
            <button key={i.id} className="li" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left', color: 'var(--text)' }} onClick={() => act(log ? `Unchecked ${i.name}` : `${i.name} checked`, async () => { if (log) await db.suppLog.delete(log.key); else await db.suppLog.put({ key: `${date}:${i.id}`, date, itemId: i.id, takenAt: Date.now() }); })}>
              <span className={`check ${log ? 'on' : ''}`} style={{ width: 40, height: 40 }}><Icon name="check" size={20} /></span>
              <div className="grow"><div style={{ fontSize: 16 }}>{i.name}</div>
                <div className="small muted">{log ? `Taken ${new Date(log.takenAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : need ? <span style={{ color: 'var(--fat)' }}>Need it today? You're {Math.round(proteinShort)} g short on protein.</span> : i.note ?? ''}</div></div>
            </button>
          );
        })}
      </div>
      <div className="small muted mt">For anything about medication, your doctor has the final say.</div>
    </div>
  );
}

// ---------------- Usual breakfast ----------------
function UsualSheet({ open, date, onClose }: { open: boolean; date: string; onClose: () => void }) {
  const slots = useLiveQuery(() => usualSlots(), [open]) ?? [];
  const foods = useLiveQuery(() => db.foods.bulkGet(slots.map((s) => s.foodId ?? -1)), [slots.map((s) => s.foodId).join()]) ?? [];
  if (!open) return null;
  return (
    <Sheet open onClose={onClose} title="My usual breakfast">
      <div className="small muted mb">Scan each item once (your exact flavors). After that it's one tap.</div>
      <div className="list">
        {slots.map((s, i) => (
          <div key={i} className="li">
            <div className="grow"><div>{s.label}</div><div className="small muted">{foods[i]?.name ?? 'Not set yet'}</div></div>
            <button className="btn sm" onClick={() => { onClose(); nav(`/food/scan?meal=breakfast&date=${date}&usual=${i}`); }}><Icon name="scan" size={16} />{s.foodId ? 'Rescan' : 'Scan'}</button>
          </div>
        ))}
      </div>
      <button className="btn primary block mt" disabled={!slots.every((s) => s.foodId)} onClick={async () => { await act('Logged my usual breakfast', () => logUsual(date)); onClose(); }}>Log my usual breakfast</button>
    </Sheet>
  );
}

// ---------------- Suggest a meal (recipes only) ----------------
function SuggestSheet({ meal, date, left, onClose }: { meal: Meal | null; date: string; left: { kcal: number; p: number }; onClose: () => void }) {
  const data = useLiveQuery(async () => {
    if (!meal) return null;
    const [recipes, l, s, ratings, favs] = await Promise.all([allRecipes(), foodLookup(), db.settings.get('main'), db.ratings.toArray(), favorites()]);
    return suggestRecipes(recipes, l, meal, { kcal: Math.max(200, left.kcal), p: Math.max(15, left.p) }, s!.dislikes, ratings, favs, date);
  }, [meal, date, Math.round(left.kcal / 50), Math.round(left.p / 5)]);
  if (!meal) return null;
  return (
    <Sheet open onClose={onClose} title={`Suggest a ${MEAL_LABEL[meal].toLowerCase()}`}>
      <div className="small muted mb">From your Recipe Book, protein first, sized to what you have left ({Math.max(0, Math.round(left.p))} g protein, {Math.max(0, Math.round(left.kcal))} cal).</div>
      {(data ?? []).map(({ r, m, servings }) => (
        <div key={r.id} className="card" style={{ background: 'var(--card2)' }}>
          <div className="b" style={{ fontSize: 17 }}>{r.name}</div>
          <div className="small muted">{r.ingredients.slice(0, 4).map((i) => i.amount.replace(/^[\d/.\s]+/, '').split(',')[0]).join(', ')}{r.ingredients.length > 4 ? '...' : ''}</div>
          <div className="row mt" style={{ gap: 12 }}><span className="b" style={{ color: 'var(--protein)' }}>{Math.round(m.p)} g protein</span><span className="b">{Math.round(m.kcal)} cal</span><span className="small muted">{fmtServ(servings)} serving{servings === 1 ? '' : 's'}</span></div>
          <div className="row mt" style={{ gap: 8 }}>
            <button className="btn sm grow" onClick={() => { onClose(); nav(`/food/recipe/${r.id}?meal=${meal}&date=${date}&servings=${servings}`); }}>View recipe</button>
            <button className="btn sm primary grow" onClick={async () => { await act(`Logged ${r.name}`, () => logRecipe(date, meal, r, servings)); onClose(); askRating({ key: r.id, name: r.name, date }); }}>Log it</button>
          </div>
        </div>
      ))}
      {data && !data.length && <Empty>No recipe fits right now. Add your own in the Recipe Book.</Empty>}
    </Sheet>
  );
}

function QuickAddSheet({ meal, date, onClose }: { meal: Meal | null; date: string; onClose: () => void }) {
  const [qa, setQa] = useState({ name: '', p: '' as number | '', c: '' as number | '', f: '' as number | '' });
  useEffect(() => { setQa({ name: '', p: '', c: '', f: '' }); }, [meal]);
  if (!meal) return null;
  return (
    <Sheet open onClose={onClose} title={`Quick add - ${MEAL_LABEL[meal]}`}>
      <QuickAddForm meal={meal} qa={qa} setQa={setQa} onDone={async () => { const name = qa.name || (meal === 'dinner' ? "Mom's dinner" : 'Quick add'); await act(`Logged ${name}`, () => quickAdd(date, meal, name, +qa.p || 0, +qa.c || 0, +qa.f || 0)); onClose(); askRating({ key: `quick:${name.toLowerCase()}`, name, date }); }} />
    </Sheet>
  );
}
function QuickAddForm({ meal, qa, setQa, onDone }: { meal: Meal; qa: { name: string; p: number | ''; c: number | ''; f: number | '' }; setQa: (x: any) => void; onDone: () => void }) {
  return (
    <div className="col">
      <div className="small muted">{meal === 'dinner' ? "Mom's dinner: estimate protein, carbs and fat. Calories are computed (4/4/9)." : 'Enter macros; calories are computed (4/4/9).'}</div>
      <input className="input" placeholder={meal === 'dinner' ? "Mom's dinner" : 'Name (optional)'} value={qa.name} onChange={(e) => setQa({ ...qa, name: e.target.value })} />
      <div className="grid3">
        <label className="field">Protein g<NumInput value={qa.p} onChange={(v) => setQa({ ...qa, p: v })} /></label>
        <label className="field">Carbs g<NumInput value={qa.c} onChange={(v) => setQa({ ...qa, c: v })} /></label>
        <label className="field">Fat g<NumInput value={qa.f} onChange={(v) => setQa({ ...qa, f: v })} /></label>
      </div>
      <div className="b center" style={{ fontSize: 20 }}>{kcalFrom(+qa.p || 0, +qa.c || 0, +qa.f || 0)} cal</div>
      {meal === 'dinner' && <div className="row wrap" style={{ gap: 6 }}>{[['Light', 40, 50, 20], ['Typical', 50, 70, 30], ['Big', 60, 100, 35]].map(([l, p, c, f]) => <button key={l} className="chip" onClick={() => setQa({ ...qa, p: +p, c: +c, f: +f })}>{l}: {p}P {c}C {f}F</button>)}</div>}
      <button className="btn primary" disabled={!(+qa.p || +qa.c || +qa.f)} onClick={onDone}>Log</button>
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
        <div className="small muted num">{Math.round(per.kcal * (+serv || 0))} cal | {Math.round(per.p * (+serv || 0))} g protein | {Math.round(per.c * (+serv || 0))} C | {Math.round(per.f * (+serv || 0))} F</div>
        <button className="btn primary" onClick={async () => {
          const n = +serv || entry.servings;
          const label = entry.foodId ? await db.foods.get(entry.foodId).then((f) => (f ? amountLabel(f, n) : entry.amountLabel)) : entry.recipeId ? `${fmtServ(n)} serving${n === 1 ? '' : 's'}` : entry.amountLabel;
          await act(`Updated ${entry.name}`, () => db.diary.update(entry.id!, { servings: n, meal, macros: entry.quick ? entry.macros : scaleMacros(per, n), amountLabel: label })); onClose();
        }}>Save</button>
        {entry.recipeId && <button className="btn" onClick={() => { onClose(); nav(`/food/recipe/${entry.recipeId}`); }}><Icon name="book" size={18} />View recipe</button>}
        <button className="btn" onClick={() => { askRating({ key: entry.recipeId ?? entry.templateId ?? `food:${entry.foodId ?? entry.name}`, name: entry.name, date: entry.date }); onClose(); }}>Rate</button>
        <button className="btn ghost danger" onClick={async () => { onClose(); await act(`Removed ${entry.name}`, () => db.diary.delete(entry.id!)); }}><Icon name="trash" size={18} />Remove</button>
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
        <button className="btn primary" disabled={!src.length} onClick={async () => { await act(`Copied ${src.length} item${src.length > 1 ? 's' : ''}`, () => db.diary.bulkAdd(src.map(({ id, ...e }) => ({ ...e, date, meal, ts: Date.now() })))); onClose(); }}>Copy {src.length} item{src.length === 1 ? '' : 's'}</button>
        <button className="btn" onClick={() => setFrom(addDays(date, -1))}>Yesterday</button>
      </div>
    </Sheet>
  );
}

// ---------------- Add food: My Foods / Recent first, then Generic (USDA), then Brands ----------------
type AddTab = 'search' | 'recent' | 'frequent' | 'meals' | 'recipes' | 'quick';
function AddFood({ meal: meal0, date, tab: tab0 }: { meal: Meal; date?: string; tab?: string }) {
  const today = useToday();
  const d = date ?? today;
  const online = useOnline();
  const [meal, setMeal] = useState<Meal>(meal0);
  const hasCam = useHasCamera();
  const [tab, setTab] = useState<AddTab>((tab0 as AddTab) ?? 'search');
  const [q, setQ] = useState('');
  const foods = useLiveQuery(() => db.foods.toArray(), []) ?? [];
  const recentEntries = useLiveQuery(() => db.diary.orderBy('id').reverse().limit(400).toArray(), []) ?? [];
  const savedMeals = useLiveQuery(() => db.savedMeals.toArray(), []) ?? [];
  const recipes = useLiveQuery(() => allRecipes(), []) ?? [];
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const [sel, setSel] = useState<{ food: Food; usda?: UsdaFood } | null>(null);
  const [usda, setUsda] = useState<UsdaFood[]>([]);
  const [brands, setBrands] = useState<Food[] | null>(null);
  const [brandErr, setBrandErr] = useState(false);
  const [qa, setQa] = useState({ name: '', p: '' as number | '', c: '' as number | '', f: '' as number | '' });
  const byId = useMemo(() => Object.fromEntries(foods.map((f) => [f.id!, f])), [foods]);
  // ordered by what I usually eat at this time of day (this meal first)
  const recent = useMemo(() => rankByTimeOfDay(recentEntries, meal, 'recent').map((id) => byId[id]).filter(Boolean).slice(0, 40), [recentEntries, byId, meal]);
  const frequent = useMemo(() => rankByTimeOfDay(recentEntries, meal, 'frequent').map((id) => byId[id]).filter(Boolean).slice(0, 40), [recentEntries, byId, meal]);
  const ql = q.toLowerCase().trim();
  const words = ql.split(/\s+/).filter(Boolean);
  const match = (f: Food) => words.every((w) => `${f.name} ${f.brand ?? ''} ${f.store ?? ''}`.toLowerCase().includes(w));
  const mine = q ? [...new Set([...recent, ...foods.filter((f) => f.custom || f.favorite || f.barcode), ...foods])].filter(match).slice(0, 25) : recent.slice(0, 15);

  useEffect(() => { let on = true; if (ql.length < 2) { setUsda([]); return; } searchUsda(ql, 25).then((r) => on && setUsda(r)); return () => { on = false; }; }, [ql]);
  useEffect(() => {
    setBrands(null); setBrandErr(false);
    if (ql.length < 3 || !online) return;
    const ac = new AbortController();
    const t = setTimeout(async () => {
      try {
        const [off, fdc] = await Promise.all([searchOFF(ql, ac.signal), settings?.usdaApiKey ? searchUsdaBranded(ql, settings.usdaApiKey, ac.signal).catch(() => []) : Promise.resolve([] as Food[])]);
        setBrands([...fdc, ...off]);
      } catch (e: any) { if (e?.name !== 'AbortError') setBrandErr(true); }
    }, 500);
    return () => { clearTimeout(t); ac.abort(); };
  }, [ql, online, settings?.usdaApiKey]);

  const Row = ({ f, onClick, label }: { f: Food; onClick: () => void; label?: string }) => (
    <button className="li" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left', color: 'var(--text)' }} onClick={onClick}>
      <div className="grow" style={{ minWidth: 0 }}><div className="ellip" style={{ fontSize: 16 }}>{f.name}</div><div className="small muted ellip">{[f.brand, f.serving.label ?? `${f.serving.qty} ${f.serving.unit}`, label ?? (f.store && f.store !== 'Any' ? f.store : f.source === 'usda' ? 'generic' : undefined)].filter(Boolean).join(' | ')}</div></div>
      <div className="right"><div className="b num">{Math.round(f.macros.kcal)} cal</div><div className="small num" style={{ color: 'var(--protein)' }}>{Math.round(f.macros.p)} g P</div></div>
    </button>
  );
  return (
    <div>
      <SubHeader title={`Add to ${MEAL_LABEL[meal]}`} right={<div className="row" style={{ gap: 6 }}><button className="icon-btn" onClick={() => nav(`/food/receipt?meal=${meal}&date=${d}`)} aria-label="Scan receipt"><Icon name="receipt" /></button>{hasCam && <button className="icon-btn" onClick={() => nav(`/food/scan?meal=${meal}&date=${d}`)} aria-label="Scan barcode"><Icon name="scan" /></button>}</div>} />
      <div className="row mb" style={{ gap: 6 }}>
        <select className="input" value={meal} onChange={(e) => setMeal(e.target.value as Meal)} style={{ flex: 1 }}>{MEALS.map((m) => <option key={m} value={m}>{MEAL_LABEL[m]}</option>)}</select>
        <span className="small muted">{fmtShort(d)}</span>
      </div>
      <div className="toptabs">
        {([['search', 'Search'], ['recent', 'Recent'], ['frequent', 'Frequent'], ['meals', 'Saved meals'], ['recipes', 'Recipes'], ['quick', 'Quick add']] as [AddTab, string][]).map(([v, l]) => <button key={v} className={tab === v ? 'on' : ''} onClick={() => setTab(v)}>{l}</button>)}
      </div>
      {tab === 'search' && (
        <>
          <div className="row mb"><input className="input" placeholder="Search any food" value={q} onChange={(e) => setQ(e.target.value)} autoFocus /><button className="icon-btn" onClick={() => nav('/food/food/new')} aria-label="New food"><Icon name="plus" /></button></div>
          <div className="small muted b mb">{q ? 'My foods + recent' : `Recent (usual for ${MEAL_LABEL[meal].toLowerCase()} first)`}</div>
          <div className="card list">{mine.map((f) => <Row key={f.id} f={f} onClick={() => setSel({ food: f })} />)}{!mine.length && <Empty>No match in your foods.</Empty>}</div>
          {ql.length >= 2 && <><div className="small muted b mb">Generic (USDA, works offline)</div>
            <div className="card list">{usda.map((u) => { const f = usdaToFood(u); return <Row key={u.id} f={f} label="generic" onClick={() => setSel({ food: f, usda: u })} />; })}{!usda.length && <Empty>No generic match.</Empty>}</div></>}
          {ql.length >= 3 && <><div className="small muted b mb">Brands (Open Food Facts{settings?.usdaApiKey ? ' + USDA branded' : ''})</div>
            <div className="card list">{!online ? <Empty>Offline - brand search needs a connection. Scan the barcode or quick add.</Empty> : brandErr ? <Empty>Brand search failed. Try again.</Empty> : brands == null ? <Empty>Searching...</Empty> : brands.length ? brands.map((f, i) => <Row key={i} f={f} onClick={() => setSel({ food: f })} />) : <Empty>No brand results.</Empty>}</div></>}
        </>
      )}
      {(tab === 'recent' || tab === 'frequent') && <div className="card list">{(tab === 'recent' ? recent : frequent).map((f) => <Row key={f.id} f={f} onClick={() => setSel({ food: f })} />)}{!(tab === 'recent' ? recent : frequent).length && <Empty>Nothing here yet.</Empty>}</div>}
      {tab === 'meals' && (
        <div className="card list">
          {savedMeals.map((m) => {
            const mac = m.items.reduce((a, it) => { const f = byId[it.foodId]; return f ? { kcal: a.kcal + f.macros.kcal * it.servings, p: a.p + f.macros.p * it.servings } : a; }, { kcal: 0, p: 0 });
            return <div key={m.id} className="li"><div className="grow"><div className="b">{m.name}</div><div className="small muted">{Math.round(mac.kcal)} cal | {Math.round(mac.p)} g protein</div></div>
              <button className="btn sm primary" onClick={async () => { for (const it of m.items) if (byId[it.foodId]) await logFood(d, meal, byId[it.foodId], it.servings); toast('Logged'); history.back(); }}>Log</button>
              <button className="icon-btn plain" onClick={() => { if (confirm(`Delete the saved meal "${m.name}"?`)) db.savedMeals.delete(m.id!); }}><Icon name="trash" size={18} /></button></div>;
          })}
          {!savedMeals.length && <Empty>No saved meals yet.</Empty>}
          <SaveMealButton date={d} meal={meal} />
        </div>
      )}
      {tab === 'recipes' && <div className="card list">{recipes.map((r) => <button key={r.id} className="li" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left', color: 'var(--text)' }} onClick={() => nav(`/food/recipe/${r.id}?meal=${meal}&date=${d}`)}><div className="grow"><div>{r.name}</div><div className="small muted">{r.servingSize}</div></div><Icon name="right" size={18} /></button>)}</div>}
      {tab === 'quick' && <div className="card"><QuickAddForm meal={meal} qa={qa} setQa={setQa} onDone={async () => { const name = qa.name || (meal === 'dinner' ? "Mom's dinner" : 'Quick add'); await act(`Logged ${name}`, () => quickAdd(d, meal, name, +qa.p || 0, +qa.c || 0, +qa.f || 0)); askRating({ key: `quick:${name.toLowerCase()}`, name, date: d }); history.back(); }} /></div>}
      <FoodDetailSheet food={sel?.food ?? null} usda={sel?.usda} meal={meal} date={d} dislikes={settings?.dislikes ?? []} onClose={() => setSel(null)} onLogged={() => { setSel(null); history.back(); }} />
    </div>
  );
}

function SaveMealButton({ date, meal }: { date: string; meal: Meal }) {
  const [name, setName] = useState('');
  const xs = useLiveQuery(() => db.diary.where('[date+meal]').equals([date, meal]).toArray(), [date, meal]) ?? [];
  const items = xs.filter((e) => e.foodId).map((e) => ({ foodId: e.foodId!, servings: e.servings }));
  if (!items.length) return null;
  return <div className="row mt"><input className="input" placeholder={`Save today's ${MEAL_LABEL[meal]} as...`} value={name} onChange={(e) => setName(e.target.value)} /><button className="btn" disabled={!name} onClick={async () => { await db.savedMeals.add({ name, items }); setName(''); toast('Meal saved'); }}>Save</button></div>;
}

const UNIT_G: Record<string, number> = { g: 1, oz: 28.35 };
export function FoodDetailSheet({ food, usda, meal, date, dislikes, onClose, onLogged }: { food: Food | null; usda?: UsdaFood; meal: Meal; date: string; dislikes: string[]; onClose: () => void; onLogged: () => void }) {
  const [amt, setAmt] = useState<number | ''>(1);
  const [mode, setMode] = useState<'serv' | 'g' | 'oz'>('serv');
  const [portion, setPortion] = useState(0);
  const key = food ? `${food.id ?? ''}${food.name}${food.barcode ?? ''}` : '';
  useEffect(() => { setAmt(1); setMode('serv'); setPortion(0); if (food?.id != null) db.diary.where('foodId').equals(food.id).toArray().then((xs) => setAmt(lastServings(xs, food.id))); }, [key]);
  if (!food) return null;
  const f = usda ? usdaToFood(usda, usda.portions[portion] ?? ['100 g', 100]) : food;
  const g = f.serving.grams ?? (UNIT_G[f.serving.unit] ? f.serving.qty * UNIT_G[f.serving.unit] : undefined);
  const servings = mode === 'serv' ? +amt || 0 : g ? ((+amt || 0) * (mode === 'oz' ? 28.35 : 1)) / g : 0;
  const m = scaleMacros(f.macros, servings);
  const bad = isDisliked(`${f.name} ${f.ingredients ?? ''}`, f.tags, dislikes);
  return (
    <Sheet open onClose={onClose} title={f.name}>
      {f.brand && <div className="small muted mb">{f.brand}</div>}
      {bad && <div className="card warn small">Heads up: this contains {bad}, which is on your dislike list.</div>}
      <NutritionLabel food={f} servings={servings} />
      {usda && usda.portions.length > 1 && <select className="input mt" value={portion} onChange={(e) => setPortion(+e.target.value)}>{usda.portions.map((p, i) => <option key={i} value={i}>{p[0]} ({Math.round(p[1])} g)</option>)}<option value={usda.portions.length}>100 g</option></select>}
      <div className="row mt">
        <NumInput value={amt} onChange={setAmt} />
        {g ? <Seg value={mode} onChange={(v) => { setMode(v); setAmt(v === 'serv' ? 1 : v === 'g' ? Math.round(g) : Math.round((g / 28.35) * 10) / 10); }} options={[{ v: 'serv', label: 'servings' }, { v: 'g', label: 'g' }, { v: 'oz', label: 'oz' }]} /> : <span className="muted small">servings</span>}
      </div>
      <div className="small muted mt">1 serving = {f.serving.label ?? `${f.serving.qty} ${f.serving.unit}`}{g && !f.serving.label?.includes(' g') ? ` (${Math.round(g)} g)` : ''}</div>
      <div className="b mt num" style={{ fontSize: 18 }}>{Math.round(m.kcal)} cal | {Math.round(m.p)} g protein | {Math.round(m.c)} C | {Math.round(m.f)} F</div>
      {f.ingredients && <div className="small mt"><b>Ingredients:</b> <span className="muted">{f.ingredients}</span></div>}
      {f.allergens && <div className="small mt"><b>Allergens:</b> <span className="muted">{f.allergens}</span></div>}
      {f.nova && f.source === 'off' && <div className="small muted mt">Processing level: NOVA {f.nova}{f.nova === 4 ? ' (ultra-processed)' : ''}</div>}
      <div className="row mt">
        {f.id && <button className="btn ghost" onClick={() => nav(`/food/food/${f.id}`)}><Icon name="edit" size={18} /></button>}
        <button className="btn primary grow" disabled={!servings} onClick={async () => {
          const id = f.id ?? (await db.foods.add({ ...f }));
          await act(`Logged ${f.name}`, () => logFood(date, meal, { ...f, id }, servings)); askRating({ key: `food:${id}`, name: f.name, date }); onLogged();
        }}>Log to {MEAL_LABEL[meal]}</button>
      </div>
    </Sheet>
  );
}

export { getKV, useRef };
