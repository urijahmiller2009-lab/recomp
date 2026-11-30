// One place that maps meaning -> design token. Screens never hard-code colors.
import type { DayPlan } from './schedule';
export const C = {
  protein: 'var(--protein)', carbs: 'var(--carbs)', fat: 'var(--fat)', water: 'var(--water)', accent: 'var(--accent)',
  good: 'var(--good)', warn: 'var(--warn)', bad: 'var(--bad)', gold: 'var(--gold)', muted: 'var(--muted)', text: 'var(--text)', track: 'var(--track)',
  split: 'var(--type-split)', school: 'var(--type-school)', cardio: 'var(--type-cardio)', rest: 'var(--type-rest)', event: 'var(--type-event)',
} as const;
export type DayType = 'split' | 'school' | 'cardio' | 'rest' | 'event';
export function dayType(p: DayPlan): DayType {
  if (p.events.some((e) => e.type === 'game' || e.type === 'tournament' || e.type === 'travel' || e.type === 'sick')) return 'event';
  if (p.restDay) return 'rest';
  if (p.slot === 'upper' || p.slot === 'lower') return 'split';
  if (p.slot === 'school') return 'school';
  if (p.cardio) return 'cardio';
  return 'rest';
}
export const dayTypeColor = (p: DayPlan) => C[dayType(p)];
export const DAY_TYPE_LEGEND: [string, string][] = [[C.split, 'Split lift'], [C.school, 'School lift'], [C.cardio, 'Cardio'], [C.rest, 'Rest'], [C.event, 'Event / game']];
/** good / warn / bad from a value vs goal (done at 100%, close from 60%). */
export function statusOf(v: number, goal: number): 'good' | 'warn' | 'bad' { const k = goal > 0 ? v / goal : 0; return k >= 1 ? 'good' : k >= 0.6 ? 'warn' : 'bad'; }
