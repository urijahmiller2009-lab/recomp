import { db, getKV, setKV } from '../db';
import type { Session, ExerciseLog, Readiness, Settings, Target, ISODate, ExerciseDef, SetLog, Template } from '../types';
import { EX_BY_ID, findExercise, splitPlan, SPLIT_BASE, blockOf } from '../data/exercises';
import { parsePct, pctWeight, nextTarget, defaultStep, comebackActive, comebackWeight, detectPR, bestE1rm, e1rm, suggestLighterWeek, type NextTarget } from './progression';
import { exerciseHistory } from './analysis';
import { type Ctx, weekIndex } from './schedule';
import { today as todayISO, dow } from './dates';

export async function customExercises(): Promise<ExerciseDef[]> { return db.customExercises.toArray(); }
export async function getSubs(): Promise<Record<string, string>> { return getKV('subs', {}); }
export async function setSub(planned: string, sub: string | null) { const s = await getSubs(); if (sub) s[planned] = sub; else delete s[planned]; await setKV('subs', s); }

export function stepFor(exId: string, settings: Settings, custom: ExerciseDef[] = []) {
  return defaultStep(findExercise(exId, custom), settings.weightSteps);
}

export function readinessAdvice(r?: Readiness): { level: 'low' | 'caution' | 'ok'; lines: string[] } {
  if (!r) return { level: 'ok', lines: [] };
  const lines: string[] = [];
  let level: 'low' | 'caution' | 'ok' = 'ok';
  const sleep = r.sleep;
  if (sleep != null && sleep < 6) { level = 'low'; lines.push(`Only ${sleep} h of sleep.`); }
  if ((r.soreness ?? 0) >= 4) { level = 'low'; lines.push('Very sore.'); }
  if (r.energy != null && r.energy <= 2) { level = level === 'ok' ? 'caution' : level; lines.push('Low energy.'); }
  if (r.pain) lines.push('You reported pain: skip anything that hurts and check with your athletic trainer before training through it.');
  if (level === 'low') lines.push('Suggestion: do the lighter version (1 set each, stop 2-3 reps short) or take a rest day.');
  return { level, lines };
}

/** Build a split session from the plan (+ add-ons), applying stored substitutes. */
export async function buildSplitSession(ctx: Ctx, date: ISODate, splitDay: 1 | 2 | 3 | 4, readiness: Readiness | undefined, lighter: boolean): Promise<Session> {
  const subs = await getSubs();
  const plan = splitPlan(splitDay, { block: blockOf(weekIndex(ctx, date)), ankleSafe: !!ctx.settings.ankleSafe });
  const custom = await customExercises();
  const exercises: ExerciseLog[] = plan.map((p) => {
    const actual = subs[p.exId] ?? p.exId;
    const def = findExercise(actual, custom);
    const n = lighter ? 1 : p.sets;
    const name = actual === p.exId && p.name ? p.name : def.name;
    return { exId: def.id, name, plannedExId: p.exId, reps: p.reps, note: p.note, addon: p.addon, ankle: p.ankle, sets: Array.from({ length: n }, () => ({ w: 0, r: 0, done: false })) };
  });
  await prefillWeights(exercises, ctx.settings, date);
  return { date, kind: 'split', splitDay, name: SPLIT_BASE[splitDay].title, category: splitDay % 2 ? 'upper' : 'lower', status: 'in-progress', relation: 'planned', exercises, readiness, startedAt: Date.now(), lighter };
}

