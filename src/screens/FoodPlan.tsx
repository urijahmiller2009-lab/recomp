import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getKV, setKV } from '../db';
import type { WeekPlan, PlanDay } from '../types';
import { Icon } from '../components/Icon';
import { NumInput, Sheet, SubHeader, Empty, Bar, LineChart, Seg } from '../components/ui';
import { useToday, useCtx, useEngine, targetsFor, toast } from '../lib/hooks';
import { addDays, weekStart, fmtShort, DOW_SHORT, dow } from '../lib/dates';
import { buildPlans } from '../lib/schedule';
import { plannerInput, planDay, parsePick, templateMacros, momDinner, groceryList, prepPlan, ratingOf, type PlannerInput, quickAdd } from '../lib/food';
import { needsFrom } from '../lib/plannerStore';
import { sumMacros, dailyTotals, streak } from '../lib/macros';
import { nav } from '../lib/router';
import { DEFAULT_DISLIKES } from '../data/foods';

const wsFor = (today: string, week: string) => (week === 'next' ? weekStart(addDays(today, 7)) : weekStart(today));

// ---------------- weekly planner ----------------
export function PlannerScreen({ week }: { week: string }) {
  const today = useToday();
  const [which, setWhich] = useState(week);
  const ws = wsFor(today, which);
  const dates = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(ws, i)), [ws]);
  const ctx = useCtx(today);
  const engine = useEngine(today);
  const plan = useLiveQuery(() => db.plans.where('weekStart').equals(ws).last(), [ws]);
  const [inp, setInp] = useState<PlannerInput | null>(null);
  const [busy, setBusy] = useState(false);
  const [dinnerEdit, setDinnerEdit] = useState<PlanDay | null>(null);
  useEffect(() => { plannerInput().then(setInp); }, [plan?.id]);

  const build = async (keep?: WeekPlan) => {
    if (!ctx) return;
    setBusy(true);
    const base = await plannerInput();
    // learn from what was actually eaten most last week
    const last = await db.diary.where('date').between(addDays(ws, -7), addDays(ws, -1), true, true).toArray();
    const freq: Record<string, number> = {};
    for (const e of last) if (e.templateId) freq[e.templateId] = (freq[e.templateId] ?? 0) + 1;
    const ratings = [...base.ratings, ...Object.entries(freq).map(([k, n]) => ({ key: k, name: k, date: ws, rating: Math.min(5, 3 + n * 0.5), tags: [] }))];
    const inp2 = { ...base, ratings };
    const plans = buildPlans(ctx, dates);
    const dinner = await momDinner();
    const used = { b: new Set<string>(), l: new Set<string>() };
    const days = dates.map((d, i) => {
      const t = targetsFor(ctx.settings, plans[d], engine);
      return planDay(inp2, needsFrom(plans[d], t, dinner, i === 1 || i === 4), used);
    });
    const wp: WeekPlan = { ...(keep ?? {}), weekStart: ws, days, locked: false, created: Date.now() };
    await db.plans.put(wp);
    setBusy(false);
  };

  const swap = async (di: number, slot: string) => {
    if (!plan || !ctx) return;
    const day = plan.days[di];
    const old = slot === 'breakfast' ? day.breakfast : slot === 'lunch' ? day.lunch : day.snacks[+slot.split(':')[1]].t;
    await db.swaps.add({ templateId: parsePick(old).id, date: day.date });
    const base = await plannerInput();
    const plans = buildPlans(ctx, [day.date]);
    const t = targetsFor(ctx.settings, plans[day.date], engine);
    const used = { b: new Set(plan.days.filter((_, j) => j !== di).map((d) => parsePick(d.breakfast).id)), l: new Set(plan.days.filter((_, j) => j !== di).map((d) => parsePick(d.lunch).id)) };
    const fresh = planDay(base, needsFrom(plans[day.date], t, await momDinner(), false), used, [parsePick(old).id]);
    const nd: PlanDay = { ...day };
    if (slot === 'breakfast') nd.breakfast = fresh.breakfast; else if (slot === 'lunch') nd.lunch = fresh.lunch; else { const i = +slot.split(':')[1]; nd.snacks = day.snacks.map((s, j) => (j === i ? { ...s, t: fresh.snacks[i]?.t ?? s.t } : s)); }
    await db.plans.put({ ...plan, days: plan.days.map((d, j) => (j === di ? nd : d)) });
  };

  if (!ctx) return null;
  return (
    <div>
      <SubHeader title="Weekly meal plan" />
      <Seg value={which} onChange={setWhich} options={[{ v: 'this', label: 'This week' }, { v: 'next', label: 'Next week' }]} />
      <div className="small muted mt mb">{fmtShort(ws)} - {fmtShort(addDays(ws, 6))}. Friday: plan. Saturday: shop. Sunday: prep.</div>
      {!plan && <div className="card col"><div className="small">Builds Mon-Sun breakfasts, lunches and snacks from your likes, ratings and what you ate most last week, sized to each day's macros. Dinners default to Mom's dinner.</div><button className="btn primary" disabled={busy} onClick={() => build()}>{busy ? 'Planning...' : 'Plan this week'}</button></div>}
      {plan && (
        <>
          <div className="row mb" style={{ gap: 8 }}>
            {plan.locked ? <span className="chip good"><Icon name="check" size={14} />Locked</span> : <span className="chip warn">Draft: swap anything, then lock</span>}
            <div className="grow" />
            {!plan.locked && <button className="btn sm" onClick={() => build(plan)}>Rebuild</button>}
            <button className={`btn sm ${plan.locked ? '' : 'primary'}`} onClick={() => db.plans.put({ ...plan, locked: !plan.locked })}>{plan.locked ? 'Unlock' : 'Lock plan'}</button>
          </div>
          {plan.locked && <div className="row mb" style={{ gap: 8 }}><button className="btn sm grow" onClick={() => nav(`/food/grocery?week=${which}`)}><Icon name="cart" size={16} />Grocery list</button><button className="btn sm grow" onClick={() => nav(`/food/prep?week=${which}`)}><Icon name="bowl" size={16} />Prep day</button></div>}
          {inp && plan.days.map((d, di) => {
            const rows = [{ slot: 'breakfast', label: 'Breakfast', p: d.breakfast }, { slot: 'lunch', label: 'Lunch', p: d.lunch }, ...d.snacks.map((s, i) => ({ slot: `snack:${i}`, label: s.label, p: s.t }))];
            const tot = rows.reduce((a, r) => { const { id, factor } = parsePick(r.p); const t = inp.templates.find((x) => x.id === id); const m = t ? templateMacros(t, inp.fk, factor) : null; return m ? { kcal: a.kcal + m.kcal, p: a.p + m.p } : a; }, { kcal: 0, p: 0 });
            return (
              <div key={d.date} className="card">
                <div className="card-h"><h3>{DOW_SHORT[dow(d.date)]} {fmtShort(d.date)}</h3><span className="tiny muted">{Math.round(tot.kcal)} kcal + dinner | {Math.round(tot.p)} P</span></div>
                <div className="list">
                  {rows.map((r) => {
                    const { id, factor } = parsePick(r.p); const t = inp.templates.find((x) => x.id === id);
                    return (
                      <div key={r.slot} className="li">
                        <div className="grow" style={{ minWidth: 0 }}><div className="tiny muted">{r.label}</div><div className="small ellip">{t?.name ?? id}{factor !== 1 ? ` x${factor}` : ''}</div></div>
                        {d.logged[r.slot] && <span className="chip good">Eaten</span>}
                        {!plan.locked && <button className="icon-btn plain" onClick={() => swap(di, r.slot)}><Icon name="swap" size={18} /></button>}
                      </div>
                    );
                  })}
                  <div className="li"><div className="grow"><div className="tiny muted">Dinner</div><div className="small">{d.dinner === 'mom' ? "Mom's dinner" : d.dinner === 'sushi' ? 'Sushi' : d.dinner}</div></div>{!plan.locked && <button className="icon-btn plain" onClick={() => setDinnerEdit(d)}><Icon name="edit" size={18} /></button>}</div>
                </div>
              </div>
            );
          })}
        </>
      )}
      <Sheet open={!!dinnerEdit} onClose={() => setDinnerEdit(null)} title="Dinner">
        {dinnerEdit && plan && <DinnerEdit day={dinnerEdit} onSave={async (v) => { await db.plans.put({ ...plan, days: plan.days.map((x) => (x.date === dinnerEdit.date ? { ...x, dinner: v } : x)) }); setDinnerEdit(null); }} />}
      </Sheet>
    </div>
  );
}
function DinnerEdit({ day, onSave }: { day: PlanDay; onSave: (v: string) => void }) {
  const [v, setV] = useState(day.dinner === 'mom' ? '' : day.dinner);
  return <div className="col"><button className="btn" onClick={() => onSave('mom')}>Mom's dinner</button><input className="input" placeholder="Or type a dinner" value={v} onChange={(e) => setV(e.target.value)} /><button className="btn primary" disabled={!v} onClick={() => onSave(v)}>Save</button></div>;
}

