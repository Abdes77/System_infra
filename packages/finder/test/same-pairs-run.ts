// Registers the tests of the 200 pairs of `same-pairs.jsonl`, written by hand from the rules of
// "Same business". `same-pairs.test.ts` (happy-dom) and `same-pairs.node.test.ts` (node) call it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { allKeysOf, keysOf } from '../src/same.ts';
import type { BusinessFacts } from '../src/types.ts';

const KINDS = ['d', 'e', 'p', 'n'] as const;
type Kind = (typeof KINDS)[number];
type Pair = [string, Partial<BusinessFacts>, Partial<BusinessFacts>, boolean, Kind | null];

const COUNTRIES = ['SE', 'FI', 'NO', 'FR', 'IE', 'GB', 'US', 'CA'];
const MEMBERS = ['site', 'phone', 'name', 'postalCode', 'country', 'email'];
const NOTHING: BusinessFacts = {
  site: null,
  phone: null,
  name: null,
  postalCode: null,
  country: null,
  email: null,
};

const pairs: Pair[] = readFileSync(join(import.meta.dirname, 'same-pairs.jsonl'), 'utf8')
  .split('\n')
  .filter((line) => line !== '')
  .map((line) => JSON.parse(line) as Pair);

/** The kind of the first key of `a` that `b` has too, in the order of the kinds; none: null. */
function firstShared(a: readonly string[], b: readonly string[]): Kind | null {
  const shared = a.filter((key) => b.includes(key)).map((key) => key.split(':')[1]);
  return KINDS.find((kind) => shared.includes(kind)) ?? null;
}

export function registerSamePairsTests(windowType: 'object' | 'undefined'): void {
  describe('same business: the pairs', () => {
    beforeEach(() => expect(typeof window).toBe(windowType));

    it('are 200, at least 90 not the same, at least 15 for each country', () => {
      expect(pairs).toHaveLength(200);
      expect(pairs.filter((pair) => !pair[3]).length).toBeGreaterThanOrEqual(90);
      for (const country of COUNTRIES) {
        const of = pairs.filter(([name]) => name.startsWith(`${country} `));
        expect(of.length, country).toBeGreaterThanOrEqual(15);
      }
      expect(new Set(pairs.map(([name]) => name)).size).toBe(pairs.length);
      expect(new Set(pairs.map(([, a, b]) => JSON.stringify([a, b]))).size).toBe(pairs.length);
    });

    it('are written as `[name, A, B, same, by]`, only with members that say something', () => {
      for (const pair of pairs) {
        const [name, a, b, same, by] = pair;
        expect(pair, name).toHaveLength(5);
        expect(typeof same, name).toBe('boolean');
        if (same) expect(KINDS, name).toContain(by);
        else expect(by, name).toBeNull();
        for (const [member, value] of [...Object.entries(a), ...Object.entries(b)]) {
          expect(MEMBERS, name).toContain(member);
          expect(typeof value, name).toBe('string');
          expect(value, name).not.toBe('');
        }
      }
    });

    it.each([
      ['keysOf', keysOf],
      ['allKeysOf', allKeysOf],
    ])('agrees with %s, both ways round', (_, keys) => {
      const wrong = pairs.flatMap(([name, a, b, same, by]) => {
        const left = keys({ ...NOTHING, ...a });
        const right = keys({ ...NOTHING, ...b });
        const got = [firstShared(left, right), firstShared(right, left)];
        const good = got.every((kind) => kind === by && (kind !== null) === same);
        return good ? [] : [{ name, expected: by, got: got[0], left, right }];
      });
      expect(wrong).toEqual([]);
    });
  });
}
