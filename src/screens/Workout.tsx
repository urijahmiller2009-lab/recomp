// Workout logger: one exercise at a time with big buttons, and the whole list below to jump around.
// Works on a saved session or on the prebuilt (unsaved) plan for a date; the first edit saves it.
import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, setKV } from '../db';
import type { Session, ExerciseLog, Target, Readiness } from '../types';
import { Icon } from '../components/Icon';
import { NumInput, Sheet, Seg, Stepper, ProgressRing } from '../components/ui';
import ExerciseSteps, { Step } from '../components/reactbits/Stepper';
import SpotlightCard from '../components/reactbits/SpotlightCard';
import { ChromaticButton } from '../components/reactdrops/chromatic-button';
import { BodySheet, ExerciseThumb, WorkoutBody, type BodyItem } from '../components/MuscleViews';
import { SetPad } from '../components/SetPad';
import { findExercise, TEMPO_TEXT, EX_BY_ID, MUSCLE_LABEL, estMinutes } from '../data/exercises';
import { detectPR, parsePct, pctWeight, platesPerSide, e1rm } from '../lib/progression';
import { readinessAdvice, prevSetsFor, lastSessionSets, finishSession, emptyExercise, stepFor, ensureCustomExercise, exerciseNames, setSub, type FinishResult } from '../lib/lift';
import { unlockAudio, toast, act, useToday } from '../lib/hooks';
import { nav } from '../lib/router';
import { afterSet, allSetsDone, sessionTotals, suggestSet } from '../lib/setpad';
import { startRest, stopRest } from '../lib/rest';
import { weekStart } from '../lib/dates';
import { AddExerciseSheet, FinishSheet } from './LiftLogger';

