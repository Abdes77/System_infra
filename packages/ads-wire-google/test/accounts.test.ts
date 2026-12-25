// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { accountOfClient, getAccount, listAccounts } from '../src/accounts.ts';
import { readCursor, writeCursor } from '../src/cursor.ts';
import type { Paged, WireAccount, WireRequest, WireResponse } from '../src/wire.ts';
import { jsonBody, readQuery, unknownNames } from './fields.ts';
import { CONTEXT, expectRequest, fixturesOf, responseOf } from './fixtures.ts';

type Json = Record<string, unknown>;
const MANAGER = '9876543210';
const CLIENT = '1234567890';

const answered = (body: unknown, status = 200): WireResponse => ({
  status,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(body)),
});
const row = (id: string, more: Json = {}): Json => ({
  id,
  descriptiveName: `Example ${id}`,
  currencyCode: 'USD',
  timeZone: 'America/New_York',
  status: 'ENABLED',
  manager: false,
  ...more,
});
const clientRows = (ids: readonly string[]) => ({
  fieldMask: 'customerClient.id',
  results: ids.map((id) => ({ customerClient: row(id) })),
});
const failed = (code: string, status = 403) => {
  const [group = '', name] = code.split('.');
  const type = 'type.googleapis.com/google.ads.googleads.v26.errors.GoogleAdsFailure';
  const errors = [{ errorCode: { [group]: name }, message: 'Example.' }];
  return answered({ error: { code: status, details: [{ '@type': type, errors }] } }, status);
};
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
const parsed = (cursor: string | null, response: WireResponse) =>
  listAccounts.parse(CONTEXT, { cursor }, response);
const page = (cursor: string | null, response: WireResponse): Paged<WireAccount> => {
  const answer = parsed(cursor, response);
  if (!answer.ok) throw new Error(answer.error.message);
  return answer.value;
};
const accountCursor = (token: string) => writeCursor('account', token);
const clientsCursor = (token: string) => writeCursor('clients', token);

for (const [name, wire] of Object.entries({ listAccounts, getAccount })) {
  describe(`${name}, the fixtures`, () => {
    const fixtures = fixturesOf(name);
    // The two have different inputs; a fixture holds the one of its own operation.
    const { build, parse } = wire as typeof listAccounts;

    it('only reads', () => {
      expect(wire.effect).toBe('read');
      expect(new Set(fixtures.map((f) => f.kind))).toEqual(new Set(['build', 'answer', 'error']));
    });

    it.each(fixtures.map((f) => [f.file, f] as const))('%s', (_file, f) => {
      const request = build(f.context, f.input as never);
      expect(unknownNames(request)).toEqual([]);
      if (f.kind === 'build') expectRequest(request, f);
      else expect(parse(f.context, f.input as never, responseOf(f))).toEqual(f.answer);
    });
  });
}

describe('getAccount', () => {
  const read = (body: unknown) =>
    getAccount.parse(CONTEXT, {}, answered({ fieldMask: 'customer.id', ...(body as Json) }));

  it('names the account of the context', () => {
    expect(accountOf(getAccount.build(CONTEXT, {}))).toBe(CLIENT);
  });

  it('is unknown without a row', () => {
    expect(read({})).toEqual(unreadable(': results has no row'));
    expect(read({ results: [] })).toEqual(unreadable(': results has no row'));
  });

  it.each([
    [{ results: 'none' }, ': results is not a list'],
    [{ results: [null] }, ': customer is missing'],
    [{ results: [{ customer: row(MANAGER) }] }, ': id is of another account'],
    [{ results: [{ customer: row('12-34') }] }, ': id is not an id'],
    [{ results: [{ customer: row(CLIENT, { currencyCode: null }) }] }, ': currencyCode is missing'],
    [{ results: [{ customer: row(CLIENT, { timeZone: 5 }) }] }, ': timeZone is not a text'],
    [{ results: [{ customer: row(CLIENT, { manager: 'no' }) }] }, ': manager is not true or false'],
  ])('is unknown for an answer it cannot read, %#', (body, why) => {
    expect(read(body)).toEqual(unreadable(why));
  });

  it.each([null, 'UNKNOWN', 'UNSPECIFIED', 'enabled', 'NEW_STATUS'])(
    'is not usable with the status %s',
    (status) => {
      expect(read({ results: [{ customer: row(CLIENT, { status }) }] })).toMatchObject({
        ok: true,
        value: { accountId: CLIENT, usable: false },
      });
    },
  );

  it('has its id as name when the name is empty', () => {
    expect(read({ results: [{ customer: row(CLIENT, { descriptiveName: '' }) }] })).toMatchObject({
      value: { name: CLIENT },
    });
  });
});

