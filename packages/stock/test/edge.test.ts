// The edges of @erp/stock (T16VS06): inputs a JavaScript caller can really send (wrong types,
// numbers where `BigInt`s belong, `-0`, frozen objects, odd text, an unknown kind) and the largest
// figures the bounds allow, each with its defined answer, plus the public surface of design 4.1.
// One `describe` per function. Runs in the `browser` project (happy-dom); the timing probes are in
// `edge.node.test.ts`. Hand-worked values are in the comments; the large literals were computed
// with exact rational arithmetic outside this code (half away from zero).
import { describe, expect, it } from 'vitest';
import * as stock from '../src/index.ts';
import {
  formatQty,
  formatRate,
  type PlanEntry,
  type PlanInput,
  parseQty,
  parseRate,
  planMove,
  planReversal,
  QTY_LIMIT,
  qtyToNumber,
  rateFromUnit,
  rateOf,
  roundDiv,
  StockMathError,
  stockKey,
  valueAtRate,
  valueOf as valueOfQty,
} from '../src/index.ts';

const U = 1_000_000n; // one unit of quantity
const M = BigInt(Number.MAX_SAFE_INTEGER); // MAX_VALUE, the largest value in minor units
const L1 = QTY_LIMIT - 1n; // the largest quantity in size
const R500 = 500_000_000_000_000n; // 500 minor units per unit as a rate (10^12)

/** A value a JavaScript caller can send although the types refuse it. */
function js<T>(v: unknown): T {
  return v as T;
}

/** The code of the StockMathError `fn` throws; fails when it throws nothing or something else. */
function codeOf(fn: () => unknown): StockMathError['code'] {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(StockMathError);
    return (error as StockMathError).code;
  }
  throw new Error('no error thrown');
}

/** Freezes an object and everything it holds. */
function deepFreeze<T>(v: T): T {
  if (typeof v === 'object' && v !== null) {
    for (const x of Object.values(v)) deepFreeze(x);
    Object.freeze(v);
  }
  return v;
}

function move(over: Partial<PlanInput>): PlanInput {
  return {
    kind: 'receipt',
    warehouse: 'w',
    lines: [],
    balances: {},
    allowNegative: {},
    fallbackRate: {},
    ...over,
  };
}

const EMPTY = { entries: [], balances: {}, lines: {}, total: 0n, issues: [] };

describe('the public surface (design 4.1)', () => {
  it('exports exactly the 17 values by name and none of the internal helpers', () => {
    expect(Object.keys(stock).sort()).toEqual(
      [
        'QTY_LIMIT',
        'QTY_SCALE',
        'RATE_SCALE',
        'StockMathError',
        'formatQty',
        'formatRate',
        'parseQty',
        'parseRate',
        'planMove',
        'planReversal',
        'qtyToNumber',
        'rateFromUnit',
        'rateOf',
        'roundDiv',
        'stockKey',
        'valueAtRate',
        'valueOf',
      ].sort(),
    );
    for (const internal of ['emptyState', 'outValue', 'inValue', 'MAX_VALUE', 'requireBigInt'])
      expect(Object.hasOwn(stock, internal)).toBe(false);
  });
});

