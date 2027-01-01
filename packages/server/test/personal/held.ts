// Two transactions of a user's pages at once, made certain: one holds its locks while the other is
// seen to wait for them. For the tests of the order of locks (`packages/server/src/personal/pages.ts`).
import type { SqlRunner } from '@erp/db';
import { pollUntil, withConn } from '@erp/db/testing';
import { expect } from 'vitest';

/** One statement of the tenant on a connection of its own: its rows, or the SQLSTATE. */
export const elsewhere = (t: { tenantId: string }, text: string, params: readonly unknown[]) =>
  withConn('client', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    try {
      return await c.query(text, params);
    } catch (error) {
      return String((error as { code?: unknown }).code);
    } finally {
      await c.query('rollback');
    }
  });

/**
 * Runs `hold` in an open transaction, starts `run`, waits until that waits for the transaction,
 * asks `look` with the transaction, and lets it end as committed. Answers what `run` came to.
 */
export async function whileHeld<T>(
  t: { tenantId: string },
  hold: (c: SqlRunner) => Promise<unknown>,
  run: () => Promise<T>,
  look: (c: SqlRunner) => Promise<void> = async () => {},
): Promise<PromiseSettledResult<T>> {
  let running: Promise<PromiseSettledResult<T>> | undefined;
  let ended = false;
  await withConn('client', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      await hold(c);
      const [me] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
      running = Promise.allSettled([run()]).then(([result]) => {
        ended = true;
        return result as PromiseSettledResult<T>;
      });
      // From a connection without a transaction: inside one `pg_stat_activity` stays as it was.
      await withConn('client', 'tenant', (other) =>
        pollUntil(async () => {
          if (ended) return true;
          const waiting = await other.query(
            'select 1 from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
            [me?.pid],
          );
          return waiting.length > 0;
        }),
      );
      expect(ended, 'it waits for the transaction').toBe(false);
      await look(c);
    } finally {
      await c.query('commit');
    }
  });
  return running as Promise<PromiseSettledResult<T>>;
}
