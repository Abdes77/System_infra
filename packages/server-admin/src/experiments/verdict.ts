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

/** Test seam: `next` answers instead, in the process of a software test only. Answers the undo. */
export const setVerdictsForTests = source.replace;
