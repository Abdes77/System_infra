// The one way client code walks the active tenants and the tenant databases
// (docs/design/part-31.md 2.19, Q31.44): a deployment visits only the tenants and the databases its
// region serves, so the scheduled work of one region never touches another. Staff code (role
// `admin`) is not split by region and visits all. `tools/checks/region-sweeps.mjs` keeps
// `sweep_tenants` and the lists of every region's databases out of the client's code. The list of
// the job queues, `localDispatchIds`, is in queue.ts: this file never loads pg-boss.
import { configuredDatabaseIds } from './change-feed.ts';
import type { DbRole, PlatformApi } from './contract.ts';
import { UnknownDatabaseError } from './contract.ts';
import { currentDbRole } from './db-role.ts';
import type { Env } from './env.ts';
import { platformApi } from './platform-api.ts';
import {
  appRegion,
  appRegionProblem,
  isRegionalDeployment,
  servedDatabaseRegions,
  servingRegion,
} from './regions.ts';
import { databaseRegion, listDatabases, tenantDatabaseIds } from './registry.ts';
import { scrubUrlText } from './url-scrub.ts';

export interface SweepLocalTenantsOptions {
  /** Default: the process role; every role but `admin` visits only its region's tenants. */
  role?: 'client' | 'admin';
  /** The platform functions; default `platformApi(role, env)`. */
  api?: Pick<PlatformApi, 'sweep_region_tenants' | 'sweep_tenants'>;
  /** Default: the process environment (`APP_REGION`, and the connections of `platformApi`). */
  env?: Env;
}

/** SQLSTATE undefined_function: the platform migration that adds the function has not run yet. */
const UNDEFINED_FUNCTION = '42883';

let fallbackLogged = false;

/**
 * The next `limit` active tenants after `after` (null: from the start), in id order, that this
 * deployment serves (`appRegion()`); as `admin`, those of every region. Throws `INVALID_LIMIT` as
 * `sweep_tenants` does.
 *
 * On a platform database without `sweep_region_tenants` (a worker released before the migration
 * ran) the control plane's deployment visits every tenant, as it did before the regions, and says
 * so once per process; in a regional deployment the error stands, because the tenants found that
 * way are another region's.
 */
export async function sweepLocalTenants(
  after: string | null,
  limit: number,
  opts: SweepLocalTenantsOptions = {},
): Promise<string[]> {
  const api = opts.api ?? platformApi(opts.role, opts.env);
  if ((opts.role ?? currentDbRole()) === 'admin') return api.sweep_tenants(after, limit);
  try {
    return await api.sweep_region_tenants(appRegion(opts.env), after, limit);
  } catch (error) {
    const code = (error as { code?: unknown } | null | undefined)?.code;
    if (code !== UNDEFINED_FUNCTION || isRegionalDeployment(opts.env)) throw error;
    if (!fallbackLogged) {
      fallbackLogged = true;
      console.warn(
        'region.sweep_fallback platform_api.sweep_region_tenants is missing (run the platform migrations): visiting the tenants of every region',
      );
    }
    return api.sweep_tenants(after, limit);
  }
}

/** The code and the first line of an error for a log line, without a database URL. */
export function errorFields(error: unknown): { code?: string; message: string } {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  const text = error instanceof Error ? error.message : String(error);
  const message = scrubUrlText(text.split('\n')[0] ?? '', []).slice(0, 200);
  return typeof code === 'string' ? { code, message } : { message };
}

/** Whether `APP_REGION` is unfit: such a process serves no database, and one line says why. */
function servesNone(env?: Env): boolean {
  const problem = appRegionProblem(env);
  if (problem !== null) console.error(`regions.unfit ${problem}: no tenant database is served`);
  return problem !== null;
}

/**
 * The one line of a list that cannot be read. The ids the environment names are used then: they are
 * this deployment's own by configuration, and the guard of tenant-db.ts still refuses the client a
 * database of another region.
 */
