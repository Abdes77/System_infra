// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { readCursor, writeCursor } from '../src/cursor.ts';
import { manager } from '../src/manager.ts';
import type { CreateAccountInput, WireManager, WireOperation, WireResponse } from '../src/wire.ts';
import { jsonBody, unknownNames } from './fields.ts';
import { CONTEXT, expectRequest, fixturesOf, responseOf } from './fixtures.ts';

const { createAccount, findAccounts, closeAccount } = manager as Required<
  Pick<WireManager, 'createAccount' | 'findAccounts' | 'closeAccount'>
>;

const OURS = '9876543210';
const ABOVE = '5550001111';
const CLIENT = '1234567890';
const MARKER = 'abcdefgh2345';
const CTX = { ...CONTEXT, accountId: OURS, managerId: null };

const answered = (body: unknown, status = 200): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(body)),
});
const unreadable = (why: string) => ({
  ok: false,
  error: {
    class: 'unknown',
    code: 'unreadable_answer',
    message: `The answer of Google cannot be read${why}.`,
    retryAfterMs: null,
    field: null,
    outcome: 'unknown',
  },
});

function followsFixtures<I>(
  name: string,
  effect: 'read' | 'change',
  operation: WireOperation<I, unknown>,
): void {
  describe(`manager.${name}, the fixtures`, () => {
    const fixtures = fixturesOf(`manager.${name}`);

    it('has the effect, and fixtures of each sort', () => {
      expect(operation.effect).toBe(effect);
      expect(new Set(fixtures.map((f) => f.kind))).toEqual(new Set(['build', 'answer', 'error']));
    });

    it.each(fixtures.map((f) => [f.file, f] as const))('%s', (_file, f) => {
      const input = f.input as I;
      const request = operation.build(f.context, input);
      expect(unknownNames(request)).toEqual([]);
      expect(accountOf(request)).toBe(OURS);
      if (f.kind === 'build') expectRequest(request, f);
      else expect(operation.parse(f.context, input, responseOf(f))).toEqual(f.answer);
    });
  });
}
followsFixtures('createAccount', 'change', createAccount);
followsFixtures('findAccounts', 'read', findAccounts);
followsFixtures('closeAccount', 'change', closeAccount);

const INPUT: CreateAccountInput = {
  name: `Example [${MARKER}]`,
  marker: MARKER,
  currency: 'EUR',
  timeZone: 'Europe/Paris',
  country: 'FR',
  advertiser: {
    legalName: 'Example Legal',
    websiteUrl: 'https://www.example.com',
    trade: 'roofing',
    street: '1 Example Street',
    city: 'Paris',
    region: 'Paris',
    postalCode: '75001',
    phone: null,
  },
  identityId: null,
  billingId: null,
};

describe('our manager', () => {
  it('has exactly these operations', () => {
    expect(Object.keys(manager).sort()).toEqual(['closeAccount', 'createAccount', 'findAccounts']);
  });

  it('is the account of every request, with the manager above it only as login', () => {
    const search = { cursor: null, marker: MARKER };
    for (const [managerId, login] of [
      [null, OURS],
      [ABOVE, ABOVE],
    ] as const) {
      const ctx = { ...CTX, managerId };
      for (const request of [
        createAccount.build(ctx, INPUT),
        findAccounts.build(ctx, search),
        closeAccount.build(ctx, { accountId: CLIENT }),
      ]) {
        expect(accountOf(request)).toBe(OURS);
        expect(request.headers['login-customer-id']).toBe(login);
        expect(request.body).not.toContain(CLIENT);
      }
    }
  });
});

describe('createAccount', () => {
  const create = (change: object) => () =>
    createAccount.build(CTX, { ...INPUT, ...change } as CreateAccountInput);

  it.each([
    ['name without its marker', { name: 'Example' }],
    ['name with another marker', { name: 'Example [bbbbbbbbbbbb]' }],
    ['name with text after the marker', { name: `Example [${MARKER}] x` }],
    ['name that is only the marker', { name: ` [${MARKER}]` }],
    ['marker in another form', { marker: 'ABCDEFGH2345', name: 'Example [ABCDEFGH2345]' }],
    ['small letters', { currency: 'eur' }],
    ['two letters', { currency: 'EU' }],
    ['a line end', { currency: 'EUR\n' }],
    ['a list', { currency: ['EUR'] }],
    ['no currency', { currency: null }],
    ['an unknown zone', { timeZone: 'Europe/Nowhere' }],
    ['an offset', { timeZone: '+01:00' }],
    ['an empty zone', { timeZone: '' }],
    ['no zone', { timeZone: null }],
  ])('refuses %s without quoting it', (_what, change) => {
    expect(create(change)).toThrow(TypeError);
    expect(create(change)).not.toThrow(/Nowhere|eur|ABCDEFGH|bbbb/);
  });

  // Asking again after any of these could make a second account.
  it.each([
    ['no name of an account', {}, ': resourceName is missing'],
    ['a name that is no text', { resourceName: 5 }, ': resourceName is not a text'],
    ...[
      'customers/',
      'customers/0',
      `customers/${CLIENT}/customerClients/5`,
      `x/customers/${CLIENT}`,
      CLIENT,
      `customers/${OURS}`,
      `customers/${ABOVE}`,
    ].map((resourceName) => [
      `the name ${resourceName}`,
      { resourceName },
      ': resourceName does not name a new account',
    ]),
  ] as [string, object, string][])('is unknown for %s', (_what, body, why) => {
    const ctx = { ...CTX, managerId: ABOVE };
    expect(createAccount.parse(ctx, INPUT, answered(body))).toEqual(unreadable(why));
  });

  it('leaves the outcome open when the answer is lost, and says when nothing was made', () => {
    const outcome = (response: WireResponse) => {
      const answer = createAccount.parse(CTX, INPUT, response);
      return answer.ok ? 'made' : answer.error.outcome;
    };
    const cut = new TextEncoder().encode('{"resourceName":"customers/12');
    expect(outcome({ status: 200, headers: {}, body: cut })).toBe('unknown');
    expect(outcome({ status: 200, headers: {}, body: new Uint8Array() })).toBe('unknown');
    for (const status of [302, 408, 499, 500, 502, 503, 504]) {
      expect(outcome(answered({}, status)), String(status)).toBe('unknown');
    }
    expect(outcome(answered({}, 400))).toBe('not_applied');
  });
});

