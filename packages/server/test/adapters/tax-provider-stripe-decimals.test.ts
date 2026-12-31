// The Stripe Tax driver's border in currencies where Stripe's amount has other decimals than ours:
// `@erp/money` keeps thirteen currencies in whole units while Stripe's amounts for them have two
// decimals (`../../src/adapters/stripe-decimals.ts` names the page and the day). What is sent to
// Stripe and what is read back is checked in both directions. Stripe is never called: the answers
// are written here and served by the file fake of the gate, as in tax-provider-stripe.test.ts.
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import type { Egress } from '@erp/egress';
import { CURRENCY_CODES } from '@erp/money';
import * as fc from 'fast-check';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  encodeTaxReversal,
  readFakeEgress,
  stripeTaxProvider,
  type TaxCalcRequest,
} from '../../src/adapters/index.ts';
import {
  CALCULATIONS_KEY,
  lineItemsKey,
  REVERSAL_KEY,
  serveStripe,
  transactionKey,
  transactionLinesKey,
} from './fixtures/stripe-tax/index.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const ACCOUNT = 'acct_PlantedAcct7788';
const CALC_ID = 'taxcalc_1Decimals0001';
const TX_ID = 'tax_1Decimals0001';

/** Kept in whole units by `@erp/money`, two decimals at Stripe: written out, not read from the code. */
const WHOLE_HERE_TWO_AT_STRIPE = [
  'AFN',
  'ALL',
  'COP',
  'HUF',
  'IDR',
  'ISK',
  'LAK',
  'LBP',
  'MMK',
  'PKR',
  'SOS',
  'UGX',
  'YER',
];

const savedDir = process.env.FAKE_EGRESS_DIR;
let base = '';
let dir = '';

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'tax-stripe-decimals-'));
});

beforeEach(async () => {
  dir = await mkdtemp(join(base, 'test-'));
  process.env.FAKE_EGRESS_DIR = dir;
});

afterAll(async () => {
  if (savedDir === undefined) delete process.env.FAKE_EGRESS_DIR;
  else process.env.FAKE_EGRESS_DIR = savedDir;
  await rm(base, { recursive: true, force: true });
});

const provider = () => stripeTaxProvider({ apiKey: 'sk_test_PlantedKey0a1b2c3d4e5f' });
const ok = (body: unknown) => ({ status: 200, body });
const failed = (kind: string, detail: string) => ({ ok: false, kind, detail });

function request(currency: string, amounts = [10_000, 2_500]): TaxCalcRequest {
  return {
    currency,
    taxDate: '2026-12-20',
    customer: {
      line1: '100 Invented Way',
      city: 'Bayside Harbor',
      region: 'CA',
      postalCode: '94105',
      country: 'US',
      exempt: false,
    },
    lines: amounts.map((amount, i) => ({
      reference: `line-${i + 1}`,
      amount,
      quantity: '1',
      taxCode: 'txcd_99999999',
    })),
  };
}

/** A line of Stripe's answer, every figure in Stripe's amounts; two entries that share the tax. */
function stripeLine(reference: string, amount: number, taxes: number[]) {
  return {
    id: `tax_li_${reference.replace('-', '')}`,
    reference,
    amount,
    amount_tax: taxes.reduce((a, b) => a + b, 0),
    tax_breakdown: taxes.map((tax, i) => ({
      amount: tax,
      taxable_amount: amount,
      jurisdiction: {
        level: i === 0 ? 'state' : 'county',
        country: 'US',
        state: 'CA',
        display_name: i === 0 ? 'California' : 'Bayside County',
      },
      tax_rate_details: { percentage_decimal: '6.0' },
      taxability_reason: 'standard_rated',
    })),
  };
}

function calculation(currency: string, lines: ReturnType<typeof stripeLine>[], hasMore = false) {
  return {
    id: CALC_ID,
    currency: currency.toLowerCase(),
    expires_at: 1_805_544_000,
    tax_amount_exclusive: lines.reduce((sum, l) => sum + l.amount_tax, 0),
    line_items: { object: 'list', data: lines, has_more: hasMore },
  };
}

