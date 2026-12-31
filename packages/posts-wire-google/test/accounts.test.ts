// @vitest-environment node
// The walk through the accounts and places of a person, the strict reading of its steps, and one place by
// its name. The ids here are not those of the recorded answers.
import type { FoundAccount, WireAccount, WireError, WireRequest } from '@erp/posts';
import { NO_ACCOUNT_FACTS } from '@erp/posts';
import { describe, expect, it } from 'vitest';
import { bare, json } from '../../posts/test/walk/run.ts';
import { accounts, facts, readAccounts, readFacts } from '../src/accounts.ts';

const ACCOUNTS = 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts';
const PLACES = 'https://mybusinessbusinessinformation.googleapis.com/v1';
const MASK = 'readMask=name%2Ctitle%2CstorefrontAddress%2Cmetadata';
const listOf = (account: string, token?: string) =>
  `${PLACES}/${account}/locations?${MASK}&pageSize=100${token ? `&pageToken=${token}` : ''}`;

const UNCLEAR = { ok: false, error: { class: 'unclear', code: 'unreadable', retryAfterMs: null } };

const names = (...ids: number[]) => ids.map((id) => ({ name: `accounts/${id}` }));
const location = (id: number, more: object = {}) => ({
  name: `locations/${id}`,
  title: `Place ${id}`,
  metadata: { hasVoiceOfMerchant: true },
  ...more,
});
const stepText = (open: string[], places: string | null, next: string | null) =>
  JSON.stringify({ open, places, accounts: next });

interface Walked {
  items: FoundAccount[];
  asked: string[];
  error: WireError | null;
}

/** Walks with `next` to the end; `server` holds the answer of each address. */
function walkWith(server: Readonly<Record<string, unknown>>): Walked {
  const walked: Walked = { items: [], asked: [], error: null };
  let page: string | null = null;
  do {
    const request: WireRequest = accounts(page);
    walked.asked.push(request.url);
    const body = server[request.url];
    const answer = readAccounts(
      body === undefined ? bare(403, {}, FORBIDDEN) : json(200, body),
      page,
    );
    if (!answer.ok) return { ...walked, error: answer.error };
    walked.items.push(...answer.value.items);
    page = answer.value.next;
    expect(walked.asked.length).toBeLessThan(30);
  } while (page !== null);
  return walked;
}

const FORBIDDEN = JSON.stringify({ error: { code: 403, status: 'PERMISSION_DENIED' } });

