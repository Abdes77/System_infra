// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { bareNumber } from '../src/json.ts';
import { actPath, digits, getRequest, postRequest, type Query } from '../src/request.ts';
import type { WireRequest } from '../src/wire.ts';
import { fixtureFiles } from './fixture-files.ts';

const BASE = 'https://graph.facebook.com/v27.0';
const PROOF = 'appsecret_proof={{secret:appSecretProof}}';
const placeholders = (request: WireRequest) =>
  [request.url, ...Object.values(request.headers)].flatMap((text) =>
    [...text.matchAll(/\{\{secret:([^{}]*)\}\}/g)].map((m) => m[1]),
  );

const NASTY = [
  'a&access_token=x',
  'a#b',
  'a/../b?c=d',
  '{{secret:x}}',
  '{{secret:oauthAccessToken}}',
  'line\r\nbreak\t\0',
  'São Paulo 東京 שלום 😀',
  '100%25 + 1',
  "it's (*)!~",
];

describe('requests', () => {
  it('request-secrets: both placeholders stand plainly and secrets names exactly them', () => {
    const get = getRequest('/me/adaccounts', { limit: 100 });
    expect(get).toEqual({
      method: 'GET',
      url: `${BASE}/me/adaccounts?limit=100&${PROOF}`,
      headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
      secrets: ['oauthAccessToken', 'appSecretProof'],
    });
    const post = postRequest(`${actPath('1001')}/ads`, {}, { name: 'A' }, { maxRequestBytes: 9 });
    expect(post).toEqual({
      method: 'POST',
      url: `${BASE}/act_1001/ads?${PROOF}`,
      headers: { ...get.headers, 'content-type': 'application/json' },
      body: '{"name":"A"}',
      secrets: ['oauthAccessToken', 'appSecretProof'],
      maxRequestBytes: 9,
    });
    expect(getRequest('/search', {}, { maxResponseBytes: 7 }).maxResponseBytes).toBe(7);
  });

  it('request-secrets: no input adds, removes or doubles a placeholder', () => {
    for (const text of NASTY) {
      const requests = [
        getRequest('/search', { q: text, filtering: [{ value: text }] }),
        postRequest('/3001/leadgen_forms', { q: text }, { name: text, [text]: text }),
      ];
      for (const request of requests) {
        expect(placeholders(request).sort()).toEqual([...request.secrets].sort());
        expect(request.url.split('?')[1]?.split('&')).toContain(PROOF);
      }
    }
  });

  it.each(['access_token', 'appsecret_proof'])(
    'request-secrets: %s is refused as a member of query and body, at any depth',
    (name) => {
      expect(() => getRequest('/search', { [name]: 'x' })).toThrow(TypeError);
      expect(() => postRequest('/1', {}, { [name]: 'x' })).toThrow(TypeError);
      expect(() => postRequest('/1', {}, { a: [{ [name]: { b: 1 } }] })).toThrow(TypeError);
      expect(() => getRequest('/search', { filtering: [{ [name]: 'x' }] })).toThrow(TypeError);
      // As a person's words in a text it harms nothing.
      const words = `"${name}": "x", ${name}`;
      expect(postRequest('/1', {}, { message: words }).body).toBe(
        JSON.stringify({ message: words }),
      );
    },
  );

  it('request-secrets: no request asks for a token, as text, as a list or inside brackets', () => {
    for (const fields of ['id,access_token', 'accounts{id,access_token}', ['id', 'access_token']]) {
      expect(() => getRequest('/me/accounts', { fields })).toThrow(TypeError);
      expect(() => postRequest('/1', { fields }, {})).toThrow(TypeError);
    }
    expect(getRequest('/search', { q: 'access_token' }).url).toContain('q=access_token&');
  });

  it('request-encoding: every text stays inside its own part of the query', () => {
    for (const text of NASTY) {
      const { url } = getRequest('/search', { type: 'adinterest', q: text, limit: 25 });
      expect(url).toMatch(/^[\x21-\x7e]+$/);
      expect(url).not.toContain('#');
      const read = new URL(url);
      expect(read.pathname).toBe('/v27.0/search');
      expect([...read.searchParams]).toEqual([
        ['type', 'adinterest'],
        ['q', text],
        ['limit', '25'],
        ['appsecret_proof', '{{secret:appSecretProof}}'],
      ]);
    }
  });

  it('request-encoding: lists and objects go as JSON, null and undefined are left out', () => {
    const { url } = getRequest('/search', {
      location_types: ['city', 'a&b'],
      time_range: { since: '2026-12-01' },
      after: null,
      country_code: undefined,
    });
    expect([...new URL(url).searchParams].slice(0, -1)).toEqual([
      ['location_types', '["city","a&b"]'],
      ['time_range', '{"since":"2026-12-01"}'],
    ]);
  });

  it('request-encoding: half a character does not break the address', () => {
    expect(getRequest('/search', { q: 'a\ud83d' }).url).toContain('q=a%EF%BF%BD&');
  });

  it.each(['', '12a', 'act_1', '1/2', '1?x=1', ' 1', '1\n', '-1', '1.0', '٣', '{{secret:x}}'])(
    'request-encoding: the id %j throws',
    (id) => {
      expect(() => digits(id)).toThrow(TypeError);
      expect(() => actPath(id)).toThrow(TypeError);
    },
  );

  it('request-encoding: an id that is a number throws, digits come back unchanged', () => {
    expect(() => digits(1001 as never)).toThrow(TypeError);
    expect(digits('12345678901234567')).toBe('12345678901234567');
    expect(actPath('1001')).toBe('/act_1001');
  });

  it.each([
    '',
    '/',
    'me',
    '//evil.example',
    '/a/../b',
    '/1?x=1',
    '/1#',
    '/%2e',
    '/1/',
    '/{{secret:x}}',
  ])('request-encoding: the path %j throws', (path) => {
    expect(() => getRequest(path, {})).toThrow(TypeError);
    expect(() => postRequest(path, {}, {})).toThrow(TypeError);
  });

  it('request-encoding: a query name with other characters and a broken number throw', () => {
    expect(() => getRequest('/1', { 'a&b': 'x' })).toThrow(TypeError);
    for (const n of [NaN, 1.5, 2 ** 53]) {
      expect(() => getRequest('/1', { limit: n })).toThrow(TypeError);
    }
  });

  it('request-repeat-key: the header is there with a good key and absent without one', () => {
    const name = 'x-client-idempotent-key';
    for (const repeatKey of ['a', 'Az09_-', 'x'.repeat(128)]) {
      expect(postRequest('/1', {}, {}, { repeatKey }).headers[name]).toBe(repeatKey);
    }
    expect(Object.keys(postRequest('/1', {}, {}).headers)).toEqual([
      'authorization',
      'content-type',
    ]);
  });

  it.each([
    ...['', 'a b', 'a.b', 'a\n', 'é', 'a:b', '{{secret:oauthAccessToken}}', 'x'.repeat(129)],
    undefined,
    null,
    12,
  ])('request-repeat-key: %j throws', (repeatKey) => {
    expect(() => postRequest('/1', {}, {}, { repeatKey: repeatKey as never })).toThrow(TypeError);
  });

  // The address and the text of a body are taken apart and written again by the two functions.
  const built = fixtureFiles<{ request: Omit<WireRequest, 'body'> & { body?: object } }>('build');
  it.each(built)('request-secrets: %s is written as its fixture says', (_file, { request }) => {
    const url = new URL(request.url);
    const query = Object.fromEntries(url.searchParams);
    delete query.appsecret_proof;
    const path = url.pathname.slice('/v27.0'.length);
    const { maxRequestBytes, maxResponseBytes } = request;
    const sizes = {
      ...(maxRequestBytes === undefined ? {} : { maxRequestBytes }),
      ...(maxResponseBytes === undefined ? {} : { maxResponseBytes }),
    };
    const { body, ...rest } = request;
    if (body === undefined) {
      expect(getRequest(path, query as Query, sizes)).toEqual(rest);
      return;
    }
    const numbers = JSON.parse(JSON.stringify(body), (_key, value) =>
      typeof value?.$int === 'string' ? bareNumber(value.$int) : value,
    );
    const repeatKey = request.headers['x-client-idempotent-key'];
    const key = repeatKey === undefined ? {} : { repeatKey };
    const made = postRequest(path, query as Query, numbers, { ...sizes, ...key });
    expect({ ...made, body: undefined }).toEqual({ ...rest, body: undefined });
    expect(made.body).toBe(JSON.stringify(body).replace(/\{"\$int":"(\d+)"\}/g, '$1'));
    expect(made.body).not.toContain('access_token');
  });
});
