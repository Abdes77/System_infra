// `platform.ads_managers` has one row per advertising platform for the whole test database, and
// test files run side by side: a file that writes a manager row takes this lock first, so that no
// two of them ever see each other's rows.
import { holdLock } from '@erp/db/testing';

/** The key of the lock (`holdLock`). */
const MANAGER_ROWS_LOCK_KEY = '4101000001';

/**
 * Waits for the lock and empties the table, now and at the release it answers (`holdLock`: how to
 * call both). After a process that died the next holder empties it.
 */
export const withManagerRows = (): Promise<() => Promise<void>> =>
  holdLock(MANAGER_ROWS_LOCK_KEY, (c) => c.query('delete from platform.ads_managers'));