function listFailed(role: DbRole, error: unknown): void {
  console.error(`regions.list_failed ${JSON.stringify({ role, ...errorFields(error) })}`);
}

/**
 * The one line of a database whose sealed credential does not open: it alone is left out, and
 * nothing of the sealed value is said.
 */
function credentialUnopened(role: DbRole, id: string): void {
  console.error(`regions.credential_unopened ${JSON.stringify({ id, role })}`);
}

/** Whether this deployment serves `databaseId`, which its environment names. */
async function isServed(databaseId: string, role: DbRole, env?: Env): Promise<boolean> {
  try {
    return servingRegion(await databaseRegion(databaseId, role, env)) === appRegion(env);
  } catch (error) {
    // Without a row it belongs to the control plane's deployment (TS7BS12).
    if (error instanceof UnknownDatabaseError) return !isRegionalDeployment(env);
    throw error;
  }
}

/** `ids` without those of a region that is not served here; rejects when the list is unreadable. */
async function keepServed(ids: readonly string[], role: DbRole, env?: Env): Promise<string[]> {
  // `main` is the control plane's own database: its deployment asks nothing for it.
  const own = isRegionalDeployment(env) ? undefined : 'main';
  if (ids.every((id) => id === own)) return [...ids];
  // `dispatch` reaches no platform database: the client's list tells the regions of its ids.
  const reader = role === 'dispatch' ? 'client' : role;
  // Also when every region is remembered: a list that cannot be read has one answer.
  await listDatabases({ role: reader, env });
  const served: string[] = [];
  for (const id of ids) if (await isServed(id, reader, env)) served.push(id);
  return served;
}

/**
 * Those of `ids`, database ids the environment names, that this deployment's region serves, in
 * their order; all of them when the list of `role` cannot be read (`listFailed`), none when
 * `APP_REGION` is unfit. For the lists of this package (queue.ts, role-safety.ts).
 */
export async function servedIds(
  ids: readonly string[],
  role: DbRole,
  env?: Env,
): Promise<string[]> {
  if (servesNone(env)) return [];
  try {
    return await keepServed(ids, role, env);
  } catch (error) {
    listFailed(role, error);
    return [...ids];
  }
}

export interface LocalDatabaseIdsOptions {
  /** Default: the process role; every role but `admin` gets only the databases of its region. */
  role?: DbRole;
  env?: Env;
}

/**
 * The ids of the tenant databases this deployment's region serves, sorted: those of the registry
 * `role` has a credential for (`tenantDatabaseIds`, asked per served region, so no credential of
 * another region is opened) and those of the environment, without the ones whose listed region is
 * served elsewhere. As `admin`: `tenantDatabaseIds`, every region.
 *
 * A database of a served region whose sealed credential does not open is left out alone, with one
 * line `regions.credential_unopened`. When the list or a credential cannot be read at all, or
 * DATABASE_SECRET_KEYS is missing or malformed: one line `regions.list_failed` and the ids the
 * environment names. With an unfit `APP_REGION`: one line and no id. It rejects only when the
 * environment lacks a URL the role needs.
 */
export async function localDatabaseIds(opts: LocalDatabaseIdsOptions = {}): Promise<string[]> {
  const role = opts.role ?? currentDbRole();
  const { env } = opts;
  if (role === 'admin') return tenantDatabaseIds({ role, env });
  if (servesNone(env)) return [];
  const own = configuredDatabaseIds(env, role);
  const onUnopened = (id: string): void => credentialUnopened(role, id);
  try {
    const ids = new Set<string>();
    for (const region of servedDatabaseRegions(appRegion(env))) {
      for (const id of await tenantDatabaseIds({ role, env, region, onUnopened })) ids.add(id);
    }
    // `tenantDatabaseIds` names the environment's ids whatever the region.
    for (const id of own) ids.delete(id);
    for (const id of await keepServed(own, role, env)) ids.add(id);
    return [...ids].sort();
  } catch (error) {
    listFailed(role, error);
    return own.sort();
  }
}