describe('the walk through accounts and places', () => {
  const server = {
    [`${ACCOUNTS}?pageSize=20`]: { accounts: names(11, 12), nextPageToken: 'more' },
    [`${ACCOUNTS}?pageSize=20&pageToken=more`]: { accounts: names(13, 14) },
    ...Object.fromEntries(
      [11, 12, 13, 14].flatMap((a) => [
        [listOf(`accounts/${a}`), { locations: [location(a * 10)], nextPageToken: `p${a}` }],
        [listOf(`accounts/${a}`, `p${a}`), { locations: [location(a * 10 + 1)] }],
      ]),
    ),
  };

  it('walks two pages of accounts, each account with two pages of places, to the end', () => {
    const walked = walkWith(server);
    expect(walked.error).toBeNull();
    expect(walked.asked).toEqual([
      `${ACCOUNTS}?pageSize=20`,
      listOf('accounts/11'),
      listOf('accounts/11', 'p11'),
      listOf('accounts/12'),
      listOf('accounts/12', 'p12'),
      `${ACCOUNTS}?pageSize=20&pageToken=more`,
      listOf('accounts/13'),
      listOf('accounts/13', 'p13'),
      listOf('accounts/14'),
      listOf('accounts/14', 'p14'),
    ]);
    expect(walked.items.map((one) => `${one.parentExternalId} ${one.externalId}`)).toEqual(
      [11, 12, 13, 14].flatMap((a) =>
        [a * 10, a * 10 + 1].map((p) => `accounts/${a} locations/${p}`),
      ),
    );
  });

  it('goes past an account without places in the middle, told as {}', () => {
    const walked = walkWith({
      [`${ACCOUNTS}?pageSize=20`]: { accounts: names(1, 2, 3) },
      [listOf('accounts/1')]: { locations: [location(5)] },
      [listOf('accounts/2')]: {},
      [listOf('accounts/3')]: { locations: [location(6)] },
    });
    expect(walked.items.map((one) => one.externalId)).toEqual(['locations/5', 'locations/6']);
    expect(walked.error).toBeNull();
  });

  it('ends for a person with no places at all', () => {
    const walked = walkWith({
      [`${ACCOUNTS}?pageSize=20`]: { accounts: names(1) },
      [listOf('accounts/1')]: { locations: null },
    });
    expect(walked).toMatchObject({ items: [], error: null });
    expect(walked.asked).toHaveLength(2);
  });

  it('ends at once for an empty list of accounts', () => {
    expect(walkWith({ [`${ACCOUNTS}?pageSize=20`]: { accounts: [] } })).toMatchObject({
      items: [],
      error: null,
      asked: [`${ACCOUNTS}?pageSize=20`],
    });
  });

  it('gives a place under two accounts twice, with one externalId', () => {
    const walked = walkWith({
      [`${ACCOUNTS}?pageSize=20`]: { accounts: names(1, 2) },
      [listOf('accounts/1')]: { locations: [location(5)] },
      [listOf('accounts/2')]: { locations: [location(5)] },
    });
    expect(walked.items.map((one) => [one.externalId, one.parentExternalId])).toEqual([
      ['locations/5', 'accounts/1'],
      ['locations/5', 'accounts/2'],
    ]);
  });

  it('tells two places of one name apart by the whole address', () => {
    const at = (locality: string) => ({
      title: 'Bakery',
      storefrontAddress: { addressLines: ['Main St 1'], locality },
    });
    const walked = walkWith({
      [`${ACCOUNTS}?pageSize=20`]: { accounts: names(1) },
      [listOf('accounts/1')]: { locations: [location(5, at('Aa')), location(6, at('Bb'))] },
    });
    expect(walked.items.map((one) => [one.name, one.detail])).toEqual([
      ['Bakery', 'Main St 1, Aa'],
      ['Bakery', 'Main St 1, Bb'],
    ]);
  });

  it('stops at a 403 at the second of three accounts', () => {
    const walked = walkWith({
      [`${ACCOUNTS}?pageSize=20`]: { accounts: names(1, 2, 3) },
      [listOf('accounts/1')]: { locations: [location(5)] },
    });
    expect(walked.error).toEqual({ class: 'refused', code: 'no_right', retryAfterMs: null });
    expect(walked.asked).toHaveLength(3);
  });
});

const PAGE_ONE = stepText(['accounts/7'], null, null);
const read = (body: unknown, page: string | null = PAGE_ONE) => readAccounts(json(200, body), page);

