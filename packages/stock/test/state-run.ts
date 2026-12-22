// Registers the tests of `state.ts` (design part 16, section 4.1, rules 1 to 3 and 5; spec Q16.4).
// `state.test.ts` (happy-dom) and `state.node.test.ts` (node) both call it, so the two
// environments run the same fixed cases; each test first asserts its environment. Every expected
// value is worked by hand in the comment beside it. Quantities are scaled by 10^6, rates by 10^12,
// values are minor units.
import { beforeEach, describe, expect, it } from 'vitest';
import { stockKey as stockKeyFromIndex } from '../src/index.ts';
import {
  applyEntry,
  emptyState,
  inValue,
  MAX_VALUE,
  outValue,
  type StockState,
  stockKey,
  withinBounds,
  zeroRule,
} from '../src/state.ts';

const U = 1_000_000n; // one unit of quantity
const RU = 1_000_000_000_000n; // one minor unit per unit, as a rate
const L = 10n ** 15n; // QTY_LIMIT
// rateOf(1000, 3 units) = roundDiv(1000 × 10^18, 3 × 10^6) = 333333333333333.33… → 333333333333333
const R = 333_333_333_333_333n;
const FALLBACK = 50n * RU; // a standard cost of 50 minor units per unit

/** 3 units worth 1000 at their average. */
const stock = (): StockState => ({ qty: 3n * U, value: 1000n, rate: R });
/** 2 units short, worth −667 (an issue of 5 from `stock()` with negative stock allowed). */
const short = (): StockState => ({ qty: -2n * U, value: -667n, rate: R });