const sentForms = async () =>
  (await readFakeEgress(dir))
    .filter((c) => c.request.method === 'POST')
    .map((c) => new URLSearchParams(c.request.body ?? ''));

/** Serves a transaction of two lines (10000 with 825 tax, 2500 with 206) in Stripe's amounts. */
const serveTransaction = (currency: unknown, factor: number, lines?: unknown[]) =>
  serveStripe(dir, {
    [transactionKey(TX_ID)]: ok({ id: TX_ID, object: 'tax.transaction', currency }),
    [transactionLinesKey(TX_ID)]: ok({
      object: 'list',
      has_more: false,
      data: lines ?? [
        { id: 'tax_li_1', reference: 'line-1', amount: 10_000 * factor, amount_tax: 825 * factor },
        { id: 'tax_li_2', reference: 'line-2', amount: 2_500 * factor, amount_tax: 206 * factor },
      ],
    }),
    [REVERSAL_KEY]: ok({ id: 'tax_1Decimals0002' }),
  });

const reverse = (lines?: { reference: string; amount: number }[]) =>
  provider().reverseTransaction(ACCOUNT, { transactionId: TX_ID, reference: 'cn-1', lines });

describe.each([
  ...WHOLE_HERE_TWO_AT_STRIPE.map((currency) => [currency, 100] as const),
  // The same decimals on both sides: nothing is converted.
  ['JPY', 1] as const,
  ['KWD', 1] as const,
  ['USD', 1] as const,
])('%s: one of our minor units is %d at Stripe', (currency, factor) => {
  it('to Stripe: the line amounts of a calculation', async () => {
    await serveStripe(dir, {
      [CALCULATIONS_KEY]: ok(
        calculation(currency, [
          stripeLine('line-1', 10_000 * factor, [600 * factor, 225 * factor]),
          stripeLine('line-2', 2_500 * factor, [150 * factor, 56 * factor]),
        ]),
      ),
    });
    await provider().calculate(ACCOUNT, request(currency));
    const [form] = await sentForms();
    expect(form?.get('currency')).toBe(currency.toLowerCase());
    expect(form?.get('line_items[0][amount]')).toBe(String(10_000 * factor));
    expect(form?.get('line_items[1][amount]')).toBe(String(2_500 * factor));
  });

  it('from Stripe: the total, the tax of each line and each entry of its breakdown', async () => {
    await serveStripe(dir, {
      [CALCULATIONS_KEY]: ok(
        calculation(currency, [
          stripeLine('line-1', 10_000 * factor, [600 * factor, 225 * factor]),
          stripeLine('line-2', 2_500 * factor, [150 * factor, 56 * factor]),
        ]),
      ),
    });
    const answer = await provider().calculate(ACCOUNT, request(currency));
    expect(answer).toMatchObject({ ok: true, totalTax: 1_031 });
    if (!answer.ok) return;
    expect(
      answer.lines.map((l) => [l.reference, l.tax, l.breakdown.map((b) => [b.taxable, b.tax])]),
    ).toEqual([
      [
        'line-1',
        825,
        [
          [10_000, 600],
          [10_000, 225],
        ],
      ],
      [
        'line-2',
        206,
        [
          [2_500, 150],
          [2_500, 56],
        ],
      ],
    ]);
  });

  it('both ways: a partial reversal reads the original lines and sends ours, negated', async () => {
    await serveTransaction(currency.toLowerCase(), factor);
    // 825 × 4001 ÷ 10000 = 330.08: rounded in OUR minor unit (330), as the fake driver rounds it.
    expect(
      await reverse([
        { reference: 'line-1', amount: 4_001 },
        { reference: 'line-2', amount: 2_500 },
      ]),
    ).toEqual({ ok: true, transactionId: 'tax_1Decimals0002' });
    const [form] = await sentForms();
    expect(form?.get('line_items[0][amount]')).toBe(String(-4_001 * factor));
    expect(form?.get('line_items[0][amount_tax]')).toBe(String(-330 * factor));
    expect(form?.get('line_items[1][amount]')).toBe(String(-2_500 * factor));
    expect(form?.get('line_items[1][amount_tax]')).toBe(String(-206 * factor));
  });

  it('a reversal above the amount of its line is refused in our minor units', async () => {
    await serveTransaction(currency.toLowerCase(), factor);
    expect(await reverse([{ reference: 'line-1', amount: 10_001 }])).toMatchObject({
      kind: 'rejected',
      detail: expect.stringMatching(/^bad_input/),
    });
    expect(await sentForms()).toEqual([]);
  });
});

