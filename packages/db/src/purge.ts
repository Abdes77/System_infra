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
// `closeTenantUnless` is the same for a deletion that some rows of the tenant stop.
// The database asks for that itself: for a tenant no deletion closed, `purgeTenantBatch`, `purgeTenantData`
// and `tenantRowsLeft` are refused with `TenantNotBeingDeletedError`, and nothing is removed.
// `tenantRowsLeft` is the proof at the end: which tables still hold a row of the tenant.
import type { TenantReadTx } from './contract.ts';
import type { Env } from './env.ts';
import {
  databaseIdOf,
  openTenantPool,
  poolAfterAuthFailure,
  type Sql,
  tenantStatement,
} from './tenant-db.ts';

/**
 * The tenant's database refused to remove rows of it, or to close it, because no deletion closed the
 * tenant there (`not_closed_for_deletion`, migration 3002): it takes writes, or somebody else holds it
 * closed (a move). Nothing was removed and nothing was changed.
 */
export class TenantNotBeingDeletedError extends Error {
  readonly code = 'not_closed_for_deletion';
  constructor(tenantId: string, cause: unknown) {
    super(`tenant ${tenantId} is not closed for a deletion in its database`, { cause });
    this.name = 'TenantNotBeingDeletedError';
  }
}

/** `failure`, or `TenantNotBeingDeletedError` when it is that refusal of the tenant's database. */
export function purgeFailure(tenantId: string, failure: unknown): unknown {
  const { code, message } = (failure ?? {}) as { code?: unknown; message?: unknown };
  return code === 'P0001' && message === 'not_closed_for_deletion'
    ? new TenantNotBeingDeletedError(tenantId, failure)
    : failure;
}

const refusedAs = (tenantId: string) => (failure: unknown) => {
  throw purgeFailure(tenantId, failure);
};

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
  ).catch(refusedAs(tenantId));
  return Number(row?.n);
}

/**
 * Deletes every row of one tenant in its database: `tenant_fn.purge_tenant` on the admin role,
 * which only the staff API's tenant deletion calls. Nothing is written to the audit log or the
 * outbox, since those rows go too. `env` names the connection variables (default the process
 * environment), as `tenantDbFor` takes them (TS6AS09: a test target's registry database).
 */
export async function purgeTenantData(tenantId: string, env?: Env): Promise<void> {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) {
    throw new TypeError('purgeTenantData: the tenant id must be a UUID');
  }
  const databaseId = await databaseIdOf(tenantId, 'admin', env);
  const sql = await openTenantPool(databaseId, 'admin', env);
  await tenantStatement(sql, databaseId, 'admin', env, 'select tenant_fn.purge_tenant($1::uuid)', [
    tenantId,
  ]).catch(refusedAs(tenantId));
}

/** The most `closeTenantToChanges` waits for the tenant's writes under way. */
export const CLOSE_WRITES_WAIT_MS = 2_000;

/**
 * Marks the tenant's database so that it takes no write of the tenant any more, from no process
 * (`TenantMovingError`); reads go on. It first waits for the writes under way,
 * `CLOSE_WRITES_WAIT_MS` at most (then it throws SQLSTATE 55P03 and nothing is marked: try again
 * later), so when it answers, every row the tenant will ever have is committed. The answer: whether
 * writes were still let in until now. Only for a deletion that nothing stops any more: the
 * mark stays after it, and no app role can take it away. It is also what the functions above ask for. A
 * tenant that somebody else closed is refused: `TenantNotBeingDeletedError`.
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
  ).catch(refusedAs(tenantId));
  return row?.closed === true;
}

/**
 * The most one statement of `closeTenantUnless` may take, and the most its transaction may stand idle
 * (also while `keep` does something else, or its process is frozen): it holds the tenant's hosting lock whole.
 */
export const CLOSE_STATEMENT_MS = 10_000;

/** Ends the transaction of `closeTenantUnless`, so that it closes nothing. */
class KeptOpen extends Error {}

/** Ends the transaction of `provedOpen`, so that it writes nothing. */
class FoundOpen extends Error {}

/**
 * `closeTenantUnless` failed with `cause`, and the tenant's database proved afterwards that the
 * tenant is open: nothing was closed. Any other error of it leaves that unknown.
 */
export class TenantNotClosedError extends Error {
  constructor(tenantId: string, cause: unknown) {
    super(`tenant ${tenantId} could not be closed to changes and is still open`, { cause });
    this.name = 'TenantNotClosedError';
  }
}

