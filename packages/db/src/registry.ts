// Registry lookups (docs/design/part-30.md 2.2, 2.3 and 4.1; TS6AS04a): where a tenant database
// lives for one role. The environment of the role wins (`TENANT_DATABASE_URL`,
// `TENANT_DATABASE_URL_<ID>` and the role-prefixed forms of `loadDbEnv`); otherwise the role's own
// sealed credential, read through `platform_api.database_endpoint` (which answers the row of the
// calling login role only) and opened with the key ring of the role: DATABASE_SECRET_KEYS, for
// `dispatch` DATABASE_DISPATCH_SECRET_KEYS and never the other (TS6BS14d). `dispatch` reaches no
// platform database (tenancy.md §1.8): a process that runs the queue reads that credential with its
// own role (`currentDbRole()`) through `platform_api.dispatch_endpoint` (TS6CS07), which answers the
// `dispatch` row only and nothing for a restored copy.
//
// Two caches, keyed by the platform URL and the role (and the database id): the list of
// `databases_list` for 60 seconds, an opened credential for 5 minutes. An opened credential is also
// keyed by the key ring that opened it (TS6AS09): a lookup under another ring, or none, opens the
// sealed value itself and so fails when its key is not in that ring.
//
// A credential kept for 5 minutes is read again earlier when the database it names refuses the
// role (`forgetCredential`) or does not answer (`rereadCredential`, at most once every 5 seconds):
// a database that moved to its standby gets a new credential, and nothing is redeployed (TS7CS09a).
// Which database is asked never changes by it: the region guard of tenant-db.ts judges the pool of
// the new credential as it judged the one before.
//
// What a database never changes, its kind and its region, is remembered without an expiry once a
// list named it: the region guard of tenant-db.ts asks `databaseRegion` (TS7BS12).
//
// No URL and no password leaves this file but the return values of `databaseUrl` and
// `cachedDatabaseUrl`: errors are scrubbed, the one log line names ids and the role only.
import { createHash } from 'node:crypto';
import { ownError } from './connection-failure.ts';
import type { DatabaseEntry, DatabaseKind, DatabaseState, DbRole } from './contract.ts';
import { PlatformTimeout, SealError, UnknownDatabaseError } from './contract.ts';
import { currentDbRole } from './db-role.ts';
import { commandEnv, DbEnvError, type Env, loadDbEnv, platformUrlOf, tenantUrlOf } from './env.ts';
import { NoAnswerError } from './no-answer.ts';
import { platformApi } from './platform-api.ts';
import { CONTROL_PLANE_REGION, isRegionalDeployment } from './regions.ts';
import { credentialAad, loadRoleKeys, openSecret, ringVariable } from './seal.ts';
import { scrubUrlError } from './url-scrub.ts';

/** How long the list of `databases_list` is kept, in milliseconds. */
export const REGISTRY_LIST_TTL_MS = 60_000;
/** How long an opened credential is kept, in milliseconds. */
export const CREDENTIAL_TTL_MS = 5 * 60_000;
/**
 * How often the credential of a database that does not answer is read again at most, in
 * milliseconds, per database and role in this process (`rereadCredential`).
 */
export const CREDENTIAL_REREAD_MS = 5_000;
/** How long a missing or unopenable `dispatch` credential is remembered, in milliseconds. */
export const UNUSABLE_TTL_MS = 60_000;
/**
 * How long a question to the registry still without an answer is shared by later calls. One that is
 * never answered must not stand for the answer as long as an answer itself would. It ends a little
 * later (`REGISTRY_LIMIT_MS`) and gives its connection back.
 */
export const PENDING_SHARE_MS = 30_000;

export interface ListDatabasesOptions {
  /** The role whose platform connection reads the list; default the process role. */
  role?: DbRole;
  env?: Env;
  /**
   * An answer asked for at most this many milliseconds ago (`listDatabases` only; default: the 60
   * seconds of the cache). An older one is asked for anew, and the new answer is then the cached one.
   */
  maxAgeMs?: number;
}

