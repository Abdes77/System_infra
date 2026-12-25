// How many days a test needs to prove a lead of 20 and of 50 percent (rules section 6, Q43.706).
import { fail, isAmount, isCount } from './check.ts';
import {
  MAX_FORECAST_DAYS,
  MIN_AMOUNT_HITS,
  MIN_SHARE_HITS,
  MIN_UNITS,
  WINNER_ERROR,
} from './constants.ts';
import type { ForecastInput } from './contract.ts';
import { boundOf, checkGoal } from './lead.ts';

const FN = 'forecast';

/** `x` rounded up; what a division left above a whole number (250.00000000000006) does not count. */
const wholeUp = (x: number): number => Math.ceil(x * (1 - 1e-12));

function checkInput(input: ForecastInput): void {
  const { goal, share, hitShare, challengers } = input;
  checkGoal(FN, 'goal', goal);
  if (goal.measure === 'share' && goal.baseline > 1) fail(FN, 'goal.baseline');
  if (!isAmount(input.spread)) fail(FN, 'spread');
  if (!isAmount(share) || share === 0 || share >= 1) fail(FN, 'share');
  if (!isAmount(input.unitsPerDay)) fail(FN, 'unitsPerDay');
  if (!isAmount(input.afterHours)) fail(FN, 'afterHours');
  if (hitShare !== undefined && (!isAmount(hitShare) || hitShare === 0 || hitShare > 1)) {
    fail(FN, 'hitShare');
  }
  if (challengers !== undefined && (!isCount(challengers) || challengers === 0)) {
    fail(FN, 'challengers');
  }
}

/** The units below which `enough` of the lead cannot be expected to hold. */
function leastUnits({ goal, spread, share, hitShare }: ForecastInput): number {
  const { measure, baseline } = goal;
  const rarer = Math.min(share, 1 - share);
  const byUnits = MIN_UNITS / rarer;
  if (measure === 'share') {
    return Math.max(byUnits, MIN_SHARE_HITS / (rarer * Math.min(baseline, 1 - baseline)));
  }
  // Without `hitShare` the least one that this mean and spread allow, m² / (m² + sd²): never too short.
  const hits = hitShare ?? 1 / (1 + (spread / baseline) ** 2);
  return Math.max(byUnits, MIN_AMOUNT_HITS / (rarer * hits));
}

/** The days until a lead of `lead` is proven; null above 3,650. */
function daysFor(input: ForecastInput, lead: number): number | null {
  const { spread, share, unitsPerDay, afterHours, challengers = 1 } = input;
  const w = 4 * share * (1 - share);
  const deviation =
    w * Math.sqrt((spread ** 2 + lead ** 2) / share + spread ** 2 / (1 - share) - lead ** 2);
  const isProven = (units: number) =>
    w * lead >= boundOf(units, deviation, WINNER_ERROR / challengers);
  const daysOf = (units: number) => wholeUp(units / unitsPerDay + afterHours / 24);

  // The bound falls with more units: double until it is proven, then close in on the first number that is.
  let proven = wholeUp(leastUnits(input));
  if (!isProven(proven)) {
    let short = proven;
    do {
      short = proven;
      proven *= 2;
      if (daysOf(short) > MAX_FORECAST_DAYS || proven > Number.MAX_SAFE_INTEGER) return null;
    } while (!isProven(proven));
    while (proven - short > 1) {
      const middle = Math.floor((short + proven) / 2);
      if (isProven(middle)) proven = middle;
      else short = middle;
    }
  }
  const days = daysOf(proven);
  return days > MAX_FORECAST_DAYS ? null : days;
}

export function forecast(input: ForecastInput): {
  daysFor20: number | null;
  daysFor50: number | null;
} {
  checkInput(input);
  const { baseline } = input.goal;
  if (input.unitsPerDay === 0 || baseline === 0) return { daysFor20: null, daysFor50: null };
  return {
    daysFor20: daysFor(input, 0.2 * baseline),
    daysFor50: daysFor(input, 0.5 * baseline),
  };
}
