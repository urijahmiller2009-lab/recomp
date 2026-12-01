// Body composition math (pure, unit-tested). Lean = weight x (1 - BF%), fat = weight x BF%,
// resting metabolism by Katch-McArdle: 370 + 21.6 x lean mass (kg) - the formula Bod Pod-style reports use.
import type { Measurement, WeighIn } from '../types';

export interface Test { date: string; weight?: number; bf?: number; lean?: number; fat?: number; rmr?: number; waist?: number; source?: string }

/** Weight for a test: same day, else the closest weigh-in within 7 days. */
export function weightNear(weighIns: WeighIn[], date: string): number | undefined {
  const same = weighIns.find((w) => w.date === date); if (same) return same.lb;
  let best: WeighIn | undefined, gap = 8;
  for (const w of weighIns) { const g = Math.abs((Date.parse(w.date) - Date.parse(date)) / 864e5); if (g < gap) { gap = g; best = w; } }
  return best?.lb;
}
export function bodyComp(meas: Measurement[], weighIns: WeighIn[]): Test[] {
  return meas.filter((m) => m.bodyFatPct != null || m.waist != null).sort((a, b) => a.date.localeCompare(b.date)).map((m) => {
    const weight = weightNear(weighIns, m.date);
    const bf = m.bodyFatPct;
    const lean = weight != null && bf != null ? weight * (1 - bf / 100) : undefined;
    const fat = weight != null && bf != null ? weight * (bf / 100) : undefined;
    const rmr = lean != null ? Math.round(370 + 21.6 * (lean / 2.20462)) : undefined;
    return { date: m.date, weight, bf, lean, fat, rmr, waist: m.waist, source: m.bfSource };
  });
}
