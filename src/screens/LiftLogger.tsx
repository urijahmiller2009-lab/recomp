import { WorkoutBody } from '../components/MuscleViews';
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, setKV } from '../db';
import type { Session, ExerciseLog } from '../types';
import { Icon } from '../components/Icon';
import { NumInput, Sheet, SubHeader } from '../components/ui';
import { findExercise, TEMPO_TEXT, EX_BY_ID } from '../data/exercises';
import { detectPR, parsePct, pctWeight, platesPerSide, e1rm } from '../lib/progression';
import { readinessAdvice, prevSetsFor, lastSessionSets, finishSession, emptyExercise, ensureCustomExercise, exerciseNames, setSub, setSchoolDay, type FinishResult } from '../lib/lift';
import { sessionTotals } from '../lib/setpad';
import { beep, unlockAudio, toast } from '../lib/hooks';
import { nav } from '../lib/router';
import { Workout } from './Workout';
import { weekStart, dow, DOW_LONG } from '../lib/dates';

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

const CATS: [string, string][] = [['all', 'All'], ['push', 'Push'], ['pull', 'Pull'], ['legs', 'Legs'], ['shoulders', 'Shoulders'], ['arms', 'Arms'], ['core', 'Core'], ['fullBody', 'Full body'], ['cardio', 'Cardio'], ['mobility', 'Mobility']];
export function AddExerciseSheet({ open, onClose, names, onAdd, maxes }: { open: boolean; onClose: () => void; names: string[]; onAdd: (name: string, pct?: string) => void; maxes: { exId: string; name: string; current: number }[] }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [pct, setPct] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => { if (open) { setQ(''); setPct(''); setPicked(null); setCat('all'); } }, [open]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const lib = Object.values(EX_BY_ID);
  const hits = lib.filter((e) => (cat === 'all' || e.category === cat) && words.every((w) => `${e.name} ${(e.aliases ?? []).join(' ')} ${e.equip}`.toLowerCase().includes(w)))
    .sort((a, b) => a.name.localeCompare(b.name)).slice(0, 60);
  const extra = q && !lib.some((e) => e.name.toLowerCase() === q.toLowerCase()) ? names.filter((n) => n.toLowerCase().includes(q.toLowerCase()) && !lib.some((e) => e.name === n)).slice(0, 5) : [];
  const p = pct ? parsePct(pct) : null;
  const def = picked ? findExercise(picked) : null;
  const max = def ? maxes.find((m) => m.exId === def.id) : null;
  return (
    <Sheet open={open} onClose={onClose} title={picked ?? 'Add exercise'}>
      {!picked ? (
        <div className="col">
          <div className="search"><Icon name="search" size={18} /><input placeholder="Search 300+ exercises" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search exercises" /></div>
          <div className="pill-nav">{CATS.map(([v, l]) => <button key={v} className={`chip ${cat === v ? 'on' : ''}`} onClick={() => setCat(v)}>{l}</button>)}</div>
          <div className="group-body" style={{ maxHeight: '52dvh', overflowY: 'auto' }}>
            {hits.map((e) => <button key={e.id} className="row-item" onClick={() => setPicked(e.name)}><div className="grow"><div>{e.name}</div><div className="sub">{e.equip}{e.muscles[0] ? `, ${e.muscles.slice(0, 2).join(', ')}` : ''}</div></div></button>)}
            {extra.map((n) => <button key={n} className="row-item" onClick={() => setPicked(n)}><div className="grow">{n}</div><span className="sub">yours</span></button>)}
            {q && !hits.length && !extra.length && <button className="row-item" onClick={() => setPicked(q.trim())}><Icon name="plus" size={18} /><div className="grow">Add "{q.trim()}" as a new exercise</div></button>}
          </div>
        </div>
      ) : (
        <div className="col">
          {def?.howTo && <div className="small muted">{def.howTo}</div>}
          <input className="input" placeholder='Optional: sets like "5 x 3 @ 75%"' value={pct} onChange={(e) => setPct(e.target.value)} />
          {pct && !p && <div className="tiny" style={{ color: 'var(--fat)' }}>Use the format 5 x 3 @ 75% (or 3 x 8).</div>}
          {p?.pct && (max ? <div className="small">{p.pct}% of {max.current} = <b>{pctWeight(max.current, p.pct)} lb</b>, per side on a 45 lb bar: {platesPerSide(pctWeight(max.current, p.pct)).plates.join(' + ') || 'empty bar'}</div>
            : <div className="small muted">No max saved for this exercise. Add one in Maxes to use percentages.</div>)}
          <button className="btn primary" disabled={!!pct && !p} onClick={() => onAdd(picked, pct || undefined)}>Add to workout</button>
          <button className="btn ghost" onClick={() => setPicked(null)}>Back</button>
        </div>
      )}
    </Sheet>
  );
}

export function FinishSheet({ open, s, result, onClose, onFinish }: { open: boolean; s: Session; result: FinishResult | null; onClose: () => void; onFinish: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [tplName, setTplName] = useState('');
  const custom = useLiveQuery(() => db.customExercises.toArray(), []) ?? [];
  if (!open) return null;
  const tot = sessionTotals(s);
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
          <div className="small muted mt">{tot.sets} sets checked off. Unchecked sets are ignored.</div>
          <button className="btn primary block mt save-workout" disabled={busy} onClick={async () => { setBusy(true); await onFinish(); setBusy(false); }}>Save workout</button>
        </>
      )}
      {result && (
        <>
          <div className="card eq wk-sum" data-testid="summary">
            <div><b className="num">{tot.sets}</b><span>sets</span></div>
            <div><b className="num">{Math.round(tot.volume).toLocaleString('en-US')}</b><span>lb moved</span></div>
            <div><b className="num">{result.prs}</b><span>PR{result.prs === 1 ? '' : 's'}</span></div>
          </div>
          <WorkoutBody exercises={s.exercises} custom={custom} done />
          {tot.prs.length > 0 && <div className="card list">{tot.prs.map((p, i) => <div key={i} className="li"><span style={{ color: 'var(--accent)' }}><Icon name="trophy" size={18} /></span><div className="grow small b">{p.name}</div><div className="small num">{p.w} x {p.r}</div><span className="small muted">{p.kind === 'weight' ? 'weight' : p.kind === 'rep' ? 'reps' : 'est. max'}</span></div>)}</div>}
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
          <div className="card">
            <div className="small muted mb">Save as a reusable template</div>
            <div className="row"><input className="input" placeholder={s.name} value={tplName} onChange={(e) => setTplName(e.target.value)} />
              <button className="btn" onClick={async () => { const tid = await db.templates.add({ name: tplName || s.name, kind: s.kind === 'school' ? 'school' : 'custom', category: s.category, exercises: s.exercises.map((e) => ({ name: e.name, exId: e.exId, sets: e.sets.length, reps: e.pctNote ?? '7-10', group: e.group })) }); if (s.kind === 'school') await setSchoolDay(dow(s.date), tid as number); toast(s.kind === 'school' ? `Saved: will be prebuilt every ${DOW_LONG[dow(s.date)]}` : 'Template saved'); }}>Save</button></div>
          </div>
          <button className="btn primary block" onClick={() => nav('/lift')}>Done</button>
        </>
      )}
    </Sheet>
  );
}