/** Fill each set's weight with the next-time target (or last weight). */
export async function prefillWeights(exs: ExerciseLog[], settings: Settings, date: ISODate) {
  const targets = await db.targets.toArray();
  const tmap = Object.fromEntries(targets.map((t) => [t.exId, t]));
  const sessions = (await db.sessions.toArray()).filter((s) => s.status === 'done');
  const liftDates = sessions.filter((s) => s.kind !== 'cardio').map((s) => s.date);
  const comeback = comebackActive(liftDates, date);
  for (const e of exs) {
    const t = tmap[e.exId];
    let w: number | undefined = t?.weight;
    if (w == null) {
      const h = exerciseHistory(sessions, e.exId);
      const last = h[h.length - 1];
      w = last ? Math.max(...last.sets.map((s) => s.w)) : undefined;
    }
    if (w != null && comeback) w = comebackWeight(w, stepFor(e.exId, settings));
    if (w != null) e.sets.forEach((s) => { if (!s.w) s.w = w!; });
  }
}

export function prevSetsFor(sessions: Session[], exId: string, excludeId?: number): SetLog[] {
  return sessions.filter((s) => s.id !== excludeId && s.status === 'done').flatMap((s) => s.exercises.filter((e) => e.exId === exId).flatMap((e) => e.sets.filter((x) => x.done)));
}

export function lastSessionSets(sessions: Session[], exId: string, excludeId?: number): SetLog[] | null {
  const xs = sessions.filter((s) => s.id !== excludeId && s.status === 'done' && s.exercises.some((e) => e.exId === exId && e.sets.some((x) => x.done)))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.finishedAt ?? 0) - (a.finishedAt ?? 0));
  if (!xs.length) return null;
  return xs[0].exercises.filter((e) => e.exId === exId).flatMap((e) => e.sets.filter((x) => x.done));
}

export interface FinishResult { targets: (Target & { name: string; kind: NextTarget['kind'] })[]; maxPrompts: { exId: string; name: string; predicted: number; current: number; locked: boolean }[]; prs: number; lighterWeek: boolean }

export async function finishSession(s: Session, aiReady: boolean): Promise<FinishResult> {
  s.status = 'done'; s.finishedAt = Date.now(); s.aiReviewPending = aiReady ? false : true;
  // PRs
  const all = await db.sessions.toArray();
  let prs = 0;
  for (const e of s.exercises) {
    const prev = prevSetsFor(all, e.exId, s.id);
    const seen = [...prev];
    for (const set of e.sets) {
      if (!set.done || set.r <= 0) { set.pr = null; continue; }
      const kind = detectPR(seen, set);
      set.pr = kind;
      if (prev.length) seen.push(set); // a second set that only matches the first is not another PR
      if (kind) { prs++; await db.prs.add({ exId: e.exId, name: e.name, date: s.date, kind, w: set.w, r: set.r, e1rm: e1rm(set.w, set.r) }); }
    }
  }
  if (s.id) await db.sessions.put(s); else s.id = await db.sessions.add(s);
  const settings = (await db.settings.get('main'))!;
  const custom = await customExercises();
  const sessions = await db.sessions.toArray();
  const out: FinishResult['targets'] = [];
  const kinds: NextTarget['kind'][] = [];
  for (const e of s.exercises) {
    if (!e.sets.some((x) => x.done)) continue;
    const step = stepFor(e.exId, settings, custom);
    const t = nextTarget(exerciseHistory(sessions, e.exId).slice(-6), step);
    if (!t) continue;
    kinds.push(t.kind);
    const rec: Target = { exId: e.exId, weight: t.weight, reps: t.reps, why: t.why, source: 'rule', updated: s.date, aiPending: !aiReady };
    await db.targets.put(rec);
    out.push({ ...rec, name: e.name, kind: t.kind });
  }
  // maxes
  const maxes = await db.maxes.toArray();
  const maxPrompts: FinishResult['maxPrompts'] = [];
  for (const m of maxes) {
    const sets = s.exercises.filter((e) => e.exId === m.exId).flatMap((e) => e.sets.filter((x) => x.done));
    if (!sets.length) continue;
    const best = bestE1rm(sets);
    await db.maxHistory.add({ exId: m.exId, value: best, date: s.date, source: 'predicted' });
    if (best > m.current) maxPrompts.push({ exId: m.exId, name: m.name, predicted: best, current: m.current, locked: m.locked });
  }
  return { targets: out, maxPrompts, prs, lighterWeek: suggestLighterWeek(kinds) };
}