/** `typeof window` is `'object'` under happy-dom and `'undefined'` under node. */
export function registerStateTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('state basics', () => {
    it('has MAX_VALUE = Number.MAX_SAFE_INTEGER as a BigInt', () => {
      // 2^53 − 1 = 9007199254740991
      expect(MAX_VALUE).toBe(9_007_199_254_740_991n);
    });

    it('gives a fresh empty state on every call', () => {
      // { 0, 0, null }, two distinct objects
      const a = emptyState();
      expect(a).toEqual({ qty: 0n, value: 0n, rate: null });
      expect(emptyState()).not.toBe(a);
    });

    it('keys a product in a warehouse as warehouse|product', () => {
      // `${'W1'}|${'P9'}` = 'W1|P9'; the index exports the same function
      expect(stockKey('W1', 'P9')).toBe('W1|P9');
      expect(stockKeyFromIndex('', '')).toBe('|');
      expect(stockKeyFromIndex).toBe(stockKey);
    });
  });

  describe('rule 1: out', () => {
    it('values a full issue at the whole value and leaves value 0', () => {
      // q = Q = 3: value V = 1000; applied (−3, −1000) → (0, 0), rate unchanged (Q' = 0, out)
      expect(outValue(stock(), 3n * U, false, null)).toEqual({ ok: true, value: 1000n });
      const after = applyEntry(stock(), -3n * U, -1000n);
      expect(after).toEqual({ qty: 0n, value: 0n, rate: R });
      expect(zeroRule(after).revaluation).toBeNull();
    });

    it('rounds a partial issue down on a positive value', () => {
      // 1 × 1000 / 3 = 333.33 → 333
      expect(outValue(stock(), U, false, null)).toEqual({ ok: true, value: 333n });
    });

    it('rounds a partial issue up on a positive value', () => {
      // 2 × 1000 / 3 = 666.67 → 667
      expect(outValue(stock(), 2n * U, false, null)).toEqual({ ok: true, value: 667n });
    });

    it('rounds a partial issue on a negative value, both ways', () => {
      // 1 × (−1000) / 3 = −333.33 → −333; 2 × (−1000) / 3 = −666.67 → −667
      const s: StockState = { qty: 3n * U, value: -1000n, rate: -R };
      expect(outValue(s, U, false, null)).toEqual({ ok: true, value: -333n });
      expect(outValue(s, 2n * U, false, null)).toEqual({ ok: true, value: -667n });
    });

    it('rounds a half away from zero on both signs', () => {
      // 1 × 5 / 2 = 2.5 → 3; 1 × (−5) / 2 = −2.5 → −3
      expect(outValue({ qty: 2n * U, value: 5n, rate: null }, U, false, null)).toEqual({
        ok: true,
        value: 3n,
      });
      expect(outValue({ qty: 2n * U, value: -5n, rate: null }, U, false, null)).toEqual({
        ok: true,
        value: -3n,
      });
    });

    it('values a fractional quantity', () => {
      // 0.5 × 1000 / 3 = 166.67 → 167
      expect(outValue(stock(), U / 2n, false, null)).toEqual({ ok: true, value: 167n });
    });

    it('empties a stock of value 10 and quantity 3 in three issues summing to exactly 10', () => {
      // (3, 10): 1 × 10 / 3 = 3.33 → 3, state (2, 7), rate 7/2 = 3.5
      // (2, 7):  1 × 7 / 2 = 3.5 → 4,  state (1, 3), rate 3
      // (1, 3):  q = Q → 3,            state (0, 0), rate unchanged 3; 3 + 4 + 3 = 10
      let s: StockState = { qty: 3n * U, value: 10n, rate: null };
      const values: bigint[] = [];
      const rates: (bigint | null)[] = [];
      for (let i = 0; i < 3; i++) {
        const out = outValue(s, U, false, null);
        if (!out.ok) throw new Error('the issue was refused');
        values.push(out.value);
        s = applyEntry(s, -U, -out.value);
        rates.push(s.rate);
      }
      expect(values).toEqual([3n, 4n, 3n]);
      expect(values.reduce((a, b) => a + b, 0n)).toBe(10n);
      expect(rates).toEqual([3_500_000_000_000n, 3n * RU, 3n * RU]);
      expect(s).toEqual({ qty: 0n, value: 0n, rate: 3n * RU });
    });

    it('refuses negative stock with a positive available quantity', () => {
      // 5 > 3, not allowed: available = Q = 3
      expect(outValue(stock(), 5n * U, false, null)).toEqual({
        ok: false,
        code: 'insufficient_stock',
        available: 3n * U,
      });
    });

    it('refuses negative stock with a negative available quantity, as it is', () => {
      // 1 > −2, not allowed: available = Q = −2
      expect(outValue(short(), U, false, null)).toEqual({
        ok: false,
        code: 'insufficient_stock',
        available: -2n * U,
      });
    });

    it('refuses before it looks for a cost', () => {
      // empty, no rate, no fallback, not allowed: insufficient_stock (available 0), not no_cost
      expect(outValue(emptyState(), U, false, null)).toEqual({
        ok: false,
        code: 'insufficient_stock',
        available: 0n,
      });
    });

    it('allows negative stock: the stock on hand at its value, the rest at the rate', () => {
      // 1000 for the 3 on hand + valueAtRate(2, R) = 666.666666666666 → 667; total 1667
      expect(outValue(stock(), 5n * U, true, null)).toEqual({ ok: true, value: 1667n });
    });

    it('allows going further negative: everything at the rate, the rate before the fallback', () => {
      // Q = −2 ≤ 0: nothing on hand; valueAtRate(1, R) = 333.33 → 333 (fallback 50 not used)
      expect(outValue(short(), U, true, null)).toEqual({ ok: true, value: 333n });
      expect(outValue(short(), U, true, FALLBACK)).toEqual({ ok: true, value: 333n });
    });

    it('allows negative stock at the fallback rate when there is no rate', () => {
      // empty: valueAtRate(1, 50) = 50; (2, 90, null) out 3: 90 + valueAtRate(1, 50) = 140
      expect(outValue(emptyState(), U, true, FALLBACK)).toEqual({ ok: true, value: 50n });
      const s: StockState = { qty: 2n * U, value: 90n, rate: null };
      expect(outValue(s, 3n * U, true, FALLBACK)).toEqual({ ok: true, value: 140n });
    });

    it('says no_cost when negative stock is allowed and there is no rate and no fallback', () => {
      // empty, out 1: no r, no fallback; (2, 90, null) out 3: the 1 beyond has no rate
      expect(outValue(emptyState(), U, true, null)).toEqual({ ok: false, code: 'no_cost' });
      const s: StockState = { qty: 2n * U, value: 90n, rate: null };
      expect(outValue(s, 3n * U, true, null)).toEqual({ ok: false, code: 'no_cost' });
    });

    it('needs no rate for an issue within the stock on hand', () => {
      // (2, 90, null) out 1: 1 × 90 / 2 = 45, no rate needed
      expect(outValue({ qty: 2n * U, value: 90n, rate: null }, U, false, null)).toEqual({
        ok: true,
        value: 45n,
      });
    });

    it('returns a signed value for a negative stock value', () => {
      // (1, −667): q = Q → V = −667; the caller writes (−1, +667)
      expect(outValue({ qty: U, value: -667n, rate: -667n * RU }, U, false, null)).toEqual({
        ok: true,
        value: -667n,
      });
    });

    it('refuses a quantity that is not positive', () => {
      // q = 0 and q = −1 are not goods going out
      expect(() => outValue(stock(), 0n, false, null)).toThrow(RangeError);
      expect(() => outValue(stock(), -U, true, R)).toThrow(RangeError);
    });
  });

  describe('rule 2: in without a receipt value', () => {
    it('values at the line unit cost', () => {
      // valueOf(1, 7) = 7; valueOf(1.5, 7) = 10.5 → 11
      expect(inValue(stock(), U, 7n, null)).toEqual({ ok: true, value: 7n });
      expect(inValue(stock(), (3n * U) / 2n, 7n, FALLBACK)).toEqual({ ok: true, value: 11n });
    });

    it('takes a unit cost of 0 as given', () => {
      // valueOf(2, 0) = 0, not the rate's 667
      expect(inValue(stock(), 2n * U, 0n, FALLBACK)).toEqual({ ok: true, value: 0n });
    });

    it('values at the rate when there is no unit cost, before the fallback', () => {
      // valueAtRate(1, R) = 333.33 → 333; valueAtRate(2, R) = 666.67 → 667
      expect(inValue(stock(), U, null, FALLBACK)).toEqual({ ok: true, value: 333n });
      expect(inValue(stock(), 2n * U, undefined, null)).toEqual({ ok: true, value: 667n });
    });

    it('values at the fallback rate when there is no unit cost and no rate', () => {
      // valueAtRate(2, 50) = 100
      expect(inValue(emptyState(), 2n * U, undefined, FALLBACK)).toEqual({ ok: true, value: 100n });
    });

    it('says no_cost with no unit cost, no rate and no fallback', () => {
      // nothing to value it at
      expect(inValue(emptyState(), U, null, null)).toEqual({ ok: false, code: 'no_cost' });
      expect(inValue(emptyState(), U, undefined, null)).toEqual({ ok: false, code: 'no_cost' });
    });

    it('refuses a quantity that is not positive', () => {
      // q = 0 and q = −1 are not goods coming in
      expect(() => inValue(stock(), 0n, 7n, null)).toThrow(RangeError);
      expect(() => inValue(stock(), -U, 7n, null)).toThrow(RangeError);
    });
  });

  describe('rule 3: applying an entry', () => {
    it('sets the rate of a receipt into nothing', () => {
      // (0, 0) + (3, 1000) = (3, 1000), rate 1000 / 3 = R
      expect(applyEntry(emptyState(), 3n * U, 1000n)).toEqual(stock());
    });

    it('recomputes the rate after a partial issue', () => {
      // (3, 1000) + (−1, −333) = (2, 667), rate 667 / 2 = 333.5
      expect(applyEntry(stock(), -U, -333n)).toEqual({
        qty: 2n * U,
        value: 667n,
        rate: 333_500_000_000_000n,
      });
    });

    it('keeps the rate after an out-entry into negative stock', () => {
      // (3, 1000) + (−5, −1667) = (−2, −667); Q' ≤ 0 after an out-entry: rate stays R
      expect(applyEntry(stock(), -5n * U, -1667n)).toEqual(short());
    });

    it('takes the entry rate after an in-entry that leaves stock negative', () => {
      // (−2, −667) + (1, 350) = (−1, −317); Q' ≤ 0 after an in-entry: rateOf(350, 1) = 350
      expect(applyEntry(short(), U, 350n)).toEqual({
        qty: -U,
        value: -317n,
        rate: 350n * RU,
      });
    });

    it('brings a receipt into negative stock to exactly 0, then the zero rule revalues', () => {
      // (−2, −667) + (2, 700) = (0, 33), rate rateOf(700, 2) = 350
      // zero rule: entry (0, −33), state (0, 0), rate kept 350
      const after = applyEntry(short(), 2n * U, 700n);
      expect(after).toEqual({ qty: 0n, value: 33n, rate: 350n * RU });
      expect(zeroRule(after)).toEqual({
        state: { qty: 0n, value: 0n, rate: 350n * RU },
        revaluation: -33n,
      });
    });

    it('revalues upward when a cheap receipt brings negative stock to 0', () => {
      // (−2, −667) + (2, 600) = (0, −67), rate 600 / 2 = 300; zero rule: entry (0, +67)
      const after = applyEntry(short(), 2n * U, 600n);
      expect(after).toEqual({ qty: 0n, value: -67n, rate: 300n * RU });
      expect(zeroRule(after)).toEqual({
        state: { qty: 0n, value: 0n, rate: 300n * RU },
        revaluation: 67n,
      });
    });

    it('gives a negative value and rate after a receipt of value 0 into negative stock', () => {
      // (−2, −667) + (3, 0) = (1, −667), Q' > 0: rate −667 / 1 = −667
      // then out 1: q = Q → V = −667 (signed)
      const after = applyEntry(short(), 3n * U, 0n);
      expect(after).toEqual({ qty: U, value: -667n, rate: -667n * RU });
      expect(outValue(after, U, false, null)).toEqual({ ok: true, value: -667n });
    });

    it('recomputes the rate of a quantity-0 entry on stock', () => {
      // (3, 1000) + (0, 500) = (3, 1500), rate 1500 / 3 = 500
      expect(applyEntry(stock(), 0n, 500n)).toEqual({
        qty: 3n * U,
        value: 1500n,
        rate: 500n * RU,
      });
    });

    it('keeps the rate of a quantity-0 entry at 0', () => {
      // (0, 33) + (0, −33) = (0, 0); Q' = 0, q = 0: rate stays R
      expect(applyEntry({ qty: 0n, value: 33n, rate: R }, 0n, -33n)).toEqual({
        qty: 0n,
        value: 0n,
        rate: R,
      });
    });

    it('never mutates its input', () => {
      // the input stays (3, 1000, R); the result is a new object
      const s = stock();
      const after = applyEntry(s, -U, -333n);
      expect(s).toEqual(stock());
      expect(after).not.toBe(s);
    });
  });

  describe('the zero rule', () => {
    it('leaves a state with quantity alone, as the same object', () => {
      // Q = 3 ≠ 0 and Q = −2 ≠ 0: no revaluation
      const s = stock();
      expect(zeroRule(s)).toEqual({ state: s, revaluation: null });
      expect(zeroRule(s).state).toBe(s);
      expect(zeroRule(short()).revaluation).toBeNull();
    });

    it('leaves a state of nothing worth nothing alone', () => {
      // (0, 0): no revaluation
      const s = emptyState();
      expect(zeroRule(s)).toEqual({ state: s, revaluation: null });
    });
  });

  describe('rule 5: bounds', () => {
    it('accepts a state one unit inside the bounds', () => {
      // |Q| = 10^15 − 1 < 10^15 and |V| = 2^53 − 1 ≤ MAX_VALUE
      expect(withinBounds({ qty: L - 1n, value: MAX_VALUE, rate: null })).toBe(true);
      expect(withinBounds({ qty: -(L - 1n), value: -MAX_VALUE, rate: null })).toBe(true);
    });

    it('refuses a state one unit outside the bounds', () => {
      // |Q| = 10^15 is not < 10^15; |V| = 2^53 > MAX_VALUE
      expect(withinBounds({ qty: L, value: 0n, rate: null })).toBe(false);
      expect(withinBounds({ qty: -L, value: 0n, rate: null })).toBe(false);
      expect(withinBounds({ qty: 0n, value: MAX_VALUE + 1n, rate: null })).toBe(false);
      expect(withinBounds({ qty: 0n, value: -(MAX_VALUE + 1n), rate: null })).toBe(false);
    });
  });
}
