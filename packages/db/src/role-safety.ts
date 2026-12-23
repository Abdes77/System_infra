// assertSafeDbRole (docs/contracts/tenancy.md §4.3): refuses a database role that could see
// across tenants. Called at start-up and by the health route of each API entry. The check itself,
// `unsafeRoleReason`, takes the role to check as a parameter (the connection's own role when it is
// null), so the standby switch-over (tools/standby/switch.mjs, docs/design/part-31.md 2.7) checks
// the application roles of a database it opens with the same query over its own connection.
import postgres, { type ISql } from 'postgres';
import type { UnsafeDbRoleReason } from './contract.ts';
import { UnsafeDbRoleError } from './contract.ts';
import { commandEnv, loadDbEnv } from './env.ts';

// `$1` is the role to check; null checks the connection's own role (`current_user`).
const CHECK = `
  select r.rolsuper as superuser,
         r.rolbypassrls as bypassrls,
         exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'tenant' and c.relkind in ('r', 'p', 'v', 'm', 'f')
                    and pg_has_role(r.rolname, c.relowner, 'MEMBER')) as owns_tenant_table,
         exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname in ('platform', 'staff') and c.relkind in ('r', 'p', 'v', 'm', 'f')
                    and (has_table_privilege(r.rolname, c.oid,
                           'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
                      or has_any_column_privilege(r.rolname, c.oid,
                           'SELECT, INSERT, UPDATE, REFERENCES'))) as platform_privilege
    from pg_roles r where r.rolname = coalesce($1::name, current_user)`;

const ORDER: UnsafeDbRoleReason[] = [
  'superuser',
  'bypassrls',
  'owns-tenant-table',
  'platform-privilege',
];

/** The check of `role` (null: the connection's own role) over `sql`, in the order of ORDER. */
async function reasonOver(
  sql: ISql,
  role: string | null,
  kind: 'client' | 'admin',
): Promise<UnsafeDbRoleReason | null> {
  const [row] = await sql.unsafe(CHECK, [role]);
  if (!row) return 'superuser';
  if (row.superuser) return 'superuser';
  if (row.bypassrls) return 'bypassrls';
  if (row.owns_tenant_table) return 'owns-tenant-table';
  if (kind === 'client' && row.platform_privilege) return 'platform-privilege';
  return null;
}

/**
 * The first reason why the role named `role` is not a safe role of `kind` in the database of
 * `sql` (any connection or transaction there, whatever its own role), or null when it is safe: the
 * check of `assertSafeDbRole` for a named role. A role that does not exist reads `superuser`, as
 * the connection's own role without a row does.
 */
export function unsafeRoleReason(
  sql: ISql,
  role: string,
  kind: 'client' | 'admin',
): Promise<UnsafeDbRoleReason | null> {
  return reasonOver(sql, role, kind);
}

/**
 * Why the role that `url` connects as is unsafe for `kind`, or null. Internal to this package:
 * `assertSafeDbRole` and the identity check of a reporting copy (reporting.ts) call it.
 */
export async function unsafeReason(
  url: string,
  kind: 'client' | 'admin',
): Promise<UnsafeDbRoleReason | null> {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    return await reasonOver(sql, null, kind);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

// Checks that are running, by kind and connection URLs. Callers that arrive while one runs
// share it, so a burst of health requests opens one set of connections, not one per request.
const running = new Map<string, Promise<void>>();

async function check(kind: 'client' | 'admin', urls: string[]): Promise<void> {
  const found = new Set<UnsafeDbRoleReason>();
  for (const url of urls) {
    const reason = await unsafeReason(url, kind);
    if (reason) found.add(reason);
  }
  // The same reason whichever database is checked first: the most serious one wins.
  const reason = ORDER.find((r) => found.has(r));
  if (reason) throw new UnsafeDbRoleError(reason);
}

/**
 * Rejects with UnsafeDbRoleError when the role of `kind` connects as a superuser, has
 * `BYPASSRLS`, owns a table of schema `tenant`, or (client) holds a privilege on a table of
 * `platform` or `staff`. Checks the platform connection and every tenant connection; the
 * environment is read at call time. Nothing is remembered once a check has finished.
 */
export function assertSafeDbRole(kind: 'client' | 'admin'): Promise<void> {
  let urls: string[];
  try {
    const { platformUrl, tenantUrls } = loadDbEnv(kind, commandEnv(undefined));
    urls = [...new Set([platformUrl, ...Object.values(tenantUrls)])];
  } catch (error) {
    return Promise.reject(error);
  }
  const key = [kind, ...urls].join('\n');
  let pending = running.get(key);
  if (!pending) {
    const started = check(kind, urls).finally(() => {
      if (running.get(key) === started) running.delete(key);
    });
    running.set(key, started);
    pending = started;
  }
  return pending;
}

/**
 * The check of `assertSafeDbRole` on the given URLs of a `kind` role, for a database that is not
 * in the environment yet. Rejects with UnsafeDbRoleError; with a fixed sentence when a URL could
 * not be checked, because the error of a malformed URL holds the URL and its password.
 */
export async function assertSafeDbRoleAt(
  kind: 'client' | 'admin',
  urls: readonly string[],
): Promise<void> {
  if (urls.length === 0) throw new Error('no database URL to check the login role at');
  try {
    await check(kind, [...new Set(urls)]);
  } catch (error) {
    if (error instanceof UnsafeDbRoleError) throw error;
    const state = error instanceof postgres.PostgresError ? ` (SQLSTATE ${error.code})` : '';
    throw new Error(`the login role of a database URL could not be checked${state}`);
  }
}
