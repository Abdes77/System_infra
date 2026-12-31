// How far a challenger is ahead of `a`, with bounds that hold at every look (rules section 2, Q43.702).
import { fail, isAmount, isCount, ofKey } from './check.ts';
import { BOUND_UNITS, MIN_AMOUNT_HITS, MIN_SHARE_HITS, MIN_UNITS } from './constants.ts';
import type { GoalRules, Key, Lead, StageTotals, Total } from './contract.ts';

/** How far n · squares may stay below sum², or the expected hits below 15, as a part of it: more is no rounding. */
const ROUNDING = 1e-9;

/**
 * R: how far the mean of `units` values with standard deviation `spread` may lie from the true one, at every
 * look at once, except with the chance `error` on each side. It falls with more units.
 */
export function boundOf(units: number, spread: number, error: number): number {
  const depth = -2 * Math.log(2 * error);
  const rate = (depth + Math.log(1 + depth)) / BOUND_UNITS;
  const x = units * rate + 1;
  return (
    spread *
    Math.sqrt(((2 * x) / (units * units * rate)) * Math.log(1 + Math.sqrt(x) / (2 * error)))
  );
}

/** Refuses a goal that has no lead or a figure no goal can have; `at` is its path. */
export function checkGoal(fn: string, at: string, goal: GoalRules): void {
  if (goal.measure !== 'share' && goal.measure !== 'amount') fail(fn, `${at}.measure`);
  if (goal.better !== 'more' && goal.better !== 'less') fail(fn, `${at}.better`);
  if (!isAmount(goal.baseline)) fail(fn, `${at}.baseline`);
  if (!isAmount(goal.tolerance)) fail(fn, `${at}.tolerance`);
  if (goal.uncutBaseline !== null && !isAmount(goal.uncutBaseline)) fail(fn, `${at}.uncutBaseline`);
}

/** The first member of a total that cannot be, or null. */
function wrongMember(total: Total, isShare: boolean): keyof Total | null {
  const { n, sum, squares, hits } = total;
  if (!isCount(n)) return 'n';
  if (!isCount(hits) || hits > n) return 'hits';
  if (!isAmount(sum) || (n === 0 && sum > 0) || (isShare && sum > n)) return 'sum';
  if (!isAmount(squares) || (n === 0 && squares > 0)) return 'squares';
  const square = sum * sum;
  if (n * squares < square * (1 - ROUNDING)) return 'squares';
  // A square too large to hold compares as equal to a product too large to hold: the same question, divided.
  return square === Number.POSITIVE_INFINITY && squares / sum < (sum / n) * (1 - ROUNDING)
    ? 'squares'
    : null;
}

/** The units of both versions in the stages where both have a share, and the sums of their `g` and `w`. */
interface Sums {
  unitsA: number;
  unitsKey: number;
  hitsA: number;
  hitsKey: number;
  g: number;
  squares: number;
  w: number;
}

function sumsOf(
  fn: string,
  at: string,
  stages: readonly StageTotals[],
  key: Key,
  baseline: number,
  isShare: boolean,
): Sums {
  // Single numbers, not members of one object: each sum of an object's member would make a new number object.
  let unitsA = 0;
  let unitsKey = 0;
  let hitsA = 0;
  let hitsKey = 0;
  let g = 0;
  let squares = 0;
  let w = 0;
  for (let i = 0; i < stages.length; i += 1) {
    const { shares, totals } = stages[i] as StageTotals;
    const shareA = shares.a ?? 0;
    const shareKey = ofKey(shares, key) ?? 0;
    if (!isAmount(shareA)) fail(fn, `${at}[${i}].shares.a`);
    if (!isAmount(shareKey)) fail(fn, `${at}[${i}].shares.${key}`);
    const a = totals.a;
    const own = ofKey(totals, key);
    const wrongA = a ? wrongMember(a, isShare) : null;
    if (wrongA) fail(fn, `${at}[${i}].totals.a.${wrongA}`);
    const wrongOwn = own ? wrongMember(own, isShare) : null;
    if (wrongOwn) fail(fn, `${at}[${i}].totals.${key}.${wrongOwn}`);
    if (shareA === 0 || shareKey === 0) continue;

    const q = shareKey / (shareKey + shareA);
    const rest = shareA / (shareKey + shareA);
    // With w = 4q(1 − q) the factors w / q and −w / (1 − q) are 4(1 − q) and −4q.
    if (a) {
      const factor = -4 * q;
      unitsA += a.n;
      hitsA += a.hits;
      g += factor * (a.sum - a.n * baseline);
      squares += factor * factor * (a.squares + baseline * (a.n * baseline - 2 * a.sum));
      w += 4 * q * rest * a.n;
    }
    if (own) {
      const factor = 4 * rest;
      unitsKey += own.n;
      hitsKey += own.hits;
      g += factor * (own.sum - own.n * baseline);
      squares += factor * factor * (own.squares + baseline * (own.n * baseline - 2 * own.sum));
      w += 4 * q * rest * own.n;
    }
  }
  return { unitsA, unitsKey, hitsA, hitsKey, g, squares, w };
}

