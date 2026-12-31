// The numbers behind the dashboard cards (Today, Muscles, Calendar). Pure, tested in dash.test.ts.
import type { CalEvent, ExerciseDef, ISODate, Muscle, Session } from '../types';
import { SPLIT_BASE } from '../data/exercises';
import { addDays, daysBetween, weekStart } from './dates';
import { freshness, rolesOf } from './muscles';
import type { DayPlan } from './schedule';
import { onePerDay, type WhoopDay } from './whoop';

// ---------------- your normal ----------------
export type Metric = 'hrv_ms' | 'resting_hr' | 'asleep_minutes' | 'sleep_performance_pct' | 'recovery_score';
export interface Normal { lo: number; hi: number; mean: number; sd: number }
/** Fewer days than this and there is no "normal" yet. */
export const NORMAL_MIN_DAYS = 7;
/** Your usual range: the average of the 30 days before `day`, plus and minus one standard deviation. */
export function normalOf(rows: WhoopDay[], key: Metric, day: ISODate): Normal | null {
  const from = addDays(day, -30);
  const xs = onePerDay(rows).filter((r) => r.day < day && r.day >= from).map((r) => r[key]).filter((v): v is number => v != null);
  if (xs.length < NORMAL_MIN_DAYS) return null;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length);
  return { mean, sd, lo: mean - sd, hi: mean + sd };
}
export type Place = 'in' | 'above' | 'below';
/** Compared the way it is shown, rounded, so "66, normal 66 to 82" never reads as below. */
export function placeOf(v: number, n: Normal): Place { const r = Math.round(v); return r > Math.round(n.hi) ? 'above' : r < Math.round(n.lo) ? 'below' : 'in'; }

/** Amber only when a number is off in the direction that matters: a high resting heart rate, or low anything else. */
export const toneOf = (key: Metric, place: Place): 'good' | 'warn' => (place === (key === 'resting_hr' ? 'above' : 'below') ? 'warn' : 'good');
/** The next game, tournament or trip that has not started yet. */
export function nextEvent(events: CalEvent[], today: ISODate): CalEvent | null {
  return events.filter((e) => e.start > today && (e.type === 'game' || e.type === 'tournament' || e.type === 'travel')).sort((a, b) => a.start.localeCompare(b.start))[0] ?? null;
}

/** The line at the top of Today. */
export function dayLine(row: WhoopDay | undefined, normal: Normal | null, today: ISODate): { lead: string; rest: string } | null {
  if (row?.recovery_score == null || row.day !== today) return null;
  const s = Math.round(row.recovery_score), d = normal ? s - Math.round(normal.mean) : null;
  const lead = s >= 67 ? 'Ready to push.' : s >= 34 ? 'A steady day.' : 'Take it easy.';
  const rest = d == null ? `Recovery is ${s}%.` : d === 0 ? 'Right at your normal.' : `${Math.abs(d)} point${Math.abs(d) === 1 ? '' : 's'} ${d > 0 ? 'above' : 'below'} your normal.`;
  return { lead, rest };
}

// ---------------- training ----------------
export const GROUPS: { id: string; label: string; muscles: Muscle[] }[] = [
  { id: 'chest', label: 'Chest', muscles: ['chest', 'upperChest'] },
  { id: 'back', label: 'Back', muscles: ['lats', 'upperBack', 'lowerBack'] },
  { id: 'shoulders', label: 'Shoulders', muscles: ['frontDelts', 'sideDelts', 'rearDelts'] },
  { id: 'arms', label: 'Arms', muscles: ['biceps', 'triceps', 'forearms'] },
  { id: 'core', label: 'Core', muscles: ['abs', 'obliques'] },
  { id: 'legs', label: 'Legs', muscles: ['quads', 'hams', 'glutes', 'calves', 'adductors', 'abductors'] },
];
/** 100 = fully rested. A group is only as rested as its most worked muscle. */
export function recovered(sessions: Session[], today: ISODate, custom: ExerciseDef[] = []): Record<string, number> {
  const f = freshness(sessions, today, custom);
  return Object.fromEntries(GROUPS.map((g) => [g.id, Math.round(100 * (1 - Math.max(...g.muscles.map((m) => f[m].load))))]));
}
const setsDone = (s: Session) => (s.kind === 'cardio' ? 0 : s.exercises.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0));

