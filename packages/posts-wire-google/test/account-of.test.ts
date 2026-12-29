// @vitest-environment node
// `accountOf`: whose place a request names. What it lets through the server compares with the channel,
// so a form too many is a hole.
import type { WireRequest } from '@erp/posts';
import { NO_ACCOUNT_FACTS } from '@erp/posts';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { planOf } from '../../posts/test/walk/run.ts';
import { accountOf } from '../src/account-of.ts';
import { accounts, facts } from '../src/accounts.ts';
import { publish } from '../src/post.ts';

const POSTS = 'https://mybusiness.googleapis.com/v4/accounts/A1/locations/L_2-x/localPosts';
const PLACE = 'https://mybusinessbusinessinformation.googleapis.com/v1/locations/L_2-x';
const HERE = 'locations/L_2-x';
const ask = (method: string, url: string, more: Partial<WireRequest> = {}): WireRequest => ({
  method: method as WireRequest['method'],
  url,
  headers: {},
  secrets: ['oauthAccessToken'],
  ...more,
});
const of = (method: string, url: string, more: Partial<WireRequest> = {}) =>
  accountOf(ask(method, url, more));

const QUERIES = [
  '',
  '?pageSize=20',
  '?pageSize=20&pageToken=a%2Fb&readMask=name%2Ctitle&updateMask=summary',
  '?pageToken=',
];

describe('the table', () => {
  it.each(['GET', 'POST'])('%s of the posts of a place', (method) => {
    for (const q of QUERIES) expect(of(method, `${POSTS}${q}`)).toBe(HERE);
  });

  it.each(['GET', 'PATCH', 'DELETE'])('%s of one post', (method) => {
    for (const q of QUERIES) expect(of(method, `${POSTS}/P3${q}`)).toBe(HERE);
  });

  it('GET of the place itself', () => {
    for (const q of QUERIES) expect(of('GET', `${PLACE}${q}`)).toBe(HERE);
  });

  it('GET of the two addresses of the list of places names none', () => {
    const first = accounts(null);
    const places = accounts('{"open":["accounts/5"],"places":"t","accounts":null}');
    expect(accountOf(first)).toBeNull();
    expect(accountOf(places)).toBeNull();
    expect(accountOf(accounts('{"open":[],"places":null,"accounts":"t"}'))).toBeNull();
  });

  it('finds the place in every request this package writes so far', () => {
    const account = {
      externalId: 'locations/41',
      parentExternalId: 'accounts/42',
      facts: NO_ACCOUNT_FACTS,
    };
    expect(accountOf(facts(account))).toBe('locations/41');
    expect(accountOf(publish(planOf('locations/41', { account })))).toBe('locations/41');
  });
});

describe('close to it', () => {
  it.each(['PATCH', 'DELETE', 'PUT', 'POST'])('%s of the profile itself is nobody', (method) => {
    expect(of(method, PLACE)).toBeNull();
  });

  it.each(['PATCH', 'DELETE', 'PUT'])('%s of the posts of a place is nobody', (method) => {
    expect(of(method, POSTS)).toBeNull();
  });

  it.each(['POST', 'PUT', 'get'])('%s of one post is nobody', (method) => {
    expect(of(method, `${POSTS}/P3`)).toBeNull();
  });

  it.each([
    ['another host', POSTS.replace('mybusiness.', 'mybusiness.evil.')],
    ['a longer host', POSTS.replace('.com/', '.com.evil.test/')],
    ['a host with another sign for the dot', POSTS.replace('mybusiness.g', 'mybusinessxg')],
    [
      'the host of places for posts',
      POSTS.replace('mybusiness.', 'mybusinessbusinessinformation.'),
    ],
    ['the host of posts for a place', PLACE.replace('mybusinessbusinessinformation', 'mybusiness')],
    ['http', POSTS.replace('https', 'http')],
    ['another version', POSTS.replace('/v4/', '/v1/')],
    ['a port', POSTS.replace('.com/', '.com:443/')],
    ['user info', POSTS.replace('https://', 'https://x@')],
    ['an encoded slash', POSTS.replace('A1/', 'A1%2F')],
    ['dots', `${POSTS}/..`],
    ['a further segment', `${POSTS}/P3/media`],
    ['a segment behind the place', `${PLACE}/localPosts`],
    ['a trailing slash', `${POSTS}/`],
    ['a trailing slash of the place', `${PLACE}/`],
    ['a colon word', `${PLACE}:clearLocationAttributes`],
    ['all places', PLACE.replace(HERE, 'locations/-')],
    ['a blank behind it', `${POSTS} `],
    ['a new line behind it', `${POSTS}\n`],
    ['a blank before it', ` ${POSTS}`],
    ['a fragment', `${POSTS}#x`],
    ['an unknown member of the query', `${POSTS}?alt=media`],
    ['a second member of one name', `${POSTS}?pageSize=1&pageSize=2`],
    ['a second member of one name at a place', `${PLACE}?readMask=a&readMask=b`],
    ['an empty query', `${POSTS}?`],
    ['a trailing &', `${POSTS}?pageSize=1&`],
    ['a second question mark', `${POSTS}?pageSize=1?x`],
    ['a member without =', `${POSTS}?pageSize`],
    ['a raw slash in the query', `${POSTS}?pageToken=a/b`],
    ['another address', 'https://example.com/v4/accounts/1/locations/2/localPosts'],
  ])('%s is nobody', (_name, url) => {
    for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) expect(of(method, url)).toBeNull();
  });

  it('an upload address is nobody, also with an account', () => {
    expect(of('POST', POSTS, { uploadOf: 'file' })).toBeNull();
    expect(of('POST', POSTS, { uploadOf: 'file', account: 'locations/9' })).toBeNull();
  });

  it('an address that is no text is nobody', () => {
    expect(of('GET', undefined as unknown as string)).toBeNull();
  });
});

