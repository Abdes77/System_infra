import { type PlanIssue, planMove, type StockState, stockKey } from '@erp/stock';
import { describe, expect, it } from 'vitest';
import {
  defaultReason,
  type MoveLineValues,
  type MoveTerms,
  planIssuePath,
  storedState,
  toPlanLines,
} from '../../src/inventory/plan-input.ts';

function line(values: Partial<MoveLineValues> = {}): MoveLineValues {
  return {
    id: 'l1',
    productId: 'p1',
    quantity: null,
    countedQuantity: null,
    unitCost: null,
    ...values,
  };
}

const eur = (amount: number) => ({ amount, currency: 'EUR' });
const home = (kind: MoveTerms['kind']): MoveTerms => ({
  kind,
  currency: 'EUR',
  base: 'EUR',
  rate: null,
});
const foreign = (currency: string, rate: string): MoveTerms => ({
  kind: 'receipt',
  currency,
  base: 'EUR',
  rate,
});

describe('toPlanLines', () => {
  it('values a receipt in the base currency, rounding half away from zero', () => {
    // 2.5 × 333 = 832.5
    expect(
      toPlanLines([line({ quantity: '2.500000', unitCost: eur(333) })], home('receipt')),
    ).toEqual({ lines: [{ key: 'l1', product: 'p1', qty: 2_500_000n, value: 833n }], issues: [] });
  });

  it('converts the line value, not the unit cost', () => {
    // 3 × 1.01 USD = 303 cents; × 0.5 = 151.5 → 152. A converted unit cost (51) would give 153.
    const usd = [line({ quantity: 3, unitCost: { amount: 101, currency: 'USD' } })];
    expect(toPlanLines(usd, foreign('USD', '0.5')).lines[0]?.value).toBe(152n);
  });

  it('converts from a zero-decimal currency', () => {
    // 2.5 × 333 JPY = 832.5 → 833 JPY; × 0.0061 = 5.0813 EUR → 508 cents.
    const jpy = [line({ quantity: '2.5', unitCost: { amount: 333, currency: 'JPY' } })];
    expect(toPlanLines(jpy, foreign('JPY', '0.0061'))).toEqual({
      lines: [{ key: 'l1', product: 'p1', qty: 2_500_000n, value: 508n }],
      issues: [],
    });
  });

  it('converts from a three-decimal currency', () => {
    // 1.5 × 12.345 KWD = 18517.5 → 18518 fils = 18.518 KWD; × 3.01 = 55.73918 EUR → 5574 cents.
    const kwd = [line({ quantity: '1.5', unitCost: { amount: 12345, currency: 'KWD' } })];
    expect(toPlanLines(kwd, foreign('KWD', '3.01')).lines[0]?.value).toBe(5574n);
  });

  it("refuses a receipt cost that is not in the move's currency", () => {
    const lines = [line({ quantity: 1, unitCost: eur(100) })];
    expect(toPlanLines(lines, foreign('USD', '0.9'))).toEqual({
      lines: [],
      issues: [{ path: 'lines.l1.unit_cost', code: 'currency_mix' }],
    });
  });

  it('throws for another currency without a rate', () => {
    const terms: MoveTerms = { kind: 'receipt', currency: 'USD', base: 'EUR', rate: null };
    expect(() => toPlanLines([line({ quantity: 1 })], terms)).toThrow(/no rate from USD to EUR/);
  });

  it('takes a unit cost in the base currency for an adjustment and a count', () => {
    const adjustment = line({ quantity: '-2', countedQuantity: 9, unitCost: eur(40) });
    expect(toPlanLines([adjustment], home('adjustment')).lines).toEqual([
      { key: 'l1', product: 'p1', qty: -2_000_000n, unitCost: 40n },
    ]);
    const count = line({ quantity: 9, countedQuantity: '0', unitCost: eur(40) });
    expect(toPlanLines([count], home('count')).lines).toEqual([
      { key: 'l1', product: 'p1', counted: 0n, unitCost: 40n },
    ]);
  });

  it('refuses an adjustment or count cost outside the base currency', () => {
    for (const kind of ['adjustment', 'count'] as const) {
      const lines = [
        line({ quantity: 1, countedQuantity: 1, unitCost: { amount: 5, currency: 'USD' } }),
      ];
      // The move's own currency does not make a foreign cost acceptable.
      expect(toPlanLines(lines, { kind, currency: 'USD', base: 'EUR', rate: '0.9' })).toEqual({
        lines: [],
        issues: [{ path: 'lines.l1.unit_cost', code: 'currency_mix' }],
      });
    }
  });

  it('ignores a unit cost on an issue and a transfer', () => {
    for (const kind of ['issue', 'transfer'] as const) {
      const lines = [line({ quantity: 4, unitCost: { amount: 1.5, currency: 'USD' } })];
      expect(toPlanLines(lines, home(kind))).toEqual({
        lines: [{ key: 'l1', product: 'p1', qty: 4_000_000n }],
        issues: [],
      });
    }
  });

  it('leaves a missing quantity, count or cost absent for planMove to report', () => {
    for (const kind of ['receipt', 'issue', 'transfer', 'adjustment', 'count'] as const) {
      expect(toPlanLines([line()], home(kind))).toEqual({
        lines: [{ key: 'l1', product: 'p1' }],
        issues: [],
      });
    }
    expect(toPlanLines([line({ quantity: 1 })], home('receipt')).lines).toEqual([
      { key: 'l1', product: 'p1', qty: 1_000_000n },
    ]);
    expect(toPlanLines([line({ unitCost: eur(5) })], home('receipt')).lines).toEqual([
      { key: 'l1', product: 'p1' },
    ]);
  });

  it('turns a refused quantity into an issue at its field and keeps the other lines', () => {
    const lines = [
      line({ id: 'a', quantity: '0.0000001' }),
      line({ id: 'b', quantity: 1_000_000_000 }),
      line({ id: 'c', quantity: 'many' }),
      line({ id: 'd', quantity: 1 }),
    ];
    expect(toPlanLines(lines, home('issue'))).toEqual({
      lines: [{ key: 'd', product: 'p1', qty: 1_000_000n }],
      issues: [
        { path: 'lines.a.quantity', code: 'too_precise' },
        { path: 'lines.b.quantity', code: 'out_of_range' },
        { path: 'lines.c.quantity', code: 'not_a_number' },
      ],
    });
    expect(toPlanLines([line({ countedQuantity: 0.0000001 })], home('count'))).toEqual({
      lines: [],
      issues: [{ path: 'lines.l1.counted_quantity', code: 'too_precise' }],
    });
  });

  it('lists every issue of a line', () => {
    const lines = [line({ quantity: '1.0000001', unitCost: { amount: 1, currency: 'USD' } })];
    expect(toPlanLines(lines, home('receipt')).issues).toEqual([
      { path: 'lines.l1.quantity', code: 'too_precise' },
      { path: 'lines.l1.unit_cost', code: 'currency_mix' },
    ]);
  });

  it('refuses a unit cost that is not a safe whole number of minor units', () => {
    const cases: [number, string][] = [
      [Number.NaN, 'not_a_number'],
      [1.5, 'too_precise'],
      [2 ** 53, 'out_of_range'],
    ];
    for (const [amount, code] of cases) {
      for (const kind of ['receipt', 'adjustment'] as const) {
        const lines = [line({ quantity: 1, unitCost: eur(amount) })];
        expect(toPlanLines(lines, home(kind))).toEqual({
          lines: [],
          issues: [{ path: 'lines.l1.unit_cost', code }],
        });
      }
    }
  });

  it('refuses a negative receipt cost, also where its value rounds to zero', () => {
    const refused = { lines: [], issues: [{ path: 'lines.l1.unit_cost', code: 'out_of_range' }] };
    // 0.1 × −3 = −0.3 → 0: as a value it would be received for nothing.
    for (const quantity of ['0.1', '1'])
      expect(toPlanLines([line({ quantity, unitCost: eur(-3) })], home('receipt'))).toEqual(
        refused,
      );
    // −50 × 0.0061 = −0.305 cents → 0.
    const usd = [line({ quantity: 1, unitCost: { amount: -50, currency: 'USD' } })];
    expect(toPlanLines(usd, foreign('USD', '0.0061'))).toEqual(refused);
    // A cost of zero is a gift, not an error.
    expect(
      toPlanLines([line({ quantity: 1, unitCost: eur(0) })], home('receipt')).lines[0]?.value,
    ).toBe(0n);
    // An adjustment hands its unit cost over, so planMove refuses it itself.
    expect(
      toPlanLines([line({ quantity: 1, unitCost: eur(-3) })], home('adjustment')).lines[0]
        ?.unitCost,
    ).toBe(-3n);
  });

  it('handles a value beyond the safe integer', () => {
    const big = Number.MAX_SAFE_INTEGER;
    // In the move's own currency the exact value goes on, and planMove refuses it.
    const own = toPlanLines([line({ quantity: 2, unitCost: eur(big) })], home('receipt'));
    expect(own.lines[0]?.value).toBe(BigInt(big) * 2n);
    const plan = planMove({
      kind: 'receipt',
      warehouse: 'w1',
      lines: own.lines,
      balances: {},
      allowNegative: {},
      fallbackRate: {},
    });
    expect(plan.issues).toEqual([{ line: 'l1', code: 'out_of_range' }]);
    // Converted: refused here, before the conversion and after it.
    const usd = { amount: big, currency: 'USD' };
    for (const [quantity, rate] of [
      [2, '0.000001'],
      [1, '2'],
    ] as const) {
      expect(toPlanLines([line({ quantity, unitCost: usd })], foreign('USD', rate))).toEqual({
        lines: [],
        issues: [{ path: 'lines.l1.unit_cost', code: 'out_of_range' }],
      });
    }
  });

  it('does not change its inputs', () => {
    const lines = Object.freeze([
      Object.freeze(
        line({
          quantity: '2',
          unitCost: Object.freeze({ amount: 100, currency: 'USD' }),
        }),
      ),
    ]);
    const terms = Object.freeze(foreign('USD', '0.5'));
    const copy = structuredClone({ lines, terms });
    toPlanLines(lines, terms);
    expect({ lines, terms }).toEqual(copy);
  });
});

