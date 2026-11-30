import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, setKV } from '../db';
import type { Session, ExerciseLog, Target } from '../types';
import { Icon } from '../components/Icon';
import { NumInput, Sheet, SubHeader } from '../components/ui';
import { findExercise, TEMPO_TEXT, EX_BY_ID } from '../data/exercises';
import { detectPR, parsePct, pctWeight, platesPerSide, e1rm } from '../lib/progression';
import { readinessAdvice, prevSetsFor, lastSessionSets, finishSession, emptyExercise, ensureCustomExercise, exerciseNames, setSub, type FinishResult } from '../lib/lift';
import { beep, unlockAudio, toast, useOnline } from '../lib/hooks';
import { aiReady, callClaude, buildContext, systemPrompt, sessionReviewRequest, parseCoach, validateTargets, modeAPrompt } from '../lib/coach';
import { nav } from '../lib/router';
import { Workout } from './Workout';
import { weekStart } from '../lib/dates';

export function LoggerScreen({ id }: { id: number }) {
  const stored = useLiveQuery(() => db.sessions.get(id), [id]);
  if (stored === undefined) return <div className="muted center mt2">Loading...</div>;
  return (
    <div>
      <SubHeader title={stored.name} onBack={() => history.back()} />
      <Workout initial={stored} />
    </div>
  );
}

export function RestTimer({ rest, onDone, onAdd }: { rest: { end: number; total: number }; onDone: () => void; onAdd: (n: number) => void }) {
  const [now, setNow] = useState(Date.now());
  const fired = useRef(false);
  useEffect(() => { fired.current = false; const id = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(id); }, [rest.end]);
  const left = Math.max(0, Math.ceil((rest.end - now) / 1000));
  useEffect(() => { if (left === 0 && !fired.current) { fired.current = true; beep(3); setTimeout(onDone, 1500); } }, [left]);
  return (
    <div className="rest-float card accent" style={{ marginBottom: 0 }}>
      <div className="row between">
        <div><div className="tiny muted">Rest</div><div className="h num" style={{ fontSize: 30, fontWeight: 700 }}>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</div></div>
        <div className="row" style={{ gap: 6 }}><button className="btn sm" onClick={() => onAdd(-15)}>-15</button><button className="btn sm" onClick={() => onAdd(30)}>+30</button><button className="btn sm primary" onClick={onDone}>Skip</button></div>
      </div>
      <div className="bar mt"><i style={{ width: `${(left / rest.total) * 100}%` }} /></div>
    </div>
  );
}

export function AddExerciseSheet({ open, onClose, names, onAdd, maxes }: { open: boolean; onClose: () => void; names: string[]; onAdd: (name: string, pct?: string) => void; maxes: { exId: string; name: string; current: number }[] }) {
  const [name, setName] = useState('');
  const [pct, setPct] = useState('');
  useEffect(() => { if (open) { setName(''); setPct(''); } }, [open]);
  const sugg = name.length >= 1 ? names.filter((n) => n.toLowerCase().includes(name.toLowerCase())).slice(0, 8) : [];
  const p = pct ? parsePct(pct) : null;
  const def = name ? findExercise(name) : null;
  const max = def ? maxes.find((m) => m.exId === def.id) : null;
  return (
    <Sheet open={open} onClose={onClose} title="Add exercise">
      <div className="col">
        <input className="input" placeholder="Exercise name (e.g. Bench press)" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        {sugg.length > 0 && !names.includes(name) && <div className="row wrap" style={{ gap: 6 }}>{sugg.map((n) => <button key={n} className="chip" onClick={() => setName(n)}>{n}</button>)}</div>}
        <input className="input" placeholder='Optional: sets like "5 x 3 @ 75%"' value={pct} onChange={(e) => setPct(e.target.value)} />
        {pct && !p && <div className="tiny" style={{ color: 'var(--fat)' }}>Use the format 5 x 3 @ 75% (or 3 x 8).</div>}
        {p?.pct && (max ? <div className="small">{p.pct}% of {max.current} = <b>{pctWeight(max.current, p.pct)} lb</b>, per side on a 45 lb bar: {platesPerSide(pctWeight(max.current, p.pct)).plates.join(' + ') || 'empty bar'}</div>
          : <div className="small muted">No max saved for this exercise. Add one in Maxes to use percentages.</div>)}
        <button className="btn primary" disabled={!name.trim() || (!!pct && !p)} onClick={() => onAdd(name.trim(), pct || undefined)}>Add</button>
      </div>
    </Sheet>
  );
}

