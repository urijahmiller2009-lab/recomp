// Scan receipt -> review -> save as a restaurant meal (or log once).
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { Food, Meal } from '../types';
import { MEALS, MEAL_LABEL } from '../types';
import { Icon } from '../components/Icon';
import { NumInput, Sheet, SubHeader, Empty } from '../components/ui';
import { nav } from '../lib/router';
import { useToday, useOnline, toast } from '../lib/hooks';
import { fmtShort } from '../lib/dates';
import { aiReady } from '../lib/coach';
import { allRecipes } from '../lib/recipes';
import { searchUsda, usdaToFood } from '../lib/fooddb';
import {
  type ReviewItem, blankItem, cleanReceiptLines, prepareImage, ocrImages, readWithClaude, warmOcr, ocrWarmed,
  eatenTotals, neverWarning, holdOcr, findSameOrder, restaurantNames, mealForTime, modeAReceiptPrompt, applyNutritionAnswer, reviewFromRecipe,
} from '../lib/receipt';
import { saveRestaurantMeal, logRestaurantOrder, logItemsOnce } from '../lib/restaurant';

type Stage = 'pick' | 'reading' | 'lines' | 'review' | 'failed';
interface Line { key: string; name: string; qty: number; modifiers: string[]; price?: number; on: boolean }

