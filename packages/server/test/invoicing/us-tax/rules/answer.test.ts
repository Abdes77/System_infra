// `applyAnswer` with answers of the fake provider and hand-made ones, and `jurisdictionTotals`
// (T15US02). The fake's figures are invented (its fixture).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TaxBreakdownEntry, TaxCalcLine } from '../../../../src/adapters/tax-provider.ts';
import { applyAnswer, type UsTaxRow } from '../../../../src/invoicing/us-tax/answer.ts';
import type { UsTaxBuyer, UsTaxLine } from '../../../../src/invoicing/us-tax/plan.ts';
import { jurisdictionTotals } from '../../../../src/invoicing/us-tax/totals.ts';
import { buyer, fakeStore, line, okPlan } from './support.ts';

let store: Awaited<ReturnType<typeof fakeStore>>;
beforeAll(async () => {
  store = await fakeStore();
});
afterAll(() => store.remove());

async function applied(to: UsTaxBuyer, lines: UsTaxLine[]) {
  const plan = okPlan({ buyer: to, lines });
  const result = applyAnswer(plan, lines, await store.calculate(plan, to));
  if (!result.ok) throw new Error('mismatch');
  return result;
}

function entry(over: Partial<TaxBreakdownEntry> = {}): TaxBreakdownEntry {
  return {
    level: 'state',
    country: 'US',
    region: 'CA',
    name: 'California',
    code: null,
    rate: '6',
    taxable: 10_000,
    tax: 600,
    reason: 'standard_rated',
    ...over,
  };
}

const answerLine = (breakdown: TaxBreakdownEntry[], reference = 'line-1'): TaxCalcLine => ({
  reference,
  tax: breakdown.reduce((sum, e) => sum + e.tax, 0),
  breakdown,
});

const answerOf = (...lines: TaxCalcLine[]) => ({
  totalTax: lines.reduce((sum, l) => sum + l.tax, 0),
  lines,
});

function byHand(...breakdown: TaxBreakdownEntry[]) {
  const result = applyAnswer(okPlan(), [line()], answerOf(answerLine(breakdown)));
  if (!result.ok) throw new Error('mismatch');
  return result;
}

describe('answers of the fake', () => {
  it.each([
    ['CA', '94103', '8.25', [600, 125, 100], ['6', '1.25', '1']],
    ['NY', '10001', '8.875', [400, 450, 38], ['4', '4.5', '0.375']],
    ['TX', '78701', '10.2499', [500, 500, 25], ['5', '4.9999', '0.25']],
  ])('taxes %s with a row per jurisdiction', async (region, postalCode, rate, taxes, rates) => {
    const result = await applied(buyer({ region, postalCode }), [line()]);
    const total = taxes.reduce((sum, t) => sum + t, 0);
    expect(result.lines).toEqual([
      {
        lineId: 'line-1',
        taxCode: 'US_ST',
        category: 'S',
        rate,
        tax: total,
        reason: 'us_destination',
      },
    ]);
    expect(result.taxTotal).toBe(total);
    expect(result.rows.map((r) => r.tax)).toEqual(taxes);
    expect(result.rows.map((r) => r.rate)).toEqual(rates);
    expect(result.rows.map((r) => r.level)).toEqual(['state', 'county', 'city']);
    expect(result.rows.every((r) => r.taxable === 10_000 && r.region === region)).toBe(true);
    expect(result.rows[0]?.key).toMatch(new RegExp(`^line-1:state:${region}:`));
  });

  it('gives an exempt buyer US_EX with one row and the reason of the provider', async () => {
    const result = await applied(buyer({ taxExempt: true }), [line()]);
    expect(result.lines[0]).toMatchObject({
      taxCode: 'US_EX',
      category: 'E',
      rate: '0',
      tax: 0,
      reason: 'customer_exempt',
    });
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      key: 'line-1:state:CA:California',
      taxable: 10_000,
      tax: 0,
      level: 'state',
      reason: 'customer_exempt',
    });
  });

  it('gives a line without tax US_NT with one row and no jurisdiction', async () => {
    const to = buyer({ country: 'DE', vatNumber: 'DE123456789', vatValid: true });
    const lines = [line({ supply: 'services', taxClass: 'software-as-a-service' })];
    const plan = okPlan({ buyer: to, lines });
    const result = applyAnswer(plan, lines, { totalTax: 0, lines: [] });
    expect(result).toEqual({
      ok: true,
      taxTotal: 0,
      lines: [
        {
          lineId: 'line-1',
          taxCode: 'US_NT',
          category: 'O',
          rate: '0',
          tax: 0,
          reason: 'us_export',
        },
      ],
      rows: [
        {
          key: 'line-1',
          lineId: 'line-1',
          taxCode: 'US_NT',
          category: 'O',
          rate: '0',
          taxable: 10_000,
          tax: 0,
          level: null,
          region: null,
          name: null,
          code: null,
          reason: 'us_export',
        },
      ],
    });
  });

  it('keeps a line of net 0 at tax 0', async () => {
    const result = await applied(buyer(), [line({ net: 0 }), line({ id: 'line-2' })]);
    expect(result.lines.map((l) => l.tax)).toEqual([0, 825]);
    expect(result.rows.filter((r) => r.lineId === 'line-1')).toMatchObject([
      { taxCode: 'US_EX', taxable: 0, tax: 0 },
    ]);
  });
});

