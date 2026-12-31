// @vitest-environment node
// The JSON of Google, its times, days, names and page tokens: `src/json.ts`, `src/time.ts`, `src/read.ts`.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PLACES_HOST, POSTS_HOST } from '../src/constants.ts';
import { hasHalfCharacter, readJson, wellFormed } from '../src/json.ts';
import {
  accountName,
  at,
  isId,
  pageToken,
  placeName,
  postName,
  textOf,
  webAddress,
} from '../src/read.ts';
import { get } from '../src/request.ts';
import { dayOf, googleInstant, instantOf, isOver, msOf } from '../src/time.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const read = (text: string) => readJson(bytes(text));

describe('readJson', () => {
  it('reads JSON, null among it', () => {
    expect(read('{"a":[1,"x",true,null,1.5]}')).toEqual({ a: [1, 'x', true, null, 1.5] });
    expect(read('null')).toBeNull();
  });

  it('keeps every digit of a whole number beyond the safe ones', () => {
    expect(read('{"id":17841400000000001,"n":[12345678901234567890,-9007199254740993]}')).toEqual({
      id: '17841400000000001',
      n: ['12345678901234567890', '-9007199254740993'],
    });
    expect(read('[9007199254740991,9007199254740992]')).toEqual([
      9007199254740991,
      '9007199254740992',
    ]);
  });

  it.each([
    ['nothing', ''],
    ['half a body', '{"id":"1'],
    ['a page of HTML', '<html></html>'],
    ['two values', '{} {}'],
    ['a nesting without an end', '['.repeat(100_000)],
  ])('is undefined for %s', (_name, text) => {
    expect(read(text)).toBeUndefined();
  });

  it('never throws on 100,000 whole nestings', () => {
    expect(() => read('['.repeat(100_000) + ']'.repeat(100_000))).not.toThrow();
  });

  it('is undefined for bytes that are no UTF-8', () => {
    expect(readJson(Uint8Array.of(0x22, 0xff, 0x22))).toBeUndefined();
    expect(readJson(bytes('"\u{1f600}"').slice(0, 3))).toBeUndefined();
  });

  it('a member named __proto__ changes no object', () => {
    const json = read('{"__proto__":{"id":"1"}}');
    expect(at(json, 'id')).toBeUndefined();
    expect(at(json, '__proto__', 'id')).toBe('1');
  });
});

describe('half a character', () => {
  it('is found and replaced; a whole one stays', () => {
    expect(hasHalfCharacter('a\ud83d')).toBe(true);
    expect(hasHalfCharacter('\u{1f600}')).toBe(false);
    expect(wellFormed('a\ud83db \ude00 \u{1f600}')).toBe('a\ufffdb \ufffd \u{1f600}');
  });
});

describe('msOf and instantOf', () => {
  it('go back and forth', () => {
    expect(msOf('1970-01-01T00:00:01Z')).toBe(1000);
    expect(msOf('2026-12-24T18:31:28.250Z')).toBe(Date.UTC(2026, 11, 24, 18, 31, 28, 250));
    expect(instantOf(msOf('2026-12-24T18:31:28Z'))).toBe('2026-12-24T18:31:28.000Z');
  });

  it.each([
    '',
    '2026-12-24',
    '2026-02-30T00:00:00Z',
    '2026-12-24T24:00:00Z',
    '2026-12-24T18:31:28',
  ])('msOf refuses "%s" without repeating it', (text) => {
    expect(() => msOf(text)).toThrow(new TypeError('not a UTC instant'));
  });

  it.each([
    ['NaN', Number.NaN],
    ['infinity', Number.POSITIVE_INFINITY],
    ['a time after 9999', 253_402_300_800_000],
    ['null', null],
    ['a text', '2026-12-24T18:31:28Z'],
    ['a text of a number', '5'],
    ['nothing', undefined],
    ['an object', { valueOf: (): number => 1 }],
  ])('instantOf refuses %s with fixed words', (_name, ms) => {
    expect(() => instantOf(ms as number)).toThrow(
      new TypeError('not an instant in the years 0000 to 9999'),
    );
  });
});

