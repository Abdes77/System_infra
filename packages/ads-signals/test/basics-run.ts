// Registers the tests of `number.ts`, `day.ts`, `check.ts` and `defaults.ts` (spec Q41.202 and
// Q41.203; the messages of section 3 of the track's contract). `basics.test.ts` (happy-dom) and
// `basics.node.test.ts` (node) both call it; each test first asserts its environment.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  dayAt,
  fail,
  finiteAt,
  idAt,
  insideAt,
  LIMIT,
  MAX_ITEMS,
  MAX_ROWS,
  objectAt,
  type Params,
  paramsAt,
  seriesAt,
  wholeAt,
} from '../src/check.ts';
import { dayNumber, isDay } from '../src/day.ts';
import { DEFAULTS } from '../src/index.ts';
import { addWhole, compareText, LIFT, round6 } from '../src/number.ts';

/** The message of the `TypeError` that `run` throws; fails when it throws nothing or another error. */
function refusal(run: () => unknown): string {
  let caught: unknown;
  try {
    run();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(TypeError);
  return (caught as TypeError).message;
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const member of Object.values(value)) deepFreeze(member);
    Object.freeze(value);
  }
  return value;
}

const row = (day: string, figures: Record<string, unknown> = {}) => ({
  day,
  spendMinor: 0,
  impressions: 0,
  clicks: 0,
  leads: 0,
  customers: 0,
  valueMinor: 0,
  ...figures,
});
const series = (...days: unknown[]) => ({ id: 's', days });

/** `count` days that exist, from 1970-01-01 on. */
const manyRows = (count: number) =>
  Array.from({ length: count }, (_, i) => row(new Date(i * 86400000).toISOString().slice(0, 10)));

/** What is no number at all, or none a figure can be. */
const NO_NUMBERS: [name: string, value: unknown][] = [
  ['NaN', Number.NaN],
  ['Infinity', Number.POSITIVE_INFINITY],
  ['-Infinity', Number.NEGATIVE_INFINITY],
  ['null', null],
  ['undefined', undefined],
  ['a text', '1'],
  ['a bigint', 1n],
  ['true', true],
  ['an array', [1]],
];

/** The table of Q41.202: per member the values just inside and just outside its range. */
const SETS: Record<keyof Params, Record<string, { good: number[]; bad: number[] }>> = {
  pacing: {
    under: { good: [0, 1], bad: [-0.001, 1.001] },
    over: { good: [1, 100], bad: [0.999, 100.001] },
  },
  waste: {
    alpha: { good: [5e-324, 0.9999999999999999], bad: [0, 1, -0.1, 1.1] },
    tolerance: { good: [0.5, 100], bad: [0.499, 100.001] },
    minSpendMinor: { good: [0, 1e12], bad: [-1, 1e12 + 1, 0.5] },
  },
  anomaly: {
    window: { good: [14, 400], bad: [0, 401, 28.5] },
    minPoints: { good: [1, 28], bad: [0, 29, 1.5] },
    threshold: { good: [0.1, 1000], bad: [0.099, 1000.001] },
  },
  fatigue: {
    recent: { good: [1, 400], bad: [0, 401, 7.5] },
    before: { good: [1, 400], bad: [0, 401, 21.5] },
    drop: { good: [0, 1], bad: [-0.001, 1.001] },
    minImpressions: { good: [1, 1e12], bad: [0, 1e12 + 1, 1.5] },
    z: { good: [0.1, 100], bad: [0.099, 100.001] },
  },
  compareRates: {
    minTries: { good: [1, 1e12], bad: [0, 1e12 + 1, 1.5] },
    minHits: { good: [0, 1e12], bad: [-1, 1e12 + 1, 0.5] },
    minDays: { good: [0, 28], bad: [-1, 3651, 0.5] },
    maxDays: { good: [7, 3650], bad: [6, 3651, 7.5] },
    z: { good: [0.1, 100], bad: [0.099, 100.001] },
    sameWithin: { good: [0, 1], bad: [-0.001, 1.001] },
  },
  splitBudget: {
    maxShift: { good: [0, 1], bad: [-0.001, 1.001] },
    customerWeight: { good: [0, 1000], bad: [-0.001, 1000.001] },
    weight: { good: [0, 1e12], bad: [-0.001, 1e12 + 1] },
    floor: { good: [0, 1], bad: [-0.001, 1.001] },
  },
};

