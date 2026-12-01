// Snap a photo of a meal -> estimated foods + macros -> adjust -> log.
import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { Meal } from '../types';
import { MEALS, MEAL_LABEL } from '../types';
import { Icon } from '../components/Icon';
import { NumInput, SubHeader } from '../components/ui';
import { nav } from '../lib/router';
import { useToday, useOnline, act, toast } from '../lib/hooks';
import { aiReady } from '../lib/coach';
import { prepareImage, readFoodPhoto, eatenTotals, itemMacros, blankItem, type ReviewItem } from '../lib/receipt';
import { mealForTime } from '../lib/defaults';
import { scaleMacros } from '../lib/macros';
import { applyNutritionAnswer, modeAReceiptPrompt, photoPrompt } from '../lib/receipt';
import { useEffect, useMemo } from 'react';
import type { Food } from '../types';
import { Sheet, Empty } from '../components/ui';
import { searchUsda, usdaToFood } from '../lib/fooddb';

export function FoodPhotoScreen({ meal: meal0, date }: { meal?: Meal; date?: string }) {
  const today = useToday();
  const d = date ?? today;
  const online = useOnline();
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const [img, setImg] = useState<{ blob: Blob; url: string } | null>(null);
  const [hint, setHint] = useState('');
  const [stage, setStage] = useState<'pick' | 'reading' | 'review'>('pick');
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [err, setErr] = useState('');
  const [meal, setMeal] = useState<Meal>(meal0 ?? mealForTime());
  const [match, setMatch] = useState<string | null>(null);
  const [askOpen, setAskOpen] = useState(false);
  const cam = useRef<HTMLInputElement>(null), lib = useRef<HTMLInputElement>(null);
  const ai = !!settings && aiReady(settings) && online;

  const pick = async (f?: File) => { if (!f) return; try { const blob = await prepareImage(f); setImg({ blob, url: URL.createObjectURL(blob) }); setErr(''); } catch (e: any) { setErr(e.message); } };
  const estimate = async () => {
    if (!img || !settings) return;
    if (!ai) { setItems([blankItem()]); setStage('review'); setAskOpen(true); return; }
    setStage('reading'); setErr('');
    try {
      const r = await readFoodPhoto(settings, img.blob, hint);
      if (!r.readable) { setErr("Couldn't tell what that is. Try a closer, brighter photo, or add a hint like \"chicken bowl\"."); setStage('pick'); return; }
      setItems(r.data.items); setStage('review');
    } catch (e: any) { setErr(e.message); setStage('pick'); }
  };
  const up = (key: string, patch: Partial<ReviewItem>) => setItems(items.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const tot = eatenTotals(items);
  const log = async () => {
    const xs = items.filter((i) => i.ate && i.name.trim());
    await act(`Logged ${xs.length} item${xs.length === 1 ? '' : 's'} to ${MEAL_LABEL[meal]}`, () => db.diary.bulkAdd(xs.map((it, n) => ({
      date: d, meal, name: it.name, servings: it.qty * it.portion, quick: true, ts: Date.now() + n,
      macros: scaleMacros(itemMacros(it), it.qty * it.portion), amountLabel: `${it.serving ?? 'photo estimate'}${it.portion !== 1 ? ` x ${it.portion}` : ''}`,
    }))));
    nav(d === today ? '/food' : `/food?date=${d}`, true);
  };

  return (
    <div>
      <SubHeader title="Photo of my food" />
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} data-testid="photo-camera" />
      <input ref={lib} type="file" accept="image/*" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} data-testid="photo-library" />
      {stage === 'pick' && (
        <>
          {img ? <img src={img.url} alt="Your food" style={{ width: '100%', maxHeight: 360, objectFit: 'cover', borderRadius: 16 }} /> : (
            <div className="col">
              <button className="btn primary big-btn" onClick={() => cam.current?.click()}><Icon name="camera" />Take a photo</button>
              <button className="btn big-btn" onClick={() => lib.current?.click()}><Icon name="upload" />Choose from photos</button>
              <div className="small muted center">Shoot from above with the whole plate in frame.</div>
            </div>
          )}
          {img && <>
            <input className="input mt" placeholder='Optional hint, e.g. "Chipotle chicken bowl, double chicken"' value={hint} onChange={(e) => setHint(e.target.value)} />
            <button className="btn primary block big-btn mt" onClick={estimate}><Icon name="bolt" />{ai ? 'Estimate macros' : 'Estimate with Claude'}</button>
            <button className="btn ghost block mt" onClick={() => { setImg(null); }}>Retake</button>
          </>}
          {!ai && <div className="small muted mt">{settings?.apiKey ? "You're offline: " : 'No Coach API key: '}you'll copy a question into the Claude app, attach this photo there, and paste the answer back.</div>}
          {err && <div className="card warn small mt">{err}</div>}
        </>
      )}
      {stage === 'reading' && <div className="card center" style={{ padding: '36px 16px' }}><div className="spinner" style={{ margin: '0 auto 14px' }} /><div className="b">Looking at your food...</div></div>}
      {stage === 'review' && (
        <>
          {img && <img src={img.url} alt="" style={{ width: '100%', maxHeight: 180, objectFit: 'cover', borderRadius: 14, marginBottom: 10 }} />}
          <div className="card" data-testid="photo-totals"><div className="row between"><span className="b">Total</span><span className="num"><b>{Math.round(tot.kcal)}</b> cal | <b style={{ color: 'var(--protein)' }}>{Math.round(tot.p)}</b> P | {Math.round(tot.c)} C | {Math.round(tot.f)} F</span></div></div>
          {items.map((it) => (
            <div key={it.key} className="card" style={{ opacity: it.ate ? 1 : 0.5 }} data-testid="photo-item">
              <div className="row">
                <input type="checkbox" checked={it.ate} onChange={(e) => up(it.key, { ate: e.target.checked })} style={{ width: 22, height: 22 }} aria-label={`Include ${it.name}`} />
                <input className="input grow" value={it.name} onChange={(e) => up(it.key, { name: e.target.value })} aria-label="Food" />
              </div>
              {it.serving && <div className="small muted mt">{it.serving}{it.confidence ? ` | ${it.confidence} confidence` : ''}</div>}
              <div className="row between mt">
                <span className="small b">Portion</span>
                <div className="row" style={{ gap: 6 }}>
                  {[0.5, 1, 1.5, 2].map((k) => <button key={k} className={`btn sm ${it.portion === k ? 'primary' : ''}`} onClick={() => up(it.key, { portion: k })}>{k === 1 ? 'As shown' : `x${k}`}</button>)}
                </div>
              </div>
              <div className="grid4 mt">{([['kcal', 'Cal'], ['p', 'Protein'], ['c', 'Carbs'], ['f', 'Fat']] as const).map(([k, l]) => <label key={k} className="field" style={{ fontSize: 13 }}>{l}<NumInput value={it[k]} onChange={(v) => up(it.key, { [k]: v } as any)} /></label>)}</div>
              <button className="btn sm ghost mt" onClick={() => setMatch(it.key)}><Icon name="search" size={16} />Swap for a database food</button>
            </div>
          ))}
          <button className="btn block" onClick={() => setItems([...items, blankItem()])}><Icon name="plus" size={18} />Add an item</button>
          {!ai && <button className="btn block mt" onClick={() => setAskOpen(true)}><Icon name="coach" size={18} />Ask Claude (copy and paste)</button>}
          <label className="field mt">Log to<select className="input" value={meal} onChange={(e) => setMeal(e.target.value as Meal)}>{MEALS.map((m) => <option key={m} value={m}>{MEAL_LABEL[m]}</option>)}</select></label>
          <button className="btn primary block big-btn mt" disabled={!items.some((i) => i.ate && i.kcal !== '')} onClick={log}><Icon name="check" />Log {Math.round(tot.kcal)} cal</button>
          <MatchSheet item={items.find((i) => i.key === match)} onClose={() => setMatch(null)} onPick={(f, label) => { up(match!, { name: f.name, kcal: Math.round(f.macros.kcal), p: Math.round(f.macros.p), c: Math.round(f.macros.c), f: Math.round(f.macros.f), serving: label, estimated: false }); setMatch(null); }} />
          <AskClaudeSheet open={askOpen} onClose={() => setAskOpen(false)} restaurant="" items={items.filter((i) => i.name)} photoMode onApply={(text) => {
            const r = applyNutritionAnswer(text, items.filter((i) => i.name));
            if (!r.ok) {
              // nothing named yet: take the items straight from Claude's answer
              const { parseReceiptAI } = require_parse(); const p = parseReceiptAI(text); if (!p.data.items.length) return r.error; setItems(p.data.items); setAskOpen(false); return null;
            }
            const byKey = Object.fromEntries(r.items.map((i) => [i.key, i])); setItems(items.map((i) => byKey[i.key] ?? i)); setAskOpen(false); toast('Filled in'); return null;
          }} />
        </>
      )}
    </div>
  );
}
import { parseReceiptAI as _parse } from '../lib/receipt';
const require_parse = () => ({ parseReceiptAI: _parse });