describe('planIssuePath', () => {
  const issue = (code: PlanIssue['code'], id = 'l1'): PlanIssue => ({ line: id, code });

  it('names the field of each code', () => {
    expect(planIssuePath('count', issue('counted_required'))).toBe('lines.l1.counted_quantity');
    expect(planIssuePath('receipt', issue('cost_required'))).toBe('lines.l1.unit_cost');
    expect(planIssuePath('adjustment', issue('no_cost'))).toBe('lines.l1.unit_cost');
    expect(planIssuePath('issue', issue('insufficient_stock'))).toBe('lines.l1.quantity');
    expect(planIssuePath('count', issue('insufficient_stock'))).toBe('lines.l1.counted_quantity');
    for (const code of [
      'out_of_range',
      'quantity_required',
      'quantity_positive',
      'quantity_nonzero',
    ] as const) {
      expect(planIssuePath('transfer', issue(code))).toBe('lines.l1.quantity');
      expect(planIssuePath('count', issue(code))).toBe('lines.l1.counted_quantity');
    }
  });

  it("puts the warehouse codes on the header and an issue of no line on 'lines'", () => {
    expect(planIssuePath('transfer', issue('same_warehouse', ''))).toBe('to_warehouse');
    expect(planIssuePath('transfer', issue('to_warehouse_required', ''))).toBe('to_warehouse');
    expect(planIssuePath('receipt', issue('out_of_range', ''))).toBe('lines');
  });
});

