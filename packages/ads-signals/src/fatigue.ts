// Whether the click rate of an ad has dropped for real (spec Q41.208).
import { type CheckedDay, dayAt, paramsAt, seriesAt } from './check.ts';
import { dayNumber } from './day.ts';
import { addWhole, round6, twoShareZ } from './number.ts';
import type { Series, Trial } from './types.ts';

/**
 * Impressions and clicks of the rows from day number `first` to `last`, both included. The sums are
 * cut, not the days: a click may be reported a day after its impression.
 */
function shown(fn: string, rows: readonly CheckedDay[], first: number, last: number): Trial {
  let tries = 0;
  let hits = 0;
  for (const row of rows) {
    if (row.n < first || row.n > last) continue;
    tries = addWhole(fn, 'series.days', tries, row.impressions);
    hits = addWhole(fn, 'series.days', hits, row.clicks);
  }
  return { tries, hits: Math.min(hits, tries) };
}

const clickRate = ({ tries, hits }: Trial): number | null =>
  tries === 0 ? null : round6(hits / tries);

export function fatigue(
  series: Series,
  today: string,
  p?: { recent: number; before: number; drop: number; minImpressions: number; z: number },
): { tired: boolean; recentRate: number | null; beforeRate: number | null } {
  const fn = 'fatigue';
  const rows = seriesAt(fn, series);
  const at = dayNumber(dayAt(fn, 'today', today));
  const { recent, before, drop, minImpressions, z } = paramsAt(fn, p);

  // The figures of today are not complete, so today is in neither window.
  const late = shown(fn, rows, at - recent, at - 1);
  const early = shown(fn, rows, at - recent - before, at - recent - 1);
  const recentRate = clickRate(late);
  const beforeRate = clickRate(early);
  const tired =
    recentRate !== null &&
    beforeRate !== null &&
    late.tries >= minImpressions &&
    early.tries >= minImpressions &&
    // The drop is judged on the rates that are returned, z on the unrounded ones.
    recentRate <= round6((1 - drop) * beforeRate) &&
    round6(twoShareZ(early, late).z) <= -round6(z);
  return { tired, recentRate, beforeRate };
}
