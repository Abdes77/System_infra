// `platform.experiment_ai_settings` has one row for the whole test database, and the month's sum, the
// proposals of a day and the oldest `due` row are shared as well, while test files run side by side:
// a file of track TAB4 that writes any of them takes this lock first (after
// packages/db/test/ads-managers-lock.ts), so that no two of them ever see each other's rows.
import { setTimeout as sleep } from 'node:timers/promises';
import type { SqlRunner } from '@erp/db';
import { withConn } from '@erp/db/testing';

/** The key of the session advisory lock (int8). */
const AI_SETTINGS_LOCK_KEY = '4330000001';
const ASK_AGAIN_MS = 100;

/**
 * Asks for the lock until it is free. `pg_advisory_lock` would wait in one statement, whose snapshot holds
 * up every `create index concurrently` of the database for as long as this file waits, up to minutes
 * (packages/server-admin/test/trials/lock-order.test.ts builds one).
 */
async function takeLock(c: SqlRunner): Promise<void> {
  const ask = async () => {
    const [row] = await c.query<{ taken: boolean }>(
      'select pg_try_advisory_lock($1::int8) as taken',
      [AI_SETTINGS_LOCK_KEY],
    );
    return row?.taken === true;
  };
  while (!(await ask())) await sleep(ASK_AGAIN_MS);
}

/** The settings as the migration made them; no use and no proposal. */
async function clean(c: SqlRunner): Promise<void> {
  await c.query(
    `insert into platform.experiment_ai_settings (id) values ('one')
     on conflict (id) do update
       set "on" = default, month_most_micro_usd = default, rev = default, updated_at = default`,
  );
  await c.query('delete from platform.experiment_ai_use');
  await c.query('delete from platform.experiment_proposals');
}

/**
 * Waits for the lock on a migrator connection of its own, cleans up, and answers the release, which
 * cleans up again and frees the lock:
 *
 *     let release: (() => Promise<void>) | undefined;
 *     beforeAll(async () => {
 *       release = await holdAiSettings();
 *     }, 600_000);
 *     afterAll(() => release?.());
 *
 * A process that dies loses its connection, and with it the lock; the next holder cleans up. One file
 * does not take it, packages/db/test/experiment-proposals-tables.test.ts: it commits a `due` row of
 * the kind `test.at_once` for a moment. So look at your own ids only, use a clock of your own in the
 * past, and never expect the whole table to be empty.
 */
export async function holdAiSettings(): Promise<() => Promise<void>> {
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let ended!: Promise<void>;
  await new Promise<void>((ready, failed) => {
    ended = withConn('migrator', 'platform', async (c) => {
      await takeLock(c);
      await clean(c);
      ready();
      await finished;
      await clean(c);
      await c.query('select pg_advisory_unlock($1::int8)', [AI_SETTINGS_LOCK_KEY]);
    });
    ended.catch(failed);
  });
  return () => {
    finish();
    return ended;
  };
}