describe('parseQty', () => {
  it('refuses Unicode digits as not_a_number', () => {
    for (const s of ['١٢', '１２', '߁', '1٫5', '𝟏'])
      expect(codeOf(() => parseQty(s))).toBe('not_a_number');
  });

  it('refuses a no-break space or any white space as not_a_number', () => {
    for (const s of ['1\u00a0000', '\u00a01', '1\u00a0', '1\u202f000', ' 1', '1 ', '1\n', '\t1'])
      expect(codeOf(() => parseQty(s))).toBe('not_a_number');
  });

  it("refuses '1_000', '0x10' and other number syntax as not_a_number", () => {
    for (const s of ['1_000', '0x10', '0b1', '0o7', '+1', '.5', '5.', '1e', 'Infinity', 'NaN', ''])
      expect(codeOf(() => parseQty(s))).toBe('not_a_number');
  });

  it("judges '1e400' out_of_range, '1e-400' too_precise and '0e400' as 0", () => {
    expect(codeOf(() => parseQty('1e400'))).toBe('out_of_range');
    expect(codeOf(() => parseQty('-1e400'))).toBe('out_of_range');
    expect(codeOf(() => parseQty('1e-400'))).toBe('too_precise');
    expect(parseQty('0e400')).toBe(0n);
  });

  it('judges Number.MIN_VALUE too_precise and Number.MAX_VALUE out_of_range, both signs', () => {
    expect(codeOf(() => parseQty(Number.MIN_VALUE))).toBe('too_precise');
    expect(codeOf(() => parseQty(-Number.MIN_VALUE))).toBe('too_precise');
    expect(codeOf(() => parseQty(Number.MAX_VALUE))).toBe('out_of_range');
    expect(codeOf(() => parseQty(-Number.MAX_VALUE))).toBe('out_of_range');
  });

  it("reads -0, '-0', '-0.000' and '-0e5' as 0n, which prints '0'", () => {
    for (const v of [-0, '-0', '-0.000', '-0e5']) {
      expect(parseQty(v)).toBe(0n);
      expect(formatQty(parseQty(v))).toBe('0');
    }
  });

  it('refuses a BigInt, a boxed number and other non-numbers from JavaScript as not_a_number', () => {
    for (const v of [1n, 0n, Object(1), new String('1'), null, undefined, true, [1], {}])
      expect(codeOf(() => parseQty(js<number>(v)))).toBe('not_a_number');
  });

  it('reads one unit inside the limit and refuses one unit outside, both signs', () => {
    expect(parseQty('999999999.999999')).toBe(L1);
    expect(parseQty('-999999999.999999')).toBe(-L1);
    expect(parseQty(999999999.999999)).toBe(L1);
    expect(codeOf(() => parseQty('1000000000'))).toBe('out_of_range');
    expect(codeOf(() => parseQty('-1000000000'))).toBe('out_of_range');
    expect(codeOf(() => parseQty('999999999.9999999'))).toBe('too_precise');
  });
});

describe('parseRate', () => {
  it('refuses Unicode digits and a no-break space as not_a_number', () => {
    for (const s of ['١٢', '１２', '1\u00a0000', '1.5\u00a0', ' 1', '1\n'])
      expect(codeOf(() => parseRate(s))).toBe('not_a_number');
  });

  it("refuses '1_000', '0x10', '1e400' and every exponent as not_a_number", () => {
    for (const s of ['1_000', '0x10', '1e400', '1e3', '1E-3', '+1', '.5', '5.', ''])
      expect(codeOf(() => parseRate(s))).toBe('not_a_number');
  });

  it('refuses numbers, Number.MIN_VALUE, Number.MAX_VALUE and -0 included, as not_a_number', () => {
    for (const v of [Number.MIN_VALUE, Number.MAX_VALUE, -0, 0, 1.5])
      expect(codeOf(() => parseRate(js<string>(v)))).toBe('not_a_number');
  });

  it('refuses a BigInt passed from JavaScript as not_a_number', () => {
    for (const v of [1n, 0n, -1n])
      expect(codeOf(() => parseRate(js<string>(v)))).toBe('not_a_number');
  });

  it("reads '-0' and '-0.000000000000' as 0n, which prints without a sign", () => {
    expect(parseRate('-0')).toBe(0n);
    expect(parseRate('-0.000000000000000')).toBe(0n);
    expect(formatRate(parseRate('-0'))).toBe('0.000000000000');
    expect(codeOf(() => parseRate('-0.0000000000001'))).toBe('too_precise');
  });

  it('reads a 400-digit rate exactly (no size limit)', () => {
    const nines = '9'.repeat(400);
    expect(parseRate(nines)).toBe(BigInt(nines + '0'.repeat(12)));
    expect(parseRate(`-${nines}.5`)).toBe(-BigInt(`${nines}5${'0'.repeat(11)}`));
  });
});

