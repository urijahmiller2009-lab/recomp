// Log tab: the one place to log food. Remaining today, then Breakfast / Lunch / Snack / Dinner.
// Each slot takes a plain description ("1 cup oats, 1 scoop PB protein"), shows the parsed entries to
// confirm, and logs them. Repeat re-logs a past meal; Usual (breakfast) and Fit to my macros (dinner).
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getKV, setKV } from '../db';
import type { DiaryEntry, Macros, Meal } from '../types';
import { MEALS, MEAL_LABEL } from '../types';
import type { Route } from '../lib/router';
import { nav } from '../lib/router';
import { Icon } from '../components/Icon';
import { NumInput, Sheet } from '../components/ui';
import { TopBar, DateNav, useSwipe } from '../components/nav';
import { WhoopCard } from '../components/WhoopCard';
import { SuppCheck } from '../components/SuppCheck';
import { EnergyCard, ProteinCard, WaterCard } from '../components/CheckIn';
import { Rings } from '../components/Rings';
import { SwipeRow } from '../components/SwipeRow';
import { QUICK_FAVS, again, quickFoods, quickKey } from '../lib/quick';
import { PlanNotice, PlanSheet } from '../components/PlanSheet';
import { useToday, useCtx, usePlans, useEngine, targetsFor, useOnline, act } from '../lib/hooks';
import { addDays } from '../lib/dates';
import { sumMacros, kcalFrom } from '../lib/macros';
import { loadUsda, usdaReady } from '../lib/fooddb';
import { mealForTime } from '../lib/defaults';
import { parseText, fmtAmount, fmtQty, ALL_UNITS, type PUnit, type ParsedLine } from '../lib/parse';
import { unitGrams, resolveLines, rememberDishes, toDiary, setAmount, setMacros, suggestDishes, dishKey, type Draft, type SavedDish, type AiResult, newId } from '../lib/dishes';
import { fitDinner, type FitResult } from '../lib/fit';
import { FoodScreens, EntrySheet } from './Food';

export function LogRouter({ route }: { route: Route }) {
  if (route.parts[1]) return <FoodScreens route={route} />;
  return <LogScreen date={route.q.get('date') ?? undefined} />;
}

const r0 = Math.round;
const macroLine = (m: Macros) => `${r0(m.kcal)} cal · ${r0(m.p)} P · ${r0(m.c)} C · ${r0(m.f)} F`;

// "Usual" breakfast preset. Amounts are editable before saving; the last amounts saved become the new usual.
const USUAL_KEY = 'usualBreakfastText';
const USUAL_DEFAULT = '1/2 cup oats, 1 scoop peanut butter protein powder, 1/2 cup blueberries';
const PB_POWDER: SavedDish = {
  key: dishKey('peanut butter protein powder'), name: 'Peanut butter protein powder', unit: 'scoop', grams: 32,
  macros: { kcal: 130, p: 24, c: 5, f: 2 }, timesUsed: 0, source: 'preset',
};

