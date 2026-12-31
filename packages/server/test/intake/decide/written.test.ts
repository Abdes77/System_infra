// @vitest-environment node
// A base is made of canonical JSON whatever way it was written. `fields.ts` writes the common
// shapes by a faster way (Q40.614); a base that came out different would show every such field as
// changed there, in every import that has links already.
import { hash } from 'node:crypto';
import { canonicalJson } from '@erp/workflow/canonical';
import { describe, expect, it } from 'vitest';
import { decideField, fieldHash } from '../../../src/intake/decide/fields.ts';
import type { Stored } from '../../../src/intake/decide/types.ts';

const SHAPES: Record<string, unknown> = {
  'an amount': { amount: 5, currency: 'EUR' },
  'an amount the other way round': { currency: 'EUR', amount: 5 },
  'an amount of minus zero the other way round': { currency: 'EUR', amount: -0 },
  'the same with one more member': { currency: 'EUR', amount: 5, a: 1 },
  'an amount the other way round with a list': { currency: 'EUR', amount: [5] },
  'an amount the other way round without a currency': { currency: undefined, amount: 5 },
  'members in order': { a: 'x', b: null, c: true, d: 1.5 },
  'members not in order': { b: 1, a: 2 },
  'numbers as names, which an object keeps by number': { 2: 'b', 10: 'a' },
  'capitals before small letters': { B: 1, a: 2 },
  'an object in an object, not in order': { a: { d: 1, c: 2 } },
  'an object in a list, not in order': [{ d: 1, c: 2 }],
  'a list of scalars': ['a', 1, false, null, -0, '"', '\ud800', '\u2028'],
  'a list in a list': [['a'], []],
  'an empty list': [],
  'an empty object': {},
  'a member that is undefined': { a: undefined, b: 1 },
  'a list with a hole': [1, undefined, 2],
};

describe('Q40.614 the faster way to write a value', () => {
  it.each(Object.entries(SHAPES))('%s has the base of its canonical JSON', (_, value) => {
    const expected = hash('sha256', `p\nf\n${canonicalJson(value)}`, 'hex').slice(0, 16);
    expect(fieldHash('p', 'f', value as Stored)).toBe(expected);
  });

  it('refuses what canonical JSON refuses', () => {
    const own = { currency: 'EUR', amount: 1, toJSON: () => 1 };
    const inherited = Object.assign(Object.create({ toJSON: () => 1 }), { a: 1 });
    const list = Object.assign([1], { toJSON: () => 1 });
    for (const value of [own, inherited, list, [Number.NaN], { currency: 'EUR', amount: 1 / 0 }]) {
      expect(() => fieldHash('p', 'f', value as unknown as Stored)).toThrow(TypeError);
    }
  });

  it('tells a scalar from a list and an object, on either side', () => {
    const values: Stored[] = [null, '', '[]', 0, [], [''], { amount: 0, currency: 'EUR' }];
    for (const [i, value] of values.entries()) {
      for (const [j, here] of values.entries()) {
        const source = { read: true as const, value: structuredClone(value) };
        const facts = { fieldId: 'f', required: false, wins: null, source, here, base: null };
        expect(decideField('p', facts).does === 'same').toBe(i === j);
      }
    }
  });
});
