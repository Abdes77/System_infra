// @vitest-environment node
// Q41.1009: the account a finished request acts on. Over every request fixture there is, now and
// later, and over each of them changed to name a second account.
import { describe, expect, it } from 'vitest';
import { wire } from '../src/index.ts';
import type { WireRequest } from '../src/wire.ts';
import { buildFixture, fixtureFiles, fixtureFolders } from './fixtures.ts';

const { accountOf } = wire;
const NONE = [
  ...['sendResults', 'uploadImage', 'findTargets', 'listIdentities', 'listAccounts'],
  // Of LinkedIn's own operations, those whose request names no account.
  ...['imageState', 'tieConversion', 'pageNames'],
  ...['findAccounts', 'createAccount', 'requestIdentity', 'identityState'].map(
    (m) => `manager.${m}`,
  ),
];
const OTHER = '999';
const URN = `urn:li:sponsoredAccount:${OTHER}`;
const CODED = encodeURIComponent(URN);
const API = 'https://api.linkedin.com/rest/';

const plus = (request: WireRequest, query: string): WireRequest => ({
  ...request,
  url: `${request.url}${request.url.includes('?') ? '&' : '?'}${query}`,
});
const jsonOf = (request: WireRequest) =>
  typeof request.body === 'string' ? JSON.parse(request.body) : {};

/** The request with one more place that names the account 999. */
const seconds = (request: WireRequest): WireRequest[] => [
  ...[URN, CODED].flatMap((x) =>
    [`accounts=List(${x})`, `account=${x}`, `owner=(sponsoredAccount:${x})`, `owner=${x}`].map(
      (q) => plus(request, q),
    ),
  ),
  ...['account', 'owner', 'dscAdAccount', 'associatedAccount'].flatMap((name) =>
    [{ [name]: URN }, { a: [{ b: { [name]: { sponsoredAccount: CODED } } }] }].map((more) => ({
      ...request,
      body: JSON.stringify({ ...jsonOf(request), more }),
    })),
  ),
];

const builds = fixtureFolders()
  .flatMap(fixtureFiles)
  .filter((file) => file.name.startsWith('build'));

describe('every request fixture', () => {
  it.each(builds.map((f) => [`${f.operation}/${f.name}`, f] as const))('%s', (_, file) => {
    const { ctx, input, request } = buildFixture<{ accountId?: string }>(file);
    const closing = file.operation === 'manager.closeAccount';
    const wanted = NONE.includes(file.operation) ? null : closing ? input.accountId : ctx.accountId;
    expect(wanted).toBeDefined();
    expect(accountOf(request)).toBe(wanted);

    if (new URL(request.url).hostname === 'www.linkedin.com') {
      for (const changed of seconds(request)) expect(accountOf(changed)).toBeNull();
      return;
    }
    for (const changed of seconds(request)) {
      if (wanted === null) expect(accountOf(changed)).toBe(OTHER);
      else expect(() => accountOf(changed), changed.url).toThrow(TypeError);
    }
    // The path against the query and the body, wherever the fixture itself names its account.
    const moved = { ...request, url: `${API}adAccounts/${OTHER}${new URL(request.url).search}` };
    const own = `urn:li:sponsoredAccount:${wanted ?? '1'}`;
    expect(() => accountOf(plus(moved, `account=${own}`))).toThrow(TypeError);
    const body = JSON.stringify({ ...jsonOf(request), more: { account: own } });
    expect(() => accountOf({ ...moved, body })).toThrow(TypeError);
  });
});

