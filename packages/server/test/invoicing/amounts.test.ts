// The money rules of posting, crediting and paying (step T15IS06a). Pure functions: no database.
import { invoiceEntry } from '@erp/ledger';
import { convertAmount } from '@erp/money';
import { calculateDocument, type TaxCategory } from '@erp/tax';
import { describe, expect, it } from 'vitest';
import {
  type AmountLine,
  type AmountRow,
  type BaseAmounts,
  baseAmounts,
  type CreditedRow,
  type CreditRow,
  checkPayment,
  creditAmounts,
  openAmount,
  paymentStateOf,
} from '../../src/invoicing/amounts.ts';

const MAX = Number.MAX_SAFE_INTEGER;

/** A seeded generator (mulberry32): the same documents on every run. */
function generator(seed: number): (low: number, high: number) => number {
  let state = seed >>> 0;
  return (low, high) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const unit = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return low + Math.floor(unit * (high - low + 1));
  };
}

interface Spec {
  net: number;
  category: TaxCategory;
  rate: string;
}

/** Lines and tax rows as the posting has them, from the shared document calculation. */
function document(specs: readonly Spec[]): { lines: AmountLine[]; rows: AmountRow[] } {
  const calc = calculateDocument(
    specs.map(({ net, category, rate }) => ({ quantity: 1, unitPrice: net, category, rate })),
  );
  return {
    lines: specs.map((spec, i) => ({ lineId: `l${i}`, ...spec })),
    rows: calc.breakdown,
  };
}

const s25 = (net: number): Spec => ({ net, category: 'S', rate: '25' });
const z0 = (net: number): Spec => ({ net, category: 'Z', rate: '0' });

/** What KI2 asks: the lines of a row add up to it, and the totals are the sums of the rows. */
function expectBalanced(lines: readonly AmountLine[], result: BaseAmounts): void {
  expect(result.lines.map((line) => line.lineId)).toEqual(lines.map((line) => line.lineId));
  let net = 0n;
  let tax = 0n;
  for (const row of result.rows) {
    const nets = result.lines.filter((_, i) => {
      const line = lines[i] as AmountLine;
      return line.category === row.category && line.rate === row.rate;
    });
    expect(nets.reduce((total, line) => total + BigInt(line.netBase), 0n)).toBe(
      BigInt(row.taxableBase),
    );
    net += BigInt(row.taxableBase);
    tax += BigInt(row.taxBase);
  }
  expect(BigInt(result.netTotalBase)).toBe(net);
  expect(BigInt(result.taxTotalBase)).toBe(tax);
  expect(BigInt(result.totalBase)).toBe(net + tax);
}

const netBases = (result: BaseAmounts) => result.lines.map((line) => line.netBase);

