// Registry lookups (docs/design/part-30.md 2.2, 2.3 and 4.1; TS6AS04a): where a tenant database
// lives for one role. The environment of the role wins (`TENANT_DATABASE_URL`,
// `TENANT_DATABASE_URL_<ID>` and the role-prefixed forms of `loadDbEnv`); otherwise the role's own
// sealed credential, read through `platform_api.database_endpoint` (which answers the row of the
// calling login role only: `erp_ops` reads the row of role `ops`) and opened with
// DATABASE_SECRET_KEYS. The role `dispatch` reaches no
// platform database (tenancy.md §1.8): a process that runs the queue reads that credential with its
// own role (`currentDbRole()`) through `platform_api.dispatch_endpoint` (TS6CS07), which answers the
// `dispatch` row only and nothing for a restored copy.
//
// Two caches, keyed by the platform URL and the role (and the database id): the list of
// `databases_list` for 60 seconds, an opened credential for 5 minutes. An opened credential is also
// keyed by the key ring that opened it (TS6AS09): a lookup under another DATABASE_SECRET_KEYS, or
// none, opens the sealed value itself and so fails when its key is not in that ring. No URL and no password
// leaves this file but the return value of `databaseUrl`: errors are scrubbed, the one log line
// names ids and the role only.
import { createHash } from 'node:crypto';
import type { DatabaseEntry, DatabaseKind, DatabaseState, DbRole } from './contract.ts';
import { SealError, UnknownDatabaseError } from './contract.ts';
import { currentDbRole } from './db-role.ts';
import { commandEnv, DbEnvError, type Env, loadDbEnv, platformUrlOf, tenantUrlOf } from './env.ts';
import { platformApi } from './platform-api.ts';
import { credentialAad, loadSecretKeys, openSecret } from './seal.ts';
import { scrubUrlError } from './url-scrub.ts';

/** How long the list of `databases_list` is kept, in milliseconds. */
export const REGISTRY_LIST_TTL_MS = 60_000;
/** How long an opened credential is kept, in milliseconds. */
export const CREDENTIAL_TTL_MS = 5 * 60_000;
/** How long a missing or unopenable `dispatch` credential is remembered, in milliseconds. */
export const UNUSABLE_TTL_MS = 60_000;
/** How long a query for the list still without an answer is waited for by a call with `maxAgeMs`. */
const LIST_SHARE_MS = 30_000;
/** The databases a loop over all of them serves: no restored copy, and in service. */
export const SERVED_KINDS: readonly DatabaseKind[] = ['shared', 'dedicated'];
export const SERVED_STATES: readonly DatabaseState[] = ['active', 'draining'];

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
 * The kind of each database the lists named, by platform URL, role and id; kept past the list's
 * 60 seconds (a database never changes its kind), so a pool opened later still gets its size.
 */
const kinds = new Map<string, DatabaseKind>();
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
  kinds.clear();
  unusable.clear();
}

/** The value of `key` while it is fresh, else `load()`; a failure or an unkept value is not kept. */
function cached<T>(
  map: Map<string, Entry<T>>,
  key: string,
  ttlMs: number,
  load: () => Promise<T>,
  keep: (value: T) => boolean = () => true,
): Promise<T> {
  const now = clock();
  const hit = map.get(key);
  if (hit && hit.expiresAt > now) return hit.value;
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
  return value;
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

/** `run()` with any database URL and the password of `url` taken out of its error. */
async function scrubbing<T>(url: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw scrubUrlError(error, url);
  }
}

/**
 * The tenant databases of the registry that are not retired, by id, as `role` reads them
 * (`platform_api.databases_list`); cached 60 seconds per platform URL and role. `dispatch` has no
 * platform connection: its list is empty. With `maxAgeMs` a cached list asked for longer ago is
 * not used; calls at the same time still share one query, unless that one has not answered for
 * `LIST_SHARE_MS`. When the new query fails, the list it would have replaced stays for the callers
 * that take one of that age.
 */
