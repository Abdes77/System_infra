// What a kind measured before any test (track TAB4): whether its answer can be used, and how long a
// test takes by it. It stands in for the history a first test does not have, in the forecast and
// nowhere else: only days leave `forecastOfPast`. An answer is taken whole or not at all, and nothing
// in it is repaired. Pure: no database and no clock.
import type { Goal } from '@erp/experiments';
import { z } from 'zod';
import {
  type BaselineFigures,
  figuresOfTotals,
  forecastOf,
  type StoredForecast,
} from '../baseline.ts';
import { baselineSince } from '../tenant-baseline.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** The most rows a kind reads. */
const MOST_ROWS = 5_000;
/** Older figures say what was normal, not what is. */
const STALE_DAYS = 30;
/** Fewer days do not hold a whole week. */
const LEAST_DAYS = 7;
/** How far two sums may lie apart, as a part of them, and still be the same: it is rounding. */
const ROUNDING = 1e-9;

/** The units a kind is asked for: those that came from `from` up to `until`, the newest `rows`. */
export interface PastWindow {
  from: Date;
  /** A younger unit has no result yet. */
  until: Date;
  rows: number;
}

/** The units that came from `from` up to `until` (ISO, UTC), with their results after the goal's time. */
export interface PastFigures {
  /** Each unit once, as a test of the kind would count it. */
  n: number;
  /** Of an amount each result is cut at the goal's `capMinor`. */
  sum: number;
  squares: number;
  /** The results that are not 0. */
  hits: number;
  from: string;
  /** When the newest of these units came, not the end of the window: it tells their age. */
  until: string;
}

/** Why there are no past figures to use; `fewer`: the ended tests have as many units or more. */
export type PastCode =
  | 'absent'
  | 'stale'
  | 'zero'
  | 'few'
  | 'fewer'
  | 'malformed'
  | 'failed'
  | 'slow';

/** What a kind is asked for; null when no unit of the last 180 days can have its result yet. */
export function pastWindow({ afterHours }: Goal, now: Date): PastWindow | null {
  const from = baselineSince(now);
  const until = new Date(now.getTime() - afterHours * HOUR);
  return until > from ? { from, until, rows: MOST_ROWS } : null;
}

const count = z.int().min(0);
const total = z.number().min(0);
const time = z.iso.datetime();
const FIGURES = z.strictObject({
  n: count,
  sum: total,
  squares: total,
  hits: count,
  from: time,
  until: time,
});

/** Whether results that are all 0 or more, `hits` of them more than 0, can have these sums. */
function canBelong({ n, sum, squares, hits }: PastFigures, { measure, capMinor }: Goal): boolean {
  if (hits > n) return false;
  if (measure === 'share') return sum === hits && squares === hits;
  if (sum === 0 || hits === 0) return sum === 0 && squares === 0 && hits === 0;
  // The mean of the results weighted by themselves: from their plain mean up to the largest one.
  const weighted = squares / sum;
  const most = Math.min(capMinor ?? Number.POSITIVE_INFINITY, sum);
  return weighted >= (sum / hits) * (1 - ROUNDING) && weighted <= most * (1 + ROUNDING);
}

/** The figures of a kind's answer, or why it cannot be used. */
export function pastFigures(
  answer: PastFigures | null,
  goal: Goal,
  window: PastWindow,
): { figures: BaselineFigures } | { none: PastCode } {
  if (answer === null) return { none: 'absent' };
  const { data } = FIGURES.safeParse(answer);
  if (!data) return { none: 'malformed' };
  const [from, until] = [Date.parse(data.from), Date.parse(data.until)];
  const isInside = window.from.getTime() <= from && from <= until && until <= +window.until;
  if (!isInside || !canBelong(data, goal)) return { none: 'malformed' };

  if (+window.until - until > STALE_DAYS * DAY) return { none: 'stale' };
  const days = (until - from) / DAY;
  const { n, sum, squares, hits } = data;
  // As of ended tests, a part of a day counts as a day.
  const figures = figuresOfTotals({ n, sum, squares, hits }, n / Math.max(1, days));
  // The rounding of large sums must not look like a spread: with next to none every lead is proven.
  const areEqual = figures.spread ** 2 <= figures.mean ** 2 * ROUNDING;
  if (n === 0 || hits === 0 || areEqual) return { none: 'zero' };
  // The newest units of a busy subject can all lie in less than a week.
  const isShort = days < LEAST_DAYS && n < window.rows;
  return figures.littleHistory || isShort ? { none: 'few' } : { figures };
}

const longer = (x: number | null, y: number | null): number | null =>
  x === null || y === null ? null : Math.max(x, y);

/**
 * The longer of two forecasts: with the goal's own baseline, and with the mean of the past figures in
 * its place, because a kind that expects ten times what is normal would else look quick. The mean
 * stays here: in a stored goal it would move the band of `no_difference`, and so verdicts.
 */
export function forecastOfPast(
  goal: Goal,
  figures: BaselineFigures,
  shares: Parameters<typeof forecastOf>[2],
  now: Date,
): StoredForecast {
  const expected = forecastOf(goal, figures, shares, now);
  const measured = forecastOf({ ...goal, baseline: figures.mean }, figures, shares, now);
  return {
    ...expected,
    daysFor20: longer(expected.daysFor20, measured.daysFor20),
    daysFor50: longer(expected.daysFor50, measured.daysFor50),
  };
}