export interface TenantDatabaseIdsOptions extends Omit<ListDatabasesOptions, 'maxAgeMs'> {
  /** Default `shared` and `dedicated` (a restored copy is no database to serve). */
  kinds?: readonly DatabaseKind[];
  /** Default `active` and `draining`. */
  states?: readonly DatabaseState[];
  /** Only databases of this region; default every region. */
  region?: string;
  /**
   * Told the id of a database whose sealed credential does not open (`SealError`), which is then
   * left out; without it the call rejects. For `localDatabaseIds` alone. Without any key in the
   * ring of the role it is not asked and the call rejects: nothing can open then, which is the
   * environment's fault and not one database's.
   */
  onUnopened?: (databaseId: string) => void;
}

interface Entry<T> {
  expiresAt: number;
  value: Promise<T>;
  /** The value once the promise has resolved (for the synchronous lookups of tenant-db.ts). */
  settled?: { value: T };
}

const lists = new Map<string, Entry<DatabaseEntry[]>>();
const credentials = new Map<string, Entry<string | null>>();
/**
 * The last `rereadCredential` of each credential: when it began, and the URL it read (null when it
 * read none; never a failure).
 */
const rereads = new Map<string, { at: number; done: Promise<string | null> }>();
/**
 * The kind of each database the lists named, by platform URL, role and id; kept past the list's
 * 60 seconds (a database never changes its kind), so a pool opened later still gets its size.
 */
const kinds = new Map<string, DatabaseKind>();
/**
 * The region of each database the lists named, by platform URL and id; kept without an expiry (the
 * trigger `databases_region_fixed`), so a list that cannot be read later stops no known database.
 */
const regions = new Map<string, string>();
/** The `dispatch` credentials that could not be used, and until when that is remembered. */
const unusable = new Map<string, { code: string; until: number }>();
let clock: () => number = () => Date.now();

/** Replaces the clock the caches expire by; without an argument the wall clock again (tests). */
export function setRegistryClock(now?: () => number): void {
  clock = now ?? (() => Date.now());
}

/** Drops every cached list and credential (tests). */
export function resetRegistryCaches(): void {
  lists.clear();
  credentials.clear();
  rereads.clear();
  kinds.clear();
  regions.clear();
  unusable.clear();
}

/**
 * The value of `key` while it is fresh, also one still on its way for up to `PENDING_SHARE_MS`, else
 * `load()`; a failure or an unkept value is not kept.
 * Callers that wait for one `load()` each get their own copy of its error (`ownError`).
 */
function cached<T>(
  map: Map<string, Entry<T>>,
  key: string,
  ttlMs: number,
  load: () => Promise<T>,
  keep: (value: T) => boolean = () => true,
): Promise<T> {
  const now = clock();
  const hit = map.get(key);
  const own = (value: Promise<T>): Promise<T> =>
    value.catch((error: unknown) => {
      throw ownError(error);
    });
  const pendingUntil = (entry: Entry<T>) => entry.expiresAt - ttlMs + PENDING_SHARE_MS;
  if (hit && (hit.settled ? hit.expiresAt : pendingUntil(hit)) > now) {
    return hit.settled ? hit.value : own(hit.value);
  }
  const value = load();
  const entry: Entry<T> = { expiresAt: now + ttlMs, value };
  map.set(key, entry);
  const drop = (): void => {
    if (map.get(key)?.value === value) map.delete(key);
  };
  value.then((v) => {
    if (keep(v)) entry.settled = { value: v };
    else drop();
  }, drop);
  return own(value);
}

/**
 * The platform URL of `role` from the environment, read by name: the request path asks for it on
 * every tenant transaction, so no lookup scans the environment (`platformUrlOf`, KL1).
 */
