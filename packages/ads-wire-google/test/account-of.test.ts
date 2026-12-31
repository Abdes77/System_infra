// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { accessibleCustomers, adsPost, dataPost, mutate, search } from '../src/request.ts';
import type { WireRequest } from '../src/wire.ts';
import { CONTEXT, fixtureFolders, fixturesOf, requestOf } from './fixtures.ts';

const ACCOUNT = '1234567890';
const OTHER = '9876543210';
const ADDRESS = `https://googleads.googleapis.com/v26/customers/${ACCOUNT}`;
const base = search(CONTEXT, 'q');
const withUrl = (url: string): WireRequest => ({ ...base, url });
const withBody = (body: unknown): WireRequest => ({ ...base, body: body as string });
const sent = (value: unknown): WireRequest => withBody(JSON.stringify(value));

/** Ten ids at different places; `other` stands at the place `at`. */
function tenIds(at: number, other: string): WireRequest {
  let place = 0;
  const id = (end: string) => `customers/${place++ === at ? other : ACCOUNT}${end}`;
  return mutate(CONTEXT, [
    { campaignOperation: { create: { resourceName: id('/campaigns/-1'), budget: id('/b/-2') } } },
    {
      adGroupOperation: { update: { resourceName: id('/adGroups/5'), labels: [id('/labels/1')] } },
    },
    { assetOperation: { remove: id('/assets/7'), deep: [[{ list: [[id('/assets/8')]] }]] } },
    { byName: { [id('/campaigns/3')]: 1 }, client: id('') },
    { last: id('/adGroupCriteria/5~6'), and: { 0: id('/') } },
  ]);
}

describe('accountOf on Google Ads', () => {
  it('names the account of the address, never the login', () => {
    expect(accountOf(base)).toBe(ACCOUNT);
    expect(accountOf(adsPost(CONTEXT, ':createCustomerClient', {}))).toBe(ACCOUNT);
    expect(accountOf(search(CONTEXT, 'q', { account: OTHER }))).toBe(OTHER);
    expect(accountOf(search(CONTEXT, 'q', { login: '5' }))).toBe(ACCOUNT);
  });

  it('names the account of every build fixture', () => {
    for (const fixture of fixtureFolders().flatMap((folder) => fixturesOf(folder, 'build'))) {
      const request = requestOf(fixture);
      const { url } = request;
      const wanted = /\/customers\/(\d+)/.exec(url)?.[1] ?? null;
      if (url.startsWith('https://googleads.')) {
        expect(accountOf(request), fixture.file).toBe(wanted);
      } else {
        expect(accountOf(request), fixture.file).toBe(fixture.context.accountId);
      }
    }
  });

  it('is null only for the list of accounts', () => {
    const list = accessibleCustomers();
    expect(accountOf(list)).toBeNull();
    expect(() => accountOf({ ...list, method: 'POST' })).toThrow(TypeError);
    expect(() => accountOf({ ...list, body: '{}' })).toThrow(TypeError);
  });

  it('throws when any one of ten ids is exchanged', () => {
    expect(accountOf(tenIds(-1, OTHER))).toBe(ACCOUNT);
    for (const other of [OTHER, '5', `0${ACCOUNT}`, `${ACCOUNT}0`]) {
      for (let at = 0; at < 10; at += 1) {
        const request = tenIds(at, other);
        expect(String(request.body).split(`customers/${other}`), `place ${at}`).toHaveLength(2);
        expect(() => accountOf(request), `place ${at}`).toThrow(
          new TypeError('body names another account than the url'),
        );
        const bytes = new TextEncoder().encode(String(request.body));
        expect(() => accountOf(withBody(bytes))).toThrow(TypeError);
      }
    }
  });

  it.each([
    'Customers/5/campaigns/1',
    '/customers/5/campaigns/1',
    'customers%2F5%2Fcampaigns%2F1',
    'customers%2f5',
    ' customers/5 ',
    'customers/5\n',
    // The transport takes each of these for a name of another account too.
    'customers/5 stars',
    'customers/24h support',
    'customers/7:x',
    ' customers/5x',
    'customers/%35/campaigns/1',
    `customers/${ACCOUNT}:x`,
    `customers/${ACCOUNT} `,
  ])('does not let the spelling %j through', (name) => {
    expect(() => accountOf(sent({ a: name }))).toThrow(TypeError);
  });

  it.each([
    'https://example.com/customers/5/x',
    'https://example.com/?to=customers/5/x',
    'See customers/5/x',
    'customers/five/x',
    'customers / 5 stars',
    'mycustomers/5/x',
    "SELECT campaign.id FROM campaign WHERE campaign.name = 'customers/5/x'",
  ])('does not count the text %j', (text) => {
    expect(accountOf(sent({ finalUrls: [text], [text]: 1 }))).toBe(ACCOUNT);
  });

  it.each([
    ['http', ADDRESS.replace('https', 'http')],
    ['another host', ADDRESS.replace('googleads.', 'googleads2.')],
    ['a host that begins the same', ADDRESS.replace('.com/', '.com.example.com/')],
    ['a dot after the host', ADDRESS.replace('.com/', '.com./')],
    ['a port', ADDRESS.replace('.com/', '.com:8443/')],
    ['the usual port', ADDRESS.replace('.com/', '.com:443/')],
    ['a user', ADDRESS.replace('//', '//user@')],
    ['an empty user', ADDRESS.replace('//', '//@')],
    ['an upper-case host', ADDRESS.replace('googleads.', 'GoogleAds.')],
    ['another version', ADDRESS.replace('v26', 'v25')],
    ['a doubled slash', ADDRESS.replace('v26/', 'v26//')],
    ['an encoded slash', ADDRESS.replace('customers/', 'customers%2F')],
    ['a step up', `${ADDRESS}/../${OTHER}`],
    ['an encoded step up', `${ADDRESS}/%2e%2e/${OTHER}`],
    ['a backslash', ADDRESS.replace('customers/', 'customers\\')],
    ['a leading zero', ADDRESS.replace('customers/', 'customers/0')],
    ['a second account', `${ADDRESS}/customers/${OTHER}`],
    ['a space', ` ${ADDRESS}`],
    ['no account', ADDRESS.replace(`/${ACCOUNT}`, '')],
    ['a constant', 'https://googleads.googleapis.com/v26/geoTargetConstants'],
  ])('throws for an address with %s', (_what, address) => {
    expect(accountOf(withUrl(`${ADDRESS}/googleAds:search`))).toBe(ACCOUNT);
    expect(() => accountOf(withUrl(`${address}/googleAds:search`))).toThrow(TypeError);
  });

  it.each(['', 'x', `${ADDRESS}`, `${ADDRESS}:x?a=1`, `${ADDRESS}:x?`, `${ADDRESS}:x#a`])(
    'throws for the address %j',
    (url) => {
      expect(() => accountOf(withUrl(url))).toThrow(TypeError);
    },
  );

  it.each([
    undefined,
    '',
    'x',
    '[]',
    'null',
    '"customers/5"',
    '{"a":1',
    new Uint8Array(),
    Uint8Array.of(0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d),
  ])('throws for the body %j', (body) => {
    expect(() => accountOf(withBody(body))).toThrow(
      new TypeError('body is not a JSON object as we write it'),
    );
  });

  it('throws for a member that stands twice, because JSON.parse shows only the last', () => {
    const body = `{"a":"customers/${OTHER}/x","a":"customers/${ACCOUNT}/x"}`;
    expect(() => accountOf(withBody(body))).toThrow(TypeError);
  });

  it('reads escaped texts, `__proto__`, and a deep body', () => {
    expect(() => accountOf(sent({ a: `"\\"customers/5/x` }))).not.toThrow();
    expect(() => accountOf(withBody('{"__proto__":{"a":"customers/5/x"}}'))).toThrow(
      new TypeError('body names another account than the url'),
    );
    const deep = `${'{"a":'.repeat(1_000)}"customers/5/x"${'}'.repeat(1_000)}`;
    expect(() => accountOf(withBody(deep))).toThrow(TypeError);
  });
});

