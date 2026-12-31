// @vitest-environment node
// `verdictOfRates` against `compareRates` itself, beside the frozen cases of `cases/verdict.json` (rules section 4).
import { compareRates, DEFAULTS } from '@erp/ads-signals';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Total } from '../src/contract.ts';
import { verdictOfRates } from '../src/index.ts';
import { frozen, hitsOf, RUN } from './generate.ts';

const total = fc
  .tuple(fc.integer({ min: 0, max: 5000 }), fc.integer({ min: 0, max: 20 }))
  .map(([n, percent]) => hitsOf(n, Math.floor((n * percent) / 100)));

describe('verdictOfRates', () => {
  it('says what compareRates says, in the words of a verdict', async () => {
    const states = new Set<string>();
    await fc.assert(
      fc.property(
        total,
        total,
        fc.double({ min: 0, max: 40, noNaN: true }),
        fc.integer({ min: 7, max: 30 }),
        (a, b, days, maxDays) => {
          const { verdict } = compareRates(
            { tries: a.n, hits: a.hits },
            { tries: b.n, hits: b.hits },
            Math.floor(days),
            { ...DEFAULTS.compareRates, maxDays } as Parameters<typeof compareRates>[3],
          );
          const open = days < maxDays ? 'too_early' : 'undecided';
          const wanted = {
            b_better: 'winner',
            a_better: 'no_better',
            no_difference: 'no_difference',
            insufficient_data: open,
            inconclusive: open,
          }[verdict];
          states.add(verdict);
          expect(verdictOfRates(frozen(a), frozen(b), days, maxDays)).toEqual({
            state: wanted,
            winner: wanted === 'winner' ? 'b' : null,
            drop: wanted === 'no_better' ? [{ key: 'b', goal: 0 }] : [],
            leads: {},
            leadsDiffer: false,
          });
        },
      ),
      { ...RUN, numRuns: 3000 },
    );
    expect(states.size).toBe(5);
  });

  const good = hitsOf(1000, 50);
  it.each<[string, Total, Total, number, number]>([
    ['a.n', { ...good, n: 0.5 }, good, 10, 28],
    ['a.hits', { ...good, hits: 1001 }, good, 10, 28],
    ['b.n', good, { ...good, n: -1 }, 10, 28],
    ['b.hits', good, { ...good, hits: Number.NaN }, 10, 28],
    ['days', good, good, Number.NaN, 28],
    ['days', good, good, -1, 28],
    ['maxDays', good, good, 10, 28.5],
    ['maxDays', good, good, 10, 6],
    ['maxDays', good, good, 10, 3651],
  ])('refuses %s and names itself', (path, a, b, days, maxDays) => {
    expect(() => verdictOfRates(a, b, days, maxDays)).toThrow(
      new TypeError(`verdictOfRates: ${path}`),
    );
  });
});
