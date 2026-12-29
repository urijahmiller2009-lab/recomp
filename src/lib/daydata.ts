// Builds streak inputs and mini streaks from the schedule, diary and check-offs.
import { db, getKV } from '../db';
import type { ISODate, SuppItem, Meal } from '../types';
import { buildPlans, type Ctx } from './schedule';
import { dow } from './dates';

export const DEFAULT_SUPPS: SuppItem[] = [
  { id: 'adderall', name: 'Adderall', kind: 'med', when: 'daily', on: true },
  { id: 'protein', name: 'Protein powder', kind: 'supp', when: 'needProtein', on: true, note: 'Only on days you need it to reach your protein.' },
  { id: 'electrolytes', name: 'Electrolytes / sports drink', kind: 'supp', when: 'practiceCardio', on: true, note: 'Practice and cardio days.' },
  { id: 'vitd', name: 'Vitamin D3', kind: 'supp', when: 'optional', on: true, note: 'Ask your doctor before starting.' },
  { id: 'omega3', name: 'Omega-3 (fish oil)', kind: 'supp', when: 'optional', on: true, note: 'Ask your doctor before starting.' },
];
export async function suppItems(): Promise<SuppItem[]> { return getKV('supps', DEFAULT_SUPPS); }
/** What the Log check-off shows: every-day supplements that are switched on. Medicines are left out on purpose. */
export const dailySupps = (xs: SuppItem[]) => xs.filter((x) => x.kind === 'supp' && x.when === 'daily' && x.on);
export const BLOCKED_SUPPS = /pre-?workout|energy drink|fat burner|burner|caffeine pill|testosterone|test booster|sarm|ostarine|rad ?140|lgd|steroid|dmaa|ephedr|clenbuterol|yohimb/i;
export function suppWarning(name: string): string | null {
  if (BLOCKED_SUPPS.test(name)) return 'Not recommended: stimulants, testosterone boosters, SARMs and banned substances are unsafe for a high-school athlete and can break sports rules. Talk to your doctor.';
  if (/creatine/i.test(name)) return 'Check with your doctor and parents before taking creatine.';
  return null;
}
export const isPracticeOrCardio = (dowN: number, practice: boolean, cardio: boolean) => practice || cardio || dowN < 0;
export { dow };
