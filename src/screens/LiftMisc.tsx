import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getKV, setKV } from '../db';
import type { Readiness, Session, Template, ExerciseLog } from '../types';
import { Icon } from '../components/Icon';
import { NumInput, Seg, Sheet, Stepper, SubHeader, Empty, Bar, LineChart } from '../components/ui';
import { useToday, useCtx, usePlans, toast, act } from '../lib/hooks';
import { fmtLong, fmtShort, weekDates, dow, addDays, today as todayISO } from '../lib/dates';
import { SPLIT_BASE, findExercise } from '../data/exercises';
import { emptyExercise, prefillWeights, ensureCustomExercise, exerciseNames, fromTemplate, getSchoolDays, setSchoolDay } from '../lib/lift';
import { restToday } from '../lib/scheduleActions';
import { nav } from '../lib/router';
import { cardioList, CARDIO_CAP, type CardioOption, type Phase } from '../data/cardio';
import { parsePct, pctWeight, bestE1rm, e1rm } from '../lib/progression';
import { allLoggedExercises, exerciseHistory } from '../lib/analysis';

// ---------------- readiness + start ----------------
export function CustomStartScreen({ date }: { date?: string }) {
  const today = useToday();
  const d = date ?? today;
  const ctx = useCtx(today);
  const plans = usePlans(ctx, [d]);
  const p = plans?.[d];
  const [name, setName] = useState('Crunch with Dad');
  const [cat, setCat] = useState<'upper' | 'lower' | 'full' | 'cardio'>('full');
  const [rel, setRel] = useState<'replaced' | 'extra'>('extra');
  const templates = useLiveQuery(() => db.templates.where('kind').equals('custom').toArray(), []) ?? [];
  const [tpl, setTpl] = useState<number | 'blank'>('blank');
  if (!ctx || !p) return null;
  const hasPlanned = (p.isLift || !!p.cardio) && p.status !== 'done' && p.status !== 'replaced' && !p.restDay;
  const go = async () => {
    const t = tpl !== 'blank' ? templates.find((x) => x.id === tpl) : undefined;
    const s: Session = { date: d, kind: 'custom', name: name || 'Outside workout', category: t?.category ?? cat, status: 'in-progress', relation: hasPlanned ? rel : 'extra', exercises: t ? await fromTemplate(t) : [], startedAt: Date.now() };
    const id = await db.sessions.add(s);
    if (hasPlanned && rel === 'replaced') await db.resolutions.add({ date: d, status: 'replaced', note: s.name });
    nav(`/lift/session/${id}`, true);
  };
  return (
    <div>
      <SubHeader title="Log a different workout" />
      <div className="card col">
        <label className="field">Name<input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <div className="field">Type<Seg value={cat} onChange={setCat} options={[{ v: 'upper', label: 'Upper' }, { v: 'lower', label: 'Lower' }, { v: 'full', label: 'Full' }, { v: 'cardio', label: 'Cardio' }]} /></div>
        {templates.length > 0 && (
          <label className="field">Start from template
            <select className="input" value={tpl} onChange={(e) => setTpl(e.target.value === 'blank' ? 'blank' : +e.target.value)}>
              <option value="blank">Blank</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
        )}
      </div>
      {hasPlanned && (
        <div className="card">
          <div className="b mb">{fmtShort(d)} already has: {p.label}</div>
          <Seg value={rel} onChange={setRel} options={[{ v: 'replaced', label: 'Replaces it' }, { v: 'extra', label: 'Extra' }]} />
          <div className="tiny muted mt">{rel === 'replaced' ? `Marked "Replaced: did ${name}". ${p.splitDay ? `Day ${p.splitDay} stays next in the rotation.` : ''}` : 'Logged on top of the planned session.'}</div>
        </div>
      )}
      <button className="btn primary block" onClick={go}>Start logging</button>
      <p className="tiny muted mt">Counts for the calendar, weekly lift count, sets per muscle, maxes, PRs and progression for exercises you've done before. Shown in purple.</p>
    </div>
  );
}

