// @vitest-environment node
// The JSON of Meta, its times, ids, numbers and lists: `src/json.ts`, `src/time.ts`, `src/read.ts`.
import { describe, expect, it } from 'vitest';
import { hasHalfCharacter, readJson, wellFormed } from '../src/json.ts';
import { at, idOf, objectIdOf, pageOf, textOf, wholeOf } from '../src/read.ts';
import { instantOf, metaInstant, msOf } from '../src/time.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const read = (text: string) => readJson(bytes(text));

describe('readJson', () => {
  it('reads JSON, null among it', () => {
    expect(read('{"a":[1,"x",true,null,1.5]}')).toEqual({ a: [1, 'x', true, null, 1.5] });
    expect(read('null')).toBeNull();
  });

  it('keeps every digit of a whole number beyond the safe ones', () => {
    expect(read('{"id":17841400000000001,"n":[12345678901234567890,-9007199254740993]}')).toEqual({
      id: 17841400000000001n,
      n: [12345678901234567890n, -9007199254740993n],
    });
    expect(read('[9007199254740991,9007199254740992]')).toEqual([
      9007199254740991,
      9007199254740992n,
    ]);
  });

  it.each([
    '9007199254740990.9999',
    '3001.00000000000000001',
    '17841400000000001.5',
    '-3001.00000000000000001',
    '1e-400',
    '30010000000000000000001e-19',
  ])('is null for %s, which only rounding made whole', (text) => {
    expect(read(`[${text}]`)).toStrictEqual([null]);
    expect(idOf(at(read(`{"id":${text}}`), 'id'))).toBeNull();
  });

  it.each([
    ['13.0', 13],
    ['1.3e1', 13],
    ['130e-1', 13],
    ['0.0', 0],
    ['1.5', 1.5],
  ])('%s stays a number', (text, number) => {
    expect(read(text)).toBe(number);
  });

  it('a long whole number is no text, and an id keeps all its digits', () => {
    for (const written of ['123', '12345678901234567890']) {
      const json = read(`{"message":${written}}`);
      expect(textOf(at(json, 'message'))).toBeNull();
      expect(idOf(at(json, 'message'))).toBe(written);
      expect(wholeOf(at(json, 'message'))).toBe(written === '123' ? 123 : null);
    }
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

describe('metaInstant', () => {
  it.each([
    ['2026-12-24T18:31:28+0000', '2026-12-24T18:31:28.000Z'],
    ['2026-12-24T18:31:28Z', '2026-12-24T18:31:28.000Z'],
    ['2026-12-24T18:31:28+01:00', '2026-12-24T17:31:28.000Z'],
    ['2026-12-24T18:31:28-0830', '2026-12-25T03:01:28.000Z'],
    [1_798_137_088, '2026-12-24T18:31:28.000Z'],
    ['1798137088', '2026-12-24T18:31:28.000Z'],
    [0, '1970-01-01T00:00:00.000Z'],
  ])('reads %s', (value, instant) => {
    expect(metaInstant(value)).toBe(instant);
  });

  it.each([
    ['nothing', ''],
    ['null', null],
    ['undefined', undefined],
    ['no distance from UTC', '2026-12-24T18:31:28'],
    ['a day', '2026-12-24'],
    ['a day that does not exist', '2026-02-30T18:31:28+0000'],
    ['an hour that does not exist', '2026-12-24T24:00:00+0000'],
    ['a distance that does not exist', '2026-12-24T18:31:28+2400'],
    ['words behind it', '2026-12-24T18:31:28+0000 x'],
    ['a line break behind it', '2026-12-24T18:31:28+0000\n'],
    ['a time before the year 0000', '0000-01-01T00:00:00+0100'],
    ['parts of a second', 1_798_137_088.5],
    ['seconds below 0', -1],
    ['the same in digits', '-1'],
    ['milliseconds, far beyond the year 9999', 1_798_137_088_000],
    ['far too many digits', '9'.repeat(400)],
    ['a number that is none', Number.NaN],
    ['a list', [1_798_137_088]],
  ])('is null for %s', (_name, value) => {
    expect(metaInstant(value)).toBeNull();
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

describe('ids', () => {
  it('an id of 20 digits sent as a bare number keeps them all', () => {
    const json = read('{"id":12345678901234567890,"post":17841400000000001}');
    expect(idOf(at(json, 'id'))).toBe('12345678901234567890');
    expect(objectIdOf(at(json, 'id'))).toBe('12345678901234567890');
    expect(idOf(at(json, 'post'))).toBe('17841400000000001');
  });

  it('an id as text or as a number', () => {
    for (const id of ['3001', 3001]) {
      expect(idOf(id)).toBe('3001');
      expect(objectIdOf(id)).toBe('3001');
    }
  });

  it('two numbers joined are the id of an object, and no single id', () => {
    expect(objectIdOf('3001_9001')).toBe('3001_9001');
    expect(idOf('3001_9001')).toBeNull();
  });

  it.each([
    ['nothing', ''],
    ['null', null],
    ['0', 0],
    ['a zero in front', '01'],
    ['21 digits', '1'.repeat(21)],
    ['21 digits as a bare number', read('111111111111111111111')],
    ['a number that lost digits', Number('17841400000000001')],
    ['one with a power', read('1.5e19')],
    ['a fraction', 1.5],
    ['below 0', -1],
    ['a blank', '1 '],
    ['a line break', '1\n'],
    ['a list', ['1']],
    ['three numbers', '1_2_3'],
    ['a pair without its end', '1_'],
    ['a pair with a zero in front', '1_01'],
  ])('neither for %s', (_name, value) => {
    expect(idOf(value)).toBeNull();
    expect(objectIdOf(value)).toBeNull();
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

describe('pageOf', () => {
  const next = 'https://graph.facebook.com/v27.0/me/accounts?access_token=x&after=B';
  const page = (paging?: unknown) => ({ data: [{ id: '1' }], paging });

  it('the last page: no paging, none beside a cursor, null', () => {
    const last = { items: [{ id: '1' }], after: null };
    expect(pageOf({ data: [{ id: '1' }] }, null)).toEqual(last);
    for (const paging of [null, {}, [], { cursors: { after: 'B' } }, { next: null }]) {
      expect(pageOf(page(paging), null)).toEqual(last);
    }
  });

  it('a next page by its cursor, never by its address', () => {
    const paging = { next, cursors: { before: 'A', after: 'B' } };
    expect(pageOf(page(paging), null)).toEqual({ items: [{ id: '1' }], after: 'B' });
    expect(pageOf(page(paging), 'A')).toEqual({ items: [{ id: '1' }], after: 'B' });
  });

  it('an empty page that goes on', () => {
    expect(pageOf({ data: [], paging: { next, cursors: { after: 'B' } } }, null)).toEqual({
      items: [],
      after: 'B',
    });
  });

  it.each([
    ['no JSON', undefined],
    ['no list', {}],
    ['an object for the list', { data: {} }],
    ['paging that cannot be read', page('x')],
    ['a next page without cursors', page({ next })],
    ['a next page without a cursor', page({ next, cursors: { before: 'A' } })],
    ['an empty cursor', page({ next, cursors: { after: '' } })],
    ['a cursor that is no text', page({ next, cursors: { after: 5 } })],
    ['the same cursor again', page({ next, cursors: { after: 'A' } })],
    ['a cursor with half a character', page({ next, cursors: { after: '\ud83d' } })],
    ['a cursor with a placeholder', page({ next, cursors: { after: '{{secret:clientId}}' } })],
    ['a cursor with U+0000', page({ next, cursors: { after: 'B\u0000' } })],
    ['a cursor with a line break', page({ next, cursors: { after: 'B\n' } })],
    ['a cursor of 4,097 characters', page({ next, cursors: { after: 'B'.repeat(4097) } })],
  ])('null for %s', (_name, json) => {
    expect(pageOf(json, 'A')).toBeNull();
  });

  it('takes a cursor of 4,096 characters', () => {
    const after = 'B'.repeat(4096);
    expect(pageOf(page({ next, cursors: { after } }), null)?.after).toBe(after);
  });
});