describe('googleInstant', () => {
  it.each([
    ['2026-12-24T18:31:28Z', '2026-12-24T18:31:28.000Z'],
    ['2026-12-24T18:31:28.123Z', '2026-12-24T18:31:28.123Z'],
    ['2026-12-24T18:31:28.123456Z', '2026-12-24T18:31:28.123Z'],
    ['2026-12-24T18:31:28.999999999Z', '2026-12-24T18:31:28.999Z'],
    ['2026-12-24T18:31:28.5Z', '2026-12-24T18:31:28.500Z'],
    ['2026-12-24T18:31:28+01:00', '2026-12-24T17:31:28.000Z'],
    ['2026-12-24T18:31:28.25-08:30', '2026-12-25T03:01:28.250Z'],
  ])('reads %s', (value, instant) => {
    expect(googleInstant(value)).toBe(instant);
  });

  it.each([
    ['nothing', ''],
    ['null', null],
    ['a number', 1_798_137_088],
    ['no distance from UTC', '2026-12-24T18:31:28'],
    ['a distance without a colon', '2026-12-24T18:31:28+0100'],
    ['a distance that does not exist', '2026-12-24T18:31:28+24:00'],
    ['a point without digits', '2026-12-24T18:31:28.Z'],
    ['ten digits of a second', '2026-12-24T18:31:28.1234567890Z'],
    ['a day', '2026-12-24'],
    ['a day that does not exist', '2026-02-30T18:31:28Z'],
    ['an hour that does not exist', '2026-12-24T24:00:00Z'],
    ['words behind it', '2026-12-24T18:31:28Z x'],
    ['a line break behind it', '2026-12-24T18:31:28Z\n'],
    ['a time before the year 0000', '0000-01-01T00:00:00+01:00'],
    ['a time after the year 9999', '9999-12-31T23:59:59-01:00'],
  ])('is null for %s', (_name, value) => {
    expect(googleInstant(value)).toBeNull();
  });
});

describe('dayOf', () => {
  it('gives the parts of a real day', () => {
    expect(dayOf('2026-12-24')).toStrictEqual({ year: 2026, month: 12, day: 24 });
    expect(dayOf('2028-02-29')).toStrictEqual({ year: 2028, month: 2, day: 29 });
  });

  it.each([
    '',
    '2026-02-29',
    '2026-13-01',
    '2026-12-00',
    '2026-1-1',
    '24-12-2026',
    '2026-12-24T00:00:00Z',
    '2026-12-24\n',
    undefined as unknown as string,
  ])('refuses %j without repeating it', (text) => {
    expect(() => dayOf(text)).toThrow(new TypeError('not a day'));
  });
});

describe('isOver', () => {
  it('a day has ended everywhere at 12:00 UTC of the day after it', () => {
    expect(isOver('2026-12-24', '2026-12-25T11:59:59Z')).toBe(false);
    expect(isOver('2026-12-24', '2026-12-25T11:59:59.999Z')).toBe(false);
    expect(isOver('2026-12-24', '2026-12-25T12:00:00Z')).toBe(true);
    expect(isOver('2026-12-24', '2026-12-24T23:00:00Z')).toBe(false);
    expect(isOver('2026-12-31', '2027-01-01T12:00:00Z')).toBe(true);
  });

  it('refuses what is no day or no instant', () => {
    expect(() => isOver('2026-02-30', '2026-12-25T12:00:00Z')).toThrow(TypeError);
    expect(() => isOver('2026-12-24', '2026-12-25')).toThrow(TypeError);
  });
});

