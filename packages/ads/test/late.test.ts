// @vitest-environment node
// A change may be up to 60 minutes on its way to the platform, counted from its verdict (Q41.110, decision 30).
// The simulated platform never spends more by the end of this month or of the next than the worst case with the
// change in flight says at any moment on that way (Q41.113), nor more than the guard said at the sending (Q41.119),
// and both were passed by the rules of before, which counted no way. The budgets and the funded day of that hour
// are in late-budgets.test.ts.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { AdsPlatform } from '../src/model.ts';
import { PLATFORMS } from './spend-items.ts';
import { type LateStory, latePair, lateStory, tellLate } from './story-raise.ts';

/** All stories of a seed, told and added up; `inFlight` and `judged` are the stories above. */
async function tellAll(
  platform: AdsPlatform,
  stories: fc.Arbitrary<LateStory>,
  { numRuns, seed, isOld = false }: { numRuns: number; seed: number; isOld?: boolean },
) {
  const sum = { sent: 0, nearEnd: 0, looks: 0, verdicts: 0, unknown: 0, inFlight: 0, judged: 0 };
  const above: string[] = [];
  for (const made of await fc.sample(stories, { numRuns, seed })) {
    const told = tellLate(platform, made, isOld);
    for (const key of ['sent', 'nearEnd', 'looks', 'verdicts', 'unknown'] as const) {
      sum[key] += told[key];
    }
    if (told.aboveInFlight.length > 0) sum.inFlight += 1;
    if (told.aboveJudged.length > 0) sum.judged += 1;
    const lines = [...told.aboveInFlight, ...told.aboveJudged];
    if (lines.length > 0 && above.length < 3) {
      above.push(`${JSON.stringify(made)}: ${lines.join('; ')}`);
    }
  }
  return { ...sum, above };
}

describe.each(PLATFORMS)('%s never spends more than was said at the sending', (platform) => {
  it.each([1, 2, 3, 4])('in 250 stories of one to three changes (%i)', async (seed) => {
    const told = await tellAll(platform, lateStory, { numRuns: 250, seed });
    expect(told.above).toEqual([]);
    expect(told.unknown).toBe(0);
    expect(told.verdicts).toBeGreaterThan(250);
    expect(told.looks).toBeGreaterThan(2 * told.verdicts);
    // in the last 150 minutes of a week or a month
    expect(told.nearEnd).toBeGreaterThan(told.sent / 2);
  });

  it('nor in 250 with two changes on their way together, arriving in any order', async () => {
    const told = await tellAll(platform, latePair, { numRuns: 250, seed: 5 });
    expect(told.above).toEqual([]);
    expect(told.unknown).toBe(0);
    expect(told.nearEnd).toBeGreaterThan(told.sent / 2);
  });
});

describe('the stories find the rules of before', () => {
  it.each(PLATFORMS)('%s: a change taken as already there', async (platform) => {
    const told = await tellAll(platform, lateStory, { numRuns: 250, seed: 7, isOld: true });
    expect(told.judged).toBeGreaterThan(0);
    // at the other two a change in flight has the rule of a single day alone
    if (platform !== 'tiktok' && platform !== 'linkedin') {
      expect(told.inFlight).toBeGreaterThan(0);
    } else expect(told.inFlight).toBe(0);
  });
});