const platformOf = (role: DbRole, env?: Env): string =>
  platformUrlOf(role, commandEnv(undefined, env));

/**
 * The role whose platform connection reads the registry for `role`: `role` itself; for `dispatch`,
 * which has none, the role of this process.
 */
const readerOf = (role: DbRole): DbRole => (role === 'dispatch' ? currentDbRole() : role);

/**
 * `run()` with any database URL and the password of `url` taken out of its error. A question without
 * an answer is a NoAnswerError, by which the role check knows that it saw nothing (role-safety.ts).
 */
async function scrubbing<T>(url: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof PlatformTimeout) throw new NoAnswerError(error.limitMs);
    throw scrubUrlError(error, url);
  }
}

const listKey = (platformUrl: string, role: DbRole): string => `${platformUrl}\0${role}`;

/**
 * The tenant databases of the registry that are not retired, by id, as `role` reads them
 * (`platform_api.databases_list`); cached 60 seconds per platform URL and role. `dispatch` has no
 * platform connection: its list is empty. With `maxAgeMs` a cached list asked for longer ago is
 * not used; calls at the same time still share one query, unless that one has not answered for
 * `PENDING_SHARE_MS`. When the new query fails, the list it would have replaced stays for the callers
 * that take one of that age.
 */
export async function listDatabases(opts: ListDatabasesOptions = {}): Promise<DatabaseEntry[]> {
  const role = opts.role ?? currentDbRole();
  if (role === 'dispatch') return [];
  const platformUrl = platformOf(role, opts.env);
  const key = listKey(platformUrl, role);
  let older: Entry<DatabaseEntry[]> | undefined;
  const hit = opts.maxAgeMs === undefined ? undefined : lists.get(key);
  if (hit) {
    // Its age counts from the time it was asked for, so what the list says is never older.
    const age = clock() - (hit.expiresAt - REGISTRY_LIST_TTL_MS);
    if (age > (hit.settled ? (opts.maxAgeMs as number) : PENDING_SHARE_MS)) {
      older = hit;
      lists.delete(key);
    }
  }
  try {
    const entries = await cached(lists, key, REGISTRY_LIST_TTL_MS, () =>
      scrubbing(platformUrl, async () => {
        const list = await platformApi(role, opts.env).databases_list();
        for (const entry of list) {
          kinds.set(credentialKey(platformUrl, entry.id, role), entry.kind);
          regions.set(regionKey(platformUrl, entry.id), entry.region);
        }
        return list;
      }),
    );
    return entries.map((entry) => ({ ...entry }));
  } catch (error) {
    if (older?.settled && !lists.has(key)) lists.set(key, older);
    throw error;
  }
}

/**
 * The kind of `databaseId` as the last list `role` read named it (TS6AS04b: the size of its
 * pool), without a platform call; undefined when no list of the role has named it.
 */
export function knownDatabaseKind(
  databaseId: string,
  role: DbRole,
  env?: Env,
): DatabaseKind | undefined {
  if (role === 'dispatch') return undefined;
  return kinds.get(credentialKey(platformOf(role, env), databaseId, role));
}

/** Ids are compared in lower case, as `tenantUrlOf` does. */
const regionKey = (platformUrl: string, databaseId: string): string =>
  `${platformUrl}\0${databaseId.toLowerCase()}`;

/**
 * The region of `databaseId` as far as a list this process read named it, without a platform call;
 * else undefined.
 */
export function knownDatabaseRegion(
  databaseId: string,
  role: DbRole,
  env?: Env,
): string | undefined {
  if (role === 'dispatch') return undefined;
  return regions.get(regionKey(platformOf(role, env), databaseId));
}

/** SQLSTATE undefined_function: a worker released before the platform migration ran. */
const UNDEFINED_FUNCTION = '42883';

/**
 * The region of `databaseId` from the list; undefined when a list read for this call does not name
 * it. A list from before the call that does not name it, kept or still being read, may be older
 * than the row: it is read once more.
 */
