// @erp/db/testing: what tests may use to reach the local databases (docs/contracts/tenancy.md
// §9). Stubs: every function throws until the step named in its message replaces it. Nothing
// outside tests imports this file.
import type {
  DbRole,
  DbTarget,
  Row,
  SqlRunner,
  TenantDatabase,
  TestTenant,
  TestTenantOptions,
} from './contract.ts';

function notBuilt(name: string, step: string): never {
  throw new Error(`${name} is not built yet (step ${step})`);
}

/** A fresh tenant id with no platform row behind it: enough for SQL-level tests. */
export function newTenantId(): string {
  return notBuilt('newTenantId', 'S008');
}

/**
 * Runs `fn` on one dedicated connection as the given role. Statements are sent as they are,
 * with no implicit transaction; the connection is closed afterwards, which rolls back
 * whatever was left open.
 */
export function withConn<T>(
  _role: DbRole,
  _target: DbTarget,
  _fn: (conn: SqlRunner) => Promise<T>,
): Promise<T> {
  return notBuilt('withConn', 'S008');
}

/** The tenant databases of this run: `main` alone, or `main` and `b` under `pnpm test:split`. */
export function tenantDatabases(): TenantDatabase[] {
  return notBuilt('tenantDatabases', 'S008');
}

/** Deletes every row of one tenant in every tenant database (`tenant_fn.purge_tenant`). */
export function purgeTenant(_tenantId: string): Promise<void> {
  return notBuilt('purgeTenant', 'S008');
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
