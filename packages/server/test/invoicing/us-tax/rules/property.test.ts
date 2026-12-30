// Seeded property tests (T15US02): the rows add up, any split of a line into credits ends at 0
// and never goes below it, every ok plan is one the adapter takes, and no text makes the plan
// throw. Each case's seed is its number, so a failure names it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { taxRequestProblem } from '../../../../src/adapters/tax-provider.ts';
import { applyAnswer } from '../../../../src/invoicing/us-tax/answer.ts';
import { type CreditRow, creditLine } from '../../../../src/invoicing/us-tax/credit.ts';
import type { UsTaxBuyer, UsTaxLine } from '../../../../src/invoicing/us-tax/plan.ts';
import { taxRequestOf } from '../../../../src/invoicing/us-tax/request.ts';
import { buyer, fakeStore, line, okPlan, plan, TAX_DATE, usPack } from './support.ts';

const CASES = 400;

/** mulberry32: a small seeded generator; `int(n)` is 0 to n - 1. */
function seeded(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T>(list: readonly T[]) => list[int(list.length)] as T;
  return { int, pick };
}

/** Splits `net` into credits, checking after each that nothing is below 0; then all is 0. */
function creditAll(seed: number, net: number, rows: readonly CreditRow[]): void {
  const { int } = seeded(seed);
  const cuts = Array.from({ length: int(12) }, () => int(net + 1)).sort((a, b) => a - b);
  const edges = [0, ...cuts, net];
  const amounts = edges.slice(1).map((edge, i) => edge - (edges[i] as number));
  for (let i = amounts.length - 1; i > 0; i--) {
    const j = int(i + 1);
    [amounts[i], amounts[j]] = [amounts[j] as number, amounts[i] as number];
  }
  const tax = rows.reduce((sum, r) => sum + r.tax, 0);
  const posted: CreditRow[] = [];
  let creditedNet = 0;
  let creditedTax = 0;
  for (const amount of amounts) {
    const credited = { net: creditedNet, tax: creditedTax, rows: posted };
    const result = creditLine({ net, tax, rows, credited, amount });
    if (!result.ok) throw new Error(`seed ${seed}: ${result.code}`);
    expect(result.tax, `seed ${seed}`).toBe(result.rows.reduce((sum, r) => sum + r.tax, 0));
    expect(result.tax, `seed ${seed}`).toBeGreaterThanOrEqual(0);
    creditedNet += amount;
    creditedTax += result.tax;
    posted.push(...result.rows);
    for (const row of rows) {
      const own = posted.filter((p) => p.key === row.key);
      expect(Math.min(...result.rows.flatMap((r) => [r.tax, r.taxable]))).toBeGreaterThanOrEqual(0);
      const restTax = row.tax - own.reduce((sum, r) => sum + r.tax, 0);
      const restTaxable = row.taxable - own.reduce((sum, r) => sum + r.taxable, 0);
      expect(restTax, `seed ${seed} tax of ${row.key}`).toBeGreaterThanOrEqual(0);
      expect(restTaxable, `seed ${seed} taxable of ${row.key}`).toBeGreaterThanOrEqual(0);
      if (creditedNet === net) expect([restTax, restTaxable], `seed ${seed}`).toEqual([0, 0]);
    }
  }
  expect([creditedNet, creditedTax], `seed ${seed}`).toEqual([net, tax]);
}

let store: Awaited<ReturnType<typeof fakeStore>>;
beforeAll(async () => {
  store = await fakeStore();
});
afterAll(() => store.remove());