// ---------------- grocery ----------------
export function GroceryScreen({ week }: { week: string }) {
  const today = useToday();
  const [which, setWhich] = useState(week);
  const ws = wsFor(today, which);
  const plan = useLiveQuery(() => db.plans.where('weekStart').equals(ws).last(), [ws]);
  const pantry = useLiveQuery(() => db.pantry.toArray(), []) ?? [];
  const checks = useLiveQuery(() => db.groceryChecks.where('key').startsWith(ws).toArray(), [ws]) ?? [];
  const [inp, setInp] = useState<PlannerInput | null>(null);
  useEffect(() => { plannerInput().then(setInp); }, []);
  const lines = plan && inp ? groceryList(plan, inp, pantry) : [];
  const need = lines.filter((l) => !l.have);
  const checked = new Set(checks.filter((c) => c.checked).map((c) => c.key));
  const stores = [...new Set(need.map((l) => l.store))];
  const text = () => stores.map((s) => `${s.toUpperCase()}\n` + [...new Set(need.filter((l) => l.store === s).map((l) => l.section))].map((sec) => `  ${sec}:\n` + need.filter((l) => l.store === s && l.section === sec).map((l) => `   - ${l.name}: ${l.packages > 1 ? l.packages + ' x ' : ''}${l.pkgLabel}`).join('\n')).join('\n')).join('\n\n');
  return (
    <div>
      <SubHeader title="Grocery list" right={<button className="icon-btn" aria-label="Share" onClick={async () => { const t = `Groceries for week of ${fmtShort(ws)}\n\n${text()}`; try { if (navigator.share) await navigator.share({ text: t }); else { await navigator.clipboard.writeText(t); toast('Copied - paste it into a text'); } } catch { /* cancelled */ } }}><Icon name="share" /></button>} />
      <Seg value={which} onChange={setWhich} options={[{ v: 'this', label: 'This week' }, { v: 'next', label: 'Next week' }]} />
      <div className="row mt mb"><span className="small muted grow">Totals for the week, minus what you have at home, rounded to real package sizes.</span><button className="btn sm" onClick={() => nav('/food/pantry')}>At home</button></div>
      {!plan && <Empty>No plan for this week yet. <button className="btn sm mt" onClick={() => nav(`/food/plan?week=${which}`)}>Plan it</button></Empty>}
      {plan && !plan.locked && <div className="card warn small">The plan isn't locked yet - the list may change.</div>}
      {stores.map((s) => (
        <div key={s} className="card">
          <h2 className="mb">{s}</h2>
          {[...new Set(need.filter((l) => l.store === s).map((l) => l.section))].map((sec) => (
            <div key={sec} className="mb">
              <div className="tiny muted b" style={{ textTransform: 'uppercase', letterSpacing: '0.05em' }}>{sec}</div>
              {need.filter((l) => l.store === s && l.section === sec).map((l) => {
                const key = `${ws}:${l.key}`, on = checked.has(key);
                return (
                  <button key={l.key} className="li" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left', opacity: on ? 0.5 : 1 }} onClick={() => db.groceryChecks.put({ key, checked: !on })}>
                    <span className={`check ${on ? 'on' : ''}`} style={{ width: 32, height: 32 }}><Icon name="check" size={16} /></span>
                    <div className="grow"><div style={{ textDecoration: on ? 'line-through' : undefined }}>{l.name}</div><div className="tiny muted">{l.packages > 1 ? `${l.packages} x ` : ''}{l.pkgLabel} (need ~{Math.round(l.servings * 10) / 10} x {l.unitLabel})</div></div>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      ))}
      {lines.some((l) => l.have) && <div className="small muted">Skipped (at home): {lines.filter((l) => l.have).map((l) => l.name).join(', ')}</div>}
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
      <div className="card list">{items.map((i) => <div key={i.id} className="li"><button className={`check ${i.have ? 'on' : ''}`} onClick={() => db.pantry.update(i.id!, { have: !i.have })}><Icon name="check" size={18} /></button><span className="grow">{i.name}</span><button className="icon-btn plain" onClick={() => db.pantry.delete(i.id!)}><Icon name="trash" size={18} /></button></div>)}</div>
      <p className="tiny muted">Checked items are left off the grocery list.</p>
    </div>
  );
}

// ---------------- prep ----------------
export function PrepScreen({ week }: { week: string }) {
  const today = useToday();
  const [which, setWhich] = useState(week);
  const ws = wsFor(today, which);
  const plan = useLiveQuery(() => db.plans.where('weekStart').equals(ws).last(), [ws]);
  const done = useLiveQuery(() => getKV<string[]>(`prep:${ws}`, []), [ws]) ?? [];
  const [inp, setInp] = useState<PlannerInput | null>(null);
  useEffect(() => { plannerInput().then(setInp); }, []);
  const p = plan && inp ? prepPlan(plan, inp) : null;
  const toggle = (id: string) => setKV(`prep:${ws}`, done.includes(id) ? done.filter((x) => x !== id) : [...done, id]);
  return (
    <div>
      <SubHeader title="Prep day" />
      <Seg value={which} onChange={setWhich} options={[{ v: 'this', label: 'This week' }, { v: 'next', label: 'Next week' }]} />
      {!p && <Empty>No plan for this week yet.</Empty>}
      {p && (
        <>
          <div className="card accent mt"><div className="b">Sunday prep: about {p.total} min</div><div className="small muted">Start the rice cooker and oven first, then do the stove work while they run.{p.total > 90 ? ' Over 90 min: move the stove items to Wednesday night.' : ''}</div></div>
          <div className="card list">
            {p.tasks.map((t) => (
              <button key={t.id} className="li" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left' }} onClick={() => toggle(t.id)}>
                <span className={`check ${done.includes(t.id) ? 'on' : ''}`} style={{ width: 32, height: 32 }}><Icon name="check" size={16} /></span>
                <div className="grow"><div className="small" style={{ textDecoration: done.includes(t.id) ? 'line-through' : undefined }}>{t.text}</div><div className="tiny muted">~{t.min} min{t.fresh ? ' | mid-week' : ''}</div></div>
              </button>
            ))}
          </div>
          <h3 className="mb">Containers</h3>
          <div className="card list">{p.containers.map((c, i) => <div key={i} className="li" style={{ alignItems: 'flex-start' }}><span className="chip">{c.day}</span><div className="grow small">{c.text}{c.fresh && <div className="tiny" style={{ color: 'var(--fat)' }}>Cook this one fresh mid-week (salmon/eggs keep 3-4 days)</div>}</div></div>)}</div>
        </>
      )}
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
        <div className="card accent col"><div className="b">Sushi tonight?</div><div className="small muted">Breakfast and lunch get replanned to be protein-forward and a bit lighter on carbs and fat (never skip meals). The rest is saved for dinner.</div>
          <button className="btn primary" onClick={async () => { await db.events.add({ type: 'sushi', title: 'Sushi dinner', start: today, end: today }); await db.kv.delete(`dayplan:${today}`); toast("Today's meals replanned"); }}>Sushi tonight</button></div>
      ) : <div className="card good small">Sushi tonight is on. Today's breakfast and lunch were replanned.</div>}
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
      <div className="card"><div className="small muted mb">Daily calories vs goal</div><LineChart data={logged.map((d) => ({ x: d, y: Math.round(tot[d].kcal) }))} series2={{ data: dates.map((d) => ({ x: d, y: targetsFor(ctx.settings, plans[d], engine).kcal })), color: '#9AA3AE' }} /></div>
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

export { NumInput };
