// `platform.post_cost_limits` holds one ceiling per purpose and month for the whole test database, and
// test files run side by side: a file that sets a ceiling, or reserves under one, takes this lock
// first, so that no two of them ever spend from each other's.
import { withConn } from '@erp/db/testing';

/** The key of the session advisory lock (`pg_advisory_lock`, int8). */
const POST_COSTS_LOCK_KEY = '5804000001';

/**
 * Waits for the lock on a migrator connection of its own, empties `platform.post_cost_limits`, and
 * answers the release, which empties it again and frees the lock:
 *
 *     let release: (() => Promise<void>) | undefined;
 *     beforeAll(async () => {
 *       release = await withPostCosts();
 *     }, 120_000);
 *     afterAll(() => release?.());
 *
 * It never touches `platform.post_costs`: other files plant rows of their tenants there without the
 * lock, so a file deletes the rows of its own tenants only.
 * A process that dies loses its connection, and with it the lock; the next holder empties the table.
 */
export async function withPostCosts(): Promise<() => Promise<void>> {
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let ended!: Promise<void>;
  await new Promise<void>((ready, failed) => {
    ended = withConn('migrator', 'platform', async (c) => {
      await c.query('select pg_advisory_lock($1::int8)', [POST_COSTS_LOCK_KEY]);
      await c.query('delete from platform.post_cost_limits');
      ready();
      await finished;
      await c.query('delete from platform.post_cost_limits');
      await c.query('select pg_advisory_unlock($1::int8)', [POST_COSTS_LOCK_KEY]);
    });
    ended.catch(failed);
  });
  return () => {
    finish();
    return ended;
  };
}
