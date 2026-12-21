// The Stripe Tax driver's calculation (design part 15, R4 and R5): the form body byte for byte, the
// call through the gate (headers, policy, the key only as a secret), every mapping of Stripe's
// answers to `TaxCalcAnswer`, the paging read and its cap, and what never leaks. Stripe is never
// called: the recorded answers of fixtures/stripe-tax are served by the file fake of the gate
// (FAKE_EGRESS_DIR, a folder of this file's own per test); only thrown gate errors use a stub gate.
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Egress, EgressError, type EgressErrorCode } from '@erp/egress';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import {
  encodeTaxCalculation,
  readFakeEgress,
  STRIPE_TAX_API_VERSION,
  STRIPE_TAX_HOST,
  STRIPE_TAX_TIMEOUT_MS,
  stripeTaxCalculator,
  type TaxCalcAnswer,
  type TaxCalcRequest,
} from '../../src/adapters/index.ts';
import {
  NONTAXABLE_CODE,
  NOT_COLLECTING_STATE,
  STATE_CA,
  STATE_WA,
} from './fixtures/stripe-tax/calculations.ts';
import {
  ADDRESS_INVALID,
  AUTHENTICATION_FAILED,
  NOT_FOUND,
  RATE_LIMITED,
  SERVICE_UNAVAILABLE,
  TAX_DATE_OUT_OF_RANGE,
  TAX_INACTIVE,
} from './fixtures/stripe-tax/errors.ts';
import { CALCULATIONS_KEY, lineItemsKey, serveStripe } from './fixtures/stripe-tax/index.ts';
import {
  PAGED_CALCULATION,
  PAGED_ENDLESS,
  PAGED_ID,
  PAGED_REST,
} from './fixtures/stripe-tax/line-items.ts';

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
    const answers: TaxCalcAnswer[] = [];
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
    const calls = await readFakeEgress(dir);
    setEgressForTests(throwingGate(new EgressError('timeout')));
    await run(caRequest());

    expect(thrown).toEqual([]);
    expect(answers.filter((a) => a.ok)).toHaveLength(2);
    expect(answers.filter((a) => !a.ok)).toHaveLength(7);

    const forms = (text: string) => [text, encodeURIComponent(text), text.replaceAll(' ', '+')];
    const addressForms = Object.values(address).flatMap(forms);

    // The key is in no file of the fake's folder: there it stays a placeholder.
    expect(calls).toHaveLength(9);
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
      if (call.request.method === 'POST') {
        const form = new URLSearchParams(body ?? '');
        expect(form.get('customer_details[address][line1]')).toBe(address.line1);
        expect(form.get('customer_details[address][city]')).toBe(address.city);
        expect(form.get('customer_details[address][postal_code]')).toBe(address.postalCode);
        expect(body).not.toContain(account);
        expect(body).not.toContain(key);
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
