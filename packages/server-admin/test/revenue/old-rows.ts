// The end of the daily reading (`src/revenue/daily.ts`) clears whatever is old enough in the whole
// test database: the person of a payment, the time of a deleted signup. Test files run side by side,
// so a file that plants or clears rows of before 2020 holds this lock while it runs.
import { holdLock } from '@erp/db/testing';

/** The key of the lock (`holdLock`). */
const OLD_ROWS_LOCK_KEY = '4314000001';

/**
 * Waits for the lock and empties the times of deleted signups before 2019, now and at the release
 * it answers (`holdLock`: how to call both).
 */
export const holdOldRows = (): Promise<() => Promise<void>> =>
  holdLock(OLD_ROWS_LOCK_KEY, (c) =>
    c.query(`delete from platform.deleted_signups where signed_up_at < '2019-01-01'`),
  );
