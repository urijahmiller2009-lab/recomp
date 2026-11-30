import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { Route } from '../lib/router';
import { nav } from '../lib/router';
import { Icon } from '../components/Icon';
import { Seg, Empty } from '../components/ui';
import { useToday, useOnline, toast , act } from '../lib/hooks';
import { buildContext, modeAPrompt, parseCoach, callClaude, systemPrompt, coachPhotos, blobToB64, type CoachJSON } from '../lib/coach';
import { allRecipes, logRecipe } from '../lib/recipes';
import { TopBar, SubTabs } from '../components/nav';
import { CoachSettings } from './Settings';
import { AiReviewCard } from './LiftLogger';
import { fmtShort } from '../lib/dates';
import type { Meal } from '../types';

const QUICK = [
  { label: "Plan today's meals", text: "Plan the rest of today's meals to hit my targets, using foods I like from Publix/Costco. Dinner is Mom's cooking." },
  { label: 'Swap a meal', text: 'Suggest 3 swaps for my lunch tomorrow based on my top-rated meals. Packable for school.' },
  { label: 'Sushi tonight', text: "I'm going to all-you-can-eat sushi tonight. Adjust my day (never skip meals) and tell me what to order." },
  { label: 'Tournament Saturday', text: 'I have a tournament Saturday. Adjust Thursday-Sunday: training, fueling, and game-day food.' },
  { label: 'Missed lunch', text: 'I missed lunch today. How do I make up protein and calories for the rest of the day?' },
  { label: "Explain today's lift", text: "Explain today's lift and my next-time targets in plain English. What should I focus on?" },
  { label: 'Meals I liked', text: "Summarize what meals I've liked and disliked and what that says about what to plan more of." },
  { label: 'Physique check', text: 'How is my physique trending? Look at my waist, shoulders, ratio, weight trend and progress photos.', photos: true },
];

const COACH_TABS = [{ id: 'chat', label: 'Chat', path: '/coach' }, { id: 'review', label: 'Session Review', path: '/coach/review' }, { id: 'settings', label: 'Settings for Coach', path: '/coach/settings' }];

