// The end of the daily reading (`src/revenue/daily.ts`) clears whatever is old enough in the whole
// test database: the person of a payment, the time of a deleted signup. Test files run side by side,
// so a file that plants or clears rows of before 2020 holds this lock while it runs.
import { withConn } from '@erp/db/testing';

/** The key of the session advisory lock (`pg_advisory_lock`, int8). */
const OLD_ROWS_LOCK_KEY = '4314000001';

/**
 * Waits for the lock on a connection of its own and empties the times of deleted signups before
 * 2019; answers the release. A process that dies loses its connection, and with it the lock.
 *
 *     let release: (() => Promise<void>) | undefined;
 *     beforeAll(async () => {
 *       release = await holdOldRows();
 *     }, 120_000);
 *     afterAll(() => release?.());
 */
export async function holdOldRows(): Promise<() => Promise<void>> {
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let ended!: Promise<void>;
  await new Promise<void>((ready, failed) => {
    ended = withConn('migrator', 'platform', async (c) => {
      const empty = () =>
        c.query(`delete from platform.deleted_signups where signed_up_at < '2019-01-01'`);
      await c.query('select pg_advisory_lock($1::int8)', [OLD_ROWS_LOCK_KEY]);
      await empty();
      ready();
      await finished;
      await empty();
      await c.query('select pg_advisory_unlock($1::int8)', [OLD_ROWS_LOCK_KEY]);
    });
    ended.catch(failed);
  });
  return () => {
    finish();
    return ended;
  };
}