describe('at', () => {
  it('follows members and places in lists', () => {
    const json = { data: [{ id: '1', from: null }] };
    expect(at(json, 'data', 0, 'id')).toBe('1');
    expect(at(json, 'data', '0', 'id')).toBe('1');
    expect(at(json, 'data', 0, 'from')).toBeNull();
    expect(at(json)).toBe(json);
  });

  it.each([
    ['a missing member', { a: {} }, ['a', 'b']],
    ['a member of null', { a: null }, ['a', 'b']],
    ['a member of a text', { a: 'xyz' }, ['a', 0]],
    ['a place behind the end', { a: [] }, ['a', 0]],
    ['what every object has', {}, ['constructor']],
    ['what every list has', [], ['map']],
    ['nothing at all', undefined, ['a']],
  ])('is undefined for %s', (_name, json, path) => {
    expect(at(json, ...(path as (string | number)[]))).toBeUndefined();
  });
});

describe('textOf', () => {
  it('is the text, with half a character replaced', () => {
    expect(textOf(' a ')).toBe(' a ');
    expect(textOf('a\ud83d')).toBe('a\ufffd');
  });

  it('holds no U+0000, which PostgreSQL refuses in text and in jsonb', () => {
    expect(textOf(read('"a\\u0000b\\u0000"'))).toBe('a\ufffdb\ufffd');
  });

  it.each([['', null, undefined, 1, true, ['a'], {}]])('is null for %j', (...values) => {
    for (const value of values) expect(textOf(value)).toBeNull();
  });
});

describe('webAddress', () => {
  it.each([
    'https://local.google.com/place?id=1&lpsid=2',
    'https://example.com',
    'HTTPS://example.com/a@b?c#d',
  ])('takes %s as it is written', (address) => {
    expect(webAddress(address)).toBe(address);
  });

  it.each([
    ['nothing', ''],
    ['null', null],
    ['a list', ['https://example.com']],
    ['http', 'http://example.com'],
    ['another scheme', 'javascript:alert(1)'],
    ['no slashes', 'https:example.com'],
    ['no host', 'https:///a'],
    ['a user', 'https://user@example.com'],
    ['a user and a password', 'https://user:word@example.com/a'],
    ['an empty user', 'https://@example.com'],
    ['a backslash', 'https://example.com\\@evil.example'],
    ['a blank', 'https://exa mple.com'],
    ['a line break', 'https://example.com\n'],
    ['U+0000', 'https://example.com/\0'],
    ['half a character', 'https://example.com/\ud83d'],
    ['a port that is none', 'https://example.com:x'],
  ])('is null for %s', (_name, value) => {
    expect(webAddress(value)).toBeNull();
  });

  it('takes a host with an umlaut also when asked very often', () => {
    // `URL.canParse` of Node 22 refuses it once the engine has optimised the call.
    const address = 'https://m\u00fcller.example/a';
    let refused = 0;
    for (let n = 0; n < 50_000; n += 1) if (webAddress(address) !== address) refused += 1;
    expect(refused).toBe(0);
  });

  const UNSEEN = [0xad, 0x200b, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2060, 0x2066, 0x2067];
  const MORE = [0x2068, 0x2069, 0xfeff, 0xe0000, 0xe0041, 0xe007f];
  const JOINERS = [0x61c, 0x200c, 0x200d, 0x200e, 0x200f];
  const code = (point: number) => `U+${point.toString(16).toUpperCase()}`;

  it.each([...UNSEEN, ...MORE, ...JOINERS].map((point) => [code(point), point]))(
    'is null for %s alone in the host and in the path',
    (_name, point) => {
      const sign = String.fromCodePoint(point as number);
      expect(webAddress(`https://exa${sign}mple.com/a`)).toBeNull();
      expect(webAddress(`https://example.com/a${sign}b`)).toBeNull();
      expect(webAddress(`https://example.com/a${sign}`)).toBeNull();
    },
  );

  it.each([...UNSEEN, ...MORE].map((point) => [code(point), point]))(
    'is null for %s also beside letters that are no ASCII',
    (_name, point) => {
      expect(
        webAddress(`https://example.com/\u00e9${String.fromCodePoint(point)}\u00e9`),
      ).toBeNull();
    },
  );

  it.each([
    ['a Persian word', 'https://example.com/\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645'],
    ['a joined emoji', 'https://example.com/\u{1f468}\u200d\u{1f469}\u200d\u{1f467}'],
    ['a joiner after a variation selector', 'https://example.com/\u{1f3f3}\ufe0f\u200d\u{1f308}'],
    ['a mark beside a letter on one side', 'https://example.com/\u0645\u200f'],
    ['an Arabic mark', 'https://example.com/\u0645\u061c/a'],
  ])('takes %s', (_name, address) => {
    expect(webAddress(address)).toBe(address);
  });

  it('is null for two joiners or marks beside one another alone', () => {
    expect(webAddress('https://example.com/a\u200c\u200db')).toBeNull();
    expect(webAddress('https://example.com/\u200e\u200f')).toBeNull();
    // A letter beside one of two does not carry the other.
    expect(webAddress('https://example.com/\u00e9\u200c\u200da')).toBeNull();
    expect(webAddress('https://example.com/a\u200c\u200d\u00e9')).toBeNull();
  });

  it('is null for a placeholder, and takes one brace', () => {
    expect(webAddress('https://example.com/{{secret:oauthAccessToken}}')).toBeNull();
    expect(webAddress('https://example.com/a{{')).toBeNull();
    expect(webAddress('https://example.com/a{b}')).toBe('https://example.com/a{b}');
  });

  const ofLength = (n: number) => `https://example.com/${'a'.repeat(n - 20)}`;

  it('takes 2,048 characters and not 2,049', () => {
    expect(webAddress(ofLength(2048))).toHaveLength(2048);
    expect(webAddress(ofLength(2049))).toBeNull();
  });

  it('takes as many as `max` says', () => {
    expect(webAddress(ofLength(8000), 8000)).toHaveLength(8000);
    expect(webAddress(ofLength(8001), 8000)).toBeNull();
    expect(webAddress(ofLength(31), 30)).toBeNull();
  });

  it.each([
    'https://192.168.0.1/a',
    'https://[2001:db8::1]:8443/a',
    'https://shop.example.com:8443/offer',
  ])('takes the port or the address of %s', (address) => {
    expect(webAddress(address)).toBe(address);
  });
});

