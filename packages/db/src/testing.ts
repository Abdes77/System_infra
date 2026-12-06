// @erp/db/testing: what tests may use to reach the local databases (docs/contracts/tenancy.md
// §9). Nothing outside tests imports this file. `createTestTenant` (S009), `poolProbe` and
// `unsafeDbEnv` (S010) are stubs: each throws until the step named in its message replaces it.
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import type {
  DbRole,
  DbTarget,
  Row,
  SqlRunner,
  TenantDatabase,
  TestTenant,
  TestTenantOptions,
} from './contract.ts';
import { commandEnv, loadDbEnv } from './env.ts';

/** The connection URL of one role to one target, from the environment of the run. */
function urlOf(role: DbRole, target: DbTarget): string {
  const { platformUrl, tenantUrls } = loadDbEnv(role, commandEnv(undefined));
  if (target === 'platform') return platformUrl;
  const id = target === 'tenant' ? 'main' : target.slice('tenant:'.length).toLowerCase();
  const url = tenantUrls[id];
  if (!url) throw new Error(`no tenant database "${id}" is configured`);
  return url;
}

const asJsonText = (x: unknown): string => (typeof x === 'string' ? x : JSON.stringify(x));

function notBuilt(name: string, step: string): never {
  throw new Error(`${name} is not built yet (step ${step})`);
}

/** A fresh tenant id with no platform row behind it: enough for SQL-level tests. */
export function newTenantId(): string {
  return randomUUID();
}

/**
 * Runs `fn` on one dedicated connection as the given role. Statements are sent as they are,
 * with no implicit transaction; the connection is closed afterwards, which rolls back
 * whatever was left open.
 */
export async function withConn<T>(
  role: DbRole,
  target: DbTarget,
  fn: (conn: SqlRunner) => Promise<T>,
): Promise<T> {
  const sql = postgres(urlOf(role, target), {
    max: 1,
    max_lifetime: null,
    onnotice: () => {},
    // Parameters are sent as they are: a string for a json parameter is the JSON text.
    types: {
      json: { to: 114, from: [114, 3802], serialize: asJsonText, parse: JSON.parse },
      jsonb: { to: 3802, from: [], serialize: asJsonText, parse: JSON.parse },
    },
  });
  const conn: SqlRunner = {
    async query<R extends Row = Row>(text: string, params: readonly unknown[] = []) {
      const rows = await sql.unsafe(text, params as never[]);
      return rows.map((row) => ({ ...row })) as unknown as R[];
    },
  };
  try {
    return await fn(conn);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** The tenant databases of this run: `main` alone, or `main` and `b` under `pnpm test:split`. */
export function tenantDatabases(): TenantDatabase[] {
  const { tenantUrls } = loadDbEnv('migrator', commandEnv(undefined));
  return Object.entries(tenantUrls).map(([id, url]) => ({
    id,
    target: id === 'main' ? 'tenant' : (`tenant:${id}` as const),
    name: new URL(url).pathname.replace(/^\//, ''),
  }));
}

/** Deletes every row of one tenant in every tenant database (`tenant_fn.purge_tenant`). */
export async function purgeTenant(tenantId: string): Promise<void> {
  for (const db of tenantDatabases()) {
    await withConn('admin', db.target, async (conn) => {
      await conn.query('select tenant_fn.purge_tenant($1::uuid)', [tenantId]);
    });
  }
}

/** A tenant with its platform rows (`tenants`, `tenant_domains`); no signup, no organization. */
export function createTestTenant(_opts?: TestTenantOptions): Promise<TestTenant> {
  return notBuilt('createTestTenant', 'S009');
}

/**
 * Test seam: runs one statement on a connection taken from the pool `getTenantDb` uses for
 * that tenant database and role, outside any transaction and without setting a tenant.
 */
export function poolProbe<R extends Row = Row>(
  _databaseId: string,
  _text: string,
  _role?: DbRole,
): Promise<R[]> {
  return notBuilt('poolProbe', 'S010');
}

/** Environment that makes an API entry connect as the local superuser or as the table owner. */
export function unsafeDbEnv(_kind: 'superuser' | 'owner'): Record<string, string> {
  return notBuilt('unsafeDbEnv', 'S010');
}