function LogScreen({ date }: { date?: string }) {
  const today = useToday();
  const d = date ?? today;
  const ctx = useCtx(today);
  const plans = usePlans(ctx, [d]);
  const engine = useEngine(today);
  const entries = useLiveQuery(() => db.diary.where('date').equals(d).toArray(), [d]);
  const water = useLiveQuery(() => db.waterLog.where('date').equals(d).toArray(), [d]) ?? [];
  const [open, setOpen] = useState<Meal | null>(d === today ? mealForTime() : null);
  const [edit, setEdit] = useState<DiaryEntry | null>(null);
  const [why, setWhy] = useState(false);
  const setDate = (x: string) => nav(x === today ? '/log' : `/log?date=${x}`, true);
  const swipe = useSwipe(() => setDate(addDays(d, 1)), () => setDate(addDays(d, -1)));
  useEffect(() => { usdaReady().then((ok) => { if (!ok) ((window as any).requestIdleCallback ?? setTimeout)(() => loadUsda(() => {})); }); }, []);
  useEffect(() => { db.savedDishes.get(PB_POWDER.key).then((x) => { if (!x) db.savedDishes.put(PB_POWDER); }); }, []);
  if (!ctx || !plans || !entries || !engine) return <TopBar title="Log" />; // wait for the entries, so the numbers don't roll on open
  const t = targetsFor(ctx.settings, plans[d], engine);
  const eaten = sumMacros(entries);
  const left: Macros = { kcal: t.kcal - eaten.kcal, p: t.p - eaten.p, c: t.c - eaten.c, f: t.f - eaten.f };
  const waterGoal = plans[d].practice ? ctx.settings.waterGoalPractice : ctx.settings.waterGoal;
  return (
    <div {...swipe}>
      <div className="log-head">
        <TopBar title="Log" />
        <DateNav date={d} today={today} onChange={setDate} />
      </div>
      <div className="two-up">
      <div>
      <Rings eaten={eaten} target={t} plan={engine.plan} date={d} today={today} onWhy={() => setWhy(true)} />
      {d === today && <PlanNotice today={today} />}
      <QuickAdd date={d} today={today} meal={open ?? mealForTime()} />
      {d === today && <WhoopCard today={today} />}
      {MEALS.map((m) => (
        <Slot key={m} meal={m} date={d} entries={entries.filter((e) => e.meal === m)} open={open === m}
          onToggle={() => setOpen(open === m ? null : m)} onEdit={setEdit} left={left} />
      ))}
      </div>
      <div className="dash checkin">
        <WaterCard date={d} entries={water} goal={waterGoal} />
        <ProteinCard date={d} meal={open ?? mealForTime()} eaten={eaten.p} goal={t.p} />
        {d <= today && <SuppCheck date={d} />}
        {d <= today && <EnergyCard date={d} />}
      </div>
      </div>
      <EntrySheet entry={edit} onClose={() => setEdit(null)} />
      <PlanSheet open={why} today={today} onClose={() => setWhy(false)} />
    </div>
  );
}

// ---------------- quick-add: one tap logs a food you had before, at the same portion ----------------
function QuickAdd({ date, today, meal }: { date: string; today: string; meal: Meal }) {
  const xs = useLiveQuery(async () => quickFoods(await db.diary.where('date').between(addDays(today, -45), today, true, true).toArray(), await getKV<string[]>(QUICK_FAVS, []), meal, today), [today, meal]);
  const favs = useLiveQuery(() => getKV<string[]>(QUICK_FAVS, []), []) ?? [];
  if (!xs?.length) return null;
  return (
    <section className="quick" data-testid="quick-add">
      <div className="small muted">Quick add to {MEAL_LABEL[meal].toLowerCase()}</div>
      <div className="pill-nav">{xs.map((e) => (
        <button key={quickKey(e.name)} className="quick-chip" aria-label={`Log ${e.name}, ${r0(e.macros.kcal)} calories, to ${MEAL_LABEL[meal].toLowerCase()}`}
          onClick={() => act(`Logged ${e.name} to ${MEAL_LABEL[meal].toLowerCase()}`, () => db.diary.add(again(e, date, meal)))}>
          {favs.includes(quickKey(e.name)) && <Icon name="star" size={14} />}<span className="ellip">{e.name}</span><span className="muted num">{r0(e.macros.kcal)}</span>
        </button>))}</div>
    </section>
  );
}

