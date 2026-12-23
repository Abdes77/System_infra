// assertSafeDbRole (docs/contracts/tenancy.md §4.3): refuses a database role that could see
// across tenants. Called at start-up and by the health route of each API entry. The check itself,
// `unsafeRoleReason`, takes the role to check as a parameter (the connection's own role when it is
// null), so the standby switch-over (tools/standby/switch.mjs, docs/design/part-31.md 2.7) checks
// the application roles of a database it opens with the same query over its own connection.
import postgres, { type ISql } from 'postgres';
import type { UnsafeDbRoleReason } from './contract.ts';
import { UnsafeDbRoleError } from './contract.ts';
import { commandEnv, type DbEnv, type Env, loadDbEnv } from './env.ts';
import { errorFields, localDatabaseIds, servedIds } from './region-sweep.ts';
import { appRegionProblem, isRegionalDeployment } from './regions.ts';
import { databaseUrl } from './registry.ts';
import { scrubUrlError } from './url-scrub.ts';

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
  limitMs?: number,
): Promise<UnsafeDbRoleReason | null> {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  // Drops the connection whatever it waits for: to open, to sign in or for the answer.
  const timer =
    limitMs === undefined ? undefined : setTimeout(() => void sql.end({ timeout: 0 }), limitMs);
  try {
    return await reasonOver(sql, null, kind);
  } finally {
    clearTimeout(timer);
    await sql.end({ timeout: 5 });
  }
}

// Checks that are running, by kind and connection URLs. Callers that arrive while one runs
// share it, so a burst of health requests opens one set of connections, not one per request.
const running = new Map<string, Promise<void>>();

/** `limitMs`: how long each URL may take; default only the driver's 30 s to connect. */
async function check(kind: 'client' | 'admin', urls: string[], limitMs?: number): Promise<void> {
  const found = new Set<UnsafeDbRoleReason>();
  for (const url of urls) {
    const reason = await unsafeReason(url, kind, limitMs);
    if (reason) found.add(reason);
  }
  refuse(found);
}

/** The same reason whichever database is checked first: the most serious one wins. */
function refuse(found: ReadonlySet<UnsafeDbRoleReason>): void {
  const reason = ORDER.find((r) => found.has(r));
  if (reason) throw new UnsafeDbRoleError(reason);
}

/**
 * How long a database of the registry may take for the check. One that does not answer stops no
 * app, so it must not use up the readiness route's 5 s either; they are checked side by side, so
 * several that do not answer take no longer than one, and hide no unsafe role on another.
 */
const REGISTRY_CHECK_MS = 3000;

/**
 * The check of the client: the platform connection and each tenant database the environment names,
 * except one whose listed region another deployment serves, which the guard of tenant-db.ts refuses
 * to the client anyway. An `APP_REGION` that is unfit leaves none out: nothing tells whose they are.
 * A regional deployment names no tenant URL, so there the client's sealed credential of each
 * database it serves is checked too; one that cannot be reached is logged only.
 */
async function checkClient({ platformUrl, tenantUrls }: DbEnv, env: Env): Promise<void> {
  const named = Object.keys(tenantUrls);
  const local = isRegionalDeployment(env)
    ? await localDatabaseIds({ role: 'client', env })
    : await servedIds(named, 'client', env);
  const own = Object.entries(tenantUrls)
    .filter(([id]) => local.includes(id) || appRegionProblem(env) !== null)
    .map(([, url]) => url);
  await check('client', [...new Set([platformUrl, ...own])]);
  const found = new Set<UnsafeDbRoleReason>();
  const checkListed = async (id: string): Promise<void> => {
    let url = '';
    try {
      url = await databaseUrl(id, 'client', env);
      await check('client', [url], REGISTRY_CHECK_MS);
    } catch (error) {
      if (error instanceof UnsafeDbRoleError) {
        found.add(error.reason);
        return;
      }
      console.error(
        `db.role_unchecked ${JSON.stringify({ id, ...errorFields(scrubUrlError(error, url)) })}`,
      );
    }
  };
  await Promise.all(local.filter((id) => !named.includes(id)).map(checkListed));
  refuse(found);
}

/**
 * Rejects with UnsafeDbRoleError when the role of `kind` connects as a superuser, has
 * `BYPASSRLS`, owns a table of schema `tenant`, or (client) holds a privilege on a table of
 * `platform` or `staff`. Checks the platform connection and every tenant connection of the
 * environment; for the client those its region serves, and in a regional deployment also the
 * registry's (`checkClient`). The environment is read at call time. Nothing is remembered once a
 * check has finished.
 */
export function assertSafeDbRole(kind: 'client' | 'admin'): Promise<void> {
  // A copy: the check of the client reads it again after its first wait.
  const env: Env = { ...process.env };
  let urls: DbEnv;
  try {
    urls = loadDbEnv(kind, commandEnv(undefined, env));
  } catch (error) {
    return Promise.reject(error);
  }
  const all = [...new Set([urls.platformUrl, ...Object.values(urls.tenantUrls)])];
  const key = [kind, env.APP_REGION, env.DATABASE_SECRET_KEYS, ...all].join('\n');
  let pending = running.get(key);
  if (!pending) {
    const work = kind === 'client' ? checkClient(urls, env) : check(kind, all);
    const started = work.finally(() => {
      if (running.get(key) === started) running.delete(key);
    });
    running.set(key, started);
    pending = started;
  }
  return pending;
}