describe('reading a page of places', () => {
  it('reads a place', () => {
    expect(
      read({
        locations: [
          location(5, {
            storefrontAddress: {
              addressLines: ['A 1', 'B 2'],
              postalCode: '100',
              locality: 'Town',
            },
          }),
        ],
      }),
    ).toStrictEqual({
      ok: true,
      value: {
        items: [
          {
            network: 'google_business',
            externalId: 'locations/5',
            parentExternalId: 'accounts/7',
            name: 'Place 5',
            detail: 'A 1, B 2, 100, Town',
            blocked: null,
            facts: NO_ACCOUNT_FACTS,
          },
        ],
        next: null,
      },
    });
  });

  it.each([
    ['no address', {}],
    ['an empty address', { storefrontAddress: {} }],
    ['lines that are no list', { storefrontAddress: { addressLines: 'A 1' } }],
  ])('has no detail with %s', (_name, more) => {
    expect(read({ locations: [location(5, more)] })).toMatchObject({
      value: { items: [{ detail: null }] },
    });
  });

  it.each([
    ['false', { hasVoiceOfMerchant: false }],
    ['missing', {}],
    ['the text "true"', { hasVoiceOfMerchant: 'true' }],
    ['no metadata', undefined],
  ])('lists a place as not_verified with hasVoiceOfMerchant %s', (_name, metadata) => {
    expect(read({ locations: [location(5, { metadata })] })).toMatchObject({
      value: { items: [{ externalId: 'locations/5', blocked: 'not_verified' }] },
    });
  });

  it.each([
    ['no name', location(5, { name: undefined })],
    ['a name with the account', location(5, { name: 'accounts/1/locations/5' })],
    ['a name for all', location(5, { name: 'locations/-' })],
    ['no title', location(5, { title: undefined })],
    ['an empty title', location(5, { title: '' })],
    ['no object', 'locations/5'],
  ])('makes the page unclear for an entry with %s', (_name, entry) => {
    expect(read({ locations: [location(4), entry] })).toStrictEqual(UNCLEAR);
  });

  it.each(['x', 5, { 0: location(5) }, false])(
    'is unclear for `locations` that is %j',
    (locations) => {
      expect(read({ locations })).toStrictEqual(UNCLEAR);
    },
  );

  it('asks on with the next token, and is unclear for the same one again', () => {
    const asked = stepText(['accounts/7'], 'q', null);
    expect(read({ nextPageToken: 'r' }, asked)).toStrictEqual({
      ok: true,
      value: { items: [], next: stepText(['accounts/7'], 'r', null) },
    });
    expect(read({ nextPageToken: 'q' }, asked)).toStrictEqual(UNCLEAR);
  });

  it('is unclear for an account list without a list, with a bad name, too long or a repeated token', () => {
    const next = stepText([], null, 'q');
    for (const body of [
      {},
      { accounts: {} },
      { accounts: [{ accountName: 'x' }] },
      { accounts: [{ name: 'accounts/-' }] },
      { accounts: names(...Array.from({ length: 21 }, (_, i) => i + 1)) },
    ]) {
      expect(read(body, null)).toStrictEqual(UNCLEAR);
    }
    expect(read({ accounts: names(1), nextPageToken: 'q' }, next)).toStrictEqual(UNCLEAR);
    expect(read({ accounts: names(1), nextPageToken: 'r' }, next)).toMatchObject({ ok: true });
  });
});

const SECRET_WORDS = 'sesame';

describe('forged steps', () => {
  const step = (more: Record<string, unknown>) =>
    JSON.stringify({ open: ['accounts/1'], places: null, accounts: null, ...more });
  it.each([
    ['a place in the list', step({ open: [`accounts/1/locations/2:${SECRET_WORDS}?y=#`] })],
    ['all accounts', step({ open: ['accounts/-'] })],
    ['21 accounts', step({ open: Array.from({ length: 21 }, (_, i) => `accounts/${i + 1}`) })],
    ['a token of 100,000 signs', step({ places: 'a'.repeat(100_000) })],
    [
      'a token of the accounts with a placeholder',
      step({ accounts: `{{secret:${SECRET_WORDS}}}` }),
    ],
    ['an empty token', step({ places: '' })],
    ['a token that is a number', step({ accounts: 1 })],
    ['no JSON', `${SECRET_WORDS} {`],
    ['an unknown member', step({ [SECRET_WORDS]: 1 })],
    ['a member missing', JSON.stringify({ open: [], accounts: SECRET_WORDS })],
    ['no list', step({ open: SECRET_WORDS })],
    ['a list', JSON.stringify([SECRET_WORDS])],
    ['null', 'null'],
    ['nothing left to ask', step({ open: [] })],
    ['places of no account', step({ open: [], places: 'a', accounts: 'b' })],
  ])('refuses %s, in words that hold nothing of it', (_name, page) => {
    expect(() => accounts(page)).toThrowError(new TypeError('not a step of the list of places'));
    try {
      accounts(page);
    } catch (error) {
      expect((error as Error).cause).toBeUndefined();
    }
    expect(read({ locations: [] }, page)).toStrictEqual(UNCLEAR);
    expect(read({ accounts: names(1) }, page)).toStrictEqual(UNCLEAR);
  });
});