export function CoachScreen({ route }: { route: Route }) {
  const sub = route.parts[1] ?? 'chat';
  const today = useToday();
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const online = useOnline();
  const [mode, setMode] = useState<'a' | 'b'>('a');
  useEffect(() => { if (settings?.apiKey) setMode('b'); }, [settings?.apiKey]);
  if (!settings) return null;
  if (sub === 'review') return <div><TopBar title="Coach" sub="Optional - the app works fully without it" /><SubTabs tabs={COACH_TABS} active="review" /><ReviewTab /></div>;
  if (sub === 'settings') return <div><TopBar title="Coach" sub="Optional - the app works fully without it" /><SubTabs tabs={COACH_TABS} active="settings" /><CoachSettings s={settings} put={(p) => db.settings.put({ ...settings, ...p })} /></div>;
  return (
    <div>
      <TopBar title="Coach" sub="Optional - the app works fully without it" />
      <SubTabs tabs={COACH_TABS} active="chat" />
      <Seg value={mode} onChange={setMode} options={[{ v: 'a', label: 'Ask Claude (free)' }, { v: 'b', label: 'Built-in' }]} />
      <div className="sp" />
      {mode === 'a' ? <ModeA today={today} /> : !settings.apiKey ? (
        <div className="card col"><div className="small">The built-in coach needs your Anthropic API key. It's stored only on this phone (IndexedDB) and sent only to api.anthropic.com.</div><button className="btn primary" onClick={() => nav('/coach/settings', true)}>Add API key</button></div>
      ) : !online ? <div className="card warn small">You're offline. The built-in coach needs a connection. Use "Ask Claude" later, or keep going - everything else works offline.</div> : <ModeB today={today} />}
    </div>
  );
}

function ModeA({ today }: { today: string }) {
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const [req, setReq] = useState('');
  const [photosOn, setPhotosOn] = useState(false);
  const [paste, setPaste] = useState('');
  const [res, setRes] = useState<{ data?: CoachJSON; error?: string; removed?: string[] } | null>(null);
  const copy = async () => {
    const ctx = await buildContext(today);
    let note = '';
    if (photosOn && settings?.coachSeesPhotos) note = (await coachPhotos(today)).note;
    await navigator.clipboard.writeText(modeAPrompt(ctx, req || QUICK[0].text, note));
    toast('Copied. Paste it into the Claude app, then paste the answer back here.');
  };
  return (
    <>
      <div className="card col">
        <div className="small muted">1. Pick or type what you want. 2. Copy the prompt and paste it into the Claude app. 3. Paste Claude's answer back here.</div>
        <div className="row wrap" style={{ gap: 6 }}>{QUICK.map((q) => <button key={q.label} className={`chip ${req === q.text ? 'on' : ''}`} onClick={() => { setReq(q.text); setPhotosOn(!!q.photos); }}>{q.label}</button>)}</div>
        <textarea className="input" placeholder="What do you need?" value={req} onChange={(e) => setReq(e.target.value)} />
        {photosOn && settings?.coachSeesPhotos && <div className="tiny muted">The prompt will tell you which progress photos to attach in the Claude app.</div>}
        <button className="btn primary" onClick={copy}><Icon name="copy" size={18} />Copy prompt</button>
      </div>
      <div className="card col">
        <textarea className="input" placeholder="Paste Claude's answer here" value={paste} onChange={(e) => setPaste(e.target.value)} />
        <button className="btn" disabled={!paste} onClick={async () => { const r = parseCoach(paste, settings!.dislikes, await allRecipes()); setRes(r.ok ? { data: r.data, removed: r.removed } : { error: r.error }); }}>Import answer</button>
        {res?.error && <div className="small" style={{ color: 'var(--fat)' }}>{res.error}</div>}
      </div>
      {res?.data && <CoachResult data={res.data} removed={res.removed} date={today} />}
    </>
  );
}

function ModeB({ today }: { today: string }) {
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const msgs = useLiveQuery(() => db.coach.orderBy('ts').toArray(), []) ?? [];
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs.length, busy]);
  const send = async (t: string, withPhotos = false) => {
    if (!t.trim() || !settings) return;
    setErr(''); setBusy(true); setText('');
    await db.coach.add({ ts: Date.now(), role: 'user', text: t });
    try {
      const ctx = await buildContext(today);
      const hist = (await db.coach.orderBy('ts').toArray()).slice(-10).map((m) => ({ role: m.role, content: m.text }));
      const physique = withPhotos || /physique|photo|abs|look|v-taper|check-in/i.test(t);
      const images = physique && settings.coachSeesPhotos ? await Promise.all((await coachPhotos(today)).photos.map((p) => blobToB64(p.blob))) : [];
      const out = await callClaude(settings, systemPrompt(ctx), hist, images);
      const parsed = parseCoach(out, settings.dislikes, await allRecipes());
      await db.coach.add({ ts: Date.now(), role: 'assistant', text: out.replace(/```(?:json)?[\s\S]*?```/g, '').trim() || (parsed.ok ? parsed.data.message ?? '' : out), json: parsed.ok ? { ...parsed.data, _removed: parsed.removed } : undefined });
    } catch (e: any) { setErr(e.message); }
    setBusy(false);
  };
  return (
    <>
      <div className="row wrap mb" style={{ gap: 6 }}>{QUICK.map((q) => <button key={q.label} className="chip" disabled={busy} onClick={() => send(q.text, q.photos)}>{q.label}</button>)}</div>
      <div className="col" style={{ gap: 10 }}>
        {!msgs.length && <Empty>Ask anything about today's food or training.</Empty>}
        {msgs.map((m) => (
          <div key={m.id} className="col" style={{ gap: 6 }}>
            <div className={`chat-bubble ${m.role}`}>{m.text}</div>
            {m.json && <CoachResult data={m.json} removed={m.json._removed} date={today} />}
          </div>
        ))}
        {busy && <div className="chat-bubble assistant muted">Thinking...</div>}
        {err && <div className="card warn small">{err}</div>}
        <div ref={end} />
      </div>
      <div className="row mt" style={{ position: 'sticky', bottom: 'calc(var(--safe-bottom) + 64px)', background: 'var(--bg)', paddingTop: 8 }}>
        <input className="input" placeholder="Message the coach" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send(text)} />
        <button className="icon-btn" style={{ color: 'var(--accent)' }} disabled={busy || !text} onClick={() => send(text)}><Icon name="send" /></button>
      </div>
      {msgs.length > 0 && <button className="btn sm ghost mt" onClick={() => act('Chat cleared', () => db.coach.clear())}>Clear chat</button>}
    </>
  );
}

