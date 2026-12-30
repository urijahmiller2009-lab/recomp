// Where the 3D body shows up: today's workout, one exercise, one muscle, and the weekly map.
import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { ExerciseDef, ExerciseLog, ISODate, Muscle, Session } from '../types';
import { EXERCISES, findExercise, MUSCLE_LABEL, SPLIT_PLANS } from '../data/exercises';
import { exerciseHistory, weeklyMuscleSets } from '../lib/analysis';
import { e1rm } from '../lib/progression';
import { daysBetween, fmtShort } from '../lib/dates';
import { nav } from '../lib/router';
import { BODY_MUSCLES, exerciseLevels, freshness, FRESH_LABEL, roles, targetOf, weekLevels, workoutLevels, type Fresh } from '../lib/muscles';
import { BOTH_SIDES, FRESH_RGB, freshColors, MuscleBody, MuscleChips, viewOf, workColors } from './MuscleBody';
import { Icon } from './Icon';
import { Seg, Sheet } from './ui';

export type BodyItem = { ex: string } | { m: Muscle };
const NONE: ExerciseDef[] = [];
const names = (ms: Muscle[]) => ms.map((m) => MUSCLE_LABEL[m].toLowerCase()).join(', ');
const ago = (d: ISODate | undefined, today: ISODate) => { if (!d) return 'Not trained yet'; const n = daysBetween(d, today); return n <= 0 ? 'Trained today' : n === 1 ? 'Trained yesterday' : `Trained ${n} days ago`; };
const setsText = (n: number, m: Muscle) => { const t = targetOf(m); return t ? `${n} of ${t.lo} sets` : `${n} set${n === 1 ? '' : 's'}`; };

/** Exercise or muscle details. Tapping through them keeps a way back. */
export function BodySheet({ items, onChange, today }: { items: BodyItem[]; onChange: (x: BodyItem[]) => void; today: ISODate }) {
  const item = items.at(-1), open = !!item;
  const sessions = useLiveQuery(async () => (open ? db.sessions.toArray() : []), [open]) ?? [];
  const custom = useLiveQuery(() => db.customExercises.toArray(), []) ?? NONE;
  const go = (x: BodyItem) => onChange([...items, x]);
  const title = !item ? '' : 'ex' in item ? findExercise(item.ex, custom).name : MUSCLE_LABEL[item.m];
  return (
    <Sheet open={open} onClose={() => onChange([])} title={<span className="row" style={{ gap: 4 }}>{items.length > 1 && <button className="icon-btn plain" aria-label="Back" onClick={() => onChange(items.slice(0, -1))}><Icon name="left" /></button>}{title}</span>}>
      {item && ('ex' in item ? <ExerciseView key={item.ex} def={findExercise(item.ex, custom)} sessions={sessions} onMuscle={(m) => go({ m })} onClose={() => onChange([])} />
        : <MuscleView key={item.m} m={item.m} sessions={sessions} custom={custom} today={today} onExercise={(ex) => go({ ex })} />)}
    </Sheet>
  );
}

function ExerciseView({ def, sessions, onMuscle, onClose }: { def: ExerciseDef; sessions: Session[]; onMuscle: (m: Muscle) => void; onClose: () => void }) {
  const r = roles(def), last = exerciseHistory(sessions, def.id).at(-1);
  const views = useMemo(() => [viewOf(r.main[0])], [def.id]);
  return (
    <div data-testid="exercise-view">
      <MuscleBody colors={workColors(exerciseLevels(r))} views={views} height={340} controls onPick={onMuscle} label={`Body with ${names(r.main) || 'no muscles'} lit up${r.help.length ? `, and ${names(r.help)} softly` : ''}`} />
      {r.main.length > 0 && <div className="mus-row"><span className="small muted">Main</span><div className="chips"><MuscleChips list={r.main} onPick={onMuscle} /></div></div>}
      {r.help.length > 0 && <div className="mus-row"><span className="small muted">Helping</span><div className="chips"><MuscleChips list={r.help} soft onPick={onMuscle} /></div></div>}
      {!r.main.length && !r.help.length && <div className="small muted">No muscles saved for this exercise.</div>}
      {def.howTo && <p className="small" style={{ lineHeight: 1.5 }}>{def.howTo}</p>}
      {last && <button className="row-item card-row" onClick={() => { onClose(); nav(`/lift/history/${encodeURIComponent(def.id)}`); }}><div className="grow"><div>Last time, {fmtShort(last.date)}</div><div className="sub num">{last.sets.map((x) => `${x.w} x ${x.r}`).join(', ')}</div></div><Icon name="right" size={18} /></button>}
    </div>
  );
}

