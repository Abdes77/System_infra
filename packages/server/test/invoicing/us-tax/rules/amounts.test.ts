// The amounts of a provider invoice and the check that they add up (T15US04a). Pure; the only
// thing made is the fake tax provider's folder.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assertProviderBalance,
  type BalanceKind,
  type BalanceLine,
  type BalanceProblem,
  balanceProblem,
  type ProviderDocument,
  providerAmounts,
} from '../../../../src/invoicing/us-tax/amounts.ts';
import { applyAnswer, type UsTaxRow } from '../../../../src/invoicing/us-tax/answer.ts';
import type { UsTaxPlan } from '../../../../src/invoicing/us-tax/plan.ts';
import { buyer, fakeStore, line, okPlan } from './support.ts';

function row(over: Partial<UsTaxRow> & { lineId: string }): UsTaxRow {
  return {
    key: `${over.lineId}:${over.level ?? 'state'}`,
    taxCode: 'US_ST',
    category: 'S',
    rate: '6',
    taxable: 10_000,
    tax: 600,
    level: 'state',
    region: 'CA',
    name: 'California',
    code: null,
    reason: 'standard_rated',
    ...over,
  };
}

const EUR_LINES = [{ lineId: 'a', net: 10_000, tax: 625 }];
const EUR_ROWS = [
  row({ lineId: 'a' }),
  row({ lineId: 'a', level: 'county', rate: '0.25', tax: 25 }),
];
const eur = () =>
  providerAmounts({
    lines: EUR_LINES,
    rows: EUR_ROWS,
    from: 'EUR',
    to: 'USD',
    exchangeRate: '1.0825',
  });

/** One taxed line with one row, converted. */
function single(net: number, tax: number, from: string, to: string, exchangeRate: string) {
  return providerAmounts({
    lines: [{ lineId: 'a', net, tax }],
    rows: [row({ lineId: 'a', taxable: net, tax })],
    from,
    to,
    exchangeRate,
  });
}

describe('providerAmounts', () => {
  it('gives the table of the EUR invoice in USD at 1.0825', () => {
    const out = eur();
    expect(out.lines).toEqual([{ lineId: 'a', net: 10_000, tax: 625, netBase: 10_825 }]);
    expect(out.rows.map((r) => [r.taxable, r.taxableBase, r.tax, r.taxBase])).toEqual([
      [10_000, 10_825, 600, 650],
      [10_000, 10_825, 25, 27],
    ]);
    expect(out.totals).toEqual({
      net: 10_000,
      tax: 625,
      total: 10_625,
      netBase: 10_825,
      taxBase: 677,
      totalBase: 11_502,
    });
    expect(out.rows[1]).toEqual({ ...EUR_ROWS[1], taxableBase: 10_825, taxBase: 27 });
  });

  it('converts USD to JPY at 150.25', () => {
    const out = single(1_999, 145, 'USD', 'JPY', '150.25');
    expect([out.totals.netBase, out.totals.taxBase]).toEqual([3_003, 218]);
  });

  it('converts JPY to USD at 0.0066', () => {
    const out = single(1_500, 109, 'JPY', 'USD', '0.0066');
    expect([out.totals.netBase, out.totals.taxBase]).toEqual([990, 72]);
  });

  it('never converts a total: two rows of tax 1 at 0.5 are 1 + 1', () => {
    const out = providerAmounts({
      lines: [{ lineId: 'a', net: 100, tax: 2 }],
      rows: [
        row({ lineId: 'a', taxable: 100, tax: 1 }),
        row({ lineId: 'a', level: 'county', taxable: 100, tax: 1 }),
      ],
      from: 'EUR',
      to: 'USD',
      exchangeRate: '0.5',
    });
    expect(out.totals).toMatchObject({ tax: 2, taxBase: 2, netBase: 50, totalBase: 52 });
  });

  it('converts a line below 0 with its sign', () => {
    const out = providerAmounts({
      lines: [{ lineId: 'a', net: -400, tax: 0 }],
      rows: [row({ lineId: 'a', taxCode: 'US_NT', category: 'O', taxable: -400, tax: 0 })],
      from: 'EUR',
      to: 'USD',
      exchangeRate: '1.0825',
    });
    expect([out.lines[0]?.netBase, out.rows[0]?.taxableBase]).toEqual([-433, -433]);
  });

  it('takes a rate of 12 decimals exactly', () => {
    const out = single(1_000_000_000_000, 0, 'EUR', 'USD', '1.000000000001');
    expect(out.totals.netBase).toBe(1_000_000_000_001);
  });

  it('keeps every base equal to the amount for one currency, which needs the rate 1', () => {
    const out = single(1_999, 145, 'USD', 'USD', '1.000');
    expect(out.totals).toMatchObject({ netBase: 1_999, taxBase: 145, totalBase: 2_144 });
    expect(() => single(1_999, 145, 'USD', 'USD', '1.5')).toThrow(RangeError);
  });

  it.each([
    ['a line without a row', [...EUR_LINES, { lineId: 'b', net: 1, tax: 0 }], EUR_ROWS, '1.0825'],
    ['a row without a line', EUR_LINES, [...EUR_ROWS, row({ lineId: 'b' })], '1.0825'],
    ['a line id twice', [...EUR_LINES, ...EUR_LINES], EUR_ROWS, '1.0825'],
    ['a rate that is none', EUR_LINES, EUR_ROWS, '0'],
    ['a rate that is no text of one', EUR_LINES, EUR_ROWS, '1e3'],
    ['an amount that is no integer', [{ lineId: 'a', net: 1.5, tax: 625 }], EUR_ROWS, '1.0825'],
  ])('throws a RangeError for %s', (_what, lines, rows, exchangeRate) => {
    expect(() => providerAmounts({ lines, rows, from: 'EUR', to: 'USD', exchangeRate })).toThrow(
      RangeError,
    );
  });

  it('throws a RangeError for a sum outside the safe range', () => {
    const lines = ['a', 'b'].map((lineId) => ({ lineId, net: Number.MAX_SAFE_INTEGER, tax: 0 }));
    const rows = lines.map((l) => row({ lineId: l.lineId, taxable: 0, tax: 0 }));
    expect(() =>
      providerAmounts({ lines, rows, from: 'USD', to: 'USD', exchangeRate: '1' }),
    ).toThrow(RangeError);
  });

  it('never answers -0 and changes no input', () => {
    const lines = [Object.freeze({ lineId: 'a', net: -0, tax: -0 })];
    const rows = [Object.freeze(row({ lineId: 'a', taxable: -0, tax: -0 }))];
    const out = providerAmounts({ lines, rows, from: 'EUR', to: 'USD', exchangeRate: '2' });
    const figures = [out.lines[0], out.rows[0], out.totals].flatMap((o) => Object.values(o ?? {}));
    expect(figures.some((v) => Object.is(v, -0))).toBe(false);
    expect(Object.is(lines[0]?.net, -0)).toBe(true);
  });
});

