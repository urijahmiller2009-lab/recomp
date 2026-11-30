// Gym mode: full screen, one exercise / one set at a time, built for quick glances and sweaty hands.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, setKV } from '../db';
import type { Session, Target } from '../types';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/ui';
import { nav } from '../lib/router';
import { useToday, useCtx, usePlans, beep, unlockAudio, toast } from '../lib/hooks';
import { buildDraft, stepFor, lastSessionSets, prevSetsFor, finishSession, type FinishResult } from '../lib/lift';
import { detectPR } from '../lib/progression';
import { findExercise, MUSCLE_LABEL } from '../data/exercises';
import { repLow } from '../lib/defaults';
import { weekStart } from '../lib/dates';
import { ReadinessSheet } from './Workout';

export interface Cursor { ei: number; si: number }

/** First undone set at or after an exercise, honoring supersets (pure, unit-tested). */
export function firstUndone(s: Pick<Session, 'exercises'>): Cursor | null {
  for (let ei = 0; ei < s.exercises.length; ei++) { const si = s.exercises[ei].sets.findIndex((x) => !x.done); if (si >= 0) return { ei, si }; }
  return null;
}
export function nextCursor(s: Pick<Session, 'exercises'>, ei: number): { next: Cursor | null; rest: boolean } {
  const exs = s.exercises;
  const undone = (i: number) => exs[i].sets.findIndex((x) => !x.done);
  const g = exs[ei]?.group;
  if (g) {
    const members = exs.map((e, i) => (e.group === g ? i : -1)).filter((i) => i >= 0);
    const pos = members.indexOf(ei);
    const order = [...members.slice(pos + 1), ...members.slice(0, pos + 1)];
    for (const i of order) { const si = undone(i); if (si >= 0) return { next: { ei: i, si }, rest: members.indexOf(i) <= pos }; } // rest after each full round
  } else {
    const si = undone(ei); if (si >= 0) return { next: { ei, si }, rest: true };
  }
  for (let k = 1; k <= exs.length; k++) { const i = (ei + k) % exs.length; const si = undone(i); if (si >= 0) return { next: { ei: i, si }, rest: true }; }
  return { next: null, rest: false };
}

function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on) return;
    let lock: any = null; let alive = true;
    const get = async () => { try { lock = await (navigator as any).wakeLock?.request('screen'); } catch { /* not supported or denied */ } };
    const vis = () => { if (alive && document.visibilityState === 'visible') get(); };
    get(); document.addEventListener('visibilitychange', vis);
    return () => { alive = false; document.removeEventListener('visibilitychange', vis); try { lock?.release?.(); } catch { /* ignore */ } };
  }, [on]);
}

export function GymScreen({ date, id }: { date?: string; id?: number }) {
  const today = useToday();
  const d = date ?? today;
  const ctx = useCtx(today);
  const plans = usePlans(ctx, [d]);
  const [initial, setInitial] = useState<Session | null>(null);
  useEffect(() => {
    let on = true;
    (async () => {
      if (id) { const s = await db.sessions.get(id); if (on && s) setInitial(s); return; }
      const p = plans?.[d]; if (!p || !ctx) return;
      const existing = p.sessions.find((s) => (s.kind === 'split' || s.kind === 'school') && s.relation !== 'extra');
      const s = existing ?? (await buildDraft(ctx, d, p.slot, p.splitDay));
      if (on) setInitial(s ?? null);
    })();
    return () => { on = false; };
  }, [id, d, !!plans]);
  if (!initial) return <div className="gym"><div className="gym-inner"><div className="muted center mt2">{plans && !id ? 'No lift planned for this day.' : 'Loading...'}</div><button className="btn mt" onClick={() => nav('/lift')}>Back</button></div></div>;
  return <Gym initial={initial} />;
}

