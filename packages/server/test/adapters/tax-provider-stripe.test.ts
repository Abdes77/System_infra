// The Stripe Tax driver's calculation (design part 15, R4 and R5): the form body byte for byte, the
// call through the gate (headers, policy, the key only as a secret), every mapping of Stripe's
// answers to `TaxCalcAnswer`, the paging read and its cap, and what never leaks. Then its
// transactions (T15PS04): the record and reversal bodies, the line-item read and its cap, the two
// Idempotency-Key values, the partial tax and the mapping of both posts. Stripe is never
// called: the recorded answers of fixtures/stripe-tax are served by the file fake of the gate
// (FAKE_EGRESS_DIR, a folder of this file's own per test); only thrown gate errors use a stub gate.
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { type Egress, EgressError, type EgressErrorCode } from '@erp/egress';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  encodeTaxCalculation,
  encodeTaxRecord,
  encodeTaxReversal,
  readFakeEgress,
  reversedLineTax,
  STRIPE_TAX_API_VERSION,
  STRIPE_TAX_HOST,
  STRIPE_TAX_RECORD_KEY_PREFIX,
  STRIPE_TAX_REVERSE_KEY_PREFIX,
  STRIPE_TAX_TIMEOUT_MS,
  stripeTaxCalculator,
  stripeTaxProvider,
  type TaxCalcAnswer,
  type TaxCalcRequest,
  type TaxTransactionAnswer,
} from '../../src/adapters/index.ts';
import {
  NONTAXABLE_CODE,
  NOT_COLLECTING_STATE,
  STATE_CA,
  STATE_WA,
} from './fixtures/stripe-tax/calculations.ts';
import {
  ADDRESS_INVALID,
  ALREADY_REVERSED,
  AUTHENTICATION_FAILED,
  CALCULATION_MISSING,
  IDEMPOTENCY_IN_FLIGHT,
  IDEMPOTENCY_REUSED,
  NOT_FOUND,
  RATE_LIMITED,
  SERVICE_UNAVAILABLE,
  TAX_DATE_OUT_OF_RANGE,
  TAX_INACTIVE,
  TRANSACTION_MISSING,
} from './fixtures/stripe-tax/errors.ts';
import {
  INDEPENDENT_CALCULATION,
  INDEPENDENT_CALCULATION_PARAMS,
  INDEPENDENT_FULL_REVERSAL_PARAMS,
  INDEPENDENT_ID,
  INDEPENDENT_RECORD_PARAMS,
  INDEPENDENT_REVERSAL_PARAMS,
} from './fixtures/stripe-tax/independent.ts';
import {
  CALCULATIONS_KEY,
  lineItemsKey,
  RECORD_KEY,
  REVERSAL_KEY,
  serveStripe,
  transactionKey,
  transactionLinesKey,
} from './fixtures/stripe-tax/index.ts';
import {
  PAGED_CALCULATION,
  PAGED_ENDLESS,
  PAGED_ID,
  PAGED_REST,
} from './fixtures/stripe-tax/line-items.ts';
import {
  RECORD_REPEAT,
  REVERSE_FULL,
  REVERSE_FULL_ORIGINAL,
  REVERSE_PARTIAL_ENDLESS,
  REVERSE_PARTIAL_FIRST,
  REVERSE_PARTIAL_FIRST_LINES,
  REVERSE_PARTIAL_LINES,
  REVERSE_PARTIAL_ORIGINAL,
  REVERSE_PARTIAL_PAGE_1,
  REVERSE_PARTIAL_PAGE_2,
} from './fixtures/stripe-tax/transactions.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const KEY = 'sk_test_PlantedKey0a1b2c3d4e5f';
const ACCOUNT = 'acct_PlantedAcct7788';
const CALC_URL = 'https://api.stripe.com/v1/tax/calculations';
const POLICY = { hosts: ['api.stripe.com'], ports: [443], maxRedirects: 0, timeoutMs: 10_000 };

const savedDir = process.env.FAKE_EGRESS_DIR;
let base = '';
let dir = '';

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'tax-stripe-egress-'));
});

beforeEach(async () => {
  dir = await mkdtemp(join(base, 'test-'));
  process.env.FAKE_EGRESS_DIR = dir;
});

afterEach(() => {
  setEgressForTests(null);
  vi.restoreAllMocks();
});

afterAll(async () => {
  if (savedDir === undefined) delete process.env.FAKE_EGRESS_DIR;
  else process.env.FAKE_EGRESS_DIR = savedDir;
  await rm(base, { recursive: true, force: true });
});

const driver = (apiKey = KEY) => stripeTaxCalculator({ apiKey });

/** The request STATE_CA answers: two lines in Bayside Harbor, CA. */
function caRequest(): TaxCalcRequest {
  return {
    currency: 'USD',
    taxDate: '2026-12-20',
    customer: {
      line1: '100 Invented Way',
      city: 'Bayside Harbor',
      region: 'CA',
      postalCode: '94105',
      country: 'US',
      exempt: false,
    },
    lines: [
      { reference: 'ca-line-1', amount: 10000, quantity: '1', taxCode: 'txcd_99999999' },
      { reference: 'ca-line-2', amount: 2550, quantity: '3', taxCode: 'txcd_99999999' },
    ],
  };
}

const withLines = (req: TaxCalcRequest, refs: string[], codes: string[] = []): TaxCalcRequest => ({
  ...req,
  lines: refs.map((reference, i) => ({
    reference,
    amount: 1000,
    quantity: '1',
    taxCode: codes[i] ?? 'txcd_99999999',
  })),
});

/** A deep copy of a recorded answer to break on purpose. */
const copy = <T>(value: T): T => structuredClone(value);

async function serve(answer: { status?: number; body?: unknown }, extra = {}) {
  await serveStripe(dir, { [CALCULATIONS_KEY]: answer, ...extra });
}

/** A stub gate that throws `error` on every request. */
function throwingGate(error: unknown): Egress {
  return {
    check: () => ({ ok: true, host: STRIPE_TAX_HOST }),
    request: async () => {
      throw error;
    },
  };
}

const failed = (kind: string, detail: string) => ({ ok: false, kind, detail });