// ---------------- one meal slot ----------------
function Slot({ meal, date, entries, open, onToggle, onEdit, left }: { meal: Meal; date: string; entries: DiaryEntry[]; open: boolean; onToggle: () => void; onEdit: (e: DiaryEntry) => void; left: Macros }) {
  const tot = sumMacros(entries);
  return (
    <section className={`group meal ${open ? 'full' : ''}`} id={`meal-${meal}`}>
      <button className="slot-h" onClick={onToggle} aria-expanded={open} data-testid={`slot-${meal}`}>
        <span className="b">{MEAL_LABEL[meal]}</span>
        <span className="sub num grow" style={{ textAlign: 'right' }}>{entries.length ? `${r0(tot.kcal)} cal · ${r0(tot.p)} P` : 'Nothing yet'}</span>
        <span className={`chev muted ${open ? 'up' : ''}`}><Icon name="down" size={18} /></span>
      </button>
      {open && (
        <div className="group-body">
          {entries.map((e) => (
            <SwipeRow key={e.id} label={e.name} onOpen={() => onEdit(e)} onDelete={() => act(`Removed ${e.name}`, () => db.diary.delete(e.id!))}>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="ellip">{e.name}</div>
                <div className="sub ellip">{(e.amountLabel ?? `${fmtQty(e.servings)} serving${e.servings === 1 ? '' : 's'}`).replace(' (est.)', '')}{e.amountLabel?.includes('(est.)') && <span className="chip warn est">est.</span>}</div>
              </div>
              <div className="num right">{r0(e.macros.kcal)}<div className="sub" style={{ color: 'var(--protein)' }}>{r0(e.macros.p)}g P</div></div>
            </SwipeRow>
          ))}
          <LogBox meal={meal} date={date} left={left} />
        </div>
      )}
    </section>
  );
}

// ---------------- text box -> parsed entries -> save ----------------
function LogBox({ meal, date, left }: { meal: Meal; date: string; left: Macros }) {
  const online = useOnline();
  const [text, setText] = useState('');
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [ai, setAi] = useState<AiResult | undefined>();
  const [usual, setUsual] = useState(false);
  const [sugg, setSugg] = useState<SavedDish[]>([]);
  const [repeatOpen, setRepeatOpen] = useState(false);
  const [fitOpen, setFitOpen] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const frag = text.split(/,|\n/).pop() ?? '';
    let on = true; suggestDishes(frag).then((x) => on && setSugg(x.filter((d) => !text.toLowerCase().includes(d.name.toLowerCase()))));
    return () => { on = false; };
  }, [text]);

  const parse = async (s = text) => {
    const lines = parseText(s);
    if (!lines.length) return;
    setBusy(true);
    try { const r = await resolveLines(lines, { online }); setDrafts(r.drafts); setAi(r.ai); } finally { setBusy(false); }
  };
  const pick = (d: SavedDish) => { const parts = text.split(/(,|\n)/); const last = parts.pop() ?? ''; const amt = last.match(/^\s*([\d\s.\/½¼¾⅓⅔]+\s*(cups?|oz|g|tbsp|tsp|scoops?|slices?|pieces?)?\s*(of\s+)?)/i)?.[1] ?? ' '; setText(parts.join('') + `${parts.length ? ' ' : ''}${amt.trim() ? amt : ''}${d.name.toLowerCase()}`); input.current?.focus(); };
  const reset = () => { setText(''); setDrafts(null); setAi(undefined); setUsual(false); };
  const ok = (drafts ?? []).filter((x) => x.qty > 0 && (x.macros.kcal > 0 || x.macros.p > 0));
  const save = async () => {
    if (!ok.length) return;
    const rows = toDiary(ok, date, meal);
    await act(`Logged ${rows.length} to ${MEAL_LABEL[meal].toLowerCase()}`, () => db.diary.bulkAdd(rows));
    await rememberDishes(ok);
    if (usual) await setKV(USUAL_KEY, ok.map((x) => `${fmtQty(x.qty)} ${x.unit} ${x.line.name}`).join(', '));
    reset();
  };
  const startUsual = async () => { const t = await getKV(USUAL_KEY, USUAL_DEFAULT); setText(t); setUsual(true); await parse(t); };

  return (
    <div className="logbox">
      {!drafts && <>
        <textarea ref={input} className="input" rows={2} value={text} onChange={(e) => setText(e.target.value)} data-testid={`logtext-${meal}`}
          placeholder={meal === 'breakfast' ? '1 cup oats, 1 scoop PB protein, 1/2 cup blueberries' : meal === 'dinner' ? '6 oz chicken thigh, 1.5 cups rice, green beans' : 'What did you eat?'}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); parse(); } }} aria-label={`${MEAL_LABEL[meal]}: what did you eat`} />
        {sugg.length > 0 && <div className="chips">{sugg.map((s) => <button key={s.key} className="chip" onClick={() => pick(s)}>{s.name}</button>)}</div>}
        <div className="chips">
          <button className="chip" onClick={() => setRepeatOpen(true)} data-testid={`repeat-${meal}`}><Icon name="copy" size={14} />Repeat</button>
          {meal === 'breakfast' && <button className="chip" onClick={startUsual} data-testid="usual"><Icon name="star" size={14} />Usual</button>}
          {meal === 'dinner' && <button className="chip" onClick={() => setFitOpen(true)} data-testid="fit"><Icon name="goal" size={14} />Fit to my macros</button>}
          <button className="chip" onClick={() => nav(`/log/add?meal=${meal}&date=${date}`)} aria-label="Search foods, restaurants, barcode"><Icon name="search" size={14} />Search</button>
          <span className="grow" />
          <button className="btn sm primary" disabled={!text.trim() || busy} onClick={() => parse()} data-testid={`parse-${meal}`}>{busy ? 'Looking up...' : 'Next'}</button>
        </div>
      </>}
      {drafts && <>
        <div className="small muted">Check the amounts, then log.</div>
        <DraftList drafts={drafts} onChange={setDrafts} />
        <AiNote ai={ai} drafts={drafts} />
        <div className="chips">
          <button className="btn sm ghost" onClick={() => setDrafts(null)}>Back</button>
          <span className="sub num grow" style={{ textAlign: 'right' }}>{macroLine(sumMacros(ok))}</span>
          <button className="btn sm primary" disabled={!ok.length} onClick={save} data-testid={`save-${meal}`}>Log {ok.length}</button>
        </div>
      </>}
      <RepeatSheet open={repeatOpen} meal={meal} date={date} onClose={() => setRepeatOpen(false)} />
      {meal === 'dinner' && <FitSheet open={fitOpen} date={date} left={left} onClose={() => setFitOpen(false)} />}
    </div>
  );
}