describe('baseAmounts', () => {
  it('converts EUR to SEK', () => {
    const doc = document([s25(10000), z0(5000)]);
    const result = baseAmounts({ ...doc, from: 'EUR', to: 'SEK', exchangeRate: '11.5' });
    expectBalanced(doc.lines, result);
    expect(netBases(result)).toEqual([115000, 57500]);
    expect(result).toMatchObject({ netTotalBase: 172500, taxTotalBase: 28750, totalBase: 201250 });
  });

  it('follows the decimals of JPY (0) and KWD (3)', () => {
    const doc = document([s25(10000)]);
    const yen = baseAmounts({ ...doc, from: 'EUR', to: 'JPY', exchangeRate: '160' });
    expect(yen).toMatchObject({ netTotalBase: 16000, taxTotalBase: 4000, totalBase: 20000 });
    const dinar = baseAmounts({ ...doc, from: 'EUR', to: 'KWD', exchangeRate: '0.33' });
    expect(dinar).toMatchObject({ netTotalBase: 33000, taxTotalBase: 8250, totalBase: 41250 });
    const back = baseAmounts({ ...doc, from: 'JPY', to: 'KWD', exchangeRate: '0.002' });
    expect(back).toMatchObject({ netTotalBase: 20000, taxTotalBase: 5000, totalBase: 25000 });
  });

  it('gives the same numbers from a currency to itself, at rate 1 only', () => {
    const doc = document([s25(333), s25(-10), z0(7)]);
    const result = baseAmounts({ ...doc, from: 'SEK', to: 'SEK', exchangeRate: '1' });
    expect(netBases(result)).toEqual([333, -10, 7]);
    expect(result.totalBase).toBe(330 + 81);
    for (const exchangeRate of ['1.01', '2', '', 'x']) {
      expect(() => baseAmounts({ ...doc, from: 'SEK', to: 'SEK', exchangeRate })).toThrow(
        RangeError,
      );
    }
  });

  it('puts a difference of 1 on the largest line by absolute net', () => {
    // At 0.5 the lines round to 2, 6 and 2; the row of 17 converts to 9.
    const doc = document([s25(3), s25(11), s25(3)]);
    const result = baseAmounts({ ...doc, from: 'EUR', to: 'SEK', exchangeRate: '0.5' });
    expectBalanced(doc.lines, result);
    expect(netBases(result)).toEqual([2, 5, 2]);
    // Absolute: the negative line is the largest. -3, -11, 3 round to -2, -6, 2; -11 gives -6.
    const negative = document([s25(3), s25(-11), s25(-3)]);
    const other = baseAmounts({ ...negative, from: 'EUR', to: 'SEK', exchangeRate: '0.5' });
    expectBalanced(negative.lines, other);
    expect(netBases(other)).toEqual([2, -6, -2]);
  });

  it('takes the first of equally large lines, and only within the row', () => {
    const doc = document([z0(1001), s25(3), s25(-3), s25(3)]);
    const result = baseAmounts({ ...doc, from: 'EUR', to: 'SEK', exchangeRate: '0.5' });
    expectBalanced(doc.lines, result);
    expect(netBases(result)).toEqual([501, 2, -2, 2]);
    const tie = document([s25(1), s25(1), s25(1)]);
    const tied = baseAmounts({ ...tie, from: 'EUR', to: 'SEK', exchangeRate: '0.5' });
    expect(netBases(tied)).toEqual([0, 1, 1]);
  });

  it('handles a row of one line and lines of zero value', () => {
    const doc = document([s25(3), z0(0)]);
    const result = baseAmounts({ ...doc, from: 'EUR', to: 'SEK', exchangeRate: '0.5' });
    expectBalanced(doc.lines, result);
    expect(netBases(result)).toEqual([2, 0]);
    const nil = document([s25(0), s25(0)]);
    const zero = baseAmounts({ ...nil, from: 'EUR', to: 'SEK', exchangeRate: '11.5' });
    expect(netBases(zero)).toEqual([0, 0]);
    expect(zero.totalBase).toBe(0);
  });

  it('stays balanced when a rate rounds amounts to zero', () => {
    const doc = document([s25(1), s25(1), s25(1), s25(1), z0(-1)]);
    const result = baseAmounts({ ...doc, from: 'JPY', to: 'EUR', exchangeRate: '0.0012' });
    expectBalanced(doc.lines, result);
    const tiny = baseAmounts({ ...doc, from: 'EUR', to: 'JPY', exchangeRate: '0.000000000001' });
    expectBalanced(doc.lines, tiny);
    expect(tiny.totalBase).toBe(0);
  });

  it('takes given base amounts of a row and balances the lines to them', () => {
    const lines = document([s25(10), s25(20), z0(5)]).lines;
    const rows: AmountRow[] = [
      { category: 'S', rate: '25', taxable: 30, tax: 8, taxableBase: 341, taxBase: 93 },
      { category: 'Z', rate: '0', taxable: 5, tax: 0 },
    ];
    const result = baseAmounts({ lines, rows, from: 'EUR', to: 'SEK', exchangeRate: '11.5' });
    expectBalanced(lines, result);
    expect(netBases(result)).toEqual([115, 226, 58]);
    expect(result.rows[0]).toMatchObject({ taxableBase: 341, taxBase: 93 });
  });

  it('refuses a line without a row, a row without a line and a row twice', () => {
    const doc = document([s25(100)]);
    const at = { from: 'EUR', to: 'SEK', exchangeRate: '11' };
    expect(() => baseAmounts({ lines: doc.lines, rows: [], ...at })).toThrow(RangeError);
    expect(() => baseAmounts({ lines: [], rows: doc.rows, ...at })).toThrow(RangeError);
    expect(() =>
      baseAmounts({ lines: doc.lines, rows: [...doc.rows, ...doc.rows], ...at }),
    ).toThrow(RangeError);
  });

  it('keeps the largest safe amounts exact and refuses what leaves the range', () => {
    const lines = [
      { lineId: 'a', net: MAX - 1, category: 'Z', rate: '0' },
      { lineId: 'b', net: 1, category: 'Z', rate: '0' },
    ];
    const rows = [{ category: 'Z', rate: '0', taxable: MAX, tax: 0 }];
    const same = baseAmounts({ lines, rows, from: 'SEK', to: 'SEK', exchangeRate: '1' });
    expect(netBases(same)).toEqual([MAX - 1, 1]);
    expect(same.totalBase).toBe(MAX);
    expect(() => baseAmounts({ lines, rows, from: 'EUR', to: 'SEK', exchangeRate: '2' })).toThrow(
      RangeError,
    );
    const two = [
      { lineId: 'a', net: MAX, category: 'Z', rate: '0' },
      { lineId: 'b', net: MAX, category: 'E', rate: '0' },
    ];
    const both = two.map((l) => ({ category: l.category, rate: '0', taxable: MAX, tax: 0 }));
    expect(() =>
      baseAmounts({ lines: two, rows: both, from: 'SEK', to: 'SEK', exchangeRate: '1' }),
    ).toThrow(RangeError);
  });

  it('balances 500 generated documents', () => {
    const next = generator(15);
    const currencies = ['EUR', 'SEK', 'JPY', 'KWD'];
    for (let n = 0; n < 500; n += 1) {
      const specs: Spec[] = Array.from({ length: next(1, 50) }, () => ({
        net: next(-2_000, 1_000_000),
        category: 'S',
        rate: ['6', '12', '25'][next(0, 2)] as string,
      }));
      const doc = document(specs);
      const from = currencies[next(0, 3)] as string;
      const to = currencies[next(0, 3)] as string;
      const exchangeRate = from === to ? '1' : `${next(0, 200)}.${String(next(1, 999999))}`;
      const result = baseAmounts({ ...doc, from, to, exchangeRate });
      expectBalanced(doc.lines, result);
      for (const [i, row] of result.rows.entries()) {
        const source = doc.rows[i] as AmountRow;
        expect(row.taxableBase).toBe(convertAmount(source.taxable, from, to, exchangeRate));
        expect(row.taxBase).toBe(convertAmount(source.tax, from, to, exchangeRate));
      }
    }
  });

  it('gives the ledger a balanced entry', () => {
    const doc = document([s25(3), s25(11), s25(3), z0(999)]);
    const result = baseAmounts({ ...doc, from: 'EUR', to: 'SEK', exchangeRate: '0.5' });
    const entry = invoiceEntry(
      {
        kind: 'invoice',
        customerId: 'c',
        buyerVatNumber: null,
        totalBase: result.totalBase,
        lines: result.lines.map((line, i) => ({
          netBase: line.netBase,
          taxCode: doc.lines[i]?.category as string,
          category: doc.lines[i]?.category as string,
          supply: 'goods' as const,
          revenueAccountId: null,
        })),
        taxRows: result.rows.map((row) => ({ taxCode: row.category, ...row })),
      },
      { role: (key) => key, taxAccount: () => null },
    );
    expect(entry).toMatchObject({ ok: true });
  });
});