// ---------------- cardio ----------------
export function CardioScreen({ date }: { date?: string }) {
  const today = useToday();
  const d = date ?? today;
  const ctx = useCtx(today);
  const plans = usePlans(ctx, [d]);
  const p = plans?.[d];
  const prog = useLiveQuery(() => getKV<Record<string, number>>('cardioProg', {}), []) ?? {};
  const week = useLiveQuery(async () => { const ds = new Set(weekDates(d)); return (await db.sessions.toArray()).filter((s) => s.kind === 'cardio' && s.status === 'done' && ds.has(s.date)); }, [d]) ?? [];
  const latSets = useLiveQuery(async () => { const ds = new Set(weekDates(d)); return (await db.sessions.toArray()).filter((s) => ds.has(s.date) && s.status === 'done').flatMap((s) => s.exercises).filter((e) => findExercise(e.exId).muscles.includes('sideDelts')).reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0); }, [d]) ?? 0;
  const slot: 'cardio1' | 'cardio2' = p?.slot === 'cardio2' || (p?.slot !== 'cardio1' && dow(d) === 0) ? 'cardio2' : 'cardio1';
  const list = cardioList(slot, !!ctx?.settings.ankleSafe);
  const [optId, setOptId] = useState<string | null>(null);
  const opt: CardioOption = list.find((x) => x.id === optId) ?? p?.cardio ?? list[0];
  const extra = prog[slot] ?? 0;
  const planned = Math.min(CARDIO_CAP[slot], opt.minutes + extra);
  const [log, setLog] = useState({ machine: '', minutes: '' as number | '', settings: '', whoop: '' as number | '', machineKcal: '' as number | '', hr: '' as number | '', diff: 0 });
  // last time's settings for this workout pre-fill the log (never auto-saved)
  const lastSame = useLiveQuery(async () => (await db.sessions.where('kind').equals('cardio').toArray()).filter((x) => x.status === 'done' && x.cardio?.option === opt.id).sort((a, b) => b.date.localeCompare(a.date))[0], [opt.id]);
  useEffect(() => { setLog((l) => ({ ...l, machine: lastSame?.cardio?.machine || opt.machine, minutes: planned, settings: lastSame?.cardio?.settings || opt.settings })); }, [opt.id, planned, lastSame?.id]);
  if (!ctx || !p) return null;
  const weekMin = week.reduce((a, s) => a + (s.cardio?.minutes ?? 0), 0);
  const weekKcal = week.reduce((a, s) => a + (s.cardio?.whoopKcal ?? s.cardio?.machineKcal ?? 0), 0);
  const save = async () => {
    const s: Session = { date: d, kind: 'cardio', name: `Cardio: ${opt.name}`, category: 'cardio', status: 'done', relation: 'planned', exercises: [], finishedAt: Date.now(),
      cardio: { option: opt.id, machine: log.machine, minutes: +log.minutes || 0, settings: log.settings, whoopKcal: log.whoop === '' ? undefined : +log.whoop, machineKcal: log.machineKcal === '' ? undefined : +log.machineKcal, avgHr: log.hr === '' ? undefined : +log.hr, difficulty: log.diff || undefined, plannedMinutes: planned, goalKcal: opt.goalKcal } };
    await db.sessions.add(s);
    if (log.diff && log.diff <= 2) { await setKV('cardioProg', { ...prog, [slot]: Math.min(CARDIO_CAP[slot] - opt.minutes, extra + 3) }); toast('Felt easy - next week suggests +3 min or +1 level'); }
    else toast('Cardio saved');
    nav('/lift');
  };
  return (
    <div>
      <SubHeader title={slot === 'cardio1' ? 'Cardio 1: intervals' : 'Cardio 2: steady'} />
      <div className="pill-nav">{list.map((o) => <button key={o.id} className={`chip ${o.id === opt.id ? 'on' : ''}`} onClick={() => setOptId(o.id)}>{o.name}</button>)}</div>
      <div className="card accent">
        <h2>{opt.name}</h2>
        <div className="small mt">{opt.summary}</div>
        <div className="small muted mt">{opt.settings}</div>
        <div className="row mt" style={{ gap: 6 }}><span className="chip">{planned} min</span><span className="chip">goal ~{opt.goalKcal} kcal</span>{extra > 0 && <span className="chip good">+{extra} min (progression)</span>}</div>
        {extra > 0 && <div className="tiny muted mt">Last one felt easy: try {planned} min, or keep the time and go +1 level. Cap: {CARDIO_CAP[slot]} min.</div>}
      </div>
      {lastSame && <div className="small muted mb">Pre-filled with what you did last time ({lastSame.date.slice(5)}).</div>}
      <div className="card col">
        <h3>Log it</h3>
        <div className="grid2">
          <label className="field">Machine<input className="input" value={log.machine} onChange={(e) => setLog({ ...log, machine: e.target.value })} /></label>
          <label className="field">Minutes<NumInput value={log.minutes} onChange={(v) => setLog({ ...log, minutes: v })} /></label>
        </div>
        <label className="field">Settings used<input className="input" value={log.settings} onChange={(e) => setLog({ ...log, settings: e.target.value })} /></label>
        <div className="grid2">
          <label className="field">Calories burned (watch)<NumInput value={log.whoop} onChange={(v) => setLog({ ...log, whoop: v })} /></label>
          <label className="field">Avg heart rate<NumInput value={log.hr} onChange={(v) => setLog({ ...log, hr: v })} /></label>
        </div>
        <label className="field">Machine calories (optional; machine, tends to read high)<NumInput value={log.machineKcal} onChange={(v) => setLog({ ...log, machineKcal: v })} /></label>
        <div className="field">How hard was it?<Stepper value={log.diff} onChange={(v) => setLog({ ...log, diff: v })} labels={['Easy', 'Very hard']} /></div>
        <div className="small">Time: {+log.minutes || 0}/{planned} min</div><Bar value={+log.minutes || 0} goal={planned} color="var(--type-cardio)" />
        <div className="small">Calories: {+log.whoop || +log.machineKcal || 0}/{opt.goalKcal}</div><Bar value={+log.whoop || +log.machineKcal || 0} goal={opt.goalKcal} color="var(--type-cardio)" />
        <button className="btn primary block" onClick={save}>Save cardio</button>
        <div className="tiny muted">Calories are already built into your food targets. They are for information only and are never added back to your food goal.</div>
      </div>
      <div className="card small"><b>This week:</b> {week.length} session{week.length === 1 ? '' : 's'}, {weekMin} min, ~{weekKcal} kcal</div>
    </div>
  );
}

