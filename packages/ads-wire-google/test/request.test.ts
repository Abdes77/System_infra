// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { refusal, refusalError, refusalRequest } from '../src/refuse.ts';
import {
  ADS_HOST,
  API_VERSION,
  accessibleCustomers,
  adsPost,
  BIG_ANSWER_BYTES,
  BODY_BYTES,
  DATA_HOST,
  DATA_VERSION,
  dataPost,
  IMAGE_BODY_BYTES,
  mutate,
  search,
} from '../src/request.ts';
import type { WireRequest } from '../src/wire.ts';
import { CONTEXT, expectRequest, fixturesOf } from './fixtures.ts';

const BEARER = { Authorization: 'Bearer {{secret:oauthAccessToken}}' };
const JSON_TYPE = { 'Content-Type': 'application/json' };
const ADDRESS = 'https://googleads.googleapis.com/v26/customers/1234567890';
const NO_MANAGER = { ...CONTEXT, managerId: null };
const fixture = (operation: string, name: string) => {
  const found = fixturesOf(operation).find(({ file }) => file === `${operation}/${name}.json`);
  if (found === undefined) throw new Error(`no fixture ${name}`);
  return found;
};
const loginOf = (request: WireRequest) => request.headers['login-customer-id'];

describe('the constants', () => {
  it('are hosts, versions and limits of the gate', () => {
    expect([ADS_HOST, API_VERSION]).toEqual(['googleads.googleapis.com', 'v26']);
    expect([DATA_HOST, DATA_VERSION]).toEqual(['datamanager.googleapis.com', 'v1']);
    expect([BODY_BYTES, IMAGE_BODY_BYTES, BIG_ANSWER_BYTES]).toEqual([262144, 6291456, 8388608]);
  });
});

describe('adsPost', () => {
  it('sets address, headers, body and secrets, and nothing more', () => {
    expect(adsPost(CONTEXT, '/googleAds:search', { query: 'x' })).toStrictEqual({
      method: 'POST',
      url: `${ADDRESS}/googleAds:search`,
      headers: { ...BEARER, ...JSON_TYPE, 'login-customer-id': '9876543210' },
      body: '{"query":"x"}',
      secrets: ['oauthAccessToken'],
    });
    expect(adsPost(CONTEXT, ':createCustomerClient', {}).url).toBe(
      `${ADDRESS}:createCustomerClient`,
    );
  });

  it('chooses the login', () => {
    const login = (ctx: typeof CONTEXT, options: Parameters<typeof adsPost>[3]) =>
      loginOf(adsPost(ctx, ':x', {}, options));
    expect(login(CONTEXT, {})).toBe('9876543210');
    expect(login(CONTEXT, { login: '1234567890' })).toBe('1234567890');
    expect(login(CONTEXT, { manager: true })).toBe('9876543210');
    expect(login(NO_MANAGER, { manager: true })).toBe('1234567890');
    for (const request of [
      adsPost(NO_MANAGER, ':x', {}),
      adsPost(CONTEXT, ':x', {}, { login: null }),
      adsPost(CONTEXT, ':x', {}, { login: null, manager: true }),
    ]) {
      expect(request.headers).toStrictEqual({ ...BEARER, ...JSON_TYPE });
    }
  });

  it('takes another account, and limits only when given', () => {
    const request = adsPost(
      CONTEXT,
      ':x',
      {},
      { account: '9876543210', maxRequestBytes: IMAGE_BODY_BYTES, maxResponseBytes: 5 },
    );
    expect(request.url).toBe('https://googleads.googleapis.com/v26/customers/9876543210:x');
    expect(request).toMatchObject({ maxRequestBytes: IMAGE_BODY_BYTES, maxResponseBytes: 5 });
  });

  it('measures the body in UTF-8 bytes', () => {
    const frame = '{"a":""}'.length;
    const fits = 'é'.repeat((BODY_BYTES - frame) / 2);
    expect(adsPost(CONTEXT, ':x', { a: fits }).body).toHaveLength(frame + fits.length);
    const tooLarge = new TypeError('body is larger than the gate takes');
    expect(() => adsPost(CONTEXT, ':x', { a: `${fits}a` })).toThrow(tooLarge);
    expect(() => adsPost(CONTEXT, ':x', { a: 'ab' }, { maxRequestBytes: 9 })).toThrow(tooLarge);
    const more = { maxRequestBytes: IMAGE_BODY_BYTES };
    expect(() => adsPost(CONTEXT, ':x', { a: `${fits}a` }, more)).not.toThrow();
  });

  it('refuses ids and paths in another form and never quotes them', () => {
    const wrong = ['12-34', '', ' 1', '1/../2', '1%2F2', '01', '١٢', 'secret-value'];
    const runs = wrong.flatMap((value) => [
      () => adsPost({ ...CONTEXT, accountId: value }, ':x', {}),
      () => adsPost(CONTEXT, ':x', {}, { account: value }),
      () => adsPost({ ...CONTEXT, managerId: value }, ':x', {}),
      () => adsPost(CONTEXT, ':x', {}, { login: value }),
      () => dataPost({ accountId: value }, '/events:ingest', {}),
    ]);
    const paths = ['', 'x', '/x', '/../2:x', '/a/b:x', ':x?y=1', ':x#', ':x\n', '/5:x', '@h:x'];
    runs.push(
      ...paths.flatMap((path) => [
        () => adsPost(CONTEXT, path, {}),
        () => dataPost(CONTEXT, path, {}),
      ]),
    );
    for (const run of runs) {
      expect(run).toThrow(/^(?:accountId|login|path) does not have the expected form$/);
      expect(run).toThrow(TypeError);
    }
  });
});