export function FinishSheet({ open, s, result, onClose, onFinish }: { open: boolean; s: Session; result: FinishResult | null; onClose: () => void; onFinish: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [tplName, setTplName] = useState('');
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  if (!open) return null;
  const doneSets = s.exercises.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0);
  return (
    <Sheet open={open} onClose={onClose} title={result ? 'Workout saved' : 'Finish workout?'}>
      {!result && (
        <>
          <div className="small muted mb">Check your numbers before saving.</div>
          <div className="list">
            {s.exercises.map((e, i) => (
              <div key={i} className="li" style={{ alignItems: 'flex-start' }}>
                <div className="grow"><div className="b small">{e.name}</div><div className="small muted num">{e.sets.map((x) => `${x.w} x ${x.r}${x.done ? '' : ' (not done)'}`).join(', ')}</div></div>
              </div>
            ))}
          </div>
          <div className="small muted mt">{doneSets} sets checked off. Unchecked sets are ignored.</div>
          <button className="btn primary block mt" disabled={busy} onClick={async () => { setBusy(true); await onFinish(); setBusy(false); }}>Save workout</button>
        </>
      )}
      {result && (
        <>
          {result.prs > 0 && <div className="card accent small"><Icon name="trophy" size={16} /> {result.prs} PR{result.prs > 1 ? 's' : ''} this session. Saved to your PR list.</div>}
          {result.lighterWeek && <div className="card warn small">Many exercises stalled or dropped. Suggest a lighter week: 1 set each, stop 2-3 reps short, instead of adding weight.</div>}
          {result.maxPrompts.map((m) => (
            <div key={m.exId} className="card">
              <div className="b">New predicted max: {m.name} {m.predicted} lb</div>
              <div className="small muted">Current working max {m.current}.{m.locked ? ' It is locked (tested), so it was not changed.' : ''}</div>
              {!m.locked && <button className="btn sm primary mt" onClick={async () => { const cur = await db.maxes.get(m.exId); if (cur) { await db.maxes.put({ ...cur, current: m.predicted, date: s.date }); await db.maxHistory.add({ exId: m.exId, value: m.predicted, date: s.date, source: 'manual' }); toast('Working max updated'); } }}>Make it my working max</button>}
            </div>
          ))}
          <h3 className="mb">Next time</h3>
          <div className="list card">
            {result.targets.map((t) => <div key={t.exId} className="li" style={{ alignItems: 'flex-start' }}><div className="grow"><div className="b small">{t.name}</div><div className="small muted">{t.why}</div></div><div className="b num small">{t.weight} x {t.reps}</div></div>)}
          </div>
          <AiReviewCard s={{ ...s, aiReviewPending: true }} auto={!!settings && aiReady(settings)} />
          <div className="card">
            <div className="small muted mb">Save as a reusable template</div>
            <div className="row"><input className="input" placeholder={s.name} value={tplName} onChange={(e) => setTplName(e.target.value)} />
              <button className="btn" onClick={async () => { await db.templates.add({ name: tplName || s.name, kind: s.kind === 'school' ? 'school' : 'custom', category: s.category, exercises: s.exercises.map((e) => ({ name: e.name, exId: e.exId, sets: e.sets.length, reps: e.pctNote ?? '7-10', group: e.group })) }); toast('Template saved'); }}>Save</button></div>
          </div>
          <button className="btn primary block" onClick={() => nav('/today')}>Done</button>
        </>
      )}
    </Sheet>
  );
}

