import type { WeekSchedule, CalEvent } from '../types';

const preLift = 'Eat a snack before the lift (yogurt, granola bar, fruit).';
const between = 'Between lift and practice: something quick (chocolate milk, banana, PB&J).';

export const DEFAULT_SCHEDULE: WeekSchedule = {
  1: { slot: 'school', practice: true, practiceNote: 'Lacrosse practice right after the lift', tier: 'practice', label: 'School lift + practice', reminders: [preLift, between] },
  2: { slot: 'upper', practice: true, practiceNote: 'Travel team practice 6:30 pm', tier: 'practice', label: 'Upper split at Crunch + travel practice', reminders: ['Lift after school, done by ~5:00 pm.', 'Carb-heavy snack between lifting and practice (bagel, banana, pretzels, chocolate milk).'] },
  3: { slot: 'school', practice: false, tier: 'base', label: 'School lift', reminders: [preLift], optional: 'Optional: 10 min easy bike after.' },
  4: { slot: 'school', practice: true, practiceNote: 'Team practice right after the lift', tier: 'practice', label: 'School lift + practice', reminders: [preLift, between] },
  5: { slot: 'cardio1', practice: false, tier: 'base', label: 'Cardio 1: intervals at Crunch', reminders: [] },
  6: { slot: 'lower', practice: false, tier: 'base', label: 'Lower split at Crunch', reminders: [] },
  0: { slot: 'cardio2', practice: false, tier: 'base', label: 'Cardio 2: steady at Crunch', reminders: [] },
};

export const PRELOADED_EVENTS: CalEvent[] = [
  { type: 'travel', title: 'College visit (Ursinus)', start: '2026-12-04', end: '2026-12-06', note: 'Walking counts as cardio.' },
  { type: 'tournament', title: 'Tournament', start: '2026-12-12', end: '2026-12-13', note: 'Games count as cardio.' },
];

export const EVENT_LABEL: Record<CalEvent['type'], string> = {
  travel: 'College visit / Travel', tournament: 'Tournament', game: 'Game', sushi: 'Sushi dinner', sick: 'Sick / Skip',
};