export function ReceiptScreen({ meal: meal0, date, editId }: { meal?: Meal; date?: string; editId?: string }) {
  const today = useToday();
  const d = date ?? today;
  const online = useOnline();
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const recipes = useLiveQuery(() => allRecipes(), []) ?? [];
  const [stage, setStage] = useState<Stage>(editId ? 'review' : 'pick');
  const [imgs, setImgs] = useState<Blob[]>([]);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ p: number; label: string }>({ p: 0, label: '' });
  const [failMsg, setFailMsg] = useState('');
  const [notice, setNotice] = useState('');
  const [forceLocal, setForceLocal] = useState(false);
  const [usedAI, setUsedAI] = useState(false);
  const [restaurant, setRestaurant] = useState('');
  const [rDate, setRDate] = useState(d);
  const [receiptDate, setReceiptDate] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [meal, setMeal] = useState<Meal>(meal0 ?? mealForTime());
  const [busy, setBusy] = useState(false);
  const cam = useRef<HTMLInputElement>(null), lib = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const useAI = !!settings && aiReady(settings) && online && !forceLocal;

  // editing a saved restaurant meal reuses this review screen
  const editing = useLiveQuery(async () => (editId ? db.recipes.get(editId) : undefined), [editId]);
  useEffect(() => { if (editing?.restaurant) { const p = reviewFromRecipe(editing); setRestaurant(p.restaurant); setItems(p.items); } }, [editing?.id]);
  // get the on-device reader ready for airplane mode while we're online
  useEffect(() => holdOcr(), []);
  useEffect(() => { if (online && !ocrWarmed()) warmOcr(); }, [online]);
  useEffect(() => () => { thumbs.forEach((t) => URL.revokeObjectURL(t)); abort.current?.abort(); }, []);

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    try {
      const out: Blob[] = [];
      for (const f of Array.from(files).slice(0, 3 - imgs.length)) out.push(await prepareImage(f));
      setImgs((x) => [...x, ...out].slice(0, 3));
      setThumbs((x) => [...x, ...out.map((b) => URL.createObjectURL(b))].slice(0, 3));
    } catch (e: any) { setFailMsg(e.message ?? "Couldn't open that picture."); setStage('failed'); }
  };

  const read = async () => {
    if (!imgs.length || !settings) return;
    setStage('reading'); setNotice(''); setProgress({ p: 0, label: 'Reading your receipt...' });
    if (useAI) {
      abort.current = new AbortController();
      try {
        const r = await readWithClaude(settings, imgs, today, abort.current.signal);
        if (!r.readable) { setFailMsg("Couldn't read that, try again or choose a screenshot."); setStage('failed'); return; }
        setUsedAI(true);
        setRestaurant(r.data.restaurant); if (r.data.date && r.data.date <= today && r.data.date !== d) setReceiptDate(r.data.date);
        setItems(r.data.items);
        if (r.problems.length) setNotice(`Some of the answer was incomplete (${r.problems.slice(0, 2).join(' ')}). Fix or add items below.`);
        setStage('review');
        return;
      } catch (e: any) {
        if (e?.name === 'AbortError') { setStage('pick'); return; }
        setNotice(`Built-in AI didn't work (${e.message}). Reading it on this phone instead.`);
      }
    }
    try {
      const text = await ocrImages(imgs, (p, s) => setProgress({ p, label: s.includes('recogniz') ? 'Reading your receipt...' : 'Getting the receipt reader ready...' }));
      const c = cleanReceiptLines(text);
      if (!c.items.length) { setFailMsg("Couldn't read that, try again or choose a screenshot."); setStage('failed'); return; }
      setUsedAI(false);
      setRestaurant(c.restaurant); if (c.date && c.date <= today && c.date !== d) setReceiptDate(c.date);
      setLines(c.items.map((i, n) => ({ key: `l${n}`, ...i, on: true })));
      setStage('lines');
    } catch (e: any) {
      setFailMsg(navigator.onLine ? `Couldn't read that (${e.message}). Try again or choose a screenshot.` : `The receipt reader isn't on this phone yet. Open Scan receipt once while online, then it works in airplane mode. You can still type the items in.`);
      setStage('failed');
    }
  };

  const reset = () => { thumbs.forEach((t) => URL.revokeObjectURL(t)); setImgs([]); setThumbs([]); setStage('pick'); setFailMsg(''); };
  const manual = () => { setItems([blankItem()]); setStage('review'); };
  const title = editId ? 'Edit restaurant meal' : 'Scan receipt';

  return (
    <div>
      <SubHeader title={title} />
      {/* hidden inputs: rear camera, and the photo library (screenshots) */}
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} data-testid="receipt-camera" />
      <input ref={lib} type="file" accept="image/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} data-testid="receipt-library" />

      {stage === 'pick' && (
        <>
          {!imgs.length ? (
            <>
              <div className="card">
                <div className="row" style={{ alignItems: 'flex-start', gap: 14 }}>
                  <FramingGuide />
                  <div className="grow">
                    <div className="b" style={{ fontSize: 17 }}>Get the whole receipt in</div>
                    <ul className="small muted" style={{ paddingLeft: 18, margin: '6px 0 0', lineHeight: 1.5 }}>
                      <li>Lay it flat on a dark table.</li>
                      <li>Fill the frame top to bottom.</li>
                      <li>Long receipt? Take 2 photos (top half, bottom half).</li>
                      <li>Online order? A screenshot works best.</li>
                    </ul>
                  </div>
                </div>
              </div>
              <button className="btn primary block big-btn" onClick={() => cam.current?.click()}><Icon name="camera" />Take a photo</button>
              <button className="btn block big-btn mt" onClick={() => lib.current?.click()}><Icon name="upload" />Choose screenshot / photo</button>
              <button className="btn ghost block mt" onClick={manual}><Icon name="edit" size={18} />Type the order in instead</button>
            </>
          ) : (
            <>
              <div className="card">
                <div className="row wrap" style={{ gap: 8 }}>{thumbs.map((t, i) => <img key={i} src={t} alt={`Receipt photo ${i + 1}`} style={{ height: 150, borderRadius: 10, border: '1px solid var(--border)' }} />)}</div>
                <div className="small muted mt">{imgs.length} photo{imgs.length === 1 ? '' : 's'}, shrunk to {Math.round(imgs.reduce((a, b) => a + b.size, 0) / 1024)} KB</div>
              </div>
              <button className="btn primary block big-btn" onClick={read}><Icon name="receipt" />Read receipt</button>
              {imgs.length < 3 && <button className="btn block mt" onClick={() => cam.current?.click()}><Icon name="plus" size={18} />Add another photo of this receipt</button>}
              <button className="btn ghost block mt" onClick={reset}>Start over</button>
            </>
          )}
          <div className="card small mt">
            {useAI ? <><b>Reading with: built-in AI.</b> The photo is sent to Claude with your Coach key, which reads the items and estimates the nutrition.</>
              : <><b>Reading with: this phone (free, works offline).</b> You pick what you ate, then fill in nutrition with Ask Claude, the food database, or by hand.{settings && !settings.apiKey && ' Add a Coach API key in Settings to have it read and estimate automatically.'}{settings?.apiKey && !online && ' (Offline right now.)'}</>}
            {settings && aiReady(settings) && online && <label className="row mt" style={{ gap: 8 }}><input type="checkbox" checked={forceLocal} onChange={(e) => setForceLocal(e.target.checked)} style={{ width: 22, height: 22 }} />Read on this phone instead</label>}
          </div>
        </>
      )}

      {stage === 'reading' && (
        <div className="card center" style={{ padding: '36px 16px' }} aria-live="polite">
          <div className="spinner" style={{ margin: '0 auto 14px' }} />
          <div className="b" style={{ fontSize: 18 }}>{progress.label || 'Reading your receipt...'}</div>
          {!useAI && progress.p > 0 && <div className="bar mt" style={{ maxWidth: 240, margin: '12px auto 0' }}><i style={{ width: `${Math.round(progress.p * 100)}%`, background: 'var(--accent)' }} /></div>}
          <div className="small muted mt">{useAI ? 'Reading items and estimating nutrition, about 10 seconds.' : 'Reading on this phone, about 5-15 seconds.'}</div>
          {notice && <div className="small mt" style={{ color: 'var(--fat)' }}>{notice}</div>}
          {useAI && <button className="btn ghost mt" onClick={() => abort.current?.abort()}>Cancel</button>}
        </div>
      )}

      {stage === 'failed' && (
        <div className="card warn">
          <div className="row" style={{ gap: 10 }}><Icon name="alert" /><div className="b" style={{ fontSize: 17 }}>{failMsg}</div></div>
          <div className="col mt" style={{ gap: 8 }}>
            <button className="btn primary" onClick={() => { reset(); setTimeout(() => cam.current?.click()); }}><Icon name="camera" size={18} />Try again</button>
            <button className="btn" onClick={() => { reset(); setTimeout(() => lib.current?.click()); }}><Icon name="upload" size={18} />Choose a screenshot</button>
            <button className="btn ghost" onClick={manual}><Icon name="edit" size={18} />Type the items in</button>
          </div>
        </div>
      )}

      {stage === 'lines' && (
        <LinesStep restaurant={restaurant} setRestaurant={setRestaurant} lines={lines} setLines={setLines} notice={notice} names={restaurantNames(recipes)}
          onNext={() => { setItems(lines.filter((l) => l.on && l.name.trim()).map((l) => ({ ...blankItem(l.name.trim()), qty: l.qty, modifiers: l.modifiers, price: l.price }))); setNotice(''); setStage('review'); }} />
      )}

      {stage === 'review' && settings && (
        <Review
          restaurant={restaurant} setRestaurant={setRestaurant} date={rDate} setDate={setRDate} today={today} receiptDate={receiptDate}
          items={items} setItems={setItems} meal={meal} setMeal={setMeal} notice={notice} usedAI={usedAI}
          dislikes={settings.dislikes} names={restaurantNames(recipes)} editId={editId}
          same={editId ? undefined : findSameOrder(recipes, restaurant, items)} busy={busy}
          onSave={async (mode) => {
            const eaten = items.filter((i) => i.ate && i.name.trim());
            if (!eaten.length) { toast('Check at least one item you ate'); return; }
            const missing = eaten.filter((i) => i.kcal === '');
            setBusy(true);
            try {
              if (mode === 'once') { await logItemsOnce(restaurant, items, rDate, meal); toast(`Logged to ${MEAL_LABEL[meal]}`); nav(rDate === today ? '/food' : `/food?date=${rDate}`, true); return; }
              const same = editId ? undefined : findSameOrder(recipes, restaurant, items);
              const r = await saveRestaurantMeal(restaurant, items, { existingId: editId ?? same?.id, date: rDate, mealHint: meal });
              if (settings.keepReceiptPhotos && imgs.length) await db.receipts.bulkAdd(imgs.map((blob) => ({ date: rDate, restaurant: r.restaurant!.name, recipeId: r.id, blob })));
              if (missing.length) setTimeout(() => toast(`${missing.length} item${missing.length === 1 ? ' has' : 's have'} no calories yet - edit the meal to add them`), 2800);
              if (mode === 'log') { await logRestaurantOrder(r, rDate, meal, 1); toast(`Saved and logged to ${MEAL_LABEL[meal]}`); nav(rDate === today ? '/food' : `/food?date=${rDate}`, true); }
              else { toast(editId ? 'Saved' : `Saved to Recipe Book under ${r.restaurant!.name}`); nav(`/food/recipe/${r.id}`, true); }
            } finally { setBusy(false); }
          }}
          onLogUsual={async (r) => { await logRestaurantOrder(r, rDate, meal, 1); toast(`Logged your usual ${r.restaurant!.name} order`); nav(rDate === today ? '/food' : `/food?date=${rDate}`, true); }}
          onDelete={editId ? async () => { if (!confirm('Delete this restaurant meal from your Recipe Book? Its items stay in My Foods.')) return; await db.recipes.delete(editId); await db.receipts.where('recipeId').equals(editId).delete(); nav('/food/recipes?tag=Restaurant', true); } : undefined}
        />
      )}
    </div>
  );
}