describe('later pages are converted like the first', () => {
  it('a HUF calculation whose second line comes on a second page', async () => {
    const [first, second] = [
      stripeLine('line-1', 1_000_000, [82_500]),
      stripeLine('line-2', 250_000, [20_600]),
    ];
    const body = calculation('HUF', [first], true);
    // A total that is not the sum of the lines of both pages does not read.
    const served = (total: number) =>
      serveStripe(dir, {
        [CALCULATIONS_KEY]: ok({ ...body, tax_amount_exclusive: total }),
        [lineItemsKey(CALC_ID)]: ok({ object: 'list', data: [second], has_more: false }),
      });
    await served(82_500);
    expect(await provider().calculate(ACCOUNT, request('HUF'))).toEqual(
      failed('rejected', 'unreadable_answer'),
    );
    await served(103_100);
    const answer = await provider().calculate(ACCOUNT, request('HUF'));
    expect(answer).toMatchObject({
      ok: true,
      totalTax: 1_031,
      lines: [
        { tax: 825, breakdown: [{ taxable: 10_000, tax: 825 }] },
        { tax: 206, breakdown: [{ taxable: 2_500, tax: 206 }] },
      ],
    });
  });

  it('a HUF reversal of a line on the third page', async () => {
    // The file fake answers a path, not a query: a stub gate gives the pages in turn.
    const allPages = [1, 2, 3].map((n) => ({
      object: 'list',
      has_more: n < 3,
      data: [{ id: `tax_li_${n}`, reference: `line-${n}`, amount: 1_000_000, amount_tax: 82_500 }],
    }));
    let pages = [...allPages];
    const posted: string[] = [];
    setEgressForTests({
      check: () => ({ ok: true, host: 'api.stripe.com' }),
      request: async (req) => {
        let body: unknown;
        if (req.method === 'POST') {
          posted.push(String(req.body));
          body = { id: 'tax_1Decimals0002' };
        } else if (req.url.includes('/line_items')) body = pages.shift();
        else body = { id: TX_ID, currency: 'huf' };
        return {
          status: 200,
          headers: {},
          body: new TextEncoder().encode(JSON.stringify(body)),
          address: '0.0.0.0',
          ms: 0,
          call: { host: 'api.stripe.com', path: '/', method: req.method },
        };
      },
    } as Egress);
    try {
      // One forint above the line: its amount on the third page must be read as 10000, not 1000000.
      expect(await reverse([{ reference: 'line-3', amount: 10_001 }])).toMatchObject({
        detail: expect.stringMatching(/^bad_input/),
      });
      expect(posted).toEqual([]);
      pages = [...allPages];
      expect((await reverse([{ reference: 'line-3', amount: 4_000 }])).ok).toBe(true);
    } finally {
      setEgressForTests(null);
    }
    const form = new URLSearchParams(posted[0]);
    expect(form.get('line_items[0][amount]')).toBe('-400000');
    expect(form.get('line_items[0][amount_tax]')).toBe('-33000');
  });
});

