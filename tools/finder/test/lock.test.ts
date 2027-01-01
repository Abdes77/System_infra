// The lock of the import and the clean-up (TLFCS12): one at a time, nobody waits, and it cannot
// outlive or be separated from its connection. On a database of its own.

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { connect } from '../../../packages/db/src/migrate.ts';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import { FinderBusyError, FinderLockLostError, lockWatch, withFinderLock } from '../lock.mjs';
import { DATABASE_TIMEOUT_MS, type OwnDatabase, ownDatabase } from './database.ts';
import { cutLock, lockIsFree, type Sql } from './import-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

let database: OwnDatabase | undefined;
let admin: Sql;
const opened: Sql[] = [];
const connection = (): Sql => {
  const sql = connect((database as OwnDatabase).url);
  opened.push(sql);
  return sql;
};

beforeAll(async () => {
  database = await ownDatabase();
  admin = connect(database.url);
}, DATABASE_TIMEOUT_MS);
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(opened.splice(0).map((sql) => sql.end({ timeout: 0 })));
  await lockIsFree(admin);
});
afterAll(async () => {
  await admin?.end({ timeout: 0 });
  database?.drop();
});

const pidOf = async (sql: { unsafe: Sql['unsafe'] }) => {
  const [row] = await sql.unsafe<{ pid: number }[]>('select pg_backend_pid() as pid');
  return row?.pid;
};
const nothing = async () => 'done';

describe('withFinderLock', () => {
  it('refuses a second one at once and does not call it', async () => {
    let called = false;
    const answer = await withFinderLock(connection(), async () => {
      await expect(
        withFinderLock(connection(), async () => {
          called = true;
        }),
      ).rejects.toThrow(FinderBusyError);
      return 'first';
    });
    expect(answer).toBe('first');
    expect(called).toBe(false);
  });

  it('gives the lock back after the work and after an error, which it passes on', async () => {
    const [one, two] = [connection(), connection()];
    await withFinderLock(one, nothing);
    await expect(
      withFinderLock(two, async () => {
        throw new Error('the work failed');
      }),
    ).rejects.toThrow('the work failed');
    expect(await withFinderLock(one, nothing)).toBe('done');
    // A refused one leaves its connection usable, too.
    await withFinderLock(one, async () => {
      await expect(withFinderLock(two, nothing)).rejects.toThrow(FinderBusyError);
    });
    expect(await withFinderLock(two, nothing)).toBe('done');
  });

  it('hands over the connection that holds the lock', async () => {
    await withFinderLock(connection(), async (held) => {
      const locks = await admin.unsafe<{ pid: number }[]>(
        `select pid from pg_locks where locktype = 'advisory'
          and database = (select oid from pg_database where datname = current_database())`,
      );
      expect(locks.map((lock) => lock.pid)).toEqual([await pidOf(held)]);
    });
  });

  it('works at read committed, whatever the default of the server is', async () => {
    const sql = connection();
    await sql.unsafe(`set default_transaction_isolation = 'repeatable read'`);
    const level = await withFinderLock(sql, async (held) => {
      const [row] = await held.unsafe<{ level: string }[]>(
        `select current_setting('transaction_isolation') as level`,
      );
      return row?.level;
    });
    expect(level).toBe('read committed');
  });

  it('never opens a lost connection again: every later statement fails, another may begin', async () => {
    const sql = connection();
    let after: unknown[] = [];
    await expect(
      withFinderLock(sql, async (held) => {
        await cutLock(admin);
        await lockIsFree(admin);
        after = await Promise.allSettled([held.unsafe('select 1'), held.unsafe('select 2')]);
        expect(await withFinderLock(connection(), nothing)).toBe('done');
        after.push(...(await Promise.allSettled([held.unsafe('select 3')])));
        throw new Error('what the work says');
      }),
    ).rejects.toThrow('what the work says');
    expect(after).toHaveLength(3);
    for (const answer of after) expect(answer).toMatchObject({ status: 'rejected' });
  });
});

describe('lockWatch', () => {
  it('is quiet while the lock is held and throws soon after it is lost', async () => {
    await withFinderLock(connection(), async (held) => {
      const watch = lockWatch(held);
      for (let n = 0; n < 20; n += 1) await watch();
      await cutLock(admin);
      await lockIsFree(admin);
      const until = async () => {
        for (let n = 0; n < 100; n += 1) {
          await watch();
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
      };
      await expect(until()).rejects.toThrow(FinderLockLostError);
      await expect(watch()).rejects.toThrow(/^finder: the connection that holds the lock is lost/);
    });
  });

  it('says at the first call that a connection is closed when that is known already', async () => {
    await withFinderLock(connection(), async (held) => {
      const watch = lockWatch(held);
      await watch();
      await cutLock(admin);
      await expect.poll(() => held.unsafe('select 1').then(String, () => 'closed')).toBe('closed');
      await expect(watch()).rejects.toThrow(FinderLockLostError);
    });
  });

  it('waits for a new answer once the last one is old', async () => {
    const answers: (() => void)[] = [];
    const slow = {
      unsafe: () => new Promise<void>((resolve) => void answers.push(resolve)),
    };
    const turn = () => new Promise((resolve) => setImmediate(resolve));
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const watch = lockWatch(slow as never);
    await watch();
    await watch();
    expect(answers).toHaveLength(1);

    clock.mockReturnValue(1_020_000);
    let went = false;
    const waiting = watch().then(() => {
      went = true;
    });
    await turn();
    expect(went).toBe(false);
    // This one was asked before the silence, so it does not say that the lock is held now.
    answers[0]?.();
    await turn();
    expect(went).toBe(false);
    expect(answers).toHaveLength(2);
    answers[1]?.();
    await waiting;
  });
});