/** Sets per week for one group, oldest first, ending with this week. A set counts once, even if it hits two muscles of the group. */
export function groupWeeks(sessions: Session[], muscles: Muscle[], today: ISODate, custom: ExerciseDef[] = [], n = 8): { week: ISODate; sets: number }[] {
  const out = Array.from({ length: n }, (_, i) => ({ week: addDays(weekStart(today), -7 * (n - 1 - i)), sets: 0 }));
  for (const s of sessions) {
    const w = s.date <= today && s.kind !== 'cardio' ? out.find((x) => x.week === weekStart(s.date)) : undefined;
    if (w) for (const e of s.exercises) if (rolesOf(e, custom).main.some((m) => muscles.includes(m))) w.sets += e.sets.filter((x) => x.done).length;
  }
  return out;
}

export interface Load { days: { day: ISODate; sets: number }[]; week: number; usual: number | null; ratio: number | null; label: string }
/** Sets in the last 7 days against your average week in the 4 weeks before. Needs two weeks of history. */
export function trainingLoad(sessions: Session[], today: ISODate): Load {
  const by = new Map<ISODate, number>();
  for (const s of sessions) if (s.date <= today) by.set(s.date, (by.get(s.date) ?? 0) + setsDone(s));
  const sum = (from: number, to: number) => { let n = 0; for (let i = from; i <= to; i++) n += by.get(addDays(today, i)) ?? 0; return n; };
  const days = Array.from({ length: 14 }, (_, i) => { const day = addDays(today, i - 13); return { day, sets: by.get(day) ?? 0 }; });
  const first = [...by].filter(([, n]) => n > 0).map(([d]) => d).sort()[0];
  const back = first ? Math.min(28, daysBetween(first, today) - 6) : 0; // days of history before this week
  const usual = back >= 14 ? sum(-6 - back, -7) / (back / 7) : null, week = sum(-6, 0);
  const ratio = usual ? week / usual : null;
  const label = ratio == null ? 'Needs two weeks of lifting' : ratio < 0.8 ? 'Lighter than usual' : ratio <= 1.2 ? 'Steady' : ratio <= 1.5 ? 'Building' : 'Big jump';
  return { days, week, usual, ratio, label };
}

// ---------------- calendar ----------------
export function dayTitle(p: DayPlan): string {
  if (p.restDay) return 'Rest day';
  if ((p.slot === 'upper' || p.slot === 'lower') && p.splitDay) return SPLIT_BASE[p.splitDay].name;
  if (p.slot === 'school') return 'School lift';
  if (p.cardio) return `Cardio: ${p.cardio.name}`;
  if (p.events.length) return p.events[0].title;
  return p.practice ? 'Practice' : 'Rest day';
}
export const trains = (p: DayPlan) => (p.isLift || !!p.cardio) && !p.restDay;
export const isDone = (p: DayPlan) => p.status === 'done' || p.status === 'replaced';
/** One word that fits a calendar square. '' = nothing on. */
export function dayWord(p: DayPlan): string {
  if (!p.restDay) {
    if (p.slot === 'upper') return 'Upper';
    if (p.slot === 'lower') return 'Lower';
    if (p.slot === 'school') return 'School';
    if (p.cardio) return 'Cardio';
  }
  return p.events.length ? 'Event' : p.practice ? 'Practice' : '';
}
/** The planned workout is done, or anything else was logged that day. Same rule as the check mark on the calendar. */
export const worked = (p: DayPlan) => isDone(p) || p.sessions.some((s) => s.status === 'done');
/** Days with a workout done, and planned ones still to come. Days that went by without a workout are in neither. */
export function monthCount(plans: DayPlan[], month: string, today: ISODate): { done: number; left: number } {
  const xs = plans.filter((p) => p.date.startsWith(month));
  return { done: xs.filter((p) => worked(p) && (trains(p) || p.sessions.some((s) => s.status === 'done'))).length, left: xs.filter((p) => trains(p) && !worked(p) && p.date >= today).length };
}