describe('what cannot be converted exactly is refused', () => {
  const served = (currency: string, lines: ReturnType<typeof stripeLine>[]) =>
    serveStripe(dir, { [CALCULATIONS_KEY]: ok(calculation(currency, lines)) });

  it('a total, a line or an entry with a fraction of our minor unit is amount_not_exact', async () => {
    const one = request('HUF', [10_000]);
    // 7.25 HUF of tax; then a whole line whose two entries are 6.50 and 0.50; then a taxable 0.01.
    await served('HUF', [stripeLine('line-1', 1_000_000, [725])]);
    expect(await provider().calculate(ACCOUNT, one)).toEqual(
      failed('rejected', 'amount_not_exact'),
    );
    await served('HUF', [stripeLine('line-1', 1_000_000, [650, 50])]);
    expect(await provider().calculate(ACCOUNT, one)).toEqual(
      failed('rejected', 'amount_not_exact'),
    );
    await served('HUF', [stripeLine('line-1', 1_000_001, [700])]);
    expect(await provider().calculate(ACCOUNT, one)).toEqual(
      failed('rejected', 'amount_not_exact'),
    );
  });

  it('three ISK lines of 3.40 tax are refused: by line they would be 9, in total 10', async () => {
    const lines = ['line-1', 'line-2', 'line-3'].map((r) => stripeLine(r, 4_000, [200, 140]));
    await served('ISK', lines);
    expect(calculation('ISK', lines).tax_amount_exclusive).toBe(1_020);
    expect(await provider().calculate(ACCOUNT, request('ISK', [40, 40, 40]))).toEqual(
      failed('rejected', 'amount_not_exact'),
    );
    // Whole krónur on every line: the lines and the total agree in our units too.
    await served(
      'ISK',
      ['line-1', 'line-2', 'line-3'].map((r) => stripeLine(r, 4_000, [200, 100])),
    );
    const answer = await provider().calculate(ACCOUNT, request('ISK', [40, 40, 40]));
    expect(answer).toMatchObject({ ok: true, totalTax: 9 });
    expect(answer.ok && answer.lines.map((l) => l.tax)).toEqual([3, 3, 3]);
  });

  it('an amount above the safe integers at Stripe is amount_out_of_range and nothing is sent', async () => {
    const most = Math.floor(Number.MAX_SAFE_INTEGER / 100);
    expect(await provider().calculate(ACCOUNT, request('HUF', [most + 1]))).toEqual(
      failed('rejected', 'amount_out_of_range'),
    );
    expect(await readFakeEgress(dir)).toEqual([]);
    await served('HUF', [stripeLine('line-1', most * 100, [0])]);
    expect(await provider().calculate(ACCOUNT, request('HUF', [most]))).toMatchObject({ ok: true });
    expect((await sentForms())[0]?.get('line_items[0][amount]')).toBe(String(most * 100));
  });

  it.each(['CLF', 'IQD', 'IRR', 'KPW', 'LYD', 'SLL', 'SYP', 'UYI', 'UYW'])(
    '%s, whose decimals at Stripe are not known, is amount_currency_unknown and nothing is sent',
    async (currency) => {
      expect(await provider().calculate(ACCOUNT, request(currency))).toEqual(
        failed('rejected', 'amount_currency_unknown'),
      );
      expect(await readFakeEgress(dir)).toEqual([]);
    },
  );

  it('a partial reversal is refused without a post: a fraction, an unknown or unreadable currency', async () => {
    const want = [{ reference: 'line-1', amount: 1 }];
    const line = { id: 'tax_li_1', reference: 'line-1', amount: 1_000_000, amount_tax: 72_550 };
    for (const [currency, lines, detail] of [
      ['huf', [line], 'amount_not_exact'],
      ['huf', [{ ...line, amount: 1_000_050, amount_tax: 0 }], 'amount_not_exact'],
      ['iqd', undefined, 'amount_currency_unknown'],
      ['HUF', undefined, 'unreadable_answer'],
      [undefined, undefined, 'unreadable_answer'],
    ] as const) {
      await serveTransaction(currency, 100, lines ? [...lines] : undefined);
      expect(await reverse(want), detail).toEqual(failed('rejected', detail));
    }
    expect(await sentForms()).toEqual([]);
  });

  it('a transaction read that fails or answers another transaction stops the reversal', async () => {
    const lines = ok({
      object: 'list',
      has_more: false,
      data: [{ id: 'tax_li_1', reference: 'line-1', amount: 1_000_000, amount_tax: 0 }],
    });
    const want = [{ reference: 'line-1', amount: 1 }];
    await serveStripe(dir, {
      [transactionLinesKey(TX_ID)]: lines,
      [transactionKey(TX_ID)]: { status: 503, body: {} },
    });
    expect(await reverse(want)).toEqual(failed('unavailable', 'http_503'));
    await serveStripe(dir, {
      [transactionLinesKey(TX_ID)]: lines,
      [transactionKey(TX_ID)]: ok({ id: 'tax_1Another', currency: 'huf' }),
    });
    expect(await reverse(want)).toEqual(failed('rejected', 'unreadable_answer'));
    expect(await sentForms()).toEqual([]);
  });

  it('an answer in another currency than the asked one is unreadable_answer', async () => {
    for (const currency of ['usd', 'HUF', null, undefined]) {
      const body = { ...calculation('HUF', [stripeLine('line-1', 1_000_000, [700])]), currency };
      await serveStripe(dir, { [CALCULATIONS_KEY]: ok(body) });
      expect(await provider().calculate(ACCOUNT, request('HUF', [10_000]))).toEqual(
        failed('rejected', 'unreadable_answer'),
      );
    }
  });

  it('the body of a partial reversal is not written without the currency', () => {
    const line = { id: 'tax_li_1', reference: 'line-1', amount: 100, tax: 10 };
    const partial = {
      transactionId: TX_ID,
      reference: 'cn-1',
      lines: [{ reference: 'line-1', amount: 50 }],
    };
    const original = new Map([['line-1', line]]);
    expect(() => encodeTaxReversal(partial, original)).toThrow(RangeError);
    expect(() => encodeTaxReversal(partial, original, 'HUF')).toThrow(RangeError);
    expect(encodeTaxReversal(partial, original, 'huf')).toContain('=-5000&');
  });

  it('a full reversal names no amount, so it reads no currency', async () => {
    await serveStripe(dir, { [REVERSAL_KEY]: ok({ id: 'tax_1Decimals0002' }) });
    expect(await reverse()).toEqual({ ok: true, transactionId: 'tax_1Decimals0002' });
    expect(await readFakeEgress(dir)).toHaveLength(1);
  });
});

