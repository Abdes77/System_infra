// Whether a day stands out from the days before it (spec Q41.207).
import { type CheckedDay, dayAt, fail, paramsAt, seriesAt } from './check.ts';
import { dayNumber } from './day.ts';
import { round6 } from './number.ts';
import type { Metric, Series } from './types.ts';

/** Makes the median absolute deviation of normally spread values comparable to a standard deviation. */
const MAD_TO_DEVIATION = 0.6745;

/** The value of a row, `null` when its divisor is 0. */
type ValueOf = (row: CheckedDay) => number | null;

const quotient = (dividend: number, divisor: number): number | null =>
  divisor === 0 ? null : dividend / divisor;

function metricAt(fn: string, metric: unknown): ValueOf {
  switch (metric) {
    case 'spend':
      return (row) => row.spendMinor;
    case 'clicks':
      return (row) => row.clicks;
    case 'leads':
      return (row) => row.leads;
    case 'costPerClick':
      return (row) => quotient(row.spendMinor, row.clicks);
    case 'clickRate':
      return (row) => quotient(row.clicks, row.impressions);
    default:
      return fail(fn, 'metric');
  }
}

/** The middle two values, or the middle one twice; `values` holds at least one. */
function middleOf(values: readonly number[]): [lower: number, upper: number] {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  const upper = sorted[half] as number;
  return [sorted.length % 2 === 1 ? upper : (sorted[half - 1] as number), upper];
}

const mean = ([lower, upper]: readonly [number, number]): number => (lower + upper) / 2;

/** The score of a value that lies `away` from the median, in deviations, unrounded. */
function scoreOf(away: number, median: number, mad: number, threshold: number): number {
  if (round6(mad) !== 0) return (MAD_TO_DEVIATION * away) / mad;
  // At least half of the points are equal, so there is no spread to measure by: more than half the
  // median away stands out.
  if (round6(Math.abs(away)) <= round6(median / 2)) return 0;
  return away < 0 ? -threshold : threshold;
}

export function anomaly(
  series: Series,
  metric: Metric,
  day: string,
  p?: { window: number; minPoints: number; threshold: number },
): {
  state: 'normal' | 'high' | 'low' | 'insufficient_data';
  score: number | null;
  median: number | null;
} {
  const fn = 'anomaly';
  const rows = seriesAt(fn, series);
  const measure = metricAt(fn, metric);
  const at = dayNumber(dayAt(fn, 'day', day));
  const { window, minPoints, threshold } = paramsAt(fn, p);

  let x: number | null = null;
  const points: number[] = [];
  for (const row of rows) {
    if (row.n < at - window || row.n > at) continue;
    const value = measure(row);
    if (row.n === at) x = value;
    else if (value !== null) points.push(value);
  }
  if (x === null || points.length < minPoints) {
    return { state: 'insufficient_data', score: null, median: null };
  }
  const middle = middleOf(points);
  const [lower, upper] = middle;
  const median = mean(middle);
  // The mean of two large values with parts is rounded, at worst by as much as they lie apart. Every
  // distance to it gets back what it lost.
  const lost = mean([lower - median, upper - median]);
  const away = (value: number) => value - median - lost;
  const mad = mean(middleOf(points.map((point) => Math.abs(away(point)))));
  const score = round6(scoreOf(away(x), median, mad, threshold));
  const limit = round6(threshold);
  let state: 'normal' | 'high' | 'low' = 'normal';
  if (score >= limit) state = 'high';
  else if (score <= -limit) state = 'low';
  return { state, score, median: round6(median) };
}