/** A good document: a taxed line, a line without tax and an exempt line. */
function good(): ProviderDocument<BalanceLine> {
  const lines = [
    { lineId: 'a', net: 10_000, tax: 625, taxCode: 'US_ST' as const },
    { lineId: 'b', net: 200, tax: 0, taxCode: 'US_NT' as const },
    { lineId: 'c', net: 300, tax: 0, taxCode: 'US_EX' as const },
  ];
  const rows = [
    ...EUR_ROWS,
    row({ lineId: 'b', taxCode: 'US_NT', category: 'O', taxable: 200, tax: 0 }),
    row({ lineId: 'c', taxCode: 'US_EX', category: 'E', taxable: 300, tax: 0 }),
  ];
  return providerAmounts({ lines, rows, from: 'EUR', to: 'USD', exchangeRate: '1.0825' });
}

const CHANGES: [BalanceProblem, (d: Doc) => unknown][] = [
  ['net_total', (d) => (d.totals.net += 1)],
  ['tax_total', (d) => (rowAt(d, 0).tax += 1)],
  ['total', (d) => (d.totals.total += 1)],
  ['line_tax', (d) => (rowAt(d, 1).lineId = 'b')],
  ['line_rows', (d) => (rowAt(d, 1).taxCode = 'US_EX')],
  ['untaxed_row', (d) => (rowAt(d, 2).taxable += 1)],
  ['taxable_above_net', (d) => (rowAt(d, 0).taxable += 1)],
  ['base_total', (d) => (d.totals.netBase += 1)],
];

