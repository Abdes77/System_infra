// Whole tenants as units: how many are on the new version, and whether they fared worse.
import type { FigureDef } from './contract.ts';
import { studentAbove } from './student.ts';

const TENANTS_LEAST = 15;
const AT_MOST = 0.01;
/** Means of changes that are this close are equal. */
const ROUNDING = 1e-12;

/** Mean, and variance of that mean. Counted from the first change, so that equal changes have no variance at all. */
function describe(changes: readonly number[]): { n: number; mean: number; error2: number } {
  const n = changes.length;
  const first = changes[0] ?? 0;
  const away = changes.reduce((sum, change) => sum + (change - first), 0) / n;
  const squares = changes.reduce((sum, change) => sum + (change - first - away) ** 2, 0);
  return { n, mean: first + away, error2: squares / (n - 1) / n };
}

/** Welch's one-sided test at 0.01, for the three comparisons at the end of the stages 2, 3 and 4.
 *
 * The caller's part: a change is `(after - before) / before`. Not handed in are a tenant whose `before` is zero and
 * tenant number one, which was placed and not drawn. A tenant that left is handed in with the worst change, -1 for
 * 'more' and +1 for 'less', at the end of the stage in which it left, and has no arm in later stages. Here -1 and +1
 * are numbers like any other. */
export function harmOfTenants(
  changes: { new: readonly number[]; old: readonly number[] },
  better: FigureDef['better'],
): { enough: boolean; worse: boolean } {
  for (const change of [...changes.new, ...changes.old]) {
    if (!Number.isFinite(change)) throw new TypeError(`a change is a finite number, not ${change}`);
  }
  if (Math.min(changes.new.length, changes.old.length) < TENANTS_LEAST) {
    return { enough: false, worse: false };
  }
  const a = describe(changes.new);
  const b = describe(changes.old);
  const worseBy = better === 'more' ? b.mean - a.mean : a.mean - b.mean;
  if (worseBy <= ROUNDING * Math.max(Math.abs(a.mean), Math.abs(b.mean))) {
    return { enough: true, worse: false };
  }
  const error2 = a.error2 + b.error2;
  if (error2 === 0) return { enough: true, worse: true };
  // The degrees of freedom of Welch and Satterthwaite, from the part each side has in the error.
  const part = a.error2 / error2;
  const freedom = 1 / (part ** 2 / (a.n - 1) + (1 - part) ** 2 / (b.n - 1));
  return { enough: true, worse: studentAbove(worseBy / Math.sqrt(error2), freedom) <= AT_MOST };
}

/** How many of `total` tenants are on the new version in a stage: the first 5, 15 % rounded up, half
 * rounded down, all but the larger of 20 and 10 % rounded up; never more than there are.
 * The arm of a tenant is `place < tenantsOnNew(stage, tenants)`, places counted from 0. */
export function tenantsOnNew(stage: 1 | 2 | 3 | 4, total: number): number {
  if (!(Number.isSafeInteger(total) && total >= 0)) {
    throw new TypeError(`a number of tenants is a whole number from 0, not ${total}`);
  }
  // Whole numbers up to the division: 0.15 · 140 is a little more than 21 in a computer.
  const onNew = {
    1: 5,
    2: Math.ceil((15 * total) / 100),
    3: Math.floor(total / 2),
    4: total - Math.max(20, Math.ceil(total / 10)),
  }[stage];
  return Math.min(total, Math.max(0, onNew));
}