describe('formatQty', () => {
  it("never prints '-0': -0n and results that round to 0 from below print '0'", () => {
    expect(formatQty(-0n)).toBe('0');
    expect(formatQty(roundDiv(-1n, 3n))).toBe('0'); // −0.33 rounds to 0n
    expect(formatQty(valueOfQty(-1n, 1n))).toBe('0'); // roundDiv(−1, 10^6) = 0n
    expect(formatQty(-1n)).toBe('-0.000001');
  });

  it('writes one unit inside and outside QTY_LIMIT, both signs, without checking the limit', () => {
    expect(formatQty(L1)).toBe('999999999.999999');
    expect(formatQty(-L1)).toBe('-999999999.999999');
    expect(formatQty(QTY_LIMIT)).toBe('1000000000');
    expect(formatQty(-QTY_LIMIT)).toBe('-1000000000');
  });

  it('throws RangeError for a number or text where the BigInt belongs', () => {
    for (const v of [5, -0, '5', null]) expect(() => formatQty(js<bigint>(v))).toThrow(RangeError);
  });
});

describe('formatRate', () => {
  it("never prints '-0.000000000000'", () => {
    expect(formatRate(-0n)).toBe('0.000000000000');
    expect(formatRate(rateOf(-1n, 3n * 10n ** 18n))).toBe('0.000000000000'); // −0.33 → 0n
    expect(formatRate(-1n)).toBe('-0.000000000001');
  });

  it('writes the largest rate of a whole MAX_VALUE price, both signs', () => {
    expect(formatRate(rateFromUnit(M))).toBe('9007199254740991.000000000000');
    expect(formatRate(-rateFromUnit(M))).toBe('-9007199254740991.000000000000');
  });

  it('throws RangeError for a number where the BigInt belongs', () => {
    for (const v of [5, -0, '5']) expect(() => formatRate(js<bigint>(v))).toThrow(RangeError);
  });
});

describe('qtyToNumber', () => {
  it('gives 0, never -0, for -0n and results that round to 0 from below', () => {
    expect(Object.is(qtyToNumber(-0n), 0)).toBe(true);
    expect(Object.is(qtyToNumber(roundDiv(-1n, 3n)), 0)).toBe(true);
    expect(qtyToNumber(-1n)).toBe(-0.000001);
  });

  it('is exact one unit inside QTY_LIMIT and refuses one unit outside, both signs', () => {
    expect(qtyToNumber(L1)).toBe(999999999.999999);
    expect(qtyToNumber(-L1)).toBe(-999999999.999999);
    expect(codeOf(() => qtyToNumber(QTY_LIMIT))).toBe('out_of_range');
    expect(codeOf(() => qtyToNumber(-QTY_LIMIT))).toBe('out_of_range');
  });

  it('throws RangeError for a number where the BigInt belongs', () => {
    for (const v of [5, 1e300, '5']) expect(() => qtyToNumber(js<bigint>(v))).toThrow(RangeError);
  });
});

describe('roundDiv', () => {
  // P = (10^15 − 1) × (2^53 − 1) = 9007199254740981992800745259009
  const P = L1 * M;

  it('stays exact at the largest product the bounds allow, all four signs', () => {
    expect(P).toBe(9007199254740981992800745259009n);
    // P / 7 = 1286742750677283141828677894144.14…, rounds down in size
    const q = 1286742750677283141828677894144n;
    expect(roundDiv(P, 7n)).toBe(q);
    expect(roundDiv(-P, 7n)).toBe(-q);
    expect(roundDiv(P, -7n)).toBe(-q);
    expect(roundDiv(-P, -7n)).toBe(q);
  });

  it('rounds an exact half away from zero at that size, both signs', () => {
    expect(roundDiv(2n * P + 1n, 2n)).toBe(P + 1n);
    expect(roundDiv(-(2n * P + 1n), 2n)).toBe(-(P + 1n));
    expect(roundDiv(2n * P + 1n, -2n)).toBe(-(P + 1n));
    expect(roundDiv(2n * P - 1n, 2n)).toBe(P); // P − 0.5 → P
  });

  it('throws RangeError for a number in either place, before any arithmetic', () => {
    expect(() => roundDiv(js<bigint>(5), 2n)).toThrow(RangeError);
    expect(() => roundDiv(5n, js<bigint>(2))).toThrow(RangeError);
    expect(() => roundDiv(js<bigint>(4), js<bigint>(2))).toThrow(RangeError);
  });
});

