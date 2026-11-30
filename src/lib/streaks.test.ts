import { describe, it, expect } from 'vitest';
import { computeStreak, runStreak, type StreakDay } from './streaks';
import { addDays } from './dates';

const mk = (start: string, spec: string): StreakDay[] => spec.split('').map((c, i) => ({
  date: addDays(start, i), planDone: c === 'C' || c === 'p', proteinOk: c === 'C', protectedDay: c === 'P', hasData: c !== '.',
}));
const run = (spec: string) => { const days = mk('2026-12-01', spec); return computeStreak(days, days[days.length - 1].date); };

describe('streak rules', () => {
  it('counts plan done + protein 160+', () => { expect(run('CCC').current).toBe(3); });
  it('plan done without protein breaks it', () => { const r = run('CCpC'); expect(r.current).toBe(1); expect(r.marks['2026-12-03']).toBe('missed'); });
  it('protected days keep the streak without adding', () => { const r = run('CCPPC'); expect(r.current).toBe(3); expect(r.marks['2026-12-03']).toBe('protected'); });
  it('a missed day breaks the streak', () => { const r = run('CCxC'); expect(r.current).toBe(1); expect(r.longest).toBe(2); });
  it('today does not break the streak until it is over', () => { const r = run('CCx'); expect(r.current).toBe(2); expect(r.marks['2026-12-03']).toBe('pending'); });
  it('earns a freeze every 7 counted days and uses it on a miss', () => {
    const r = run('CCCCCCCxCC');
    expect(r.marks['2026-12-08']).toBe('freeze'); expect(r.current).toBe(9); expect(r.freezes).toBe(0);
  });
  it('caps freezes at 2', () => { const r = run('C'.repeat(28) + 'xxxC'); expect(r.marks[addDays('2026-12-01', 28)]).toBe('freeze'); expect(r.marks[addDays('2026-12-01', 30)]).toBe('missed'); expect(r.current).toBe(1); });
  it('records milestones', () => { expect(run('C'.repeat(7)).milestones.map((m) => m.n)).toEqual([3, 7]); });
  it('days before any data are ignored', () => { const r = run('..CC'); expect(r.current).toBe(2); expect(r.marks['2026-12-01']).toBe('none'); });
  it('mini streak skips rest days and today', () => {
    const d = ['a', 'b', 'c', 'd'];
    expect(runStreak(d, (x) => x !== 'b' && x !== 'd', (x) => x === 'b').current).toBe(2);
  });
});