function AiNote({ ai, drafts }: { ai?: AiResult; drafts: Draft[] }) {
  const missing = drafts.filter((d) => !d.src && !d.manual);
  if (!missing.length) return null;
  const why = !ai ? '' : ai.ok ? ' The estimate came back empty.' : ai.reason === 'signedOut' ? ' Sign in (Settings, Account) to get AI estimates for dishes like this.' : ai.reason === 'offline' ? " You're offline." : ' The AI estimate failed.';
  return <div className="small" style={{ color: 'var(--warn)' }}>No match for {missing.map((m) => `"${m.line.name}"`).join(', ')}.{why} Tap it to enter the macros.</div>;
}

function DraftList({ drafts, onChange }: { drafts: Draft[]; onChange: (d: Draft[]) => void }) {
  const set = (i: number, d: Draft) => onChange(drafts.map((x, j) => (j === i ? d : x)));
  return <div className="drafts">{drafts.map((d, i) => <DraftRow key={d.id} d={d} onChange={(x) => set(i, x)} onRemove={() => onChange(drafts.filter((_, j) => j !== i))} />)}</div>;
}

function DraftRow({ d, onChange, onRemove, free }: { d: Draft; onChange: (d: Draft) => void; onRemove?: () => void; free?: boolean }) {
  const [editM, setEditM] = useState(!d.src);
  const units = useMemo(() => (d.src ? ALL_UNITS.filter((u) => u === d.unit || u === d.src!.unit || unitGrams(d.src!, u)) : ALL_UNITS), [d.src, d.unit]);
  const m = d.macros;
  const setM = (k: keyof Macros, v: number | '') => {
    const next = { ...m, [k]: v === '' ? 0 : v };
    if (k !== 'kcal') next.kcal = kcalFrom(next.p, next.c, next.f);
    onChange(setMacros(d, next));
  };
  return (
    <div className={`draft ${!d.src && !d.manual ? 'missing' : ''}`} data-testid="draft">
      <div className="row" style={{ gap: 8 }}>
        <div className="grow ellip b">{d.name}</div>
        {free && <span className="chip good">eat freely</span>}
        {d.est && d.src && <button className="chip warn" onClick={() => document.getElementById(`qty-${d.id}`)?.focus()} title="Estimated amount. Tap to fix.">est.</button>}
        {!d.src && !d.manual && <span className="chip bad">no match</span>}
        {onRemove && <button className="icon-btn plain sm" onClick={onRemove} aria-label={`Remove ${d.name}`}><Icon name="x" size={16} /></button>}
      </div>
      <div className="row" style={{ gap: 6 }}>
        <NumInput id={`qty-${d.id}`} value={d.qty} onChange={(v) => v !== '' && onChange(setAmount(d, v, d.unit))} className="qty" aria-label={`${d.name} amount`} />
        <select className="input unit" value={d.unit} onChange={(e) => onChange(setAmount(d, d.qty, e.target.value as PUnit))} aria-label={`${d.name} unit`}>
          {units.map((u) => <option key={u} value={u}>{fmtAmount(d.qty, u).replace(/^\S+\s/, '')}</option>)}
        </select>
        <button className="sub num grow plain-btn" style={{ textAlign: 'right' }} onClick={() => setEditM(!editM)} aria-label="Edit macros">{d.src || d.manual ? macroLine(m) : 'enter macros'}</button>
      </div>
      {editM && (
        <div className="grid4">
          <label className="field">Protein<NumInput value={r0(m.p)} onChange={(v) => setM('p', v)} /></label>
          <label className="field">Carbs<NumInput value={r0(m.c)} onChange={(v) => setM('c', v)} /></label>
          <label className="field">Fat<NumInput value={r0(m.f)} onChange={(v) => setM('f', v)} /></label>
          <label className="field">Cal<NumInput value={r0(m.kcal)} onChange={(v) => setM('kcal', v)} /></label>
        </div>
      )}
    </div>
  );
}

