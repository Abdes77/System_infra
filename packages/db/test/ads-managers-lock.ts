// `platform.ads_managers` has one row per advertising platform for the whole test database, and
// test files run side by side: a file that writes a manager row takes this lock first, so that no
// two of them ever see each other's rows.
import { withConn } from '@erp/db/testing';

/** The key of the session advisory lock (`pg_advisory_lock`, int8). */
const MANAGER_ROWS_LOCK_KEY = '4101000001';

/**
 * Waits for the lock on a migrator connection of its own, empties the table, and answers the
 * release, which empties the table again and frees the lock:
 *
 *     let release: (() => Promise<void>) | undefined;
 *     beforeAll(async () => {
 *       release = await withManagerRows();
 *     }, 120_000);
 *     afterAll(() => release?.());
 *
 * A process that dies loses its connection, and with it the lock; the next holder empties the table.
 */
export async function withManagerRows(): Promise<() => Promise<void>> {
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let ended!: Promise<void>;
  await new Promise<void>((ready, failed) => {
    ended = withConn('migrator', 'platform', async (c) => {
      await c.query('select pg_advisory_lock($1::int8)', [MANAGER_ROWS_LOCK_KEY]);
      await c.query('delete from platform.ads_managers');
      ready();
      await finished;
      await c.query('delete from platform.ads_managers');
      await c.query('select pg_advisory_unlock($1::int8)', [MANAGER_ROWS_LOCK_KEY]);
    });
    ended.catch(failed);
  });
  return () => {
    finish();
    return ended;
  };
}