describe('valueOf', () => {
  it('is exact for the largest quantity at a MAX_VALUE price, all four signs', () => {
    // roundDiv(P, 10^6): P = …745259009, the remainder 259009 is under a half
    const v = 9007199254740981992800745n;
    expect(valueOfQty(L1, M)).toBe(v);
    expect(valueOfQty(-L1, M)).toBe(-v);
    expect(valueOfQty(L1, -M)).toBe(-v);
    expect(valueOfQty(-L1, -M)).toBe(v);
  });

  it('throws RangeError for a number where a BigInt belongs', () => {
    expect(() => valueOfQty(js<bigint>(1), 1n)).toThrow(RangeError);
    expect(() => valueOfQty(1n, js<bigint>(1))).toThrow(RangeError);
  });
});

describe('valueAtRate', () => {
  it('is exact for the largest quantity at the largest rates, all four signs', () => {
    // roundDiv(P, 10^18) = 9007199254741 (P / 10^18 = 9007199254740.98…)
    expect(valueAtRate(L1, M)).toBe(9007199254741n);
    expect(valueAtRate(-L1, M)).toBe(-9007199254741n);
    expect(valueAtRate(L1, -M)).toBe(-9007199254741n);
    expect(valueAtRate(-L1, -M)).toBe(9007199254741n);
    // at rateFromUnit(M) = M × 10^12 it equals valueOf(L1, M)
    expect(valueAtRate(L1, rateFromUnit(M))).toBe(9007199254740981992800745n);
    expect(valueAtRate(-L1, rateFromUnit(M))).toBe(-9007199254740981992800745n);
  });

  it('throws RangeError for a number where a BigInt belongs', () => {
    expect(() => valueAtRate(js<bigint>(1), R500)).toThrow(RangeError);
    expect(() => valueAtRate(U, js<bigint>(500))).toThrow(RangeError);
  });
});

describe('rateOf', () => {
  it('is exact for MAX_VALUE over the largest and the smallest quantity, all four signs', () => {
    // roundDiv(M × 10^18, 10^15 − 1) = 9007199254741000007 (…000007.01…)
    const r = 9007199254741000007n;
    expect(rateOf(M, L1)).toBe(r);
    expect(rateOf(-M, L1)).toBe(-r);
    expect(rateOf(M, -L1)).toBe(-r);
    expect(rateOf(-M, -L1)).toBe(r);
    expect(rateOf(M, 1n)).toBe(9007199254740991000000000000000000n);
    expect(rateOf(-M, 1n)).toBe(-9007199254740991000000000000000000n);
  });

  it('throws RangeError for a number where a BigInt belongs, and for a quantity of 0n', () => {
    expect(() => rateOf(js<bigint>(1000), 2n * U)).toThrow(RangeError);
    expect(() => rateOf(1000n, js<bigint>(2))).toThrow(RangeError);
    expect(() => rateOf(1000n, js<bigint>(0))).toThrow(RangeError);
  });
});

describe('rateFromUnit', () => {
  it('is exact for MAX_VALUE, both signs, and refuses a number with RangeError', () => {
    expect(rateFromUnit(M)).toBe(9007199254740991000000000000n);
    expect(rateFromUnit(-M)).toBe(-9007199254740991000000000000n);
    expect(rateFromUnit(-0n)).toBe(0n);
    expect(() => rateFromUnit(js<bigint>(5))).toThrow(RangeError);
  });
});

