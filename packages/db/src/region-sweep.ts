// The one way client code walks the active tenants and the tenant databases
// (docs/design/part-31.md 2.19, Q31.44): a deployment visits only the tenants and the databases its
// region serves, so the scheduled work of one region never touches another. Staff code (roles
// `admin` and `ops`) is not split by region and visits all. `tools/checks/region-sweeps.mjs` keeps
// `sweep_tenants` and the lists of every region's databases out of the client's code. The lists of
// the job queues, `queueDatabases` and `localDispatchIds`, are in queue.ts: this file never loads
// pg-boss.
import { configuredDatabaseIds } from './change-feed.ts';
import type { DbRole, PlatformApi } from './contract.ts';
import { UnknownDatabaseError } from './contract.ts';
import { currentDbRole } from './db-role.ts';
import type { Env } from './env.ts';
import { answerWithin } from './no-answer.ts';
import { platformApi } from './platform-api.ts';
import {
  appRegion,
  appRegionProblem,
  isRegionalDeployment,
  servedDatabaseRegions,
  servingRegion,
} from './regions.ts';
import {
  databaseRegion,
  isUndefinedFunction,
  knownDatabaseRegion,
  listDatabases,
  tenantDatabaseIds,
  unlistedRegion,
} from './registry.ts';
import type { CheckedKind } from './role-check.ts';
import { scrubUrlText } from './url-scrub.ts';

export interface SweepLocalTenantsOptions {
  /** Default: the process role; every role but the staff side's visits only its region's tenants. */
  role?: 'client' | 'admin';
  /** The platform functions; default `platformApi(role, env)`. */
  api?: Pick<PlatformApi, 'sweep_region_tenants' | 'sweep_tenants'>;
  /** Default: the process environment (`APP_REGION`, and the connections of `platformApi`). */
  env?: Env;
}

/**
 * Whether `role` is one of the staff side, which is not split by region: the region guard of
 * tenant-db.ts asks nothing of it, so no list leaves a database out for it either.
 */
export const isStaffSide = (role: DbRole): boolean => role === 'admin' || role === 'ops';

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
  if (isStaffSide(opts.role ?? currentDbRole())) return api.sweep_tenants(after, limit);
  try {
    return await api.sweep_region_tenants(appRegion(opts.env), after, limit);
  } catch (error) {
    if (!isUndefinedFunction(error) || isRegionalDeployment(opts.env)) throw error;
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

/**
 * Whether `APP_REGION` is unfit: such a process serves no database, and one line says why. For the
 * lists of this package (queue.ts).
 */
export function servesNone(env?: Env): boolean {
  const problem = appRegionProblem(env);
  if (problem !== null) console.error(`regions.unfit ${problem}: no tenant database is served`);
  return problem !== null;
}

/**
 * The one line of a list that cannot be read. Of the ids the environment names, those are used then
 * that need no list to be this deployment's own (`servedByMemory`); the others wait until it can be
 * read.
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

/**
 * Those of `ids` this deployment serves as far as that is known without the list, which failed with
 * `error`: a database whose region this process read earlier has kept it (`databases_region_fixed`).
 * Of the others the control plane's deployment keeps `main`, its own database, and, while the
 * platform function of the list does not exist yet (the upgrade of a running deployment), every one
 * its environment names, as `databaseRegion` does. A regional deployment keeps none: neither the
 * dispatcher's queue nor the role check has a guard behind this list, so a URL of another region
 * left in its environment would be opened (security review of TS7B, F7). With `undecided` an id
 * nothing is known of is kept in the control plane whatever failed.
 */
function servedByMemory(
  ids: readonly string[],
  role: DbRole,
  error: unknown,
  env?: Env,
  undecided = false,
): string[] {
  const reader = role === 'dispatch' ? 'client' : role;
  const regionOf = (id: string): string | undefined => {
    try {
      return knownDatabaseRegion(id, reader, env);
    } catch {
      // Without the platform's URL no list was ever read.
      return undefined;
    }
  };
  return ids.filter((id) => {
    const region = regionOf(id);
    if (region !== undefined) return servingRegion(region) === appRegion(env);
    if (isRegionalDeployment(env)) return false;
    return id === 'main' || undecided || isUndefinedFunction(error);
  });
}

/**
 * Whether this deployment serves `databaseId`, which its environment names. An id no list names is
 * the control plane's own (TS7BS12) unless its row says another region: a retired database whose
 * queue only a dispatch URL still names (finding TS7B-F5). A regional deployment serves none of
 * them, a retired one of its own region neither.
 */
async function isServed(databaseId: string, role: DbRole, env?: Env): Promise<boolean> {
  try {
    return servingRegion(await databaseRegion(databaseId, role, env)) === appRegion(env);
  } catch (error) {
    if (!(error instanceof UnknownDatabaseError)) throw error;
  }
  if (isRegionalDeployment(env)) return false;
  const region = await unlistedRegion(databaseId, role, env);
  return region === undefined || servingRegion(region) === appRegion(env);
}

/**
 * Whether this deployment's region serves the tenant database `databaseId`, by its row in the
 * registry (remembered once read); always as `admin` or `ops`. A database without a row belongs to the
 * control plane's deployment. It rejects when the region is not known and the list cannot be read.
 */
export async function servesDatabase(
  databaseId: string,
  opts: LocalDatabaseIdsOptions = {},
): Promise<boolean> {
  const role = opts.role ?? currentDbRole();
  return isStaffSide(role) || isServed(databaseId, role, opts.env);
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
 * their order; when the list of `role` cannot be read (`listFailed`) those known to be its own
 * without it (`servedByMemory`), none when `APP_REGION` is unfit. For the lists of this package
 * (queue.ts).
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
    return servedByMemory(ids, role, error, env);
  }
}

