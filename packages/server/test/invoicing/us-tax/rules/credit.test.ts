// The credit rules of `creditLine` and `reversalOf` (T15US02), worked out by hand.
import { describe, expect, it } from 'vitest';
import {
  type CreditInput,
  type CreditRow,
  creditLine,
  reversalOf,
} from '../../../../src/invoicing/us-tax/credit.ts';

/** Posts each amount after the others; returns the taxes of the credits and of their rows. */
function credits(net: number, rows: CreditRow[], amounts: number[]) {
  const tax = rows.reduce((sum, r) => sum + r.tax, 0);
  const credited: CreditInput['credited'] = { net: 0, tax: 0, rows: [] };
  const posted: CreditRow[] = [];
  return amounts.map((amount) => {
    const result = creditLine({
      net,
      tax,
      rows,
      credited: { ...credited, rows: [...posted] },
      amount,
    });
    if (!result.ok) throw new Error(result.code);
    credited.net += amount;
    credited.tax += result.tax;
    posted.push(...result.rows);
    return { tax: result.tax, rows: result.rows.map((r) => [r.taxable, r.tax]) };
  });
}

const rows = (...taxes: number[]): CreditRow[] =>
  taxes.map((tax, i) => ({ key: `r${i}`, taxable: 100, tax }));

describe('creditLine', () => {
  it('splits rows of 5 and 5 on 100 into credits of 30, 30 and 40', () => {
    expect(credits(100, rows(5, 5), [30, 30, 40])).toEqual([
      // 3 wanted, 1 + 1 by floor, the rest to r0 on a tie
      {
        tax: 3,
        rows: [
          [30, 2],
          [30, 1],
        ],
      },
      {
        tax: 3,
        rows: [
          [30, 2],
          [30, 1],
        ],
      },
      {
        tax: 4,
        rows: [
          [40, 1],
          [40, 3],
        ],
      },
    ]);
  });

  it('gives the unit that lacks to the largest remainder', () => {
    // 10% of 3, 7 and 15: floors 0, 0, 1; 3 wanted (2.5 half up); remainders 3, 7, 5
    expect(credits(100, rows(3, 7, 15), [10])[0]?.rows.map((r) => r[1])).toEqual([0, 1, 2]);
  });

  it('spreads a tax of 1 over three credits without ever going below 0', () => {
    expect(credits(99, rows(1), [33, 33, 33]).map((c) => c.tax)).toEqual([0, 0, 1]);
    expect(credits(100, rows(1), [50, 25, 25]).map((c) => c.tax)).toEqual([1, 0, 0]);
  });

  it('keeps net 20 and tax 2 above 0 over four credits of 5', () => {
    expect(credits(20, rows(2), [5, 5, 5, 5]).map((c) => c.tax)).toEqual([1, 1, 0, 0]);
    expect(credits(20, rows(1, 1), [5, 5, 5, 5]).map((c) => c.tax)).toEqual([1, 1, 0, 0]);
  });

  it('closes the line with exactly what is left of each row', () => {
    const result = creditLine({
      net: 100,
      tax: 7,
      rows: [{ key: 'a', taxable: 99, tax: 7 }],
      credited: { net: 60, tax: 2, rows: [{ key: 'a', taxable: 50, tax: 2 }] },
      amount: 40,
    });
    expect(result).toEqual({ ok: true, tax: 5, rows: [{ key: 'a', taxable: 49, tax: 5 }] });
  });

  it('answers 0 for an amount of 0 and for a line of net 0', () => {
    const empty = { net: 0, tax: 0, rows: [] };
    const zero = { ok: true, tax: 0, rows: [{ key: 'r0', taxable: 0, tax: 0 }] };
    expect(creditLine({ net: 100, tax: 5, rows: rows(5), credited: empty, amount: 0 })).toEqual(
      zero,
    );
    expect(creditLine({ net: 0, tax: 0, rows: rows(0), credited: empty, amount: 0 })).toEqual(zero);
  });

  it('refuses more than is left of the line', () => {
    const credited = { net: 90, tax: 0, rows: [] };
    const refused = { ok: false, code: 'credit_exceeds_line' };
    expect(creditLine({ net: 100, tax: 0, rows: [], credited, amount: 11 })).toEqual(refused);
    const none = { net: 0, tax: 0, rows: [] };
    expect(creditLine({ net: 0, tax: 0, rows: [], credited: none, amount: 1 })).toEqual(refused);
  });

  it('credits a line below 0, which carries no tax, by the same rules with its own sign', () => {
    const line = { net: -50, tax: 0, rows: [{ key: 'l', taxable: -50, tax: 0 }] };
    const none = { net: 0, tax: 0, rows: [] };
    const took = (taxable: number) => ({ ok: true, tax: 0, rows: [{ key: 'l', taxable, tax: 0 }] });
    expect(creditLine({ ...line, credited: none, amount: 0 })).toEqual(took(0));
    expect(creditLine({ ...line, credited: none, amount: -50 })).toEqual(took(-50));
    expect(creditLine({ ...line, credited: none, amount: -20 })).toEqual(took(-20));
    const credited = { net: -20, tax: 0, rows: [{ key: 'l', taxable: -20, tax: 0 }] };
    expect(creditLine({ ...line, credited, amount: -30 })).toEqual(took(-30));
    expect(creditLine({ ...line, credited, amount: -31 })).toEqual({
      ok: false,
      code: 'credit_exceeds_line',
    });
    expect(() => creditLine({ ...line, credited, amount: 1 })).toThrow(RangeError);
  });

  it('throws on an amount no credit can have', () => {
    const credited = { net: 0, tax: 0, rows: [] };
    for (const amount of [-1, 0.5]) {
      expect(() => creditLine({ net: 1, tax: 0, rows: [], credited, amount })).toThrow(RangeError);
    }
  });
});

describe('reversalOf', () => {
  const invoice = [
    { lineId: 'a', net: 100, credited: 0 },
    { lineId: 'b', net: 50, credited: 0 },
    { lineId: 'zero', net: 0, credited: 0 },
  ];

  it('is null for a full reversal', () => {
    const parts = [
      { lineId: 'a', amount: 100 },
      { lineId: 'b', amount: 50 },
      { lineId: 'not-in-the-transaction', amount: 9 },
    ];
    expect(reversalOf(parts, invoice)).toBeNull();
  });

  it('has nothing to reverse when no line went to the provider', () => {
    expect(reversalOf([{ lineId: 'a', amount: 100 }], [])).toEqual([]);
  });

  it('names the original lines and leaves out amounts of 0', () => {
    const parts = [
      { lineId: 'a', amount: 40 },
      { lineId: 'b', amount: 0 },
      { lineId: 'zero', amount: 0 },
      { lineId: 'other', amount: 3 },
    ];
    expect(reversalOf(parts, invoice)).toEqual([{ reference: 'a', amount: 40 }]);
  });

  it('is partial once anything was credited before', () => {
    const before = [
      { lineId: 'a', net: 100, credited: 40 },
      { lineId: 'b', net: 50, credited: 0 },
    ];
    const parts = [
      { lineId: 'a', amount: 60 },
      { lineId: 'b', amount: 50 },
    ];
    expect(reversalOf(parts, before)).toEqual([
      { reference: 'a', amount: 60 },
      { reference: 'b', amount: 50 },
    ]);
  });
});
