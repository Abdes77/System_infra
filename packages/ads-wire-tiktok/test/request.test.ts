import { describe, expect, it } from 'vitest';
import { get, type Json, post } from '../src/request.ts';
import type { WireRequest } from '../src/wire.ts';
import { expectRefusal } from './refusal.ts';

const TOKEN = '{{secret:oauthAccessToken}}';
const BASE = 'https://business-api.tiktok.com/open_api/v1.3';
/** What the gate fills in a URL or header (packages/egress/src/request.ts). */
const GATE = /\{\{secret:([^{}]*)\}\}/;

describe('get', () => {
  it('gives the whole request', () => {
    expect(get('/campaign/get/', { advertiser_id: '7000000000000000001', page: 2 })).toEqual({
      method: 'GET',
      url: `${BASE}/campaign/get/?advertiser_id=7000000000000000001&page=2`,
      headers: { 'Access-Token': TOKEN },
      secrets: ['oauthAccessToken'],
    });
  });

  it('writes objects and arrays as JSON text and encodes every value', () => {
    const filtering = { campaign_ids: ['7000000000000000001'], name: 'a&b=c d#\u00e5+%' };
    const { url } = get('/ad/get/', { filtering, fields: ['a', 'b'], text: 'x&y=1', on: true });
    const query = new URL(url).searchParams;
    expect([...query.keys()]).toEqual(['filtering', 'fields', 'text', 'on']);
    expect(JSON.parse(query.get('filtering') as string)).toEqual(filtering);
    expect(query.get('fields')).toBe('["a","b"]');
    expect(query.get('text')).toBe('x&y=1');
    expect(query.get('on')).toBe('true');
  });

  it('leaves out what is undefined, and the question mark with it', () => {
    expect(get('/bc/get/', { page: undefined }).url).toBe(`${BASE}/bc/get/`);
    expect(get('/bc/get/', { a: undefined, b: '' }).url).toBe(`${BASE}/bc/get/?b=`);
  });

  it('refuses null, which has no form in a query', () => {
    expectRefusal(() => get('/bc/get/', { page: null as never }), 'not_supported', 'page');
  });
});

describe('post', () => {
  it('gives the whole request', () => {
    const body = { advertiser_id: '7000000000000000001', budget: 25.5, name: undefined, x: null };
    expect(post('/campaign/create/', body)).toEqual({
      method: 'POST',
      url: `${BASE}/campaign/create/`,
      headers: { 'Content-Type': 'application/json', 'Access-Token': TOKEN },
      secrets: ['oauthAccessToken'],
      body: '{"advertiser_id":"7000000000000000001","budget":25.5,"x":null}',
    });
  });

  it('takes 262,144 bytes of UTF-8 and refuses one more', () => {
    // {"t":""} is 8 bytes; the letter takes two.
    const letters = (262_144 - 8) / 2;
    const fits = post('/file/name/check/', { t: '\u00e5'.repeat(letters) });
    expect(new TextEncoder().encode(fits.body as string)).toHaveLength(262_144);
    expectRefusal(
      () => post('/file/name/check/', { t: `${'\u00e5'.repeat(letters)}a` }),
      'body_too_large',
      'body',
    );
  });
});