const BAD_IDS = [
  ['nothing', ''],
  ['two dots', '..'],
  ['an encoded slash', 'a%2Fb'],
  ['a question mark', '1?x=1'],
  ['a hash', '1#x'],
  ['a colon', '1:x'],
  ["Google's sign for all", '-'],
  ['a sign in front', '_1'],
  ['a slash', 'accounts/1/locations/2'],
  ['a dot', '1.2'],
  ['a line break', '1\n'],
  ['a blank', '1 '],
  ['129 signs', 'a'.repeat(129)],
  ['letters of another script', '\u00e9'],
] as const;

describe('ids and names', () => {
  it.each(['1', 'a', 'A-b_9', '9'.repeat(128)])('takes the id %s', (id) => {
    expect(isId(id)).toBe(true);
    expect(accountName(`accounts/${id}`)).toBe(`accounts/${id}`);
    expect(placeName(`locations/${id}`)).toBe(`locations/${id}`);
    expect(postName(`accounts/${id}/locations/${id}/localPosts/${id}`)).toStrictEqual({
      account: `accounts/${id}`,
      place: `locations/${id}`,
      post: id,
    });
  });

  it('keeps the three ids of a post apart', () => {
    expect(postName('accounts/1/locations/2/localPosts/3')).toStrictEqual({
      account: 'accounts/1',
      place: 'locations/2',
      post: '3',
    });
  });

  it.each(BAD_IDS)('refuses %s as an id in every name', (_name, id) => {
    expect(isId(id)).toBe(false);
    expect(accountName(`accounts/${id}`)).toBeNull();
    expect(placeName(`locations/${id}`)).toBeNull();
    expect(postName(`accounts/${id}/locations/2/localPosts/3`)).toBeNull();
    expect(postName(`accounts/1/locations/${id}/localPosts/3`)).toBeNull();
    expect(postName(`accounts/1/locations/2/localPosts/${id}`)).toBeNull();
  });

  it.each([
    null,
    undefined,
    1,
    ['accounts/1'],
    '1',
    'accounts/1/',
    '/accounts/1',
    'x/accounts/1',
    'Accounts/1',
    'accounts/1/locations/2',
  ])('accountName and placeName are null for %j', (value) => {
    expect(accountName(value)).toBeNull();
    expect(placeName(value)).toBeNull();
    expect(postName(value)).toBeNull();
  });

  it.each([
    'x/accounts/1/locations/2/localPosts/3',
    'accounts/1/locations/2/localPosts/3/x',
    'accounts/1/locations/2/localPosts/3\n',
    'accounts/1/locations/2/posts/3',
    'locations/2/localPosts/3',
    ['accounts/1/locations/2/localPosts/3'],
  ])('postName is anchored at both ends: null for %j', (value) => {
    expect(postName(value)).toBeNull();
  });
});

