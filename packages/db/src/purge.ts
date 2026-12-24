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
 * it for every table of `purgeOrder` until it answers 0. The database is always the one
 * `platform.tenants.database_id` names (cached up to 60 s): never use it to clean the source of a
 * moved tenant or the target of an aborted move, since it would delete the live rows.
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