// ---------------- Repeat: re-log a past meal ----------------
function RepeatSheet({ open, meal, date, onClose }: { open: boolean; meal: Meal; date: string; onClose: () => void }) {
  const past = useLiveQuery(async () => {
    if (!open) return [];
    const xs = await db.diary.where('date').between(addDays(date, -60), date, true, true).toArray();
    const groups = new Map<string, DiaryEntry[]>();
    for (const e of xs) { if (e.date === date && e.meal === meal) continue; const k = `${e.date}|${e.meal}`; (groups.get(k) ?? groups.set(k, []).get(k)!).push(e); }
    const seen = new Set<string>();
    return [...groups.values()]
      .sort((a, b) => (+(b[0].meal === meal) - +(a[0].meal === meal)) || b[0].date.localeCompare(a[0].date))
      .filter((g) => { const sig = g.map((e) => e.name).sort().join('|'); if (seen.has(sig)) return false; seen.add(sig); return true; })
      .slice(0, 15);
  }, [open, date, meal]) ?? [];
  const relog = async (g: DiaryEntry[]) => {
    const ts = Date.now();
    await act(`Logged ${MEAL_LABEL[g[0].meal].toLowerCase()} from ${g[0].date.slice(5).replace('-', '/')} again`, () =>
      db.diary.bulkAdd(g.map(({ id, uid, dirty, mAt, ...e }: any, i) => ({ ...e, date, meal, ts: ts + i }))));
    onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title={`Repeat a meal`}>
      <div className="small muted mb">Tap one to log it again as {MEAL_LABEL[meal].toLowerCase()}.</div>
      <div className="group-body">
        {past.map((g) => { const t = sumMacros(g); return (
          <button key={`${g[0].date}${g[0].meal}`} className="row-item" onClick={() => relog(g)}>
            <div className="grow" style={{ minWidth: 0 }}><div className="ellip">{g.map((e) => e.name).join(', ')}</div><div className="sub">{MEAL_LABEL[g[0].meal]}, {g[0].date.slice(5).replace('-', '/')}</div></div>
            <div className="num right">{r0(t.kcal)}<div className="sub" style={{ color: 'var(--protein)' }}>{r0(t.p)}g P</div></div>
          </button>); })}
        {!past.length && <div className="muted small center" style={{ padding: 18 }}>Nothing logged in the last 60 days yet.</div>}
      </div>
    </Sheet>
  );
}