function MuscleView({ m, sessions, custom, today, onExercise }: { m: Muscle; sessions: Session[]; custom: ExerciseDef[]; today: ISODate; onExercise: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const views = useMemo(() => [viewOf(m)], [m]);
  const d = useMemo(() => {
    const count = new Map<string, number>(), best: { id: string; name: string; w: number; r: number; e: number }[] = [];
    for (const s of sessions) if (s.status === 'done') for (const e of s.exercises) if (e.sets.some((x) => x.done)) count.set(e.exId, (count.get(e.exId) ?? 0) + 1);
    const mine = [...EXERCISES, ...custom].filter((e) => roles(e).main.includes(m));
    for (const e of mine) {
      if (!count.has(e.id)) continue;
      const top = exerciseHistory(sessions, e.id).flatMap((x) => x.sets).filter((x) => x.w > 0).sort((a, b) => e1rm(b.w, b.r) - e1rm(a.w, a.r))[0];
      if (top) best.push({ id: e.id, name: e.name, ...top, e: e1rm(top.w, top.r) });
    }
    const plan = new Set(Object.values(SPLIT_PLANS).flat().map((x) => x.exId));
    const rank = (e: ExerciseDef) => (count.get(e.id) ?? 0) * 10 + (plan.has(e.id) ? 5 : 0) + (roles(e).main[0] === m ? 1 : 0);
    return { list: mine.sort((a, b) => rank(b) - rank(a)), best: best.sort((a, b) => (count.get(b.id)! - count.get(a.id)!) || b.e - a.e).slice(0, 3), sets: weeklyMuscleSets(sessions, today, custom)[m] ?? 0, fresh: freshness(sessions, today, custom)[m] };
  }, [m, sessions, custom, today]);
  const list = all ? d.list : d.list.slice(0, 5);
  return (
    <div data-testid="muscle-view">
      <MuscleBody colors={workColors({ [m]: 1 })} views={views} height={260} controls label={`Body with ${names([m])} lit up`} />
      <div className="card eq wk-sum mt">
        <div><b className="num">{d.sets}</b><span>{targetOf(m) ? `of ${targetOf(m)!.lo}-${targetOf(m)!.hi} sets this week` : 'sets this week'}</span></div>
        <div><b style={{ color: `rgb(${FRESH_RGB[d.fresh.state]})` }}>{FRESH_LABEL[d.fresh.state]}</b><span>{ago(d.fresh.last, today)}</span></div>
      </div>
      {d.best.length > 0 && <section className="group"><div className="group-h"><span>Your best</span></div><div className="group-body">{d.best.map((b) => <button key={b.id} className="row-item" onClick={() => onExercise(b.id)}><div className="grow">{b.name}</div><b className="num">{b.w} x {b.r}</b></button>)}</div></section>}
      <section className="group"><div className="group-h"><span>Exercises</span></div>
        <div className="group-body">
          {list.map((e) => <button key={e.id} className="row-item" onClick={() => onExercise(e.id)}><div className="grow">{e.name}</div><Icon name="right" size={18} /></button>)}
          {!list.length && <div className="row-item static small muted">None in the library.</div>}
        </div>
        {!all && d.list.length > 5 && <button className="text-btn" onClick={() => setAll(true)}>Show all {d.list.length}</button>}
      </section>
    </div>
  );
}

/** Today's muscles, front and back. Faint = planned; they fill in as sets are checked off. */
export function WorkoutBody({ exercises, custom, onPick, done = false }: { exercises: ExerciseLog[]; custom: ExerciseDef[]; onPick?: (m: Muscle) => void; done?: boolean }) {
  const lv = workoutLevels(exercises, custom, done), hit = (Object.keys(lv) as Muscle[]).sort((a, b) => lv[b]! - lv[a]!);
  if (!hit.length) return null;
  return (
    <div className="card body-card" data-testid={done ? 'done-body' : 'today-body'}>
      <MuscleBody colors={workColors(lv)} views={BOTH_SIDES} height={230} onPick={onPick} label={`${done ? 'Muscles you worked' : "Muscles in today's workout"}, front and back: ${names(hit)}`} />
      <div className="small muted center">{done ? 'Brighter means more of the work got done.' : 'Fills in as you check off sets. Tap a muscle.'}</div>
    </div>
  );
}

/** Small picture on the exercise card. It fills in with the sets and opens the exercise view. */
export function ExerciseThumb({ e, def, onOpen }: { e: ExerciseLog; def: ExerciseDef; onOpen: () => void }) {
  const r = roles(def), views = useMemo(() => [viewOf(r.main[0], 0.92)], [def.id]);
  if (!r.main.length && !r.help.length) return null;
  return <button className="body-thumb" onClick={onOpen} aria-label={`Muscles for ${e.name}: ${names(r.main)}`}><MuscleBody fixed colors={workColors(workoutLevels([{ ...e, exId: def.id }], [def]))} views={views} height={84} label="" /></button>;
}

/** This week's sets or how rested each muscle is. */
export function MuscleMap({ sessions, today, date, custom, onPick }: { sessions: Session[]; today: ISODate; date: ISODate; custom: ExerciseDef[]; onPick: (m: Muscle) => void }) {
  const [tab, setTab] = useState<'week' | 'fresh'>('week');
  const sets = useMemo(() => weeklyMuscleSets(sessions, date, custom), [sessions, date, custom]);
  const fresh = useMemo(() => freshness(sessions, today, custom), [sessions, today, custom]);
  const week = tab === 'week';
  const order = [...BODY_MUSCLES].sort((a, b) => week ? Number(!!targetOf(b)) - Number(!!targetOf(a)) || (sets[b] ?? 0) - (sets[a] ?? 0) : fresh[b].load - fresh[a].load);
  return (
    <section className="group" data-testid="muscle-map">
      <div className="group-h"><span>Muscle map</span></div>
      <div className="card body-card">
        <Seg value={tab} onChange={setTab} options={[{ v: 'week', label: 'This week' }, { v: 'fresh', label: 'Freshness' }]} />
        <MuscleBody colors={week ? workColors(weekLevels(sets)) : freshColors(fresh)} views={BOTH_SIDES} height={300} onPick={onPick}
          label={week ? `Sets this week: ${BODY_MUSCLES.filter((m) => sets[m]).map((m) => `${MUSCLE_LABEL[m]} ${sets[m]}`).join(', ') || 'none yet'}` : `Freshness: ${BODY_MUSCLES.map((m) => `${MUSCLE_LABEL[m]} ${FRESH_LABEL[fresh[m].state].toLowerCase()}`).join(', ')}`} />
        {!week && <div className="fresh-key small">{(['worked', 'recovering', 'rested'] as Fresh['state'][]).map((k) => <span key={k}><i style={{ background: `rgb(${FRESH_RGB[k]})` }} />{FRESH_LABEL[k]}</span>)}</div>}
        <div className="small muted center">{week ? 'Full color means weekly set goal hit.' : 'An estimate from your logged sets over the last 3 days. It leaves out practice and cardio.'}</div>
        <details className="mus-list"><summary className="small">All muscles<Icon name="down" size={16} /></summary>
          {order.map((m) => <button key={m} className="row-item" onClick={() => onPick(m)}><div className="grow">{MUSCLE_LABEL[m]}</div><span className="small muted num">{week ? setsText(sets[m] ?? 0, m) : FRESH_LABEL[fresh[m].state]}</span></button>)}
        </details>
      </div>
    </section>
  );
}
