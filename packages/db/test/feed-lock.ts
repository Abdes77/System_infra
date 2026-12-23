// The lock `feed.expire()` cannot get (migration 0600). It truncates the parts of the change feed
// ahead and waits one second for each; a `pg_dump` of the same database, as the restore tests make
// (tools/tenant-restore/capture.ts), holds a lock on every part to its end, longer than that. In
// the product the expiry then waits for its next turn (packages/server/src/feed/expire-job.ts): so
// does a test of what an expiry removes, whose subject is not how long another file reads.
const LOCK_TIMEOUT = '55P03';
/** No turn starts later than this after the first one: a last turn still ends in a 5 s limit. */
const LAST_TURN_MS = 2_500;

const codeOf = (error: unknown): unknown => (error as { code?: unknown } | null)?.code;

/**
 * Runs `turn`, again when it fails with 55P03 and with nothing else, until `LAST_TURN_MS` after
 * `began` (`performance.now()`); then a 55P03 is thrown as any other error. `turn` leaves nothing
 * of a failed try behind.
 */
export async function pastFeedReaders<T>(
  turn: () => Promise<T>,
  began = performance.now(),
): Promise<T> {
  for (;;) {
    try {
      return await turn();
    } catch (error) {
      if (codeOf(error) !== LOCK_TIMEOUT || performance.now() - began > LAST_TURN_MS) throw error;
    }
  }
}