describe('properties', () => {
  it('adds the rows up to the lines and the lines to the total, and credits to 0', async () => {
    const places: [string, string][] = [
      ['CA', '94103'],
      ['CA', '90001'],
      ['NY', '10001'],
      ['TX', '78701'],
      ['TX', '75001'],
      ['OR', '97001'],
    ];
    for (let seed = 1; seed <= CASES; seed++) {
      const { int, pick } = seeded(seed);
      const [region, postalCode] = pick(places);
      const to = buyer({ region, postalCode, taxExempt: int(8) === 0 });
      const lines: UsTaxLine[] = Array.from({ length: 1 + int(5) }, (_, i) =>
        line({ id: `l${i}`, net: int(pick([3, 50, 100_000])) }),
      );
      const taxPlan = okPlan({ buyer: to, lines });
      const answer =
        taxPlan.provider.length > 0
          ? await store.calculate(taxPlan, to)
          : { totalTax: 0, lines: [] };
      const result = applyAnswer(taxPlan, lines, answer);
      if (!result.ok) throw new Error(`seed ${seed}: mismatch`);
      for (const got of result.lines) {
        const own = result.rows.filter((r) => r.lineId === got.lineId);
        expect(
          own.reduce((sum, r) => sum + r.tax, 0),
          `seed ${seed}`,
        ).toBe(got.tax);
      }
      expect(result.lines.reduce((sum, l) => sum + l.tax, 0)).toBe(result.taxTotal);
      expect(new Set(result.rows.map((r) => r.key)).size).toBe(result.rows.length);
      for (const l of lines) {
        creditAll(
          seed * 7 + l.net,
          l.net,
          result.rows.filter((r) => r.lineId === l.id),
        );
      }
    }
  });

  it('splits any rows into credits in any order and ends at 0', () => {
    for (let seed = 1; seed <= CASES * 3; seed++) {
      const { int, pick } = seeded(seed);
      const net = 1 + int(pick([4, 30, 500, 100_000]));
      const rows = Array.from({ length: 1 + int(6) }, (_, i) => ({
        key: `r${i}`,
        taxable: int(2) === 0 ? net : int(net + 1),
        tax: int(pick([2, 6, 40, 1_000])),
      }));
      creditAll(seed, net, rows);
    }
  });

  it('never throws on text, and every ok plan is one the adapter takes', () => {
    const junk = [
      '',
      ' ',
      '\u0000',
      '\n',
      'us',
      'USA',
      'C1',
      'ZZ',
      'Ω≈ç',
      '😀',
      '__proto__',
      'constructor',
      "'; --",
      '-1',
      '1e9',
      '0.0',
      'x'.repeat(5_000),
    ];
    const classes = [...(usPack().tax?.taxClasses ?? []).map((c) => c.id), '', null];
    let accepted = 0;
    for (let seed = 1; seed <= CASES * 10; seed++) {
      const { int, pick } = seeded(seed);
      const field = <T>(good: T) => (int(5) === 0 ? pick(junk) : good);
      const to: UsTaxBuyer = buyer({
        country: field(pick(['US', 'US', 'US', 'DE', 'CA', ''])),
        line1: field('1 Test Street'),
        city: field('Testville'),
        region: field(pick(['CA', 'NY', 'TX', 'OR', 'WA'])),
        postalCode: field(pick(['94103', '10001-1234'])),
        vatNumber: field(pick(['DE123456789', null])),
        vatValid: pick([true, false, null]),
      });
      const lines = Array.from({ length: 1 + int(3) }, (_, i) =>
        line({
          id: `l${i}`,
          net: int(1_000),
          quantity: field(pick(['1', '2.500000', '0.000001'])),
          supply: pick(['goods', 'services'] as const),
          taxClass: field(pick(classes)),
        }),
      );
      const result = plan({ buyer: to, lines });
      if (!result.ok) {
        expect(result.issues.length, `seed ${seed}`).toBeGreaterThan(0);
        continue;
      }
      expect(result.provider.length + result.none.length).toBe(lines.length);
      if (result.provider.length === 0) continue;
      accepted += 1;
      const request = taxRequestOf(result, { currency: 'USD', taxDate: TAX_DATE, buyer: to });
      expect(taxRequestProblem(request), `seed ${seed}`).toBeNull();
    }
    expect(accepted).toBeGreaterThan(300);
  });
});
