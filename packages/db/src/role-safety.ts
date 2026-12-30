// assertSafeDbRole (docs/contracts/tenancy.md §4.3): refuses a database role that could see
// across tenants. Called at start-up and by the health route of each API entry. The check itself,
// `unsafeRoleReason` (role-check.ts), takes the role to check as a parameter (the connection's own
// role when it is null), so the standby switch-over (tools/standby/switch.mjs,
// docs/design/part-31.md 2.7) checks the application roles of a database it opens with the same
// query over its own connection.
import type { UnsafeDbRoleReason } from './contract.ts';
import { UnsafeDbRoleError } from './contract.ts';
import { commandEnv, type DbEnv, type Env, loadDbEnv } from './env.ts';
import { isPostgresError } from './pg-error.ts';
import { errorFields, roleCheckIds } from './region-sweep.ts';
import { appRegionProblem } from './regions.ts';
import { databaseUrl, listDatabases } from './registry.ts';
import { unsafeReason } from './role-check.ts';
import { scrubUrlError } from './url-scrub.ts';

export { unsafeReason, unsafeRoleReason } from './role-check.ts';

const ORDER: UnsafeDbRoleReason[] = [
  'superuser',
  'bypassrls',
  'owns-tenant-table',
  'platform-privilege',
];

// Checks that are running, by kind and connection URLs. Callers that arrive while one runs
// share it, so a burst of health requests opens one set of connections, not one per request.
const running = new Map<string, Promise<void>>();

async function reasonsAt(
  kind: 'client' | 'admin',
  urls: Iterable<string>,
): Promise<Set<UnsafeDbRoleReason>> {
  const found = new Set<UnsafeDbRoleReason>();
  for (const url of urls) {
    const reason = await unsafeReason(url, kind);
    if (reason) found.add(reason);
  }
  return found;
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
 * How long after its last write a dedicated database still counts as in use here, in milliseconds.
 * An idle one suspends itself after five minutes without a query (Neon, hosts/neon.ts) and would be
 * woken by this check, which every new process and every look at the health routes makes.
 */
const IN_USE_MS = 300_000;

/**
 * `ids` without the dedicated databases nobody wrote to lately (`touched_at`, touch.ts): they are
 * asleep or about to be. One that is used again is touched, and the next check looks at it.
 */
async function withoutIdle(
  ids: readonly string[],
  kind: 'client' | 'admin',
  env: Env,
): Promise<string[]> {
  if (ids.length === 0) return [];
  // Cached since `roleCheckIds`; one that cannot be read leaves nothing out.
  const listed = await listDatabases({ role: kind, env }).catch(() => []);
  const now = Date.now();
  const idle = listed.filter(
    (entry) =>
      entry.kind === 'dedicated' &&
      !(entry.touchedAt && Math.abs(now - entry.touchedAt.getTime()) < IN_USE_MS),
  );
  return ids.filter((id) => !idle.some((entry) => entry.id === id));
}

/**
 * The platform connection; each tenant database the environment names (for the client except one
 * whose listed region another deployment serves, which the guard of tenant-db.ts refuses it anyway);
 * and by its sealed credential each database only the registry knows, of the regions served here,
 * for staff of all (`roleCheckIds`).
 *
 * An unsafe role on any of them refuses the process, on one of the registry with a line that names
 * the database: taking that one out of service (`disabled`) ends the refusal. Only of the registry's
 * may one fail to answer: that is one log line, and so is a list that cannot be read. An
 * `APP_REGION` that is unfit leaves out none that is named: nothing tells whose they are.
 */
async function checkAll(
  kind: 'client' | 'admin',
  { platformUrl, tenantUrls }: DbEnv,
  env: Env,
): Promise<void> {
  // First: while the platform does not answer, nobody waits for the list on top of it.
  const atPlatform = await reasonsAt(kind, [platformUrl]);
  const ids = await roleCheckIds(kind, env);
  const own = Object.entries(tenantUrls)
    .filter(([id]) => kind === 'admin' || ids.includes(id) || appRegionProblem(env) !== null)
    .map(([, url]) => url)
    .filter((url) => url !== platformUrl);
  refuse(new Set([...atPlatform, ...(await reasonsAt(kind, new Set(own)))]));
  const found = new Set<UnsafeDbRoleReason>();
  const checkListed = async (id: string): Promise<void> => {
    let url = '';
    try {
      url = await databaseUrl(id, kind, env);
      const reason = await unsafeReason(url, kind, REGISTRY_CHECK_MS);
      if (!reason) return;
      found.add(reason);
      console.error(`db.role_unsafe ${JSON.stringify({ id, reason })}`);
    } catch (error) {
      console.error(
        `db.role_unchecked ${JSON.stringify({ id, ...errorFields(scrubUrlError(error, url)) })}`,
      );
    }
  };
  const listed = ids.filter((id) => !Object.hasOwn(tenantUrls, id));
  await Promise.all((await withoutIdle(listed, kind, env)).map(checkListed));
  refuse(found);
}

/**
 * Rejects with UnsafeDbRoleError when the role of `kind` connects as a superuser, has
 * `BYPASSRLS`, owns a table of schema `tenant`, or (client) holds a privilege on a table of
 * `platform` or `staff`. Checks the platform connection, every tenant connection of the environment
 * and the registry's databases, for the client those its region serves (`checkAll`). The environment is read at call time. Nothing is remembered once a
 * check has finished.
 */
export function assertSafeDbRole(kind: 'client' | 'admin'): Promise<void> {
  // A copy: the check reads it again after its first wait.
  const env: Env = { ...process.env };
  let urls: DbEnv;
  try {
    urls = loadDbEnv(kind, commandEnv(undefined, env));
  } catch (error) {
    return Promise.reject(error);
  }
  const all = [urls.platformUrl, ...Object.values(urls.tenantUrls)];
  const key = [kind, env.APP_REGION, env.DATABASE_SECRET_KEYS, ...all].join('\n');
  let pending = running.get(key);
  if (!pending) {
    const started = checkAll(kind, urls, env).finally(() => {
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
    refuse(await reasonsAt(kind, new Set(urls)));
  } catch (error) {
    if (error instanceof UnsafeDbRoleError) throw error;
    const state = isPostgresError(error) ? ` (SQLSTATE ${error.code})` : '';
    throw new Error(`the login role of a database URL could not be checked${state}`);
  }
}