async function listedRegion(
  databaseId: string,
  role: DbRole,
  env?: Env,
): Promise<string | undefined> {
  const key = listKey(platformOf(role, env), role);
  const kept = lists.get(key);
  const fromBefore = kept !== undefined && kept.expiresAt > clock();
  await listDatabases({ role, env });
  const region = knownDatabaseRegion(databaseId, role, env);
  if (region !== undefined || !fromBefore) return region;
  if (lists.get(key) === kept) lists.delete(key);
  await listDatabases({ role, env });
  return knownDatabaseRegion(databaseId, role, env);
}

/** Whether `error` says that a platform function does not exist yet (the upgrade of a deployment). */
export function isUndefinedFunction(error: unknown): boolean {
  return (error as { code?: unknown } | null | undefined)?.code === UNDEFINED_FUNCTION;
}

/**
 * The region of the row of `databaseId`, which no list names: that of a retired database, then
 * remembered as any other; undefined without a row, or while the platform function does not exist
 * yet. For the control plane's deployment only: a regional one takes no database from it.
 */
export async function unlistedRegion(
  databaseId: string,
  role: DbRole,
  env?: Env,
): Promise<string | undefined> {
  const platformUrl = platformOf(role, env);
  try {
    const region = await scrubbing(platformUrl, () =>
      platformApi(role, env).database_region(databaseId),
    );
    if (region === null) return undefined;
    regions.set(regionKey(platformUrl, databaseId), region);
    return region;
  } catch (error) {
    if (isUndefinedFunction(error)) return undefined;
    throw error;
  }
}

/**
 * The region of `databaseId` for the region guard (TS7BS12): remembered, else read from the list.
 * A list that cannot be read rejects with its own scrubbed error; nothing is remembered then. An
 * id no list names is `UnknownDatabaseError`, except one the environment names in the control
 * plane's deployment: a retired database has the region of its row, and one without any row counts
 * as `eu` for this call, also while the platform functions do not exist yet (the upgrade of a
 * running deployment; such a database serves no tenant). `main` is the control plane's own database
 * (migration 3000), so there it is `eu` for this call also while the list cannot be read: a worker
 * that starts while the platform refuses the list opens it and runs its jobs (TS6CS08).
 */
export async function databaseRegion(databaseId: string, role: DbRole, env?: Env): Promise<string> {
  const known = knownDatabaseRegion(databaseId, role, env);
  if (known !== undefined) return known;
  const named = environmentUrl(databaseId, role, env) !== undefined;
  let listed: string | undefined;
  try {
    listed = await listedRegion(databaseId, role, env);
  } catch (error) {
    if (!named) throw error;
    if (databaseId.toLowerCase() === 'main' && !isRegionalDeployment(env)) {
      return CONTROL_PLANE_REGION;
    }
    if (!isUndefinedFunction(error)) throw error;
  }
  if (listed !== undefined) return listed;
  if (named && !isRegionalDeployment(env)) {
    return (await unlistedRegion(databaseId, role, env)) ?? CONTROL_PLANE_REGION;
  }
  throw new UnknownDatabaseError(databaseId);
}

const credentialKey = (platformUrl: string, databaseId: string, role: DbRole): string =>
  `${platformUrl}\0${databaseId}\0${role}`;

/** The last text of each ring and its digest, so a lookup hashes only when the text changed. */
const lastRings = new Map<string, { text: string; digest: string }>();

/**
 * A digest of the key ring text a lookup of `role` reads (`env`, else the process environment),
 * part of the key of an opened credential: a credential opened under one key ring is never
 * answered from the cache to a lookup under another ring or none (TS6AS09). For `dispatch` both
 * texts count, because a key that stands in the other ring too makes its own worthless. Only the
 * digest is part of the key, never the key text.
 */