describe('`account` beside the address', () => {
  it('may name the same place', () => {
    expect(of('POST', POSTS, { account: HERE })).toBe(HERE);
  });

  it('may not name another one', () => {
    expect(() => of('POST', POSTS, { account: 'locations/9' })).toThrowError(
      new TypeError('the request names two places'),
    );
    expect(() => of('GET', PLACE, { account: '' })).toThrowError(TypeError);
  });

  it('never answers where the address names none', () => {
    expect(accountOf({ ...accounts(null), account: HERE })).toBeNull();
    expect(of('DELETE', PLACE, { account: HERE })).toBeNull();
  });
});

describe('2,000 generated addresses', () => {
  const part = fc.constantFrom(
    'https://',
    'http://',
    'mybusiness.googleapis.com',
    'mybusinessbusinessinformation.googleapis.com',
    '/v4',
    '/v1',
    '/accounts/a',
    '/locations/b',
    '/locations/c',
    '/localPosts',
    '/p',
    '/',
    '/..',
    '%2F',
    '?',
    '&',
    'pageSize=1',
    'readMask=/locations/d',
    '#',
    '@',
  );
  /** A right address with up to two further parts anywhere in it. */
  const nearly = fc
    .record({
      base: fc.constantFrom(POSTS, `${POSTS}/P3`, PLACE),
      extra: fc.array(fc.tuple(fc.nat(120), part), { maxLength: 2 }),
    })
    .map(({ base, extra }) =>
      extra.reduce<string>((url, [at, piece]) => url.slice(0, at) + piece + url.slice(at), base),
    );
  const loose = fc.array(part, { maxLength: 9 }).map((parts) => parts.join(''));

  it('never give a place that is not in the path of the address', async () => {
    let named = 0;
    const addresses = fc.oneof(nearly, loose);
    const methods = fc.constantFrom('GET', 'POST', 'PATCH', 'DELETE');
    const inThePath = (url: string, method: string): void => {
      const place = of(method, url);
      if (place === null) return;
      named += 1;
      const segments = url.split('?')[0]?.split('/') ?? [];
      const at = segments.indexOf('locations');
      expect(`locations/${segments[at + 1]}`).toBe(place);
      expect(segments.lastIndexOf('locations')).toBe(at);
      expect(url.startsWith('https://mybusiness')).toBe(true);
    };
    const options = { seed: 12_03, numRuns: 2000 };
    await fc.assert(fc.property(addresses, methods, inThePath), options);
    expect(named).toBeGreaterThan(100);
  });
});

describe('what the address could also be read as is nobody', () => {
  const before = (part: string) => POSTS.replace('accounts/A1', part);
  it.each([
    ['the host in another case', POSTS.replace('mybusiness', 'MyBusiness')],
    ['accounts in another case', POSTS.replace('/accounts/', '/Accounts/')],
    ['locations in another case', POSTS.replace('/locations/', '/Locations/')],
    ['localPosts in another case', POSTS.replace('localPosts', 'localposts')],
    ['all accounts before a good place', before('accounts/-')],
    ['two dots before a good place', before('accounts/..')],
    ['an encoded slash before a good place', before('accounts/x%2Fy')],
    ['all places', POSTS.replace(HERE, 'locations/-')],
    ['lower-case hex in the query', `${POSTS}?pageToken=a%2fb`],
    ['a plus in the query', `${POSTS}?pageToken=a+b`],
  ])('%s', (_name, url) => {
    for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) expect(of(method, url)).toBeNull();
  });
});
