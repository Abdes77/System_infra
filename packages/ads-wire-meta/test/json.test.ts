// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { bareNumber, parseJson, readJson, wellFormed, writeJson } from '../src/json.ts';

const read = (text: string) => readJson(new TextEncoder().encode(text));

describe('json-long-id:', () => {
  it('json-long-id: a bare number of 17 digits keeps every digit, at any depth', () => {
    expect(read('{"id":12345678901234567,"data":[{"id":-98765432109876543}]}')).toEqual({
      id: '12345678901234567',
      data: [{ id: '-98765432109876543' }],
    });
    expect(read('9007199254740993')).toBe('9007199254740993');
    expect(read('9'.repeat(400))).toBe('9'.repeat(400));
  });

  it('json-long-id: decimals, short numbers and everything else stay as they are', () => {
    const text =
      '{"a":1.25,"b":9007199254740991,"c":-3,"d":1e3,"e":"12345678901234567","f":[null]}';
    expect(read(text)).toEqual(JSON.parse(text));
    expect(read('0.12345678901234567')).toBe(Number('0.12345678901234567'));
    expect(read('12345678901234567.5')).toBeTypeOf('number');
    expect(read('1e20')).toBe(1e20);
  });

  it('json-long-id: a member named __proto__ is only a member', () => {
    const value = read('{"__proto__":{"id":"1"}}') as Record<string, unknown>;
    expect(Object.getPrototypeOf(value)).toBe(Object.prototype);
    expect(value.id).toBeUndefined();
  });

  it('json-long-id: bytes that are no UTF-8 and text that is no JSON throw', () => {
    expect(() => readJson(Uint8Array.of(0x22, 0xff, 0x22))).toThrow();
    expect(() => readJson(new Uint8Array())).toThrow();
    expect(() => parseJson('{"a":')).toThrow();
  });

  it('json-long-id: writeJson puts 17 digits into a body without quotes', () => {
    const body = { data: [{ user_data: { lead_id: bareNumber('12345678901234567') }, n: 1 }] };
    const text = writeJson(body);
    expect(text).toBe('{"data":[{"user_data":{"lead_id":12345678901234567},"n":1}]}');
    expect(parseJson(text)).toEqual({
      data: [{ user_data: { lead_id: '12345678901234567' }, n: 1 }],
    });
    expect(writeJson(bareNumber('0'))).toBe('0');
  });

  it.each(['', '01', '-1', '1.5', '1e3', ' 1', '1\n', '1}', '"1"', 'x', '١'])(
    'json-long-id: %j is no bare number',
    (text) => expect(() => bareNumber(text)).toThrow(TypeError),
  );

  it('json-long-id: a number instead of digits is refused, for it may have lost some', () => {
    expect(() => bareNumber(1234 as never)).toThrow(TypeError);
  });

  it('json-long-id: writeJson equals JSON.stringify for everything else', () => {
    const values = [
      null,
      true,
      -0,
      1.5,
      NaN,
      'a"\\\n\u2028\ud800é😀',
      [undefined, () => 1, null],
      { a: undefined, b: new Date(0), c: { rawJSON: '1' }, d: { $int: '12345678901234567' } },
      { toJSON: () => ({ x: 1 }) },
    ];
    for (const value of values) expect(writeJson(value)).toBe(JSON.stringify(value));
    expect(() => writeJson(undefined)).toThrow(TypeError);
  });

  it('wellFormed: only half a character is replaced', () => {
    expect(wellFormed('a\ud83db😀\udc00')).toBe('a\uFFFDb😀\uFFFD');
  });
});
