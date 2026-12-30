// assertSafeDbRole (docs/contracts/tenancy.md §4.3): refuses a database role that could see
// across tenants. Called at start-up and by the health route of each API entry. The check itself,
// `unsafeRoleReason` (role-check.ts), takes the role to check as a parameter (the connection's own
// role when it is null), so the standby switch-over (tools/standby/switch.mjs,
// docs/design/part-31.md 2.7) checks the application roles of a database it opens with the same
// query over its own connection.
import type { UnsafeDbRoleReason } from './contract.ts';
import { UnsafeDbRoleError } from './contract.ts';
import { commandEnv, type DbEnv, type Env, loadDbEnv } from './env.ts';
import { errorFields, localDatabaseIds, servedIds } from './region-sweep.ts';
import { appRegionProblem, isRegionalDeployment } from './regions.ts';
import { databaseUrl } from './registry.ts';
import { type CheckedKind, unsafeReason } from './role-check.ts';
import { scrubUrlError } from './url-scrub.ts';

export {
  type PlainRoleProblem,
  plainRoleProblem,
  roleAdministrators,
  unsafeReason,
  unsafeRoleReason,
} from './role-check.ts';

const ORDER: UnsafeDbRoleReason[] = [
  'superuser',
  'bypassrls',
  'wrong-role',
  'createrole',
  'createdb',
  'replication',
  'member-of-role',
  'has-member',
  'owns-tenant-table',
  'owns-table',
  'owns-object',
  'platform-privilege',
  'replica-mode',
  'has-setting',
  'may-create',
];

// Checks that are running, by kind and connection URLs. Callers that arrive while one runs
// share it, so a burst of health requests opens one set of connections, not one per request.
const running = new Map<string, Promise<void>>();

/** `limitMs`: how long each URL may take; default only the driver's 30 s to connect. */
async function check(kind: CheckedKind, urls: string[], limitMs?: number): Promise<void> {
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
 * Nor does the control plane leave out one it knows nothing of while the list cannot be read.
 * A regional deployment names no tenant URL, so there the client's sealed credential of each
 * database it serves is checked too; one that cannot be reached is logged only.
 */
async function checkClient({ platformUrl, tenantUrls }: DbEnv, env: Env): Promise<void> {
  const named = Object.keys(tenantUrls);
  const local = isRegionalDeployment(env)
    ? await localDatabaseIds({ role: 'client', env })
    : await servedIds(named, 'client', env, { keepUndecided: true });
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
 * `platform` or `staff`; and when a connection of kind `ops` is not signed in and acting as
 * `erp_ops`, or one of another kind is either. `ops` is refused as well when it is not a plain role
 * (`plainRoleProblem`), when a role other than the migrator is a member of it with more than the
 * ADMIN option alone of a role that manages roles and is none of the application's, when it owns
 * anything, holds a privilege on a table of `staff`, `auth` or `platform`, may set
 * `session_replication_role`, has a setting of its own, or may create anything (`OPS_CHECK` of
 * role-check.ts).
 * Checks the platform connection and every tenant connection of the environment; for the client
 * those its region serves, and in a regional deployment also the registry's (`checkClient`).
 * `unsafeRoleReason` is the same check of a named role over an open connection. The environment is
 * read at call time. Nothing is remembered once a check has finished.
 */
export function assertSafeDbRole(kind: CheckedKind): Promise<void> {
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