// ---------------- maxes ----------------
export function MaxesScreen() {
  const maxes = useLiveQuery(() => db.maxes.toArray(), []) ?? [];
  const hist = useLiveQuery(() => db.maxHistory.toArray(), []) ?? [];
  const sessions = useLiveQuery(() => db.sessions.toArray(), []) ?? [];
  const [edit, setEdit] = useState<string | null>(null);
  const [val, setVal] = useState<number | ''>('');
  const [goal, setGoal] = useState<number | ''>('');
  const [addOpen, setAddOpen] = useState(false);
  const today = useToday();
  const logged = allLoggedExercises(sessions).filter((e) => !maxes.some((m) => m.exId === e.exId));
  return (
    <div>
      <SubHeader title="Maxes" right={<button className="btn sm" onClick={() => setAddOpen(true)}><Icon name="plus" size={16} />Track</button>} />
      {maxes.map((m) => {
        const h = hist.filter((x) => x.exId === m.exId).sort((a, b) => a.date.localeCompare(b.date));
        const first = h[0]?.value ?? m.current;
        const predicted = bestE1rm(exerciseHistory(sessions, m.exId).slice(-3).flatMap((s) => s.sets));
        return (
          <div key={m.exId} className="card">
            <div className="card-h">
              <div><div className="b">{m.name}</div><div className="tiny muted">Set {fmtShort(m.date)}{predicted ? ` | predicted ${predicted}` : ''}</div></div>
              <div className="big-num num">{m.current}<span className="small muted"> lb</span></div>
            </div>
            {m.goal && <><div className="row between tiny muted"><span>{first}</span><span>Goal {m.goal}</span></div><Bar value={m.current - first} goal={Math.max(1, m.goal - first)} color="var(--good)" /></>}
            <div className="row mt" style={{ gap: 6 }}>
              <button className={`btn sm ${m.locked ? 'primary' : ''}`} onClick={() => db.maxes.put({ ...m, locked: !m.locked })}>{m.locked ? 'Locked (tested)' : 'Unlocked'}</button>
              <button className="btn sm" onClick={() => { setEdit(m.exId); setVal(m.current); setGoal(m.goal ?? ''); }}>Edit</button>
              <button className="btn sm ghost" onClick={() => nav(`/lift/history/${encodeURIComponent(m.exId)}`)}>History</button>
            </div>
            {h.length > 1 && <div className="mt"><LineChart data={h.map((x) => ({ x: x.date, y: x.value }))} height={110} /></div>}
          </div>
        );
      })}
      <Sheet open={!!edit} onClose={() => setEdit(null)} title="Edit max">
        <div className="col">
          <label className="field">Tested 1RM (lb)<NumInput value={val} onChange={setVal} /></label>
          <label className="field">Goal (lb)<NumInput value={goal} onChange={setGoal} /></label>
          <button className="btn primary" onClick={async () => { const m = await db.maxes.get(edit!); if (m) { if (val !== '' && val !== m.current) await db.maxHistory.add({ exId: m.exId, value: +val, date: today, source: 'tested' }); await db.maxes.put({ ...m, current: val === '' ? m.current : +val, date: val !== m.current ? today : m.date, goal: goal === '' ? undefined : +goal }); } setEdit(null); }}>Save</button>
          <button className="btn ghost danger" onClick={async () => { if (!confirm('Stop tracking this max? Its history is kept.')) return; await db.maxes.delete(edit!); setEdit(null); }}>Stop tracking</button>
        </div>
      </Sheet>
      <Sheet open={addOpen} onClose={() => setAddOpen(false)} title="Track a max">
        {logged.length === 0 && <Empty>Log an exercise first.</Empty>}
        <div className="list">{logged.map((e) => <button key={e.exId} className="li" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left' }} onClick={async () => {
          const est = bestE1rm(exerciseHistory(sessions, e.exId).flatMap((s) => s.sets));
          await db.maxes.put({ exId: e.exId, name: e.name, current: est, date: today, locked: false }); await db.maxHistory.add({ exId: e.exId, value: est, date: today, source: 'predicted' }); setAddOpen(false);
        }}><span className="grow">{e.name}</span><Icon name="plus" size={18} /></button>)}</div>
      </Sheet>
    </div>
  );
}