function CoachResult({ data, removed, date }: { data: CoachJSON; removed?: string[]; date: string }) {
  return (
    <div className="card">
      {data.message && <div className="small mb">{data.message}</div>}
      {removed && removed.length > 0 && <div className="tiny mb" style={{ color: 'var(--fat)' }}>Filtered out (dislike list): {removed.join(', ')}</div>}
      {data.meals?.map((m, i) => (
        <div key={i} className="li" style={{ alignItems: 'flex-start' }}>
          <div className="grow"><div className="small muted">{m.meal}</div><button style={{ background: 'none', border: 0, padding: 0, color: 'var(--text)', textAlign: 'left' }} onClick={() => nav(`/food/recipe/${m.recipe_id}?meal=${m.meal}&date=${date}&servings=${m.servings}`)}><div className="b">{m.name}</div></button>{m.reason && <div className="small muted">{m.reason}</div>}<div className="small muted">{m.servings} serving{m.servings === 1 ? '' : 's'}</div></div>
          <div className="col" style={{ gap: 6 }}>
            <button className="btn sm" onClick={() => nav(`/food/recipe/${m.recipe_id}?meal=${m.meal}&date=${date}&servings=${m.servings}`)}>View recipe</button>
            <button className="btn sm primary" onClick={async () => { const r = (await allRecipes()).find((x) => x.id === m.recipe_id); if (r) await act(`Logged ${r.name}`, () => logRecipe(date, m.meal as Meal, r, m.servings)); }}>Log it</button>
          </div>
        </div>
      ))}
      {data.day_adjustments?.map((a, i) => <div key={i} className="small" style={{ padding: '4px 0' }}><b>{a.date}:</b> {a.change} <span className="muted">({a.reason})</span></div>)}
      {data.targets?.map((t, i) => <div key={i} className="small" style={{ padding: '4px 0' }}><b>{t.exercise_id}:</b> {t.weight_lb} lb x {t.reps} <span className="muted">{t.reason}</span></div>)}
      {data.note && <div className="small muted mt">{data.note}</div>}
    </div>
  );
}

function ReviewTab() {
  const pending = useLiveQuery(() => db.sessions.filter((x) => x.status === 'done' && !!x.aiReviewPending).toArray(), []) ?? [];
  const recent = useLiveQuery(async () => (await db.sessions.toArray()).filter((x) => x.status === 'done' && x.kind !== 'cardio').sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5), []) ?? [];
  const [open, setOpen] = useState<number | null>(null);
  const list = pending.length ? pending : recent;
  return (
    <div>
      <p className="small muted">After you finish a workout, the coach can review it and suggest next-time targets (always checked: max +10% or +10 lb, never below 70% of last). Rule-based targets are used until you accept AI ones.</p>
      {!list.length && <Empty>No finished workouts yet.</Empty>}
      {list.map((x) => (
        <div key={x.id} className="card">
          <button className="row between" style={{ width: '100%', background: 'none', border: 0, padding: 0, color: 'var(--text)', textAlign: 'left' }} onClick={() => setOpen(open === x.id ? null : x.id!)}>
            <div><div className="b">{x.name}</div><div className="small muted">{fmtShort(x.date)} | {x.exercises.length} exercises</div></div>
            {x.aiReviewPending ? <span className="chip warn">Review pending</span> : <span className="chip">Reviewed</span>}
          </button>
          {open === x.id && <div className="mt"><AiReviewCard s={x} /></div>}
        </div>
      ))}
    </div>
  );
}
