// Random stages for the property tests of `lead` and `verdict`. Every run uses `RUN`, so it can be repeated.
import * as fc from 'fast-check';
import type { GoalRules, Key, StageTotals, Total } from '../src/contract.ts';

export const RUN = { seed: 20261223, numRuns: 500 } as const;

export const SHARE: GoalRules = {
  measure: 'share',
  better: 'more',
  baseline: 0.1,
  tolerance: 0.1,
  uncutBaseline: null,
};
export const AMOUNT: GoalRules = {
  measure: 'amount',
  better: 'more',
  baseline: 500,
  tolerance: 0.1,
  uncutBaseline: 600,
};

/** The total of `n` units of which `hits` have the value 1. */
export const hitsOf = (n: number, hits: number): Total => ({ n, sum: hits, squares: hits, hits });

export const add = (one: Total, other: Total): Total => ({
  n: one.n + other.n,
  sum: one.sum + other.sum,
  squares: one.squares + other.squares,
  hits: one.hits + other.hits,
});

/** From `least` to 3,000 units with a rate between 0 and 30 percent. */
const shareTotal = (least: number) =>
  fc
    .tuple(fc.integer({ min: least, max: 3000 }), fc.integer({ min: 0, max: 30 }))
    .map(([n, percent]) => hitsOf(n, Math.floor((n * percent) / 100)));

/** Of the units some have the one value and as many another one. */
const amountTotal = (least: number) =>
  fc
    .tuple(shareTotal(least), fc.integer({ min: 1, max: 9000 }), fc.integer({ min: 1, max: 9000 }))
    .map(([{ n, hits }, one, other]) => {
      const pairs = Math.floor(hits / 2);
      return {
        n,
        sum: pairs * (one + other),
        squares: pairs * (one * one + other * other),
        hits: pairs * 2,
      };
    });

export const totalFor = (goal: GoalRules, least = 0): fc.Arbitrary<Total> =>
  goal.measure === 'share' ? shareTotal(least) : amountTotal(least);

/** One to three stages in which `a` and all of `keys` have a share and a total. */
export const stagesFor = (
  goal: GoalRules,
  keys: readonly Key[],
  least = 0,
): fc.Arbitrary<StageTotals[]> => {
  const all: Key[] = ['a', ...keys];
  const stage = fc
    .tuple(...all.map(() => fc.tuple(fc.integer({ min: 1, max: 100 }), totalFor(goal, least))))
    .map((drawn) => ({
      shares: Object.fromEntries(all.map((key, i) => [key, drawn[i]?.[0]])),
      totals: Object.fromEntries(all.map((key, i) => [key, drawn[i]?.[1]])),
    }));
  return fc.array(stage, { minLength: 1, maxLength: 3 });
};

/** Freezes `value` with all it holds: a function that writes to it then throws. */
export function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const member of Object.values(value)) frozen(member);
    Object.freeze(value);
  }
  return value;
}