export function MatchSheet({ item, onClose, onPick }: { item?: ReviewItem; onClose: () => void; onPick: (f: Food, label: string) => void }) {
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

export function AskClaudeSheet({ open, onClose, restaurant, items, onApply, photoMode }: { open: boolean; onClose: () => void; restaurant: string; items: ReviewItem[]; onApply: (text: string) => string | null; photoMode?: boolean }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const prompt = useMemo(() => (photoMode ? photoPrompt() : modeAReceiptPrompt(restaurant, items)), [restaurant, items, photoMode]);
  return (
    <Sheet open={open} onClose={onClose} title="Ask Claude">
      <div className="small muted mb">1. Copy the question. 2. Paste it into the Claude app{photoMode ? ' and attach the same photo' : ''}. 3. Copy Claude's whole answer and paste it below.</div>
      <button className="btn primary block" onClick={async () => { try { await navigator.clipboard.writeText(prompt); toast('Copied. Paste it into the Claude app.'); } catch { toast("Couldn't copy - select the text below instead"); } }}><Icon name="copy" size={18} />Copy question for Claude</button>
      <details className="mt"><summary className="small muted">See the question</summary><pre className="small" style={{ whiteSpace: 'pre-wrap', userSelect: 'text' }}>{prompt}</pre></details>
      <textarea className="input mt" style={{ minHeight: 120 }} placeholder="Paste Claude's answer here" value={text} onChange={(e) => { setText(e.target.value); setErr(''); }} aria-label="Claude's answer" />
      {err && <div className="small mt" style={{ color: 'var(--bad)' }}>{err}</div>}
      <button className="btn block mt" disabled={!text.trim()} onClick={() => { const e = onApply(text); if (e) setErr(e); else setText(''); }}>Fill in nutrition</button>
    </Sheet>
  );
}

