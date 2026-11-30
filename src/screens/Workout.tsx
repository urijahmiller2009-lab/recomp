// Readable workout logger. Works on a saved session or on the prebuilt (unsaved) plan for a date;
// the first edit saves it and asks the quick readiness check-in.
import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, setKV } from '../db';
import type { Session, ExerciseLog, Target, Readiness } from '../types';
import { Icon } from '../components/Icon';
import { NumInput, Sheet, Seg, Stepper, Bar } from '../components/ui';
import { findExercise, TEMPO_TEXT, EX_BY_ID, MUSCLE_LABEL, estMinutes } from '../data/exercises';
import { detectPR, parsePct, pctWeight, platesPerSide, e1rm } from '../lib/progression';
import { readinessAdvice, prevSetsFor, lastSessionSets, finishSession, emptyExercise, ensureCustomExercise, exerciseNames, setSub, type FinishResult } from '../lib/lift';
import { manualWhoop, recoveryZone } from '../lib/whoop';
import { unlockAudio, toast, act } from '../lib/hooks';
import { nav } from '../lib/router';
import { ExerciseCard } from '../components/kit';
import { aiReady } from '../lib/coach';
import { weekStart } from '../lib/dates';
import { RestTimer, AddExerciseSheet, FinishSheet, AiReviewCard } from './LiftLogger';

