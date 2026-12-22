// Registers the tests of `anomaly`: every case of its file, the edges of the window day by day, and
// what must hold between calls. `anomaly.test.ts` (happy-dom) and `anomaly.node.test.ts` (node) both
// call it.
import { beforeEach, describe, expect, it } from 'vitest';
import { anomaly } from '../src/index.ts';
import { CASES } from './cases/anomaly.ts';
import { manyRows, row } from './cases/series.ts';
import { registerCases } from './cases-run.ts';

const DAY = '2026-03-31';
/** The day `offset` days after `DAY`. */
const dayAt = (offset: number) =>
  new Date(Date.parse(DAY) + offset * 86400000).toISOString().slice(0, 10);

export function registerAnomalyTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('anomaly', () => {
    registerCases(anomaly, CASES, windowType);

    it.each([1, 2, 7, 28, 400])('has every day of a window of %i days as a point', (size) => {
      // Every point is needed, so a day left out shows at once whether it was one.
      const p = { window: size, minPoints: size, threshold: 3.5 };
      const first = -size - 2;
      const all = manyRows(dayAt(first), size + 5, () => ({ clicks: 10 }));
      const needed: number[] = [];
      for (let offset = first; offset <= 2; offset += 1) {
        const days = all.filter((_, i) => i !== offset - first);
        const { state } = anomaly({ id: 's', days }, 'clicks', DAY, p);
        if (state === 'insufficient_data') needed.push(offset);
      }
      // From the first day of the window to the day itself, which gives x and is no point.
      expect(needed).toEqual(Array.from({ length: size + 1 }, (_, i) => i - size));
    });

    it.each([-29, 0, 1])('a row %i days from the day is no point', (offset) => {
      const points = manyRows(dayAt(-28), 14, () => ({ clicks: 10 }));
      const days = [...points.slice(1), row(dayAt(offset), { clicks: 10 })];
      const x = offset === 0 ? [] : [row(DAY, { clicks: 10 })];
      const answer = (rows: typeof days) => anomaly({ id: 's', days: rows }, 'clicks', DAY).state;
      expect(answer([...days, ...x])).toBe('insufficient_data');
      expect(answer([...points, row(DAY, { clicks: 10 })])).toBe('normal');
    });

    it.each([0, 1, 1000, 1e12])('the median does not depend on the day itself, x is %d', (x) => {
      const points = manyRows(dayAt(-20), 20, (i) => ({ spendMinor: 100 + i }));
      const days = [...points, row(DAY, { spendMinor: x })];
      expect(anomaly({ id: 's', days }, 'spend', DAY).median).toBe(109.5);
    });

    it('gives a new object and leaves the series and p as they are', () => {
      const days = manyRows(dayAt(-14), 15, (i) => ({ spendMinor: 1000 + i })).reverse();
      const series = { id: 's', days };
      const p = { window: 28, minPoints: 14, threshold: 3.5 };
      const before = structuredClone({ series, p });
      const first = anomaly(series, 'spend', DAY, p);
      expect(anomaly(series, 'spend', DAY)).toStrictEqual(first);
      expect(anomaly(series, 'spend', DAY, p)).not.toBe(first);
      first.score = 9;
      expect({ series, p }).toStrictEqual(before);
    });
  });
}
