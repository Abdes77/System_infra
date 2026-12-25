// What the races between `deleteTenant` and a function of the advertising places share: who waits
// for whom, for the test's own connections only. The database is shared with every file that runs at
// the same time, and any of their sessions can wait for a connection of a test here: `create index
// concurrently` of `packages/db/test/migrate` waits for every open transaction of the database, and
// the daily look for every place of a platform. So nobody counts waiters. A deletion is recognised
// by the row of its tenant, which it alone locks `for update`.
import type { SqlRunner } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { expect } from 'vitest';

type Query = SqlRunner['query'];

export const pidOf = async (query: Query): Promise<number> =>
  Number((await query('select pg_backend_pid() as pid'))[0]?.pid);

/** Whether `pid` waits for a lock of `holder`, at once or behind others that wait for it. */
const waits = async (query: Query, pid: number, holder: number): Promise<boolean> =>
  (
    await query(
      `with recursive ahead (pid) as (
         select unnest(pg_blocking_pids($1::int))
         union select b.pid from ahead a, unnest(pg_blocking_pids(a.pid)) as b (pid)
       )
       select 1 as one from ahead where pid = $2::int`,
      [pid, holder],
    )
  ).length > 0;
export const isWaitingFor = (pid: number, holder: number): Promise<boolean> =>
  withConn('migrator', 'platform', (c) => waits(c.query, pid, holder));

/** The connection that has the tenant's row `for update`: its transaction is the row's `xmax`. */
const HAS_ROW = `
  select l.pid from platform.tenants t join pg_locks l on l.transactionid = t.xmax
   where t.id = $1::uuid and l.locktype = 'transactionid' and l.granted
     and l.mode = 'ExclusiveLock'`;
/** The connection that asks for the row `for update`: such a lock on the row's place shows it. */
const ASKS_FOR_ROW = `
  select l.pid from platform.tenants t
    join pg_locks l on l.page = (t.ctid::text::point)[0]::int
                   and l.tuple = (t.ctid::text::point)[1]::int
   where t.id = $1::uuid and l.locktype = 'tuple' and l.mode = 'AccessExclusiveLock'
     and l.relation = 'platform.tenants'::regclass
     and l.database = (select d.oid from pg_database d where d.datname = current_database())`;

/**
 * The connection of the running `deleteTenant(tenantId)` once it waits for `holder`, else 0.
 * `withRow`: only when it has the tenant's row by then.
 */
export const deletionWaitingFor = (
  tenantId: string,
  holder: number,
  withRow = false,
): Promise<number> =>
  withConn('migrator', 'platform', async ({ query }) => {
    // Nothing but a lock `for update` (or the row's own deletion) refuses the weakest lock.
    const hasRow = await query(
      'select 1 as one from platform.tenants where id = $1::uuid for key share nowait',
      [tenantId],
    ).then(
      () => false,
      (e: { code?: string }) => {
        if (e.code !== '55P03') throw e;
        return true;
      },
    );
    if (withRow && !hasRow) return 0;
    for (const row of await query(hasRow ? HAS_ROW : ASKS_FOR_ROW, [tenantId])) {
      const pid = Number(row.pid);
      if (await waits(query, pid, holder)) return pid;
    }
    return 0;
  });

/** Resolves when the deletion has the tenant's row and `holder` stops it: the deletion's connection. */
export async function deletionStoppedBy(tenantId: string, holder: number): Promise<number> {
  let pid = 0;
  const message = `the deletion has the row of its tenant and waits for connection ${holder}`;
  await expect
    .poll(
      async () => {
        pid = await deletionWaitingFor(tenantId, holder, true);
        return pid;
      },
      { message },
    )
    .toBeGreaterThan(0);
  return pid;
}