describe('pageToken', () => {
  it('is the token of the next page', () => {
    expect(pageToken('t2', null)).toBe('t2');
    expect(pageToken('t3', 't2')).toBe('t3');
    expect(pageToken('a'.repeat(2048), null)).toHaveLength(2048);
    expect(pageToken('a{b}', null)).toBe('a{b}');
  });

  it.each([undefined, null, ''])('null when there is none: %j', (value) => {
    expect(pageToken(value, null)).toBeNull();
    expect(pageToken(value, 't2')).toBeNull();
  });

  it.each([
    ['a number', 2],
    ['an object', {}],
    ['a list', ['t']],
    ['false', false],
    ['2,049 signs', 'a'.repeat(2049)],
    ['half a character', 't\ud83d'],
    ['a placeholder', '{{secret:oauthAccessToken}}'],
    ['the beginning of one', 't{{'],
    ['the token just asked with', 't2'],
  ])('undefined for %s', (_name, value) => {
    expect(pageToken(value, 't2')).toBeUndefined();
  });
});

describe('pageToken and what can be written', () => {
  it('takes 2,048 letters, and not 1,024 emoji, which are 12,288 characters when written', () => {
    expect(pageToken('a'.repeat(2048), null)).toHaveLength(2048);
    expect(encodeURIComponent('\u{1f600}'.repeat(1024))).toHaveLength(12_288);
    expect(pageToken('\u{1f600}'.repeat(1024), null)).toBeUndefined();
  });

  it('takes 3,000 characters once written and not one more', () => {
    expect(pageToken('='.repeat(1000), null)).toHaveLength(1000);
    expect(pageToken(`${'='.repeat(1000)}a`, null)).toBeUndefined();
  });

  it('every token taken of 2,000 generated ones is written by get', async () => {
    const id = '1'.repeat(128);
    const sign = fc.constantFrom('a', 'Z', '=', '\u00e9', '\u{1f600}');
    const length = fc.oneof(fc.nat(60), fc.integer({ min: 200, max: 2100 }));
    const token = length
      .chain((n) => fc.array(sign, { minLength: n, maxLength: n }))
      .map((signs) => signs.join('').slice(0, 2100));
    let taken = 0;
    let refused = 0;
    await fc.assert(
      fc.property(token, (text) => {
        const next = pageToken(text, null);
        if (typeof next !== 'string') {
          refused += 1;
          return;
        }
        taken += 1;
        const query = { readMask: 'name,title,storefrontAddress,metadata', pageSize: 100 };
        const places = `/v1/accounts/${id}/locations`;
        const posts = `/v4/accounts/${id}/locations/${id}/localPosts`;
        expect(get(PLACES_HOST, places, { ...query, pageToken: next }).url).toContain('pageToken=');
        expect(get(POSTS_HOST, posts, { ...query, pageToken: next }).url).toContain('pageToken=');
      }),
      { seed: 20261225, numRuns: 2000 },
    );
    expect(taken).toBeGreaterThan(500);
    expect(refused).toBeGreaterThan(200);
  });
});
