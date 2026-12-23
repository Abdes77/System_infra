// @vitest-environment node
// The day of a change (Q41.111, 4c to 5d; Q41.112; docs/DECISIONS.md, TADKS15B): whatever is changed, and however
// late it works, the simulated platform never spends more by the end of this month or of the next than the worst
// case said at that moment.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { AdsPlatform } from '../src/model.ts';
import { drive, outcomes } from './simulate/driver.ts';
import { PLATFORMS } from './spend-items.ts';
import { type Before, type Story, sentAgain, story, tell } from './story-raise.ts';

/** All stories of a seed, told and added up. */
async function tellAll(
  platform: AdsPlatform,
  stories: fc.Arbitrary<Story>,
  { numRuns, seed }: { numRuns: number; seed: number },
  before?: Before,
) {
  const sum = { stories: 0, looks: 0, close: 0, unknown: 0, raised: 0, over: 0 };
  const above: string[] = [];
  for (const made of await fc.sample(stories, { numRuns, seed })) {
    const told = tell(platform, made, before);
    sum.stories += 1;
    sum.looks += told.looks;
    sum.close += told.close;
    sum.unknown += told.unknown;
    if (told.hasRaise) sum.raised += 1;
    if (told.above.length > 0) sum.over += 1;
    if (told.above.length > 0 && above.length < 3) {
      above.push(`${JSON.stringify(made)}: ${told.above.join('; ')}`);
    }
  }
  return { ...sum, above };
}

describe.each(PLATFORMS)('%s never spends more than the worst case', (platform) => {
  it.each([1, 2, 3, 4])('in 250 stories of one to four changes (%i)', async (seed) => {
    const told = await tellAll(platform, story, { numRuns: 250, seed });
    expect(told.above).toEqual([]);
    expect(told.stories).toBe(250);
    expect(told.unknown).toBe(0);
    expect(told.raised).toBeGreaterThan(125);
    // no tame opponent
    expect(told.close).toBeGreaterThan(told.looks / 3);
  });

  it('when the budget or the end day it has is sent again: 250 stories', async () => {
    const told = await tellAll(platform, sentAgain, { numRuns: 250, seed: 5 });
    expect(told.above).toEqual([]);
    expect(told.unknown).toBe(0);
  });
});

describe('the stories find the rules of before', () => {
  it.each<AdsPlatform>(['google', 'meta', 'microsoft'])(
    '%s: the day of a raise counted by the old budget',
    async (platform) => {
      const told = await tellAll(platform, story, { numRuns: 500, seed: 6 }, 'day');
      expect(told.over).toBeGreaterThan(0);
    },
  );

  it.each<AdsPlatform>(['google', 'microsoft'])(
    '%s: a change that changes nothing counted as a new start',
    async (platform) => {
      const told = await tellAll(platform, sentAgain, { numRuns: 250, seed: 5 }, 'again');
      expect(told.over).toBeGreaterThan(0);
    },
  );
});

it.each<AdsPlatform>(['google', 'microsoft'])(
  '%s: 1,000 raised to 2,000 on 5 January at noon costs 66,000 when it works late',
  (platform) => {
    const january = (seed: number): number => {
      const sim = drive(platform, { seed });
      const id = sim.start('2027-01-01T00:00:00Z', 1000, '2027-02-10');
      sim.setBudget('2027-01-05T12:00:00Z', id, 2000);
      return sim.days('2027-01-01', '2027-01-31');
    };
    // a start that works at once: 4 x 2,000; then 27 x 2,000 and the day by the higher budget. A raise that works at
    // once has only 2,000 of the day spent when the month starts anew: 8,000 + 2,000 + 27 x 2,000
    expect(outcomes(january).at(-1)).toBe(66_000);
    expect(outcomes(january)).toContain(64_000);
  },
);
