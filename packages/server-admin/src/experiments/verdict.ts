// What the server's own figures say of a test of the platform (design part 43, 7.4). Whoever decides
// by a verdict reads it here, in the transaction of his move; no caller hands over his own.
import type { SqlRunner } from '@erp/db';
import { verdictSource } from '@erp/server/experiments';

// Track TAB2 (`reportOf` in report.ts) is connected in this line, asked over the connection it is
// given; until then there are no figures, and nothing is decided by them.
const source = verdictSource<SqlRunner>(async () => null);

/** The newest whole verdict of an open test, read now over `conn`; null: there is none. */
export const verdictOfTest = source.of;

/** Test seam: `next` answers instead, in the process of a software test only. Answers the undo. */
export const setVerdictsForTests = source.replace;