describe('rules', () => {
  it('leaves a jurisdiction taxed at 0 out of the rate and the rows', () => {
    const result = byHand(entry(), entry({ level: 'county', name: 'Zero', rate: '0', tax: 0 }));
    expect(result.lines[0]?.rate).toBe('6');
    expect(result.rows).toHaveLength(1);
  });

  it('stores a rate with at most 4 decimals, half up, from the exact sum', () => {
    const result = byHand(
      entry({ rate: '4.00005', tax: 400 }),
      entry({ level: 'county', rate: '0.000049', tax: 0 }),
    );
    expect(result.rows.map((r) => r.rate)).toEqual(['4.0001', '0']);
    expect(result.lines[0]?.rate).toBe('4.0001');
    expect(byHand(entry({ rate: '4.99995', tax: 500 })).lines[0]?.rate).toBe('5');
    const small = entry({ rate: '0.00004', tax: 0 });
    expect(byHand(small, entry({ level: 'city', rate: '0.00001', tax: 0 })).lines[0]?.rate).toBe(
      '0.0001',
    );
  });

  it('never recomputes the tax of the provider', () => {
    expect(byHand(entry({ tax: 599 })).lines[0]?.tax).toBe(599);
  });

  it('numbers a key an answer repeats', () => {
    const rows = byHand(entry(), entry(), entry()).rows;
    expect(rows.map((r) => r.key)).toEqual([
      'line-1:state:CA:California',
      'line-1:state:CA:California:2',
      'line-1:state:CA:California:3',
    ]);
  });

  it('takes the code of a jurisdiction into its key before its name', () => {
    expect(byHand(entry({ code: 'X1' })).rows[0]?.key).toBe('line-1:state:CA:X1');
  });

  it('takes a text without the white space at its ends, as a field stores it', () => {
    const spaced = entry({ region: ' CA', name: ' California\n', code: '  ', reason: ' ' });
    const [state] = byHand(spaced).rows;
    expect(state).toMatchObject({
      key: 'line-1:state:CA:California',
      region: 'CA',
      name: 'California',
      code: null,
      reason: null,
    });
    // With and without the space they are one jurisdiction: told apart by number, as when read back.
    const twins = byHand(entry({ name: 'Transit ' }), entry({ name: 'Transit' })).rows;
    expect(twins.map(({ key }) => key)).toEqual([
      'line-1:state:CA:Transit',
      'line-1:state:CA:Transit:2',
    ]);
    expect(byHand(entry({ code: ' X1 ' })).rows[0]).toMatchObject({
      key: 'line-1:state:CA:X1',
      code: 'X1',
    });
    expect(byHand(entry({ name: 'x'.repeat(500) })).rows).toHaveLength(1);
  });

  it('refuses a text no field stores as it is', () => {
    const broken = ['Bay\nside', 'Bay\u2028side', 'Bay\u2029side', 'Bay\u0000side', 'Bay\ud800'];
    for (const name of ['x'.repeat(501), ...broken]) {
      for (const over of [{ name }, { region: name }, { code: name }, { reason: name }]) {
        expect(applyAnswer(okPlan(), [line()], answerOf(answerLine([entry(over)])))).toEqual({
          ok: false,
          issues: [{ lineId: null, field: 'lines', code: 'answer_mismatch' }],
        });
      }
    }
  });

  it('refuses an answer that misses, adds or repeats a line or does not add up', () => {
    const good = answerLine([entry()]);
    const bad = [
      answerOf(),
      answerOf(good, answerLine([entry()], 'other')),
      answerOf(good, good),
      answerOf(answerLine([entry()], 'other')),
      { totalTax: 601, lines: [good] },
      answerOf({ ...good, tax: 601 }),
      answerOf(answerLine([entry({ rate: 'six' })])),
      answerOf(answerLine([entry({ rate: '0' })])),
      answerOf(answerLine([entry({ taxable: 0 })])),
      answerOf(answerLine([entry({ tax: -1 })])),
      answerOf(answerLine([entry({ tax: 0.5 })])),
    ];
    for (const answer of bad) {
      expect(applyAnswer(okPlan(), [line()], answer)).toEqual({
        ok: false,
        issues: [{ lineId: null, field: 'lines', code: 'answer_mismatch' }],
      });
    }
  });
});