describe('open amount and payments', () => {
  it('subtracts credits and payments', () => {
    expect(openAmount({ total: 100, credited: 30, paid: 20 })).toBe(50);
    expect(openAmount({ total: 100, credited: 100, paid: 50 })).toBe(-50);
    expect(openAmount({ total: MAX, credited: MAX, paid: -MAX })).toBe(MAX);
    expect(() => openAmount({ total: MAX, credited: -1, paid: 0 })).toThrow(RangeError);
  });

  it('names the payment state', () => {
    expect(paymentStateOf(100, 0)).toBe('paid');
    expect(paymentStateOf(100, -1)).toBe('paid');
    expect(paymentStateOf(0, 0)).toBe('paid');
    expect(paymentStateOf(100, 100)).toBe('open');
    expect(paymentStateOf(100, 101)).toBe('open');
    expect(paymentStateOf(100, 99)).toBe('partial');
    expect(paymentStateOf(100, 1)).toBe('partial');
  });

  it.each([
    [100, 100, { ok: true, openAfter: 0 }],
    [100, 101, { ok: false, code: 'overpayment' }],
    [100, 1, { ok: true, openAfter: 99 }],
    [-50, -50, { ok: true, openAfter: 0 }],
    [-50, -51, { ok: false, code: 'refund_exceeds' }],
    [-50, -1, { ok: true, openAfter: -49 }],
    [-50, 1, { ok: false, code: 'overpayment' }],
    [0, 0, { ok: false, code: 'amount_zero' }],
    [0, 1, { ok: false, code: 'overpayment' }],
    [0, -1, { ok: false, code: 'refund_exceeds' }],
    [100, -1, { ok: false, code: 'refund_exceeds' }],
    [100, 0, { ok: false, code: 'amount_zero' }],
  ])('open %d, amount %d', (open, amount, expected) => {
    expect(checkPayment(open, amount)).toEqual(expected);
  });

  it('refuses amounts and results outside the safe range', () => {
    expect(checkPayment(MAX, MAX)).toEqual({ ok: true, openAfter: 0 });
    expect(() => checkPayment(100, 0.5)).toThrow(RangeError);
    expect(() => checkPayment(MAX + 1, 1)).toThrow(RangeError);
  });
});