describe('every currency of @erp/money', () => {
  const NOT_AT_STRIPE = ['CLF', 'IQD', 'IRR', 'KPW', 'LYD', 'SYP', 'UYI', 'UYW'];
  const safe = fc.maxSafeInteger().map((n) => Math.abs(Math.trunc(n / 400)));

  it('any amount and tax come back as the same minor units, or the currency is refused', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...CURRENCY_CODES),
        safe,
        safe,
        async (code, amount, tax) => {
          const factor = WHOLE_HERE_TWO_AT_STRIPE.includes(code) ? 100 : 1;
          await rm(dir, { recursive: true, force: true });
          await mkdir(dir);
          await serveStripe(dir, {
            [CALCULATIONS_KEY]: ok(
              calculation(code, [stripeLine('line-1', amount * factor, [tax * factor])]),
            ),
          });
          const answer = await provider().calculate(ACCOUNT, request(code, [amount]));
          if (NOT_AT_STRIPE.includes(code)) {
            expect(answer).toEqual(failed('rejected', 'amount_currency_unknown'));
            expect(await readFakeEgress(dir)).toEqual([]);
            return;
          }
          expect((await sentForms())[0]?.get('line_items[0][amount]')).toBe(
            String(amount * factor),
          );
          expect(answer).toMatchObject({
            ok: true,
            totalTax: tax,
            lines: [{ tax, breakdown: [{ taxable: amount, tax }] }],
          });
        },
      ),
      { numRuns: 500 },
    );
  });

  it("an amount of Stripe's with a part of our minor unit is refused, any other is exact", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...WHOLE_HERE_TWO_AT_STRIPE),
        fc.nat({ max: 1_000_000 }),
        fc.nat({ max: 99 }),
        async (code, whole, part) => {
          await serveStripe(dir, {
            [CALCULATIONS_KEY]: ok(
              calculation(code, [stripeLine('line-1', 1_000_000, [whole * 100 + part])]),
            ),
          });
          const answer = await provider().calculate(ACCOUNT, request(code, [10_000]));
          if (part === 0) expect(answer).toMatchObject({ ok: true, totalTax: whole });
          else expect(answer).toEqual(failed('rejected', 'amount_not_exact'));
        },
      ),
      { numRuns: 300 },
    );
  });
});
