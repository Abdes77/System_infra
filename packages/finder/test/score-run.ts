// Registers the tests of `src/score.ts`. `score.test.ts` (happy-dom) and `score.node.test.ts`
// (node) both call it.
import { beforeEach, describe, expect, it } from 'vitest';
import { orderOf, scoreOf } from '../src/score.ts';
import type { Answers, FinderPlan, FinderQuestion } from '../src/types.ts';
import { mulberry32, picker } from './random.ts';

const question = (
  key: string,
  weight: FinderQuestion['weight'] = 1,
  more: Partial<FinderQuestion> = {},
): FinderQuestion => ({ key, ask: `${key}?`, wants: 'yes', weight, must: false, ...more });

const planOf = (questions: FinderQuestion[], line = 500): FinderPlan => ({
  version: 1,
  language: 'sv',
  sellsTo: 'businesses',
  searches: [],
  exclude: { categories: [], names: [], domains: [] },
  questions,
  line,
  offer: { what: 'w', whyThem: 'y', facts: ['f'], url: 'https://example.se' },
});

const three = [question('a', 1), question('b', 2), question('c', 3, { wants: 'no' })];

/** FNV-1a, 64 bits, cut to 53: written here again so that the test does not ask the code. */
function expectedOrder(text: string): number {
  let hash = 14695981039346656037n;
  for (const byte of new TextEncoder().encode(text)) {
    hash = ((hash ^ BigInt(byte)) * 1099511628211n) % 2n ** 64n;
  }
  return Number(hash % 2n ** 53n);
}

export function registerScoreTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('scoreOf', () => {
    it('gives 1000 and fits without questions, whatever the line', () => {
      expect(scoreOf(planOf([], 1000), { a: 'no' })).toEqual({
        score: 1000,
        fit: true,
        because: [],
      });
    });

    it('counts all right, all wrong, all missing and all unknown', () => {
      expect(scoreOf(planOf(three), { a: 'yes', b: 'yes', c: 'no' })).toEqual({
        score: 1000,
        fit: true,
        because: ['right:a', 'right:b', 'right:c'],
      });
      expect(scoreOf(planOf(three), { a: 'no', b: 'no', c: 'yes' })).toEqual({
        score: 0,
        fit: false,
        because: ['wrong:a', 'wrong:b', 'wrong:c', 'below_line'],
      });
      const none = {
        score: 0,
        fit: false,
        because: ['unknown:a', 'unknown:b', 'unknown:c', 'below_line'],
      };
      expect(scoreOf(planOf(three), {})).toEqual(none);
      expect(scoreOf(planOf(three), { a: 'unknown', b: 'unknown', c: 'unknown' })).toEqual(none);
    });

    it.each<[Answers, number]>([
      [{ a: 'yes' }, 166],
      [{ b: 'yes' }, 333],
      [{ c: 'no' }, 500],
    ])('rounds down with weights 1, 2, 3: %j', (answers, score) => {
      expect(scoreOf(planOf(three), answers).score).toBe(score);
    });

    it('fits on the line and not one below it', () => {
      expect(scoreOf(planOf(three, 333), { b: 'yes' })).toMatchObject({ score: 333, fit: true });
      const below = scoreOf(planOf(three, 334), { b: 'yes' });
      expect(below).toMatchObject({ score: 333, fit: false });
      expect(below.because).toEqual(['unknown:a', 'right:b', 'unknown:c', 'below_line']);
    });

    it('does not fit when a must is not right, even above the line', () => {
      const plan = planOf(
        [question('a', 1, { must: true }), question('b', 5), question('c', 1, { must: true })],
        500,
      );
      expect(scoreOf(plan, { a: 'no', b: 'yes' })).toEqual({
        score: 714,
        fit: false,
        because: ['wrong:a', 'right:b', 'unknown:c', 'must:a', 'must:c'],
      });
      expect(scoreOf(plan, { a: 'yes', b: 'yes', c: 'yes' }).fit).toBe(true);
    });

    it('names a failed must before below_line', () => {
      expect(scoreOf(planOf([question('a', 1, { must: true })]), {}).because).toEqual([
        'unknown:a',
        'must:a',
        'below_line',
      ]);
    });

    it('takes only own members of the answers', () => {
      const plan = planOf([question('constructor'), question('toString')]);
      expect(scoreOf(plan, {}).because).toEqual([
        'unknown:constructor',
        'unknown:toString',
        'below_line',
      ]);
      const inherited: Answers = Object.create({ constructor: 'yes', toString: 'yes' });
      expect(scoreOf(plan, inherited).score).toBe(0);
      expect(scoreOf(plan, { constructor: 'yes' }).score).toBe(500);
    });
  });

  describe('orderOf', () => {
    it.each([
      ['plan-1', 'example.se'],
      ['plan-2', 'example.se'],
      ['plan-1', 'räksmörgås.se'],
    ])('is the hash of %j, U+001F and %j', (planId, key) => {
      expect(orderOf(planId, key)).toBe(expectedOrder(`${planId}\u001f${key}`));
    });

    it('keeps the two parts apart', () => {
      expect(orderOf('ab', 'c')).not.toBe(orderOf('a', 'bc'));
    });

    it('gives 10,000 pairs 10,000 safe integers', () => {
      const values = new Set<number>();
      for (let plan = 0; plan < 100; plan += 1) {
        for (let key = 0; key < 100; key += 1) {
          const value = orderOf(`plan-${plan}`, `business-${key}.se`);
          expect(Number.isSafeInteger(value) && value >= 0).toBe(true);
          values.add(value);
        }
      }
      expect(values.size).toBe(10_000);
    });

    it('orders the same whatever the order of the input', () => {
      const keys = Array.from({ length: 200 }, (_, at) => `business-${at}.se`);
      const sorted = (list: readonly string[]) =>
        [...list].sort((a, b) => orderOf('plan-1', a) - orderOf('plan-1', b));
      const { below } = picker(mulberry32(10));
      const shuffled = [...keys];
      for (let at = shuffled.length - 1; at > 0; at -= 1) {
        const other = below(at + 1);
        [shuffled[at], shuffled[other]] = [shuffled[other] as string, shuffled[at] as string];
      }
      expect(shuffled).not.toEqual(keys);
      expect(sorted(shuffled)).toEqual(sorted(keys));
      expect(sorted(keys)).not.toEqual(keys);
    });
  });
}
