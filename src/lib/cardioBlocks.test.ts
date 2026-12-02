import { describe, it, expect } from 'vitest';
import { cardioBlocks, fmtSec } from './cardioBlocks';
import { ALL_CARDIO } from '../data/cardio';

describe('cardio blocks', () => {
  it('elliptical intervals: warm-up, 10 rounds of hard + easy, cool-down', () => {
    const b = cardioBlocks(ALL_CARDIO.find((x) => x.id === 'c1d')!);
    expect(b.map((x) => [x.name, x.rounds, x.round.map((p) => p.label).join('+')])).toEqual([
      ['Easy', 1, 'Easy'], ['Hard intervals', 10, 'Hard+Easy'], ['Cool-down', 1, 'Cool-down']]);
    expect(b[1].totalSec).toBe(1200);
  });
  it('every plan keeps its full time', () => {
    for (const o of ALL_CARDIO) expect(cardioBlocks(o).reduce((a, b) => a + b.totalSec, 0)).toBe(o.phases.reduce((a, p) => a + p.sec, 0));
  });
  it('formats times', () => { expect([fmtSec(300), fmtSec(90), fmtSec(60), fmtSec(30)]).toEqual(['5 min', '1:30', '1 min', '30 s']); });
});