describe('balanceProblem', () => {
  it('finds nothing in a good document, of either kind', () => {
    for (const kind of ['invoice', 'credit_note'] as BalanceKind[]) {
      expect(balanceProblem(good(), kind)).toBeNull();
      expect(() => assertProviderBalance(good(), kind)).not.toThrow();
    }
  });

  it.each(CHANGES)('answers %s for one changed figure', (code, change) => {
    const document = good();
    change(document);
    expect(balanceProblem(document, 'invoice')).toBe(code);
    expect(() => assertProviderBalance(document, 'invoice')).toThrow(
      new RangeError(`tax balance: ${code}`),
    );
  });

  it('throws without the amount for one that is no integer', () => {
    const document = good();
    document.totals.net = 1.5;
    expect(() => balanceProblem(document, 'invoice')).toThrow(
      new RangeError('tax amounts: an amount is not a safe integer'),
    );
  });

  it('answers line_rows for a line without a row and for a second row of an untaxed line', () => {
    const none = good();
    none.rows = none.rows.filter((r) => r.lineId !== 'b');
    expect(balanceProblem(none, 'invoice')).toBe('line_rows');
    const two = good();
    two.rows.push({ ...rowAt(two, 2) });
    expect(balanceProblem(two, 'invoice')).toBe('line_rows');
  });

  it('reads the code of a line without one from its rows', () => {
    const document = good();
    for (const l of document.lines) delete l.taxCode;
    expect(balanceProblem(document, 'invoice')).toBeNull();
    rowAt(document, 1).taxCode = 'US_EX';
    expect(balanceProblem(document, 'invoice')).toBe('line_rows');
  });

  it('checks the base of an untaxed row and the taxable base of a taxed one', () => {
    const untaxed = good();
    rowAt(untaxed, 2).taxableBase += 1;
    expect(balanceProblem(untaxed, 'invoice')).toBe('untaxed_row');
    const taxed = good();
    rowAt(taxed, 0).taxableBase += 1;
    expect(balanceProblem(taxed, 'invoice')).toBe('taxable_above_net');
    expect(balanceProblem(taxed, 'credit_note')).toBeNull();
  });

  it('answers taxable_above_net for such an entry of a provider answer, of an invoice only', () => {
    const lines = [line()];
    const plan = okPlan({ lines });
    const applied = applyAnswer(plan, lines, {
      totalTax: 720,
      lines: [
        {
          reference: 'line-1',
          tax: 720,
          breakdown: [
            {
              level: 'state',
              country: 'US',
              region: 'CA',
              name: 'California',
              code: null,
              rate: '6',
              taxable: 12_000,
              tax: 720,
              reason: 'standard_rated',
            },
          ],
        },
      ],
    });
    if (!applied.ok) throw new Error('the answer is accepted');
    const document = providerAmounts({
      lines: applied.lines.map((l) => ({ ...l, net: 10_000 })),
      rows: applied.rows,
      from: 'USD',
      to: 'USD',
      exchangeRate: '1',
    });
    expect(balanceProblem(document, 'invoice')).toBe('taxable_above_net');
    expect(balanceProblem(document, 'credit_note')).toBeNull();
  });
});

type Doc = ProviderDocument<BalanceLine>;

function rowAt(document: Doc, at: number) {
  const found = document.rows[at];
  if (!found) throw new Error('no such row');
  return found;
}

describe('the fake provider', () => {
  let store: Awaited<ReturnType<typeof fakeStore>>;
  beforeAll(async () => {
    store = await fakeStore();
  });
  afterAll(() => store.remove());

  it.each([
    ['CA', '94103'],
    ['NY', '10001'],
    ['TX', '78701'],
  ])('gives documents without a balance problem for %s', async (region, postalCode) => {
    const to = buyer({ region, postalCode });
    const lines = [
      line({ id: 'taxed', net: 9_999 }),
      line({ id: 'exempt', net: 1_234 }),
      line({ id: 'none', net: -500 }),
    ];
    const planned = okPlan({ buyer: to, lines: lines.slice(0, 2) });
    // One line the provider finds nontaxable and one without tax, which no plan of one US
    // destination holds together with taxed lines.
    const plan: UsTaxPlan = {
      ok: true,
      provider: planned.provider.map((p) =>
        p.lineId === 'exempt' ? { ...p, taxCode: 'txcd_00000000' } : p,
      ),
      none: [{ lineId: 'none', reason: 'us_not_registered' }],
    };
    const applied = applyAnswer(plan, lines, await store.calculate(plan, to));
    if (!applied.ok) throw new Error('mismatch');
    expect(applied.lines.map((l) => l.taxCode)).toEqual(['US_ST', 'US_EX', 'US_NT']);
    const document = providerAmounts({
      lines: applied.lines.map((l, i) => ({ ...l, net: lines[i]?.net ?? 0 })),
      rows: applied.rows,
      from: 'USD',
      to: 'EUR',
      exchangeRate: '0.923456789012',
    });
    expect(document.totals.tax).toBeGreaterThan(0);
    expect(balanceProblem(document, 'invoice')).toBeNull();
  });
});
