// Which place catalogue is in use (platform.finder_catalogues, migration 3900) is one answer for
// the whole of `erp_test`, which every test file shares. A test of any package that commits a row
// there holds this lock for that one case, at most 1 second: other files wait for it, inside
// their own limit of 5 s. Better, where the test can do it, is a transaction that is rolled back;
// it needs no lock. The lock ends with its connection; a process that is killed while it holds
// it leaves its rows behind.
import type { SqlRunner } from '../src/contract.ts';
import { withConn } from '../src/testing.ts';

/** The tables that are saved and put back, in the order their rows go in. */
const TABLES = ['finder_catalogues'] as const;
/** No test waits for ever behind another one that hangs. */
const WAIT = '30s';

export interface HeldFinderCatalogue {
  /** Puts the saved rows back and gives the lock up; call it in a `finally`. */
  release(): Promise<void>;
}

/** The rows of each table as JSON text: times keep their microseconds. */
export async function savedRows(c: SqlRunner): Promise<Map<string, string>> {
  const saved = new Map<string, string>();
  for (const table of TABLES) {
    const [row] = await c.query<{ rows: string }>(
      `select coalesce(jsonb_agg(to_jsonb(t)), '[]')::text as rows from platform.${table} t`,
    );
    saved.set(table, String(row?.rows));
  }
  return saved;
}

/** Makes the rows of each table those of `savedRows` again; inside a transaction. */
export async function writeSavedRows(c: SqlRunner, saved: Map<string, string>): Promise<void> {
  for (const table of TABLES) {
    await c.query(`lock table platform.${table} in share row exclusive mode`);
  }
  for (const table of [...TABLES].reverse()) await c.query(`delete from platform.${table}`);
  for (const table of TABLES) {
    await c.query(
      `insert into platform.${table}
       select t.* from jsonb_populate_recordset(null::platform.${table}, $1::jsonb) t`,
      [saved.get(table)],
    );
  }
}

/**
 * Waits for the lock, saves the rows of the place catalogue and answers `release`. The test then
 * writes what it likes, as any role and on connections of its own. For one case, at most 1 second.
 */
export async function holdFinderCatalogue(): Promise<HeldFinderCatalogue> {
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let ended: Promise<void> = Promise.resolve();
  await new Promise<void>((held, failed) => {
    ended = withConn('migrator', 'platform', async (c) => {
      await c.query(`set lock_timeout = '${WAIT}'`);
      await c.query(`select pg_advisory_lock(hashtextextended('test.finder_catalogue', 0))`);
      const saved = await savedRows(c);
      held();
      await finished;
      await c.query('begin');
      await writeSavedRows(c, saved);
      await c.query('commit');
    });
    // Before `held` this fails the call; after it, `release` answers the same error.
    ended.catch(failed);
  });
  return {
    release() {
      finish();
      return ended;
    },
  };
}
