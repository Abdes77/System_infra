// A write that must not be lost although the workspace moves (TS6DS14a, point 4): what an outside
// system answered to a call that cannot be made again. The database refuses it for as long as the
// window lasts, longer than anybody waits, so it goes on by itself after the caller has its answer, in
// the database that serves the workspace by then. It lives in this process only: a stopping client API
// waits for it a few seconds (`afterAnswerDone`), and what is still open when a process ends is lost.
import { getTenantDb, isDbUnavailable, type TenantDb, TransactionTimeoutError } from '@erp/db';
import { scrubError } from '../adapters/scrub.ts';
import { keptWork } from '../auth/after-answer.ts';
import { busySeconds } from '../middleware/busy.ts';
import { hostingRefusal } from '../middleware/hosting.ts';

/** How long it goes on: longer than the window of a move. */
export const PAST_MOVE_MS = 30 * 60_000;
/** How often it tries, to the end: a second after the move it is written. */
const EVERY_MS = 1_000;
/**
 * How long somebody waits who takes over a claim that its holder never gave back: the holder may be
 * writing past a move, and what it knows (new tokens, a part that was sent) must come first. One try of
 * the holder is enough, a second after the last refusal at the latest, also when its process still
 * knows the old database: `routedTransaction` of @erp/db is refused there, asks for the new one
 * and writes in it, all in that try.
 */
const TAKEN_OVER_WAIT_MS = 2_500;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Waits for a write that may still be kept for a claim just taken over (`TAKEN_OVER_WAIT_MS`). */
export const keptWritesFirst = (): Promise<void> => sleep(TAKEN_OVER_WAIT_MS);

/**
 * Whether the database certainly took nothing of a write, for a reason that passes, so it can be made
 * again. Never when nobody knows: a connection lost once the transaction had begun, at its commit too,
 * is no `isDbUnavailable` (`markInTransaction` of @erp/db); only one that could not be opened is.
 */
export const tryLater = (error: unknown): boolean =>
  hostingRefusal(error) !== null ||
  busySeconds(error) !== null ||
  isDbUnavailable(error) ||
  error instanceof TransactionTimeoutError;

async function untilOver(
  tenantId: string,
  what: string,
  write: (db: TenantDb) => Promise<unknown>,
): Promise<void> {
  const began = Date.now();
  let last: unknown;
  let ended = 'was not written';
  while (Date.now() - began < PAST_MOVE_MS) {
    await sleep(EVERY_MS);
    try {
      // Asked for anew: the move may have ended in another database.
      await write(getTenantDb(tenantId));
      return;
    } catch (error) {
      last = error;
      if (!tryLater(error)) {
        // It may have been committed: not made a second time.
        ended = 'failed, and may have been written or not,';
        break;
      }
    }
  }
  console.error(`hosting: ${what} ${ended} after a move: ${scrubError(last)}`);
}

/** Begins `write` after the refusal of a move; `what` is a fixed text of the code for the log line. */
export function writePastMove(
  tenantId: string,
  what: string,
  write: (db: TenantDb) => Promise<unknown>,
): void {
  keptWork(untilOver(tenantId, what, write));
}
