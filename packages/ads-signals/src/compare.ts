// Which of two shares is better, or that it is too early to say (spec Q41.208).
import { finiteAt, LIMIT, objectAt, paramsAt, wholeAt } from './check.ts';
import { LIFT, round6, twoShareZ } from './number.ts';
import type { Trial, Verdict } from './types.ts';

/** The longest test, in days. */
const MAX_DAYS = 1_000_000;

/** A checked trial with its hits cut to its tries. */
function trialAt(fn: string, path: string, value: unknown): Trial {
  const given = objectAt(fn, path, value);
  const tries = wholeAt(fn, `${path}.tries`, given.tries, 0, LIMIT);
  const hits = finiteAt(fn, `${path}.hits`, given.hits, 0, LIMIT);
  return { tries, hits: Math.min(hits, tries) };
}

/** Share b less share a in parts of the pooled share; its hits are lifted, because all of it is a ratio. */
function differenceOf(a: Trial, b: Trial): number {
  const hitsA = a.hits * LIFT;
  const hitsB = b.hits * LIFT;
  return (hitsB / b.tries - hitsA / a.tries) / ((hitsA + hitsB) / (a.tries + b.tries));
}

export function compareRates(
  a: Trial,
  b: Trial,
  days: number,
  p?: {
    minTries: number;
    minHits: number;
    minDays: number;
    maxDays: number;
    z: number;
    sameWithin: number;
  },
): { verdict: Verdict; z: number | null; difference: number | null } {
  const fn = 'compareRates';
  const first = trialAt(fn, 'a', a);
  const second = trialAt(fn, 'b', b);
  const ran = wholeAt(fn, 'days', days, 0, MAX_DAYS);
  const limits = paramsAt(fn, p);

  if (
    first.tries < limits.minTries ||
    second.tries < limits.minTries ||
    round6(first.hits + second.hits) < round6(limits.minHits) ||
    ran < limits.minDays
  ) {
    return { verdict: 'insufficient_data', z: null, difference: null };
  }
  const { z: exactZ, pooled } = twoShareZ(first, second);
  const z = round6(exactZ);
  // Against the pooled share, so that swapping a and b only turns the sign.
  const difference = pooled === 0 ? 0 : round6(differenceOf(first, second));
  const least = round6(limits.z);
  let verdict: Verdict = 'inconclusive';
  if (z >= least) verdict = 'b_better';
  else if (z <= -least) verdict = 'a_better';
  else if (ran < limits.maxDays) verdict = 'insufficient_data';
  else if (Math.abs(difference) < round6(limits.sameWithin)) verdict = 'no_difference';
  return { verdict, z, difference };
}