const PLACE: WireAccount = {
  externalId: 'locations/77',
  parentExternalId: 'accounts/88',
  facts: NO_ACCOUNT_FACTS,
};
const good = (more: object = {}) => ({ name: 'locations/77', title: 'X', ...more });

describe('one place by its name', () => {
  it('asks exactly this', () => {
    expect(facts(PLACE)).toStrictEqual({
      method: 'GET',
      url: `${PLACES}/locations/77?${MASK}`,
      headers: {
        authorization: 'Bearer {{secret:oauthAccessToken}}',
        'x-goog-api-format-version': '2',
      },
      secrets: ['oauthAccessToken'],
    });
    expect(facts({ ...PLACE, parentExternalId: null })).toStrictEqual(facts(PLACE));
  });

  it.each([
    ['verified', good({ metadata: { hasVoiceOfMerchant: true } })],
    ['not verified', good({ metadata: { hasVoiceOfMerchant: false } })],
    ['without the member', good()],
  ])('reads its own answer, %s, as no facts', (_name, body) => {
    expect(readFacts(json(200, body), PLACE)).toStrictEqual({ ok: true, value: NO_ACCOUNT_FACTS });
  });

  it.each([
    ['another place', good({ name: 'locations/78' })],
    ['no name', { title: 'X' }],
    ['{}', {}],
  ])('is unclear for %s', (_name, body) => {
    expect(readFacts(json(200, body), PLACE)).toStrictEqual(UNCLEAR);
  });

  it('does not take an answer without a name for a place without one', () => {
    const nameless = { ...PLACE, externalId: undefined as unknown as string };
    expect(readFacts(json(200, {}), nameless)).toStrictEqual(UNCLEAR);
  });

  it.each([
    [401, 'UNAUTHENTICATED', 'sign_in', 'signed_out'],
    [403, 'PERMISSION_DENIED', 'refused', 'no_right'],
    [404, 'NOT_FOUND', 'not_found', 'gone'],
    [429, 'RESOURCE_EXHAUSTED', 'later', 'rate'],
    [500, 'INTERNAL', 'unclear', 'unknown'],
  ])('reads %i %s as errorOf says', (code, status, kind, name) => {
    expect(readFacts(json(code, { error: { code, status } }), PLACE)).toStrictEqual({
      ok: false,
      error: { class: kind, code: name, retryAfterMs: null },
    });
  });

  it.each([
    ['a page of HTML', bare(404, {}, '<html>')],
    ['{}', json(404, {})],
  ])('is unclear for a 404 with %s', (_name, response) => {
    expect(readFacts(response, PLACE)).toStrictEqual(UNCLEAR);
  });

  it.each(['accounts/1/locations/2', 'locations/-', 'locations/2?x=y', ''])(
    'refuses the externalId %j',
    (externalId) => {
      expect(() => facts({ ...PLACE, externalId })).toThrowError(
        new TypeError('not a place of Google'),
      );
    },
  );
});

const TWO_OPEN = stepText(['accounts/7', 'accounts/8'], null, null);