function Gym({ initial }: { initial: Session }) {
  const [s, setS] = useState<Session>(() => structuredClone(initial));
  const idRef = useRef<number | undefined>(initial.id);
  const saving = useRef<Promise<any>>(Promise.resolve());
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const targets = useLiveQuery(() => db.targets.toArray(), []) ?? [];
  const custom = useLiveQuery(() => db.customExercises.toArray(), []) ?? [];
  const all = useLiveQuery(() => db.sessions.toArray(), []) ?? [];
  const [cur, setCur] = useState<Cursor | null>(() => firstUndone(initial));
  const [view, setView] = useState<'set' | 'rest' | 'finish'>(() => (firstUndone(initial) ? 'set' : 'finish'));
  const [restEnd, setRestEnd] = useState(0);
  const [listOpen, setListOpen] = useState(false);
  const [howTo, setHowTo] = useState(false);
  const [readyOpen, setReadyOpen] = useState(!initial.readiness && initial.status !== 'done' && !!firstUndone(initial));
  const [result, setResult] = useState<FinishResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [w, setW] = useState('');
  const [r, setR] = useState('');
  const latest = useRef(s); latest.current = s;
  const sx = useRef<{ x: number; y: number } | null>(null);
  useWakeLock(true);

  const tmap: Record<string, Target> = useMemo(() => Object.fromEntries(targets.map((t) => [t.exId, t])), [targets]);
  const e = cur ? s.exercises[cur.ei] : undefined;
  const set = e && cur ? e.sets[cur.si] : undefined;
  const t = e ? tmap[e.exId] : undefined;
  const targetReps = t?.reps ?? e?.reps ?? '7-10';

  // pre-fill the current set: saved value, else target / previous set / last time
  useEffect(() => {
    if (!e || !set || !cur) return;
    const prev = cur.si > 0 ? e.sets[cur.si - 1].w : 0;
    const last = lastSessionSets(all, e.exId, idRef.current)?.[cur.si]?.w ?? 0;
    setW(String(set.w || t?.weight || prev || last || ''));
    setR(String(set.r || repLow(targetReps)));
    setHowTo(false);
  }, [cur?.ei, cur?.si, t?.weight]);

  const persist = (n: Session) => {
    saving.current = saving.current.then(async () => {
      if (!idRef.current) { idRef.current = await db.sessions.add({ ...n, id: undefined, startedAt: n.startedAt ?? Date.now() }); setS((c) => ({ ...c, id: idRef.current })); }
      else await db.sessions.put({ ...n, id: idRef.current });
    });
    return saving.current;
  };
  const update = (fn: (x: Session) => void) => { const n = structuredClone(latest.current); fn(n); latest.current = n; setS(n); return persist(n); };

  // rest timer
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (view !== 'rest') return; const i = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(i); }, [view]);
  const left = Math.max(0, Math.ceil((restEnd - now) / 1000));
  useEffect(() => { if (view === 'rest' && left === 0 && restEnd) { beep(2); setView('set'); } }, [left, view]);

  // keyboard: Enter = Done, Esc = exit
  useEffect(() => {
    const k = (ev: KeyboardEvent) => {
      if (listOpen || readyOpen) return;
      if (ev.key === 'Escape') exit();
      else if (ev.key === 'Enter' && view === 'set') { ev.preventDefault(); done(); }
      else if (ev.key === 'Enter' && view === 'rest') setView('set');
    };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  });

  if (!settings) return null;
  const step = e ? stepFor(e.exId, settings, custom) : 5;
  const total = s.exercises.length;
  const doneEx = s.exercises.filter((x) => x.sets.length && x.sets.every((y) => y.done)).length;
  const exit = () => nav('/lift');
  const jump = (ei: number) => { const si = s.exercises[ei].sets.findIndex((x) => !x.done); setCur({ ei, si: si >= 0 ? si : Math.max(0, s.exercises[ei].sets.length - 1) }); setView('set'); setListOpen(false); };

  const done = async () => {
    if (!e || !cur || !set) return;
    unlockAudio();
    const wv = Math.max(0, +w || 0), rv = Math.max(0, Math.round(+r || 0));
    if (!rv) { toast('Enter your reps first'); return; }
    const prKind = detectPR(prevSetsFor(all, e.exId, idRef.current), { w: wv, r: rv });
    const before = structuredClone(latest.current); const at = cur;
    await update((x) => {
      const ex = x.exercises[at.ei]; ex.sets[at.si] = { w: wv, r: rv, done: true, pr: (prKind as any) ?? null };
      const nx = ex.sets[at.si + 1]; if (nx && !nx.done) nx.w = wv; // next set copies the weight I just did
    });
    const { next, rest } = nextCursor(latest.current, at.ei);
    toast(prKind ? `PR! Set ${at.si + 1} saved: ${wv} x ${rv}` : `Set ${at.si + 1} saved: ${wv} lb x ${rv}`, { label: 'Undo', run: () => { latest.current = before; setS(before); persist(before); setCur(at); setView('set'); } });
    if (!next) { setView('finish'); setCur(null); return; }
    setCur(next);
    if (rest) { setRestEnd(Date.now() + settings.restTimerSec * 1000); setNow(Date.now()); setView('rest'); }
  };

  // swipe left/right between exercises
  const swipe = {
    onTouchStart: (ev: React.TouchEvent) => { const tt = ev.touches[0]; sx.current = { x: tt.clientX, y: tt.clientY }; },
    onTouchEnd: (ev: React.TouchEvent) => {
      if (!sx.current || !cur || view !== 'set') return; const tt = ev.changedTouches[0];
      const dx = tt.clientX - sx.current.x, dy = tt.clientY - sx.current.y; sx.current = null;
      if ((ev.target as HTMLElement).closest('input')) return;
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.8) jump((cur.ei + (dx < 0 ? 1 : -1) + total) % total);
    },
  };

  if (view === 'finish') {
    const doneSets = s.exercises.reduce((a, x) => a + x.sets.filter((y) => y.done).length, 0);
    const prs = s.exercises.flatMap((x) => x.sets.filter((y) => y.done && y.pr).map((y) => ({ name: x.name, ...y })));
    const mins = Math.max(1, Math.round((Date.now() - (s.startedAt ?? Date.now())) / 60000));
    return (
      <div className="gym" data-testid="gym-finish"><div className="gym-inner">
        <div className="gym-top"><div className="grow b" style={{ fontSize: 18 }}>{s.name}</div><button className="icon-btn" onClick={exit} aria-label="Close"><Icon name="x" /></button></div>
        <div className="gym-name">{s.status === 'done' ? 'Workout saved' : 'Workout complete'}</div>
        <div className="grid3 mt2 center">
          <div className="card"><div className="metric-value">{s.exercises.filter((x) => x.sets.some((y) => y.done)).length}</div><div className="small muted">exercises</div></div>
          <div className="card"><div className="metric-value">{doneSets}</div><div className="small muted">sets</div></div>
          <div className="card"><div className="metric-value">{mins}</div><div className="small muted">min</div></div>
        </div>
        {prs.length > 0 && <div className="card accent"><div className="b mb" style={{ color: 'var(--accent)' }}><Icon name="trophy" size={18} /> {prs.length} PR{prs.length === 1 ? '' : 's'}</div>{prs.map((p, i) => <div key={i} className="b" style={{ fontSize: 17 }}>{p.name}: {p.w} lb x {p.r}</div>)}</div>}
        {result && <div className="card"><div className="b mb">Next time</div>{result.targets.map((x) => <div key={x.exId} className="row between small" style={{ padding: '4px 0' }}><span>{x.name}</span><b className="num">{x.weight} lb x {x.reps}</b></div>)}{s.aiReviewPending && <div className="small muted mt">Coach review is waiting on the Lift tab.</div>}</div>}
        <div style={{ flex: 1 }} />
        {firstUndone(s) && s.status !== 'done' && <button className="btn block mb" onClick={() => { setCur(firstUndone(s)); setView('set'); }}>Back to remaining sets</button>}
        {s.status !== 'done' && !result ? (
          <button className="btn primary gym-done" disabled={busy || !doneSets} onClick={async () => {
            setBusy(true);
            await saving.current;
            const res = await finishSession(structuredClone({ ...latest.current, id: idRef.current }), false);
            if (res.lighterWeek) await setKV('lighterWeek', { week: weekStart(s.date) });
            const fresh = idRef.current ? await db.sessions.get(idRef.current) : undefined;
            if (fresh) { latest.current = fresh; setS(fresh); }
            setResult(res); setBusy(false);
          }}>Finish workout</button>
        ) : <button className="btn primary gym-done" onClick={exit}>Done</button>}
      </div></div>
    );
  }

  if (!e || !set || !cur) return null;
  const def = findExercise(e.exId, custom);
  const last = lastSessionSets(all, e.exId, idRef.current);
  const upNext = nextCursor({ exercises: s.exercises.map((x, i) => (i === cur.ei ? x : x)) }, cur.ei);

  if (view === 'rest') {
    const ne = s.exercises[cur.ei]; const ns = ne.sets[cur.si];
    const nt = tmap[ne.exId];
    return (
      <div className="gym-rest" data-testid="gym-rest">
        <div className="small muted b">REST</div>
        <div className="big">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</div>
        <div className="mt2" style={{ fontSize: 20 }}>Up next: <b>{ne.name}</b></div>
        <div className="gym-target">Set {cur.si + 1} - {ns.w || nt?.weight || '?'} lb x {nt?.reps ?? ne.reps ?? '7-10'}</div>
        <div className="row mt2" style={{ gap: 12, width: '100%', maxWidth: 420 }}>
          <button className="btn grow" style={{ minHeight: 64, fontSize: 20 }} onClick={() => setRestEnd(restEnd + 30000)}>+30s</button>
          <button className="btn primary grow" style={{ minHeight: 64, fontSize: 20 }} onClick={() => setView('set')}>Skip</button>
        </div>
      </div>
    );
  }

  return (
    <div className="gym" {...swipe} data-testid="gym"><div className="gym-inner">
      <div className="gym-top">
        <button className="gym-progress" onClick={() => setListOpen(true)} aria-label="All exercises">
          <div className="small b">Exercise {cur.ei + 1} of {total} <span className="muted">({doneEx} done)</span></div>
          <div className="bar" style={{ height: 5, marginTop: 6 }}><i style={{ width: `${((cur.ei + (e.sets.filter((x) => x.done).length / Math.max(1, e.sets.length))) / Math.max(1, total)) * 100}%` }} /></div>
        </button>
        <button className="icon-btn" onClick={exit} aria-label="Exit gym mode (progress is saved)"><Icon name="x" /></button>
      </div>

      <div className="gym-name">{e.name}</div>
      <div className="row wrap mt" style={{ gap: 6 }}>
        {def.muscles.slice(0, 2).map((m) => <span key={m} className="chip">{MUSCLE_LABEL[m]}</span>)}
        {e.group && <span className="chip" style={{ color: 'var(--type-school)' }}>Superset {e.group}</span>}
        <button className="chip" onClick={() => setHowTo(!howTo)}><Icon name="info" size={13} />How to</button>
      </div>
      {howTo && <div className="small mt" style={{ lineHeight: 1.5 }}>{def.howTo || 'No how-to saved for this exercise yet.'}</div>}

      <div className="gym-set">Set {cur.si + 1} of {e.sets.length}</div>
      <div className="gym-target">{t ? `${t.weight} lb x ${t.reps}` : `Pick a weight for ${targetReps}`}</div>
      {last && <div className="small muted num">Last time: {last.map((x) => `${x.w} x ${x.r}`).join(', ')}</div>}

      <div className="gym-ctrl">
        <button className="pm" onClick={() => setW(String(Math.max(0, (+w || 0) - step)))} aria-label={`Minus ${step} lb`}><Icon name="minus" size={34} stroke={2.6} /></button>
        <div><input className="gym-num" inputMode="decimal" value={w} onChange={(ev) => setW(ev.target.value.replace(/[^0-9.]/g, ''))} aria-label="Weight" onFocus={(ev) => ev.target.select()} /><div className="gym-unit">lb</div></div>
        <button className="pm" onClick={() => setW(String((+w || 0) + step))} aria-label={`Plus ${step} lb`}><Icon name="plus" size={34} stroke={2.6} /></button>
      </div>
      <div className="gym-ctrl">
        <button className="pm" onClick={() => setR(String(Math.max(0, (+r || 0) - 1)))} aria-label="One less rep"><Icon name="minus" size={34} stroke={2.6} /></button>
        <div><input className="gym-num" inputMode="numeric" value={r} onChange={(ev) => setR(ev.target.value.replace(/[^0-9]/g, ''))} aria-label="Reps" onFocus={(ev) => ev.target.select()} /><div className="gym-unit">reps</div></div>
        <button className="pm" onClick={() => setR(String((+r || 0) + 1))} aria-label="One more rep"><Icon name="plus" size={34} stroke={2.6} /></button>
      </div>
      <div style={{ flex: 1, minHeight: 16 }} />
      {upNext.next && !upNext.rest && <div className="small muted center mb">Superset: next up {s.exercises[upNext.next.ei].name}</div>}
      <button className="btn primary gym-done" onClick={done} data-testid="gym-done"><Icon name="check" size={28} stroke={3} />Done</button>

      <Sheet open={listOpen} onClose={() => setListOpen(false)} title="Exercises">
        <div className="list">{s.exercises.map((x, i) => { const n = x.sets.filter((y) => y.done).length; return (
          <button key={i} className="li" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left', color: 'var(--text)' }} onClick={() => jump(i)}>
            <span className={`badge-num ${n === x.sets.length && n ? 'done' : ''}`}>{n === x.sets.length && n ? <Icon name="check" size={16} stroke={3} /> : i + 1}</span>
            <div className="grow"><div className="b">{x.name}</div><div className="small muted">{n} of {x.sets.length} sets</div></div>
            {i === cur.ei && <span className="chip on">Now</span>}
          </button>); })}</div>
        <button className="btn block mt" onClick={() => { setListOpen(false); setView('finish'); }}>Finish early</button>
      </Sheet>
      <ReadinessSheet open={readyOpen} date={s.date} onClose={() => setReadyOpen(false)} onSave={(rd, lighter) => {
        update((x) => { x.readiness = rd; if (lighter) { x.lighter = true; x.exercises.forEach((y) => { if (!y.sets.some((z) => z.done)) y.sets = y.sets.slice(0, 1); }); } });
        setReadyOpen(false);
      }} />
    </div></div>
  );
}