export async function listDatabases(opts: ListDatabasesOptions = {}): Promise<DatabaseEntry[]> {
  const role = opts.role ?? currentDbRole();
  if (role === 'dispatch') return [];
  const platformUrl = platformOf(role, opts.env);
  const key = `${platformUrl}\0${role}`;
  let older: Entry<DatabaseEntry[]> | undefined;
  const hit = opts.maxAgeMs === undefined ? undefined : lists.get(key);
  if (hit) {
    // Its age counts from the time it was asked for, so what the list says is never older.
    const age = clock() - (hit.expiresAt - REGISTRY_LIST_TTL_MS);
    if (age > (hit.settled ? (opts.maxAgeMs as number) : LIST_SHARE_MS)) {
      older = hit;
      lists.delete(key);
    }
  }
  try {
    const entries = await cached(lists, key, REGISTRY_LIST_TTL_MS, () =>
      scrubbing(platformUrl, async () => {
        const list = await platformApi(role, opts.env).databases_list();
        for (const entry of list) kinds.set(credentialKey(platformUrl, entry.id, role), entry.kind);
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

const credentialKey = (platformUrl: string, databaseId: string, role: DbRole): string =>
  `${platformUrl}\0${databaseId}\0${role}`;

/** The last key ring text seen and its digest, so a lookup hashes only when the text changed. */
let lastRing: { text: string; digest: string } | undefined;

/**
 * A digest of the DATABASE_SECRET_KEYS text a lookup reads (`env`, else the process environment),
 * part of the key of an opened credential: a credential opened under one key ring is never
 * answered from the cache to a lookup under another ring or none (TS6AS09). Only the digest is
 * part of the key, never the key text.
 */
function ringDigest(env?: Env): string {
  const text = (env ?? process.env).DATABASE_SECRET_KEYS ?? '';
  if (lastRing?.text !== text) {
    lastRing = { text, digest: createHash('sha256').update(text).digest('base64url') };
  }
  return lastRing.digest;
}

/**
 * The key of an opened credential: the platform URL it is read through, the database id, the role
 * and the ring.
 */
const openedKey = (databaseId: string, role: DbRole, env?: Env): string =>
  `${credentialKey(platformOf(readerOf(role), env), databaseId, role)}\0${ringDigest(env)}`;

/**
 * The opened credential of `role` for `databaseId`, or null when the role has none there. Only
 * the role's own row is ever read (`database_endpoint` answers the calling login role's,
 * `dispatch_endpoint` the one of `dispatch`) and it opens only with the additional data of that
 * row. A value that does not open throws `SealError`;
 * a malformed key ring throws `DbEnvError` before the platform is asked.
 */
function credentialOf(databaseId: string, role: DbRole, env?: Env): Promise<string | null> {
  const reader = readerOf(role);
  const platformUrl = platformOf(reader, env);
  return cached(
    credentials,
    openedKey(databaseId, role, env),
    CREDENTIAL_TTL_MS,
    () =>
      scrubbing(platformUrl, async () => {
        // The key ring first (TS6AS11): a malformed DATABASE_SECRET_KEYS is the one error of the
        // lookup, naming the variable and the entry, before any platform call.
        const keys = loadSecretKeys(env ?? process.env);
        const api = platformApi(reader, env);
        const sealed = await (role === 'dispatch'
          ? api.dispatch_endpoint(databaseId)
          : api.database_endpoint(databaseId));
        if (sealed === null) return null;
        return openSecret(sealed, credentialAad(databaseId, role), keys);
      }),
    // A database without a credential of the role is asked again next time, not remembered.
    (url) => url !== null,
  );
}

/**
 * Drops the cached credential of `role` for `databaseId`, so the next lookup reads it again (an
 * authentication failure after a rotated password, TS6AS04b).
 */
export function forgetCredential(databaseId: string, role: DbRole, env?: Env): void {
  credentials.delete(openedKey(databaseId, role, env));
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
 * out with one log line `db.registry_skipped` that names the ids and the role only.
 */
export async function tenantDatabaseIds(opts: TenantDatabaseIdsOptions = {}): Promise<string[]> {
  const role = opts.role ?? currentDbRole();
  const envIds = Object.keys(loadDbEnv(role, commandEnv(undefined, opts.env)).tenantUrls);
  const ids = new Set(envIds);
  const kinds = opts.kinds ?? SERVED_KINDS;
  const states = opts.states ?? SERVED_STATES;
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
    if ((await credentialOf(id, role, opts.env)) === null) skipped.push(id);
    else ids.add(id);
  }
  if (skipped.length > 0) {
    console.warn(`db.registry_skipped ${JSON.stringify({ ids: skipped, role })}`);
  }
  return [...ids].sort();
}

/**
 * Whether the registry holds a `dispatch` credential of `databaseId` that opens (it is then cached,
 * as for `databaseUrl`), for `queueDatabases` of queue.ts. A missing one, one that does not open and
 * a malformed key ring answer false: one line `db.credential_unusable` with the id, the role and a
 * code when that is new, and no further read for `UNUSABLE_TTL_MS`. An error of the platform
 * rejects and is not remembered: it says nothing about the credential.
 */
export async function dispatchCredentialOpens(databaseId: string, env?: Env): Promise<boolean> {
  // Outside the try: a platform URL that is not set is no fault of this credential.
  const key = openedKey(databaseId, 'dispatch', env);
  const now = clock();
  if ((unusable.get(key)?.until ?? 0) > now) return false;
  let code: string;
  try {
    if ((await credentialOf(databaseId, 'dispatch', env)) !== null) {
      unusable.delete(key);
      return true;
    }
    code = 'NO_CREDENTIAL';
  } catch (error) {
    if (error instanceof SealError) code = error.code;
    else if (error instanceof DbEnvError) code = 'BAD_KEY_RING';
    else throw error;
  }
  if (unusable.get(key)?.code !== code) {
    console.warn(
      `db.credential_unusable ${JSON.stringify({ id: databaseId, role: 'dispatch', code })}`,
    );
  }
  unusable.set(key, { code, until: now + UNUSABLE_TTL_MS });
  return false;
}