function FramingGuide() {
  return (
    <svg width="64" height="104" viewBox="0 0 64 104" aria-hidden="true" style={{ flex: 'none' }}>
      <rect x="2" y="2" width="60" height="100" rx="8" fill="none" stroke="var(--accent)" strokeWidth="2" strokeDasharray="6 4" />
      <path d="M16 10h32v80l-4-3-4 3-4-3-4 3-4-3-4 3-4-3-4 3z" fill="var(--card2)" stroke="var(--muted)" strokeWidth="1.5" />
      {[20, 28, 36, 44, 52, 60, 68].map((y) => <path key={y} d={`M21 ${y}h${y % 16 === 4 ? 14 : 22}`} stroke="var(--muted)" strokeWidth="2" strokeLinecap="round" />)}
    </svg>
  );
}

function LinesStep({ restaurant, setRestaurant, lines, setLines, notice, names, onNext }: { restaurant: string; setRestaurant: (s: string) => void; lines: Line[]; setLines: (l: Line[]) => void; notice: string; names: string[]; onNext: () => void }) {
  const [add, setAdd] = useState('');
  return (
    <>
      {notice && <div className="card warn small">{notice}</div>}
      <div className="card col">
        <label className="field">Restaurant<input className="input" list="rest-names" value={restaurant} onChange={(e) => setRestaurant(e.target.value)} placeholder="e.g. Viva Chicken" /></label>
        <datalist id="rest-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
      </div>
      <div className="card">
        <h2>Which of these did you eat?</h2>
        <div className="small muted mb">Read on this phone. Uncheck anything that isn't yours (or isn't food). You can fix names on the next screen.</div>
        <div className="list">
          {lines.map((l, i) => (
            <label key={l.key} className="li" style={{ gap: 12 }}>
              <input type="checkbox" checked={l.on} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} style={{ width: 24, height: 24, flex: 'none' }} />
              <div className="grow"><div style={{ fontSize: 16 }}>{l.qty > 1 ? `${l.qty} x ` : ''}{l.name}</div>{l.modifiers.length > 0 && <div className="small muted">{l.modifiers.join(', ')}</div>}</div>
              {l.price != null && <span className="small muted num">${l.price.toFixed(2)}</span>}
            </label>
          ))}
        </div>
        <div className="row mt"><input className="input" placeholder="Missing something? Add an item" value={add} onChange={(e) => setAdd(e.target.value)} /><button className="btn" disabled={!add.trim()} onClick={() => { setLines([...lines, { key: `a${Date.now()}`, name: add.trim(), qty: 1, modifiers: [], on: true }]); setAdd(''); }}>Add</button></div>
      </div>
      <button className="btn primary block big-btn" disabled={!lines.some((l) => l.on)} onClick={onNext}>Next: nutrition<Icon name="right" size={18} /></button>
    </>
  );
}

