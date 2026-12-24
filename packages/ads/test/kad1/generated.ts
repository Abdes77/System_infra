// The 200 generated histories of TADKS16. They stand at the end of two files, where the code is warm, in place of
// files of their own: that takes a third less time. TADKS17 judges what was spent; here is only shown that every
// history plays to its end and that the stand-in keeps its own duties.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { SimPlatform } from '../../src/simulate/index.ts';
import { history } from './history.ts';
import { playHistory } from './pipeline.ts';

const HOUR = 3_600_000;
const EACH = 20;

/** The platform as the server sees it: nobody tells it what was really spent. */
const withoutTruth = (simulated: SimPlatform): SimPlatform => ({
  act: (at, change, result) => simulated.act(at, change, result),
  live: (at) => simulated.live(at),
  figures: (at) => simulated.figures(at),
  spent: () => {
    throw new Error('the server asked for the truth');
  },
});

export function playsTwenty(...seeds: number[]): void {
  describe('generated histories', () => {
    it.each(seeds)(`${EACH} histories of seed %i play to their end`, async (seed) => {
      let played = 0;
      await fc.assert(
        fc.property(history, (one) => {
          let oldest = 0;
          const { tally, raises } = playHistory(one, {
            platform: withoutTruth,
            onSend: (_, sentAt, at) => {
              oldest = Math.max(oldest, at - sentAt);
            },
          });
          played += 1;
          expect(oldest).toBeLessThanOrEqual(HOUR);
          // the store and the platform agree wherever nothing is under way
          expect(tally.unexpected_difference).toBeUndefined();
          expect(tally['raise:allowed'] ?? 0).toBe(raises.length);
        }),
        { seed, numRuns: EACH },
      );
      expect(played).toBe(EACH);
    });
  });
}
