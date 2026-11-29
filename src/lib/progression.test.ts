import { describe, it, expect } from 'vitest';
import { nextTarget, e1rm, parsePct, pctWeight, platesPerSide, validateAiWeight, comebackActive, roundTo, suggestLighterWeek, detectPR, repsDroppingTwice, defaultStep } from './progression';

const S = (date: string, ...sets: [number, number][]) => ({ date, sets: sets.map(([w, r]) => ({ w, r })) });

describe('double progression 7-10', () => {
  it('adds weight when both sets hit 10+', () => {
    const t = nextTarget([S('2026-12-01', [100, 10], [100, 11])], 5)!;
    expect(t.weight).toBe(105); expect(t.reps).toBe('7-8'); expect(t.kind).toBe('add');
  });
  it('uses +10 step for hack squat', () => {
    expect(nextTarget([S('d', [200, 10], [200, 10])], 10)!.weight).toBe(210);
  });
  it('keeps weight and adds a rep when inside 7-10', () => {
    const t = nextTarget([S('d', [150, 8], [150, 7])], 5)!;
    expect(t.weight).toBe(150); expect(t.reps).toBe('8+'); expect(t.kind).toBe('reps');
  });
  it('one set at 10 but other at 9 is still a rep target', () => {
    const t = nextTarget([S('d', [150, 10], [150, 9])], 5)!;
    expect(t.weight).toBe(150); expect(t.reps).toBe('10+');
  });
  it('holds weight once when a set is under 7', () => {
    const t = nextTarget([S('a', [150, 9], [150, 8]), S('b', [155, 7], [155, 6])], 5)!;
    expect(t.weight).toBe(155); expect(t.kind).toBe('hold');
  });
  it('drops 5-10% after two sessions in a row under 7', () => {
    const t = nextTarget([S('a', [200, 6], [200, 5]), S('b', [200, 6], [200, 6])], 5)!;
    expect(t.kind).toBe('drop');
    expect(t.weight).toBeGreaterThanOrEqual(180); expect(t.weight).toBeLessThanOrEqual(190);
    expect(t.weight % 5).toBe(0);
  });
  it('drop on small weights still goes down at least one step', () => {
    const t = nextTarget([S('a', [20, 6], [20, 5]), S('b', [20, 6], [20, 6])], 5)!;
    expect(t.weight).toBe(15);
  });
  it('returns null with no history (first time -> ask for a weight)', () => {
    expect(nextTarget([], 5)).toBeNull();
  });
  it('uses the heaviest set as working weight', () => {
    const t = nextTarget([S('d', [140, 12], [150, 10], [150, 10])], 5)!;
    expect(t.weight).toBe(155);
  });
});

describe('helpers', () => {
  it('epley', () => { expect(e1rm(100, 10)).toBe(133); expect(e1rm(155, 1)).toBe(155); expect(e1rm(0, 5)).toBe(0); });
  it('parses percentage work', () => {
    expect(parsePct('5 x 3 @ 75%')).toEqual({ sets: 5, reps: 3, pct: 75 });
    expect(parsePct('3x8')).toEqual({ sets: 3, reps: 8, pct: undefined });
    expect(parsePct('nope')).toBeNull();
  });
  it('rounds percentage weight to 5', () => { expect(pctWeight(185, 75)).toBe(140); expect(pctWeight(155, 80)).toBe(125); });
  it('plates per side', () => {
    expect(platesPerSide(135).plates).toEqual([45]);
    expect(platesPerSide(140).plates).toEqual([45, 2.5]);
    expect(platesPerSide(185).plates).toEqual([45, 25]);
    expect(platesPerSide(45).plates).toEqual([]);
  });
  it('roundTo', () => { expect(roundTo(147, 5)).toBe(145); expect(roundTo(147, 5, 'up')).toBe(150); expect(roundTo(212, 10)).toBe(210); });
  it('default steps', () => {
    expect(defaultStep({ id: 'hack-squat', equip: 'plate', step: 10 })).toBe(10);
    expect(defaultStep({ id: 'cable-curl', equip: 'cable' })).toBe(5);
    expect(defaultStep({ id: 'cable-curl', equip: 'cable' }, { 'cable-curl': 2.5 })).toBe(2.5);
  });
});

describe('AI validation', () => {
  it('caps at +10 lb and +10%', () => {
    expect(validateAiWeight(250, 200, 5)).toBe(210);
    expect(validateAiWeight(70, 50, 5)).toBe(55);
  });
  it('never below 70% of last', () => { expect(validateAiWeight(50, 200, 5)).toBe(140); });
  it('rounds to equipment step', () => { expect(validateAiWeight(152, 150, 5)).toBe(150); expect(validateAiWeight(204, 200, 10)).toBe(200); });
  it('bad numbers fall back to last', () => { expect(validateAiWeight(NaN, 100, 5)).toBe(100); });
});

describe('time off', () => {
  it('active on first session back after 10+ days', () => {
    expect(comebackActive(['2026-12-01'], '2026-12-12')).toBe(true);
    expect(comebackActive(['2026-12-01'], '2026-12-05')).toBe(false);
  });
  it('stays active for the week after returning', () => {
    expect(comebackActive(['2026-11-01', '2026-11-20', '2026-11-22'], '2026-11-25')).toBe(true);
    expect(comebackActive(['2026-11-01', '2026-11-20', '2026-11-22'], '2026-11-28')).toBe(false);
  });
});

describe('fatigue signals', () => {
  it('lighter week when many stall', () => {
    expect(suggestLighterWeek(['hold', 'drop', 'hold', 'reps', 'add'])).toBe(true);
    expect(suggestLighterWeek(['hold', 'reps', 'reps', 'add', 'add'])).toBe(false);
  });
  it('reps dropping twice', () => {
    expect(repsDroppingTwice([S('a', [100, 10]), S('b', [100, 9]), S('c', [100, 8])])).toBe(true);
    expect(repsDroppingTwice([S('a', [100, 10]), S('b', [100, 9]), S('c', [100, 10])])).toBe(false);
  });
  it('PR detection', () => {
    const prev = [{ w: 150, r: 8 }, { w: 145, r: 10 }];
    expect(detectPR(prev, { w: 155, r: 6 })).toBe('weight');
    expect(detectPR(prev, { w: 150, r: 9 })).toBe('rep');
    expect(detectPR(prev, { w: 150, r: 8 })).toBeNull();
    expect(detectPR([], { w: 100, r: 10 })).toBeNull();
  });
});
