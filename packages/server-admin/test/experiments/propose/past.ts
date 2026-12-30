// Past figures for the kinds of the tests (TAB4S03d): one answer for each way of propose/past.ts of
// `@erp/server`. Every home that makes a proposer of a stand-in can add them.
import type { Goal } from '@erp/experiments';
import type { PastCode, PastFigures, PastWindow, Proposer } from '@erp/server/experiments';
import { DAY } from './tenant-support.ts';

type Past = NonNullable<Proposer['past']>;
/** `good`: 4,000 units in 20 days who did what the goal expects. Each other one leads to its code. */
export type PastAnswer = 'good' | PastCode;

/** ISO time, `days` before the end of the window. */
const before = ({ until }: PastWindow, days: number) =>
  new Date(until.getTime() - days * DAY).toISOString();

/** `n` units in 20 days with the mean `mean`; of an amount half of the units paid. */
export function pastOf(
  goal: Goal,
  window: PastWindow,
  { n = 4_000, mean = goal.baseline }: { n?: number; mean?: number } = {},
): PastFigures {
  const times = { from: before(window, 20), until: before(window, 0) };
  if (goal.measure === 'share') {
    const hits = Math.round(n * mean);
    return { n, sum: hits, squares: hits, hits, ...times };
  }
  const hits = Math.round(n / 2);
  const value = Math.round((n * mean) / hits);
  return { n, sum: hits * value, squares: hits * value ** 2, hits, ...times };
}

const ANSWERS: Readonly<Record<PastAnswer, (goal: Goal, window: PastWindow) => ReturnType<Past>>> =
  {
    good: async (goal, window) => pastOf(goal, window),
    absent: async () => null,
    stale: async (goal, window) => ({
      ...pastOf(goal, window),
      until: before(window, 30.01),
      from: before(window, 60),
    }),
    zero: async (goal, window) => ({ ...pastOf(goal, window), sum: 0, squares: 0, hits: 0 }),
    few: async (goal, window) => pastOf(goal, window, { n: 49 }),
    // As many as the ended tests, where these have 50; else it is `good`.
    fewer: async (goal, window) => pastOf(goal, window, { n: 50 }),
    malformed: async (goal, window) => ({ ...pastOf(goal, window), hits: -1 }),
    failed: async () => {
      throw new Error('SECRET of the kind');
    },
    slow: () => new Promise(() => {}),
  };

/** The proposer with past figures: one of the answers above, or a function of the test's own. */
export const withPast = (proposer: Proposer, answer: PastAnswer | Past = 'good'): Proposer => ({
  ...proposer,
  past:
    typeof answer === 'function'
      ? answer
      : (_read, _subject, goal, window) => ANSWERS[answer](goal, window),
});