function ringDigest(role: DbRole, env?: Env): string {
  const vars = env ?? process.env;
  const variable = ringVariable(role);
  let text = vars[variable] ?? '';
  if (role === 'dispatch') text += `\0${vars[ringVariable('client')] ?? ''}`;
  let last = lastRings.get(variable);
  if (last?.text !== text) {
    last = { text, digest: createHash('sha256').update(text).digest('base64url') };
    lastRings.set(variable, last);
  }
  return last.digest;
}

/**
 * The key of an opened credential: the platform URL it is read through, the database id, the role
 * and the ring.
 */
const openedKey = (databaseId: string, role: DbRole, env?: Env): string =>
  `${credentialKey(platformOf(readerOf(role), env), databaseId, role)}\0${ringDigest(role, env)}`;

/**
 * Reads and opens the credential of `role` for `databaseId`; null when the role has none there.
 * Only the role's own row is ever read (`database_endpoint` answers the calling login role's,
 * `dispatch_endpoint` the one of `dispatch`) and it opens only with the additional data of that
 * row. A value that does not open throws `SealError`; a malformed key ring throws `DbEnvError`
 * before the platform is asked.
 */
function readCredential(databaseId: string, role: DbRole, env?: Env): Promise<string | null> {
  const reader = readerOf(role);
  return scrubbing(platformOf(reader, env), async () => {
    // The key ring first (TS6AS11): a malformed one is the one error of the lookup, naming the
    // variable and the entry, before any platform call.
    const keys = loadRoleKeys(role, env ?? process.env);
    const api = platformApi(reader, env);
    const sealed = await (role === 'dispatch'
      ? api.dispatch_endpoint(databaseId)
      : api.database_endpoint(databaseId));
    if (sealed === null) return null;
    return openSecret(sealed, credentialAad(databaseId, role), keys);
  });
}

/** `readCredential`, kept for 5 minutes. */
function credentialOf(databaseId: string, role: DbRole, env?: Env): Promise<string | null> {
  return cached(
    credentials,
    openedKey(databaseId, role, env),
    CREDENTIAL_TTL_MS,
    () => readCredential(databaseId, role, env),
    // A database without a credential of the role is asked again next time, not remembered.
    (url) => url !== null,
  );
}

/**
 * Drops the cached credential of `role` for `databaseId`, so the next lookup reads it again (an
 * authentication failure after a rotated password, TS6AS04b; a fenced database, TS7CS09a). With
 * `refused`, the URL the database refused, only a credential that is still that URL: one that a
 * concurrent caller has replaced, or is reading right now, stays. Answers whether one was dropped.
 */
export function forgetCredential(
  databaseId: string,
  role: DbRole,
  env?: Env,
  refused?: string,
): boolean {
  const key = openedKey(databaseId, role, env);
  if (refused !== undefined && credentials.get(key)?.settled?.value !== refused) return false;
  return credentials.delete(key);
}

/**
 * Reads the credential of `role` for `databaseId` again because the database of `silent`, the URL
 * it gave, does not answer. At most one read begins every `CREDENTIAL_REREAD_MS` per database and
 * role, by the registry's clock; a caller within that time waits for the read under way, if any,
 * and takes what is cached. The cached credential stays until another one was read, so a platform
 * database that does not answer either changes nothing; this never throws for it.
 * `read` tells whether this call asked the platform database, `moved` whether the credential is
 * another one than `silent` now. While another caller's lookup is still under way (it was refused
 * and dropped the credential meanwhile), what the re-read answered decides: the caller then waits
 * for that lookup, which began later.
 */
