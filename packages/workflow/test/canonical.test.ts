// `canonicalJson` (step T08BS06): one text per value whatever its key order, every rule of the
// brief, and the round trip.
import { describe, expect, it } from 'vitest';
import { canonicalJson } from '../src/index.ts';

describe('canonicalJson', () => {
  it('shuffled keys at three depths give one text', () => {
    const a = { b: 1, a: { d: [{ z: 1, y: { q: true, p: null } }], c: 'x' }, '10': 0, '2': 0 };
    const b = { '2': 0, a: { c: 'x', d: [{ y: { p: null, q: true }, z: 1 }] }, b: 1, '10': 0 };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(canonicalJson(a)).toBe(
      '{"10":0,"2":0,"a":{"c":"x","d":[{"y":{"p":null,"q":true},"z":1}]},"b":1}',
    );
  });

  it('keys use the default string order (UTF-16 code units)', () => {
    expect(canonicalJson({ b: 1, B: 2, ä: 3, a: 4 })).toBe('{"B":2,"a":4,"b":1,"ä":3}');
  });

  it('arrays keep their order', () => {
    expect(canonicalJson([3, 1, 2, [{ b: 1, a: 2 }, 'x']])).toBe('[3,1,2,[{"a":2,"b":1},"x"]]');
    expect(canonicalJson([1, 2])).not.toBe(canonicalJson([2, 1]));
  });

  it('scalars as JSON.stringify writes them, -0 as 0', () => {
    expect(canonicalJson('a"\n é')).toBe(JSON.stringify('a"\n é'));
    expect(canonicalJson(-0)).toBe('0');
    expect(canonicalJson({ a: -0 })).toBe('{"a":0}');
    expect(canonicalJson(1e21)).toBe('1e+21');
    expect(canonicalJson(0.1)).toBe('0.1');
    expect(canonicalJson(null)).toBe('null');
    expect(canonicalJson(true)).toBe('true');
    expect(canonicalJson({})).toBe('{}');
    expect(canonicalJson([])).toBe('[]');
  });

  it('undefined and functions are left out of objects and are null in arrays', () => {
    expect(canonicalJson({ a: undefined, b: () => 1, c: 1 })).toBe('{"c":1}');
    expect(canonicalJson([undefined, () => 1, 1])).toBe('[null,null,1]');
    // A hole in an array is null too, as JSON.stringify writes it.
    const holey: unknown[] = [1];
    holey[2] = 2;
    expect(canonicalJson(holey)).toBe('[1,null,2]');
  });

  it.each<[string, () => unknown]>([
    ['undefined at the top level', () => undefined],
    ['a function at the top level', () => () => 1],
    ['a bigint', () => ({ a: [1n] })],
    // A boxed bigint too: it must not turn silently into `{}`.
    ['a boxed bigint', () => ({ a: Object(1n) })],
    ['NaN', () => ({ a: Number.NaN })],
    ['Infinity', () => [Number.POSITIVE_INFINITY]],
    ['-Infinity', () => Number.NEGATIVE_INFINITY],
    ['a Date', () => ({ at: new Date(0) })],
    ['an object with toJSON', () => ({ a: { toJSON: () => 1 } })],
  ])('throws TypeError on %s', (_, make) => {
    expect(() => canonicalJson(make())).toThrow(TypeError);
  });

  it('throws TypeError on a cycle, accepts a shared value', () => {
    const o: Record<string, unknown> = { a: 1 };
    o.self = { back: o };
    expect(() => canonicalJson(o)).toThrow(TypeError);
    const arr: unknown[] = [];
    arr.push(arr);
    expect(() => canonicalJson(arr)).toThrow(TypeError);
    const shared = { x: 1 };
    expect(canonicalJson({ a: shared, b: [shared] })).toBe('{"a":{"x":1},"b":[{"x":1}]}');
  });

  it('round trip: canonicalJson(JSON.parse(canonicalJson(x))) is canonicalJson(x)', () => {
    const values: unknown[] = [
      { z: [1, { y: 'é', x: [null, false] }], a: -0, m: { '': 1, ' ': 2 } },
      [{ b: undefined, a: 1 }, undefined],
      'text',
      12.5,
      { nested: { deeper: { deepest: { k: [1, 2, 3], j: {} } } } },
    ];
    for (const x of values) {
      const text = canonicalJson(x);
      expect(canonicalJson(JSON.parse(text))).toBe(text);
      // The text is JSON with the same content as JSON.stringify gives.
      expect(JSON.parse(text)).toEqual(JSON.parse(JSON.stringify(x)));
    }
  });
});