describe('accountOfClient', () => {
  it('reads a row of customer_client', () => {
    expect(accountOfClient({ customerClient: row(CLIENT) }, MANAGER)).toEqual({
      accountId: CLIENT,
      managerId: MANAGER,
      name: `Example ${CLIENT}`,
      currency: 'USD',
      timeZone: 'America/New_York',
      usable: true,
      payable: null,
      cap: null,
    });
    const closed = { customerClient: row(CLIENT, { status: 'CLOSED' }) };
    expect(accountOfClient(closed, MANAGER).usable).toBe(false);
  });
});

/** A small Google: answers a request from its address, login and query, as the pages describe. */
function google(accounts: {
  reached: string[];
  clients: Record<string, string[]>;
  shut?: string[];
}) {
  const { reached, clients, shut = [] } = accounts;
  return (request: WireRequest): WireResponse => {
    const account = accountOf(request);
    if (account === null)
      return answered({ resourceNames: reached.map((id) => `customers/${id}`) });
    if (!reached.includes(account) || request.headers['login-customer-id'] !== account) {
      return failed('authorizationError.USER_PERMISSION_DENIED');
    }
    if (shut.includes(account)) return failed('authorizationError.CUSTOMER_NOT_ENABLED');
    const { query } = jsonBody(request) as { query: string };
    if (readQuery(query).from === 'customer') {
      return answered({
        fieldMask: 'customer.id',
        results: [{ customer: row(account, { manager: account in clients }) }],
      });
    }
    const after = BigInt(/customer_client\.id > (\d+)/.exec(query)?.[1] as string);
    const rows = (clients[account] ?? []).filter((id) => BigInt(id) > after).slice(0, 500);
    return answered(clientRows(rows));
  };
}

/** Walks the list to its end; the accounts asked in order, and what was found. */
function walk(send: (request: WireRequest) => WireResponse) {
  const asked: (string | null)[] = [];
  const found: string[] = [];
  let cursor: string | null = null;
  do {
    if (asked.length >= 20) throw new Error('the list does not end');
    const request = listAccounts.build(CONTEXT, { cursor });
    expect(unknownNames(request)).toEqual([]);
    asked.push(accountOf(request));
    const { items, nextCursor } = page(cursor, send(request));
    found.push(...items.map(({ accountId, managerId }) => `${managerId ?? '-'}/${accountId}`));
    cursor = nextCursor;
  } while (cursor !== null);
  return { asked, found };
}

describe('listAccounts, the whole list', () => {
  const clients = { '7001': ['5001', '5002'], '7002': ['5001', '5002'] };

  it('gives each client once for each of two managers and ends', () => {
    expect(walk(google({ reached: ['7001', '7002'], clients }))).toEqual({
      asked: [null, '7001', '7001', '7002', '7002'],
      found: ['7001/5001', '7001/5002', '7002/5001', '7002/5002'],
    });
  });

  it('gives a client that is reached directly too a second time, without a manager', () => {
    expect(walk(google({ reached: ['5001', '7001', '5002'], clients }))).toEqual({
      asked: [null, '5001', '7001', '7001', '5002'],
      found: ['-/5001', '7001/5001', '7001/5002', '-/5002'],
    });
  });

  it('loses no other account when one may not be read', () => {
    const reached = ['5009', '7001', '7002', '5001'];
    expect(walk(google({ reached, clients, shut: ['5009', '7001'] })).found).toEqual([
      '7002/5001',
      '7002/5002',
      '-/5001',
    ]);
  });

  it('goes on after full pages, also after a last one that is just full', () => {
    const many = Array.from({ length: 1_000 }, (_, n) => String(9_501 + n));
    const { asked, found } = walk(google({ reached: ['7001', '5001'], clients: { '7001': many } }));
    expect(asked).toEqual([null, '7001', '7001', '7001', '7001', '5001']);
    expect(found).toEqual([...many.map((id) => `7001/${id}`), '-/5001']);
  });

  it('ends at once when nothing is reached', () => {
    expect(walk(google({ reached: [], clients: {} }))).toEqual({ asked: [null], found: [] });
  });
});