export async function rereadCredential(
  databaseId: string,
  role: DbRole,
  env: Env | undefined,
  silent: string,
): Promise<{ read: boolean; moved: boolean }> {
  const key = openedKey(databaseId, role, env);
  const moved = (reread: string | null = null): boolean => {
    const settled = credentials.get(key)?.settled;
    const url = settled ? settled.value : reread;
    return typeof url === 'string' && url !== silent;
  };
  if (moved()) return { read: false, moved: true };
  const at = clock();
  const last = rereads.get(key);
  if (last && last.at + CREDENTIAL_REREAD_MS > at) {
    return { read: false, moved: moved(await last.done) };
  }
  const before = credentials.get(key);
  const done = readCredential(databaseId, role, env).then(
    (url) => {
      // What another caller cached meanwhile was read later than this one: it stays.
      if (url !== null && credentials.get(key) === before) {
        credentials.set(key, {
          expiresAt: clock() + CREDENTIAL_TTL_MS,
          value: Promise.resolve(url),
          settled: { value: url },
        });
      }
      return url;
    },
    () => null,
  );
  rereads.set(key, { at, done });
  return { read: true, moved: moved(await done) };
}

/** The URL the environment of `role` names for `databaseId` (any case), else undefined. */
export function environmentUrl(databaseId: string, role: DbRole, env?: Env): string | undefined {
  return tenantUrlOf(role, databaseId, commandEnv(undefined, env));
}

/**
 * The connection URL of `role` to `databaseId` without waiting: the environment's, else the
 * role's opened credential while it is cached and fresh, else undefined (the synchronous
 * `tenantPool` of tenant-db.ts, TS6AS04b). `fromCredential` tells which of the two it is. For
 * `dispatch`, which has no such pool, the environment's only.
 */
export function cachedDatabaseUrl(
  databaseId: string,
  role: DbRole,
  env?: Env,
): { url: string; fromCredential: boolean } | undefined {
  const own = environmentUrl(databaseId, role, env);
  if (own !== undefined) return { url: own, fromCredential: false };
  if (role === 'dispatch' || databaseId === '') return undefined;
  const hit = credentials.get(openedKey(databaseId, role, env));
  const url = hit && hit.expiresAt > clock() ? hit.settled?.value : undefined;
  return typeof url === 'string' ? { url, fromCredential: true } : undefined;
}

/**
 * The connection URL of `role` to the tenant database `databaseId`: the environment's when it
 * names the id, else the role's own sealed credential of the registry, opened; else
 * `UnknownDatabaseError`. This return value is the only place a URL leaves this module.
 */
export async function databaseUrl(databaseId: string, role: DbRole, env?: Env): Promise<string> {
  const own = environmentUrl(databaseId, role, env);
  if (own !== undefined) return own;
  if (databaseId !== '') {
    const url = await credentialOf(databaseId, role, env);
    if (url !== null) return url;
  }
  throw new UnknownDatabaseError(databaseId);
}

/**
 * The ids of the tenant databases `role` can reach, sorted: every id of the environment, and each
 * registry database of `kinds` (default shared, dedicated), `states` (default active, draining)
 * and `region` (default any) that has a credential of the role, whose credential is then cached
 * (so later lookups of these ids need no platform call). The registry ids without one are left
 * out with one log line `db.registry_skipped` that names the ids and the role only. A credential
 * that does not open rejects the call, but for a caller with `onUnopened`.
 */
export async function tenantDatabaseIds(opts: TenantDatabaseIdsOptions = {}): Promise<string[]> {
  const role = opts.role ?? currentDbRole();
  const envIds = Object.keys(loadDbEnv(role, commandEnv(undefined, opts.env)).tenantUrls);
  const ids = new Set(envIds);
  const kinds = opts.kinds ?? ['shared', 'dedicated'];
  const states = opts.states ?? ['active', 'draining'];
  const wanted = (await listDatabases({ role: readerOf(role), env: opts.env }))
    .filter(
      (entry) =>
        kinds.includes(entry.kind) &&
        states.includes(entry.state) &&
        (opts.region === undefined || entry.region === opts.region) &&
        !ids.has(entry.id),
    )
    .map((entry) => entry.id);
  // One at a time, on one platform connection: asked together, a list longer than the process's
  // platform pool took all four of its connections from the requests beside it and kept them
  // open for 20 s (the split runs that met PostgreSQL's connection limit, docs/DECISIONS.md
  // "TS6A merge of main").
  const skipped: string[] = [];
  for (const id of wanted) {
    try {
      if ((await credentialOf(id, role, opts.env)) === null) skipped.push(id);
      else ids.add(id);
    } catch (error) {
      const { onUnopened } = opts;
      if (!onUnopened || !(error instanceof SealError)) throw error;
      if (loadRoleKeys(role, opts.env ?? process.env).length === 0) throw error;
      onUnopened(id);
    }
  }
  if (skipped.length > 0) {
    console.warn(`db.registry_skipped ${JSON.stringify({ ids: skipped, role })}`);
  }
  return [...ids].sort();
}

