// getTenantDb: the only way to tenant data (docs/contracts/tenancy.md §4.1). One connection pool
// per database URL; the database of a tenant comes from `platform.tenants.database_id` through
// `tenant_runtime` and is cached for a short time.
import postgres from 'postgres';
import type { DbRole, Row, TenantDb, TenantReadTx, TenantWriteTx } from './contract.ts';
import { TenantNotFoundError } from './contract.ts';
import { assertNotDispatch, currentDbRole } from './db-role.ts';
import { commandEnv, type Env, loadDbEnv } from './env.ts';
import { platformApi } from './platform-api.ts';

export type Sql = ReturnType<typeof postgres>;

const asJsonText = (x: unknown): string => (typeof x === 'string' ? x : JSON.stringify(x));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POOL_SIZE = 10;
const DATABASE_CACHE_MS = 60_000;
const DEFAULT_STATEMENT_TIMEOUT_MS = 10_000;

/** `TENANT_STATEMENT_TIMEOUT_MS` read at call time: a positive integer, else 10 s (F-10). */
function statementTimeoutMs(): number {
  const text = (process.env.TENANT_STATEMENT_TIMEOUT_MS ?? '').trim();
  const ms = /^\d+$/.test(text) ? Number(text) : 0;
  return Number.isSafeInteger(ms) && ms > 0 ? ms : DEFAULT_STATEMENT_TIMEOUT_MS;
}

const pools = new Map<string, Sql>();

/** The pool of one connection URL, created on first use; idle connections close themselves. */
function poolOfUrl(url: string): Sql {
  let sql = pools.get(url);
  if (!sql) {
    sql = postgres(url, {
      max: POOL_SIZE,
      idle_timeout: 20,
      onnotice: () => {},
      // Parameters are sent as they are: a string for a json parameter is the JSON text.
      types: {
        json: { to: 114, from: [114, 3802], serialize: asJsonText, parse: JSON.parse },
        jsonb: { to: 3802, from: [], serialize: asJsonText, parse: JSON.parse },
      },
    });
    pools.set(url, sql);
  }
  return sql;
}

/** The pool for one tenant database id and role; internal (also used by the test seam). */
export function tenantPool(databaseId: string, role: DbRole, env?: Env): Sql {
  const { tenantUrls } = loadDbEnv(role, commandEnv(undefined, env));
  const url = tenantUrls[databaseId.toLowerCase()];
  if (!url) throw new Error(`no tenant database "${databaseId}" is configured`);
  return poolOfUrl(url);
}

const databaseIds = new Map<string, { databaseId: string; at: number }>();

async function databaseIdOf(tenantId: string, role: DbRole, env?: Env): Promise<string> {
  const { platformUrl } = loadDbEnv(role, commandEnv(undefined, env));
  const key = `${platformUrl}|${tenantId}`;
  const cached = databaseIds.get(key);
  if (cached && Date.now() - cached.at < DATABASE_CACHE_MS) return cached.databaseId;
  const runtime = await platformApi(role, env).tenant_runtime(tenantId);
  if (!runtime) throw new TenantNotFoundError(tenantId);
  databaseIds.set(key, { databaseId: runtime.databaseId, at: Date.now() });
  return runtime.databaseId;
}

interface TenantContext {
  role: DbRole;
  env: Env | undefined;
}
/** How a `TenantDb` was made, for `runWriteTransaction`; nothing else can reach it. */
const contexts = new WeakMap<TenantDb, TenantContext>();

/** One transaction of the tenant, `read only` or `read write`, with `app.tenant_id` set. */
async function inTenantTransaction<T>(
  tenantId: string,
  { role, env }: TenantContext,
  mode: 'read only' | 'read write',
  fn: (tx: TenantWriteTx) => Promise<T>,
): Promise<T> {
  const databaseId = await databaseIdOf(tenantId, role, env);
  const sql = tenantPool(databaseId, role, env);
  return (await sql.begin(mode, async (tx) => {
    // The setting ends with the transaction, so the pooled connection keeps no tenant.
    await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    // A costly query ends with SQLSTATE 57014 instead of holding the connection (F-10); like the
    // tenant, the setting ends with the transaction. Migrations are not limited.
    if (role !== 'migrator') {
      await tx.unsafe(`select set_config('statement_timeout', $1, true)`, [
        `${statementTimeoutMs()}ms`,
      ]);
    }
    const runner: TenantWriteTx = {
      tenantId,
      async query<R extends Row = Row>(text: string, params: readonly unknown[] = []) {
        // Never the simple protocol: it would accept several statements in one text, and
        // `commit; ...` would leave the transaction and its tenant.
        const rows = await tx.unsafe(text, params as never[], { simple: false });
        return rows.map((row) => ({ ...row })) as unknown as R[];
      },
    };
    return fn(runner);
  })) as T;
}

/**
 * Tenant data of one tenant. `env` is for the online-step runner, which names its own target;
 * application code uses `getTenantDb`.
 */
export function tenantDbFor(tenantId: string, role: DbRole, env?: Env): TenantDb {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) {
    throw new TypeError('getTenantDb: the tenant id must be a UUID');
  }
  assertNotDispatch(role, 'getTenantDb');
  const context: TenantContext = { role, env };
  const db: TenantDb = {
    tenantId,
    read<T>(fn: (tx: TenantReadTx) => Promise<T>): Promise<T> {
      return inTenantTransaction(tenantId, context, 'read only', fn);
    },
  };
  contexts.set(db, context);
  return db;
}

/**
 * The one writable tenant transaction. Internal to this package and not exported from its entry
 * points: only `commitChange` (write-path.ts) calls it.
 */
export async function runWriteTransaction<T>(
  db: TenantDb,
  fn: (tx: TenantWriteTx) => Promise<T>,
): Promise<T> {
  const context = contexts.get(db);
  if (!context) throw new TypeError('commitChange: the database handle is not from getTenantDb');
  return inTenantTransaction(db.tenantId, context, 'read write', fn);
}

/** The only way to tenant data: routes by `tenants.database_id`, cached. */
export function getTenantDb(tenantId: string, role?: DbRole): TenantDb {
  return tenantDbFor(tenantId, role ?? currentDbRole());
}

/**
 * Deletes every row of one tenant in its database: `tenant_fn.purge_tenant` on the admin role,
 * which only the staff API's tenant deletion calls. Nothing is written to the audit log or the
 * outbox, since those rows go too.
 */
export async function purgeTenantData(tenantId: string): Promise<void> {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) {
    throw new TypeError('purgeTenantData: the tenant id must be a UUID');
  }
  const databaseId = await databaseIdOf(tenantId, 'admin', undefined);
  await tenantPool(databaseId, 'admin').unsafe('select tenant_fn.purge_tenant($1::uuid)', [
    tenantId,
  ]);
}