export function HistoryScreen() {
  const sessions = useLiveQuery(() => db.sessions.toArray(), []) ?? [];
  const prs = useLiveQuery(() => db.prs.orderBy('date').reverse().limit(30).toArray(), []) ?? [];
  const [tab, setTab] = useState<'ex' | 'sessions' | 'prs'>('ex');
  const ex = allLoggedExercises(sessions);
  const done = sessions.filter((s) => s.status === 'done').sort((a, b) => b.date.localeCompare(a.date));
  return (
    <div>
      <SubHeader title="History" />
      <Seg value={tab} onChange={setTab} options={[{ v: 'ex', label: 'Exercises' }, { v: 'sessions', label: 'Sessions' }, { v: 'prs', label: 'PRs' }]} />
      <div className="sp" />
      {tab === 'ex' && (ex.length ? <div className="card list">{ex.map((e) => <button key={e.exId} className="li" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left' }} onClick={() => nav(`/lift/history/${encodeURIComponent(e.exId)}`)}><span className="grow">{e.name}</span><Icon name="right" size={18} /></button>)}</div> : <Empty>Nothing logged yet.</Empty>)}
      {tab === 'sessions' && (done.length ? done.map((s) => (
        <button key={s.id} className="card" style={{ width: '100%', textAlign: 'left', borderColor: s.kind === 'custom' ? 'rgba(179,140,255,0.5)' : undefined }} onClick={() => nav(`/lift/session/${s.id}`)}>
          <div className="row between"><span className="b">{s.name}</span><span className="tiny muted">{fmtShort(s.date)}</span></div>
          <div className="small muted ellip">{s.kind === 'cardio' ? `${s.cardio?.minutes} min` : s.exercises.map((e) => e.name).join(', ')}</div>
          <div className="row" style={{ gap: 6, marginTop: 4 }}>{s.kind === 'custom' && <span className="chip custom">Outside</span>}{s.relation === 'replaced' && <span className="chip custom">Replaced plan</span>}{s.aiReviewPending && <span className="chip warn">AI review pending</span>}</div>
        </button>)) : <Empty>No sessions yet.</Empty>)}
      {tab === 'prs' && (prs.length ? <div className="card list">{prs.map((p) => <div key={p.id} className="li"><Icon name="trophy" size={18} /><div className="grow"><div className="b small">{p.name}</div><div className="tiny muted">{p.kind === 'weight' ? 'Weight PR' : p.kind === 'rep' ? 'Rep PR' : 'Est. max PR'} | {fmtShort(p.date)}</div></div><span className="num b small">{p.w} x {p.r}</span></div>)}</div> : <Empty>No PRs yet. They show up as you beat your numbers.</Empty>)}
    </div>
  );
}

export function ExerciseHistoryScreen({ exId }: { exId: string }) {
  const sessions = useLiveQuery(() => db.sessions.toArray(), []) ?? [];
  const target = useLiveQuery(() => db.targets.get(exId), [exId]);
  const [ovOpen, setOvOpen] = useState(false);
  const [w, setW] = useState<number | ''>(''); const [r, setR] = useState('8+');
  const h = exerciseHistory(sessions, exId);
  const name = sessions.flatMap((s) => s.exercises).find((e) => e.exId === exId)?.name ?? findExercise(exId).name;
  return (
    <div>
      <SubHeader title={name} />
      {target && <div className="card accent"><div className="row between"><div><div className="small muted">Next time ({target.source})</div><div className="b">{target.weight} lb x {target.reps}</div><div className="tiny muted">{target.why}</div></div><button className="btn sm" onClick={() => { setW(target.weight); setR(target.reps); setOvOpen(true); }}>Override</button></div></div>}
      {!target && <button className="btn sm mb" onClick={() => setOvOpen(true)}>Set a target</button>}
      <div className="card"><div className="small muted mb">Estimated 1RM (Epley)</div><LineChart data={h.map((s) => ({ x: s.date, y: bestE1rm(s.sets) }))} /></div>
      <div className="card list">
        {[...h].reverse().map((s, i) => {
          const best = s.sets.reduce((a, b) => (e1rm(b.w, b.r) > e1rm(a.w, a.r) ? b : a));
          return <div key={i} className="li" style={{ alignItems: 'flex-start' }}><div className="grow"><div className="small b">{fmtShort(s.date)}</div><div className="small muted num">{s.sets.map((x) => `${x.w}x${x.r}`).join(', ')}</div></div><div className="tiny right muted">Best {best.w}x{best.r}<br />e1RM {bestE1rm(s.sets)}</div></div>;
        })}
        {!h.length && <Empty>No sets logged.</Empty>}
      </div>
      <Sheet open={ovOpen} onClose={() => setOvOpen(false)} title="Override next target">
        <div className="col">
          <div className="grid2"><label className="field">Weight (lb)<NumInput value={w} onChange={setW} /></label><label className="field">Reps<input className="input" value={r} onChange={(e) => setR(e.target.value)} /></label></div>
          <button className="btn primary" disabled={w === ''} onClick={async () => { await db.targets.put({ exId, weight: +w, reps: r, why: 'Set manually.', source: 'manual', updated: todayISO() }); setOvOpen(false); }}>Save</button>
        </div>
      </Sheet>
    </div>
  );
}

export function TemplatesScreen() {
  const templates = useLiveQuery(() => db.templates.toArray(), []) ?? [];
  const schoolDays = useLiveQuery(() => getSchoolDays(), []) ?? {};
  const [edit, setEdit] = useState<Template | null>(null);
  const [names, setNames] = useState<string[]>([]);
  const [newEx, setNewEx] = useState(''); const [newReps, setNewReps] = useState('2 x 8');
  useEffect(() => { exerciseNames().then(setNames); }, []);
  return (
    <div>
      <SubHeader title="Templates" right={<button className="btn sm" onClick={() => setEdit({ name: 'School day', kind: 'school', exercises: [] })}><Icon name="plus" size={16} />New</button>} />
      <p className="small muted">Save the coach's school lifts or your outside workouts once and reuse them. Sets can use percentages like "5 x 3 @ 75%".</p>
      {templates.length === 0 && <Empty>No templates yet. You can also save one from the Finish screen.</Empty>}
      {templates.map((t) => (
        <div key={t.id} className="card">
          <div className="row between"><div><div className="b">{t.name}</div><div className="tiny muted">{t.kind === 'school' ? 'School program' : 'Outside / custom'} | {t.exercises.length} exercises</div></div>
            <div className="row" style={{ gap: 4 }}><button className="icon-btn plain" onClick={() => setEdit(structuredClone(t))}><Icon name="edit" size={18} /></button><button className="icon-btn plain" onClick={() => { if (confirm(`Delete the template "${t.name}"?`)) db.templates.delete(t.id!); }}><Icon name="trash" size={18} /></button></div></div>
          <div className="small muted mt">{t.exercises.map((e) => `${e.name} ${e.reps}`).join(' | ')}</div>
          {t.kind === 'school' && <SchoolDaysPicker tplId={t.id!} days={schoolDays} />}
        </div>
      ))}
      <Sheet open={!!edit} onClose={() => setEdit(null)} title="Template">
        {edit && (
          <div className="col">
            <input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            <Seg value={edit.kind} onChange={(v) => setEdit({ ...edit, kind: v })} options={[{ v: 'school', label: 'School' }, { v: 'custom', label: 'Outside' }]} />
            <div className="list">{edit.exercises.map((e, i) => <div key={i} className="li"><div className="grow small"><b>{e.name}</b> <span className="muted">{e.reps}</span></div><button className="icon-btn plain" onClick={() => setEdit({ ...edit, exercises: edit.exercises.filter((_, j) => j !== i) })}><Icon name="x" size={18} /></button></div>)}</div>
            <input className="input" list="exnames" placeholder="Exercise" value={newEx} onChange={(e) => setNewEx(e.target.value)} />
            <datalist id="exnames">{names.map((n) => <option key={n} value={n} />)}</datalist>
            <input className="input" placeholder='Sets x reps, e.g. "5 x 3 @ 75%"' value={newReps} onChange={(e) => setNewReps(e.target.value)} />
            <button className="btn" disabled={!newEx || !parsePct(newReps)} onClick={async () => { const d = await ensureCustomExercise(newEx); const p = parsePct(newReps)!; setEdit({ ...edit, exercises: [...edit.exercises, { name: d.name, exId: d.id, sets: p.sets, reps: newReps }] }); setNewEx(''); }}>Add exercise</button>
            <button className="btn primary" onClick={async () => { await db.templates.put(edit); setEdit(null); toast('Template saved'); }}>Save template</button>
          </div>
        )}
      </Sheet>
    </div>
  );
}

export { addDays };

/** "Use on" weekday chips for a school template. A weekday has one template; tapping moves it here. */
const WEEK = [['Mon', 1], ['Tue', 2], ['Wed', 3], ['Thu', 4], ['Fri', 5], ['Sat', 6], ['Sun', 0]] as const;
function SchoolDaysPicker({ tplId, days }: { tplId: number; days: Record<string, number> }) {
  return (
    <div className="mt">
      <div className="tiny muted">Use on:</div>
      <div className="row wrap" style={{ gap: 6, marginTop: 4 }}>
        {WEEK.map(([label, n]) => <button key={n} className={`chip ${days[n] === tplId ? 'on' : ''}`} data-testid={`school-day-${n}-${tplId}`} onClick={() => setSchoolDay(n, days[n] === tplId ? null : tplId)}>{label}</button>)}
      </div>
    </div>
  );
}
