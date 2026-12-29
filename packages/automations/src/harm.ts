// Is the new version worse in a figure of case units? A bound that may be looked at as often as one
// likes: the lower end of the one-sided asymptotic confidence sequence of arXiv 2103.06476
// (Proposition B.1, with the choice of r of its equation 50 for 500 units at 2a).
import type { FigureDef, StageTotals, Total } from './contract.ts';

/** Finished units that each version needs. */
export const UNITS_LEAST = 50;
/** Units of the rarer outcome expected in each version; of a ratio, those that are not zero. */
export const RARER_LEAST = 30;

/** The chance of a wrong "worse", for the most figures a trial may have (four), however many it has. */
const A = 0.05 / 4;
/** The number of units at which the bound is tightest. */
const TIGHTEST_AT = 500;
const R2 = (-2 * Math.log(2 * A) + Math.log(1 - 2 * Math.log(2 * A))) / TIGHTEST_AT;
/** A sum smaller than this part of what was added and taken off is rounding. */
const ROUNDING = 1e-12;

function checkCount(count: number, what: string): void {
  if (!(Number.isSafeInteger(count) && count >= 0)) {
    throw new TypeError(`${what} is a whole number from 0, not ${count}`);
  }
}

function checkFinite(value: number, what: string): void {
  if (!Number.isFinite(value)) throw new TypeError(`${what} is a finite number, not ${value}`);
}

/** Without a finished unit: harm 0 and lower -Infinity. */
export function harm(
  stages: readonly StageTotals[],
  p: {
    mean: number;
    type: FigureDef['type'];
    better: FigureDef['better'];
    nonZero?: { new: number; old: number };
  },
): { enough: boolean; harm: number; lower: number; worse: boolean } {
  const { mean, type, better, nonZero } = p;
  checkFinite(mean, 'the mean');
  if (type === 'ratio') {
    if (!nonZero) throw new TypeError('a ratio needs `nonZero`, how many are not zero');
    checkCount(nonZero.new, 'a number of ratios that are not zero');
    checkCount(nonZero.old, 'a number of ratios that are not zero');
  }
  const units = { new: 0, old: 0 };
  let sum = 0; // of h
  let squares = 0; // of h²
  let size = 0; // of what `sum` was made of
  /** Adds the units of one version in one stage: for each of them h = weight · (y − mean). */
  const add = (total: Total, weight: number) => {
    checkCount(total.n, 'a number of units');
    checkFinite(total.sum, 'a sum');
    checkFinite(total.squares, 'a sum of squares');
    const atMean = total.n * mean;
    sum += weight * (total.sum - atMean);
    size += Math.abs(weight) * (Math.abs(total.sum) + Math.abs(atMean));
    squares += weight * weight * (total.squares - 2 * mean * total.sum + atMean * mean);
  };
  const sign = better === 'more' ? 1 : -1;
  for (const { share, new: ofNew, old: ofOld } of stages) {
    if (!(share > 0 && share < 1)) {
      throw new TypeError(`a stage with a share of ${share}: it is between 0 and 1`);
    }
    if (type === 'grade' && share !== 0.5) {
      throw new TypeError(`grades come in pairs with a share of 0.5, not ${share}`);
    }
    // w = 4p(1 − p), so w / p = 4(1 − p) and w / (1 − p) = 4p.
    add(ofNew, -sign * 4 * (1 - share));
    add(ofOld, sign * 4 * share);
    units.new += ofNew.n;
    units.old += ofOld.n;
  }

  const least = Math.min(units.new, units.old);
  // To 9 decimals: 1 − 0.8 is a little less than 0.2 in a computer, and 150 units are just enough.
  const rarer =
    type === 'ratio' && nonZero
      ? Math.min(nonZero.new, nonZero.old)
      : Math.round(least * Math.min(mean, 1 - mean) * 1e9) / 1e9;
  const enough = least >= UNITS_LEAST && (type === 'grade' || rarer >= RARER_LEAST);
  const t = units.new + units.old;
  if (t === 0) return { enough, harm: 0, lower: Number.NEGATIVE_INFINITY, worse: false };

  // Units that are all like the mean give no harm: without this, rounding alone could be "worse".
  const H = Math.abs(sum) <= size * ROUNDING ? 0 : sum / t;
  const s = Math.sqrt(Math.max(0, squares / t - H * H));
  const grown = t * R2 + 1;
  const lower =
    H - s * Math.sqrt(((2 * grown) / (t * t * R2)) * Math.log(1 + Math.sqrt(grown) / (2 * A)));
  return { enough, harm: H, lower, worse: enough && lower > 0 };
}