describe('listAccounts, one turn', () => {
  const ids = (from: number, count: number) =>
    Array.from({ length: count }, (_, n) => String(from + n));

  it('stays at a manager after 500 rows and leaves it after 499', () => {
    const cursor = clientsCursor(`${MANAGER}:0:${CLIENT}`);
    const full = page(cursor, answered(clientRows(ids(5_001, 500))));
    expect(full.items).toHaveLength(500);
    expect(readCursor(full.nextCursor as string, ['clients']).token).toBe(
      `${MANAGER}:5500:${CLIENT}`,
    );
    const rest = page(cursor, answered(clientRows(ids(5_001, 499))));
    expect(rest.items).toHaveLength(499);
    expect(rest.nextCursor).toBe(accountCursor(CLIENT));
  });

  it('gives a client with two rows once, and counts both for a full page', () => {
    const rows = clientRows(['5001', '5001', ...ids(5_002, 498)]);
    const { items, nextCursor } = page(clientsCursor(`${MANAGER}:0:`), answered(rows));
    expect(items.map((item) => item.accountId)).toEqual(ids(5_001, 499));
    expect(nextCursor).toBe(clientsCursor(`${MANAGER}:5499:`));
  });

  it.each([
    ['not after the cursor', ['5001', '5002']],
    ['falling', ['5003', '5002']],
  ])('does not read ids %s: the page could come back for ever', (_what, found) => {
    expect(parsed(clientsCursor(`${MANAGER}:5001:`), answered(clientRows(found)))).toEqual(
      unreadable(': results is out of order'),
    );
  });

  it('is unknown for an answer it cannot read, so that no account is lost', () => {
    const account = accountCursor(CLIENT);
    expect(parsed(account, answered({ fieldMask: 'customer.id' }))).toEqual(
      unreadable(': results has no row'),
    );
    expect(
      parsed(
        account,
        answered({ fieldMask: 'customer.id', results: [{ customer: row(MANAGER) }] }),
      ),
    ).toEqual(unreadable(': id is of another account'));
    expect(
      parsed(clientsCursor(`${MANAGER}:0:`), answered({ fieldMask: 'customer.id', results: [{}] })),
    ).toEqual(unreadable(': customerClient is missing'));
    for (const name of [5, null, CLIENT, 'customers/', 'customers/0', 'customers/5/ads/6']) {
      expect(parsed(null, answered({ resourceNames: [`customers/${CLIENT}`, name] }))).toEqual(
        unreadable(': resourceNames holds a name that is not of an account'),
      );
    }
  });

  it.each([
    ['authorizationError.USER_PERMISSION_DENIED', 403, true],
    ['authenticationError.CUSTOMER_NOT_FOUND', 401, true],
    ['authenticationError.OAUTH_TOKEN_EXPIRED', 401, false],
    ['quotaError.RESOURCE_TEMPORARILY_EXHAUSTED', 429, false],
    ['requestError.UNKNOWN', 400, false],
    ['internalError.INTERNAL_ERROR', 500, false],
  ])('with %s (%i) an account is left out: %s', (code, status, leftOut) => {
    const response = failed(code, status);
    for (const cursor of [
      accountCursor(`${MANAGER},${CLIENT}`),
      clientsCursor(`${MANAGER}:0:${CLIENT}`),
      clientsCursor(`${MANAGER}:5001:${CLIENT}`),
    ]) {
      const answer = parsed(cursor, response);
      if (leftOut) {
        const value = { items: [], nextCursor: accountCursor(CLIENT) };
        expect(answer).toEqual({ ok: true, value });
      } else {
        expect(answer).toMatchObject({ ok: false, error: { code } });
      }
    }
    // The first turn asks for no account, so there is none to leave out.
    expect(parsed(null, response)).toMatchObject({ ok: false, error: { code } });
  });

  it('asks nothing in the name of the context', () => {
    const other = { ...CONTEXT, accountId: '5009', managerId: '7009' };
    for (const cursor of [null, accountCursor(CLIENT), clientsCursor(`${MANAGER}:0:`)]) {
      expect(listAccounts.build(other, { cursor })).toEqual(
        listAccounts.build(CONTEXT, { cursor }),
      );
    }
  });
});