// ---------------- Fit to my macros (dinner) ----------------
function FitSheet({ open, date, left, onClose }: { open: boolean; date: string; left: Macros; onClose: () => void }) {
  const online = useOnline();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<FitResult | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [missing, setMissing] = useState<string[]>([]);
  useEffect(() => { if (open) { setRes(null); setDrafts([]); setMissing([]); } }, [open]);
  const suggest = async () => {
    const lines = parseText(text);
    if (!lines.length) return;
    setBusy(true);
    try {
      // own foods + USDA first; the AI step only for dishes nothing matched
      const { drafts: ds } = await resolveLines(lines.map((l) => ({ ...l })), { online });
      const ok = ds.filter((x) => x.src);
      setMissing(ds.filter((x) => !x.src).map((x) => x.line.name));
      const r = fitDinner(ok.map((x) => ({ name: x.name, src: x.src!, fixed: x.line.qty != null ? { qty: x.line.qty, unit: x.line.unit! } : undefined })), left);
      setRes(r);
      setDrafts(r.items.map((o, i) => ({ id: newId(), line: ok[i].line as ParsedLine, name: o.name, src: o.src, qty: o.qty, unit: o.unit, macros: o.macros, est: false })));
    } finally { setBusy(false); }
  };
  const tot = sumMacros(drafts);
  const log = async () => {
    const rows = toDiary(drafts, date, 'dinner');
    if (!rows.length) return;
    await act(`Logged dinner (${rows.length})`, () => db.diary.bulkAdd(rows));
    await rememberDishes(drafts);
    setText(''); onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title="Fit to my macros">
      <div className="col">
        {!res && <>
          <div className="small muted">List tonight's dishes. Portions are sized to hit your protein first, then fill the calories you have left.</div>
          <textarea className="input" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="chicken thigh, rice, green beans" data-testid="fit-text" aria-label="Tonight's dishes" />
          <div className="small muted num">Left: {macroLine(left)}</div>
          <button className="btn primary" disabled={!text.trim() || busy} onClick={suggest} data-testid="fit-go">{busy ? 'Working...' : 'Suggest portions'}</button>
        </>}
        {res && <>
          {drafts.map((d, i) => <DraftRow key={d.id} d={d} free={res.items[i]?.free} onChange={(x) => setDrafts(drafts.map((y, j) => (j === i ? x : y)))} />)}
          {missing.length > 0 && <div className="small" style={{ color: 'var(--warn)' }}>No match for {missing.map((m) => `"${m}"`).join(', ')}. Log it in the Dinner box instead.</div>}
          <div className="small num" data-testid="fit-total">This dinner: {r0(tot.kcal)} / {r0(Math.max(0, left.kcal))} cal · {r0(tot.p)} / {r0(Math.max(0, left.p))} g protein</div>
          {res.note && <div className="small muted">{res.note}</div>}
          <div className="row"><button className="btn ghost" onClick={() => setRes(null)}>Back</button><button className="btn primary grow" disabled={!drafts.length} onClick={log} data-testid="fit-log">Log dinner</button></div>
        </>}
      </div>
    </Sheet>
  );
}
