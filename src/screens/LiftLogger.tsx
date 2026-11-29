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
import { weekStart } from '../lib/dates';

export function LoggerScreen({ id }: { id: number }) {
  const stored = useLiveQuery(() => db.sessions.get(id), [id]);
  const [s, setS] = useState<Session | null>(null);
  const all = useLiveQuery(() => db.sessions.toArray(), []) ?? [];
  const targets = useLiveQuery(() => db.targets.toArray(), []) ?? [];
  const maxes = useLiveQuery(() => db.maxes.toArray(), []) ?? [];
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const custom = useLiveQuery(() => db.customExercises.toArray(), []) ?? [];
  const [names, setNames] = useState<string[]>([]);
  const [rest, setRest] = useState<{ end: number; total: number } | null>(null);
  const [finishOpen, setFinishOpen] = useState(false);
  const [result, setResult] = useState<FinishResult | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [info, setInfo] = useState<ExerciseLog | null>(null);
  const [subFor, setSubFor] = useState<number | null>(null);
  const refs = useRef<(HTMLDivElement | null)[]>([]);
  const saveT = useRef<any>(null);

  useEffect(() => { if (stored && !s) setS(structuredClone(stored)); }, [stored]);
  useEffect(() => { exerciseNames().then(setNames); }, []);

  const update = (fn: (x: Session) => void) => {
    setS((cur) => {
      if (!cur) return cur;
      const n = structuredClone(cur); fn(n);
      clearTimeout(saveT.current); saveT.current = setTimeout(() => db.sessions.put(n), 250);
      return n;
    });
  };

  if (!s || !settings) return <div className="muted center mt2">Loading...</div>;
  const tmap: Record<string, Target> = Object.fromEntries(targets.map((t) => [t.exId, t]));
  const groups = s.exercises.map((e) => e.group);

  const onCheck = (ei: number, si: number) => {
    unlockAudio();
    const e = s.exercises[ei];
    const set = e.sets[si];
    const nowDone = !set.done;
    let prKind: string | null = null;
    if (nowDone && set.r > 0) {
      const prev = prevSetsFor(all, e.exId, s.id);
      prKind = detectPR(prev, set);
    }
    update((x) => { x.exercises[ei].sets[si].done = nowDone; x.exercises[ei].sets[si].pr = nowDone ? (prKind as any) : null; });
    if (!nowDone) return;
    if (prKind) toast(prKind === 'weight' ? `Weight PR: ${set.w} lb` : prKind === 'rep' ? `Rep PR: ${set.w} x ${set.r}` : `Est. max PR: ${e1rm(set.w, set.r)} lb`);
    // superset: jump to the next exercise in the same group, rest only after the last one
    const g = e.group;
    if (g) {
      const members = s.exercises.map((x, i) => (x.group === g ? i : -1)).filter((i) => i >= 0);
      const pos = members.indexOf(ei);
      if (pos < members.length - 1) { refs.current[members[pos + 1]]?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
      refs.current[members[0]]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    setRest({ end: Date.now() + settings.restTimerSec * 1000, total: settings.restTimerSec });
  };

  const toggleSuperset = (ei: number) => update((x) => {
    const e = x.exercises[ei], nx = x.exercises[ei + 1];
    if (!nx) return;
    if (e.group && e.group === nx.group) { nx.group = undefined; if (!x.exercises.some((y, i) => i !== ei && y.group === e.group)) e.group = undefined; return; }
    const used = new Set(x.exercises.map((y) => y.group).filter(Boolean));
    const letter = e.group ?? 'ABCDEFGH'.split('').find((l) => !used.has(l))!;
    e.group = letter; nx.group = letter;
  });

  const isDone = s.status === 'done';
  return (
    <div>
      <SubHeader title={s.name} onBack={() => nav('/lift')} right={!isDone ? <button className="btn sm primary" onClick={() => setFinishOpen(true)}>Finish</button> : <span className="chip good">Finished</span>} />
      {s.kind === 'split' && <div className="small muted mb">2 sets x 7-10 reps, close to failure, full range. Tempo: {TEMPO_TEXT}.</div>}
      {s.lighter && <div className="card warn small">Lighter version: 1 set each, stop 2-3 reps short.</div>}
      {(() => { const a = readinessAdvice(s.readiness); return a.level !== 'ok' && !isDone ? <div className={`card ${a.level === 'low' ? 'danger' : 'warn'} small`}>{a.lines.filter((l) => !l.startsWith('You reported pain')).join(' ')}</div> : null; })()}
      {s.readiness?.pain && <div className="card danger small">You reported pain{s.readiness.painNote ? `: ${s.readiness.painNote}` : ''}. Skip anything that hurts and check with your athletic trainer.</div>}
      {s.aiReviewPending && isDone && <AiReviewCard s={s} />}

      {s.exercises.map((e, ei) => {
        const t = tmap[e.exId];
        const last = lastSessionSets(all, e.exId, s.id);
        const first = !last && !t;
        const max = maxes.find((m) => m.exId === e.exId);
        const pct = e.pctNote ? parsePct(e.pctNote) : null;
        const inGroup = e.group && (groups[ei - 1] === e.group || groups[ei + 1] === e.group);
        return (
          <div key={ei} ref={(el) => { refs.current[ei] = el; }} className="card" style={{ borderLeft: inGroup ? '3px solid var(--carbs)' : undefined }}>
            <div className="card-h" style={{ marginBottom: 6 }}>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row" style={{ gap: 6 }}>{e.group && <span className="chip" style={{ color: 'var(--carbs)' }}>{e.group}</span>}<h3 className="ellip">{e.name}</h3></div>
                {e.plannedExId && e.plannedExId !== e.exId && <div className="tiny muted">Sub for {EX_BY_ID[e.plannedExId]?.name}</div>}
              </div>
              <button className="icon-btn plain" onClick={() => setInfo(e)} aria-label="How to"><Icon name="info" size={20} /></button>
              <button className="icon-btn plain" onClick={() => setSubFor(ei)} aria-label="Options"><Icon name="more" size={20} /></button>
            </div>
            <div className="small mb">
              {t ? <><span className="b" style={{ color: 'var(--accent)' }}>Next: {t.weight} lb x {t.reps}</span> <span className="muted">{t.why}</span>{t.source === 'ai' && <span className="chip" style={{ marginLeft: 6 }}>AI</span>}</>
                : first ? <span className="muted">First time: pick a weight you think you can do 8-10 times. This session becomes the baseline.</span> : null}
            </div>
            {pct?.pct && max && <div className="small mb">{pct.sets} x {pct.reps} @ {pct.pct}% of {max.current} = <b>{pctWeight(max.current, pct.pct)} lb</b> | per side: {platesPerSide(pctWeight(max.current, pct.pct)).plates.join(' + ') || 'empty bar'}</div>}
            <div className="set-row tiny muted"><span>Set</span><span className="center">lb</span><span className="center">Reps</span><span className="center">Last</span><span /></div>
            {e.sets.map((set, si) => (
              <div key={si} className={`set-row ${set.done ? 'done' : ''} ${set.pr ? 'pr' : ''}`}>
                <span className="center b">{set.pr ? <Icon name="trophy" size={16} className="" /> : si + 1}</span>
                <NumInput value={set.w || ''} onChange={(v) => update((x) => { x.exercises[ei].sets[si].w = v === '' ? 0 : v; })} placeholder="lb" />
                <NumInput value={set.r || ''} onChange={(v) => update((x) => { x.exercises[ei].sets[si].r = v === '' ? 0 : v; })} placeholder="reps" inputMode="numeric" />
                <span className="tiny muted center num">{last?.[si] ? `${last[si].w}x${last[si].r}` : '-'}</span>
                <button className={`check ${set.done ? 'on' : ''}`} onClick={() => onCheck(ei, si)} aria-label="Done"><Icon name="check" size={20} stroke={2.4} /></button>
              </div>
            ))}
            {e.sets.some((x) => x.pr) && <div className="tiny" style={{ color: 'var(--accent)' }}>PR set highlighted</div>}
            <div className="row mt" style={{ gap: 6 }}>
              <button className="btn sm ghost" onClick={() => update((x) => { const l = x.exercises[ei].sets.at(-1); x.exercises[ei].sets.push({ w: l?.w ?? 0, r: 0, done: false }); })}><Icon name="plus" size={16} />Set</button>
              {e.sets.length > 1 && <button className="btn sm ghost" onClick={() => update((x) => { x.exercises[ei].sets.pop(); })}><Icon name="minus" size={16} />Set</button>}
              {ei < s.exercises.length - 1 && <button className="btn sm ghost" onClick={() => toggleSuperset(ei)}><Icon name="link" size={16} />{e.group && e.group === groups[ei + 1] ? 'Unlink' : 'Superset next'}</button>}
            </div>
          </div>
        );
      })}

      <button className="btn block" onClick={() => setAddOpen(true)}><Icon name="plus" size={18} />Add exercise</button>
      {!isDone && <button className="btn primary block mt" onClick={() => setFinishOpen(true)}>Finish workout</button>}
      {isDone && <button className="btn block mt" onClick={async () => { await db.sessions.put(s); toast('Saved'); }}>Save changes</button>}
      <button className="btn ghost danger block mt" onClick={async () => { if (confirm('Delete this workout?')) { await db.sessions.delete(s.id!); nav('/lift'); } }}>Delete workout</button>

      {rest && <RestTimer rest={rest} onDone={() => setRest(null)} onAdd={(n) => setRest({ ...rest, end: rest.end + n * 1000, total: rest.total + n })} />}

      <AddExerciseSheet open={addOpen} onClose={() => setAddOpen(false)} names={names} maxes={maxes} onAdd={async (name, pct) => {
        const def = await ensureCustomExercise(name);
        const p = pct ? parsePct(pct) : null;
        const max = maxes.find((m) => m.exId === def.id);
        const ex = emptyExercise(def.name, custom, p?.sets ?? 2);
        ex.exId = def.id;
        if (p) { ex.pctNote = pct; ex.sets.forEach((x) => { x.r = p.reps; if (p.pct && max) x.w = pctWeight(max.current, p.pct); }); }
        const t = tmap[def.id]; if (t && !p?.pct) ex.sets.forEach((x) => { x.w = t.weight; });
        update((x) => { x.exercises.push(ex); });
        setAddOpen(false);
      }} />

      <Sheet open={!!info} onClose={() => setInfo(null)} title={info?.name}>
        {info && <><p>{findExercise(info.exId, custom).howTo || 'No how-to saved for this exercise yet.'}</p><p className="small muted">Tempo: {TEMPO_TEXT}.</p></>}
      </Sheet>

      <Sheet open={subFor != null} onClose={() => setSubFor(null)} title="Exercise options">
        {subFor != null && (() => {
          const e = s.exercises[subFor];
          const planned = e.plannedExId ?? e.exId;
          const def = findExercise(planned, custom);
          return (
            <div className="col">
              <div className="small muted">Machine taken? Pick a substitute. It's remembered for next time and its progression is tracked separately.</div>
              {[planned, ...(def.substitutes ?? [])].map((id) => {
                const d = findExercise(id, custom);
                return <button key={id} className={`btn ${d.id === e.exId ? 'primary' : ''}`} onClick={async () => {
                  update((x) => { x.exercises[subFor] = { ...x.exercises[subFor], exId: d.id, name: d.name, plannedExId: planned }; });
                  if (e.plannedExId || s.kind === 'split') await setSub(planned, d.id === planned ? null : d.id);
                  setSubFor(null);
                }}>{d.name}</button>;
              })}
              <div className="divider" />
              <div className="row">
                <button className="btn grow" disabled={subFor === 0} onClick={() => { update((x) => { const [it] = x.exercises.splice(subFor, 1); x.exercises.splice(subFor - 1, 0, it); }); setSubFor(null); }}><Icon name="up" size={18} />Move up</button>
                <button className="btn grow" disabled={subFor === s.exercises.length - 1} onClick={() => { update((x) => { const [it] = x.exercises.splice(subFor, 1); x.exercises.splice(subFor + 1, 0, it); }); setSubFor(null); }}><Icon name="down" size={18} />Move down</button>
              </div>
              <button className="btn danger" onClick={() => { update((x) => { x.exercises.splice(subFor, 1); }); setSubFor(null); }}><Icon name="trash" size={18} />Remove from this workout</button>
            </div>
          );
        })()}
      </Sheet>

      <FinishSheet open={finishOpen} s={s} result={result} onClose={() => setFinishOpen(false)} onFinish={async () => {
        clearTimeout(saveT.current);
        const ready = aiReady(settings);
        const r = await finishSession(structuredClone(s), false);
        if (r.lighterWeek) await setKV('lighterWeek', { week: weekStart(s.date) });
        setResult(r);
        const fresh = await db.sessions.get(s.id!); if (fresh) setS(fresh);
        void ready;
      }} />
    </div>
  );
}

function RestTimer({ rest, onDone, onAdd }: { rest: { end: number; total: number }; onDone: () => void; onAdd: (n: number) => void }) {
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

function AddExerciseSheet({ open, onClose, names, onAdd, maxes }: { open: boolean; onClose: () => void; names: string[]; onAdd: (name: string, pct?: string) => void; maxes: { exId: string; name: string; current: number }[] }) {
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

function FinishSheet({ open, s, result, onClose, onFinish }: { open: boolean; s: Session; result: FinishResult | null; onClose: () => void; onFinish: () => Promise<void> }) {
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
