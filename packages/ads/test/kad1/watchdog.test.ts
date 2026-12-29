// @vitest-environment node
// 1,500 of the 2,000 stories of the watchdog alone (`watchdog.ts`); the last 500 are in `watchdog-faults.test.ts`, with
// a watchdog that can be given a fault.
import { describe, expect, it } from 'vitest';
import { watchSpend } from '../../src/watch.ts';
import type { Totals } from './tally.ts';
import { allHold, lacking } from './watchdog.ts';

// each of the three groups comes past everything by itself
describe.each([[[1, 2, 3, 4]], [[5, 6, 7, 8]], [[9, 10, 11, 12]]])(
  'the watchdog alone, seeds %j',
  (seeds) => {
    const watched: Totals = {};

    it.each(seeds)('leaves no limit passed in 125 stories of seed %i', async (seed) => {
      await allHold(watchSpend, seed, 125, watched);
    });

    it('was asked in stories of every kind', () => {
      expect(watched.stories).toEqual([500, 500]);
      expect(lacking(watched)).toEqual([]);
    });
  },
);