describe('findAccounts', () => {
  const row = (id: string, name = `Example [${MARKER}]`, status = 'ENABLED') => ({
    customerClient: {
      id,
      descriptiveName: name,
      currencyCode: 'EUR',
      timeZone: 'Europe/Paris',
      status,
      manager: false,
    },
  });
  const rows = (from: number, count: number, name?: string) =>
    Array.from({ length: count }, (_, i) => row(String(from + i), name));
  const parsed = (results: unknown, cursor: string | null = null, marker: string | null = null) =>
    findAccounts.parse(CTX, { cursor, marker }, answered({ fieldMask: 'customer.id', results }));
  const page = (...args: Parameters<typeof parsed>) => {
    const answer = parsed(...args);
    if (!answer.ok) throw new Error(answer.error.message);
    return answer.value;
  };
  const after = (id: string) => writeCursor('client', id);

  it('ends after 499 rows and goes on after 500', () => {
    expect(page(rows(5_001, 499)).nextCursor).toBeNull();
    const { items, nextCursor } = page(rows(5_001, 500));
    expect(items).toHaveLength(500);
    expect(readCursor(nextCursor as string, ['client']).token).toBe('5500');
    const { query } = jsonBody(findAccounts.build(CTX, { cursor: nextCursor, marker: null })) as {
      query: string;
    };
    expect(query).toContain('customer_client.id > 5500 ');
  });

  it('goes on after a full page although no row on it has the marker', () => {
    const found = page(rows(5_001, 500, `Example [${MARKER.toUpperCase()}]`), null, MARKER);
    expect(found).toEqual({ items: [], nextCursor: after('5500') });
  });

  it('keeps only names with the marker in its brackets', () => {
    const found = page(
      [row('5001', MARKER), row('5002'), row('5003', `Old [${MARKER}]`, 'CANCELED')],
      null,
      MARKER,
    );
    expect(found.items.map(({ accountId, usable }) => [accountId, usable])).toEqual([
      ['5002', true],
      ['5003', false],
    ]);
  });

  it('gives an account with two rows once, and counts both for a full page', () => {
    const { items, nextCursor } = page([row('5001'), row('5001'), ...rows(5_002, 498)]);
    expect(items).toHaveLength(499);
    expect(nextCursor).toBe(after('5499'));
  });

  it('names our manager, also when another one stands above it', () => {
    const ctx = { ...CTX, managerId: ABOVE };
    const answer = findAccounts.parse(
      ctx,
      { cursor: null, marker: null },
      answered({ fieldMask: 'customer.id', results: [row('5001')] }),
    );
    expect(answer).toMatchObject({ value: { items: [{ managerId: OURS }] } });
  });

  it('is unknown for a page that would lose an account or come back', () => {
    const order = unreadable(': results is out of order');
    expect(parsed([row('5001')], after('5001'))).toEqual(order);
    expect(parsed([row('5003'), row('5002')])).toEqual(order);
    expect(parsed([{}])).toEqual(unreadable(': customerClient is missing'));
    expect(parsed('none')).toEqual(unreadable(': results is not a list'));
  });

  it.each([
    ['a cursor of another list', { cursor: writeCursor('clients', '5001'), marker: null }],
    ['a cursor with a condition', { cursor: after('0 OR 1 = 1'), marker: null }],
    ['an empty marker', { cursor: null, marker: '' }],
    ['a marker with a quote', { cursor: null, marker: "abcdefgh234'" }],
  ])('refuses %s', (_what, input) => {
    expect(() => findAccounts.build(CTX, input)).toThrow(TypeError);
    expect(findAccounts.parse(CTX, input, answered({}))).toEqual(unreadable(''));
  });
});

describe('closeAccount', () => {
  it('checks the id', () => {
    for (const accountId of ['', '12-34', '5/../6', '0']) {
      expect(() => closeAccount.build(CTX, { accountId })).toThrow(TypeError);
    }
  });
});