function Review(p: {
  restaurant: string; setRestaurant: (s: string) => void; date: string; setDate: (s: string) => void; today: string; receiptDate: string | null;
  items: ReviewItem[]; setItems: (x: ReviewItem[]) => void; meal: Meal; setMeal: (m: Meal) => void; notice: string; usedAI: boolean;
  dislikes: string[]; names: string[]; editId?: string; same?: import('../types').Recipe; busy: boolean;
  onSave: (mode: 'save' | 'log' | 'once') => void; onLogUsual: (r: import('../types').Recipe) => void; onDelete?: () => void;
}) {
  const { items, setItems } = p;
  const [match, setMatch] = useState<string | null>(null);
  const [askOpen, setAskOpen] = useState(false);
  const tot = eatenTotals(items);
  const up = (key: string, patch: Partial<ReviewItem>) => setItems(items.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const needNutrition = items.some((i) => i.ate && i.kcal === '');
  return (
    <>
      {p.notice && <div className="card warn small">{p.notice}</div>}
      <div className="card col">
        <label className="field">Restaurant<input className="input" list="rest-names2" value={p.restaurant} onChange={(e) => p.setRestaurant(e.target.value)} placeholder="e.g. Viva Chicken" /></label>
        <datalist id="rest-names2">{p.names.map((n) => <option key={n} value={n} />)}</datalist>
        {!p.editId && <label className="field">Date<input className="input" type="date" value={p.date} max={p.today} onChange={(e) => e.target.value && p.setDate(e.target.value)} /></label>}
        {!p.editId && p.receiptDate && p.receiptDate !== p.date && <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => p.setDate(p.receiptDate!)}>Receipt is from {fmtShort(p.receiptDate)}. Log it on that day</button>}
      </div>

      {p.same && (
        <div className="card accent">
          <div className="b" style={{ fontSize: 17 }}>Same as your usual {p.same.restaurant!.name} order</div>
          <div className="small muted">Ordered {p.same.restaurant!.timesOrdered} time{p.same.restaurant!.timesOrdered === 1 ? '' : 's'}{p.same.restaurant!.lastHad ? `, last on ${fmtShort(p.same.restaurant!.lastHad)}` : ''}. No need to save it twice.</div>
          <button className="btn primary block mt" onClick={() => p.onLogUsual(p.same!)}><Icon name="check" size={18} />Log your usual {p.same.restaurant!.name} order</button>
        </div>
      )}

      {needNutrition && (
        <div className="card">
          <div className="b">Nutrition needed</div>
          <div className="small muted mb">Fill in each item one of three ways.</div>
          <button className="btn block" onClick={() => setAskOpen(true)}><Icon name="coach" size={18} />Ask Claude (copy and paste)</button>
          <div className="small muted mt">Or tap "Find in food database" on an item, or type the numbers in.</div>
        </div>
      )}

      {items.map((it, idx) => {
        const warn = neverWarning(it, p.dislikes);
        return (
          <div key={it.key} className="card" style={{ opacity: it.ate ? 1 : 0.55 }} data-testid="receipt-item">
            <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
              <label className="row" style={{ gap: 6, flex: 'none', paddingTop: 10 }}><input type="checkbox" aria-label={`I ate ${it.name || 'this item'}`} checked={it.ate} onChange={(e) => up(it.key, { ate: e.target.checked })} style={{ width: 24, height: 24 }} /></label>
              <div className="grow" style={{ minWidth: 0 }}>
                <input className="input" style={{ fontWeight: 600 }} value={it.name} placeholder="Item name" onChange={(e) => up(it.key, { name: e.target.value })} aria-label={`Item ${idx + 1} name`} />
                <div className="small muted mt" style={{ marginTop: 4 }}>{it.ate ? 'I ate this' : "Not mine - won't be saved"}</div>
              </div>
              <button className="icon-btn plain" onClick={() => setItems(items.filter((x) => x.key !== it.key))} aria-label="Remove item"><Icon name="trash" size={18} /></button>
            </div>
            {it.ate && (
              <>
                <div className="row between mt">
                  <span className="small b">Quantity</span>
                  <div className="row" style={{ gap: 6 }}>
                    <button className="icon-btn" onClick={() => up(it.key, { qty: Math.max(1, it.qty - 1) })} aria-label="Less"><Icon name="minus" size={18} /></button>
                    <span className="b num" style={{ minWidth: 28, textAlign: 'center', fontSize: 18 }}>{it.qty}</span>
                    <button className="icon-btn" onClick={() => up(it.key, { qty: Math.min(20, it.qty + 1) })} aria-label="More"><Icon name="plus" size={18} /></button>
                  </div>
                </div>
                <div className="row between mt">
                  <span className="small b">I ate</span>
                  <div className="row" style={{ gap: 6 }}>
                    <button className={`btn sm ${it.portion === 1 ? 'primary' : ''}`} onClick={() => up(it.key, { portion: 1 })}>All</button>
                    <button className={`btn sm ${it.portion === 0.5 ? 'primary' : ''}`} onClick={() => up(it.key, { portion: 0.5 })}>Half</button>
                    <button className="icon-btn" onClick={() => up(it.key, { portion: Math.max(0.25, +(it.portion - 0.25).toFixed(2)) })} aria-label="Less of it"><Icon name="minus" size={16} /></button>
                    <span className="b num" style={{ minWidth: 44, textAlign: 'center' }}>{Math.round(it.portion * 100)}%</span>
                    <button className="icon-btn" onClick={() => up(it.key, { portion: Math.min(1, +(it.portion + 0.25).toFixed(2)) })} aria-label="More of it"><Icon name="plus" size={16} /></button>
                  </div>
                </div>
                <label className="field mt">Add-ons / changes<input className="input" value={it.modifiers.join(', ')} placeholder="e.g. aji sauce, no onions" onChange={(e) => up(it.key, { modifiers: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} /></label>
                <div className="row between mt" style={{ marginBottom: 4 }}>
                  <span className="small b">Nutrition for 1{it.serving ? ` (${it.serving})` : ''}</span>
                  {it.estimated && <span className={`chip ${it.confidence === 'high' ? 'good' : it.confidence === 'low' ? 'bad' : 'warn'}`}>Estimate{it.confidence ? `: ${it.confidence}` : ''}</span>}
                </div>
                <div className="grid4">
                  {([['kcal', 'Cal'], ['p', 'Protein'], ['c', 'Carbs'], ['f', 'Fat']] as const).map(([k, l]) => (
                    <label key={k} className="field" style={{ fontSize: 13 }}>{l}<NumInput value={it[k]} onChange={(v) => up(it.key, { [k]: v, estimated: it.estimated && v !== '' } as any)} aria-label={`${it.name} ${l}`} /></label>
                  ))}
                </div>
                {it.note && <div className="small muted mt">{it.note}</div>}
                {warn && <div className="small mt" style={{ color: 'var(--fat)' }}><Icon name="alert" size={14} /> Has {warn}, which is on your Never list.</div>}
                <button className="btn sm ghost mt" onClick={() => setMatch(it.key)}><Icon name="search" size={16} />Find in food database</button>
              </>
            )}
          </div>
        );
      })}
      <button className="btn block" onClick={() => setItems([...items, blankItem()])}><Icon name="plus" size={18} />Add an item</button>

      <div className="card accent mt" data-testid="receipt-totals">
        <div className="small muted b">What I ate</div>
        <div className="grid4 center mt">
          <div><div className="big-key" style={{ fontSize: 24 }}>{Math.round(tot.kcal)}</div><div className="small muted">cal</div></div>
          <div><div className="big-key" style={{ fontSize: 24, color: 'var(--protein)' }}>{Math.round(tot.p)}</div><div className="small muted">g protein</div></div>
          <div><div className="big-key" style={{ fontSize: 24, color: 'var(--carbs)' }}>{Math.round(tot.c)}</div><div className="small muted">g carbs</div></div>
          <div><div className="big-key" style={{ fontSize: 24, color: 'var(--fat)' }}>{Math.round(tot.f)}</div><div className="small muted">g fat</div></div>
        </div>
        {items.some((i) => i.estimated) && <div className="small muted mt center">Includes estimates. Edit any number that looks off.</div>}
      </div>

      {p.editId ? (
        <div className="col" style={{ gap: 8 }}>
          <button className="btn primary block big-btn" disabled={p.busy} onClick={() => p.onSave('save')}>Save changes</button>
          {p.onDelete && <button className="btn ghost danger block" onClick={p.onDelete}>Delete restaurant meal</button>}
        </div>
      ) : (
        <div className="col" style={{ gap: 8 }}>
          <label className="field">Meal to log to<select className="input" value={p.meal} onChange={(e) => p.setMeal(e.target.value as Meal)}>{MEALS.map((m) => <option key={m} value={m}>{MEAL_LABEL[m]}</option>)}</select></label>
          <button className="btn primary block big-btn" disabled={p.busy} onClick={() => p.onSave('log')}><Icon name="check" size={18} />Save and log now</button>
          <button className="btn block" disabled={p.busy} onClick={() => p.onSave('save')}><Icon name="book" size={18} />Save as meal</button>
          <button className="btn ghost block" disabled={p.busy} onClick={() => p.onSave('once')}>Log once, don't save</button>
        </div>
      )}

      <MatchSheet item={items.find((i) => i.key === match)} onClose={() => setMatch(null)} onPick={(f, label) => { up(match!, { kcal: Math.round(f.macros.kcal), p: Math.round(f.macros.p), c: Math.round(f.macros.c), f: Math.round(f.macros.f), estimated: false, confidence: undefined, note: `Matched: ${f.name} (${label})`, serving: undefined }); setMatch(null); }} />
      <AskClaudeSheet open={askOpen} onClose={() => setAskOpen(false)} restaurant={p.restaurant} items={items.filter((i) => i.ate)} onApply={(text) => {
        const r = applyNutritionAnswer(text, items.filter((i) => i.ate));
        if (!r.ok) return r.error;
        const byKey = Object.fromEntries(r.items.map((i) => [i.key, i]));
        setItems(items.map((i) => byKey[i.key] ?? i));
        if (!p.restaurant && r.restaurant) p.setRestaurant(r.restaurant);
        toast(`Filled ${r.filled} item${r.filled === 1 ? '' : 's'}`); setAskOpen(false); return null;
      }} />
    </>
  );
}

function MatchSheet({ item, onClose, onPick }: { item?: ReviewItem; onClose: () => void; onPick: (f: Food, label: string) => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Food[]>([]);
  useEffect(() => { if (item) setQ(item.name.replace(/^\d+\s*/, '')); }, [item?.key]);
  useEffect(() => { let on = true; (async () => {
    if (q.trim().length < 2) { setHits([]); return; }
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const mine = (await db.foods.toArray()).filter((f) => words.every((w) => `${f.name} ${f.brand ?? ''}`.toLowerCase().includes(w))).slice(0, 8);
    const gen = (await searchUsda(q, 12)).map((u) => usdaToFood(u));
    if (on) setHits([...mine, ...gen]);
  })(); return () => { on = false; }; }, [q]);
  const label = (f: Food) => f.serving.label ?? `${f.serving.qty} ${f.serving.unit}`;
  return (
    <Sheet open={!!item} onClose={onClose} title="Find a close match">
      <div className="small muted mb">Pick the closest food. Its numbers fill in for 1 of "{item?.name}". Adjust after if the portion is different.</div>
      <input className="input mb" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. rotisserie chicken thigh" />
      <div className="list">
        {hits.map((f, i) => (
          <button key={i} className="li" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left', color: 'var(--text)' }} onClick={() => onPick(f, label(f))}>
            <div className="grow" style={{ minWidth: 0 }}><div className="ellip" style={{ fontSize: 16 }}>{f.name}</div><div className="small muted ellip">{label(f)}{f.source === 'usda' ? ' | generic' : ''}</div></div>
            <div className="right"><div className="b num">{Math.round(f.macros.kcal)} cal</div><div className="small num" style={{ color: 'var(--protein)' }}>{Math.round(f.macros.p)} g P</div></div>
          </button>
        ))}
        {q.length >= 2 && !hits.length && <Empty>No match. Try a simpler word, like "chicken thigh" or "fries".</Empty>}
      </div>
    </Sheet>
  );
}

function AskClaudeSheet({ open, onClose, restaurant, items, onApply }: { open: boolean; onClose: () => void; restaurant: string; items: ReviewItem[]; onApply: (text: string) => string | null }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const prompt = useMemo(() => modeAReceiptPrompt(restaurant, items), [restaurant, items]);
  return (
    <Sheet open={open} onClose={onClose} title="Ask Claude">
      <div className="small muted mb">1. Copy the question. 2. Paste it into the Claude app. 3. Copy Claude's whole answer and paste it below.</div>
      <button className="btn primary block" onClick={async () => { try { await navigator.clipboard.writeText(prompt); toast('Copied. Paste it into the Claude app.'); } catch { toast("Couldn't copy - select the text below instead"); } }}><Icon name="copy" size={18} />Copy question for Claude</button>
      <details className="mt"><summary className="small muted">See the question</summary><pre className="small" style={{ whiteSpace: 'pre-wrap', userSelect: 'text' }}>{prompt}</pre></details>
      <textarea className="input mt" style={{ minHeight: 120 }} placeholder="Paste Claude's answer here" value={text} onChange={(e) => { setText(e.target.value); setErr(''); }} aria-label="Claude's answer" />
      {err && <div className="small mt" style={{ color: 'var(--bad)' }}>{err}</div>}
      <button className="btn block mt" disabled={!text.trim()} onClick={() => { const e = onApply(text); if (e) setErr(e); else setText(''); }}>Fill in nutrition</button>
    </Sheet>
  );
}

export function goReceipt(meal?: Meal, date?: string) { nav(`/food/receipt${meal || date ? `?${[meal && `meal=${meal}`, date && `date=${date}`].filter(Boolean).join('&')}` : ''}`); }
