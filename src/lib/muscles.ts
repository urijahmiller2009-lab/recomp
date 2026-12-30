// Which muscles an exercise works (main and helping), and how lit up each one is in every body view.
import type { ExerciseDef, ExerciseLog, ISODate, Muscle, Session } from '../types';
import { findExercise, MUSCLE_TARGETS } from '../data/exercises';
import { daysBetween } from './dates';

/** Muscles with a shape on the body (full body and cardio have none). */
export const BODY_MUSCLES: Muscle[] = ['chest', 'upperChest', 'frontDelts', 'sideDelts', 'rearDelts', 'biceps', 'triceps', 'forearms', 'lats', 'upperBack', 'lowerBack', 'abs', 'obliques', 'glutes', 'abductors', 'adductors', 'quads', 'hams', 'calves'];
const onBody = (m: Muscle) => BODY_MUSCLES.includes(m);

/** First rule that fits names the usual helpers for that kind of movement. */
const RULES: [RegExp, Muscle[]][] = [
  [/stretch|foam-roll|pose|cat-cow|open-book|hip-90/, []],
  [/wrist|dead-hang/, []],
  [/ham-curl|nordic/, ['calves']],
  [/leg-extension|sissy|calf|hip-abduction|hip-adduction|lateral-walk|wall-sit/, []],
  [/upright-row/, ['frontDelts', 'biceps']],
  [/hammer-curl|curl$/, ['forearms']],
  [/tri-ext|pushdown|skull|cable-kickback|db-kickback/, []],
  [/close-grip-bench|bench-dip|seated-dip|diamond/, ['chest', 'frontDelts']],
  [/straight-arm|pullover/, ['upperBack', 'triceps']],
  [/pull-up$|chin-up|pulldown/, ['biceps', 'upperBack', 'rearDelts', 'forearms']],
  [/face-pull|rear-delt|reverse-fly|pull-apart/, ['upperBack', 'sideDelts']],
  [/lateral(-raise)?$|y-raise/, ['frontDelts', 'upperBack']],
  [/front-raise/, ['upperChest', 'sideDelts']],
  [/fly|pec-deck/, ['frontDelts']],
  [/shrug/, ['forearms']],
  [/ohp|shoulder-press|seated-(db|bb)-press|standing-db-press|arnold|kb-press|landmine-press|push-press|pike-push/, ['sideDelts', 'triceps', 'upperChest']],
  [/leg-press|squat|lunge|step-up|bulgarian|jump/, ['glutes', 'adductors', 'hams']],
  [/bench|press|push-up|dip/, ['triceps', 'frontDelts']],
  [/row/, ['biceps', 'rearDelts', 'forearms', 'lats', 'upperBack']],
  [/rdl|deadlift|good-morning|rack-pull|pull-through/, ['lowerBack', 'forearms', 'adductors']],
  [/hip-thrust|bridge/, ['hams', 'quads']],
  [/ghr|back-ext/, ['lowerBack']],
  [/ab-wheel|stir-the-pot/, ['obliques', 'lats']],
  [/crunch|sit-up|leg-raise|captain-chair|toes-to-bar|plank|v-up|hollow|dead-bug/, ['obliques']],
];
/** Listed after a bigger muscle, these help rather than lead. */
const SMALL = new Set<Muscle>(['triceps', 'biceps', 'forearms', 'frontDelts', 'rearDelts']);

export interface Roles { main: Muscle[]; help: Muscle[] }
export function roles(def: ExerciseDef): Roles {
  const own = def.muscles.filter(onBody);
  const main = own.filter((m, i) => i === 0 || !SMALL.has(m) || SMALL.has(own[0]) && own[0] !== 'frontDelts');
  const rule = RULES.find(([re]) => re.test(def.id))?.[1] ?? [];
  const all = def.muscles.includes('fullBody') ? BODY_MUSCLES : [];
  return { main, help: [...new Set([...own, ...rule, ...all])].filter((m) => !main.includes(m)) };
}
export const rolesOf = (e: Pick<ExerciseLog, 'exId' | 'name'>, custom: ExerciseDef[] = []): Roles => {
  const d = findExercise(e.exId, custom);
  return roles(d.muscles.length ? d : findExercise(e.name, custom));
};