const row = (category: string, rate: string, taxable: number, tax: number): CreditRow => ({
  category,
  rate,
  taxable,
  tax,
});

/** A row of an invoice in its own currency: the base amounts are the same. */
const same = (r: CreditRow): CreditedRow => ({ ...r, taxableBase: r.taxable, taxBase: r.tax });

/** A row of a credit that does not use it up, with what was left of its base amounts before it. */
const partOf = (r: CreditRow, taxableBaseLeft: number, taxBaseLeft: number): AmountRow => ({
  ...r,
  taxableBaseLeft,
  taxBaseLeft,
});

describe('creditAmounts', () => {
  it.each([
    { line: 10, tax: 5, first: 3, second: 2 },
    { line: 9, tax: 5, first: 2, second: 3 },
  ])('credits two lines of $line one by one', ({ line, tax, first, second }) => {
    const invoice = document([s25(line), s25(line)]);
    expect(invoice.rows).toEqual([row('S', '25', 2 * line, tax)]);
    const original = invoice.rows.map(same);
    const part = document([s25(line)]).rows;
    const one = creditAmounts({ original, earlier: [], credit: part });
    const rows = [partOf(row('S', '25', line, first), 2 * line, tax)];
    expect(one).toEqual({ ok: true, rows, complete: false });
    const two = creditAmounts({
      original,
      earlier: [same(row('S', '25', line, first))],
      credit: part,
    });
    expect(two).toEqual({
      ok: true,
      rows: [{ ...row('S', '25', line, second), taxableBase: line, taxBase: second }],
      complete: true,
    });
  });

  it('takes no more tax than remains from an earlier part', () => {
    // 6 at 25 % is 2 (1.5) and each part of 2 takes 1 (0.5), so no tax is left for a third part.
    const original = [same(row('S', '25', 6, 2))];
    const earlier = [same(row('S', '25', 2, 1)), same(row('S', '25', 2, 1))];
    expect(creditAmounts({ original, earlier, credit: [row('S', '25', 1, 1)] })).toEqual({
      ok: true,
      rows: [partOf(row('S', '25', 1, 0), 2, 0)],
      complete: false,
    });
  });

  it('refuses more than a row holds, another rate and another sign', () => {
    const original = [same(row('S', '25', 10_000, 2_500)), same(row('Z', '0', 100_000, 0))];
    const exceeds = (credit: CreditRow[], earlier: CreditedRow[] = []) =>
      creditAmounts({ original, earlier, credit });
    const at25 = {
      ok: false,
      issues: [{ category: 'S', rate: '25', code: 'credit_exceeds' }],
    };
    expect(exceeds([row('S', '25', 80_000, 20_000)])).toEqual(at25);
    expect(exceeds([row('S', '25', 6_000, 1_500)], [same(row('S', '25', 6_000, 1_500))])).toEqual(
      at25,
    );
    expect(exceeds([row('S', '25', -1, 0)])).toEqual(at25);
    expect(exceeds([row('S', '12', 1, 0), row('Z', '0', 100_001, 0)])).toEqual({
      ok: false,
      issues: [
        { category: 'S', rate: '12', code: 'credit_exceeds' },
        { category: 'Z', rate: '0', code: 'credit_exceeds' },
      ],
    });
  });

  it('credits an invoice with a negative and a zero row in full', () => {
    const invoice = document([
      s25(10_000),
      { net: -1_000, category: 'S', rate: '12' },
      z0(500),
      z0(-500),
    ]);
    const original = invoice.rows.map(same);
    const all = creditAmounts({ original, earlier: [], credit: invoice.rows });
    expect(all).toMatchObject({ ok: true, complete: true });
    expect(all).toMatchObject({ rows: original });
    // The negative row is credited with its own sign only.
    expect(
      creditAmounts({ original, earlier: [], credit: [row('S', '12', 100, 12)] }),
    ).toMatchObject({ ok: false, issues: [{ rate: '12', code: 'credit_exceeds' }] });
    // A zero row takes no amount.
    expect(creditAmounts({ original, earlier: [], credit: [row('Z', '0', 1, 0)] })).toMatchObject({
      ok: false,
      issues: [{ category: 'Z', code: 'credit_exceeds' }],
    });
    // Part of the negative row together with a part that outweighs it.
    expect(
      creditAmounts({
        original,
        earlier: [],
        credit: [row('S', '25', 4_000, 1_000), row('S', '12', -400, -48)],
      }),
    ).toEqual({
      ok: true,
      rows: [
        partOf(row('S', '25', 4_000, 1_000), 10_000, 2_500),
        partOf(row('S', '12', -400, -48), -1_000, -120),
      ],
      complete: false,
    });
  });

  it('refuses credits that together pass the total of an invoice with a discount row', () => {
    const exceeds = {
      ok: false,
      issues: [{ category: null, rate: null, code: 'credit_exceeds' }],
    };
    // 1,250.00 at 25 % less 448.00 at 12 %: the invoice's total is 802.00.
    const goods = row('S', '25', 100_000, 25_000);
    const discount = row('S', '12', -40_000, -4_800);
    const original = [same(goods), same(discount)];
    expect(creditAmounts({ original, earlier: [], credit: [goods] })).toEqual(exceeds);
    // A cent less than the total passes, a cent more does not.
    const below = row('S', '25', 64_159, 16_040);
    expect(creditAmounts({ original, earlier: [], credit: [below] })).toMatchObject({ ok: true });
    const above = row('S', '25', 64_161, 16_040);
    expect(creditAmounts({ original, earlier: [], credit: [above] })).toEqual(exceeds);
    // Several credits count together, and the rest with the discount still completes the invoice.
    const half = row('S', '25', 50_000, 12_500);
    const earlier = [same(half)];
    expect(creditAmounts({ original, earlier, credit: [half] })).toEqual(exceeds);
    expect(creditAmounts({ original, earlier, credit: [half, discount] })).toMatchObject({
      ok: true,
      complete: true,
    });
    // An invoice of 0 takes no credit of its positive row alone.
    const nil = [same(row('S', '25', 10_000, 2_500)), same(row('Z', '0', -12_500, 0))];
    expect(
      creditAmounts({ original: nil, earlier: [], credit: [row('S', '25', 10_000, 2_500)] }),
    ).toEqual(exceeds);
    expect(creditAmounts({ original: nil, earlier: [], credit: nil })).toMatchObject({
      ok: true,
      complete: true,
    });
  });

  it('refuses the credit that gives back all the money and leaves VAT of a row uncredited', () => {
    const uncredited = {
      ok: false,
      issues: [{ category: null, rate: null, code: 'vat_uncredited' }],
    };
    // The goods, 200.00 and 50.00 VAT, less a discount of 100.00 without VAT: 150.00.
    const goods = row('S', '25', 20_000, 5_000);
    const discount = row('Z', '0', -10_000, 0);
    const original = [same(goods), same(discount)];
    const most = row('S', '25', 12_000, 3_000);
    expect(creditAmounts({ original, earlier: [], credit: [most] })).toEqual(uncredited);
    // In two parts as well; the rest with the discount closes it, and no VAT is left.
    const earlier = [same(row('S', '25', 8_000, 2_000))];
    expect(creditAmounts({ original, earlier, credit: [row('S', '25', 4_000, 1_000)] })).toEqual(
      uncredited,
    );
    expect(
      creditAmounts({ original, earlier, credit: [row('S', '25', 12_000, 3_000), discount] }),
    ).toMatchObject({ ok: true, complete: true });
    // VAT left of two rows that cancel each other out is left all the same.
    const two = [
      same(row('S', '25', 10_000, 2_500)),
      same(row('S', '10', 5_000, 500)),
      same(row('S', '20', -2_500, -500)),
      same(row('Z', '0', -2_500, 0)),
    ];
    expect(
      creditAmounts({ original: two, earlier: [], credit: [row('S', '25', 10_000, 2_500)] }),
    ).toEqual(uncredited);
    // Without VAT on what is left there is none to credit.
    const free = [same(row('Z', '0', 20_000, 0)), same(row('E', '0', -10_000, 0))];
    expect(
      creditAmounts({ original: free, earlier: [], credit: [row('Z', '0', 10_000, 0)] }),
    ).toMatchObject({ ok: true, complete: false });
  });

  it('whatever was credited before, all that is left can be credited together', () => {
    const next = generator(1507);
    let refused = 0;
    for (let n = 0; n < 400; n += 1) {
      const specs: Spec[] = [
        { net: next(200, 400), category: 'S', rate: '25' },
        { net: next(0, 1) * next(1, 100), category: 'S', rate: '12' },
        { net: -next(1, 190), category: 'S', rate: ['0', '6'][next(0, 1)] as string },
      ].filter(({ net }) => net !== 0) as Spec[];
      const original = document(specs).rows.map((r) => same(r as never));
      const earlier: CreditedRow[] = [];
      const left = new Map(original.map((r) => [r.rate, r.taxable]));
      const credit = (parts: Spec[]) => {
        const answer = creditAmounts({ original, earlier, credit: document(parts).rows });
        if (!answer.ok) return answer;
        for (const r of answer.rows) {
          earlier.push(same(r as never));
          left.set(r.rate, (left.get(r.rate) as number) - r.taxable);
        }
        return answer;
      };
      const rest = (): Spec[] =>
        [...left].flatMap(([rate, net]) => (net === 0 ? [] : [{ net, category: 'S', rate }]));
      let open = true;
      for (let k = 0; k < 60 && open; k += 1) {
        const of = next(0, 2) === 0 ? '12' : '25';
        const most = left.get(of) ?? 0;
        if (most <= 0) continue;
        const answer = credit([{ net: next(1, Math.min(most, 40)), category: 'S', rate: of }]);
        if (!answer.ok && answer.issues[0]?.code === 'vat_uncredited') refused += 1;
        const sumOf = (rows: readonly CreditedRow[]) =>
          rows.reduce((total, r) => total + r.taxable + r.tax, 0);
        open = sumOf(earlier) !== sumOf(original);
      }
      if (rest().length > 0 && open) {
        expect(credit(rest())).toMatchObject({ ok: true, complete: true });
      }
      // What closed the invoice left no VAT of any rate.
      for (const r of original) {
        const mine = earlier.filter((e) => e.rate === r.rate);
        expect(mine.reduce((total, e) => total + e.tax, 0)).toBe(r.tax);
      }
    }
    // The rule was met on the way, or this shows nothing.
    expect(refused).toBeGreaterThan(20);
  });

  it('takes no more tax than remains from a part of a negative row', () => {
    const original = [same(row('S', '12', 1_000, 120)), same(row('S', '25', -6, -2))];
    const earlier = [
      same(row('S', '12', 100, 12)),
      same(row('S', '25', -2, -1)),
      same(row('S', '25', -2, -1)),
    ];
    const credit = [row('S', '12', 100, 12), row('S', '25', -1, -1)];
    expect(creditAmounts({ original, earlier, credit })).toEqual({
      ok: true,
      rows: [partOf(row('S', '12', 100, 12), 900, 108), partOf(row('S', '25', -1, 0), -2, 0)],
      complete: false,
    });
  });

  it('asks for a total above 0, or 0 for an invoice of 0', () => {
    const notPositive = {
      ok: false,
      issues: [{ category: null, rate: null, code: 'credit_not_positive' }],
    };
    const original = [same(row('S', '25', 1_000, 250)), same(row('S', '12', -500, -60))];
    expect(creditAmounts({ original, earlier: [], credit: [row('S', '12', -500, -60)] })).toEqual(
      notPositive,
    );
    expect(creditAmounts({ original, earlier: [], credit: [row('S', '25', 0, 0)] })).toEqual(
      notPositive,
    );
    expect(creditAmounts({ original, earlier: [], credit: [] })).toEqual(notPositive);
    const nil = document([z0(0)]).rows;
    expect(creditAmounts({ original: nil.map(same), earlier: [], credit: nil })).toEqual({
      ok: true,
      rows: [{ ...row('Z', '0', 0, 0), taxableBase: 0, taxBase: 0 }],
      complete: true,
    });
  });

  it('reaches the original exactly for 300 invoices credited in random parts', () => {
    const next = generator(1506);
    const at = { from: 'EUR', to: 'SEK' };
    for (let n = 0; n < 300; n += 1) {
      const exchangeRate = `${next(1, 15)}.${String(next(1, 999999))}`;
      const small = next(0, 1) === 1;
      const specs: Spec[] = Array.from({ length: next(1, 8) }, () => ({
        net: small ? next(1, 30) : next(1, 500_000),
        category: 'S' as const,
        rate: ['6', '12', '25'][next(0, 2)] as string,
      }));
      // Enough of one positive row is kept for the last credit to outweigh a discount.
      const reserve = small ? 1_000 : 1_000_000;
      specs.push(s25(reserve));
      if (next(0, 1) === 1)
        specs.push({ net: -next(1, small ? 30 : 5_000), category: 'S', rate: '0' });
      const invoice = document(specs);
      const base = baseAmounts({ ...invoice, ...at, exchangeRate });
      const original: CreditedRow[] = invoice.rows.map(
        (r, i) => ({ ...r, ...base.rows[i] }) as CreditedRow,
      );
      const left = new Map(original.map((r) => [`${r.category}|${r.rate}`, r.taxable]));
      const earlier: CreditedRow[] = [];

      const credit = (parts: Spec[], last: boolean): void => {
        const doc = document(parts);
        const answer = creditAmounts({ original, earlier, credit: doc.rows });
        if (!answer.ok) {
          expect(last).toBe(false);
          expect(answer.issues.map((issue) => issue.code)).toEqual(['credit_not_positive']);
          return;
        }
        expect(answer.complete).toBe(last);
        const posted = baseAmounts({ lines: doc.lines, rows: answer.rows, ...at, exchangeRate });
        expectBalanced(doc.lines, posted);
        for (const [i, r] of answer.rows.entries()) {
          earlier.push({ ...r, ...posted.rows[i] } as CreditedRow);
        }
        for (const part of parts) {
          const key = `${part.category}|${part.rate}`;
          left.set(key, (left.get(key) as number) - part.net);
        }
      };
      const remaining = (share: (amount: number, rate: string) => number): Spec[] =>
        original.flatMap((r) => {
          const net = share(left.get(`${r.category}|${r.rate}`) as number, r.rate);
          return net === 0 ? [] : [{ net, category: 'S' as const, rate: r.rate }];
        });

      for (let k = next(0, 12); k > 0; k -= 1) {
        const parts = remaining((amount, rate) => {
          const free = rate === '25' ? Math.max(amount - reserve, 0) : amount;
          return free < 0 ? -next(0, -free) : next(0, free);
        });
        if (parts.length > 0) credit(parts, false);
      }
      credit(
        remaining((amount) => amount),
        true,
      );

      for (const r of original) {
        const mine = earlier.filter((e) => e.category === r.category && e.rate === r.rate);
        for (const member of ['taxable', 'tax', 'taxableBase', 'taxBase'] as const) {
          expect(mine.reduce((total, e) => total + e[member], 0)).toBe(r[member]);
        }
      }
    }
  });

  it('takes no base amount for a part of a row whose earlier credits passed it, and the last one settles it', () => {
    const original = [{ ...row('S', '25', 10_001, 2_500), taxableBase: 877, taxBase: 219 }];
    const half = { ...row('S', '25', 5_000, 1_250), taxableBase: 439, taxBase: 110 };
    const left = (taxable: number) =>
      creditAmounts({
        original,
        earlier: [half, { ...half, taxable: 4_999 }],
        credit: [row('S', '25', taxable, 0)],
      });
    expect(left(1)).toEqual({
      ok: true,
      rows: [partOf(row('S', '25', 1, 0), 0, 0)],
      complete: false,
    });
    expect(left(2)).toEqual({
      ok: true,
      rows: [{ ...row('S', '25', 2, 0), taxableBase: -1, taxBase: -1 }],
      complete: true,
    });
  });

  it('keeps the base amounts of many small parts within the row, of either sign, at any rate', () => {
    const next = generator(1512);
    const at = { from: 'SEK', to: 'EUR' };
    let held = 0;
    for (let n = 0; n < 300; n += 1) {
      const exchangeRate = `0.${String(next(1, 99999)).padStart(5, '0')}`;
      // The goods outweigh the discount in every part, and what is left of them outweighs what is
      // left of it, so that each part is a credit within the invoice's total.
      const [goods, discount] = [next(2_000, 9_000), -next(1, 400)];
      const invoice = document([s25(discount), { net: goods, category: 'S', rate: '12' }]);
      const base = baseAmounts({ ...invoice, ...at, exchangeRate });
      const original = invoice.rows.map((r, i) => ({ ...r, ...base.rows[i] }) as CreditedRow);
      const earlier: CreditedRow[] = [];
      let left: [number, number] = [discount, goods];
      while (left[1] > 0) {
        const cut = -next(0, Math.min(9, -left[0]));
        const some = Math.min(left[1], next(20, 200));
        const last = left[1] - some < 1_000;
        const parts = last ? left : ([cut, some] as const);
        left = [left[0] - parts[0], left[1] - parts[1]];
        const doc = document([s25(parts[0]), { net: parts[1], category: 'S', rate: '12' }]);
        const answer = creditAmounts({ original, earlier, credit: doc.rows });
        if (!answer.ok) throw new Error(JSON.stringify(answer.issues));
        const posted = baseAmounts({ lines: doc.lines, rows: answer.rows, ...at, exchangeRate });
        expectBalanced(doc.lines, posted);
        for (const [i, r] of answer.rows.entries()) {
          if (convertAmount(r.taxable, 'SEK', 'EUR', exchangeRate) !== posted.rows[i]?.taxableBase)
            held += 1;
          earlier.push({ ...r, ...posted.rows[i] } as CreditedRow);
        }
        for (const r of original) {
          const mine = earlier.filter((e) => e.rate === r.rate);
          for (const member of ['taxableBase', 'taxBase'] as const) {
            const sum = mine.reduce((total, e) => total + e[member], 0);
            const name = `${n}: ${member} of ${r.rate} at ${exchangeRate}`;
            expect(sum, name).toBeGreaterThanOrEqual(Math.min(0, r[member]));
            expect(sum, name).toBeLessThanOrEqual(Math.max(0, r[member]));
            if (last) expect(sum, name).toBe(r[member]);
          }
        }
      }
    }
    expect(held).toBeGreaterThan(300);
  });
});