export function Workout({ initial, title }: { initial: Session; title?: string }) {
  const [s, setS] = useState<Session>(() => structuredClone(initial));
  // past workouts, loaded once (for 'last time' and PRs) instead of re-reading on every keystroke
  const [all, setAll] = useState<Session[]>([]);
  useEffect(() => { db.sessions.toArray().then(setAll); }, [initial.id]);
  const targets = useLiveQuery(() => db.targets.toArray(), []) ?? [];
  const maxes = useLiveQuery(() => db.maxes.toArray(), []) ?? [];
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const custom = useLiveQuery(() => db.customExercises.toArray(), []) ?? [];
  const [names, setNames] = useState<string[]>([]);
  const [finishOpen, setFinishOpen] = useState(false);
  const [result, setResult] = useState<FinishResult | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [howTo, setHowTo] = useState<Record<number, boolean>>({});
  const today = useToday();
  const firstOpen = (x: Session) => Math.max(0, x.exercises.findIndex((e) => !allSetsDone(e)));
  const [cur, setCur] = useState(() => firstOpen(initial)); // the exercise on screen
  const [sel, setSel] = useState<number | null>(null); // a set you tapped to change; null = the next one to do
  const [rev, setRev] = useState(0); // Undo restarts the number pad
  const [begun, setBegun] = useState(false);
  const startedAt = useRef<number | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const moveT = useRef<any>(null);
  const [subFor, setSubFor] = useState<number | null>(null);
  const [body, setBody] = useState<BodyItem[]>([]); // the muscle sheet
  const [readyOpen, setReadyOpen] = useState(false);
  const saveT = useRef<any>(null);
  const idRef = useRef<number | undefined>(initial.id);

  useEffect(() => { exerciseNames().then(setNames); }, []);
  // A different date/session was passed in.
  useEffect(() => { if (initial.id && (initial.id === idRef.current || idRef.current === -1)) return; /* -1: our own new workout arriving */ setS(structuredClone(initial)); idRef.current = initial.id; setResult(null); setCur(firstOpen(initial)); setSel(null); setBegun(false); }, [initial.id, initial.date, initial.name]);

  const persist = (n: Session) => {
    clearTimeout(saveT.current);
    if (!idRef.current) {
      idRef.current = -1; // saving
      db.sessions.add({ ...n, startedAt: startedAt.current ?? Date.now() }).then((id) => {
        idRef.current = id;
        if (latest.current !== n) persist({ ...latest.current, id }); // tapped again while it was being created
        setS((c) => ({ ...c, id }));
      });
      return;
    }
    if (idRef.current > 0) saveT.current = setTimeout(() => db.sessions.put({ ...n, id: idRef.current }), 250);
  };
  const latest = useRef(s); latest.current = s;
  const update = (fn: (x: Session) => void) => { const n = structuredClone(latest.current); fn(n); latest.current = n; setS(n); persist(n); };

  const n = s.exercises.length, ei = Math.min(cur, n - 1);
  useEffect(() => {
    const strip = top.current?.querySelector<HTMLElement>('.stepper__header'), seg = strip?.querySelectorAll<HTMLElement>('.stepper__segment')[ei];
    if (strip && seg) strip.scrollTo({ left: seg.offsetLeft - strip.clientWidth / 2 + seg.offsetWidth / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [ei, n, !!settings]);
  useEffect(() => () => clearTimeout(moveT.current), []);

  if (!settings) return null;
  const tmap: Record<string, Target> = Object.fromEntries(targets.map((t) => [t.exId, t]));
  const groups = s.exercises.map((e) => e.group);
  const isDone = s.status === 'done';
  const tot = sessionTotals(s);
  const adv = readinessAdvice(s.readiness);

  const show = (i: number, scroll = false) => { clearTimeout(moveT.current); setCur(i); setSel(null); if (scroll) top.current?.scrollIntoView({ block: 'start' }); };

  /** One tap: save the set, start the rest ring, line up the next one. Tapping a finished set takes the check off. */
  const onDone = (ei: number, si: number, v: { w: number; r: number }) => {
    unlockAudio();
    const e = latest.current.exercises[ei];
    if (e.sets[si].done) { update((x) => { Object.assign(x.exercises[ei].sets[si], v, { done: false, pr: null }); }); setSel(null); return; }
    const past = prevSetsFor(all, e.exId, idRef.current);
    const pr = past.length ? detectPR([...past, ...e.sets.filter((x) => x.done)], v) : null;
    const before = structuredClone(latest.current);
    update((x) => {
      const sets = x.exercises[ei].sets;
      Object.assign(sets[si], v, { done: true, pr });
      const nx = sets[si + 1]; if (nx && !nx.done && v.w) nx.w = v.w;
    });
    setSel(null);
    const go = afterSet(latest.current.exercises, ei);
    if (isDone || go.finished) stopRest(); else if (go.rest) startRest(settings.restTimerSec);
    if (!begun && !isDone) { setBegun(true); top.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); } // room for the rest bar
    clearTimeout(moveT.current);
    if (!isDone && go.next !== ei) moveT.current = setTimeout(() => setCur(go.next), 450); // long enough to see the check land
    const prText = pr === 'weight' ? `, weight PR` : pr === 'rep' ? ', rep PR' : pr ? `, est. max PR ${e1rm(v.w, v.r)} lb` : '';
    toast(`Set ${si + 1}: ${v.w} x ${v.r}${prText}`, { label: 'Undo', run: () => { if (latest.current.status !== before.status) return; clearTimeout(moveT.current); latest.current = before; setS(before); persist(before); stopRest(); setCur(ei); setSel(null); setRev((r) => r + 1); } });
  };

  const toggleSuperset = (ei: number) => update((x) => {
    const e = x.exercises[ei], nx = x.exercises[ei + 1]; if (!nx) return;
    if (e.group && e.group === nx.group) { nx.group = undefined; if (!x.exercises.some((y, i) => i !== ei && y.group === e.group)) e.group = undefined; return; }
    const used = new Set(x.exercises.map((y) => y.group).filter(Boolean));
    const letter = e.group ?? 'ABCDEFGH'.split('').find((l) => !used.has(l))!;
    e.group = letter; nx.group = letter;
  });

  const card = (i: number) => {
    const e = s.exercises[i];
    const t = tmap[e.exId];
    const last = lastSessionSets(all, e.exId, idRef.current);
    const def = findExercise(e.exId, custom);
    const max = maxes.find((m) => m.exId === e.exId);
    const pct = e.pctNote ? parsePct(e.pctNote) : null;
    const done = allSetsDone(e);
    const reps = e.reps ?? (pct ? String(pct.reps) : '7-10');
    const open = e.sets.findIndex((x) => !x.done);
    const si = sel != null && sel < e.sets.length ? sel : open;
    const sub = e.plannedExId && e.plannedExId !== e.exId ? `Sub for ${EX_BY_ID[e.plannedExId]?.name}` : e.ankle ? 'Ankle-safe swap (seated/lying)' : '';
    return (
      <SpotlightCard className="card ex-card" spotlightColor="#7FDBFF" proximity={0} spotlightSize={260} intensity={0.1} borderGlow={0.4} data-testid="exercise">
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="ex-name">{e.name}</div>
            <div className="small muted">{[`${e.sets.length} x ${reps}${e.note ? ` ${e.note}` : ''}`, def.muscles.slice(0, 2).map((m) => MUSCLE_LABEL[m]).join(', '), e.group && `Superset ${e.group}`].filter(Boolean).join(' · ')}</div>
            {sub && <div className="small muted">{sub}</div>}
          </div>
          <ExerciseThumb e={e} def={def} onOpen={() => setBody([{ ex: e.exId }])} />
          <button className="icon-btn plain" onClick={() => setSubFor(i)} aria-label="Options"><Icon name="more" size={20} /></button>
        </div>
        <div className="then-now">
          <div><span className="small muted">Last time</span><b className="num">{last ? last.map((x) => `${x.w} x ${x.r}`).join(', ') : 'First time'}</b></div>
          <div><span className="small muted">Today{t?.source === 'ai' ? ' (AI)' : ''}</span><b className="num now">{pct ? `${pct.sets} x ${pct.reps}${pct.pct ? ` @ ${pct.pct}%` : ''}` : t ? `${t.weight} x ${t.reps}` : '8-10 good reps'}</b></div>
        </div>
        {t && !pct && <div className="small muted">{t.why}</div>}
        {pct?.pct && max && <div className="small">{pct.pct}% of {max.current} = <b>{pctWeight(max.current, pct.pct)} lb</b>, per side: {platesPerSide(pctWeight(max.current, pct.pct)).plates.join(' + ') || 'empty bar'}</div>}
        <div className="sets">
          {e.sets.map((x, k) => (
            <button key={k} className={`set-chip num ${x.done ? 'done' : ''} ${k === si ? 'on' : ''}`} aria-pressed={k === si} aria-label={`Set ${k + 1}${x.done ? `, done, ${x.w} by ${x.r}` : ''}`} onClick={() => setSel(k === sel ? null : k)}>
              {x.pr ? <Icon name="trophy" size={15} /> : x.done ? <Icon name="check" size={15} stroke={3} /> : null}{x.done ? `${x.w} x ${x.r}` : `Set ${k + 1}`}
            </button>
          ))}
          <button className="set-chip add" onClick={() => update((x) => { const l = x.exercises[i].sets.at(-1); x.exercises[i].sets.push({ w: l?.w ?? 0, r: 0, done: false }); })} aria-label="Add a set"><Icon name="plus" size={18} /></button>
          {e.sets.length > 1 && !e.sets.at(-1)!.done && <button className="set-chip add" onClick={() => { setSel(null); update((x) => { x.exercises[i].sets.pop(); }); }} aria-label="Remove the last set"><Icon name="minus" size={18} /></button>}
        </div>
        {si >= 0 && <SetPad key={`${e.exId}-${i}-${si}-${e.sets[si].done}-${rev}-${!!t}-${!!last}`} n={si + 1} step={stepFor(e.exId, settings, custom)} done={e.sets[si].done} start={e.sets[si].done ? e.sets[si] : suggestSet(e, si, t, last)}
          onEdit={(v) => update((x) => { Object.assign(x.exercises[i].sets[si], v); })} onDone={(v) => onDone(i, si, v)} />}
        {done && si < 0 && i < n - 1 && <button className="btn block" onClick={() => show(i + 1)}>Next: {s.exercises[i + 1].name}</button>}
        <button className="how" aria-expanded={!!howTo[i]} onClick={() => setHowTo({ ...howTo, [i]: !howTo[i] })}><Icon name="info" size={18} />How to<Icon name={howTo[i] ? 'up' : 'down'} size={16} /></button>
        {howTo[i] && <div className="small" style={{ lineHeight: 1.5 }}>{def.howTo || 'No how-to saved for this exercise yet.'}{s.kind === 'split' && <div className="muted">Tempo: {TEMPO_TEXT}. Close to failure, full range.</div>}</div>}
      </SpotlightCard>
    );
  };

  return (
    <div className="wk-wide">
      <div className="wk-l">
      <div className="card wk-head">
        <div className="grow" style={{ minWidth: 0 }}>
          <h2 style={{ fontSize: 22 }}>{title ?? s.name}</h2>
          <div className="small muted">{n} exercise{n === 1 ? '' : 's'}, about {estMinutes(tot.planned)} min</div>
          {isDone && <span className="chip good" style={{ marginTop: 6 }}><Icon name="check" size={14} />Finished</span>}
        </div>
        {tot.planned > 0 && <div data-testid="sets-ring"><ProgressRing value={tot.sets} goal={tot.planned} color="var(--good)" size={92} stroke={9}><div className="ring-mid num"><b style={{ fontSize: 22 }}>{tot.sets}</b><span>of {tot.planned} sets</span></div></ProgressRing></div>}
      </div>
      {n > 0 && !tot.sets && !begun && !isDone && s.date === today && <ChromaticButton className="save-workout start-workout" color="#1A5FA8" colorMode="gradient-2" color2="#0B7A8C" borderRadius={25} speed={0.5} entrance="none"
        onClick={() => { unlockAudio(); startedAt.current = Date.now(); setBegun(true); show(firstOpen(s), true); }}>Start workout</ChromaticButton>}
      </div>
      <div className="wk-r">
      <WorkoutBody exercises={s.exercises} custom={custom} onPick={(m) => setBody([{ m }])} />
      </div>
      <div className="wk-l">
      {s.lighter && <div className="card warn small">Lighter version: 1 set each, stop 2-3 reps short.</div>}
      {adv.level !== 'ok' && !isDone && <div className={`card ${adv.level === 'low' ? 'danger' : 'warn'} small`}>{adv.lines.join(' ')}</div>}
      {n === 0 && <div className="card small muted">{s.kind === 'school' ? 'School lift - log what your coach assigns. Save it as a template later and it will be prebuilt on every school day.' : 'No exercises yet.'}</div>}

      {n > 0 && <div ref={top} className="wk-steps">
        <ExerciseSteps step={ei + 1} onStepChange={(k) => show(k - 1)} frame={false} width="100%" showFooter={false} radius={16}
          style={{ '--stepper-well': 'var(--card)', '--stepper-tile': 'var(--card2)', '--stepper-tile-edge': 'var(--border)', '--stepper-tile-shadow': 'none', '--stepper-tile-highlight': 'transparent' } as React.CSSProperties}
          renderStepIndicator={({ step, currentStep, onStepClick }) => { const e = s.exercises[step - 1], d = allSetsDone(e); return (
            <button className={`step-btn num ${d ? 'done' : ''} ${step === currentStep ? 'on' : ''}`} aria-current={step === currentStep ? 'step' : undefined} aria-label={`Exercise ${step}: ${e.name}${d ? ', done' : ''}`} onClick={() => onStepClick(step)}>{d ? <Icon name="check" size={18} stroke={3} /> : step}</button>); }}>
          {/* only the open one is drawn */}
          {s.exercises.map((e, i) => <Step key={i} title={e.name}>{i === ei ? card(i) : null}</Step>)}
        </ExerciseSteps>
      </div>}

      {!isDone && tot.sets > 0 && <button className={`btn block mb ${tot.sets === tot.planned ? 'primary' : ''}`} onClick={() => setFinishOpen(true)}>Finish workout</button>}

      </div>
      <div className="wk-r">
      {n > 0 && <section className="group" data-testid="exercise-list">
        <div className="group-h"><span>All exercises</span></div>
        <div className="group-body">
          {s.exercises.map((e, i) => { const d = e.sets.filter((x) => x.done); const all = allSetsDone(e); return (
            <button key={i} className={`row-item ${i === ei ? 'sel' : ''}`} onClick={() => show(i, true)}>
              <span className={`badge-num sm ${all ? 'done' : ''}`}>{all ? <Icon name="check" size={16} stroke={3} /> : i + 1}</span>
              <div className="grow" style={{ minWidth: 0 }}><div className="ellip">{e.name}</div><div className="sub num ellip">{d.length ? d.map((x) => `${x.w} x ${x.r}`).join(', ') : `${e.sets.length} x ${e.reps ?? '7-10'}${e.note ? ` ${e.note}` : ''}`}{e.group ? ` · Superset ${e.group}` : ''}</div></div>
              {e.sets.some((x) => x.pr) && <span className="chip good"><Icon name="trophy" size={14} />PR</span>}
            </button>); })}
        </div>
      </section>}

      <button className="btn block wk-add" onClick={() => setAddOpen(true)}><Icon name="plus" size={18} />Add exercise</button>
      {idRef.current && idRef.current > 0 && <button className="btn ghost danger block mt" onClick={async () => { const id = idRef.current!; idRef.current = undefined; setS(structuredClone({ ...initial, id: undefined })); await act('Deleted logged workout', () => db.sessions.delete(id)); }}>Delete logged workout</button>}
      </div>


      <AddExerciseSheet open={addOpen} onClose={() => setAddOpen(false)} names={names} maxes={maxes} onAdd={async (name, pctS) => {
        const d = await ensureCustomExercise(name);
        const p = pctS ? parsePct(pctS) : null;
        const max = maxes.find((m) => m.exId === d.id);
        const ex = emptyExercise(d.name, custom, p?.sets ?? 2); ex.exId = d.id; ex.reps = p ? String(p.reps) : '7-10';
        if (p) { ex.pctNote = pctS; ex.sets.forEach((x) => { x.r = p.reps; if (p.pct && max) x.w = pctWeight(max.current, p.pct); }); }
        const tt = tmap[d.id]; if (tt && !p?.pct) ex.sets.forEach((x) => { x.w = tt.weight; });
        update((x) => { x.exercises.push(ex); });
        setAddOpen(false); show(latest.current.exercises.length - 1, true);
      }} />

      <Sheet open={subFor != null} onClose={() => setSubFor(null)} title="Exercise options">
        {subFor != null && s.exercises[subFor] && (() => {
          const e = s.exercises[subFor]; const planned = e.plannedExId ?? e.exId; const d = findExercise(planned, custom);
          return (
            <div className="col">
              <div className="small muted">Machine taken? Pick a substitute. It's remembered for next time and tracked separately.</div>
              {[planned, ...(d.substitutes ?? [])].map((id) => { const x = findExercise(id, custom); return <button key={id} className={`btn ${x.id === e.exId ? 'primary' : ''}`} onClick={async () => { update((y) => { y.exercises[subFor] = { ...y.exercises[subFor], exId: x.id, name: x.id === planned && e.name && e.plannedExId ? e.name : x.name, plannedExId: planned }; }); if (s.kind === 'split') await setSub(planned, x.id === planned ? null : x.id); setSubFor(null); }}>{x.name}</button>; })}
              <div className="divider" />
              {subFor < s.exercises.length - 1 && <button className="btn" onClick={() => { toggleSuperset(subFor); setSubFor(null); }}><Icon name="link" size={18} />{e.group && e.group === groups[subFor + 1] ? 'Unlink superset' : 'Superset with next'}</button>}
              <div className="row"><button className="btn grow" disabled={subFor === 0} onClick={() => { update((x) => { const [it] = x.exercises.splice(subFor, 1); x.exercises.splice(subFor - 1, 0, it); }); setSubFor(null); }}><Icon name="up" size={18} />Up</button><button className="btn grow" disabled={subFor === s.exercises.length - 1} onClick={() => { update((x) => { const [it] = x.exercises.splice(subFor, 1); x.exercises.splice(subFor + 1, 0, it); }); setSubFor(null); }}><Icon name="down" size={18} />Down</button></div>
              <button className="btn danger" onClick={() => { update((x) => { x.exercises.splice(subFor, 1); }); setSubFor(null); }}><Icon name="trash" size={18} />Remove from this workout</button>
            </div>
          );
        })()}
      </Sheet>

      <BodySheet items={body} onChange={setBody} today={today} />

      <ReadinessSheet open={readyOpen} date={s.date} onClose={() => setReadyOpen(false)} onSave={(r, lighter) => {
        update((x) => { x.readiness = r; if (lighter) { x.lighter = true; x.exercises.forEach((e) => { if (!e.sets.some((y) => y.done)) e.sets = e.sets.slice(0, 1); }); } });
        setReadyOpen(false);
      }} />

      <FinishSheet open={finishOpen} s={s} result={result} onClose={() => setFinishOpen(false)} onFinish={async () => {
        clearTimeout(saveT.current); stopRest();
        const r = await finishSession(structuredClone({ ...s, id: idRef.current && idRef.current > 0 ? idRef.current : undefined }));
        if (r.lighterWeek) await setKV('lighterWeek', { week: weekStart(s.date) });
        setResult(r);
        const fresh = idRef.current && idRef.current > 0 ? await db.sessions.get(idRef.current) : undefined;
        if (fresh) setS(fresh);
      }} />
    </div>
  );
}

export function ReadinessSheet({ open, date, onClose, onSave }: { open: boolean; date: string; onClose: () => void; onSave: (r: Readiness, lighter: boolean) => void }) {
  const [r, setR] = useState<Readiness>({ pain: false });
  useEffect(() => { if (!open) return; db.dayChecks.get(date).then((c) => c?.sleepHours != null && setR((x) => ({ ...x, sleep: x.sleep ?? c.sleepHours, whoopSleep: x.whoopSleep ?? c.whoopSleep }))); }, [open, date]);
  const adv = readinessAdvice(r);
  const save = async (lighter: boolean) => { onSave(r, lighter); };
  return (
    <Sheet open={open} onClose={onClose} title="Quick readiness check">
      <div className="col">
        <div className="grid2">
          <label className="field">Sleep (hours)<NumInput value={r.sleep ?? ''} onChange={(v) => setR({ ...r, sleep: v === '' ? undefined : v })} placeholder="8" /></label>
          <label className="field">Pain anywhere?<Seg value={r.pain ? 'y' : 'n'} onChange={(v) => setR({ ...r, pain: v === 'y' })} options={[{ v: 'n', label: 'No' }, { v: 'y', label: 'Yes' }]} /></label>
        </div>
        {r.pain && <input className="input" placeholder="Where? (e.g. left shoulder)" value={r.painNote ?? ''} onChange={(e) => setR({ ...r, painNote: e.target.value })} />}
        <div className="field">Soreness<Stepper value={r.soreness} onChange={(v) => setR({ ...r, soreness: v })} labels={['Fresh', 'Very sore']} /></div>
        <div className="field">Energy<Stepper value={r.energy} onChange={(v) => setR({ ...r, energy: v })} labels={['Drained', 'Great']} /></div>
        {adv.lines.length > 0 && <div className={`card ${adv.level === 'low' ? 'danger' : adv.level === 'caution' ? 'warn' : 'good'} small`} style={{ marginBottom: 0 }}>{adv.lines.join(' ')}</div>}
        <button className="btn primary" onClick={() => save(false)}>Save and keep lifting</button>
        <button className="btn" onClick={() => save(true)}>Switch to the lighter version</button>
        <button className="btn ghost" onClick={onClose}>Skip</button>
      </div>
    </Sheet>
  );
}
