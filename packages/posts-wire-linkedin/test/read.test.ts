// @vitest-environment node
// The JSON of LinkedIn, its times, ids, numbers and lists: `src/{json,time,ids,read}.ts`.
import { describe, expect, it } from 'vitest';
import {
  commentOf,
  imageUrn,
  isPostUrn,
  organizationIdOf,
  organizationUrn,
  personIdOf,
  videoUrn,
} from '../src/ids.ts';
import { hasHalfCharacter, readJson, wellFormed } from '../src/json.ts';
import { at, countOf, pageOf, textOf, wholeOf } from '../src/read.ts';
import { instantOf, linkedInInstant, msOf } from '../src/time.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const read = (text: string) => readJson(bytes(text));

describe('readJson', () => {
  it('an id of 20 digits sent as a bare number keeps them all', () => {
    expect(at(read('{"id":12345678901234567890}'), 'id')).toBe('12345678901234567890');
    expect(textOf(at(read('{"id":7000000000000000003}'), 'id'))).toBe('7000000000000000003');
  });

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

  it.each([Number.NaN, Number.POSITIVE_INFINITY, 253_402_300_800_000])(
    'instantOf refuses %s',
    (ms) => {
      expect(() => instantOf(ms)).toThrow(TypeError);
    },
  );
});

describe('linkedInInstant', () => {
  it.each([
    [1_800_000_000_000, '2027-01-15T08:00:00.000Z'],
    ['1800000000123', '2027-01-15T08:00:00.123Z'],
    [1, '1970-01-01T00:00:00.001Z'],
    [253_402_300_799_999, '9999-12-31T23:59:59.999Z'],
  ])('reads %s', (value, instant) => {
    expect(linkedInInstant(value)).toBe(instant);
  });

  it.each([
    ['0', 0],
    ['0 in digits', '0'],
    ['below 0', -1],
    ['below 0 in digits', '-1'],
    ['a fraction', 1.5],
    ['a fraction in digits', '1.5'],
    ['a power', '1e12'],
    ['nothing', ''],
    ['a blank', ' 1800000000000'],
    ['a line break', '1800000000000\n'],
    ['an instant in words', '2026-12-24T18:31:28Z'],
    ['a time beyond the year 9999', 253_402_300_800_000],
    ['far too many digits', '9'.repeat(400)],
    ['a number that is none', Number.NaN],
    ['no end', Number.POSITIVE_INFINITY],
    ['null', null],
    ['undefined', undefined],
    ['true', true],
    ['a list', [1_800_000_000_000]],
  ])('is null for %s', (_name, value) => {
    expect(linkedInInstant(value)).toBeNull();
  });
});

