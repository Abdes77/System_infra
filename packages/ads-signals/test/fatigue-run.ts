// Registers the tests of `fatigue`: every case of its file, the z of the spec's table, the edges of
// both windows day by day, and what must hold between calls. `fatigue.test.ts` (happy-dom) and
// `fatigue.node.test.ts` (node) both call it.
import { beforeEach, describe, expect, it } from 'vitest';
import { fatigue } from '../src/index.ts';
import { round6, twoShareZ } from '../src/number.ts';
import { CASES } from './cases/fatigue.ts';
import { row } from './cases/series.ts';
import { registerCases } from './cases-run.ts';

const TODAY = '2026-06-29';
/** The day `offset` days after `TODAY`. */
const dayAt = (offset: number) =>
  new Date(Date.parse(TODAY) + offset * 86400000).toISOString().slice(0, 10);

/** The rows of the spec's table that name a z: recent and before, impressions and clicks. */
const Z_ROWS: [number, number, number, number, z: number][] = [
  [5000, 50, 20000, 400, -4.757053],
  [5000, 70, 20000, 400, -2.793982],
  [5000, 71, 20000, 400, -2.698035],
  [2000, 28, 6000, 120, -1.724511],
  [5000, 0, 20000, 0, 0],
  [13683, 138, 39909, 575, -3.808041],
];

export function registerFatigueTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('fatigue', () => {
    registerCases(fatigue, CASES, windowType);

    it.each(Z_ROWS)('%i, %i after %i, %i has a z of %d', (tries, hits, triesB, hitsB, z) => {
      const found = twoShareZ({ tries: triesB, hits: hitsB }, { tries, hits });
      expect(round6(found.z)).toBe(z);
    });

    it.each([
      [7, 21],
      [1, 1],
      [3, 1],
      [1, 30],
      [400, 400],
    ])('counts each day in the right one of windows of %i and %i days', (recent, before) => {
      const p = { recent, before, drop: 0.3, minImpressions: 1, z: 2.33 };
      const found: Record<string, number[]> = { recentRate: [], beforeRate: [], both: [] };
      for (let offset = -recent - before - 2; offset <= 2; offset += 1) {
        // The only row: it shows in the rate of its window.
        const days = [row(dayAt(offset), { impressions: 100, clicks: 10 })];
        const { recentRate, beforeRate } = fatigue({ id: 's', days }, TODAY, p);
        if (recentRate !== null) found.recentRate?.push(offset);
        if (beforeRate !== null) found.beforeRate?.push(offset);
        if (recentRate !== null && beforeRate !== null) found.both?.push(offset);
      }
      const upTo = (last: number, count: number) =>
        Array.from({ length: count }, (_, i) => last - count + 1 + i);
      expect(found).toEqual({
        recentRate: upTo(-1, recent),
        beforeRate: upTo(-recent - 1, before),
        both: [],
      });
    });

    it('gives a new object and leaves the series and p as they are', () => {
      const days = [
        row(dayAt(-1), { impressions: 5000, clicks: 50 }),
        row(dayAt(-8), { impressions: 20000, clicks: 400 }),
      ];
      const series = { id: 's', days };
      const p = { recent: 7, before: 21, drop: 0.3, minImpressions: 2000, z: 2.33 };
      const before = structuredClone({ series, p });
      const first = fatigue(series, TODAY, p);
      expect(first.tired).toBe(true);
      expect(fatigue(series, TODAY)).toStrictEqual(first);
      expect(fatigue(series, TODAY, p)).not.toBe(first);
      first.recentRate = 9;
      expect({ series, p }).toStrictEqual(before);
    });
  });
}
