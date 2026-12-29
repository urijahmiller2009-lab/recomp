import { describe, expect, it } from 'vitest';
import { dayToShow, fmtSleep, onePerDay, recoveryColor, trend, type WhoopDay } from './whoop';

const row = (day: string, cycle_id: number, recovery_score: number | null, p: Partial<WhoopDay> = {}): WhoopDay =>
  ({ day, cycle_id, recovery_score, resting_hr: 70, hrv_ms: 35, strain: 8, calories_burned: 2400, asleep_minutes: 450, sleep_performance_pct: 80, in_progress: false, ...p });

describe('whoop', () => {
  it('uses the highest cycle_id when a day has two rows, whatever the order', () => {
    const a = row('2026-12-12', 100, 64), b = row('2026-12-12', 200, 30);
    expect(onePerDay([a, b])).toEqual([b]);
    expect(onePerDay([b, a])).toEqual([b]);
    expect(onePerDay([row('2026-12-12', -300, 1), row('2026-12-12', -200, 2)])[0].recovery_score).toBe(2);
  });
  it('shows today when it has a recovery score', () => {
    expect(dayToShow([row('2026-12-27', 1, 57), row('2026-12-28', 2, 68)], '2026-12-28')?.day).toBe('2026-12-28');
  });
  it('falls back to the latest scored day when today is missing or unscored', () => {
    expect(dayToShow([row('2026-12-26', 1, 47), row('2026-12-27', 2, 57)], '2026-12-28')?.day).toBe('2026-12-27');
    expect(dayToShow([row('2026-12-27', 2, 57), row('2026-12-28', 3, null)], '2026-12-28')?.day).toBe('2026-12-27');
    expect(dayToShow([row('2026-12-28', 3, 0)], '2026-12-28')?.recovery_score).toBe(0);
    expect(dayToShow([], '2026-12-28')).toBeUndefined();
  });
  it('trend covers 14 days ending today and keeps gaps', () => {
    const t = trend([row('2026-12-14', 1, 35), row('2026-12-15', 2, 63), row('2026-12-28', 3, 68)], '2026-12-28');
    expect(t).toHaveLength(14);
    expect([t[0].day, t[13].day]).toEqual(['2026-12-15', '2026-12-28']);
    expect(t.filter((x) => x.row)).toHaveLength(2);
  });
  it('recovery colors: green 67+, yellow 34-66, red 0-33', () => {
    expect([100, 67].map(recoveryColor)).toEqual(['var(--good)', 'var(--good)']);
    expect([66, 34].map(recoveryColor)).toEqual(['var(--warn)', 'var(--warn)']);
    expect([33, 0].map(recoveryColor)).toEqual(['var(--bad)', 'var(--bad)']);
  });
  it('sleep as hours and minutes', () => {
    expect([476, 480, 59.6, null].map(fmtSleep)).toEqual(['7h 56m', '8h 0m', '1h 0m', '--']);
  });
});