/** The limits of the current transaction, for the statements after this one. */
const closeLimits = (tx: Pick<Sql, 'unsafe'>) =>
  tx.unsafe(
    `select set_config('lock_timeout', $1, true), set_config('statement_timeout', $2, true),
            set_config('idle_in_transaction_session_timeout', $2, true)`,
    [`${CLOSE_WRITES_WAIT_MS}ms`, `${CLOSE_STATEMENT_MS}ms`],
  );

/** Asks for a write as every write asks (`hosting.enter`), always rolled back; `FoundOpen` when it was let in. */
async function tryToEnter(tenantId: string, databaseId: string, env?: Env): Promise<never> {
  const sql = await openTenantPool(databaseId, 'admin', env);
  return sql.begin(async (tx) => {
    await closeLimits(tx);
    await tx.unsafe('select hosting.enter($1::uuid, $2, true)', [tenantId, databaseId]);
    throw new FoundOpen();
  }) as Promise<never>;
}

/**
 * Whether the tenant's database lets a write of the tenant in now. It waits for the lock that a closing
 * holds until it ended, so one whose commit is under way is decided first. A refusal, or no answer: false.
 */
async function provedOpen(tenantId: string, databaseId: string, env?: Env): Promise<boolean> {
  return tryToEnter(tenantId, databaseId, env).catch((failure) => failure instanceof FoundOpen);
}

/**
 * Whether the tenant's database takes writes of the tenant: false only when it says that it does not
 * (`TENANT_MOVING`: a deletion closed it, or a move is under way). Any other failure is thrown, so
 * no answer is never read as "closed".
 */
export async function tenantIsOpen(tenantId: string, env?: Env): Promise<boolean> {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) {
    throw new TypeError('tenantIsOpen: the tenant id must be a UUID');
  }
  const databaseId = await databaseIdOf(tenantId, 'admin', env);
  return tryToEnter(tenantId, databaseId, env).catch((failure: unknown) => {
    if (failure instanceof FoundOpen) return true;
    const { code, message } = failure as { code?: unknown; message?: unknown };
    if (code === 'P0001' && message === 'TENANT_MOVING') return false;
    throw failure;
  });
}

/**
 * `closeTenantToChanges` for a deletion that rows of the tenant may still stop: in one transaction it
 * closes, then asks `keep`, which reads (only reads) the tenant's rows as they will stay, with every
 * write that was under way; `wasOpen` tells it whether writes were still let in until now. True from `keep`, or a throw anywhere, undoes the closing: no process ever
 * saw it, and the tenant is as it was. The closing commits right after `keep` said no, so what must still
 * hold then is checked at its end. The answer: whether the tenant is closed now. A tenant that is
 * held closed for another reason, or that the database holds no longer, throws (`TenantNotBeingDeletedError`).
 * After a failure the caller has to know whether the closing was committed, as the answer of the commit
 * may be what was lost. So the database is asked (`provedOpen`): `TenantNotClosedError` when the tenant is
 * open; the failure itself when it is closed, or when nothing proves the one or the other.
 */
export async function closeTenantUnless(
  tenantId: string,
  keep: (tx: Pick<TenantReadTx, 'query' | 'tenantId'>, wasOpen: boolean) => Promise<boolean>,
  env?: Env,
): Promise<boolean> {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) {
    throw new TypeError('closeTenantUnless: the tenant id must be a UUID');
  }
  const databaseId = await databaseIdOf(tenantId, 'admin', env);
  const run = (sql: Sql) =>
    sql.begin(async (tx) => {
      await closeLimits(tx);
      const [row] = await tx.unsafe('select tenant_fn.close_tenant_writes($1::uuid) as closed', [
        tenantId,
      ]);
      await tx.unsafe('set transaction read only');
      // Sets `app.tenant_id` too, for the rows that `keep` reads.
      await tx.unsafe('select hosting.enter($1::uuid, $2, false)', [tenantId, databaseId]);
      const query = (async (text: string, params: readonly unknown[] = []) => [
        ...(await tx.unsafe(text, params as never[])),
      ]) as unknown as TenantReadTx['query'];
      if (await keep({ tenantId, query }, row?.closed === true)) throw new KeptOpen();
    });
  try {
    const sql = await openTenantPool(databaseId, 'admin', env);
    await run(sql).catch(async (failure: unknown) => {
      const again = await poolAfterAuthFailure(sql, failure, databaseId, 'admin', env);
      if (!again) throw failure;
      await run(again);
    });
  } catch (failure) {
    if (failure instanceof KeptOpen) return false;
    const refused = purgeFailure(tenantId, failure);
    if (refused instanceof TenantNotBeingDeletedError) throw refused;
    if (await provedOpen(tenantId, databaseId, env)) {
      throw new TenantNotClosedError(tenantId, failure);
    }
    throw failure;
  }
  return true;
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
    throw purgeFailure(tenantId, failure);
  }
  return left;
}