describe('the request', () => {
  it('encodes one two-line exempt-customer request byte for byte', () => {
    const req: TaxCalcRequest = {
      currency: 'USD',
      taxDate: '2026-12-20',
      customer: {
        line1: '12 Planted Lane',
        city: 'Plantville',
        region: 'WA',
        postalCode: '98101',
        country: 'US',
        exempt: true,
      },
      lines: [
        { reference: 'inv-1:line.a', amount: 12000, quantity: '3', taxCode: 'txcd_99999999' },
        { reference: 'inv-1:line.b', amount: 999, quantity: '2.5', taxCode: 'txcd_00000000' },
      ],
    };
    expect(encodeTaxCalculation(req)).toBe(
      [
        'currency=usd',
        'line_items%5B0%5D%5Bamount%5D=12000',
        'line_items%5B0%5D%5Breference%5D=inv-1%3Aline.a',
        'line_items%5B0%5D%5Btax_code%5D=txcd_99999999',
        'line_items%5B0%5D%5Btax_behavior%5D=exclusive',
        'line_items%5B0%5D%5Bquantity%5D=3',
        'line_items%5B1%5D%5Bamount%5D=999',
        'line_items%5B1%5D%5Breference%5D=inv-1%3Aline.b',
        'line_items%5B1%5D%5Btax_code%5D=txcd_00000000',
        'line_items%5B1%5D%5Btax_behavior%5D=exclusive',
        'line_items%5B1%5D%5Bquantity%5D=1',
        'customer_details%5Baddress%5D%5Bline1%5D=12+Planted+Lane',
        'customer_details%5Baddress%5D%5Bcity%5D=Plantville',
        'customer_details%5Baddress%5D%5Bstate%5D=WA',
        'customer_details%5Baddress%5D%5Bpostal_code%5D=98101',
        'customer_details%5Baddress%5D%5Bcountry%5D=US',
        'customer_details%5Baddress_source%5D=shipping',
        'customer_details%5Btaxability_override%5D=customer_exempt',
        'tax_date=1797768000',
        'expand%5B%5D=line_items.data.tax_breakdown',
      ].join('&'),
    );
  });

  it('leaves out an empty line1 and city, and the override for a buyer who is not exempt', () => {
    const req = caRequest();
    req.customer = { ...req.customer, line1: '', city: '' };
    req.lines = [{ reference: 'q', amount: 5, quantity: '1.000', taxCode: 'txcd_99999999' }];
    const form = new URLSearchParams(encodeTaxCalculation(req));
    expect([...form.keys()]).toEqual([
      'currency',
      'line_items[0][amount]',
      'line_items[0][reference]',
      'line_items[0][tax_code]',
      'line_items[0][tax_behavior]',
      'line_items[0][quantity]',
      'customer_details[address][state]',
      'customer_details[address][postal_code]',
      'customer_details[address][country]',
      'customer_details[address_source]',
      'tax_date',
      'expand[]',
    ]);
    expect(form.get('line_items[0][quantity]')).toBe('1');
  });

  it('posts through the gate with the key as a secret, the account header, the version and the policy; no Idempotency-Key', async () => {
    await serve({ status: 200, body: STATE_CA });
    const req = caRequest();
    expect((await driver().calculate(ACCOUNT, req)).ok).toBe(true);
    const calls = await readFakeEgress(dir);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.request).toEqual({
      method: 'POST',
      url: CALC_URL,
      headers: {
        authorization: 'Bearer {{secret:stripe_tax_key}}',
        'stripe-account': ACCOUNT,
        'stripe-version': '2026-11-18.endive',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: encodeTaxCalculation(req),
      secretNames: ['stripe_tax_key'],
    });
    expect(Object.keys(calls[0]?.request.headers ?? {})).not.toContain('idempotency-key');
    expect(calls[0]?.policy).toEqual(POLICY);
    expect(STRIPE_TAX_API_VERSION).toBe('2026-11-18.endive');
    expect(STRIPE_TAX_TIMEOUT_MS).toBe(10_000);
    expect(driver().provider).toBe('stripe_tax');
  });

  it('refuses bad input before anything else and calls nothing', async () => {
    expect(await driver().calculate('acct_bad!', caRequest())).toMatchObject({
      ok: false,
      kind: 'rejected',
      detail: expect.stringMatching(/^bad_input/),
    });
    const bad = { ...caRequest(), currency: 'usd' };
    expect(await driver('').calculate(ACCOUNT, bad)).toMatchObject({ kind: 'rejected' });
    expect(await readFakeEgress(dir)).toEqual([]);
  });

  it('answers unavailable (key_missing) without a key and calls nothing', async () => {
    expect(await driver('').calculate(ACCOUNT, caRequest())).toEqual(
      failed('unavailable', 'key_missing'),
    );
    expect(await driver('   ').calculate(ACCOUNT, caRequest())).toEqual(
      failed('unavailable', 'key_missing'),
    );
    expect(await readFakeEgress(dir)).toEqual([]);
  });
});

describe('the answer', () => {
  it('maps a 200 calculation: id, expiry, total, lines and every breakdown field', async () => {
    await serve({ status: 200, body: STATE_WA });
    const req = withLines(caRequest(), ['wa-line-1']);
    const answer = await driver().calculate(ACCOUNT, req);
    const entry = (level: string, name: string, rate: string, tax: number) => ({
      level,
      country: 'US',
      region: 'WA',
      name,
      code: null,
      rate,
      taxable: 20000,
      tax,
      reason: 'standard_rated',
    });
    expect(answer).toEqual({
      ok: true,
      calculationId: 'taxcalc_1RecStateWa000001',
      expiresAt: '2027-03-20T12:00:00.000Z',
      totalTax: 2220,
      lines: [
        {
          reference: 'wa-line-1',
          tax: 2220,
          breakdown: [
            entry('state', 'Washington', '6.5', 1300),
            entry('county', 'Sound County', '0.3', 60),
            entry('city', 'Rainport', '2.9', 580),
            entry('district', 'Rainport Transit District', '1.4', 280),
          ],
        },
      ],
    });
  });

  it('answers in the order of the request, whatever order Stripe lists the lines in', async () => {
    const body = copy(STATE_CA);
    body.line_items.data.reverse();
    await serve({ status: 200, body });
    const answer = await driver().calculate(ACCOUNT, caRequest());
    expect(answer.ok && answer.lines.map((l) => l.reference)).toEqual(['ca-line-1', 'ca-line-2']);
  });

  it('a nontaxable line never makes not_registered, even when Stripe collects nothing on it', async () => {
    const body = copy(NONTAXABLE_CODE);
    for (const e of body.line_items.data[0]?.tax_breakdown ?? []) {
      e.taxability_reason = 'not_collecting';
    }
    await serve({ status: 200, body });
    const req = withLines(caRequest(), ['nt-line-1', 'nt-line-2'], ['txcd_00000000']);
    const answer = await driver().calculate(ACCOUNT, req);
    expect(answer.ok).toBe(true);
    if (!answer.ok) return;
    // No rate details read as rate "0"; "6.0" is written "6".
    expect(answer.lines[0]?.breakdown.map((b) => [b.rate, b.reason])).toEqual([
      ['0', 'not_collecting'],
      ['0', 'not_collecting'],
    ]);
    expect(answer.lines[1]?.breakdown.map((b) => b.rate)).toEqual(['6', '2']);
    expect(answer.totalTax).toBe(80);
  });

  it('answers not_registered (not_collecting) when a taxable line is collected nowhere', async () => {
    await serve({ status: 200, body: NOT_COLLECTING_STATE });
    const req = withLines(caRequest(), ['nr-line-1']);
    expect(await driver().calculate(ACCOUNT, req)).toEqual(
      failed('not_registered', 'not_collecting'),
    );
    const empty = copy(NOT_COLLECTING_STATE);
    const item = empty.line_items.data[0];
    if (item) item.tax_breakdown = [];
    await serve({ status: 200, body: empty });
    expect(await driver().calculate(ACCOUNT, req)).toEqual(
      failed('not_registered', 'not_collecting'),
    );
  });

  it('maps 400 customer_tax_location_invalid to invalid_address (address_invalid)', async () => {
    await serve({ status: 400, body: ADDRESS_INVALID });
    const answer = await driver().calculate(ACCOUNT, caRequest());
    expect(answer).toEqual(
      failed(
        'invalid_address',
        'address_invalid (invalid_request_error/customer_tax_location_invalid)',
      ),
    );
  });

  it('maps stripe_tax_inactive to not_registered (stripe_tax_inactive)', async () => {
    await serve({ status: 400, body: TAX_INACTIVE });
    expect(await driver().calculate(ACCOUNT, caRequest())).toEqual(
      failed('not_registered', 'stripe_tax_inactive (invalid_request_error/stripe_tax_inactive)'),
    );
  });

  it.each([
    [401, AUTHENTICATION_FAILED, 'http_401'],
    [429, RATE_LIMITED, 'http_429 (invalid_request_error/rate_limit)'],
    [500, SERVICE_UNAVAILABLE, 'http_500'],
    [503, SERVICE_UNAVAILABLE, 'http_503'],
    [502, '<html>Bad gateway</html>', 'http_502'],
  ])('maps %i to unavailable', async (status, body, detail) => {
    await serve({ status, body });
    expect(await driver().calculate(ACCOUNT, caRequest())).toEqual(failed('unavailable', detail));
  });

  it.each([
    [404, NOT_FOUND, 'http_404 (invalid_request_error/resource_missing)'],
    [400, TAX_DATE_OUT_OF_RANGE, 'http_400'],
    [402, { error: { type: 'card_error', code: 'Not A Word' } }, 'http_402'],
    [403, { error: { type: 'invalid_request_error', code: 'x'.repeat(65) } }, 'http_403'],
  ])(
    'maps another 4xx (%i) to rejected, with only short [a-z_] words of the error',
    async (status, body, detail) => {
      await serve({ status, body });
      expect(await driver().calculate(ACCOUNT, caRequest())).toEqual(failed('rejected', detail));
    },
  );

  it.each<EgressErrorCode>([
    'timeout',
    'dns_failed',
    'connect_failed',
    'tls',
    'response_too_large',
    'body_too_large',
    'address_not_public',
  ])('maps a thrown gate error (%s) to unavailable', async (code) => {
    setEgressForTests(throwingGate(new EgressError(code)));
    expect(await driver().calculate(ACCOUNT, caRequest())).toEqual(
      failed('unavailable', `egress_${code}`),
    );
  });

  it('maps another error thrown on the way to unavailable (egress_failed) without its message', async () => {
    setEgressForTests(throwingGate(new Error('socket closed near 100 Invented Way')));
    expect(await driver().calculate(ACCOUNT, caRequest())).toEqual(
      failed('unavailable', 'egress_failed'),
    );
  });

  it.each([
    [201, STATE_CA],
    [302, ''],
  ])('maps a status that is no answer (%i) to unavailable', async (status, body) => {
    await serve({ status, body });
    expect(await driver().calculate(ACCOUNT, caRequest())).toEqual(
      failed('unavailable', `http_${status}`),
    );
  });

  it('maps stripe_tax_inactive on a 4xx other than 400 to not_registered too', async () => {
    await serve({ status: 403, body: TAX_INACTIVE });
    expect(await driver().calculate(ACCOUNT, caRequest())).toEqual(
      failed('not_registered', 'stripe_tax_inactive (invalid_request_error/stripe_tax_inactive)'),
    );
  });

  it('maps a 200 body that is not JSON to unavailable (bad_json)', async () => {
    await serve({ status: 200, body: '<html>maintenance</html>' });
    expect(await driver().calculate(ACCOUNT, caRequest())).toEqual(
      failed('unavailable', 'bad_json'),
    );
  });

  type Calc = typeof STATE_CA;
  const item = (c: Calc, i = 0) => {
    const it = c.line_items.data[i];
    if (!it) throw new Error('fixture: no such line');
    return it;
  };
  const entryOf = (c: Calc) => {
    const e = item(c).tax_breakdown?.[0];
    if (!e) throw new Error('fixture: no entry');
    return e;
  };
  const broken: [string, (c: Record<string, unknown> & Calc) => void][] = [
    ['an id that is no text', (c) => Object.assign(c, { id: 7 })],
    ['a missing id', (c) => Object.assign(c, { id: null })],
    ['expires_at null', (c) => Object.assign(c, { expires_at: null })],
    ['a total as a string', (c) => Object.assign(c, { tax_amount_exclusive: '1036' })],
    ['no line items', (c) => Object.assign(c, { line_items: null })],
    ['a missing line tax', (c) => Object.assign(item(c), { amount_tax: undefined })],
    ['a non-integer entry amount', (c) => Object.assign(entryOf(c), { amount: 1.5 })],
    ['a missing taxable amount', (c) => Object.assign(entryOf(c), { taxable_amount: undefined })],
    [
      'a level outside the five',
      (c) => Object.assign(entryOf(c).jurisdiction, { level: 'province' }),
    ],
    [
      'a rate that is no percent',
      (c) => Object.assign(entryOf(c).tax_rate_details ?? {}, { percentage_decimal: '7,25' }),
    ],
    ['no breakdown (not expanded)', (c) => Object.assign(item(c), { tax_breakdown: null })],
    [
      'a line tax that is not the sum of its entries',
      (c) => {
        item(c).amount_tax += 1;
        c.tax_amount_exclusive += 1;
      },
    ],
    [
      'a total that is not the sum of the lines',
      (c) => Object.assign(c, { tax_amount_exclusive: 1035 }),
    ],
    [
      'a reference the request does not hold',
      (c) => Object.assign(item(c, 1), { reference: 'zz' }),
    ],
    ['a reference twice', (c) => Object.assign(item(c, 1), { reference: 'ca-line-1' })],
    ['a line of the request missing', (c) => c.line_items.data.pop()],
  ];

  it.each(broken)(
    'maps JSON of the wrong shape (%s) to rejected (unreadable_answer)',
    async (_name, breakIt) => {
      const body = copy(STATE_CA) as Record<string, unknown> & Calc;
      breakIt(body);
      await serve({ status: 200, body });
      expect(await driver().calculate(ACCOUNT, caRequest())).toEqual(
        failed('rejected', 'unreadable_answer'),
      );
    },
  );
});

