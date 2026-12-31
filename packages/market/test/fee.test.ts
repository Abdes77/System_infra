// @vitest-environment node
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { FEE_NONE, type FeeSchedule, feeOf } from '../src/index.ts';

const MOST = 1_000_000_000_000;

const part = (from: number, basisPoints: number, fixedMinor = 0) => ({
  from,
  basisPoints,
  fixedMinor,
});

const schedule = (
  parts: FeeSchedule['parts'],
  minMinor = 0,
  maxMinor: number | null = null,
): FeeSchedule => ({ format: 1, parts, minMinor, maxMinor });

describe('feeOf', () => {
  it('answers 0 for every amount of FEE_NONE', async () => {
    expect(FEE_NONE).toEqual({ format: 1, parts: [], minMinor: 0, maxMinor: 0 });
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: MOST }), async (n) => {
        expect(feeOf(FEE_NONE, n)).toBe(0);
      }),
    );
    for (const n of [1, 2, MOST - 1, MOST]) expect(feeOf(FEE_NONE, n)).toBe(0);
  });

  // 5 % and 100 once to 10,000; 3 % to 100,000; 1 % and 250 once above.
  const three = schedule([part(0, 500, 100), part(10_000, 300), part(100_000, 100, 250)]);

  it.each([
    [1, 100],
    [10, 101],
    [10_000, 600],
    [10_001, 600],
    [10_100, 603],
    [100_000, 3_300],
    [100_001, 3_550],
    [200_000, 4_550],
  ])('takes %i through three parts as %i', (amount, fee) => {
    expect(feeOf(three, amount)).toBe(fee);
  });

  it('rounds half up, once, at the end', () => {
    expect(feeOf(schedule([part(0, 5_000)]), 1)).toBe(1);
    expect(feeOf(schedule([part(0, 5_000)]), 3)).toBe(2);
    expect(feeOf(schedule([part(0, 4_999)]), 1)).toBe(0);
    expect(feeOf(schedule([part(0, 5_000), part(1, 5_000)]), 2)).toBe(1);
  });

  it('holds the fee between the least and the most', () => {
    const held = schedule([part(0, 1_000)], 50, 500);
    expect(feeOf(held, 1)).toBe(50);
    expect(feeOf(held, 2_000)).toBe(200);
    expect(feeOf(held, 1_000_000)).toBe(500);
    expect(feeOf(schedule([], 7), 1)).toBe(7);
  });

  it('loses nothing at 1,000,000,000,000', () => {
    expect(feeOf(schedule([part(0, 10_000)]), MOST)).toBe(MOST);
    expect(feeOf(schedule([part(0, 9_999)]), MOST)).toBe(999_900_000_000);
    expect(feeOf(schedule([part(0, 10_000)]), MOST - 1)).toBe(MOST - 1);
    expect(feeOf(schedule([part(0, 3_333)]), MOST - 1)).toBe(333_300_000_000);
  });

  it.each([0, -1, 1.5, MOST + 1, Number.NaN, Number.POSITIVE_INFINITY])(
    'is null for the amount %s',
    (amount) => {
      expect(feeOf(FEE_NONE, amount)).toBeNull();
    },
  );

  it.each([
    ['a first part above 0', schedule([part(1, 1)])],
    ['parts that do not rise', schedule([part(0, 1), part(0, 2)])],
    ['parts that fall', schedule([part(0, 1), part(10, 1), part(5, 1)])],
    ['basis points above 10,000', schedule([part(0, 10_001)])],
    ['basis points below 0', schedule([part(0, -1)])],
    ['half a basis point', schedule([part(0, 0.5)])],
    ['a from that is not whole', schedule([part(0, 1), part(1.5, 1)])],
    ['a fixed amount below 0', schedule([part(0, 1, -1)])],
    ['a fixed amount that is not whole', schedule([part(0, 1, 0.5)])],
    ['a least below 0', schedule([], -1)],
    ['a most that is not whole', schedule([], 0, 0.5)],
    ['a least above the most', schedule([], 2, 1)],
    ['another format', { ...schedule([]), format: 2 as 1 }],
    [
      'a fee no number holds',
      schedule([part(0, 0, Number.MAX_SAFE_INTEGER), part(1, 0, Number.MAX_SAFE_INTEGER)]),
    ],
  ])('is null for %s', (_name, bad) => {
    expect(feeOf(bad, 100)).toBeNull();
  });
});
