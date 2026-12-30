// What a deletion, an export and a restore of a tenant share about a move of it between databases
// (docs/design/part-30.md 2.21): whether one is open, and how long after a switch none of them works
// on the tenant (TS6DS06c, TS6DS06e, TS6DS11b).
import { authDb, type SqlRunner } from '@erp/db';

/**
 * No deletion works on a tenant, and no export opens its live database, this soon after its switch
 * to another database: a process may keep the old route for a minute (`DATABASE_CACHE_MS` of
 * `@erp/db`). A purge would then empty the old database and leave the live rows; an export would
 * lack what was written to the new one.
 */
export const MOVE_SETTLE_MS = 120_000;
/**
 * `progress.waiting` of a deletion or an export that waits for a move of its tenant, and the code a
 * restore and `tenants.delete` are refused with beside one.
 */
export const WAITING_FOR_MOVE = 'move_open';

/**
 * True while the tenant has an open move between databases (part 30): one whose state is not
 * `done`, `aborted` or `failed`. `only.beforeSwitch` leaves out one that has switched, of which only
 * the old copy is left to remove.
 */
export async function hasOpenMove(
  tenantId: string,
  runner: SqlRunner = authDb('admin'),
  only: { beforeSwitch?: true } = {},
): Promise<boolean> {
  const [open] = await runner.query(
    `select 1 as one from platform.tenant_moves
      where tenant_id = $1::uuid and state not in ('done', 'aborted', 'failed')
        and not (state in ('switched', 'cleaning') and $2::boolean)
      limit 1`,
    [tenantId, only.beforeSwitch === true],
  );
  return open !== undefined;
}

/**
 * When the tenant's latest switch has settled; null when it has, or when there was none. Read from
 * the platform database, never from a route a process keeps. A caller that keeps the tenant's
 * database id to compare it later reads that id before it asks here: a switch writes both in one
 * transaction, so one between the two is seen here, and a later one by the comparison. The other
 * way round, a switch in between would be seen by neither.
 */
export async function switchSettlesAt(
  tenantId: string,
  now: Date,
  runner: SqlRunner = authDb('admin'),
): Promise<Date | null> {
  const [last] = await runner.query<{ switched: string | null }>(
    `select to_char(max(switched_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as switched
       from platform.tenant_moves where tenant_id = $1::uuid`,
    [tenantId],
  );
  if (!last?.switched) return null;
  const settled = Date.parse(last.switched) + MOVE_SETTLE_MS;
  return settled > now.getTime() ? new Date(settled) : null;
}