describe('stockKey', () => {
  it("refuses a '|' in the warehouse or the product with RangeError (the key would be ambiguous)", () => {
    // 'a|b' + 'c' and 'a' + 'b|c' would both be 'a|b|c'
    expect(() => stockKey('a|b', 'c')).toThrow(RangeError);
    expect(() => stockKey('a', 'b|c')).toThrow(RangeError);
    expect(() => stockKey('|', '')).toThrow(RangeError);
    expect(stockKey('a', 'b')).toBe('a|b');
  });

  it('refuses an id that is not a string with RangeError', () => {
    expect(() => stockKey(js<string>(1), 'p')).toThrow(RangeError);
    expect(() => stockKey('w', js<string>(undefined))).toThrow(RangeError);
  });
});

describe('planMove', () => {
  // w|p holds 2 units at 1000 minor units, rate 1000 × 10^18 / (2 × 10^6) = 500 × 10^12
  const held = { 'w|p': { qty: 2n * U, value: 1000n, rate: R500 } };

  it('plans a deep-frozen input (lines and balances included) and returns unfrozen results', () => {
    const input = deepFreeze(
      move({ kind: 'issue', lines: [{ key: 'l1', product: 'p', qty: U }], balances: held }),
    );
    const r = planMove(input);
    // out of 1 of 2 units: roundDiv(1 × 1000, 2) = 500; after (1 unit, 500), rate 500 × 10^12
    expect(r).toEqual({
      entries: [
        {
          line: 'l1',
          warehouse: 'w',
          product: 'p',
          qty: -U,
          value: -500n,
          type: 'move',
          qtyAfter: U,
          valueAfter: 500n,
        },
      ],
      balances: { 'w|p': { qty: U, value: 500n, rate: R500 } },
      lines: { l1: { delta: -U, value: -500n } },
      total: -500n,
      issues: [],
    });
    expect(Object.isFrozen(r.balances['w|p'])).toBe(false);
    expect(Object.isFrozen(r.entries)).toBe(false);
    expect(input.balances['w|p']).toEqual({ qty: 2n * U, value: 1000n, rate: R500 });
  });

  it('throws RangeError for a number where a BigInt belongs in a field the kind uses', () => {
    const bad = (kind: PlanInput['kind'], line: Record<string, unknown>) => () =>
      planMove(move({ kind, toWarehouse: 'x', lines: [js({ key: 'l1', product: 'p', ...line })] }));
    expect(bad('receipt', { qty: 5, value: 100n })).toThrow(RangeError);
    expect(bad('receipt', { qty: U, value: 100 })).toThrow(RangeError);
    expect(bad('issue', { qty: 1 })).toThrow(RangeError);
    expect(bad('transfer', { qty: '1' })).toThrow(RangeError);
    expect(bad('adjustment', { qty: U, unitCost: 1 })).toThrow(RangeError);
    expect(bad('count', { counted: 0 })).toThrow(RangeError);
  });

  it('ignores a number in a field the kind does not use', () => {
    // an issue does not read value or unitCost; the plan is the one of the frozen-input test
    const r = planMove(
      move({
        kind: 'issue',
        lines: [js({ key: 'l1', product: 'p', qty: U, value: 7, unitCost: 'x' })],
        balances: held,
      }),
    );
    expect(r.issues).toEqual([]);
    expect(r.total).toBe(-500n);
  });

  it('throws RangeError for a balance, fallback rate or allowNegative of the wrong type it reads', () => {
    const line = [{ key: 'l1', product: 'p', qty: U }];
    const issue = (over: Partial<PlanInput>) => () =>
      planMove(move({ kind: 'issue', lines: line, ...over }));
    expect(issue({ balances: js({ 'w|p': { qty: 2, value: 1000n, rate: null } }) })).toThrow(
      RangeError,
    );
    expect(issue({ balances: js({ 'w|p': { qty: 2n * U, value: 1000n } }) })).toThrow(RangeError);
    expect(issue({ balances: js({ 'w|p': null }) })).toThrow(RangeError);
    expect(issue({ allowNegative: js({ w: 'yes' }), balances: held })).toThrow(RangeError);
    // empty stock, negatives allowed, no rate: the fallback is read
    expect(issue({ allowNegative: { w: true }, fallbackRate: js({ p: 500 }) })).toThrow(RangeError);
    expect(issue({ balances: js(undefined) })).toThrow(RangeError);
    expect(() => planMove(js(null))).toThrow(RangeError);
  });

  it('reads allowNegative null as absent (false), so stock may not go negative', () => {
    const r = planMove(
      move({
        kind: 'issue',
        lines: [{ key: 'l1', product: 'p', qty: 3n * U }],
        balances: held,
        allowNegative: js({ w: null }),
      }),
    );
    expect(r.issues).toEqual([{ line: 'l1', code: 'insufficient_stock', available: 2n * U }]);
  });

  it('throws RangeError for an unknown kind', () => {
    for (const kind of ['sale', 'Receipt', '', undefined, 1])
      expect(() =>
        planMove(move({ kind: js(kind), lines: [{ key: 'l1', product: 'p', qty: U, value: 1n }] })),
      ).toThrow(RangeError);
  });

  it('gives an empty plan with no issue for no lines; a transfer still reports its move issue', () => {
    for (const kind of ['receipt', 'issue', 'adjustment', 'count'] as const)
      expect(planMove(move({ kind, lines: [] }))).toEqual(EMPTY);
    expect(planMove(move({ kind: 'transfer', toWarehouse: 'x', lines: [] }))).toEqual(EMPTY);
    expect(planMove(move({ kind: 'transfer', lines: [] }))).toEqual({
      ...EMPTY,
      issues: [{ line: '', code: 'to_warehouse_required' }],
    });
  });

  it("throws RangeError for a product of '', a line key of '' or a warehouse of ''", () => {
    const receipt = (warehouse: string, key: string, product: unknown) => () =>
      planMove(move({ warehouse, lines: [js({ key, product, qty: U, value: 1n })] }));
    expect(receipt('w', 'l1', '')).toThrow(RangeError);
    expect(receipt('w', 'l1', undefined)).toThrow(RangeError);
    expect(receipt('w', 'l1', 7)).toThrow(RangeError);
    expect(receipt('w', '', 'p')).toThrow(RangeError);
    expect(receipt('', 'l1', 'p')).toThrow(RangeError);
    expect(() => planMove(move({ lines: js([null]) }))).toThrow(RangeError);
    expect(() => planMove(move({ lines: js('l1') }))).toThrow(RangeError);
  });

  it('leaves balances of keys no line names out of the result', () => {
    const r = planMove(
      move({
        kind: 'issue',
        lines: [{ key: 'l1', product: 'p', qty: U }],
        balances: {
          ...held,
          'w|q': { qty: U, value: 5n, rate: 5_000_000_000_000n },
          'x|p': { qty: U, value: 5n, rate: 5_000_000_000_000n },
          // a key no line names is not read, so even a malformed one does no harm
          'w|z': js({ qty: 1, value: 'x' }),
        },
      }),
    );
    expect(Object.keys(r.balances)).toEqual(['w|p']);
    expect(r.balances['w|p']).toEqual({ qty: U, value: 500n, rate: R500 });
  });

  it("throws RangeError for a '|' in the warehouse, the destination or a product", () => {
    const line = [{ key: 'l1', product: 'p', qty: U, value: 1n }];
    expect(() => planMove(move({ warehouse: 'w|1', lines: line }))).toThrow(RangeError);
    expect(() =>
      planMove(move({ lines: [{ key: 'l1', product: 'p|1', qty: U, value: 1n }] })),
    ).toThrow(RangeError);
    expect(() =>
      planMove(move({ kind: 'transfer', toWarehouse: 'x|1', lines: line, balances: held })),
    ).toThrow(RangeError);
    expect(() =>
      planMove(move({ kind: 'transfer', toWarehouse: js(5), lines: line, balances: held })),
    ).toThrow(RangeError);
  });

  it('an out of exactly one millionth beyond the stock: refused, or the rest at the rate', () => {
    const over = (allow: boolean) =>
      planMove(
        move({
          kind: 'issue',
          lines: [{ key: 'l1', product: 'p', qty: 2n * U + 1n }],
          balances: held,
          allowNegative: { w: allow },
        }),
      );
    expect(over(false).issues).toEqual([
      { line: 'l1', code: 'insufficient_stock', available: 2n * U },
    ]);
    // allowed: the 2 units at 1000, the rest 0.000001 at 500/unit = roundDiv(5 × 10^14, 10^18) = 0
    // so 1000; after (−0.000001, 0), an out-entry at Q' <= 0 keeps the rate
    const r = over(true);
    expect(r.issues).toEqual([]);
    expect(r.entries.map((e) => [e.qty, e.value, e.type])).toEqual([
      [-2n * U - 1n, -1000n, 'move'],
    ]);
    expect(r.balances['w|p']).toEqual({ qty: -1n, value: 0n, rate: R500 });
  });
});

