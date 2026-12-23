// @vitest-environment node
// Stories over the end of a month, told with the sums as they are and with those of before (`toldTwice`): no
// calendar month ends over the total by what the guard allowed (Q41.114; `story-guard.ts`), nor by what the
// watchdog let run (Q41.123; `story-watch.ts`).
import { describe, expect, it } from 'vitest';
import { now as is, old, toldTwice, watchBefore } from './month-inputs.ts';
import { guardStory, isSameGuard } from './story-guard.ts';
import { isSameWatch, watchStory } from './story-watch.ts';

describe('stories over a month end', () => {
  it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])(
    'no month ends over the total; by the sum of two months some do: 30 stories, part %i',
    (part) => {
      const seeds = Array.from({ length: 30 }, (_, n) => 30 * part + n + 1);
      const told = seeds.map((seed) =>
        toldTwice(is.guardChanges, old.guardChanges, isSameGuard, (guard) => ({
          seed,
          ...guardStory(seed, guard),
        })),
      );
      const now = told.map((one) => one.now);
      const sum = (key: 'held' | 'raised') => now.reduce((all, one) => all + one[key], 0);
      expect(now.filter(({ isOver }) => isOver).map(({ seed }) => seed)).toEqual([]);
      expect(sum('held')).toBeGreaterThan(60);
      expect(sum('raised')).toBeGreaterThan(60);
      const before = told.map((one) => one.old);
      expect(before.filter(({ isOver }) => isOver).length).toBeGreaterThan(0);
      expect(before.every(({ held }) => held === 0)).toBe(true);
    },
  );
});

describe('stories with Kiritimati and Pago Pago', () => {
  it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])(
    'January never ends over the total; without the days to its end it does: 21 stories, part %i',
    (part) => {
      const seeds = Array.from({ length: 21 }, (_, n) => 21 * part + n + 1);
      const told = seeds.map((seed) =>
        toldTwice(
          is.watchSpend,
          watchBefore,
          isSameWatch,
          (watch) => ({ seed, ...watchStory(seed, watch) }),
          true,
        ),
      );
      const now = told.map((one) => one.now);
      expect(now.filter(({ isOver }) => isOver).map(({ seed }) => seed)).toEqual([]);
      const before = told.map((one) => one.old);
      expect(now.filter(({ paused }) => paused).length).toBeGreaterThan(4);
      expect(now.some(({ paused }) => !paused)).toBe(true);
      expect(before.filter(({ isOver }) => isOver).length).toBeGreaterThan(0);
    },
  );
});