describe('both', () => {
  it('take extra headers and a limit for the answer', () => {
    const options = { headers: { 'x-lead-region': 'eu' }, maxResponseBytes: 8_388_608 };
    for (const request of [get('/page/lead/', {}, options), post('/page/lead/', {}, options)]) {
      expect(request.headers).toMatchObject({ 'x-lead-region': 'eu', 'Access-Token': TOKEN });
      expect(request.maxResponseBytes).toBe(8_388_608);
    }
  });

  it('refuse a limit the gate does not take', () => {
    for (const maxResponseBytes of [0, -1, 1.5, Number.NaN, 8_388_609]) {
      expectRefusal(
        () => get('/page/lead/', {}, { maxResponseBytes }),
        'not_supported',
        'maxResponseBytes',
      );
    }
  });

  it('refuse a header that replaces their own, in any spelling, or is no header', () => {
    for (const name of ['Access-Token', 'access-token', 'CONTENT-TYPE']) {
      expectRefusal(() => get('/bc/get/', {}, { headers: { [name]: 'x' } }), 'not_supported', name);
    }
    expectRefusal(
      () => get('/bc/get/', {}, { headers: { 'a b': 'x' } }),
      'not_supported',
      'headers',
    );
    for (const value of ['a\r\nb: c', '\u00e5']) {
      expectRefusal(
        () => get('/bc/get/', {}, { headers: { 'x-a': value } }),
        'not_supported',
        'x-a',
      );
    }
  });

  it('refuse a path of another form', () => {
    const paths = [
      '/bc/get',
      'bc/get/',
      '//x.example.com/',
      '/a/../b/',
      '/a/?b=c/',
      '/',
      `/${TOKEN}/`,
    ];
    for (const path of paths) {
      expectRefusal(() => get(path, {}), 'not_supported', 'path');
      expectRefusal(() => post(path, {}), 'not_supported', 'path');
    }
  });

  it.each<[string, unknown]>([
    ['an id as a number', Number('7000000000000000001')],
    ['not a number', Number.NaN],
    ['infinity', Number.POSITIVE_INFINITY],
    ['a big whole number', 5n],
    ['a function', () => 1],
    ['a date', new Date(0)],
    ['bytes', new Uint8Array(2)],
    ['a hole in a list', [undefined]],
  ])('refuse %s, which JSON would change or drop', (_name, value) => {
    for (const x of [value, [value], { a: value }]) {
      expectRefusal(() => get('/bc/get/', { x: x as string }), 'not_supported', 'x');
      expectRefusal(() => post('/bc/get/', { x: x as Json }), 'not_supported', 'x');
    }
  });

  it('refuse half a character', () => {
    for (const x of ['a\ud83d', ['\ude00']]) {
      expectRefusal(() => get('/bc/get/', { x }), 'text_not_supported', 'x');
      expectRefusal(() => post('/bc/get/', { x }), 'text_not_supported', 'x');
    }
    expect(post('/bc/get/', { x: '\u{1F600}' }).body).toBe('{"x":"\u{1F600}"}');
  });
});

describe('no credential through an input', () => {
  const spellings = [
    TOKEN,
    `Summer sale ${TOKEN} now`,
    '{{secret:appSecretProof}}',
    '{{secret:}}',
    '{{secret:oauthAccessToken',
    '{{ secret : oauthAccessToken }}',
    '{{SECRET:oauthAccessToken}}',
    `{{{${TOKEN}}}}`,
  ];

  it.each(spellings)('refuses %s wherever it stands, and does not repeat it', (text) => {
    const places: Json[] = [text, [text], { a: text }, { a: [{ b: text }] }, { [text]: 'a' }];
    for (const x of places) {
      expectRefusal(() => get('/bc/get/', { x } as never), 'not_supported', 'x');
      expectRefusal(() => post('/bc/get/', { x }), 'not_supported', 'x');
    }
    expectRefusal(() => get('/bc/get/', { [text]: 'a' }), 'not_supported', 'query');
    expectRefusal(() => post('/bc/get/', { [text]: 'a' }), 'not_supported', 'body');
    expectRefusal(() => get('/bc/get/', {}, { headers: { 'x-a': text } }), 'not_supported', 'x-a');
    expectRefusal(
      () => get('/bc/get/', {}, { headers: { [text]: 'a' } }),
      'not_supported',
      'headers',
    );
  });

  it('leaves the placeholder in one header only, whatever the input', () => {
    const input = {
      text: '{{name}} secret:oauthAccessToken }} {{',
      encoded: '%7B%7Bsecret%3AoauthAccessToken%7D%7D',
      parts: ['{{', 'secret:', 'oauthAccessToken', '}}'],
      nested: { '{': { '{secret': ':oauthAccessToken}}' } },
    };
    const requests: WireRequest[] = [get('/bc/get/', input), post('/bc/get/', input)];
    for (const { url, headers, body = '', secrets } of requests) {
      expect(url).not.toMatch(GATE);
      expect(decodeURIComponent(url)).not.toMatch(GATE);
      expect(body).not.toMatch(GATE);
      const filled = Object.entries(headers).filter(([, value]) => GATE.test(value));
      expect(filled).toEqual([['Access-Token', TOKEN]]);
      expect(secrets).toEqual(['oauthAccessToken']);
    }
  });
});