describe('the paging read', () => {
  const pagedRequest = () => withLines(caRequest(), ['pg-line-1', 'pg-line-2']);

  it('reads the rest of the line items with GET .../line_items and starting_after', async () => {
    await serve(
      { status: 200, body: PAGED_CALCULATION },
      { [lineItemsKey(PAGED_ID)]: { status: 200, body: PAGED_REST } },
    );
    const answer = await driver().calculate(ACCOUNT, pagedRequest());
    expect(answer).toMatchObject({ ok: true, calculationId: PAGED_ID, totalTax: 1036 });
    expect(answer.ok && answer.lines.map((l) => [l.reference, l.tax])).toEqual([
      ['pg-line-1', 825],
      ['pg-line-2', 211],
    ]);
    const calls = await readFakeEgress(dir);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.request).toEqual({
      method: 'GET',
      url: `${CALC_URL}/${PAGED_ID}/line_items?limit=100&expand%5B%5D=data.tax_breakdown&starting_after=tax_li_RecPaged00000001`,
      headers: {
        authorization: 'Bearer {{secret:stripe_tax_key}}',
        'stripe-account': ACCOUNT,
        'stripe-version': '2026-11-18.endive',
      },
      secretNames: ['stripe_tax_key'],
    });
    expect(calls[1]?.policy).toEqual(POLICY);
  });

  it('stops after 10 pages with unavailable (too_many_pages)', async () => {
    await serve(
      { status: 200, body: PAGED_CALCULATION },
      { [lineItemsKey(PAGED_ID)]: { status: 200, body: PAGED_ENDLESS } },
    );
    expect(await driver().calculate(ACCOUNT, pagedRequest())).toEqual(
      failed('unavailable', 'too_many_pages'),
    );
    const calls = await readFakeEgress(dir);
    // The calculation's own first page, then nine more.
    expect(calls.map((c) => c.request.method)).toEqual(['POST', ...Array(9).fill('GET')]);
  });

  it('maps a failing page like the calculation, and a page that is no list to unreadable_answer', async () => {
    await serve(
      { status: 200, body: PAGED_CALCULATION },
      { [lineItemsKey(PAGED_ID)]: { status: 503, body: SERVICE_UNAVAILABLE } },
    );
    expect(await driver().calculate(ACCOUNT, pagedRequest())).toEqual(
      failed('unavailable', 'http_503'),
    );
    await serve(
      { status: 200, body: PAGED_CALCULATION },
      { [lineItemsKey(PAGED_ID)]: { status: 200, body: { object: 'list' } } },
    );
    expect(await driver().calculate(ACCOUNT, pagedRequest())).toEqual(
      failed('rejected', 'unreadable_answer'),
    );
  });
});

// ---------- the transactions ----------

const TX_URL = 'https://api.stripe.com/v1/tax/transactions';
const TX_ID = REVERSE_PARTIAL_ORIGINAL.id;
const GET_HEADERS = {
  authorization: 'Bearer {{secret:stripe_tax_key}}',
  'stripe-account': ACCOUNT,
  'stripe-version': '2026-11-18.endive',
};
const postHeaders = (idempotencyKey: string) => ({
  ...GET_HEADERS,
  'content-type': 'application/x-www-form-urlencoded',
  'idempotency-key': idempotencyKey,
});
const provider = (apiKey = KEY) => stripeTaxProvider({ apiKey });
const ok = (body: unknown) => ({ status: 200, body });
const servedLines = (body: unknown = REVERSE_PARTIAL_LINES) => ({
  [transactionKey(TX_ID)]: { status: 200, body: REVERSE_PARTIAL_ORIGINAL },
  [transactionLinesKey(TX_ID)]: { status: 200, body },
});
const recordOne = (apiKey = KEY) =>
  provider(apiKey).recordTransaction(ACCOUNT, {
    calculationId: 'taxcalc_1RecCaOneLine0001',
    reference: 'inv-1001',
  });
const reverseFull = (apiKey = KEY) =>
  provider(apiKey).reverseTransaction(ACCOUNT, {
    transactionId: REVERSE_FULL_ORIGINAL.id,
    reference: 'cn-2001',
  });
const reversePart = (lines: { reference: string; amount: number }[], apiKey = KEY) =>
  provider(apiKey).reverseTransaction(ACCOUNT, {
    transactionId: TX_ID,
    reference: 'cn-2002',
    lines,
  });

