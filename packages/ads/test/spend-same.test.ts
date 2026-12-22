// @vitest-environment node
// `src/spend.ts` against the second reading of the spec in `test/reference/spend.ts`: 3,120 generated
// accounts, 520 of each platform.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { referenceWorstCase } from './reference/spend.ts';
import { costOf, madeAccount, PLATFORMS } from './spend-items.ts';

describe('the cost of an item, against the reference', () => {
  it.each(PLATFORMS.flatMap((p) => [1, 2].map((seed) => [p, seed] as const)))(
    '%s, seed %i',
    async (platform, seed) => {
      let known = 0;
      await fc.assert(
        fc.property(madeAccount(platform), ({ input }) => {
          const cost = referenceWorstCase({
            ...input,
            stopped: false,
            total: { limitMinor: null, currency: 'USD', rates: {} },
            funds: null,
          }).acc;
          if (cost) known += 1;
          expect(
            [costOf(input, 'this'), costOf(input, 'next')].map((c) =>
              c === null ? null : Number(c),
            ),
          ).toEqual(cost ? [cost.minor, cost.nextMinor] : [null, null]);
        }),
        { numRuns: 260, seed },
      );
      expect(known).toBeGreaterThan(200);
    },
  );
});
