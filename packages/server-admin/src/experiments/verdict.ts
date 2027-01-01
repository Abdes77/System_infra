// What the server's own figures say of a test of the platform (design part 43, 7.4). Whoever decides
// by a verdict reads it here, in the transaction of his move; no caller hands over his own.
import { authDb, type SqlRunner } from '@erp/db';
import { verdictSource } from '@erp/server/experiments';
import { keepVerdict, reportToDecide } from './report.ts';

const source = verdictSource<SqlRunner>(reportToDecide);

/** The whole verdict of an open test as of `now`, worked out over `conn`; null: there is none. */
export const verdictOfTest = source.of;

/**
 * The same for the watch: what may move the test is kept as its events first. It opens a transaction of
 * its own: never call it inside one.
 */
export const keptVerdictOf = (testId: string, now: Date) =>
  source.kept(authDb('admin'), testId, now, () => keepVerdict(testId, now));

/** How many software tests have put other verdicts in the place of the real ones. */
let replaced = 0;

/**
 * The same for a test that has no kept verdict yet. Its units were never counted for the split, which takes longer
 * than all the rest: `keptVerdictOf` would count them for a verdict that moves nothing, keep nothing of it, and leave
 * the same work to the step `verdicts`. So the first verdict is worked out once and kept.
 */
export async function firstVerdictOf(testId: string, now: Date) {
  const reading = replaced > 0 ? null : (await keepVerdict(testId, now)).reading;
  // None: the rules refuse a figure, and whoever asks below hears that.
  return reading ? reading.verdict : keptVerdictOf(testId, now);
}

/** Test seam: `next` answers instead, in the process of a software test only. Answers the undo. */
export const setVerdictsForTests: typeof source.replace = (next) => {
  const undo = source.replace(next);
  replaced += 1;
  return () => {
    replaced -= 1;
    undo();
  };
};
