import { describe, expect, it } from 'vitest';
import {
  digitsAt,
  flagAt,
  type JsonObject,
  listAt,
  numberAt,
  numberOr0,
  objectAt,
  optObject,
  optText,
  parseJson,
  textAt,
  Unreadable,
} from '../src/read.ts';

const bytes = (text: string) => new TextEncoder().encode(text);

describe('parseJson', () => {
  it('gives an object', () => {
    expect(parseJson(bytes('{"a":"é"}'))).toEqual({ a: 'é' });
  });

  it.each(['', ' ', '[]', 'null', '1', '"a"', '{', '<html>'])('gives null for %j', (text) => {
    expect(parseJson(bytes(text))).toBeNull();
  });

  it('gives null for bytes that are not UTF-8, and for no bytes', () => {
    expect(parseJson(Uint8Array.of(0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d))).toBeNull();
    expect(parseJson(undefined as unknown as Uint8Array)).toBeNull();
  });
});

describe('the readers', () => {
  const o: JsonObject = {
    object: { a: 1 },
    list: [1],
    text: 'x',
    empty: '',
    id: '1234567890',
    number: 1.5,
    numeric: '-12.5e1',
    zero: 0,
    flag: true,
    no: false,
    none: null,
  };

  it('give the value of a member', () => {
    expect(objectAt(o, 'object')).toEqual({ a: 1 });
    expect(optObject(o, 'object')).toEqual({ a: 1 });
    expect(listAt(o, 'list')).toEqual([1]);
    expect(textAt(o, 'text')).toBe('x');
    expect(textAt(o, 'empty')).toBe('');
    expect(optText(o, 'text')).toBe('x');
    expect(digitsAt(o, 'id')).toBe('1234567890');
    expect(numberAt(o, 'number')).toBe(1.5);
    expect(numberAt(o, 'numeric')).toBe(-125);
    expect(numberAt(o, 'zero')).toBe(0);
    expect(numberOr0(o, 'numeric')).toBe(-125);
    expect([flagAt(o, 'flag'), flagAt(o, 'no')]).toEqual([true, false]);
  });

  // `toString` and `__proto__` are members every object inherits.
  it.each(['absent', 'none', 'toString', '__proto__', 'constructor'])(
    'take %s for an absent member',
    (key) => {
      expect(optObject(o, key)).toBeNull();
      expect(optText(o, key)).toBeNull();
      expect(listAt(o, key)).toEqual([]);
      expect(numberOr0(o, key)).toBe(0);
      expect(flagAt(o, key)).toBe(false);
      for (const reader of [objectAt, textAt, digitsAt, numberAt]) {
        expect(() => reader(o, key)).toThrow(new Unreadable(`${key} is missing`));
      }
    },
  );

  it('name the member of another form and never its value', () => {
    const cases: [(o: JsonObject, key: string) => unknown, unknown[]][] = [
      [objectAt, ['secret', 1, [], true]],
      [optObject, ['secret', 1, []]],
      [listAt, ['secret', 1, {}]],
      [textAt, [1, [], {}, true]],
      [optText, [1, [], {}]],
      [digitsAt, ['secret', '', '-1', '1.5', 1234567890, '12345678901234567890']],
      [numberAt, ['secret', '', ' 1', '0x1', 'NaN', 'Infinity', '1e999', [], {}, true]],
      [numberOr0, ['secret', '', 'NaN', [], true]],
      [flagAt, ['true', 1, []]],
    ];
    for (const [reader, values] of cases) {
      for (const value of values) {
        const run = () => reader({ amount: value }, 'amount');
        expect(run, `${reader.name} ${JSON.stringify(value)}`).toThrow(Unreadable);
        expect(run).toThrow(/^amount is not an? [a-z ]+$|^amount is not true or false$/);
        expect(run).not.toThrow(/secret/);
      }
    }
  });
});