/** Why no `dispatch` credential at all opens in this process. */
export type RingProblem = 'NO_KEY_RING' | 'BAD_KEY_RING';

function dispatchRingProblem(env?: Env): RingProblem | null {
  try {
    return loadRoleKeys('dispatch', env ?? process.env).length === 0 ? 'NO_KEY_RING' : null;
  } catch (error) {
    if (error instanceof DbEnvError) return 'BAD_KEY_RING';
    throw error;
  }
}

/** One line for the databases whose stored `dispatch` credential this process has no ring for. */
export function warnLockedCredentials(ids: readonly string[], code: RingProblem): void {
  const variable = ringVariable('dispatch');
  const fault =
    code === 'NO_KEY_RING' ? 'is not set' : 'is malformed or shares a key with the other ring';
  const message = `${variable} ${fault}: this process runs no background work on these databases`;
  console.warn(
    `db.credential_unusable ${JSON.stringify({ ids, role: 'dispatch', code, message })}`,
  );
}

/**
 * Whether the registry holds a `dispatch` credential of `databaseId` that opens (it is then cached,
 * as for `databaseUrl`), for `queueDatabases` of queue.ts. A missing one, and one that does not
 * open, answer false: one line `db.credential_unusable` with the id, the role and a code when that
 * is new, and no further read for `UNUSABLE_TTL_MS`. So does one that is stored while this process
 * has no usable key ring for it; that is told to `onLocked`, once as well, so that the caller can
 * name all such databases in one line (`warnLockedCredentials`). An error of the platform rejects
 * and is not remembered: it says nothing about the credential.
 */
export async function dispatchCredentialOpens(
  databaseId: string,
  env?: Env,
  onLocked: (databaseId: string, code: RingProblem) => void = (id, code) =>
    warnLockedCredentials([id], code),
): Promise<boolean> {
  // Outside the try: a platform URL that is not set is no fault of this credential.
  const key = openedKey(databaseId, 'dispatch', env);
  const now = clock();
  if ((unusable.get(key)?.until ?? 0) > now) return false;
  const locked = dispatchRingProblem(env);
  let code = 'NO_CREDENTIAL';
  if (locked !== null) {
    // Read all the same: a database without a stored credential does not lack the ring.
    const reader = readerOf('dispatch');
    const sealed = await scrubbing(platformOf(reader, env), () =>
      platformApi(reader, env).dispatch_endpoint(databaseId),
    );
    if (sealed !== null) code = locked;
  } else {
    try {
      if ((await credentialOf(databaseId, 'dispatch', env)) !== null) {
        unusable.delete(key);
        return true;
      }
    } catch (error) {
      if (!(error instanceof SealError)) throw error;
      code = error.code;
    }
  }
  if (unusable.get(key)?.code !== code) {
    if (code === locked) onLocked(databaseId, locked);
    else {
      console.warn(
        `db.credential_unusable ${JSON.stringify({ id: databaseId, role: 'dispatch', code })}`,
      );
    }
  }
  unusable.set(key, { code, until: now + UNUSABLE_TTL_MS });
  return false;
}
