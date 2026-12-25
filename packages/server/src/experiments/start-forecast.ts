// The forecast a test starts with, for both homes: how many days it needs, worked out from its own
// winner goal and what is normal for it. It never stops a start; of a draft staff may ask it before.
//
// A home reads the figures on a connection of its own and never with the start's transaction: the
// driver commits no transaction that had a failed statement, not even after `rollback to savepoint`.
import type { Goal } from '@erp/experiments';
import { reportableError, throttledReport } from '@erp/jobs';
import { reportError } from '../middleware/report.ts';
import { type BaselineFigures, forecastOf, type StoredForecast } from './baseline.ts';
import type { TestRow } from './row.ts';
import { figureRefusal } from './stored-figures.ts';

/**
 * The longest a start waits for its forecast. The start may hold a connection while its figures are
 * read with a second one: starts that together hold every connection of the pool go on after this.
 */
const WAIT_MS = 5_000;

class NoAnswer extends Error {
  readonly code = 'no_answer';
}

/** `work`, or `NoAnswer` after `ms`. */
export async function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new NoAnswer('no answer')), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

type Test = Pick<TestRow, 'kind' | 'goals' | 'stages'>;
type FiguresOf = (goal: Goal) => Promise<BaselineFigures>;

async function workedOut(test: Test, now: Date, figuresOf: FiguresOf): Promise<StoredForecast> {
  const goal = test.goals.find((g) => g.role === 'winner');
  if (!goal) throw new TypeError('the test has no winner goal');
  return forecastOf(goal, await figuresOf(goal), test.stages.at(-1)?.shares ?? {}, now);
}

/**
 * The forecast the draft `test` would be started with now. What fails is thrown; a figure the rules
 * refuse is an `ExperimentError` `invalid` whose issue names its path.
 */
export async function draftForecast(
  test: Test,
  now: Date,
  figuresOf: FiguresOf,
): Promise<StoredForecast> {
  try {
    return await workedOut(test, now, figuresOf);
  } catch (error) {
    throw figureRefusal(test, error);
  }
}

/**
 * The forecast of `test` at its start, with the shares of its newest stage; `figuresOf` reads what is
 * normal for its winner goal. Null when that fails or takes too long, which is reported by a code.
 */
export async function startForecast(
  test: Test,
  now: Date,
  figuresOf: FiguresOf,
  waitMs = WAIT_MS,
): Promise<StoredForecast | null> {
  try {
    return await workedOut(test, now, (goal) => within(figuresOf(goal), waitMs));
  } catch (error) {
    const found = (error as { code?: unknown } | null)?.code;
    const code = typeof found === 'string' && /^\w{1,40}$/.test(found) ? found : 'failed';
    throttledReport(
      reportError,
      `experiments.forecast:${test.kind}:${code}`,
      reportableError(error, `experiments: a start of "${test.kind}" has no forecast (${code})`),
      { requestId: 'experiments.forecast' },
    );
    return null;
  }
}