describe('storedState', () => {
  it('writes the quantity, value, rounded average and exact rate', () => {
    // 1000 over 3 units: 333.333333333333 per unit.
    const state: StockState = { qty: 3_000_000n, value: 1000n, rate: 333_333_333_333_333n };
    expect(storedState(state, 'EUR')).toEqual({
      onHand: '3',
      value: eur(1000),
      averageCost: eur(333),
      costRate: '333.333333333333',
    });
    expect(state).toEqual({ qty: 3_000_000n, value: 1000n, rate: 333_333_333_333_333n });
    expect(
      storedState({ qty: 2_000_000n, value: 5n, rate: 2_500_000_000_000n }, 'EUR').averageCost,
    ).toEqual(eur(3));
  });

  it('has no average without stock or without a rate', () => {
    const rate = 5_000_000_000_000n;
    expect(storedState({ qty: 0n, value: 0n, rate }, 'EUR')).toEqual({
      onHand: '0',
      value: eur(0),
      averageCost: null,
      costRate: '5.000000000000',
    });
    expect(storedState({ qty: -1_500_000n, value: -8n, rate }, 'EUR')).toMatchObject({
      onHand: '-1.5',
      value: eur(-8),
      averageCost: null,
    });
    expect(storedState({ qty: 1_000_000n, value: 0n, rate: null }, 'EUR')).toMatchObject({
      averageCost: null,
      costRate: null,
    });
  });

  it('gives no average past the safe integers and keeps the exact rate', () => {
    // MAX_SAFE_INTEGER minor units on 0.000001 units.
    const rate = BigInt(Number.MAX_SAFE_INTEGER) * 10n ** 18n;
    const stored = storedState({ qty: 1n, value: BigInt(Number.MAX_SAFE_INTEGER), rate }, 'EUR');
    expect(stored.averageCost).toBeNull();
    expect(stored.costRate).toBe('9007199254740991000000.000000000000');
  });
});