export function emptyExercise(name: string, custom: ExerciseDef[] = [], sets = 2): ExerciseLog {
  const def = findExercise(name, custom);
  return { exId: def.id, name: def.name, sets: Array.from({ length: sets }, () => ({ w: 0, r: 0, done: false })) };
}

/** Save an unknown exercise name as a custom exercise so it autocompletes later. */
export async function ensureCustomExercise(name: string) {
  const def = findExercise(name, await customExercises());
  if (!EX_BY_ID[def.id] && !(await db.customExercises.get(def.id))) await db.customExercises.put({ ...def, custom: true } as any);
  return def;
}

export async function exerciseNames(): Promise<string[]> {
  const custom = await customExercises();
  const logged = (await db.sessions.toArray()).flatMap((s) => s.exercises.map((e) => e.name));
  return [...new Set([...logged, ...custom.map((c) => c.name), ...Object.values(EX_BY_ID).map((e) => e.name)])].sort();
}

export async function fromTemplate(t: Template, lighter = false, date?: ISODate): Promise<ExerciseLog[]> {
  const custom = await db.customExercises.toArray();
  const maxes = await db.maxes.toArray();
  const out = t.exercises.map((x) => {
    const pct = parsePct(x.reps);
    const e = emptyExercise(x.name, custom, lighter ? 1 : pct?.sets ?? x.sets);
    e.exId = x.exId || e.exId; e.group = x.group; e.reps = pct ? `${pct.reps}` : x.reps;
    if (pct) { e.pctNote = x.reps; const m = maxes.find((mm) => mm.exId === e.exId); e.sets.forEach((s) => { s.r = pct.reps; if (pct.pct && m) s.w = pctWeight(m.current, pct.pct); }); }
    return e;
  });
  const settings = (await db.settings.get('main'))!;
  await prefillWeights(out.filter((e) => !e.pctNote), settings, date ?? todayISO());
  return out;
}

/** Which school template to use on which weekday (0 = Sunday ... 6 = Saturday). */
export type SchoolDays = Record<string, number>;
export const getSchoolDays = () => getKV<SchoolDays>('schoolTplByDow', {});
export async function setSchoolDay(dowN: number, templateId: number | null) {
  const m = await getSchoolDays();
  if (templateId == null) delete m[dowN]; else m[dowN] = templateId;
  await setKV('schoolTplByDow', m);
}
/** The school template for a date: the one assigned to that weekday; if no weekday is assigned yet, the default / newest school template. */
export async function defaultSchoolTemplate(date?: ISODate): Promise<Template | undefined> {
  const all = await db.templates.where('kind').equals('school').toArray();
  if (date) {
    const days = await getSchoolDays();
    // Once any weekday has its own lift, a weekday without one stays empty (never shows another day's lift).
    if (Object.keys(days).length) { const id = days[dow(date)]; return id != null ? all.find((x) => x.id === id) : undefined; }
  }
  const id = await getKV<number | null>('defaultSchoolTpl', null);
  return all.find((t) => t.id === id) ?? all[all.length - 1];
}

/** The prebuilt (unsaved) session for a date's lift slot. */
export async function buildDraft(ctx: Ctx, date: ISODate, slot: string, splitDay?: 1 | 2 | 3 | 4): Promise<Session | null> {
  if ((slot === 'upper' || slot === 'lower') && splitDay) return buildSplitSession(ctx, date, splitDay, undefined, false);
  if (slot === 'school') {
    const t = await defaultSchoolTemplate(date);
    return { date, kind: 'school', name: t?.name ?? 'School lift', status: 'in-progress', relation: 'planned', exercises: t ? await fromTemplate(t, false, date) : [], startedAt: Date.now() };
  }
  return null;
}
