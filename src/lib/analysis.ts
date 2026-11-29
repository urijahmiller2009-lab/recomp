import type { Session, Muscle, ISODate, WeighIn, Measurement, PR, ExerciseDef } from '../types';
import { findExercise } from '../data/exercises';
import { bestE1rm, type SessionLite } from './progression';
import { addDays, weekStart, weekDates } from './dates';
import { weeklyRate, rollingAvg } from './macros';

export function exerciseHistory(sessions: Session[], exId: string): SessionLite[] {
  return sessions
    .filter((s) => s.status === 'done')
    .sort((a, b) => a.date.localeCompare(b.date) || (a.finishedAt ?? 0) - (b.finishedAt ?? 0))
    .map((s) => ({ date: s.date, sets: s.exercises.filter((e) => e.exId === exId).flatMap((e) => e.sets.filter((x) => x.done && x.r > 0).map((x) => ({ w: x.w, r: x.r }))) }))
    .filter((s) => s.sets.length);
}

export function allLoggedExercises(sessions: Session[]): { exId: string; name: string }[] {
  const m = new Map<string, string>();
  for (const s of sessions) for (const e of s.exercises) if (e.sets.some((x) => x.done)) m.set(e.exId, e.name);
  return [...m].map(([exId, name]) => ({ exId, name })).sort((a, b) => a.name.localeCompare(b.name));
}

export function weeklyMuscleSets(sessions: Session[], date: ISODate, custom: ExerciseDef[] = []): Partial<Record<Muscle, number>> {
  const days = new Set(weekDates(date));
  const out: Partial<Record<Muscle, number>> = {};
  for (const s of sessions) {
    if (!days.has(s.date) || s.kind === 'cardio') continue;
    for (const e of s.exercises) {
      const n = e.sets.filter((x) => x.done).length;
      if (!n) continue;
      for (const m of findExercise(e.exId, custom).muscles.length ? findExercise(e.exId, custom).muscles : findExercise(e.name, custom).muscles) out[m] = (out[m] ?? 0) + n;
    }
  }
  return out;
}

/** Guardrail: losing > 0.75 lb/week, or key lifts stalled/dropped 2 weeks in a row. */
export function guardrailStatus(weighIns: WeighIn[], sessions: Session[], today: ISODate): { active: boolean; reason: string } {
  const rate = weeklyRate(weighIns, today, 1);
  if (rate != null && rate < -0.75) return { active: true, reason: `7-day average dropping ${Math.abs(rate).toFixed(2)} lb/week (limit 0.75).` };
  const key = ['bench', 'back-squat', 'power-clean'];
  const splitIds = new Set(sessions.filter((s) => s.kind === 'split').flatMap((s) => s.exercises.map((e) => e.exId)));
  const ids = [...key, ...splitIds];
  const ws = [0, 1, 2].map((i) => weekStart(addDays(today, -7 * i)));
  let stalled = 0, measured = 0;
  for (const id of ids) {
    const best = ws.map((w) => {
      const days = new Set(weekDates(w));
      const sets = sessions.filter((s) => s.status === 'done' && days.has(s.date)).flatMap((s) => s.exercises.filter((e) => e.exId === id).flatMap((e) => e.sets.filter((x) => x.done)));
      return sets.length ? bestE1rm(sets) : null;
    });
    if (best.some((b) => b == null)) continue;
    measured++;
    const [w0, w1, w2] = best as number[];
    if (w0 <= w1 && w1 <= w2) stalled++;
  }
  if (measured >= 3 && stalled / measured > 0.5) return { active: true, reason: `Most lifts stalled or dropped 2 weeks in a row (${stalled}/${measured}).` };
  return { active: false, reason: '' };
}

function slope(points: { x: number; y: number }[]): number | null {
  if (points.length < 2) return null;
  const n = points.length, mx = points.reduce((a, p) => a + p.x, 0) / n, my = points.reduce((a, p) => a + p.y, 0) / n;
  const num = points.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0), den = points.reduce((a, p) => a + (p.x - mx) ** 2, 0);
  return den ? num / den : null;
}
const dayNum = (d: ISODate) => new Date(d + 'T12:00:00').getTime() / 86400000;

export interface ScorePart { key: string; label: string; value: string; arrow: 'up' | 'down' | 'flat'; good: boolean | null; points: number; explain: string }

export function physiqueScore(meas: Measurement[], proteinStreak: number, prs: PR[], today: ISODate): { score: number | null; parts: ScorePart[] } {
  const recent = meas.filter((m) => m.date >= addDays(today, -42));
  const waistPts = recent.filter((m) => m.waist).map((m) => ({ x: dayNum(m.date) / 7, y: m.waist! }));
  const ratioPts = recent.filter((m) => m.waist && m.shoulders).map((m) => ({ x: dayNum(m.date) / 7, y: m.shoulders! / m.waist! }));
  const ws = slope(waistPts), rs = slope(ratioPts);
  const lin = (v: number, bad: number, good: number) => Math.max(0, Math.min(25, ((v - bad) / (good - bad)) * 25));
  const prMonth = prs.filter((p) => p.date >= addDays(today, -30)).length;
  const parts: ScorePart[] = [
    { key: 'waist', label: 'Waist trend', value: ws == null ? 'Need 2+ weeks' : `${ws > 0 ? '+' : ''}${ws.toFixed(2)} in/wk`, arrow: ws == null ? 'flat' : ws < -0.02 ? 'down' : ws > 0.02 ? 'up' : 'flat', good: ws == null ? null : ws <= 0, points: ws == null ? 12.5 : lin(-ws, -0.15, 0.15), explain: 'Slope of your waist measurements over the last 6 weeks. -0.15 in/week or better = 25 pts, +0.15 = 0.' },
    { key: 'ratio', label: 'Shoulder : waist', value: rs == null ? 'Need 2+ weeks' : `${rs >= 0 ? '+' : ''}${rs.toFixed(3)}/wk`, arrow: rs == null ? 'flat' : rs > 0.002 ? 'up' : rs < -0.002 ? 'down' : 'flat', good: rs == null ? null : rs >= 0, points: rs == null ? 12.5 : lin(rs, -0.01, 0.01), explain: 'Slope of shoulders / waist. +0.01 per week or better = 25 pts, -0.01 = 0.' },
    { key: 'protein', label: 'Protein streak', value: `${proteinStreak} day${proteinStreak === 1 ? '' : 's'}`, arrow: proteinStreak >= 3 ? 'up' : 'flat', good: proteinStreak >= 3, points: Math.min(14, proteinStreak) / 14 * 25, explain: 'Days in a row at 160 g protein or more. 14+ days = 25 pts.' },
    { key: 'prs', label: 'PRs this month', value: `${prMonth}`, arrow: prMonth > 0 ? 'up' : 'flat', good: prMonth > 0, points: Math.min(8, prMonth) / 8 * 25, explain: 'Rep, weight or estimated-max PRs in the last 30 days. 8+ = 25 pts.' },
  ];
  const hasAny = waistPts.length + proteinStreak + prMonth > 0;
  return { score: hasAny ? Math.round(parts.reduce((a, p) => a + p.points, 0)) : null, parts };
}

export function weightSummary(weighIns: WeighIn[], today: ISODate) {
  return { avg: rollingAvg(weighIns, today), prev: rollingAvg(weighIns, addDays(today, -7)), rate: weeklyRate(weighIns, today, 1) };
}