/** Whether both versions have the units, and the hits, below which no difference counts. */
function isEnough(sums: Sums, isShare: boolean, baseline: number): boolean {
  const units = Math.min(sums.unitsA, sums.unitsKey);
  if (units < MIN_UNITS) return false;
  // Expected hits, not the real ones: a version without any hit must be able to show that it is worse.
  if (isShare) {
    // 1 − 0.8 is a hair below 0.2: without the rounding 75 units would be too few at 80 % and enough at 20 %.
    return units * Math.min(baseline, 1 - baseline) >= MIN_SHARE_HITS * (1 - ROUNDING);
  }
  return Math.min(sums.hitsA, sums.hitsKey) >= MIN_AMOUNT_HITS;
}

/** `leadOf` for a goal that is checked already; a refusal names `fn` and paths that begin with `at`. */
export function leadAt(
  fn: string,
  at: string,
  stages: readonly StageTotals[],
  goal: GoalRules,
  key: Key,
  error: number,
  uncut?: readonly StageTotals[],
): Lead {
  const { baseline, uncutBaseline } = goal;
  const isShare = goal.measure === 'share';
  const sign = goal.better === 'less' ? -1 : 1;
  const sums = sumsOf(fn, at, stages, key, baseline, isShare);
  const second =
    uncut && !isShare && uncutBaseline !== null
      ? sumsOf(fn, 'uncut', uncut, key, uncutBaseline, false)
      : null;
  const units = sums.unitsA + sums.unitsKey;
  if (units === 0) return { units: 0, lead: 0, low: 0, high: 0, enough: false, uncutLead: null };

  const mean = sums.g / units;
  // Rounding can take the variance of equal values below 0.
  const spread = Math.sqrt(Math.max(0, sums.squares / units - mean * mean));
  const weight = sums.w / units;
  const lead = (sign * mean) / weight;
  const reach = boundOf(units, spread, error) / weight;
  // Other units than in `stages`: the two totals were not read together and say nothing about each other.
  const isSecondOfSame =
    second !== null && second.unitsA === sums.unitsA && second.unitsKey === sums.unitsKey;
  return {
    units,
    lead,
    low: lead - reach,
    high: lead + reach,
    enough: isEnough(sums, isShare, baseline),
    uncutLead: isSecondOfSame ? (sign * second.g) / second.w : null,
  };
}

/** 5.2: how far challenger `key` is ahead of `a`, in the goal's own unit (divided by the mean of w); positive is better, whatever `better` says. */
export function leadOf(
  stages: readonly StageTotals[],
  goal: GoalRules,
  key: Key,
  error: number,
  uncut?: readonly StageTotals[],
): Lead {
  const fn = 'leadOf';
  checkGoal(fn, 'goal', goal);
  if (key !== 'b' && key !== 'c' && key !== 'd') fail(fn, 'key');
  if (!isAmount(error) || error === 0 || error >= 0.5) fail(fn, 'error');
  return leadAt(fn, 'stages', stages, goal, key, error, uncut);
}
