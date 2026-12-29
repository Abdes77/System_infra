// The arithmetic of baseline and forecast: a sample of values or old totals become the figures of a
// goal, and a goal with these figures becomes the forecast of `@erp/experiment-rules` (design part
// 43). Pure: it reads no database and no clock.
import {
  type ForecastInput,
  forecast,
  type GoalRules,
  type Key,
  type Total,
} from '@erp/experiment-rules';

export interface BaselineFigures {
  n: number;
  /** Of the values after the cut at `capMinor`, zeros included. */
  mean: number;
  /** Their standard deviation, with `n` below the line. */
  spread: number;
  /** The share of values that are not zero. */
  hitShare: number | null;
  capMinor: number | null;
  uncutCapMinor: number | null;
  /** The mean of the values cut at `uncutCapMinor`. */
  uncutBaseline: number | null;
  unitsPerDay: number;
  littleHistory: boolean;
}

/** Below this many values the history is little. */
const LITTLE_HISTORY = 50;

const little = (n: number) => n < LITTLE_HISTORY;

/** Nearest rank: the value at place `ceil(percent × k / 100)` of `ordered`; 1 at the least. */
function capOf(ordered: readonly number[], percent: number): number {
  const place = Math.ceil((percent * ordered.length) / 100);
  return Math.max(1, ordered[place - 1] ?? 1);
}

const sumOf = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0);
const meanOf = (values: readonly number[]) =>
  values.length === 0 ? 0 : sumOf(values) / values.length;

/** Values of an amount before any cut, or of a share (0 or 1). */
export function figuresOfSample(
  measure: 'share' | 'amount',
  values: readonly number[],
  unitsPerDay: number,
): BaselineFigures {
  const n = values.length;
  const hits = values.filter((value) => value !== 0);
  if (measure === 'share') {
    // The same arithmetic as for old totals, so that both give the same figures.
    const sum = sumOf(values);
    return figuresOfTotals({ n, sum, squares: sum, hits: hits.length }, unitsPerDay);
  }
  const ordered = hits.sort((x, y) => x - y);
  const capMinor = capOf(ordered, 90);
  const uncutCapMinor = Math.max(capMinor, capOf(ordered, 99));
  const cut = values.map((value) => Math.min(value, capMinor));
  const mean = meanOf(cut);
  return {
    n,
    mean,
    spread: Math.sqrt(meanOf(cut.map((value) => (value - mean) ** 2))),
    hitShare: n === 0 ? 0 : ordered.length / n,
    capMinor,
    uncutCapMinor,
    uncutBaseline: meanOf(values.map((value) => Math.min(value, uncutCapMinor))),
    unitsPerDay,
    littleHistory: little(n),
  };
}

/** Old totals of one goal: no percentile can be read from them, so the three members of the caps are null. */
export function figuresOfTotals(total: Total, unitsPerDay: number): BaselineFigures {
  const { n, sum, squares, hits } = total;
  const mean = n === 0 ? 0 : sum / n;
  return {
    n,
    mean,
    // Rounding can leave the difference a little below 0.
    spread: n === 0 ? 0 : Math.sqrt(Math.max(0, squares / n - mean * mean)),
    hitShare: n === 0 ? 0 : hits / n,
    capMinor: null,
    uncutCapMinor: null,
    uncutBaseline: null,
    unitsPerDay,
    littleHistory: little(n),
  };
}

/** No paying company yet: one seat costs `seatMinor` a month, `payShare` of the units are expected to pay, over `days` days. */
export function figuresWithoutPayers(input: {
  seatMinor: number;
  payShare: number;
  days: number;
  unitsPerDay: number;
  n: number;
}): BaselineFigures {
  const { seatMinor, payShare, days, unitsPerDay, n } = input;
  const seat = (seatMinor * days) / 30;
  const capMinor = Math.max(1, Math.round(20 * seat));
  const mean = payShare * seat;
  return {
    n,
    mean,
    spread: Math.sqrt(payShare * (1 - payShare)) * seat,
    hitShare: payShare,
    capMinor,
    uncutCapMinor: Math.max(capMinor, Math.round(100 * seat)),
    uncutBaseline: mean,
    unitsPerDay,
    littleHistory: little(n),
  };
}

/** A goal of a test as far as the forecast needs it. */
export type ForecastGoal = GoalRules & { afterHours: number };

/** The input of `forecast` for the two versions compared; null where no forecast can be made. */
export function forecastInputOf(
  goal: ForecastGoal,
  figures: BaselineFigures,
  shares: Partial<Record<Key, number>>,
): ForecastInput | null {
  const { measure, better, baseline, tolerance, uncutBaseline, afterHours } = goal;
  if (measure === 'rate' || baseline === 0 || figures.unitsPerDay === 0) return null;
  // Units that all have one value, such as a history in which nobody paid, say nothing of how much
  // values differ: with a spread of 0 every lead would be proven at once.
  if (figures.spread === 0) return null;
  const own = shares.a ?? 0;
  const challengers = (['b', 'c', 'd'] as const)
    .map((key) => shares[key] ?? 0)
    .filter((share) => share > 0);
  if (own <= 0 || challengers.length === 0) return null;
  // The smallest challenger needs the longest: it decides.
  const smallest = Math.min(...challengers);
  const both = own + smallest;
  const hitShare = measure === 'amount' ? figures.hitShare : null;
  return {
    goal: { measure, better, baseline, tolerance, uncutBaseline },
    spread: figures.spread,
    share: smallest / both,
    unitsPerDay: (figures.unitsPerDay * both) / (own + sumOf(challengers)),
    afterHours,
    ...(hitShare ? { hitShare } : {}),
    challengers: challengers.length,
  };
}

export interface StoredForecast {
  daysFor20: number | null;
  daysFor50: number | null;
  codes: readonly 'little_history'[];
  at: string;
}

export function forecastOf(
  goal: ForecastGoal,
  figures: BaselineFigures,
  shares: Partial<Record<Key, number>>,
  now: Date,
): StoredForecast {
  const input = forecastInputOf(goal, figures, shares);
  const days = input ? forecast(input) : { daysFor20: null, daysFor50: null };
  return {
    ...days,
    codes: figures.littleHistory ? ['little_history'] : [],
    at: now.toISOString(),
  };
}