describe('search, mutate, accessibleCustomers and dataPost', () => {
  it('build the requests of the fixtures', () => {
    expectRequest(accessibleCustomers(), fixture('listAccounts', 'build'));
    const clients = fixture('listAccounts', 'build-clients');
    const { query } = (clients.request as { body: { query: string } }).body;
    const account = '9876543210';
    expectRequest(search(CONTEXT, query, { account, login: account }), clients);
  });

  it('search takes a page token', () => {
    expect(search(CONTEXT, 'q').body).toBe('{"query":"q"}');
    const request = search(CONTEXT, 'q', { pageToken: 't', maxResponseBytes: BIG_ANSWER_BYTES });
    expect(request.body).toBe('{"query":"q","pageToken":"t"}');
    expect(request.maxResponseBytes).toBe(BIG_ANSWER_BYTES);
  });

  it('mutate sends partialFailure only when it is given', () => {
    const request = mutate(CONTEXT, [{ a: 1 }]);
    expect(request.url).toBe(`${ADDRESS}/googleAds:mutate`);
    expect(request.body).toBe('{"mutateOperations":[{"a":1}]}');
    expect(mutate(CONTEXT, [], { partialFailure: true }).body).toBe(
      '{"mutateOperations":[],"partialFailure":true}',
    );
  });

  it('dataPost sends no login', () => {
    expect(dataPost(CONTEXT, '/events:ingest', { events: [] })).toStrictEqual({
      method: 'POST',
      url: 'https://datamanager.googleapis.com/v1/events:ingest',
      headers: { ...BEARER, ...JSON_TYPE },
      body: '{"events":[]}',
      secrets: ['oauthAccessToken'],
    });
  });

  it('hold the placeholder and no credential', () => {
    for (const request of [
      accessibleCustomers(),
      search(CONTEXT, 'q'),
      mutate(CONTEXT, []),
      dataPost(CONTEXT, '/events:ingest', {}),
      refusalRequest(CONTEXT),
    ]) {
      expect(request.secrets).toEqual(['oauthAccessToken']);
      expect(request.headers.Authorization).toBe('Bearer {{secret:oauthAccessToken}}');
      expect(JSON.stringify(request).match(/Bearer|\{\{/g)).toHaveLength(2);
      expect(JSON.stringify(request)).not.toMatch(/ya29|developer|1\/\//);
    }
  });
});

describe('a refusal', () => {
  it('is a harmless read and an error that changed nothing', () => {
    expectRequest(refusalRequest(CONTEXT), fixture('findTargets', 'build-refused'));
    expect(loginOf(refusalRequest(NO_MANAGER))).toBeUndefined();
    expect(loginOf(refusalRequest(NO_MANAGER, true))).toBe('1234567890');
    const made = refusal('not_supported', 'kind', 'Google Ads has no targets of this kind.');
    expect({ ok: false, error: refusalError(made) }).toEqual(
      fixture('findTargets', 'error-not_supported').answer,
    );
  });
});