describe('lines that are not those of the plan', () => {
  const planned = [line(), line({ id: 'line-2' })];
  const answer = answerOf(answerLine([entry()]), answerLine([entry()], 'line-2'));

  it.each([
    ['one is left out', [line()]],
    ['one is given twice', [...planned, line()]],
    ['one is unknown', [...planned, line({ id: 'other' })]],
  ])('throws when %s, never a total its lines do not add up to', (_case, lines) => {
    expect(() => applyAnswer(okPlan({ lines: planned }), lines, answer)).toThrow(TypeError);
  });
});

describe('jurisdictionTotals', () => {
  it('sums per jurisdiction, code and rate in an order that does not depend on the rows', async () => {
    const lines = [line({ id: 'a' }), line({ id: 'b', net: 20_000 })];
    const { rows } = await applied(buyer(), lines);
    const totals = jurisdictionTotals(rows);
    expect(totals.map((t) => [t.level, t.rate, t.taxable, t.tax])).toEqual([
      ['state', '6', 30_000, 1_800],
      ['county', '1.25', 30_000, 375],
      ['city', '1', 30_000, 300],
    ]);
    expect(jurisdictionTotals([...rows].reverse())).toEqual(totals);
    expect(rows.map((r) => r.tax)).toEqual([600, 125, 100, 1_200, 250, 200]);
  });

  it('keeps codes and rates apart, and a reason only when all rows share it', () => {
    const row = (over: Partial<UsTaxRow>): UsTaxRow => ({
      key: 'k',
      lineId: 'l',
      taxCode: 'US_NT',
      category: 'O',
      rate: '0',
      taxable: 100,
      tax: 0,
      level: null,
      region: null,
      name: null,
      code: null,
      reason: 'us_export',
      ...over,
    });
    const totals = jurisdictionTotals([
      row({}),
      row({ reason: 'us_not_registered' }),
      row({ taxCode: 'US_ST', category: 'S', rate: '6', level: 'state', tax: 6 }),
      row({ taxCode: 'US_ST', category: 'S', rate: '5', level: 'state', tax: 5 }),
    ]);
    expect(totals.map((t) => [t.taxCode, t.rate, t.taxable, t.reason])).toEqual([
      ['US_ST', '5', 100, 'us_export'],
      ['US_ST', '6', 100, 'us_export'],
      ['US_NT', '0', 200, null],
    ]);
  });
});
