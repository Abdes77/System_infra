// Registers the tests of `quantity.ts` and `cost.ts` (design part 16, section 4.1; spec Q16.2 and
// Q16.3) against the package entry. `numbers.test.ts` (happy-dom) and `numbers.node.test.ts`
// (node) both call it, so the two environments run the same tests; each test first asserts its
// environment.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  formatQty,
  formatRate,
  parseQty,
  parseRate,
  QTY_LIMIT,
  QTY_SCALE,
  qtyToNumber,
  RATE_SCALE,
  rateFromUnit,
  rateOf,
  roundDiv,
  StockMathError,
  valueAtRate,
  valueOf as valueOfQty,
} from '../src/index.ts';

type Code = StockMathError['code'];

/** The code of the StockMathError `fn` throws; fails when it throws nothing or something else. */
function codeOf(fn: () => unknown): Code {
  let caught: unknown = null;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(StockMathError);
  return (caught as StockMathError).code;
}

/** A seeded generator of numbers in [0, 1) (mulberry32), so the loops are the same every run. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `typeof window` is `'object'` under happy-dom and `'undefined'` under node. */
export function registerNumberTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('constants', () => {
    it('has the scales and the exclusive quantity limit of design 4.1', () => {
      expect([QTY_SCALE, QTY_LIMIT, RATE_SCALE]).toEqual([6, 10n ** 15n, 12]);
    });
  });

  describe('StockMathError', () => {
    it('is an Error with its name, code and the code as default message', () => {
      const e = new StockMathError('out_of_range');
      expect(e).toBeInstanceOf(Error);
      expect(e.name).toBe('StockMathError');
      expect(e.code).toBe('out_of_range');
      expect(e.message).toBe('out_of_range');
    });

    it('keeps a given message', () => {
      const e = new StockMathError('too_precise', 'seven decimals');
      expect([e.code, e.message]).toEqual(['too_precise', 'seven decimals']);
    });
  });

  describe('parseQty', () => {
    it('reads numbers through their shortest decimal form', () => {
      expect(parseQty(1.5)).toBe(1500000n);
      expect(parseQty(42)).toBe(42000000n);
      expect(parseQty(-0.25)).toBe(-250000n);
      expect(parseQty(123.456789)).toBe(123456789n);
    });

    it('reads decimal text of both signs', () => {
      expect(parseQty('1.5')).toBe(1500000n);
      expect(parseQty('-1.5')).toBe(-1500000n);
      expect(parseQty('0.000123')).toBe(123n);
      expect(parseQty('007')).toBe(7000000n);
    });

    it('expands exponent forms exactly, from numbers and text', () => {
      expect(parseQty(1e-6)).toBe(1n);
      expect(parseQty(1.5e-5)).toBe(15n);
      expect(parseQty(-1e-6)).toBe(-1n);
      expect(parseQty('2.5e3')).toBe(2500000000n);
      expect(parseQty('2.5E+3')).toBe(2500000000n);
      expect(parseQty('-12345e-4')).toBe(-1234500n);
      expect(parseQty('1e8')).toBe(100000000000000n);
    });

    it('gives 0n for -0 and every zero', () => {
      expect(parseQty(-0)).toBe(0n);
      expect(parseQty('-0')).toBe(0n);
      expect(parseQty('-0.000')).toBe(0n);
      expect(parseQty('0e5')).toBe(0n);
    });

    it('accepts exactly 6 decimals and ignores trailing zeros', () => {
      expect(parseQty('0.000001')).toBe(1n);
      expect(parseQty('1.0000000')).toBe(1000000n);
      expect(parseQty('2.500000000000000000')).toBe(2500000n);
      expect(parseQty('1000e-9')).toBe(1n);
    });

    it('refuses a non-zero digit after the 6th decimal as too_precise', () => {
      for (const v of ['0.0000001', '-0.0000001', '1.0000001', 1e-7, -1e-7, '1e-7', 123.4567891]) {
        expect(codeOf(() => parseQty(v))).toBe('too_precise');
      }
    });

    it('refuses 0.1 + 0.2 as too_precise', () => {
      expect(codeOf(() => parseQty(0.1 + 0.2))).toBe('too_precise');
    });

    it('accepts the limits one unit inside', () => {
      expect(parseQty(999999999.999999)).toBe(QTY_LIMIT - 1n);
      expect(parseQty('-999999999.999999')).toBe(-(QTY_LIMIT - 1n));
      expect(parseQty(-999999999.999999)).toBe(-(QTY_LIMIT - 1n));
    });

    it('refuses the limits and one unit outside as out_of_range', () => {
      for (const v of [
        1e9,
        -1e9,
        '1000000000',
        '-1000000000',
        '1000000000.000001',
        '1e9',
        1e21,
        1.5e21,
      ]) {
        expect(codeOf(() => parseQty(v))).toBe('out_of_range');
      }
    });

    it('checks precision before range', () => {
      expect(codeOf(() => parseQty('1000000000.0000001'))).toBe('too_precise');
    });

    it('refuses NaN, infinities and non-numeric values as not_a_number', () => {
      const values: unknown[] = [
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
        null,
        undefined,
        true,
        {},
        [],
        1n,
      ];
      for (const v of values) expect(codeOf(() => parseQty(v as number))).toBe('not_a_number');
    });

    it('refuses text outside the grammar as not_a_number', () => {
      for (const v of [
        '',
        'abc',
        ' 1',
        '1 ',
        '+1',
        '.5',
        '5.',
        '-',
        '1e',
        '1e+',
        '1.2.3',
        '--1',
        'Infinity',
        'NaN',
      ]) {
        expect(codeOf(() => parseQty(v))).toBe('not_a_number');
      }
    });

    it('refuses hexadecimal, separators, no-break spaces and non-ASCII digits', () => {
      for (const v of ['0x10', '1_000', '1,5', '1\u00a0', '\u00a01', '\u0661\u0662', '\uff11']) {
        expect(codeOf(() => parseQty(v))).toBe('not_a_number');
      }
    });

    it('judges huge exponents at once', () => {
      const t0 = performance.now();
      expect(parseQty('0e999999999')).toBe(0n);
      expect(parseQty('-0.0e-999999999')).toBe(0n);
      for (const v of ['1e999999999', '-1e400', `1e${'9'.repeat(400)}`, Number.MAX_VALUE]) {
        expect(codeOf(() => parseQty(v))).toBe('out_of_range');
      }
      for (const v of ['1e-999999999', `-1e-${'9'.repeat(400)}`, Number.MIN_VALUE]) {
        expect(codeOf(() => parseQty(v))).toBe('too_precise');
      }
      expect(performance.now() - t0).toBeLessThan(200);
    });

    it('judges an exponent by the digits it moves', () => {
      expect(parseQty(`1${'0'.repeat(31)}e-31`)).toBe(1000000n);
      expect(parseQty(`0.${'0'.repeat(33)}1e31`)).toBe(1000n);
      expect(codeOf(() => parseQty('1e31'))).toBe('out_of_range');
      expect(codeOf(() => parseQty('1e-31'))).toBe('too_precise');
    });
  });

  describe('formatQty', () => {
    it('gives the shortest decimal without trailing zeros or point', () => {
      expect(formatQty(1500000n)).toBe('1.5');
      expect(formatQty(1000000n)).toBe('1');
      expect(formatQty(123n)).toBe('0.000123');
      expect(formatQty(999999999999999n)).toBe('999999999.999999');
    });

    it('marks negatives with - and never writes -0', () => {
      expect(formatQty(-1n)).toBe('-0.000001');
      expect(formatQty(-1500000n)).toBe('-1.5');
      expect(formatQty(0n)).toBe('0');
      expect(formatQty(-0n)).toBe('0');
    });

    it('writes any BigInt without exponent, also past the limit', () => {
      expect(formatQty(-1000000000000000n)).toBe('-1000000000');
      expect(formatQty(10n ** 30n + 1n)).toBe(`1${'0'.repeat(24)}.000001`);
    });

    it('is read back by parseQty', () => {
      for (const q of [0n, 1n, -1n, 10n, 1500000n, -999999999999999n, 120000n]) {
        expect(parseQty(formatQty(q))).toBe(q);
      }
    });
  });

  describe('qtyToNumber', () => {
    it('gives the exact number', () => {
      expect(qtyToNumber(1500000n)).toBe(1.5);
      expect(qtyToNumber(-1n)).toBe(-0.000001);
      expect(Object.is(qtyToNumber(0n), 0)).toBe(true);
    });

    it('accepts the limits one unit inside', () => {
      expect(qtyToNumber(QTY_LIMIT - 1n)).toBe(999999999.999999);
      expect(qtyToNumber(-(QTY_LIMIT - 1n))).toBe(-999999999.999999);
    });

    it('refuses the limits as out_of_range', () => {
      expect(codeOf(() => qtyToNumber(QTY_LIMIT))).toBe('out_of_range');
      expect(codeOf(() => qtyToNumber(-QTY_LIMIT))).toBe('out_of_range');
      expect(codeOf(() => qtyToNumber(QTY_LIMIT + 1n))).toBe('out_of_range');
    });

    it('round-trips hand-picked numbers', () => {
      for (const x of [
        0.1, 0.000001, 123.456789, 999999999.999999, -0.5, 42, -123456.000001, 1e-6, 5e-5,
      ]) {
        expect(qtyToNumber(parseQty(x))).toBe(x);
      }
    });

    it('round-trips 2,000 seeded numbers with at most 6 decimals', () => {
      const next = seeded(16_02);
      for (let i = 0; i < 2000; i++) {
        // A scaled integer below 10^15, at a random size, then its number k / 10^6.
        const digits = 1 + Math.floor(next() * 15);
        const k = Math.floor(next() * 10 ** digits) * (next() < 0.5 ? -1 : 1);
        const x = k / 1e6;
        const q = parseQty(x);
        expect(q).toBe(BigInt(k));
        // `===` as Q16.2 states it, so a seeded -0 round-trips to 0.
        expect(qtyToNumber(q) === x).toBe(true);
        expect(parseQty(formatQty(q))).toBe(q);
      }
    });
  });

  describe('parseRate', () => {
    it('reads rates scaled by 10^12', () => {
      expect(parseRate('123.000000000000')).toBe(123000000000000n);
      expect(parseRate('0.5')).toBe(500000000000n);
      expect(parseRate('-1')).toBe(-1000000000000n);
      expect(parseRate('0.000000000001')).toBe(1n);
      expect(parseRate('-0.000000000001')).toBe(-1n);
    });

    it('gives 0n for zero and -0, and ignores trailing zeros', () => {
      expect(parseRate('0')).toBe(0n);
      expect(parseRate('-0.000000000000')).toBe(0n);
      expect(parseRate('1.0000000000000')).toBe(1000000000000n);
    });

    it('reads rates of any size', () => {
      expect(parseRate('123456789012345678901.5')).toBe(123456789012345678901500000000000n);
    });

    it('refuses a non-zero digit after the 12th decimal as too_precise', () => {
      expect(codeOf(() => parseRate('1.0000000000001'))).toBe('too_precise');
      expect(codeOf(() => parseRate('-0.0000000000001'))).toBe('too_precise');
    });

    it('refuses anything but decimal text as not_a_number', () => {
      const values: unknown[] = [
        'abc',
        '1e3',
        '',
        ' 1',
        '1 ',
        '.5',
        '5.',
        '+1',
        '0x10',
        '\u0661',
        null,
        1,
        undefined,
      ];
      for (const v of values) expect(codeOf(() => parseRate(v as string))).toBe('not_a_number');
    });
  });

  describe('formatRate', () => {
    it('always writes 12 decimals', () => {
      expect(formatRate(123000000000000n)).toBe('123.000000000000');
      expect(formatRate(1n)).toBe('0.000000000001');
      expect(formatRate(333333333333333n)).toBe('333.333333333333');
    });

    it('marks negatives and never writes -0.000000000000', () => {
      expect(formatRate(-500000000000n)).toBe('-0.500000000000');
      expect(formatRate(-1n)).toBe('-0.000000000001');
      expect(formatRate(0n)).toBe('0.000000000000');
      expect(formatRate(-0n)).toBe('0.000000000000');
    });

    it('is read back by parseRate', () => {
      for (const r of [0n, 1n, -1n, 123000000000000n, -987654321987654321n])
        expect(parseRate(formatRate(r))).toBe(r);
    });
  });

  describe('roundDiv', () => {
    it('rounds halves away from zero for every sign', () => {
      expect(roundDiv(5n, 2n)).toBe(3n);
      expect(roundDiv(-5n, 2n)).toBe(-3n);
      expect(roundDiv(5n, -2n)).toBe(-3n);
      expect(roundDiv(-5n, -2n)).toBe(3n);
    });

    it('rounds below and above the half to the nearest', () => {
      expect([roundDiv(4n, 3n), roundDiv(-4n, 3n), roundDiv(4n, -3n)]).toEqual([1n, -1n, -1n]);
      expect([roundDiv(2n, 3n), roundDiv(-2n, 3n), roundDiv(-2n, -3n)]).toEqual([1n, -1n, 1n]);
      expect([roundDiv(1n, 3n), roundDiv(-1n, 3n)]).toEqual([0n, 0n]);
    });

    it('is exact on whole quotients and zero', () => {
      expect([roundDiv(7n, 1n), roundDiv(-12n, 4n), roundDiv(0n, 5n), roundDiv(0n, -5n)]).toEqual([
        7n,
        -3n,
        0n,
        0n,
      ]);
    });

    it('works past the range of numbers', () => {
      expect(roundDiv(10n ** 40n + 5n, 10n)).toBe(10n ** 39n + 1n);
      expect(roundDiv(-(10n ** 40n) - 5n, 10n)).toBe(-(10n ** 39n) - 1n);
    });

    it('matches a reference on 1,000 seeded pairs', () => {
      const next = seeded(16_03);
      for (let i = 0; i < 1000; i++) {
        const n = BigInt(Math.floor((next() - 0.5) * 2e6));
        const d = BigInt(Math.floor((next() - 0.5) * 2e3)) || 7n;
        // Reference: sign(n * d) * floor((2|n| + |d|) / (2|d|)), the nearest with a tie going out.
        const an = n < 0n ? -n : n;
        const ad = d < 0n ? -d : d;
        const mag = (2n * an + ad) / (2n * ad);
        const ref = n < 0n !== d < 0n ? -mag : mag;
        expect(roundDiv(n, d)).toBe(ref);
      }
    });

    it('throws RangeError when dividing by zero', () => {
      expect(() => roundDiv(1n, 0n)).toThrow(RangeError);
      expect(() => roundDiv(0n, 0n)).toThrow(RangeError);
    });
  });

  describe('valueOf', () => {
    it('values a quantity at a whole unit price, half away from zero', () => {
      expect(valueOfQty(1500000n, 3n)).toBe(5n);
      expect(valueOfQty(-1500000n, 3n)).toBe(-5n);
      expect(valueOfQty(333333n, 3n)).toBe(1n);
      expect(valueOfQty(2000000n, 0n)).toBe(0n);
      expect(valueOfQty(1500000n, -3n)).toBe(-5n);
    });
  });

  describe('valueAtRate', () => {
    it('values a quantity at a rate, half away from zero', () => {
      expect(valueAtRate(1000000n, 333333333333333n)).toBe(333n);
      expect(valueAtRate(1500000n, 1000000000000n)).toBe(2n);
      expect(valueAtRate(-1500000n, 1000000000000n)).toBe(-2n);
      expect(valueAtRate(3000000n, 333333333333333n)).toBe(1000n);
      expect(valueAtRate(0n, 333333333333333n)).toBe(0n);
    });
  });

  describe('rateOf', () => {
    it('gives the rate of a value over a quantity, half away from zero', () => {
      expect(rateOf(1000n, 3000000n)).toBe(333333333333333n);
      expect(rateOf(-1000n, 3000000n)).toBe(-333333333333333n);
      expect(rateOf(2000n, 3000000n)).toBe(666666666666667n);
      expect(rateOf(667n, 2000000n)).toBe(333500000000000n);
      expect(rateOf(1000n, -3000000n)).toBe(-333333333333333n);
    });

    it('throws RangeError for a zero quantity', () => {
      expect(() => rateOf(1n, 0n)).toThrow(RangeError);
    });
  });

  describe('rateFromUnit', () => {
    it('gives the exact rate of a whole unit price', () => {
      expect(rateFromUnit(50n)).toBe(50000000000000n);
      expect(rateFromUnit(-7n)).toBe(-7000000000000n);
      expect(rateFromUnit(0n)).toBe(0n);
      expect(valueAtRate(2500000n, rateFromUnit(4n))).toBe(valueOfQty(2500000n, 4n));
    });
  });
}