describe('defaultReason', () => {
  it('names the reason of each kind, none for a transfer', () => {
    expect(
      (['receipt', 'issue', 'transfer', 'adjustment', 'count'] as const).map(defaultReason),
    ).toEqual(['purchase', 'sale', null, 'correction', 'count']);
  });
});

describe('a receipt then an issue', () => {
  it('goes through planMove to the stored balance', () => {
    const key = stockKey('w1', 'p1');
    const base = { warehouse: 'w1', allowNegative: {}, fallbackRate: {} };
    // 3 units for 10.00 USD each at 0.333333 → 3000 cents → 999.999 → 1000.
    const received = toPlanLines(
      [line({ quantity: 3, unitCost: { amount: 1000, currency: 'USD' } })],
      foreign('USD', '0.333333'),
    );
    const receipt = planMove({ ...base, kind: 'receipt', lines: received.lines, balances: {} });
    expect(receipt.issues).toEqual([]);
    expect(storedState(receipt.balances[key] as StockState, 'EUR')).toEqual({
      onHand: '3',
      value: eur(1000),
      averageCost: eur(333),
      costRate: '333.333333333333',
    });

    const issued = toPlanLines([line({ id: 'l2', quantity: '2' })], home('issue'));
    const issue = planMove({
      ...base,
      kind: 'issue',
      lines: issued.lines,
      balances: receipt.balances,
    });
    expect(issue.issues).toEqual([]);
    // 2 of 3 units take roundDiv(2 × 1000, 3) = 667.
    expect(issue.total).toBe(-667n);
    expect(storedState(issue.balances[key] as StockState, 'EUR')).toEqual({
      onHand: '1',
      value: eur(333),
      averageCost: eur(333),
      costRate: '333.000000000000',
    });
  });
});
