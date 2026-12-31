// A write that must not be lost although the workspace moves (TS6DS14a, point 4): what an outside
// system answered to a call that cannot be made again. The database refuses it for as long as the
// window lasts, longer than anybody waits, so it goes on by itself after the caller has its answer, in
// the database that serves the workspace by then. It lives in this process only: a stopping client API
// waits for it a few seconds (`afterAnswerDone`), and what is still open when a process ends is lost.
import { getTenantDb, isDbUnavailable, type TenantDb } from '@erp/db';
import { scrubError } from '../adapters/scrub.ts';
import { keptWork } from '../auth/after-answer.ts';
import { busySeconds } from '../middleware/busy.ts';
import { hostingRefusal } from '../middleware/hosting.ts';

/** How long it goes on: longer than the window of a move. */
export const PAST_MOVE_MS = 30 * 60_000;
/** How often it tries: often at first, to be there before others that come after the move. */
const EVERY = { often: 1_000, oftenForMs: 2 * 60_000, rarely: 5_000 } as const;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const goesOn = (error: unknown): boolean =>
  hostingRefusal(error) !== null || busySeconds(error) !== null || isDbUnavailable(error);

async function untilOver(
  tenantId: string,
  what: string,
  write: (db: TenantDb) => Promise<unknown>,
): Promise<void> {
  const began = Date.now();
  let last: unknown;
  while (Date.now() - began < PAST_MOVE_MS) {
    await sleep(Date.now() - began < EVERY.oftenForMs ? EVERY.often : EVERY.rarely);
    try {
      // Asked for anew: the move may have ended in another database.
      await write(getTenantDb(tenantId));
      return;
    } catch (error) {
      last = error;
      if (!goesOn(error)) break;
    }
  }
  console.error(`hosting: ${what} was not written after a move: ${scrubError(last)}`);
}

/** Begins `write` after the refusal of a move; `what` is a fixed text of the code for the log line. */
export function writePastMove(
  tenantId: string,
  what: string,
  write: (db: TenantDb) => Promise<unknown>,
): void {
  keptWork(untilOver(tenantId, what, write));
}
