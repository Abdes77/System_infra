// Counted failures: could so many of them fall on the new version by the draw alone?
import { lnGamma } from './student.ts';

/** A version goes back at this probability or below, and never for fewer than three units. */
const AT_MOST = 0.001;
const UNITS_LEAST = 3;
const OLD_MOST = 200;

function checkShare(share: number): void {
  if (!(share > 0 && share < 1)) throw new TypeError(`a share is between 0 and 1, not ${share}`);
}

/** The probability that at least `newUnits` of all units fall on the new version if both versions are
 * equal: binomial, right to 1e-9 up to 10,000 units. Rounded to 15 decimals, so that three of three at
 * a share of 0.1 are 0.001 and not a little more. */
export function splitByChance(newUnits: number, oldUnits: number, share: number): number {
  checkShare(share);
  for (const count of [newUnits, oldUnits]) {
    if (!(Number.isSafeInteger(count) && count >= 0)) {
      throw new TypeError(`units are a whole number from 0, not ${count}`);
    }
  }
  if (newUnits === 0) return 1;
  const all = newUnits + oldUnits;
  const odds = share / (1 - share);
  // The side of `newUnits` that does not hold the peak is summed: its terms only fall.
  const above = newUnits > (all + 1) * share;
  const first = above ? newUnits : newUnits - 1;
  const lnFirst =
    lnGamma(all + 1) -
    lnGamma(first + 1) -
    lnGamma(all - first + 1) +
    first * Math.log(share) +
    (all - first) * Math.log1p(-share);
  // The sum in parts of its first and largest term.
  let sum = 1;
  let term = 1;
  if (above) {
    for (let i = first; i < all && term > sum * 1e-17; i++) {
      term *= ((all - i) / (i + 1)) * odds;
      sum += term;
    }
  } else {
    for (let i = first; i > 0 && term > sum * 1e-17; i--) {
      term *= i / (all - i + 1) / odds;
      sum += term;
    }
  }
  const side = Math.exp(lnFirst + Math.log(sum));
  const chance = Math.min(1, Math.max(0, above ? side : 1 - side));
  return Math.round(chance * 1e15) / 1e15;
}

/** Index: failing units of the old version, 0 to 200. Value: least number of the new one that sends it back. */
export function splitLeast(share: number): readonly number[] {
  checkShare(share);
  const table: number[] = [];
  let least = UNITS_LEAST;
  for (let old = 0; old <= OLD_MOST; old++) {
    const sendsBack = (units: number) => splitByChance(units, old, share) <= AT_MOST;
    // More units of the new version are always less likely, more of the old one make it more likely:
    // the table never falls, and the least number is found by doubling the step and halving it again.
    if (!sendsBack(least)) {
      let low = least;
      let step = 1;
      while (!sendsBack(low + step)) {
        low += step;
        step *= 2;
      }
      let high = low + step;
      while (high - low > 1) {
        const middle = Math.floor((low + high) / 2);
        if (sendsBack(middle)) high = middle;
        else low = middle;
      }
      least = high;
    }
    table.push(least);
  }
  return Object.freeze(table);
}