describe('a request', () => {
  const request = (path: string, body?: string | Uint8Array): WireRequest => ({
    ...{ method: 'POST', url: `${API}${path}`, headers: {}, secrets: [] },
    ...(body === undefined ? {} : { body }),
  });
  const page = 'urn:li:organization:2414183';
  const deep = `${'['.repeat(100_000)}{"account":"${URN}"}${']'.repeat(100_000)}`;

  it.each<[string, WireRequest, string | null]>([
    [
      'the figures',
      request(`adAnalytics?q=analytics&accounts=List(${CODED})&fields=clicks`),
      OTHER,
    ],
    ['the forms', request(`leadForms?q=owner&owner=(sponsoredAccount:${CODED})&count=100`), OTHER],
    ['the rules', request(`conversions?q=account&account=${CODED}`), OTHER],
    ['a fully encoded list', request(`adAnalytics?accounts=List%28${CODED}%29`), OTHER],
    ['a bare number', request(`x?account=${OTHER}`, `{"account":${OTHER}}`), OTHER],
    ['one id twice', request(`adAccounts/${OTHER}?accounts=List(${URN},${CODED})`), OTHER],
    ['a URN in the path', request(`adAccounts/${CODED}/creatives`), OTHER],
    ['an encoded path', request(`ad%41ccounts//${OTHER}`), OTHER],
    ['a path in another case', request(`AdAccounts/${OTHER}`), OTHER],
    [
      'a host with a dot at its end',
      { ...request(''), url: `https://api.linkedin.com./rest/adAccounts/${OTHER}` },
      OTHER,
    ],
    ['a new form', request('leadForms', `{"owner":{"sponsoredAccount":"${URN}"}}`), OTHER],
    [
      'an image',
      request('images', `{"x":{"owner":"${page}","y":{"associatedAccount":"${URN}"}}}`),
      OTHER,
    ],
    [
      'an organization alone',
      request(`x?owner=(organization:${page})`, `{"owner":"${page}"}`),
      null,
    ],
    [
      'an account in a name',
      request('adAccounts', `{"name":"${URN}","reference":"${page}"}`),
      null,
    ],
    ['no account', request('adAccounts?q=account', '{"account":null}'), null],
    ['a body that is not JSON', request(`adAccounts/${OTHER}`, `{"account":"1"`), OTHER],
    ['a body in bytes', request('x', new TextEncoder().encode(`{"account":"${URN}"}`)), OTHER],
    ['a very deep body', request('x', deep), OTHER],
    ['another path', request('x/adAccounts/1'), null],
    ['another host', { ...request(''), url: `https://example.com/rest/adAccounts/${OTHER}` }, null],
    [
      'a host as a user',
      { ...request(''), url: 'https://api.linkedin.com@x.org/rest/adAccounts/9' },
      null,
    ],
  ])('%s', (_, given, account) => {
    expect(accountOf(given)).toBe(account);
  });

  it.each<[string, WireRequest]>([
    ['two in a list', request(`x?accounts=List(${CODED},urn%3Ali%3AsponsoredAccount%3A1)`)],
    ['a member twice', request(`x?account=${CODED}&account=urn:li:sponsoredAccount:1`)],
    ['two in the body', request('x', `[{"account":"${URN}"},{"owner":{"a":["1"]}}]`)],
    ['dots in the path', request(`adAccounts/1/../${OTHER}?account=1`)],
    ['two in one segment', request(`adAccounts/1%2C${OTHER}`)],
    ['a deep second one', request('adAccounts/1', deep)],
    ['a URN without its number', request('x?account=urn:li:sponsoredAccount:')],
    ['a URN with more', request('x?account=urn:li:sponsoredAccount:1x')],
    ['a URN in another case', request('x?account=urn:li:sponsoredaccount:1')],
    ['a URN encoded twice', request(`x?account=${encodeURIComponent(CODED)}`)],
    ['a broken code', request('x', '{"account":"%zz"}')],
    ['a rounded number', request('x', '{"account":9007199254740993}')],
    ['another URN in the path', request(`adAccounts/${encodeURIComponent(page)}?account=1`)],
    ['only signs in the path', request('adAccounts/()')],
    ['an encoded slash before the account', request(`adAccounts%2F${OTHER}`)],
    ['an encoded slash after it', request(`adAccounts/${OTHER}%2Fcreatives`)],
    ['a word', request(`adAccounts/${OTHER}`, '{"account":"mine"}')],
  ])('is refused with %s', (_, given) => {
    expect(() => accountOf(given)).toThrow(TypeError);
  });
});