describe('at', () => {
  it('follows members and places in lists', () => {
    const json = { elements: [{ id: '1', from: null }] };
    expect(at(json, 'elements', 0, 'id')).toBe('1');
    expect(at(json, 'elements', '0', 'id')).toBe('1');
    expect(at(json, 'elements', 0, 'from')).toBeNull();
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

describe('an organisation', () => {
  it('its number to its URN and back', () => {
    expect(organizationUrn('1000001')).toBe('urn:li:organization:1000001');
    expect(organizationIdOf('urn:li:organization:1000001')).toBe('1000001');
    const longest = '9'.repeat(25);
    expect(organizationIdOf(organizationUrn(longest))).toBe(longest);
  });

  it.each([
    ['nothing', ''],
    ['a URN', 'urn:li:organization:1000001'],
    ['letters', '12a'],
    ['a blank', '1 '],
    ['a line break', '1\n'],
    ['26 digits', '1'.repeat(26)],
    ['digits of another script', '\u0661\u0662'],
    ['a placeholder', '{{secret:clientId}}'],
    ['a number', 1000001 as unknown as string],
    ['a list', ['1000001'] as unknown as string],
    ['undefined', undefined as unknown as string],
  ])('organizationUrn refuses %s without repeating it', (_name, id) => {
    expect(() => organizationUrn(id)).toThrow(
      new TypeError('an organisation must be named by its number'),
    );
  });

  it.each([
    ['the bare number', '1000001'],
    ['no number', 'urn:li:organization:'],
    ['a brand', 'urn:li:organizationBrand:1000001'],
    ['the older name of it', 'urn:li:company:1000001'],
    ['a person', 'urn:li:person:1000001'],
    ['something before it', ' urn:li:organization:1000001'],
    ['something behind it', 'urn:li:organization:1000001,2'],
    ['a line break', 'urn:li:organization:1000001\n'],
    ['a list', ['urn:li:organization:1000001']],
    ['a number', 1000001],
    ['null', null],
  ])('organizationIdOf is null for %s', (_name, urn) => {
    expect(organizationIdOf(urn)).toBeNull();
  });
});

describe('isPostUrn', () => {
  it.each([
    'urn:li:share:1',
    'urn:li:ugcPost:7000000000000000004',
    `urn:li:share:${'9'.repeat(25)}`,
  ])('takes %s', (urn) => {
    expect(isPostUrn(urn)).toBe(true);
  });

  it.each([
    ['an activity', 'urn:li:activity:7000000000000000002'],
    ['26 digits', `urn:li:share:${'9'.repeat(26)}`],
    ['no digits', 'urn:li:share:'],
    ['letters', 'urn:li:share:a1'],
    ['other capitals', 'urn:li:ugcpost:1'],
    ['the bare number', '7000000000000000004'],
    ['encoded', 'urn%3Ali%3Ashare%3A1'],
    ['a comment', 'urn:li:comment:(urn:li:share:1,2)'],
    ['a line break', 'urn:li:share:1\n'],
    ['a list', ['urn:li:share:1']],
    ['null', null],
  ])('refuses %s', (_name, x) => {
    expect(isPostUrn(x)).toBe(false);
  });
});

describe('commentOf', () => {
  it.each([
    ['long', 'urn:li:comment:(urn:li:activity:63434434348,12345)'],
    [
      'long with a blank, as `entity` has it',
      'urn:li:comment:(urn:li:activity:63434434348, 12345)',
    ],
    ['short', 'urn:li:comment:(activity:63434434348,12345)'],
    ['short with a blank, as the notice has it', 'urn:li:comment:(activity:63434434348, 12345)'],
  ])('%s: gives the long form without a blank', (_name, urn) => {
    expect(commentOf(urn)).toStrictEqual({
      urn: 'urn:li:comment:(urn:li:activity:63434434348,12345)',
      thread: 'urn:li:activity:63434434348',
      id: '12345',
    });
  });

  it('with 25 digits in both places', () => {
    const [thread, id] = [`urn:li:activity:${'8'.repeat(25)}`, '9'.repeat(25)];
    const urn = `urn:li:comment:(${thread},${id})`;
    expect(commentOf(urn)).toStrictEqual({ urn, thread, id });
  });

  it.each(['share', 'ugcPost'])('under a %s', (kind) => {
    for (const thread of [`urn:li:${kind}:1`, `${kind}:1`]) {
      expect(commentOf(`urn:li:comment:(${thread},2)`)?.thread).toBe(`urn:li:${kind}:1`);
    }
  });

  it.each([
    ['a post', 'urn:li:share:1'],
    ['another thread', 'urn:li:comment:(urn:li:person:1,2)'],
    ['a comment as the thread', 'urn:li:comment:(urn:li:comment:(urn:li:activity:1,2),3)'],
    ['no id', 'urn:li:comment:(urn:li:activity:1,)'],
    ['no thread', 'urn:li:comment:(2)'],
    ['no brackets', 'urn:li:comment:urn:li:activity:1,2'],
    ['no end', 'urn:li:comment:(urn:li:activity:1,2'],
    ['something behind it', 'urn:li:comment:(urn:li:activity:1,2)x'],
    ['two blanks', 'urn:li:comment:(urn:li:activity:1,  2)'],
    ['a blank before the comma', 'urn:li:comment:(urn:li:activity:1 ,2)'],
    ['a line break for the blank', 'urn:li:comment:(urn:li:activity:1,\n2)'],
    ['26 digits', `urn:li:comment:(urn:li:activity:1,${'2'.repeat(26)})`],
    ['the bare number', '12345'],
    ['a number', 12345],
    ['null', null],
  ])('is null for %s', (_name, x) => {
    expect(commentOf(x)).toBeNull();
  });
});

describe('pictures, videos and persons', () => {
  it('the URN itself, or the id of a person', () => {
    expect(imageUrn('urn:li:image:C4E10AQFo_yyAj-HPM')).toBe('urn:li:image:C4E10AQFo_yyAj-HPM');
    expect(videoUrn('urn:li:video:C5F10AQGKQg_6y2a4sQ')).toBe('urn:li:video:C5F10AQGKQg_6y2a4sQ');
    expect(personIdOf('urn:li:person:aB3-d_Ef')).toBe('aB3-d_Ef');
  });

  it.each([
    ['each other', ['urn:li:video:A', 'urn:li:image:A', 'urn:li:member:1']],
    ['no id', ['urn:li:image:', 'urn:li:video:', 'urn:li:person:']],
    ['101 signs', ['image', 'video', 'person'].map((k) => `urn:li:${k}:${'a'.repeat(101)}`)],
    ['other signs', ['urn:li:image:a/b', 'urn:li:video:a,b', 'urn:li:person:a)b']],
    ['a line break', ['urn:li:image:a\n', 'urn:li:video:a\n', 'urn:li:person:a\n']],
    ['the bare id', ['A', 'A', 'A']],
    ['no text', [null, 1, ['urn:li:person:A']]],
  ])('null for %s', (_name, [image, video, person]) => {
    expect([imageUrn(image), videoUrn(video), personIdOf(person)]).toEqual([null, null, null]);
  });
});

describe('wholeOf', () => {
  it.each([
    [0, 0],
    [12, 12],
    ['0', 0],
    ['12', 12],
    [9007199254740991, 9007199254740991],
  ])('%j is %d', (value, number) => {
    expect(wholeOf(value)).toBe(number);
  });

  it.each([
    -1,
    1.5,
    Number.NaN,
    '',
    '-1',
    '1.5',
    '1e3',
    ' 1',
    '9007199254740993',
    null,
    true,
    [1],
    {},
  ])('null for %j', (value) => {
    expect(wholeOf(value)).toBeNull();
  });
});

describe('countOf', () => {
  it.each([
    [10, 10],
    [1, 1],
    [50, 50],
    ['10', 10],
    [51, 50],
    [0, 50],
    [-10, 50],
    [1.5, 50],
    ['ten', 50],
    [null, 50],
  ])('a page of %j, asked for 50, has %d', (count, expected) => {
    expect(countOf({ elements: [], paging: { count } }, 50)).toBe(expected);
  });

  it.each([{}, { paging: {} }, { paging: 'x' }, { count: 10 }, null, undefined])(
    'a page that says nothing of it, %j, has what was asked for',
    (json) => expect(countOf(json, 50)).toBe(50),
  );
});

describe('pageOf', () => {
  const two = [{ id: '1' }, { id: '2' }];
  const href = '/rest/posts?count=2&start=77';
  const next = { type: 'application/json', rel: 'next', href };
  const prev = { type: 'application/json', rel: 'prev', href };
  const page = (elements: unknown, links?: unknown) => ({ elements, paging: { links } });

  it('goes on where a link says so, from the question and never from the address', () => {
    expect(pageOf(page(two, [prev, next]), 4, 2)).toEqual({ items: two, next: 6 });
    // Fewer than asked for, and none at all.
    expect(pageOf(page([{ id: '1' }], [next]), 0, 2)).toEqual({ items: [{ id: '1' }], next: 2 });
    expect(pageOf(page([], [next]), 10, 10)).toEqual({ items: [], next: 20 });
  });

  it('goes on after a full page that names no links', () => {
    const full = { items: two, next: 2 };
    expect(pageOf({ elements: two }, 0, 2)).toEqual(full);
    for (const links of [undefined, null, [], 'x', {}]) {
      expect(pageOf(page(two, links), 0, 2)).toEqual(full);
    }
    expect(pageOf({ elements: two, paging: 'x' }, 0, 2)).toEqual(full);
  });

  it('ends with links of which none is the next, also when the page is full', () => {
    for (const links of [[prev], [null, 'next', { rel: ['next'] }]]) {
      expect(pageOf(page(two, links), 2, 2)).toEqual({ items: two, next: null });
    }
  });

  it('ends with a page that is not full', () => {
    expect(pageOf({ elements: two }, 0, 3)).toEqual({ items: two, next: null });
    expect(pageOf({ elements: [], paging: { links: [] } }, 0, 10)).toEqual({
      items: [],
      next: null,
    });
  });

  it.each([
    ['no JSON', undefined],
    ['null', null],
    ['a list', [1]],
    ['no list', { paging: { links: [next] } }],
    ['an object for the list', page({ 0: 'a', length: 1 }, [next])],
    ['a text for the list', page('ab')],
    ['null for the list', page(null)],
  ])('null for %s', (_name, json) => {
    expect(pageOf(json, 0, 1)).toBeNull();
  });
});
