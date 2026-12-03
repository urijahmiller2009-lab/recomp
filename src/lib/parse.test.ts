import { describe, it, expect } from 'vitest';
import { parseLine, parseText, parseNumber, splitItems, fmtAmount } from './parse';

describe('parseNumber', () => {
  it('reads fractions, mixed numbers, decimals and unicode', () => {
    expect(parseNumber('1/2')).toBe(0.5);
    expect(parseNumber('1 1/2')).toBe(1.5);
    expect(parseNumber('1.5')).toBe(1.5);
    expect(parseNumber('.5')).toBe(0.5);
    expect(parseNumber('½')).toBe(0.5);
    expect(parseNumber('1½')).toBe(1.5);
    expect(parseNumber('2-3')).toBe(2.5);
  });
});

describe('parseLine', () => {
  const p = (s: string) => { const r = parseLine(s); return [r.qty, r.unit, r.name]; };
  it('keeps stated amounts exactly', () => {
    expect(p('1 cup oats')).toEqual([1, 'cup', 'oats']);
    expect(p('1/2 cup blueberries')).toEqual([0.5, 'cup', 'blueberries']);
    expect(p('6 oz chicken')).toEqual([6, 'oz', 'chicken']);
    expect(p('6oz chicken')).toEqual([6, 'oz', 'chicken']);
    expect(p('100g rice')).toEqual([100, 'g', 'rice']);
    expect(p('1.5 scoops whey')).toEqual([1.5, 'scoop', 'whey']);
    expect(p('2 slices bread')).toEqual([2, 'slice', 'bread']);
    expect(p('2 tbsp peanut butter')).toEqual([2, 'tbsp', 'peanut butter']);
    expect(p('1 tsp honey')).toEqual([1, 'tsp', 'honey']);
    expect(p('3 pieces chicken tenders')).toEqual([3, 'piece', 'chicken tenders']);
    expect(p('1 1/2 cups of rice')).toEqual([1.5, 'cup', 'rice']);
    expect(p('2 T butter')).toEqual([2, 'tbsp', 'butter']);
  });
  it('counts without a unit are pieces; size words are kept aside', () => {
    expect(p('2 eggs')).toEqual([2, 'piece', 'eggs']);
    const r = parseLine('3 large eggs');
    expect([r.qty, r.unit, r.name, r.size]).toEqual([3, 'piece', 'eggs', 'large']);
  });
  it('reads word amounts and trailing amounts', () => {
    expect(p('a cup of rice')).toEqual([1, 'cup', 'rice']);
    expect(p('half a cup rice')).toEqual([0.5, 'cup', 'rice']);
    expect(p('two eggs')).toEqual([2, 'piece', 'eggs']);
    expect(p('chicken thigh 7 oz')).toEqual([7, 'oz', 'chicken thigh']);
    expect(p('eggs x3')).toEqual([3, 'piece', 'eggs']);
  });
  it('leaves the amount empty when none is given', () => {
    expect(p('oats')).toEqual([undefined, undefined, 'oats']);
    expect(p('7-layer dip')).toEqual([undefined, undefined, '7-layer dip']);
  });
});

describe('splitItems', () => {
  it('splits on commas and newlines, and on "and" only before an amount', () => {
    expect(splitItems('1 cup oats, 1 scoop PB protein, 1/2 cup blueberries')).toEqual(['1 cup oats', '1 scoop PB protein', '1/2 cup blueberries']);
    expect(splitItems('mac and cheese')).toEqual(['mac and cheese']);
    expect(splitItems('6 oz chicken and 1 cup rice\ngreen beans')).toEqual(['6 oz chicken', '1 cup rice', 'green beans']);
  });
  it('parses the example from the spec', () => {
    const xs = parseText('1 cup oats, 1 scoop PB protein, 1/2 cup blueberries');
    expect(xs.map((x) => [x.qty, x.unit])).toEqual([[1, 'cup'], [1, 'scoop'], [0.5, 'cup']]);
  });
});

it('formats amounts', () => {
  expect(fmtAmount(1, 'cup')).toBe('1 cup');
  expect(fmtAmount(1.5, 'cup')).toBe('1.5 cups');
  expect(fmtAmount(6, 'oz')).toBe('6 oz');
});