describe('listAccounts, a cursor that is not its own', () => {
  const good = clientsCursor(`${MANAGER}:0:${CLIENT}`);

  it.each([
    ['empty', ''],
    ['foreign', 'CAUQAA'],
    ['of another list', writeCursor('campaign', CLIENT)],
    ['cut in the stage', good.slice(0, 8)],
    ['cut behind the last id', clientsCursor(`${MANAGER}:0:${CLIENT},${MANAGER}`).slice(0, -14)],
    ['cut between bytes', good.slice(0, -1)],
    ['changed in the version', `a${good.slice(1)}`],
    ['changed in the stage', good.replace(/^(.{5})./, '$1_')],
    ['cut at the start', good.slice(1)],
    ['longer', `${good}A`],
    ['without an id', accountCursor('')],
    ['with an empty id', accountCursor(`${CLIENT},`)],
    ['with a zero id', accountCursor('0')],
    ['with a space', accountCursor(`${CLIENT}, ${MANAGER}`)],
    ['with a path', accountCursor('5/../6')],
    ['with clients in the account stage', accountCursor(`${MANAGER}:0:`)],
    ['without the ids left', clientsCursor(`${MANAGER}:0`)],
    ['with a part more', clientsCursor(`${MANAGER}:0::`)],
    ['without a manager', clientsCursor(`:0:${CLIENT}`)],
    ['without a last id', clientsCursor(`${MANAGER}::${CLIENT}`)],
    ['with a condition', clientsCursor(`${MANAGER}:0 OR customer_client.id > 0:`)],
    ['with a wrong id left', clientsCursor(`${MANAGER}:0:${CLIENT},x`)],
    ['that is no text', 5 as unknown as string],
  ])('%s: TypeError in build, unknown in parse', (_what, cursor) => {
    expect(() => listAccounts.build(CONTEXT, { cursor })).toThrow(TypeError);
    expect(parsed(cursor, answered({}))).toEqual(unreadable(''));
    expect(parsed(cursor, failed('authorizationError.USER_PERMISSION_DENIED'))).toEqual(
      unreadable(''),
    );
  });

  // The cursor carries no sum, so a cut that leaves whole numbers reads as a shorter list. It then
  // still asks only accounts in the right form, each with itself as login, and never more of them.
  it('cut anywhere it throws or asks for no more than before', () => {
    for (const whole of [accountCursor(`${MANAGER},${CLIENT}`), good]) {
      const lengths = Array.from({ length: whole.length }, (_, length) => length);
      const thrown = lengths.filter((length) => {
        const cursor = whole.slice(0, length);
        try {
          const request = listAccounts.build(CONTEXT, { cursor });
          expect(request.headers['login-customer-id']).toBe(accountOf(request));
          expect(MANAGER.startsWith(accountOf(request) as string)).toBe(true);
          return false;
        } catch (error) {
          expect(error).toBeInstanceOf(TypeError);
          return true;
        }
      });
      expect(thrown.length).toBeGreaterThan(lengths.length / 2);
    }
  });
});