export function Workout({ initial, title }: { initial: Session; title?: string }) {
  const [s, setS] = useState<Session>(() => structuredClone(initial));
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
  const [howTo, setHowTo] = useState<Record<number, boolean>>({});
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const [subFor, setSubFor] = useState<number | null>(null);
  const [readyOpen, setReadyOpen] = useState(false);
  const refs = useRef<(HTMLDivElement | null)[]>([]);
  const saveT = useRef<any>(null);
  const idRef = useRef<number | undefined>(initial.id);

  useEffect(() => { exerciseNames().then(setNames); }, []);
  // A different date/session was passed in.
  useEffect(() => { if (initial.id && initial.id === idRef.current) return; setS(structuredClone(initial)); idRef.current = initial.id; setResult(null); }, [initial.id, initial.date, initial.name]);

  const persist = (n: Session) => {
    clearTimeout(saveT.current);
    if (!idRef.current) {
      idRef.current = -1; // saving
      db.sessions.add({ ...n, startedAt: Date.now() }).then((id) => { idRef.current = id; setS((c) => ({ ...c, id })); });
      if (!n.readiness && n.status !== 'done') setReadyOpen(true);
      return;
    }
    if (idRef.current > 0) saveT.current = setTimeout(() => db.sessions.put({ ...n, id: idRef.current }), 250);
  };
  const latest = useRef(s); latest.current = s;
  const update = (fn: (x: Session) => void) => { const n = structuredClone(latest.current); fn(n); latest.current = n; setS(n); persist(n); };

  if (!settings) return null;
  const tmap: Record<string, Target> = Object.fromEntries(targets.map((t) => [t.exId, t]));
  const groups = s.exercises.map((e) => e.group);
  const isDone = s.status === 'done';
  const exDone = (e: ExerciseLog) => e.sets.length > 0 && e.sets.every((x) => x.done);
  const doneCount = s.exercises.filter(exDone).length;
  const totalSets = s.exercises.reduce((a, e) => a + e.sets.length, 0);
  const adv = readinessAdvice(s.readiness);

  const onCheck = (ei: number, si: number) => {
    unlockAudio();
    const e = s.exercises[ei], set = e.sets[si], nowDone = !set.done;
    let prKind: string | null = null;
    if (nowDone && set.r > 0) prKind = detectPR(prevSetsFor(all, e.exId, idRef.current), set);
    const before = structuredClone(latest.current);
    update((x) => { x.exercises[ei].sets[si].done = nowDone; x.exercises[ei].sets[si].pr = nowDone ? (prKind as any) : null; const nx = x.exercises[ei].sets[si + 1]; if (nowDone && nx && !nx.done && set.w) nx.w = set.w; });
    if (!nowDone) return;
    toast(`Set ${si + 1} logged: ${set.w} x ${set.r}`, { label: 'Undo', run: () => { latest.current = before; setS(before); persist(before); setRest(null); } });
    if (prKind) setTimeout(() => toast(prKind === 'weight' ? `Weight PR: ${set.w} lb` : prKind === 'rep' ? `Rep PR: ${set.w} x ${set.r}` : `Est. max PR: ${e1rm(set.w, set.r)} lb`), 1500);
    const g = e.group;
    if (g) {
      const members = s.exercises.map((x, i) => (x.group === g ? i : -1)).filter((i) => i >= 0);
      const pos = members.indexOf(ei);
      if (pos < members.length - 1) { refs.current[members[pos + 1]]?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    }
    const allDone = e.sets.every((x, j) => (j === si ? true : x.done));
    if (allDone) setTimeout(() => refs.current[ei + 1]?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 350);
    setRest({ end: Date.now() + settings.restTimerSec * 1000, total: settings.restTimerSec });
  };

  const toggleSuperset = (ei: number) => update((x) => {
    const e = x.exercises[ei], nx = x.exercises[ei + 1]; if (!nx) return;
    if (e.group && e.group === nx.group) { nx.group = undefined; if (!x.exercises.some((y, i) => i !== ei && y.group === e.group)) e.group = undefined; return; }
    const used = new Set(x.exercises.map((y) => y.group).filter(Boolean));
    const letter = e.group ?? 'ABCDEFGH'.split('').find((l) => !used.has(l))!;
    e.group = letter; nx.group = letter;
  });

  return (
    <div>
      <div className="card accent">
        <h2 style={{ fontSize: 22 }}>{title ?? s.name}</h2>
        <div className="small muted mt" style={{ marginTop: 4 }}>{s.exercises.length} exercises | {totalSets} sets | about {estMinutes(totalSets)} min{s.kind === 'split' ? ' | rest 2-2:30' : ''}</div>
        {s.exercises.length > 0 && <><div className="row between small mt"><span>{doneCount} of {s.exercises.length} exercises done</span>{isDone && <span className="chip good"><Icon name="check" size={14} />Finished</span>}</div><div className="mt" style={{ marginTop: 6 }}><Bar value={doneCount} goal={s.exercises.length} color="var(--good)" /></div></>}
        {s.kind === 'split' && <div className="small muted mt">Every set: tempo {TEMPO_TEXT}, close to failure, full range.</div>}
        {idRef.current && idRef.current > 0 && !isDone && s.exercises.length > 0 && <button className="btn sm mt" onClick={() => nav(`/lift/gym?id=${idRef.current}`)}><Icon name="play" size={16} />Gym mode</button>}
      </div>
      {s.lighter && <div className="card warn small">Lighter version: 1 set each, stop 2-3 reps short.</div>}
      {adv.level !== 'ok' && !isDone && <div className={`card ${adv.level === 'low' ? 'danger' : 'warn'} small`}>{adv.lines.join(' ')}</div>}
      {s.aiReviewPending && isDone && <AiReviewCard s={s} />}
      {s.exercises.length === 0 && <div className="card small muted">{s.kind === 'school' ? 'School lift - log what your coach assigns. Save it as a template later and it will be prebuilt on every school day.' : 'No exercises yet.'}</div>}

      {s.exercises.map((e, ei) => {
        const t = tmap[e.exId];
        const last = lastSessionSets(all, e.exId, idRef.current);
        const def = findExercise(e.exId, custom);
        const max = maxes.find((m) => m.exId === e.exId);
        const pct = e.pctNote ? parsePct(e.pctNote) : null;
        const done = exDone(e);
        const collapsed = done && !expanded[ei];
        const reps = e.reps ?? (pct ? String(pct.reps) : '7-10');
        if (collapsed) return (
          <button key={ei} ref={(el) => { refs.current[ei] = el as any; }} className="card row" style={{ width: '100%', textAlign: 'left' }} onClick={() => setExpanded({ ...expanded, [ei]: true })}>
            <span className="badge-num done"><Icon name="check" size={18} stroke={3} /></span>
            <div className="grow" style={{ minWidth: 0 }}><div className="b ellip">{e.name}</div><div className="small muted num">{e.sets.map((x) => `${x.w} x ${x.r}`).join(', ')}{e.sets.some((x) => x.pr) ? ' | PR' : ''}</div></div>
            <Icon name="down" size={18} />
          </button>
        );
        return (
          <ExerciseCard key={ei} cardRef={(el) => { refs.current[ei] = el; }} index={ei} name={e.name} done={done} onOptions={() => setSubFor(ei)}
            superset={!!e.group && (groups[ei - 1] === e.group || groups[ei + 1] === e.group)}
            sub={e.plannedExId && e.plannedExId !== e.exId ? `Sub for ${EX_BY_ID[e.plannedExId]?.name}` : undefined}>
            <div className="ex-sets mt">{e.sets.length} x {reps}{e.note ? <span className="small muted" style={{ fontWeight: 500 }}> {e.note}</span> : null}</div>
            <div className="mt" style={{ marginTop: 6 }}>
              {t ? <div className="target">Target: {t.weight} lb x {t.reps}{t.source === 'ai' ? ' (AI)' : ''}</div>
                : <div className="target" style={{ fontSize: 15 }}>Pick a weight you can do 8-10 times</div>}
              {last && <div className="small muted num">Last: {last.map((x) => `${x.w} x ${x.r}`).join(', ')}</div>}
              {t && <div className="small muted">{t.why}</div>}
            </div>
            <div className="row wrap mt" style={{ gap: 6 }}>
              {def.muscles.slice(0, 2).map((m) => <span key={m} className="chip">{MUSCLE_LABEL[m]}</span>)}
              {s.kind === 'split' && <span className="chip">Tempo 3-1-1-0</span>}
              {e.addon && <span className="chip on">Add-on</span>}
              {e.group && <span className="chip" style={{ color: 'var(--type-school)' }}>Superset {e.group}</span>}
            </div>
            {pct?.pct && max && <div className="small mt">{pct.sets} x {pct.reps} @ {pct.pct}% of {max.current} = <b>{pctWeight(max.current, pct.pct)} lb</b> | per side: {platesPerSide(pctWeight(max.current, pct.pct)).plates.join(' + ') || 'empty bar'}</div>}
            <button className="row mt" style={{ background: 'none', border: 0, padding: 0, color: 'var(--muted)', minHeight: 36 }} onClick={() => setHowTo({ ...howTo, [ei]: !howTo[ei] })}><Icon name="info" size={18} /><span className="small">How to</span><Icon name={howTo[ei] ? 'up' : 'down'} size={16} /></button>
            {howTo[ei] && <div className="small" style={{ lineHeight: 1.5 }}>{def.howTo || 'No how-to saved for this exercise yet.'}</div>}
            <div className="set-row2 small muted mt"><span>Set</span><span className="center">lb</span><span className="center">Reps</span><span /></div>
            {e.sets.map((set, si) => (
              <div key={si} className={`set-row2 ${set.pr ? 'pr' : ''}`}>
                <span className="center b">{set.pr ? <span style={{ color: 'var(--accent)' }}><Icon name="trophy" size={18} /></span> : si + 1}</span>
                <NumInput value={set.w || ''} onChange={(v) => update((x) => { x.exercises[ei].sets[si].w = v === '' ? 0 : v; })} placeholder={t ? String(t.weight) : 'lb'} />
                <NumInput value={set.r || ''} onChange={(v) => update((x) => { x.exercises[ei].sets[si].r = v === '' ? 0 : v; })} placeholder={reps.split(' ')[0]} inputMode="numeric" />
                <button className={`check ${set.done ? 'on' : ''}`} onClick={() => onCheck(ei, si)} aria-label={`Set ${si + 1} done`}><Icon name="check" size={24} stroke={2.6} /></button>
              </div>
            ))}
            <div className="row mt" style={{ gap: 6 }}>
              <button className="btn sm ghost" onClick={() => update((x) => { const l = x.exercises[ei].sets.at(-1); x.exercises[ei].sets.push({ w: l?.w ?? 0, r: 0, done: false }); })}><Icon name="plus" size={16} />Set</button>
              {e.sets.length > 1 && <button className="btn sm ghost" onClick={() => update((x) => { x.exercises[ei].sets.pop(); })}><Icon name="minus" size={16} />Set</button>}
              {done && <button className="btn sm ghost" onClick={() => setExpanded({ ...expanded, [ei]: false })}><Icon name="up" size={16} />Collapse</button>}
            </div>
          </ExerciseCard>
        );
      })}

      <button className="btn block" onClick={() => setAddOpen(true)}><Icon name="plus" size={18} />Add exercise</button>
      {!isDone && s.exercises.some((e) => e.sets.some((x) => x.done)) && <button className="btn primary block mt" onClick={() => setFinishOpen(true)}>Finish workout</button>}
      {idRef.current && idRef.current > 0 && <button className="btn ghost danger block mt" onClick={async () => { const id = idRef.current!; idRef.current = undefined; setS(structuredClone({ ...initial, id: undefined })); await act('Deleted logged workout', () => db.sessions.delete(id)); }}>Delete logged workout</button>}

      {rest && <RestTimer rest={rest} onDone={() => setRest(null)} onAdd={(n) => setRest({ ...rest, end: rest.end + n * 1000, total: rest.total + n })} />}

      <AddExerciseSheet open={addOpen} onClose={() => setAddOpen(false)} names={names} maxes={maxes} onAdd={async (name, pctS) => {
        const d = await ensureCustomExercise(name);
        const p = pctS ? parsePct(pctS) : null;
        const max = maxes.find((m) => m.exId === d.id);
        const ex = emptyExercise(d.name, custom, p?.sets ?? 2); ex.exId = d.id; ex.reps = p ? String(p.reps) : '7-10';
        if (p) { ex.pctNote = pctS; ex.sets.forEach((x) => { x.r = p.reps; if (p.pct && max) x.w = pctWeight(max.current, p.pct); }); }
        const tt = tmap[d.id]; if (tt && !p?.pct) ex.sets.forEach((x) => { x.w = tt.weight; });
        update((x) => { x.exercises.push(ex); });
        setAddOpen(false);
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

      <ReadinessSheet open={readyOpen} date={s.date} onClose={() => setReadyOpen(false)} onSave={(r, lighter) => {
        update((x) => { x.readiness = r; if (lighter) { x.lighter = true; x.exercises.forEach((e) => { if (!e.sets.some((y) => y.done)) e.sets = e.sets.slice(0, 1); }); } });
        setReadyOpen(false);
      }} />

      <FinishSheet open={finishOpen} s={s} result={result} onClose={() => setFinishOpen(false)} onFinish={async () => {
        clearTimeout(saveT.current);
        const r = await finishSession(structuredClone({ ...s, id: idRef.current && idRef.current > 0 ? idRef.current : undefined }), false);
        if (r.lighterWeek) await setKV('lighterWeek', { week: weekStart(s.date) });
        setResult(r);
        const fresh = idRef.current && idRef.current > 0 ? await db.sessions.get(idRef.current) : undefined;
        if (fresh) setS(fresh);
        void aiReady;
      }} />
    </div>
  );
}

export function ReadinessSheet({ open, date, onClose, onSave }: { open: boolean; date: string; onClose: () => void; onSave: (r: Readiness, lighter: boolean) => void }) {
  const [r, setR] = useState<Readiness>({ pain: false });
  useEffect(() => { if (!open) return; manualWhoop.get(date).then((w) => w && setR((x) => ({ ...x, whoopRecovery: w.recovery, whoopSleep: w.sleepHours }))); db.dayChecks.get(date).then((c) => c?.sleepHours != null && setR((x) => ({ ...x, sleep: x.sleep ?? c.sleepHours, whoopSleep: x.whoopSleep ?? c.whoopSleep }))); }, [open, date]);
  const adv = readinessAdvice(r);
  const zone = recoveryZone(r.whoopRecovery);
  const save = async (lighter: boolean) => { if (r.whoopRecovery != null || r.whoopSleep != null) await manualWhoop.set!(date, { recovery: r.whoopRecovery, sleepHours: r.whoopSleep }); onSave(r, lighter); };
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
        <div className="grid2">
          <label className="field">WHOOP recovery %<NumInput value={r.whoopRecovery ?? ''} onChange={(v) => setR({ ...r, whoopRecovery: v === '' ? undefined : v })} placeholder="optional" /></label>
          <label className="field">WHOOP sleep (h)<NumInput value={r.whoopSleep ?? ''} onChange={(v) => setR({ ...r, whoopSleep: v === '' ? undefined : v })} placeholder="optional" /></label>
        </div>
        {zone && <span className={`chip ${zone === 'green' ? 'good' : zone === 'yellow' ? 'warn' : 'bad'}`} style={{ alignSelf: 'flex-start' }}>{zone.toUpperCase()}</span>}
        {adv.lines.length > 0 && <div className={`card ${adv.level === 'low' ? 'danger' : adv.level === 'caution' ? 'warn' : 'good'} small`} style={{ marginBottom: 0 }}>{adv.lines.join(' ')}</div>}
        <button className="btn primary" onClick={() => save(false)}>Save and keep lifting</button>
        <button className="btn" onClick={() => save(true)}>Switch to the lighter version</button>
        <button className="btn ghost" onClick={onClose}>Skip</button>
      </div>
    </Sheet>
  );
}