describe('accountOf on Data Manager', () => {
  const destination = (accountId: unknown) => ({
    loginAccount: { accountId: OTHER },
    operatingAccount: { accountType: 'GOOGLE_ADS', accountId },
  });
  const ingest = (destinations: unknown) =>
    dataPost(CONTEXT, '/events:ingest', { destinations } as Record<string, unknown>);

  it('names the operating account of all destinations', () => {
    expect(accountOf(ingest([destination(ACCOUNT)]))).toBe(ACCOUNT);
    expect(accountOf(ingest([destination(ACCOUNT), destination(ACCOUNT)]))).toBe(ACCOUNT);
  });

  it.each([
    ['none', []],
    ['no list', undefined],
    ['another form', { 0: destination(ACCOUNT) }],
    ['no operating account', [{ loginAccount: { accountId: ACCOUNT } }]],
    ['one without account', [destination(ACCOUNT), {}]],
    ['two accounts', [destination(ACCOUNT), destination(OTHER)]],
    ['a number', [destination(1234567890)]],
    ['a resource name', [destination(`customers/${ACCOUNT}`)]],
    // Google reads both spellings of a member, so the second one could name another account.
    [
      'a second account in the other spelling',
      [{ ...destination(ACCOUNT), operating_account: { account_id: OTHER } }],
    ],
    [
      'a second id in the other spelling',
      [{ operatingAccount: { accountId: ACCOUNT, account_id: OTHER } }],
    ],
  ])('throws for destinations with %s', (_what, destinations) => {
    expect(() => accountOf(ingest(destinations))).toThrow(TypeError);
  });

  it('throws for another version or an address of the other host', () => {
    const request = ingest([destination(ACCOUNT)]);
    for (const url of [
      request.url.replace('/v1/', '/v2/'),
      request.url.replace('datamanager.', 'googleads.'),
      `${ADDRESS.replace('googleads.', 'datamanager.')}/events:ingest`,
    ]) {
      expect(() => accountOf({ ...request, url })).toThrow(TypeError);
    }
  });
});

describe('the errors of accountOf', () => {
  it('quote nothing of the request', () => {
    for (const request of [
      withUrl(`https://private.example.com/${OTHER}`),
      withUrl('private'),
      withUrl(`${ADDRESS}/private`),
      withBody('private'),
      sent({ a: `customers/${OTHER}/private` }),
      dataPost(CONTEXT, '/events:ingest', {
        destinations: [{ operatingAccount: { accountId: 'private' } }],
      }),
    ]) {
      expect(() => accountOf(request)).toThrow(TypeError);
      expect(() => accountOf(request)).not.toThrow(/private|\d{3}/);
    }
  });
});