/** 0 = gray, 1 = fully lit. */
export type Levels = Partial<Record<Muscle, number>>;
const MAIN = 1, HELP = 0.42;

export function exerciseLevels(r: Roles): Levels {
  return Object.fromEntries([...r.help.map((m) => [m, HELP]), ...r.main.map((m) => [m, MAIN])]);
}

/** A workout: planned muscles glow faintly and fill in with every set. `doneOnly` leaves out what wasn't trained. */
export function workoutLevels(ex: ExerciseLog[], custom: ExerciseDef[] = [], doneOnly = false): Levels {
  const sum: Partial<Record<Muscle, { plan: number; done: number; top: number }>> = {};
  for (const e of ex) {
    const r = rolesOf(e, custom), n = e.sets.length, d = e.sets.filter((x) => x.done).length;
    for (const [list, w] of [[r.main, MAIN], [r.help, HELP]] as const) for (const m of list) {
      const s = (sum[m] ??= { plan: 0, done: 0, top: 0 }); s.plan += n * w; s.done += d * w; if (n && (!doneOnly || d)) s.top = Math.max(s.top, w);
    }
  }
  const out: Levels = {};
  for (const [m, s] of Object.entries(sum) as [Muscle, { plan: number; done: number; top: number }][]) {
    if (!s.plan || (doneOnly && !s.done)) continue;
    const faint = 0.36 * s.top;
    out[m] = faint + (s.top - faint) * Math.min(1, s.done / s.plan);
  }
  return out;
}

export const targetOf = (m: Muscle) => MUSCLE_TARGETS.find((t) => t.key === m);
/** This week: full color at the weekly set goal. Muscles without a goal stop at half. */
export function weekLevels(sets: Partial<Record<Muscle, number>>): Levels {
  const out: Levels = {};
  for (const m of BODY_MUSCLES) { const n = sets[m] ?? 0, t = targetOf(m); if (n) out[m] = t ? 0.15 + 0.85 * Math.min(1, n / t.lo) : 0.5; }
  return out;
}

export type FreshState = 'worked' | 'recovering' | 'rested';
export interface Fresh { load: number; state: FreshState; last?: ISODate }
export const FRESH_LABEL: Record<FreshState, string> = { worked: 'Just worked', recovering: 'Recovering', rested: 'Rested' };
/** A simple estimate from logged sets and days: 6 main sets is a full load, and it fades out over 3 days. */
const FULL_LOAD_SETS = 6, FADE_DAYS = 3;
export function freshness(sessions: Session[], today: ISODate, custom: ExerciseDef[] = []): Record<string, Fresh> {
  const load: Levels = {}, last: Partial<Record<Muscle, ISODate>> = {};
  for (const s of sessions) {
    const ago = daysBetween(s.date, today);
    if (s.kind === 'cardio' || ago < 0) continue;
    for (const e of s.exercises) {
      const n = e.sets.filter((x) => x.done).length; if (!n) continue;
      const r = rolesOf(e, custom), fade = Math.max(0, 1 - ago / FADE_DAYS);
      for (const m of r.main) { load[m] = (load[m] ?? 0) + (n / FULL_LOAD_SETS) * fade; if (!last[m] || s.date > last[m]!) last[m] = s.date; }
      for (const m of r.help) load[m] = (load[m] ?? 0) + (n / FULL_LOAD_SETS) * fade * HELP;
    }
  }
  return Object.fromEntries(BODY_MUSCLES.map((m) => { const l = Math.min(1, load[m] ?? 0); return [m, { load: l, state: l >= 0.55 ? 'worked' : l >= 0.15 ? 'recovering' : 'rested', last: last[m] } as Fresh]; }));
}