/** AI review: auto-run when online + API key; otherwise "AI review pending" with Mode A fallback. */
export function AiReviewCard({ s, auto = false }: { s: Session; auto?: boolean }) {
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const online = useOnline();
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const [err, setErr] = useState('');
  const [ai, setAi] = useState<{ exId: string; weight: number; reps: string; why: string }[]>([]);
  const [note, setNote] = useState('');
  const [modeA, setModeA] = useState(false);
  const [paste, setPaste] = useState('');
  const rules = useLiveQuery(() => db.targets.toArray(), []) ?? [];
  const started = useRef(false);
  const run = async () => {
    if (!settings) return;
    setState('busy'); setErr('');
    try {
      const ctx = await buildContext(s.date);
      const text = await callClaude(settings, systemPrompt(ctx), [{ role: 'user', content: await sessionReviewRequest(s) }]);
      await apply(text);
    } catch (e: any) { setState('error'); setErr(e.message); }
  };
  const apply = async (text: string) => {
    const r = parseCoach(text, settings!.dislikes);
    if (!r.ok) { setState('error'); setErr(r.error); return; }
    const v = await validateTargets(s, r.data);
    setAi(v); setNote(r.data.note ?? r.data.message ?? ''); setState('done');
    for (const t of v) { const cur = await db.targets.get(t.exId); if (cur) await db.targets.put({ ...cur, aiPending: false, ai: { weight: t.weight, reps: t.reps, why: t.why } }); }
    if (s.id) await db.sessions.update(s.id, { aiReviewPending: false });
  };
  useEffect(() => { if (auto && settings && !started.current) { started.current = true; run(); } }, [auto, settings]);
  if (!settings) return null;
  const accept = async (exId: string) => { const t = ai.find((x) => x.exId === exId)!; const cur = await db.targets.get(exId); await db.targets.put({ ...(cur ?? { exId, updated: s.date }), exId, weight: t.weight, reps: t.reps, why: t.why, source: 'ai', updated: s.date, aiPending: false } as Target); toast('AI target accepted'); };
  return (
    <div className="card">
      <div className="card-h"><h3>AI session review</h3>{state === 'idle' && <span className="chip warn">AI review pending</span>}</div>
      {state === 'busy' && <div className="small muted">Asking the coach...</div>}
      {state === 'error' && <div className="small" style={{ color: 'var(--fat)' }}>{err}</div>}
      {state !== 'done' && (
        <div className="row wrap" style={{ gap: 8 }}>
          {settings.apiKey && <button className="btn sm primary" disabled={!online || state === 'busy'} onClick={run}>{online ? 'Run AI review' : 'Offline - try later'}</button>}
          <button className="btn sm" onClick={() => setModeA(!modeA)}>Ask Claude (copy prompt)</button>
        </div>
      )}
      {!settings.apiKey && state === 'idle' && <div className="tiny muted mt">Rule-based targets are in use. Add an API key in Settings for automatic reviews, or use Ask Claude.</div>}
      {modeA && state !== 'done' && (
        <div className="col mt">
          <button className="btn sm" onClick={async () => { const p = modeAPrompt(await buildContext(s.date), await sessionReviewRequest(s)); await navigator.clipboard.writeText(p); toast('Prompt copied - paste it into the Claude app'); }}><Icon name="copy" size={16} />Copy prompt</button>
          <textarea className="input" placeholder="Paste Claude's answer here" value={paste} onChange={(e) => setPaste(e.target.value)} />
          <button className="btn sm primary" disabled={!paste} onClick={() => apply(paste)}>Import answer</button>
        </div>
      )}
      {state === 'done' && (
        <>
          {note && <div className="small mb">{note}</div>}
          <div className="list">
            {ai.map((t) => {
              const rule = rules.find((r) => r.exId === t.exId);
              return (
                <div key={t.exId} className="li" style={{ alignItems: 'flex-start' }}>
                  <div className="grow"><div className="b small">{findExercise(t.exId).name}</div><div className="tiny muted">Rule: {rule ? `${rule.weight} x ${rule.reps}` : '-'} | AI: <b>{t.weight} x {t.reps}</b></div><div className="tiny muted">{t.why}</div></div>
                  <button className="btn sm" onClick={() => accept(t.exId)}>Use AI</button>
                </div>
              );
            })}
          </div>
          <div className="row mt"><button className="btn sm primary grow" onClick={async () => { for (const t of ai) await accept(t.exId); }}>Accept all</button><button className="btn sm grow" onClick={() => { setAi([]); toast('Keeping rule-based targets'); }}>Keep rule-based</button></div>
        </>
      )}
    </div>
  );
}