/** `typeof window` is `'object'` under happy-dom and `'undefined'` under node. */
export function registerBasicsTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('round6', () => {
    const table: [x: number, rounded: number][] = [
      [0.0000005, 0.000001],
      [-0.0000005, -0.000001],
      [1.0000005, 1.000001],
      [-1.0000005, -1.000001],
      [2 / 3, 0.666667],
      [-0.0000004, 0],
      [1234567.8901235, 1234567.890124],
      [0.1 + 0.2, 0.3],
      [4503599627.4, 4503599627.4],
      [0, 0],
      [-0, 0],
      // x × 1e6 just below 2^52, at 2^52, and far above it
      [4503599627.370495, 4503599627.370495],
      [4503599627.370496, 4503599627.370496],
      [-4503599627.370496, -4503599627.370496],
      [2 ** 52, 2 ** 52],
      [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
    ];
    // toBe tells -0 from 0
    it.each(table)('of %d is %d', (x, rounded) => {
      expect(round6(x)).toBe(rounded);
    });

    it('returns x itself from 2^52 on, where a sum with 0.5 would change it', () => {
      const x = 4503599999.123457;
      expect(Math.floor(x * 1e6 + 0.5) / 1e6).not.toBe(x);
      expect(round6(x)).toBe(x);
      expect(round6(-x)).toBe(-x);
    });
  });

  describe('compareText', () => {
    it('orders by code units', () => {
      expect([compareText('a', 'b'), compareText('b', 'a'), compareText('a', 'a')]).toEqual([
        -1, 1, 0,
      ]);
      expect(['ä', 'a', 'Z', 'z', 'a1', ''].sort(compareText)).toEqual([
        '',
        'Z',
        'a',
        'a1',
        'z',
        'ä',
      ]);
    });
  });

  describe('addWhole', () => {
    it('adds up to MAX_SAFE_INTEGER and refuses one more', () => {
      const max = Number.MAX_SAFE_INTEGER;
      expect(addWhole('totals', 'series', max - 1, 1)).toBe(max);
      expect(refusal(() => addWhole('totals', 'series', max, 1))).toBe('totals: series');
      expect(refusal(() => addWhole('totals', 'series', max, max))).toBe('totals: series');
    });
  });

  describe('LIFT', () => {
    it('is a power of two, so that it changes no digit', () => {
      expect(LIFT).toBe(2 ** 400);
      for (const x of [0.1, 1 / 3, 123456.789, 1e12]) expect((x * LIFT) / LIFT).toBe(x);
      expect((5e-324 * LIFT * 0.05) / LIFT).toBe(0); // out of the lift it is 0 again
      expect((5e-324 * LIFT * 0.05) / (5e-324 * LIFT)).toBe(0.05);
    });
  });

  describe('days', () => {
    it.each([
      ['1970-01-01', 0],
      ['1970-12-31', 364],
      ['1972-02-29', 789],
      ['2000-02-29', 11016],
      ['2000-03-01', 11017],
      ['2026-12-22', 20809],
      ['2028-02-29', 21243],
      ['9999-12-31', 2932896],
    ])('dayNumber of %s is %d', (day, n) => {
      expect(isDay(day)).toBe(true);
      expect(dayNumber(day)).toBe(n);
    });

    it('counts one per day over leap years and centuries', () => {
      expect(dayNumber('2028-03-01') - dayNumber('2028-02-28')).toBe(2);
      expect(dayNumber('2026-03-01') - dayNumber('2026-02-28')).toBe(1);
      expect(dayNumber('2100-03-01') - dayNumber('2100-02-28')).toBe(1);
    });

    it.each([
      '2026-02-29',
      '2100-02-29',
      '2026-04-31',
      '2026-01-32',
      '2026-01-00',
      '2026-00-10',
      '2026-13-01',
      '1969-12-31',
      '0070-01-01',
      '2026-1-01',
      '10000-01-01',
      '2026-01-01\n',
      ' 2026-01-01',
      '2026-01-01T00:00:00Z',
      '2026/01/01',
      '',
    ])('refuses the day %j', (day) => {
      expect(isDay(day)).toBe(false);
      expect(refusal(() => dayAt('anomaly', 'day', day))).toBe('anomaly: day');
    });

    it('refuses what is no text', () => {
      for (const day of [20260101, null, undefined, ['2026-01-01'], new Date(0)]) {
        expect(refusal(() => dayAt('totals', 'from', day))).toBe('totals: from');
      }
      expect(dayAt('totals', 'from', '2026-01-01')).toBe('2026-01-01');
    });
  });

  describe('single values', () => {
    it('fail throws a TypeError with the function and the path only', () => {
      expect(refusal(() => fail('waste', 'input.leads'))).toBe('waste: input.leads');
    });

    it('has the limits of Q41.203', () => {
      expect([LIMIT, MAX_ROWS, MAX_ITEMS]).toEqual([10 ** 12, 4000, 1000]);
    });

    it('objectAt returns an object and refuses the rest', () => {
      const value = { a: 1 };
      expect(objectAt('rates', 't', value)).toBe(value);
      for (const other of [null, undefined, [], 'x', 1, () => 1]) {
        expect(refusal(() => objectAt('rates', 't', other))).toBe('rates: t');
      }
    });

    it('wholeAt takes both limits and refuses one beyond, and parts', () => {
      const at = (value: unknown) => wholeAt('pacing', 'input.limitMinor', value, 28, 31);
      expect([at(28), at(31)]).toEqual([28, 31]);
      for (const value of [27, 32, 28.5]) {
        expect(refusal(() => at(value))).toBe('pacing: input.limitMinor');
      }
    });

    it('finiteAt takes both limits and parts, and refuses beyond', () => {
      const at = (value: unknown) => finiteAt('waste', 'input.leads', value, 0, LIMIT);
      expect([at(0), at(0.5), at(LIMIT)]).toEqual([0, 0.5, LIMIT]);
      for (const value of [-5e-324, LIMIT + 0.001]) {
        expect(refusal(() => at(value))).toBe('waste: input.leads');
      }
    });

    it('insideAt refuses both limits', () => {
      const at = (value: unknown) => insideAt('waste', 'p.alpha', value, 0, 1);
      expect([at(5e-324), at(0.5)]).toEqual([5e-324, 0.5]);
      for (const value of [0, -0, 1, -1, 2]) {
        expect(refusal(() => at(value))).toBe('waste: p.alpha');
      }
    });

    it.each(NO_NUMBERS)('the number checks refuse %s', (_name, value) => {
      expect(refusal(() => wholeAt('f', 'w', value, 0, LIMIT))).toBe('f: w');
      expect(refusal(() => finiteAt('f', 'x', value, 0, LIMIT))).toBe('f: x');
      expect(refusal(() => insideAt('f', 'y', value, -1, 2))).toBe('f: y');
    });

    it('turns an input of -0 into 0', () => {
      expect(wholeAt('f', 'w', -0, 0, 1)).toBe(0);
      expect(finiteAt('f', 'x', -0, 0, 1)).toBe(0);
      expect(insideAt('f', 'y', -0, -1, 1)).toBe(0);
    });

    it('idAt takes 1 to 200 characters', () => {
      expect(idAt('splitBudget', 'items[0].id', 'a')).toBe('a');
      expect(idAt('splitBudget', 'items[0].id', 'a'.repeat(200))).toHaveLength(200);
      for (const id of ['', 'a'.repeat(201), 7, null, undefined]) {
        expect(refusal(() => idAt('splitBudget', 'items[0].id', id))).toBe(
          'splitBudget: items[0].id',
        );
      }
    });
  });

  describe('seriesAt', () => {
    const message = (value: unknown) => refusal(() => seriesAt('anomaly', value));

    it('returns new rows sorted by day, with their day number and without other members', () => {
      const input = deepFreeze({
        id: 's',
        note: 'x',
        days: [
          { ...row('2026-11-02', { leads: 0.5, clicks: -0 }), other: 'x' },
          row('2026-11-01', { spendMinor: LIMIT, leads: LIMIT }),
        ],
      });
      const before = structuredClone(input);
      const rows = seriesAt('anomaly', input);
      expect(rows).toStrictEqual([
        { ...row('2026-11-01', { spendMinor: LIMIT, leads: LIMIT }), n: 20758 },
        { ...row('2026-11-02', { leads: 0.5 }), n: 20759 },
      ]);
      expect(input).toStrictEqual(before);
    });

    it('takes no rows and 4,000 rows, and refuses 4,001', () => {
      expect(seriesAt('anomaly', series())).toEqual([]);
      expect(seriesAt('anomaly', series(...manyRows(MAX_ROWS)))).toHaveLength(4000);
      expect(message(series(...manyRows(MAX_ROWS + 1)))).toBe('anomaly: series.days');
    });

    it('refuses a bad series, id, list and row', () => {
      expect(message(undefined)).toBe('anomaly: series');
      expect(message([])).toBe('anomaly: series');
      expect(message({ id: '', days: null })).toBe('anomaly: series.id');
      expect(message({ id: 's', days: {} })).toBe('anomaly: series.days');
      expect(message(series(row('2026-01-01'), null))).toBe('anomaly: series.days[1]');
      expect(message({ id: 's', days: new Array(1) })).toBe('anomaly: series.days[0]');
    });

    it('refuses a bad day, and the later one of two equal days', () => {
      expect(message(series(row('2026-02-29')))).toBe('anomaly: series.days[0].day');
      expect(message(series(row('2026-01-02'), row('2026-01-01'), row('2026-01-02')))).toBe(
        'anomaly: series.days[2].day',
      );
    });

    it.each(['spendMinor', 'impressions', 'clicks', 'valueMinor'])(
      '%s is whole, 0 to 10^12',
      (m) => {
        expect(seriesAt('anomaly', series(row('2026-01-01', { [m]: LIMIT })))).toHaveLength(1);
        for (const value of [-1, LIMIT + 1, 0.5, undefined]) {
          expect(message(series(row('2026-01-01', { [m]: value })))).toBe(
            `anomaly: series.days[0].${m}`,
          );
        }
      },
    );

    it.each(['leads', 'customers'])('%s is finite, 0 to 10^12, parts allowed', (m) => {
      for (const value of [0.5, LIMIT]) {
        expect(seriesAt('anomaly', series(row('2026-01-01', { [m]: value })))).toHaveLength(1);
      }
      for (const value of [-0.5, LIMIT + 0.5, undefined]) {
        expect(message(series(row('2026-01-01', { [m]: value })))).toBe(
          `anomaly: series.days[0].${m}`,
        );
      }
    });

    it('reports the first bad value: rows in the order of the input, members in contract order', () => {
      const members = [
        'day',
        'spendMinor',
        'impressions',
        'clicks',
        'leads',
        'customers',
        'valueMinor',
      ];
      for (const [i, member] of members.entries()) {
        const bad = Object.fromEntries(members.slice(i).map((m) => [m, -1]));
        // row 1 is the earlier day, yet row 0 comes first in the input
        expect(message(series(row('2026-01-02', bad), row('2026-01-01', { spendMinor: -1 })))).toBe(
          `anomaly: series.days[0].${member}`,
        );
      }
    });
  });

  describe('paramsAt', () => {
    const functions = Object.keys(SETS) as (keyof Params)[];

    it.each(functions)('%s: gives the defaults without p and takes them as p', (fn) => {
      expect(paramsAt(fn, undefined)).toBe(DEFAULTS[fn]);
      const given = deepFreeze({ ...DEFAULTS[fn] });
      const checked = paramsAt(fn, given);
      expect(checked).toStrictEqual(given);
      expect(checked).not.toBe(given);
    });

    it.each(functions)('%s: refuses p when it is null or no object', (fn) => {
      for (const p of [null, [], 'x', 1]) {
        expect(refusal(() => paramsAt(fn, p))).toBe(`${fn}: p`);
      }
    });

    it.each(functions)('%s: refuses the first missing member, then an unknown one', (fn) => {
      const names = Object.keys(DEFAULTS[fn] as object);
      expect(names).toEqual(Object.keys(SETS[fn]));
      for (const [i, name] of names.entries()) {
        const rest = Object.fromEntries(names.slice(0, i).map((n) => [n, DEFAULTS[fn]?.[n]]));
        expect(refusal(() => paramsAt(fn, { ...rest, extra: 1 }))).toBe(`${fn}: p.${name}`);
      }
      const more = { zeta: 1, extra: 1, toString: 1, ...DEFAULTS[fn] };
      expect(refusal(() => paramsAt(fn, more))).toBe(`${fn}: p.extra`);
      expect(refusal(() => paramsAt(fn, { ...DEFAULTS[fn], toString: 1 }))).toBe(
        `${fn}: p.toString`,
      );
      expect(refusal(() => paramsAt(fn, { ...DEFAULTS[fn], extra: undefined }))).toBe(
        `${fn}: p.extra`,
      );
    });

    const members = functions.flatMap((fn) =>
      Object.entries(SETS[fn]).map(([name, values]) => ({ fn, name, ...values })),
    );
    it.each(members)('$fn: both sides of the limits of $name', ({ fn, name, good, bad }) => {
      for (const value of good) {
        const p = { ...DEFAULTS[fn], [name]: value };
        expect(paramsAt(fn, p)).toStrictEqual(p);
      }
      for (const value of [...bad, ...NO_NUMBERS.map(([, other]) => other)]) {
        expect(refusal(() => paramsAt(fn, { ...DEFAULTS[fn], [name]: value }))).toBe(
          `${fn}: p.${name}`,
        );
      }
    });

    it('binds minPoints to window and maxDays to minDays', () => {
      const anomaly = (window: number, minPoints: number) =>
        paramsAt('anomaly', { window, minPoints, threshold: 1 });
      expect(anomaly(1, 1)).toStrictEqual({ window: 1, minPoints: 1, threshold: 1 });
      expect(refusal(() => anomaly(5, 6))).toBe('anomaly: p.minPoints');
      const compare = (minDays: number, maxDays: number) =>
        paramsAt('compareRates', { ...DEFAULTS.compareRates, minDays, maxDays });
      expect(compare(3650, 3650).maxDays).toBe(3650);
      expect(refusal(() => compare(29, 28))).toBe('compareRates: p.maxDays');
    });

    it('turns a parameter of -0 into 0', () => {
      const p = { maxShift: -0, customerWeight: -0, weight: -0, floor: -0 };
      expect(paramsAt('splitBudget', p)).toStrictEqual({
        maxShift: 0,
        customerWeight: 0,
        weight: 0,
        floor: 0,
      });
    });
  });

  describe('DEFAULTS', () => {
    it('equals the table of Q41.202', () => {
      expect(DEFAULTS).toStrictEqual({
        pacing: { under: 0.85, over: 1.1 },
        waste: { alpha: 0.05, tolerance: 1.5, minSpendMinor: 2000 },
        anomaly: { window: 28, minPoints: 14, threshold: 3.5 },
        fatigue: { recent: 7, before: 21, drop: 0.3, minImpressions: 2000, z: 2.33 },
        compareRates: {
          minTries: 200,
          minHits: 20,
          minDays: 7,
          maxDays: 28,
          z: 2.81,
          sameWithin: 0.1,
        },
        splitBudget: { maxShift: 0.2, customerWeight: 5, weight: 50, floor: 0.05 },
      });
    });

    it('is frozen, inner objects too', () => {
      expect(Object.isFrozen(DEFAULTS)).toBe(true);
      expect(Object.values(DEFAULTS).map((set) => Object.isFrozen(set))).toEqual(
        Array(6).fill(true),
      );
    });
  });
}