describe('the transaction requests', () => {
  it('is the calculator plus the two transaction calls', () => {
    const p = provider();
    expect(p.provider).toBe('stripe_tax');
    expect(Object.keys(p).sort()).toEqual([
      'calculate',
      'provider',
      'recordTransaction',
      'reverseTransaction',
    ]);
  });

  it('records with POST create_from_calculation: body and idempotency-key byte for byte', async () => {
    await serveStripe(dir, { [RECORD_KEY]: ok(RECORD_REPEAT) });
    expect(await recordOne()).toEqual({ ok: true, transactionId: 'tax_1RecRecordRepeat01' });
    const calls = await readFakeEgress(dir);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.request).toEqual({
      method: 'POST',
      url: `${TX_URL}/create_from_calculation`,
      headers: postHeaders('erp-tax-record-inv-1001'),
      body: 'calculation=taxcalc_1RecCaOneLine0001&reference=inv-1001',
      secretNames: ['stripe_tax_key'],
    });
    expect(calls[0]?.policy).toEqual(POLICY);
    expect(STRIPE_TAX_RECORD_KEY_PREFIX).toBe('erp-tax-record-');
    expect(encodeTaxRecord({ calculationId: 'taxcalc_x', reference: 'inv-1.a:b' })).toBe(
      'calculation=taxcalc_x&reference=inv-1.a%3Ab',
    );
  });

  it('reverses in full with POST create_reversal and no line read: body and idempotency-key byte for byte', async () => {
    await serveStripe(dir, { [REVERSAL_KEY]: ok(REVERSE_FULL) });
    expect(await reverseFull()).toEqual({ ok: true, transactionId: 'tax_1RecReverseFull002' });
    const calls = await readFakeEgress(dir);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.request).toEqual({
      method: 'POST',
      url: `${TX_URL}/create_reversal`,
      headers: postHeaders('erp-tax-reverse-cn-2001'),
      body: 'mode=full&original_transaction=tax_1RecReverseFull001&reference=cn-2001',
      secretNames: ['stripe_tax_key'],
    });
    expect(calls[0]?.policy).toEqual(POLICY);
    expect(STRIPE_TAX_REVERSE_KEY_PREFIX).toBe('erp-tax-reverse-');
  });

  it('reverses in part: GET .../line_items?limit=100 and the transaction for its currency, then each line negated with its original line, byte for byte', async () => {
    await serveStripe(dir, { ...servedLines(), [REVERSAL_KEY]: ok(REVERSE_PARTIAL_FIRST) });
    const answer = await reversePart([
      { reference: 'rp-line-2', amount: 1275 },
      { reference: 'rp-line-1', amount: 4000 },
    ]);
    expect(answer).toEqual({ ok: true, transactionId: 'tax_1RecRevPartialTx02' });
    const calls = await readFakeEgress(dir);
    expect(calls.map((c) => c.request.method)).toEqual(['GET', 'GET', 'POST']);
    expect(calls[0]?.request).toEqual({
      method: 'GET',
      url: `${TX_URL}/tax_1RecRevPartialTx01/line_items?limit=100`,
      headers: GET_HEADERS,
      secretNames: ['stripe_tax_key'],
    });
    expect(calls[0]?.policy).toEqual(POLICY);
    expect(calls[1]?.request).toEqual({
      method: 'GET',
      url: `${TX_URL}/tax_1RecRevPartialTx01`,
      headers: GET_HEADERS,
      secretNames: ['stripe_tax_key'],
    });
    expect(calls[1]?.policy).toEqual(POLICY);
    expect(calls[2]?.request).toEqual({
      method: 'POST',
      url: `${TX_URL}/create_reversal`,
      headers: postHeaders('erp-tax-reverse-cn-2002'),
      body:
        'mode=partial&original_transaction=tax_1RecRevPartialTx01&reference=cn-2002' +
        '&line_items%5B0%5D%5Bamount%5D=-1275&line_items%5B0%5D%5Bamount_tax%5D=-106' +
        '&line_items%5B0%5D%5Boriginal_line_item%5D=tax_li_RecRevPartialT02' +
        '&line_items%5B0%5D%5Breference%5D=rp-line-2' +
        '&line_items%5B1%5D%5Bamount%5D=-4000&line_items%5B1%5D%5Bamount_tax%5D=-330' +
        '&line_items%5B1%5D%5Boriginal_line_item%5D=tax_li_RecRevPartialT01' +
        '&line_items%5B1%5D%5Breference%5D=rp-line-1',
      secretNames: ['stripe_tax_key'],
    });
    expect(calls[2]?.policy).toEqual(POLICY);
  });

  it('the partial tax is reversedLineTax of the original line: a half minor unit rounds away from zero', () => {
    const line = (id: string, reference: string, amount: number, tax: number) =>
      [reference, { id, reference, amount, tax }] as const;
    const original = new Map([
      line('tax_li_a', 'a', 2550, 211),
      line('tax_li_b', 'b', 2, 1),
      line('tax_li_c', 'c', 4, -2),
      line('tax_li_d', 'd', 100, 0),
    ]);
    const taxes = (lines: { reference: string; amount: number }[]) =>
      new URLSearchParams(
        encodeTaxReversal({ transactionId: 'tax_x', reference: 'cn', lines }, original, 'usd'),
      ).getAll('line_items[0][amount_tax]');
    // 211 × 1275 ÷ 2550 = 105.5 → 106; 1 × 1 ÷ 2 = 0.5 → 1; −2 × 1 ÷ 4 = −0.5 → −1; 0 → 0.
    expect(taxes([{ reference: 'a', amount: 1275 }])).toEqual(['-106']);
    expect(reversedLineTax(211, 1275, 2550)).toBe(106);
    expect(taxes([{ reference: 'b', amount: 1 }])).toEqual(['-1']);
    expect(taxes([{ reference: 'c', amount: 1 }])).toEqual(['1']);
    expect(taxes([{ reference: 'd', amount: 50 }])).toEqual(['0']);
    expect(taxes([{ reference: 'a', amount: 2550 }])).toEqual(['-211']);
  });

  it('reads more line-item pages with starting_after while has_more', async () => {
    await serveStripe(dir, { [REVERSAL_KEY]: ok(REVERSE_PARTIAL_FIRST) });
    const pages = [REVERSE_PARTIAL_PAGE_1, REVERSE_PARTIAL_PAGE_2];
    // The file fake answers a path, not a query: a stub gate gives the two pages in turn.
    const sent: { method: string; url: string; headers: Record<string, string> }[] = [];
    setEgressForTests({
      check: () => ({ ok: true, host: STRIPE_TAX_HOST }),
      request: async (req) => {
        sent.push({ method: req.method, url: req.url, headers: { ...(req.headers ?? {}) } });
        const body =
          req.url === `${TX_URL}/${TX_ID}`
            ? REVERSE_PARTIAL_ORIGINAL
            : req.method === 'GET'
              ? pages.shift()
              : REVERSE_PARTIAL_FIRST;
        return {
          status: 200,
          headers: {},
          body: new TextEncoder().encode(JSON.stringify(body)),
          address: '0.0.0.0',
          ms: 0,
          call: { host: STRIPE_TAX_HOST, path: '/', method: req.method },
        };
      },
    } as Egress);
    const answer = await reversePart([{ reference: 'rp-line-2', amount: 2550 }]);
    expect(answer).toEqual({ ok: true, transactionId: 'tax_1RecRevPartialTx02' });
    expect(sent.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET ${TX_URL}/tax_1RecRevPartialTx01/line_items?limit=100`,
      `GET ${TX_URL}/tax_1RecRevPartialTx01/line_items?limit=100&starting_after=tax_li_RecRevPartialT01`,
      `GET ${TX_URL}/tax_1RecRevPartialTx01`,
      `POST ${TX_URL}/create_reversal`,
    ]);
    expect(sent.map((c) => c.headers['idempotency-key'])).toEqual([
      undefined,
      undefined,
      undefined,
      'erp-tax-reverse-cn-2002',
    ]);
  });

  it('stops after 10 line-item pages with unavailable (too_many_pages) and posts nothing', async () => {
    await serveStripe(dir, servedLines(REVERSE_PARTIAL_ENDLESS));
    expect(await reversePart([{ reference: 'rp-line-1', amount: 1 }])).toEqual(
      failed('unavailable', 'too_many_pages'),
    );
    const calls = await readFakeEgress(dir);
    expect(calls.map((c) => c.request.method)).toEqual(Array(10).fill('GET'));
  });

  it('maps a failing line-item page like a post, and a page that does not read to unreadable_answer', async () => {
    const lines = [{ reference: 'rp-line-1', amount: 1 }];
    await serveStripe(dir, {
      [transactionLinesKey(TX_ID)]: { status: 503, body: SERVICE_UNAVAILABLE },
    });
    expect(await reversePart(lines)).toEqual(failed('unavailable', 'http_503'));
    await serveStripe(dir, {
      [transactionLinesKey(TX_ID)]: { status: 404, body: TRANSACTION_MISSING },
    });
    expect(await reversePart(lines)).toEqual(
      failed('rejected', 'http_404 (invalid_request_error/resource_missing)'),
    );
    const broken = copy(REVERSE_PARTIAL_LINES) as unknown as { data: Record<string, unknown>[] };
    for (const [field, value] of [
      ['amount', '10000'],
      ['amount_tax', 8.25],
      ['id', 'tax li 1'],
      ['reference', null],
    ] as const) {
      const page = copy(broken);
      (page.data[0] as Record<string, unknown>)[field] = value;
      await serveStripe(dir, servedLines(page));
      expect(await reversePart(lines), field).toEqual(failed('rejected', 'unreadable_answer'));
    }
    const twice = copy(broken);
    twice.data.push({ ...(twice.data[0] as object), id: 'tax_li_other' });
    for (const page of [{ object: 'list' }, twice, '<html>proxy</html>']) {
      await serveStripe(dir, servedLines(page));
      expect((await reversePart(lines)).ok).toBe(false);
    }
    // No post was made after any of them.
    const calls = await readFakeEgress(dir);
    expect(calls.every((c) => c.request.method === 'GET')).toBe(true);
  });

  it('rejects a line not in the transaction or above its line amount (bad_input) after the read, without the post', async () => {
    for (const lines of [
      [{ reference: 'rp-line-3', amount: 1 }],
      [{ reference: 'rp-line-1', amount: 10001 }],
      [
        { reference: 'rp-line-1', amount: 10000 },
        { reference: 'rp-line-2', amount: 2551 },
      ],
    ]) {
      await serveStripe(dir, servedLines());
      const answer = await reversePart(lines);
      expect(answer).toMatchObject({
        ok: false,
        kind: 'rejected',
        detail: expect.stringMatching(/^bad_input/),
      });
      for (const l of lines) expect(answer.ok || answer.detail.includes(l.reference)).toBe(false);
    }
    // A reversal's own lines are negative: no amount of them can be reversed.
    await serveStripe(dir, servedLines(REVERSE_PARTIAL_FIRST_LINES));
    expect(await reversePart([{ reference: 'rp-line-1', amount: 1 }])).toMatchObject({
      kind: 'rejected',
      detail: expect.stringMatching(/^bad_input/),
    });
    const calls = await readFakeEgress(dir);
    // Two reads each (the lines, the transaction for its currency) and no post.
    expect(calls).toHaveLength(8);
    expect(calls.every((c) => c.request.method === 'GET')).toBe(true);
  });

  it('refuses bad input before anything else and calls nothing', async () => {
    const p = provider();
    const refused = [
      await p.recordTransaction('acct_bad!', { calculationId: 'taxcalc_x', reference: 'inv-1' }),
      await p.recordTransaction(ACCOUNT, { calculationId: 'taxcalc/../x', reference: 'inv-1' }),
      await p.recordTransaction(ACCOUNT, { calculationId: 'taxcalc_x', reference: 'inv 1' }),
      await p.reverseTransaction('acct_bad!', { transactionId: 'tax_x', reference: 'cn-1' }),
      await p.reverseTransaction(ACCOUNT, { transactionId: 'tax_../x', reference: 'cn-1' }),
      await p.reverseTransaction(ACCOUNT, { transactionId: 'tax_x', reference: '' }),
      await p.reverseTransaction(ACCOUNT, { transactionId: 'tax_x', reference: 'cn-1', lines: [] }),
      await p.reverseTransaction(ACCOUNT, {
        transactionId: 'tax_x',
        reference: 'cn-1',
        lines: [{ reference: 'l-1', amount: 0 }],
      }),
      await provider('').reverseTransaction(ACCOUNT, {
        transactionId: 'tax_x',
        reference: 'cn-1',
        lines: [
          { reference: 'l-1', amount: 5 },
          { reference: 'l-1', amount: 5 },
        ],
      }),
    ];
    for (const answer of refused) {
      expect(answer).toMatchObject({
        ok: false,
        kind: 'rejected',
        detail: expect.stringMatching(/^bad_input/),
      });
    }
    expect(await readFakeEgress(dir)).toEqual([]);
  });

  it('answers unavailable (key_missing) without a key and calls nothing', async () => {
    for (const key of ['', '   ']) {
      expect(await recordOne(key)).toEqual(failed('unavailable', 'key_missing'));
      expect(await reverseFull(key)).toEqual(failed('unavailable', 'key_missing'));
      expect(await reversePart([{ reference: 'rp-line-1', amount: 1 }], key)).toEqual(
        failed('unavailable', 'key_missing'),
      );
    }
    expect(await readFakeEgress(dir)).toEqual([]);
  });
});

describe('the day a recording names', () => {
  const request = { calculationId: 'taxcalc_1RecCaOneLine0001', reference: 'inv-1001' };
  const PLAIN = 'calculation=taxcalc_1RecCaOneLine0001&reference=inv-1001';
  /** Noon UTC of 31 January 2026. */
  const DATED = `${PLAIN}&posted_at=1769860800`;
  type Sent = { key: string | undefined; body: string | undefined };
  /** A gate that answers a call with a day and one without as told, and keeps both. */
  function gate(
    dated: { status: number; body: unknown },
    plain = ok(RECORD_REPEAT) as typeof dated,
  ) {
    const sent: Sent[] = [];
    setEgressForTests({
      check: () => ({ ok: true, host: STRIPE_TAX_HOST }),
      request: async ({ headers, body }) => {
        sent.push({ key: headers?.['idempotency-key'], body: body as string });
        const answer = String(body).includes('posted_at') ? dated : plain;
        return {
          status: answer.status,
          headers: {},
          body: new TextEncoder().encode(JSON.stringify(answer.body)),
        } as unknown as Awaited<ReturnType<Egress['request']>>;
      },
    });
    return sent;
  }
  const record = (postedOn: string) =>
    provider().recordTransaction(ACCOUNT, { ...request, postedOn });
  const RECORDED = { ok: true, transactionId: RECORD_REPEAT.id };

  it('goes out as posted_at, noon of the day, under a key of its own, the same at each repeat', async () => {
    const sent = gate(ok(RECORD_REPEAT));
    expect(await record('2026-01-31')).toEqual(RECORDED);
    expect(await record('2026-01-31')).toEqual(RECORDED);
    expect(sent).toEqual(Array(2).fill({ key: 'erp-tax-dated-inv-1001', body: DATED }));
  });

  it.each([
    ['before the tax date', { status: 400, body: TAX_DATE_OUT_OF_RANGE }],
    ['under a key used with another day', { status: 400, body: IDEMPOTENCY_REUSED }],
  ])('refused %s: recorded without it, under the plain key', async (_name, refused) => {
    const sent = gate(refused);
    expect(await record('2026-01-31')).toEqual(RECORDED);
    expect(sent).toEqual([
      { key: 'erp-tax-dated-inv-1001', body: DATED },
      { key: 'erp-tax-record-inv-1001', body: PLAIN },
    ]);
  });

  it('no answer to the call with the day is not a refusal of it: nothing goes out without it', async () => {
    for (const status of [401, 409, 429, 500, 503]) {
      const sent = gate({ status, body: {} });
      expect(await record('2026-01-31')).toEqual(failed('unavailable', `http_${status}`));
      expect(sent).toHaveLength(1);
    }
    const sent = gate(ok({ id: 'no transaction' }));
    expect(await record('2026-01-31')).toEqual(failed('rejected', 'unreadable_answer'));
    expect(sent).toHaveLength(1);
  });

  it('refused with and without it is the refusal of the second', async () => {
    const sent = gate(
      { status: 400, body: TAX_DATE_OUT_OF_RANGE },
      { status: 404, body: CALCULATION_MISSING },
    );
    expect(await record('2026-01-31')).toMatchObject({
      ok: false,
      detail: expect.stringMatching(/^http_404/),
    });
    expect(sent).toHaveLength(2);
  });

  it('a day that is still to come, or none at all, is not sent', async () => {
    const tomorrow = new Date(Date.now() + 36 * 3_600_000).toISOString().slice(0, 10);
    for (const day of [tomorrow, '2026-02-30', '31.01.2026', '', '2026-01-31&x=1']) {
      const sent = gate({ status: 400, body: TAX_DATE_OUT_OF_RANGE });
      expect(await record(day), day).toEqual(RECORDED);
      expect(sent, day).toEqual([{ key: 'erp-tax-record-inv-1001', body: PLAIN }]);
    }
  });
});

describe('the transaction answers', () => {
  const posts = [
    ['record', RECORD_KEY, () => recordOne()],
    ['full reversal', REVERSAL_KEY, () => reverseFull()],
  ] as const;

  for (const [name, path, call] of posts) {
    describe(name, () => {
      it('maps a 200 transaction to its id', async () => {
        await serveStripe(dir, { [path]: ok(REVERSE_PARTIAL_ORIGINAL) });
        expect(await call()).toEqual({ ok: true, transactionId: 'tax_1RecRevPartialTx01' });
      });

      it.each([
        ['an id that is not tax_', { ...REVERSE_PARTIAL_ORIGINAL, id: 'txn_1Rec0001' }],
        ['an empty tax_ id', { ...REVERSE_PARTIAL_ORIGINAL, id: 'tax_' }],
        ['an id with other characters', { ...REVERSE_PARTIAL_ORIGINAL, id: 'tax_1/../x' }],
        ['no id', { object: 'tax.transaction' }],
        ['a list', [REVERSE_PARTIAL_ORIGINAL]],
        ['null', null],
      ])('maps a 200 with %s to rejected (unreadable_answer)', async (_what, body) => {
        await serveStripe(dir, { [path]: ok(body) });
        expect(await call()).toEqual(failed('rejected', 'unreadable_answer'));
      });

      it('maps a 200 body that is not JSON to unavailable (bad_json)', async () => {
        await serveStripe(dir, { [path]: ok('<html>maintenance</html>') });
        expect(await call()).toEqual(failed('unavailable', 'bad_json'));
      });

      it('maps 400 idempotency_error (the reference used with other parameters) to rejected (reference_reused)', async () => {
        await serveStripe(dir, { [path]: { status: 400, body: IDEMPOTENCY_REUSED } });
        expect(await call()).toEqual(failed('rejected', 'reference_reused'));
      });

      it.each([
        [409, IDEMPOTENCY_IN_FLIGHT, 'http_409'],
        [401, AUTHENTICATION_FAILED, 'http_401'],
        [429, RATE_LIMITED, 'http_429 (invalid_request_error/rate_limit)'],
        [503, SERVICE_UNAVAILABLE, 'http_503'],
        [302, '', 'http_302'],
      ])('maps %i to unavailable', async (status, body, detail) => {
        await serveStripe(dir, { [path]: { status, body } });
        expect(await call()).toEqual(failed('unavailable', detail));
      });

      it.each([
        [404, CALCULATION_MISSING, 'http_404 (invalid_request_error/resource_missing)'],
        [400, ALREADY_REVERSED, 'http_400'],
        [400, IDEMPOTENCY_IN_FLIGHT, 'reference_reused'],
      ])('maps a 4xx (%i) to rejected', async (status, body, detail) => {
        await serveStripe(dir, { [path]: { status, body } });
        expect(await call()).toEqual(failed('rejected', detail));
      });

      it('maps stripe_tax_inactive to not_registered', async () => {
        await serveStripe(dir, { [path]: { status: 400, body: TAX_INACTIVE } });
        expect(await call()).toEqual(
          failed(
            'not_registered',
            'stripe_tax_inactive (invalid_request_error/stripe_tax_inactive)',
          ),
        );
      });

      it('maps a thrown gate error to unavailable', async () => {
        setEgressForTests(throwingGate(new EgressError('timeout')));
        expect(await call()).toEqual(failed('unavailable', 'egress_timeout'));
        setEgressForTests(throwingGate(new Error('reset near 100 Invented Way')));
        expect(await call()).toEqual(failed('unavailable', 'egress_failed'));
      });
    });
  }

  it('maps the partial reversal post the same way', async () => {
    const lines = [{ reference: 'rp-line-1', amount: 4000 }];
    await serveStripe(dir, {
      ...servedLines(),
      [REVERSAL_KEY]: { status: 400, body: IDEMPOTENCY_REUSED },
    });
    expect(await reversePart(lines)).toEqual(failed('rejected', 'reference_reused'));
    await serveStripe(dir, { ...servedLines(), [REVERSAL_KEY]: ok({ id: 'taxcalc_1' }) });
    expect(await reversePart(lines)).toEqual(failed('rejected', 'unreadable_answer'));
    await serveStripe(dir, {
      ...servedLines(),
      [REVERSAL_KEY]: { status: 503, body: SERVICE_UNAVAILABLE },
    });
    expect(await reversePart(lines)).toEqual(failed('unavailable', 'http_503'));
  });

  it('a repeat with the same reference sends the same body under the same key', async () => {
    await serveStripe(dir, { [RECORD_KEY]: ok(RECORD_REPEAT) });
    const first = await recordOne();
    const again = await recordOne();
    expect(again).toEqual(first);
    const [a, b] = await readFakeEgress(dir);
    expect(b?.request.headers['idempotency-key']).toBe(a?.request.headers['idempotency-key']);
    expect(b?.request.body).toBe(a?.request.body);
  });
});

describe('what never leaks', () => {
  it('leak: the key nowhere, the address only in the request body, the account only in its header', async () => {
    const key = 'sk_live_PLANTEDkey9z8y7x6w5v4u';
    const account = 'acct_PLANTEDacct4242';
    const address = { line1: '77 Leakcheck Boulevard', city: 'Leakton', postalCode: '98199-4242' };
    const consoleSpies = Object.keys(console)
      .filter((name) => typeof (console as unknown as Record<string, unknown>)[name] === 'function')
      .map((name) =>
        vi
          .spyOn(console as unknown as Record<string, () => void>, name)
          .mockImplementation(() => {}),
      );
    const leaky = (req: TaxCalcRequest): TaxCalcRequest => ({
      ...req,
      customer: { ...req.customer, ...address },
    });
    const answers: (TaxCalcAnswer | TaxTransactionAnswer)[] = [];
    const thrown: unknown[] = [];
    const run = async (req: TaxCalcRequest) => {
      try {
        answers.push(await driver(key).calculate(account, leaky(req)));
      } catch (error) {
        thrown.push(error);
      }
    };

    // An ok calculation, a paged one, each kind of failure, and a thrown gate error.
    await serve({ status: 200, body: STATE_CA });
    await run(caRequest());
    await serve(
      { status: 200, body: PAGED_CALCULATION },
      { [lineItemsKey(PAGED_ID)]: { status: 200, body: PAGED_REST } },
    );
    await run(withLines(caRequest(), ['pg-line-1', 'pg-line-2']));
    for (const [status, body] of [
      [400, ADDRESS_INVALID],
      [400, TAX_INACTIVE],
      [401, AUTHENTICATION_FAILED],
      [503, SERVICE_UNAVAILABLE],
      [200, `<html>${address.line1}</html>`],
    ] as const) {
      await serve({ status, body });
      await run(caRequest());
    }
    await serve({ status: 200, body: NOT_COLLECTING_STATE });
    await run(withLines(caRequest(), ['nr-line-1']));

    // The transactions: a record, a reused reference, a full and a partial reversal, a line that is
    // not in the transaction and an unknown one; Stripe's answers repeat the planted address.
    const tx = provider(key);
    const runTx = async (call: () => Promise<TaxTransactionAnswer>) => {
      try {
        answers.push(await call());
      } catch (error) {
        thrown.push(error);
      }
    };
    const echoing = <T extends { customer_details: object }>(t: T): T => ({
      ...t,
      customer_details: {
        ...t.customer_details,
        address: { ...address, postal_code: address.postalCode, state: 'WA', country: 'US' },
      },
    });
    const record = () =>
      tx.recordTransaction(account, { calculationId: STATE_CA.id, reference: 'inv-leak-1' });
    const partial = (reference = 'rp-line-2') =>
      tx.reverseTransaction(account, {
        transactionId: REVERSE_PARTIAL_ORIGINAL.id,
        reference: 'cn-leak-2',
        lines: [{ reference, amount: 1275 }],
      });
    await serveStripe(dir, { [RECORD_KEY]: { status: 200, body: echoing(RECORD_REPEAT) } });
    await runTx(record);
    await serveStripe(dir, { [RECORD_KEY]: { status: 400, body: IDEMPOTENCY_REUSED } });
    await runTx(record);
    await serveStripe(dir, { [REVERSAL_KEY]: { status: 200, body: echoing(REVERSE_FULL) } });
    await runTx(() =>
      tx.reverseTransaction(account, {
        transactionId: REVERSE_FULL_ORIGINAL.id,
        reference: 'cn-leak-1',
      }),
    );
    await serveStripe(dir, {
      [transactionKey(REVERSE_PARTIAL_ORIGINAL.id)]: {
        status: 200,
        body: echoing(REVERSE_PARTIAL_ORIGINAL),
      },
      [transactionLinesKey(REVERSE_PARTIAL_ORIGINAL.id)]: {
        status: 200,
        body: REVERSE_PARTIAL_LINES,
      },
      [REVERSAL_KEY]: { status: 200, body: echoing(REVERSE_PARTIAL_FIRST) },
    });
    await runTx(() => partial());
    await runTx(() => partial('rp-line-9'));
    await serveStripe(dir, { [REVERSAL_KEY]: { status: 404, body: TRANSACTION_MISSING } });
    await runTx(() =>
      tx.reverseTransaction(account, {
        transactionId: 'tax_1RecUnknown000001',
        reference: 'cn-leak-3',
      }),
    );
    const calls = await readFakeEgress(dir);
    setEgressForTests(throwingGate(new EgressError('timeout')));
    await run(caRequest());
    await runTx(record);

    expect(thrown).toEqual([]);
    expect(answers.filter((a) => a.ok)).toHaveLength(5);
    expect(answers.filter((a) => !a.ok)).toHaveLength(11);

    const forms = (text: string) => [text, encodeURIComponent(text), text.replaceAll(' ', '+')];
    const addressForms = Object.values(address).flatMap(forms);

    // The key is in no file of the fake's folder: there it stays a placeholder.
    // Two of them read the transaction of a partial reversal for its currency.
    expect(calls).toHaveLength(18);
    expect(
      calls.filter((c) => c.request.url !== CALC_URL && !c.request.url.startsWith(`${CALC_URL}/`)),
    ).toHaveLength(9);
    for (const name of await readdir(dir)) {
      expect(await readFile(join(dir, name), 'utf8'), name).not.toContain(key);
    }
    for (const call of calls) {
      const { url, headers, body } = call.request;
      expect(headers.authorization).toBe('Bearer {{secret:stripe_tax_key}}');
      expect(call.request.secretNames).toEqual(['stripe_tax_key']);
      for (const value of [...addressForms, account]) {
        expect(url).not.toContain(value);
        expect(JSON.stringify(call.policy)).not.toContain(value);
      }
      for (const [name, value] of Object.entries(headers)) {
        for (const a of addressForms) expect(value, name).not.toContain(a);
        if (name === 'stripe-account') expect(value).toBe(account);
        else expect(value, name).not.toContain(account);
      }
      if (call.request.url === CALC_URL) {
        const form = new URLSearchParams(body ?? '');
        expect(form.get('customer_details[address][line1]')).toBe(address.line1);
        expect(form.get('customer_details[address][city]')).toBe(address.city);
        expect(form.get('customer_details[address][postal_code]')).toBe(address.postalCode);
        expect(body).not.toContain(account);
        expect(body).not.toContain(key);
      } else if (call.request.method === 'POST') {
        // A transaction post names a calculation or a transaction, never the address.
        for (const value of [...addressForms, account, key]) expect(body).not.toContain(value);
      } else {
        expect(body).toBeUndefined();
      }
    }
    for (const answer of answers) {
      if (answer.ok) continue;
      for (const value of [key, account, ...addressForms])
        expect(answer.detail).not.toContain(value);
    }
    for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled();
  });
});

// ---------- T15PS06: the security pass and the vendor shape check ----------

/** The request of the independent recording: a taxable line and a nontaxable one in CA. */
function independentRequest(exempt = false): TaxCalcRequest {
  return {
    currency: 'USD',
    taxDate: '2026-12-20',
    customer: {
      line1: '12 Written Lane',
      city: 'Invented Springs',
      region: 'CA',
      postalCode: '95814',
      country: 'US',
      exempt,
    },
    lines: [
      { reference: 'ind-line-1', amount: 24000, quantity: '2', taxCode: 'txcd_99999999' },
      { reference: 'ind-line-2', amount: 5000, quantity: '1', taxCode: 'txcd_00000000' },
    ],
  };
}

/**
 * The form fields of SDK-typed parameters as Stripe reads them: `a[b]` for an object, `a[i]` for a
 * list of objects, `a[]` for a list of scalars; sorted, so the order of the body does not count.
 */
function formFields(params: object, prefix = ''): string[][] {
  const out: string[][] = [];
  for (const [name, value] of Object.entries(params)) {
    const key = prefix === '' ? name : `${prefix}[${name}]`;
    if (Array.isArray(value)) {
      for (const [i, item] of value.entries()) {
        if (typeof item === 'object' && item !== null)
          out.push(...formFields(item, `${key}[${i}]`));
        else out.push([`${key}[]`, String(item)]);
      }
    } else if (typeof value === 'object' && value !== null) {
      out.push(...formFields(value, key));
    } else {
      out.push([key, String(value)]);
    }
  }
  return prefix === '' ? out.sort((a, b) => (a.join('=') < b.join('=') ? -1 : 1)) : out;
}

/** The fields of a posted form body, sorted as `formFields` sorts them. */
const sortedForm = (body: string) =>
  [...new URLSearchParams(body)].sort((a, b) => (a.join('=') < b.join('=') ? -1 : 1));

describe('the vendor shape check (T15PS06)', () => {
  it('the independent recording, written field by field from the SDK type, reads as a calculation', async () => {
    await serve({ status: 200, body: INDEPENDENT_CALCULATION });
    const answer = await driver().calculate(ACCOUNT, independentRequest());
    const entry = (level: string, name: string, rate: string, tax: number) => ({
      level,
      country: 'US',
      region: 'CA',
      name,
      code: null,
      rate,
      taxable: 24000,
      tax,
      reason: 'standard_rated',
    });
    expect(answer).toEqual({
      ok: true,
      calculationId: INDEPENDENT_ID,
      expiresAt: '2027-03-20T12:00:00.000Z',
      totalTax: 1860,
      lines: [
        {
          reference: 'ind-line-1',
          tax: 1860,
          breakdown: [
            entry('state', 'California', '6', 1440),
            entry('county', 'Written County', '0.25', 60),
            entry('city', 'Invented Springs', '1', 240),
            entry('district', 'Written Transit District', '0.5', 120),
          ],
        },
        {
          reference: 'ind-line-2',
          tax: 0,
          breakdown: [
            {
              level: 'state',
              country: 'US',
              region: 'CA',
              name: 'California',
              code: null,
              rate: '0',
              taxable: 0,
              tax: 0,
              reason: 'not_subject_to_tax',
            },
          ],
        },
      ],
    });
  });

  it('txcd_00000000: a line with no entries at all, or only not_collecting ones, is answered and never not_registered', async () => {
    // Stripe may answer a nontaxable line with no breakdown entry: it reads as no tax.
    const bare = copy(INDEPENDENT_CALCULATION);
    const line = bare.line_items.data[1];
    if (!line) throw new Error('fixture: no second line');
    line.tax_breakdown = [];
    await serve({ status: 200, body: bare });
    const answer = await driver().calculate(ACCOUNT, independentRequest());
    expect(answer.ok && answer.lines[1]).toEqual({
      reference: 'ind-line-2',
      tax: 0,
      breakdown: [],
    });

    // A request of nontaxable lines only, where the account collects nothing: still an answer.
    const only = copy(bare);
    only.line_items.data = [line];
    Object.assign(only, { tax_amount_exclusive: 0, amount_total: 5000 });
    await serve({ status: 200, body: only });
    const [taxableLine, nontaxableLine] = independentRequest().lines;
    if (!taxableLine || !nontaxableLine) throw new Error('request: two lines');
    const req = { ...independentRequest(), lines: [nontaxableLine] };
    expect(await driver().calculate(ACCOUNT, req)).toMatchObject({ ok: true, totalTax: 0 });
    line.tax_breakdown = [
      {
        amount: 0,
        jurisdiction: { country: 'US', display_name: 'California', level: 'state', state: 'CA' },
        sourcing: 'destination',
        tax_rate_details: null,
        taxability_reason: 'not_collecting',
        taxable_amount: 0,
      },
    ];
    await serve({ status: 200, body: only });
    expect(await driver().calculate(ACCOUNT, req)).toMatchObject({ ok: true, totalTax: 0 });

    // The same line with a taxable code is not_registered.
    const taxable = { ...req, lines: [{ ...nontaxableLine, taxCode: taxableLine.taxCode }] };
    expect(await driver().calculate(ACCOUNT, taxable)).toEqual(
      failed('not_registered', 'not_collecting'),
    );
  });

  it('every form field the driver posts is a parameter of the SDK types, and nothing more', () => {
    expect(sortedForm(encodeTaxCalculation(independentRequest(true)))).toEqual(
      formFields(INDEPENDENT_CALCULATION_PARAMS),
    );
    // Not exempt: the same without the override.
    const { taxability_override: _, ...details } = INDEPENDENT_CALCULATION_PARAMS.customer_details;
    expect(sortedForm(encodeTaxCalculation(independentRequest()))).toEqual(
      formFields({ ...INDEPENDENT_CALCULATION_PARAMS, customer_details: details }),
    );
    expect(
      sortedForm(encodeTaxRecord({ calculationId: INDEPENDENT_ID, reference: 'inv-ind-1' })),
    ).toEqual(formFields(INDEPENDENT_RECORD_PARAMS));
    const dated = { ...INDEPENDENT_RECORD_PARAMS, posted_at: 1_769_860_800 };
    const request = { calculationId: INDEPENDENT_ID, reference: 'inv-ind-1' };
    expect(sortedForm(encodeTaxRecord({ ...request, postedOn: '2026-01-31' }))).toEqual(
      formFields(dated satisfies Stripe.Tax.TransactionCreateFromCalculationParams),
    );
    const original = new Map([
      [
        'ind-line-1',
        { id: 'tax_li_IndepTxLine00001', reference: 'ind-line-1', amount: 24000, tax: 1860 },
      ],
    ]);
    const partial = {
      transactionId: 'tax_1IndepWritten00001',
      reference: 'cn-ind-1',
      lines: [{ reference: 'ind-line-1', amount: 12000 }],
    };
    expect(sortedForm(encodeTaxReversal(partial, original, 'usd'))).toEqual(
      formFields(INDEPENDENT_REVERSAL_PARAMS),
    );
    const full = { transactionId: 'tax_1IndepWritten00001', reference: 'cn-ind-2' };
    expect(sortedForm(encodeTaxReversal(full))).toEqual(
      formFields(INDEPENDENT_FULL_REVERSAL_PARAMS),
    );
  });
});

describe('the security pass (T15PS06)', () => {
  it('answers a key with a space, a line break or a control character unavailable (key_invalid) and calls nothing', async () => {
    const tx = { calculationId: STATE_CA.id, reference: 'inv-sec-1' };
    for (const bad of ['sk_test_abc\r\nx-evil: 1', 'sk_test_a b', 'sk_test_\u0000x', 'sk_test_é']) {
      expect(await driver(bad).calculate(ACCOUNT, caRequest())).toEqual(
        failed('unavailable', 'key_invalid'),
      );
      expect(await provider(bad).recordTransaction(ACCOUNT, tx)).toEqual(
        failed('unavailable', 'key_invalid'),
      );
      expect(
        await provider(bad).reverseTransaction(ACCOUNT, {
          transactionId: REVERSE_FULL_ORIGINAL.id,
          reference: 'cn-sec-1',
        }),
      ).toEqual(failed('unavailable', 'key_invalid'));
    }
    expect(await readFakeEgress(dir)).toEqual([]);
  });

  type Calc = typeof STATE_CA;
  const line0 = (c: Calc) => {
    const line = c.line_items.data[0];
    if (!line) throw new Error('fixture: no line');
    return line;
  };
  const forged: [string, (c: Calc) => void][] = [
    [
      'a negative entry tax that keeps every sum',
      (c) => {
        const entries = line0(c).tax_breakdown ?? [];
        // 600 + 125 + 100 = 825 = 925 + 125 - 225: the line and total sums still agree.
        Object.assign(entries[0] ?? {}, { amount: 925 });
        Object.assign(entries[2] ?? {}, { amount: -225 });
      },
    ],
    [
      'a negative line tax and total',
      (c) => {
        for (const e of line0(c).tax_breakdown ?? []) e.amount = -e.amount;
        line0(c).amount_tax = -825;
        c.tax_amount_exclusive = -825 + 211;
      },
    ],
    [
      'a negative taxable amount',
      (c) => Object.assign(line0(c).tax_breakdown?.[0] ?? {}, { taxable_amount: -10000 }),
    ],
    [
      'entries whose sum is beyond a safe integer',
      (c) => {
        // 2^53 - 1 + 2 is 2^53 + 1, no safe integer (a float rounds it to 2^53).
        const entries = line0(c).tax_breakdown ?? [];
        Object.assign(entries[0] ?? {}, { amount: Number.MAX_SAFE_INTEGER });
        Object.assign(entries[1] ?? {}, { amount: 2 });
        Object.assign(entries[2] ?? {}, { amount: 0 });
        line0(c).amount_tax = Number.MAX_SAFE_INTEGER;
        c.tax_amount_exclusive = Number.MAX_SAFE_INTEGER;
        Object.assign(c.line_items.data[1] ?? {}, { amount_tax: 0 });
        for (const e of c.line_items.data[1]?.tax_breakdown ?? []) e.amount = 0;
      },
    ],
  ];

  it.each(forged)(
    'answers a forged calculation (%s) rejected (unreadable_answer)',
    async (_name, forge) => {
      const body = copy(STATE_CA);
      forge(body);
      await serve({ status: 200, body });
      expect(await driver().calculate(ACCOUNT, caRequest())).toEqual(
        failed('rejected', 'unreadable_answer'),
      );
    },
  );

  it('reads the parsed answer field by field: fields hidden under __proto__ are never read', async () => {
    const inner = JSON.stringify(STATE_CA);
    // JSON.parse makes `__proto__` an own field; nothing is merged, so the calculation has no id.
    await serve({ status: 200, body: `{"__proto__":${inner}}` });
    expect(await driver().calculate(ACCOUNT, caRequest())).toEqual(
      failed('rejected', 'unreadable_answer'),
    );
    await serve({
      status: 400,
      body: `{"__proto__":{"error":{"type":"invalid_request_error","code":"stripe_tax_inactive"}}}`,
    });
    expect(await driver().calculate(ACCOUNT, caRequest())).toEqual(failed('rejected', 'http_400'));
  });

  it('puts a calculation id into the line-items path encoded, and reads at most 10 pages', async () => {
    await serve(
      { status: 200, body: PAGED_CALCULATION },
      { [lineItemsKey(PAGED_ID)]: { status: 200, body: PAGED_ENDLESS } },
    );
    await driver().calculate(ACCOUNT, withLines(caRequest(), ['pg-line-1', 'pg-line-2']));
    const calls = await readFakeEgress(dir);
    expect(calls).toHaveLength(10);
    for (const call of calls.slice(1)) {
      expect(
        call.request.url.startsWith(`${CALC_URL}/${encodeURIComponent(PAGED_ID)}/line_items?`),
      ).toBe(true);
      expect(call.policy).toEqual(POLICY);
    }
  });
});
