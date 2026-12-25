import { describe, expect, it } from 'vitest';
import { toMicros, toMinor, toUnits, unitsToMinor } from '../src/money.ts';

const MAX = Number.MAX_SAFE_INTEGER; // 2^53 − 1

describe('toMicros', () => {
  it.each([
    [0, 0, '0'],
    [0, 6, '0'],
    [1, 0, '1000000'], // JPY
    [1500, 0, '1500000000'],
    [1234, 2, '12340000'],
    [1, 3, '1000'],
    [1, 6, '1'],
    [MAX, 0, '9007199254740991000000'],
    [MAX, 2, '90071992547409910000'],
    [MAX, 6, '9007199254740991'],
  ])('%s with %s digits is %s', (minor, digits, micros) => {
    expect(toMicros(minor, digits)).toBe(micros);
  });

  it.each([-1, 0.5, 2 ** 53, Number.NaN, Number.POSITIVE_INFINITY, '1' as unknown as number])(
    'refuses %s',
    (minor) => {
      expect(() => toMicros(minor, 2)).toThrow(
        new TypeError('minor is not a safe whole number of 0 or more'),
      );
    },
  );

  it.each([-1, 7, 1.5, Number.NaN, '2' as unknown as number])('refuses %s digits', (digits) => {
    for (const run of [
      () => toMicros(1, digits),
      () => toMinor('1', digits),
      () => toUnits(1, digits),
      () => unitsToMinor(1, digits),
    ]) {
      expect(run).toThrow(new TypeError('digits is not a whole number from 0 to 6'));
    }
  });
});

describe('toMinor', () => {
  it.each([
    ['0', 0, 0],
    ['0', 6, 0],
    [0, 2, 0],
    // half up, around .5 of the smallest unit
    ['4999', 2, 0],
    ['5000', 2, 1],
    ['14999', 2, 1],
    ['15000', 2, 2],
    ['499999', 0, 0], // JPY
    ['500000', 0, 1],
    [2_500_000, 0, 3],
    ['499', 3, 0],
    ['500', 3, 1],
    ['7', 6, 7],
    ['007', 6, 7],
    ['9007199254740991', 6, MAX],
    ['9007199254740991000000', 0, MAX],
    ['9007199254740991499999', 0, MAX],
  ])('%s with %s digits is %s', (micros, digits, minor) => {
    expect(toMinor(micros, digits)).toBe(minor);
  });

  it('gives back what toMicros made, for every number of digits', () => {
    for (let digits = 0; digits <= 6; digits += 1) {
      for (const minor of [0, 1, 99, 123_456_789, MAX]) {
        expect(toMinor(toMicros(minor, digits), digits)).toBe(minor);
      }
    }
  });

  it('throws past the safe whole numbers', () => {
    const past = new TypeError('micros gives an amount past the safe whole numbers');
    expect(() => toMinor('9007199254740992', 6)).toThrow(past);
    expect(() => toMinor('9007199254740991500000', 0)).toThrow(past);
  });

  it.each(['', '-1', '1.5', '1e3', ' 1', '0x1', '١', '1'.repeat(31), -1, 1.5, 2 ** 53, null])(
    'refuses %j',
    (micros) => {
      expect(() => toMinor(micros as string, 2)).toThrow(
        new TypeError('micros is not a whole number of 0 or more'),
      );
    },
  );
});

describe('toUnits', () => {
  it.each([
    [1234, 2, 12.34],
    [0, 2, 0],
    [5, 2, 0.05],
    [1, 6, 0.000001],
    [1500, 0, 1500],
    [MAX, 0, MAX],
    [MAX, 6, Number('9007199254.740991')],
  ])('%s with %s digits is %s', (minor, digits, units) => {
    expect(toUnits(minor, digits)).toBe(units);
  });

  it('refuses a negative or broken amount', () => {
    expect(() => toUnits(-1, 2)).toThrow(TypeError);
    expect(() => toUnits(1.5, 2)).toThrow(TypeError);
  });
});

describe('unitsToMinor', () => {
  it.each([
    [0, 0, 0],
    [-0, 2, 0],
    [12.34, 2, 1234],
    // Through the text: the float behind 1.005 is below it, and times 100 gives 100.49999999999999.
    [1.005, 2, 101],
    [2.675, 2, 268],
    [1.0049, 2, 100],
    [0.005, 2, 1],
    [0.0049999, 2, 0],
    [0.5, 0, 1], // JPY
    [1.4999, 0, 1],
    [2.5, 0, 3],
    [1e-7, 6, 0],
    [5e-7, 6, 1],
    [1.5e-7, 6, 0],
    [5e-324, 6, 0],
    [0.000001, 6, 1],
    [MAX, 0, MAX],
    [90071992547409.9, 2, 9007199254740990],
  ])('%s with %s digits is %s', (units, digits, minor) => {
    expect(unitsToMinor(units, digits)).toBe(minor);
  });

  it('throws past the safe whole numbers, also for a number written with an exponent', () => {
    const past = new TypeError('units gives an amount past the safe whole numbers');
    expect(() => unitsToMinor(2 ** 53, 0)).toThrow(past);
    expect(() => unitsToMinor(1e21, 0)).toThrow(past);
    expect(() => unitsToMinor(1e308, 6)).toThrow(past);
  });

  it.each([-1, -0.001, Number.NaN, Number.POSITIVE_INFINITY, '12' as unknown as number])(
    'refuses %s',
    (units) => {
      expect(() => unitsToMinor(units, 2)).toThrow(
        new TypeError('units is not a finite number of 0 or more'),
      );
    },
  );
});