export interface LocalDatabaseIdsOptions {
  /** Default: the process role; every role but the staff side's gets only the databases of its region. */
  role?: DbRole;
  env?: Env;
}

/**
 * The ids of the tenant databases this deployment's region serves, sorted: those of the registry
 * `role` has a credential for (`tenantDatabaseIds`, asked per served region, so no credential of
 * another region is opened) and those of the environment, without the ones whose listed region is
 * served elsewhere. As `admin` or `ops`: `tenantDatabaseIds`, every region.
 *
 * A database of a served region whose sealed credential does not open is left out alone, with one
 * line `regions.credential_unopened`. When the list or a credential cannot be read at all, or
 * DATABASE_SECRET_KEYS is missing or malformed: one line `regions.list_failed` and, of the ids the
 * environment names, those known to be served here without the list (`servedByMemory`). With an
 * unfit `APP_REGION`: one line and no id. It rejects only when the environment lacks a URL the role
 * needs.
 */
export async function localDatabaseIds(opts: LocalDatabaseIdsOptions = {}): Promise<string[]> {
  const role = opts.role ?? currentDbRole();
  const { env } = opts;
  if (isStaffSide(role)) return tenantDatabaseIds({ role, env });
  return servedRegistryIds(role, env);
}

/** For a caller that must come to an end: how long the list may take, and why it was not read. */
export interface ListWait {
  /** After it the list counts as one that cannot be read, with a NoAnswerError. Default: no limit. */
  limitMs?: number;
  onListFailed?: (error: unknown) => void;
}

const waited = <T>({ limitMs }: ListWait, read: Promise<T>): Promise<T> =>
  limitMs === undefined ? read : answerWithin(limitMs, read);

/**
 * The databases whose login role the role check looks at (role-safety.ts): `localDatabaseIds`, but
 * with an unreadable list the control plane keeps every id its environment names and knows nothing
 * of (`servedByMemory`), so that a database that is its own is never used unchecked; and as
 * `admin` or `ops`, whose databases of the environment are all checked anyway, a credential that does not
 * open or a list that cannot be read is one line too: neither may keep the staff side from starting.
 * What a list that did not come in time means is the caller's to say (`wait`).
 */
export async function roleCheckIds(
  role: CheckedKind,
  env: Env,
  wait: ListWait = {},
): Promise<string[]> {
  if (!isStaffSide(role)) return servedRegistryIds(role, env, { undecided: true, ...wait });
  try {
    const onUnopened = (id: string): void => credentialUnopened(role, id);
    return await waited(wait, tenantDatabaseIds({ role, env, onUnopened }));
  } catch (error) {
    wait.onListFailed?.(error);
    listFailed(role, error);
    return configuredDatabaseIds(env, role);
  }
}

/** `localDatabaseIds` of a role that is split by region; `undecided` as for `servedByMemory`. */
async function servedRegistryIds(
  role: DbRole,
  env?: Env,
  { undecided, ...wait }: { undecided?: boolean } & ListWait = {},
): Promise<string[]> {
  if (servesNone(env)) return [];
  const own = configuredDatabaseIds(env, role);
  const onUnopened = (id: string): void => credentialUnopened(role, id);
  const read = async (): Promise<string[]> => {
    const ids = new Set<string>();
    for (const region of servedDatabaseRegions(appRegion(env))) {
      for (const id of await tenantDatabaseIds({ role, env, region, onUnopened })) ids.add(id);
    }
    // `tenantDatabaseIds` names the environment's ids whatever the region.
    for (const id of own) ids.delete(id);
    for (const id of await keepServed(own, role, env)) ids.add(id);
    return [...ids].sort();
  };
  try {
    return await waited(wait, read());
  } catch (error) {
    wait.onListFailed?.(error);
    listFailed(role, error);
    return servedByMemory(own, role, error, env, undecided).sort();
  }
}
