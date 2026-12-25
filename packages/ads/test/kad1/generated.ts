// The 500 generated histories and the kept cases that `pnpm test` plays (Q41.131), in four parts that each come
// past everything by themselves. Every history is checked against the platform's truth (`checks.ts`), and the stand-in keeps its
// own duties in all of them: it never asks for that truth, and sends nothing older than 60 minutes.
import { readdirSync, readFileSync } from 'node:fs';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { SimPlatform } from '../../src/simulate/index.ts';
import { checkHistory } from './checks.ts';
import type { History } from './history.ts';
import { history } from './history.ts';
import { isFault, planted } from './plant.ts';
import { countHistory, noCounts } from './shares.ts';

const HOUR = 3_600_000;
const PARTS = 4;
const EACH = 21;
/** Of one part: 5 x 21 and 20 histories. */
const OF_PART = 125;
/** The histories of a seed in three tests, so that none takes long: from the first, the 8th and the 15th on. */
const FROM = [0, 7, 14];

/** The platform as the server sees it: nobody tells it what was really spent. */
const withoutTruth = (simulated: SimPlatform): SimPlatform => ({
  act: (at, change, result) => simulated.act(at, change, result),
  live: (at) => simulated.live(at),
  figures: (at) => simulated.figures(at),
  spent: () => {
    throw new Error('the server asked for the truth');
  },
});

/** Plays one history; all seven properties hold, and the duties of the stand-in too. */
function allHolds(one: History) {
  let oldest = 0;
  const checked = checkHistory(one, {
    platform: withoutTruth,
    onSend: (_, sentAt, at) => {
      oldest = Math.max(oldest, at - sentAt);
    },
  });
  expect(checked.violations).toEqual([]);
  expect(oldest).toBeLessThanOrEqual(HOUR);
  // the store and the platform agree wherever nothing is under way
  expect(checked.played?.tally.unexpected_difference).toBeUndefined();
  expect(checked.played?.tally['raise:allowed'] ?? 0).toBe(checked.played?.raises.length);
  return checked;
}

/** A file of `cases/`: a history in which something did not hold once, or does not with a planted fault. */
interface KeptCase {
  name: string;
  /** What was wrong. */
  wrong: string;
  plant?: string;
  history: History;
}

const folder = new URL('./cases/', import.meta.url);
export const keptCases = (): KeptCase[] =>
  readdirSync(folder)
    .sort()
    .map((file) => JSON.parse(readFileSync(new URL(file, folder), 'utf8')) as KeptCase);

/** One of the four parts, 0 to 3. */
export function holdsInPart(part: number): void {
  describe('the kept cases', () => {
    const cases = keptCases().filter((_, n) => n % PARTS === part);

    it.each(cases)('$name', ({ history: one, plant }) => {
      allHolds(one);
      if (plant === undefined) return;
      if (!isFault(plant)) throw new RangeError(`no planted fault ${plant}`);
      expect(checkHistory(one, planted(plant)).violations).not.toEqual([]);
    });
  });

  describe('generated histories', () => {
    const counts = noCounts();
    const seeds = [1, 2, 3, 4, 5, 6].flatMap((n) => FROM.map((from) => [6 * part + n, from]));

    it.each(seeds)('nothing is spent past a limit, seed %i from %i on', async (seed, from) => {
      const ofSeed = seed % 6 === 0 ? OF_PART - 5 * EACH : EACH;
      const numRuns = Math.min(7, ofSeed - from);
      const before = counts.histories;
      await fc.assert(
        fc.property(history, (one) => countHistory(counts, one, allHolds(one))),
        // the path is where among the histories of the seed it begins
        { seed, path: String(from), numRuns },
      );
      expect(counts.histories - before).toBe(numRuns);
    });

    it('were looked at, with a watchdog and without one, and raises were allowed and refused', () => {
      expect(counts.histories).toBe(OF_PART);
      expect(counts.moments).toBeGreaterThan(300 * OF_PART);
      expect(counts.months).toBeGreaterThan(3 * OF_PART);
      expect(counts.asked).toBeGreaterThan(OF_PART);
      expect(counts.watchdogHistories).toBeGreaterThan(0.35 * OF_PART);
      expect(counts.watchdogHistories).toBeLessThan(0.65 * OF_PART);
      expect(counts.raiseAllowed).toBeGreaterThan(0.8 * OF_PART);
      expect(counts.raiseRefused).toBeGreaterThan(0.5 * OF_PART);
      expect(counts.nearLimit).toBeGreaterThan(0);
      // a month above its limit has a cause that no guard could prevent
      expect(counts.overLimitCauses.not_explained).toBe(0);
    });
  });
}
