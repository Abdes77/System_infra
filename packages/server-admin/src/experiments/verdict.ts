// What the server's own figures say of a test of the platform (design part 43, 7.4). Whoever decides
// by a verdict reads it here, in the transaction of his move; no caller hands over his own.
import type { SqlRunner } from '@erp/db';
import type { Verdict } from '@erp/experiment-rules';
import { inSoftwareTest } from '@erp/server/experiments';

type VerdictReader = (conn: SqlRunner, testId: string) => Promise<Verdict | null>;

// Track TAB2 (`reportOf` in report.ts) is connected in this line, asked over `conn`; until then there
// are no figures, and nothing is decided by them.
const fromReport: VerdictReader = async () => null;

let reader = fromReport;

/** The newest whole verdict of an open test, read now over `conn`; null: there is none. */
export const verdictOfTest: VerdictReader = (conn, testId) =>
  (inSoftwareTest() ? reader : fromReport)(conn, testId);

/** Test seam: `next` answers instead, in the process of a software test only. Answers the undo. */
export function setVerdictsForTests(next: VerdictReader): () => void {
  if (!inSoftwareTest()) return () => {};
  const before = reader;
  reader = next;
  return () => {
    reader = before;
  };
}