describe('planReversal', () => {
  const at = (
    line: string | null,
    product: string,
    qty: bigint,
    value: bigint,
    type: PlanEntry['type'] = 'move',
  ) => ({ line, warehouse: 'w', product, qty, value, type });

  it('turns the entries of two moves mixed as one list, last first', () => {
    // move A received 2 units at 1000 (line l1); move B issued 1 unit at 500 (also line l1).
    // State now (1 unit, 500). Turned B: (+1, +500) → (2, 1000), rate 500 × 10^12; turned A:
    // (−2, −1000) → (0, 0), an out-entry at Q' = 0 keeps the rate. lines.l1 sums both turned
    // entries (one list, one line key): delta −1 unit, value −500. Passing one move is the
    // caller's duty.
    const r = planReversal({
      entries: [at('l1', 'p', 2n * U, 1000n), at('l1', 'p', -U, -500n)],
      balances: { 'w|p': { qty: U, value: 500n, rate: R500 } },
      allowNegative: {},
    });
    expect(r).toEqual({
      entries: [
        { ...at('l1', 'p', U, 500n), qtyAfter: 2n * U, valueAfter: 1000n },
        { ...at('l1', 'p', -2n * U, -1000n), qtyAfter: 0n, valueAfter: 0n },
      ],
      balances: { 'w|p': { qty: 0n, value: 0n, rate: R500 } },
      lines: { l1: { delta: -U, value: -500n } },
      total: -500n,
      issues: [],
    });
  });

  it('keeps an entry of quantity 0 and value 0 as a turned entry that changes nothing', () => {
    const r = planReversal({
      entries: [at('l1', 'p', 0n, 0n)],
      balances: { 'w|p': { qty: 2n * U, value: 1000n, rate: R500 } },
      allowNegative: {},
    });
    // turned (0, 0) is (0, 0); Q' = 2 units > 0, so the rate is rateOf(1000, 2 units) again
    expect(r).toEqual({
      entries: [{ ...at('l1', 'p', 0n, 0n), qtyAfter: 2n * U, valueAfter: 1000n }],
      balances: { 'w|p': { qty: 2n * U, value: 1000n, rate: R500 } },
      lines: { l1: { delta: 0n, value: 0n } },
      total: 0n,
      issues: [],
    });
  });

  it('reverses a deep-frozen plan of planMove back to quantity and value 0', () => {
    const plan = planMove(
      move({ lines: [{ key: 'l1', product: 'p', qty: 2n * U, value: 1000n }] }),
    );
    const input = deepFreeze({
      entries: plan.entries,
      balances: plan.balances,
      allowNegative: {},
    });
    const r = planReversal(input);
    expect(r).toEqual({
      entries: [{ ...at('l1', 'p', -2n * U, -1000n), qtyAfter: 0n, valueAfter: 0n }],
      balances: { 'w|p': { qty: 0n, value: 0n, rate: R500 } },
      lines: { l1: { delta: -2n * U, value: -1000n } },
      total: -1000n,
      issues: [],
    });
    expect(Object.isFrozen(r.balances['w|p'])).toBe(false);
  });

  it('throws RangeError for an entry of the wrong shape', () => {
    const rev = (e: unknown) => () =>
      planReversal({ entries: [js(e)], balances: {}, allowNegative: {} });
    expect(rev({ ...at('l1', 'p', U, 1n), qty: 1 })).toThrow(RangeError);
    expect(rev({ ...at('l1', 'p', U, 1n), value: 1 })).toThrow(RangeError);
    expect(rev({ ...at('l1', 'p', U, 1n), type: 'sale' })).toThrow(RangeError);
    expect(rev(at('', 'p', U, 1n))).toThrow(RangeError);
    expect(rev(at('l1', '', U, 1n))).toThrow(RangeError);
    expect(rev(at('l1', 'p|q', U, 1n))).toThrow(RangeError);
    expect(rev({ ...at('l1', 'p', U, 1n), warehouse: 'w|x' })).toThrow(RangeError);
    expect(rev(null)).toThrow(RangeError);
    expect(() => planReversal(js({ entries: [], balances: {} }))).toThrow(RangeError);
  });

  it('refuses a given entry outside the entry bounds as out_of_range on its key', () => {
    // planMove never writes |qty| >= QTY_LIMIT; the final state (1n) alone would be in bounds
    const r = planReversal({
      entries: [at('l1', 'p', -QTY_LIMIT, 0n)],
      balances: { 'w|p': { qty: -L1, value: 0n, rate: null } },
      allowNegative: {},
    });
    expect(r).toEqual({ ...EMPTY, issues: [{ line: 'l1', code: 'out_of_range' }] });
    const v = planReversal({
      entries: [at('l1', 'p', -U, -(M + 1n))],
      balances: { 'w|p': { qty: 0n, value: 0n, rate: null } },
      allowNegative: {},
    });
    expect(v.issues).toEqual([{ line: 'l1', code: 'out_of_range' }]);
  });

  it('refuses a given entry whose |value| passes MAX_VALUE even when the final state is in bounds', () => {
    // (2 units, M) turned by (−1 unit, −(M + 1)) ends at (1 unit, −1): in bounds, so only the
    // entry bound refuses it, on its key (the total check alone would answer on line '')
    const r = planReversal({
      entries: [at('l1', 'p', U, M + 1n)],
      balances: { 'w|p': { qty: 2n * U, value: M, rate: null } },
      allowNegative: {},
    });
    expect(r).toEqual({ ...EMPTY, issues: [{ line: 'l1', code: 'out_of_range' }] });
  });

  it("refuses a reversal whose total passes MAX_VALUE with out_of_range on line ''", () => {
    // two keys each turned to (1 unit, MAX_VALUE): each state in bounds, total 2 × MAX_VALUE
    const balances = {
      'w|p': { qty: 0n, value: 0n, rate: null },
      'w|q': { qty: 0n, value: 0n, rate: null },
    };
    const two = planReversal({
      entries: [at('l1', 'p', -U, -M), at('l2', 'q', -U, -M)],
      balances,
      allowNegative: {},
    });
    expect(two).toEqual({ ...EMPTY, issues: [{ line: '', code: 'out_of_range' }] });
    // one key at exactly MAX_VALUE passes
    const one = planReversal({ entries: [at('l1', 'p', -U, -M)], balances, allowNegative: {} });
    expect(one.issues).toEqual([]);
    expect(one.total).toBe(M);
  });
});
