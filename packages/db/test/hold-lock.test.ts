// `holdLock`: how test files that share something of the whole test database take turns.
import { holdLock, withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';

/** A key no other file uses, of this run alone. */
const newKey = () => String(7_000_000_000 + Math.floor(Math.random() * 1_000_000_000));
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const isFree = async (key: string) => {
  const [row] = await sql('select pg_try_advisory_lock($1::int8) as free', [key]);
  return row?.free;
};

describe('holdLock', () => {
  // A session that waits inside `pg_advisory_lock` keeps its snapshot, and an index that any file
  // builds concurrently waits for that (`lock-order.test.ts` of server-admin was red by it).
  it('the next one takes its turn, and does not wait inside a statement', async () => {
    const key = newKey();
    const release = await holdLock(key);
    let taken = false;
    const next = holdLock(key).then((free) => {
      taken = true;
      return free;
    });
    try {
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(taken).toBe(false);
      const waiting = await sql(
        `select pid from pg_locks
          where locktype = 'advisory' and not granted
            and ((classid::int8 << 32) | objid::int8) = $1::int8`,
        [key],
      );
      expect(waiting).toEqual([]);
    } finally {
      await release();
      await (await next)();
    }
    expect(await isFree(key)).toBe(true);
  });

  it('a wait past its end fails, names who holds the lock, and holds nothing later', async () => {
    const key = newKey();
    const release = await holdLock(key);
    await expect(holdLock(key, undefined, 200)).rejects.toThrow(
      /^test lock \d+: not free after 200 ms, held by process \d+$/,
    );
    await release();
    expect(await isFree(key)).toBe(true);
  });

  it('a cleaning that fails is reported and gives the lock back', async () => {
    const key = newKey();
    const fail = () => Promise.reject(new Error('no cleaning'));
    await expect(holdLock(key, fail)).rejects.toThrow('no cleaning');
    expect(await isFree(key)).toBe(true);
    let runs = 0;
    const release = await holdLock(key, () => (++runs === 1 ? Promise.resolve() : fail()));
    expect(await isFree(key)).toBe(false);
    await expect(release()).rejects.toThrow('no cleaning');
    expect(await isFree(key)).toBe(true);
  });
});