describe('an empty page may carry a token: it is a page, not an end', () => {
  it.each([
    ['no list', { nextPageToken: 'p2' }],
    ['an empty list', { locations: [], nextPageToken: 'p2' }],
  ])('asks the same account on, with %s of places', (_name, body) => {
    const first = read(body, TWO_OPEN);
    expect(first).toStrictEqual({
      ok: true,
      value: { items: [], next: stepText(['accounts/7', 'accounts/8'], 'p2', null) },
    });
    const next = (first as { value: { next: string } }).value.next;
    expect(accounts(next).url).toBe(listOf('accounts/7', 'p2'));
  });

  it('asks on with the token of an empty page of accounts', () => {
    const first = read({ accounts: [], nextPageToken: 'a2' }, null);
    expect(first).toStrictEqual({
      ok: true,
      value: { items: [], next: stepText([], null, 'a2') },
    });
    expect(accounts(stepText([], null, 'a2')).url).toBe(`${ACCOUNTS}?pageSize=20&pageToken=a2`);
  });

  it.each([
    ['a number', 7],
    ['a list', ['p']],
    ['an object', { token: 'p' }],
  ])('is unclear for a token that is %s, on both levels', (_name, nextPageToken) => {
    expect(read({ locations: [location(5)], nextPageToken })).toStrictEqual(UNCLEAR);
    expect(read({ accounts: names(1), nextPageToken }, null)).toStrictEqual(UNCLEAR);
  });

  it.each([
    ['without addressLines', { postalCode: '100' }, '100'],
    ['with null for addressLines', { addressLines: null, locality: 'Town' }, 'Town'],
    ['with a text for addressLines', { addressLines: 'A 1', locality: 'Town' }, 'Town'],
    ['that is null', null, null],
  ])('reads an address %s without a throw', (_name, storefrontAddress, detail) => {
    expect(read({ locations: [location(5, { storefrontAddress })] })).toMatchObject({
      ok: true,
      value: { items: [{ detail }] },
    });
  });
});

describe('a walk that would lose accounts or places', () => {
  it('keeps the token of the accounts after an account with one page of places', () => {
    const walked = walkWith({
      [`${ACCOUNTS}?pageSize=20`]: { accounts: names(1, 2), nextPageToken: 'a2' },
      [`${ACCOUNTS}?pageSize=20&pageToken=a2`]: { accounts: names(3) },
      [listOf('accounts/1')]: { locations: [location(10)] },
      [listOf('accounts/2')]: { locations: [location(20)] },
      [listOf('accounts/3')]: { locations: [location(30)] },
    });
    expect(walked.error).toBeNull();
    expect(walked.items.map((one) => one.externalId)).toEqual([
      'locations/10',
      'locations/20',
      'locations/30',
    ]);
  });

  it('reads 20 accounts with a token, walks all of them, then the next page', () => {
    const ids = Array.from({ length: 20 }, (_, i) => i + 1);
    const all = [...ids, 21];
    const walked = walkWith({
      [`${ACCOUNTS}?pageSize=20`]: { accounts: names(...ids), nextPageToken: 'a2' },
      [`${ACCOUNTS}?pageSize=20&pageToken=a2`]: { accounts: names(21) },
      ...Object.fromEntries(
        all.map((a) => [listOf(`accounts/${a}`), { locations: [location(a * 10)] }]),
      ),
    });
    expect(walked.error).toBeNull();
    expect(walked.items.map((one) => one.externalId)).toEqual(
      all.map((a) => `locations/${a * 10}`),
    );
    expect(walked.asked).toHaveLength(23);
  });

  it('is not_verified although canOperateLocalPost is true', () => {
    const metadata = { canOperateLocalPost: true };
    expect(read({ locations: [location(5, { metadata })] })).toMatchObject({
      value: { items: [{ blocked: 'not_verified' }] },
    });
  });

  it('keeps postal code and town of a place without address lines', () => {
    const storefrontAddress = { postalCode: '100', locality: 'Town' };
    expect(read({ locations: [location(5, { storefrontAddress })] })).toMatchObject({
      value: { items: [{ detail: '100, Town' }] },
    });
  });

  it('takes a name in another case for another place', () => {
    const place = { ...PLACE, externalId: 'locations/Ab' };
    expect(readFacts(json(200, good({ name: 'locations/aB' })), place)).toStrictEqual(UNCLEAR);
    expect(readFacts(json(200, good({ name: 'locations/Ab' })), place)).toMatchObject({ ok: true });
  });

  it.each([' ', '   ', '\t', '\u00a0'])('makes the page unclear for the title %j', (title) => {
    expect(read({ locations: [location(4), location(5, { title })] })).toStrictEqual(UNCLEAR);
  });
});
