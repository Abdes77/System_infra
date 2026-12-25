// Deletion in batches (docs/design/part-11.md 2.10; track T11F): one call of an owner function
// of a tenant database each, on the admin role's pool, outside any transaction, as
// `purgeTenantData`. The functions check the table, the limit and the tenant themselves:
// `tenant_fn.purge_tenant_batch` refuses a name that is not a table of schema `tenant` with
// SQLSTATE `P0001` `invalid_table`, a limit outside 1 to 10,000 with `invalid_limit`. Nothing is
// written to the audit log or the outbox, since those rows go too (the deletion retains the audit
// rows first, T11FS05). The pool comes from `openTenantPool`, so a database the environment does
// not name is reached with its sealed credential (design part-30 2.3), and a rotated password is
// read once more (`tenantStatement`). `env` names the connection variables (default the process
// environment), as `purgeTenantData` takes them.
// `closeTenantToChanges` comes before all of it: from then on nobody writes for the tenant.
// `tenantRowsLeft` is the proof at the end: which tables still hold a row of the tenant.
import type { Env } from './env.ts';
import { databaseIdOf, openTenantPool, tenantStatement } from './tenant-db.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The tables of schema `tenant` of one tenant database in an order in which they can be emptied:
 * a table that holds a foreign key before the table it references, otherwise by name.
 */
export async function purgeOrder(databaseId: string, env?: Env): Promise<string[]> {
  if (typeof databaseId !== 'string' || databaseId === '') {
    throw new TypeError('purgeOrder: the database id must be a non-empty string');
  }
  const rows = await tenantStatement(
    await openTenantPool(databaseId, 'admin', env),
    databaseId,
    'admin',
    env,
    'select t as name from tenant_fn.purge_order() t',
  );
  return rows.map((r) => String(r.name));
}

/**
 * Deletes at most `limit` rows of one tenant from `table` (a table of schema `tenant`,
 * unqualified) in the tenant's database; answers how many went. A tenant is emptied by calling
 * it for every table of `purgeOrder` until it answers 0.
 */
export async function purgeTenantBatch(
  tenantId: string,
  table: string,
  limit: number,
  env?: Env,
): Promise<number> {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) {
    throw new TypeError('purgeTenantBatch: the tenant id must be a UUID');
  }
  if (typeof table !== 'string')
    throw new TypeError('purgeTenantBatch: the table must be a string');
  if (!Number.isSafeInteger(limit) || limit < -2_147_483_648 || limit > 2_147_483_647) {
    throw new TypeError('purgeTenantBatch: the limit must be a whole number');
  }
  const databaseId = await databaseIdOf(tenantId, 'admin', env);
  const [row] = await tenantStatement(
    await openTenantPool(databaseId, 'admin', env),
    databaseId,
    'admin',
    env,
    'select tenant_fn.purge_tenant_batch($1::uuid, $2::text, $3::int4) as n',
    [tenantId, table, limit],
  );
  return Number(row?.n);
}

/** The most `closeTenantToChanges` waits for the tenant's writes under way. */
export const CLOSE_WRITES_WAIT_MS = 2_000;

/**
 * Marks the tenant's database so that it takes no write of the tenant any more, from no process
 * (`TenantMovingError`); reads go on. It first waits for the writes under way,
 * `CLOSE_WRITES_WAIT_MS` at most (then it throws SQLSTATE 55P03 and nothing is marked: try again
 * later), so when it answers, every row the tenant will ever have is committed. The answer: whether
 * writes were still let in until now. Only for a deletion that nothing stops any more: the
 * mark stays after it, and no app role can take it away.
 */
export async function closeTenantToChanges(tenantId: string, env?: Env): Promise<boolean> {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) {
    throw new TypeError('closeTenantToChanges: the tenant id must be a UUID');
  }
  const databaseId = await databaseIdOf(tenantId, 'admin', env);
  // One statement, its own transaction: `case` sets the wait, for this transaction only, before the call.
  const [row] = await tenantStatement(
    await openTenantPool(databaseId, 'admin', env),
    databaseId,
    'admin',
    env,
    `select case when set_config('lock_timeout', $2, true) is not null
                 then tenant_fn.close_tenant_writes($1::uuid) end as closed`,
    [tenantId, `${CLOSE_WRITES_WAIT_MS}ms`],
  );
  return row?.closed === true;
}

/** The most `tenantRowsLeft` waits for the tenant's writes under way (and for any one table). */
export const ROWS_LEFT_WAIT_MS = 2_000;

/** Ends the transaction of `tenantRowsLeft`, so that it removes nothing. */
class LookedAt extends Error {}

/**
 * The tables of schema `tenant`, or those of `tables`, that still hold a row of the tenant. It
 * first waits for the tenant's writes under way: every write of an app role holds the tenant's
 * records lock shared until it ends, and this takes it whole, `ROWS_LEFT_WAIT_MS` at most (then it
 * throws SQLSTATE 55P03: look again later). So a row that was written but not committed when the
 * look began is seen too. The look is `purge_tenant_batch` of one row per table in a transaction
 * that is always rolled back: the admin role may not read every table, but it may purge each one.
 */
export async function tenantRowsLeft(
  tenantId: string,
  tables?: readonly string[],
  env?: Env,
): Promise<string[]> {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) {
    throw new TypeError('tenantRowsLeft: the tenant id must be a UUID');
  }
  const databaseId = await databaseIdOf(tenantId, 'admin', env);
  const names = tables ?? (await purgeOrder(databaseId, env));
  const sql = await openTenantPool(databaseId, 'admin', env);
  let left: string[] = [];
  try {
    await sql.begin(async (tx) => {
      await tx.unsafe(`select set_config('lock_timeout', $1, true)`, [`${ROWS_LEFT_WAIT_MS}ms`]);
      await tx.unsafe(
        `select pg_advisory_xact_lock(hashtextextended('erp.records:' || ($1::uuid)::text, 0))`,
        [tenantId],
      );
      const rows = await tx.unsafe(
        `select t.name, tenant_fn.purge_tenant_batch($1::uuid, t.name, 1) as n
           from unnest($2::text[]) as t(name)`,
        [tenantId, names as string[]],
      );
      left = rows.filter((r) => Number(r.n) > 0).map((r) => String(r.name));
      throw new LookedAt();
    });
  } catch (failure) {
    if (failure instanceof LookedAt) return left;
    // A row that another one still names: the table that names it holds more than the one row.
    const { code, table_name: table } = failure as { code?: unknown; table_name?: unknown };
    if (code === '23503') return [typeof table === 'string' ? table : 'unknown'];
    throw failure;
  }
  return left;
}
