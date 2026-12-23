// Registry lookups (docs/design/part-30.md 2.2, 2.3 and 4.1; TS6AS04a): where a tenant database
// lives for one role. The environment of the role wins (`TENANT_DATABASE_URL`,
// `TENANT_DATABASE_URL_<ID>` and the role-prefixed forms of `loadDbEnv`); otherwise the role's own
// sealed credential, read through `platform_api.database_endpoint` (which answers the row of the
// calling login role only) and opened with DATABASE_SECRET_KEYS. The role `dispatch` reaches no
// platform database (tenancy.md §1.8): for it the registry is its environment only.
//
// Two caches, keyed by the platform URL and the role (and the database id): the list of
// `databases_list` for 60 seconds, an opened credential for 5 minutes. An opened credential is also
// keyed by the key ring that opened it (TS6AS09): a lookup under another DATABASE_SECRET_KEYS, or
// none, opens the sealed value itself and so fails when its key is not in that ring. No URL and no password
// leaves this file but the return value of `databaseUrl`: errors are scrubbed, the one log line
// names ids and the role only.
//
// A credential kept for 5 minutes is read again earlier when the database it names refuses the
// role (`forgetCredential`) or does not answer (`rereadCredential`, at most once every 5 seconds):
// a database that moved to its standby gets a new credential, and nothing is redeployed (TS7CS09a).
import { createHash } from 'node:crypto';
import { ownError } from './connection-failure.ts';
import type { DatabaseEntry, DatabaseKind, DatabaseState, DbRole } from './contract.ts';
import { UnknownDatabaseError } from './contract.ts';
import { currentDbRole } from './db-role.ts';
import { commandEnv, type Env, loadDbEnv, platformUrlOf, tenantUrlOf } from './env.ts';
import { platformApi } from './platform-api.ts';
import { credentialAad, loadSecretKeys, openSecret } from './seal.ts';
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

export interface ListDatabasesOptions {
  /** The role whose platform connection reads the list; default the process role. */
  role?: DbRole;
  env?: Env;
}

export interface TenantDatabaseIdsOptions extends ListDatabasesOptions {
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
 * The last `rereadCredential` of each credential: when it began, and the URL it read (null when it
 * read none; never a failure).
 */
const rereads = new Map<string, { at: number; done: Promise<string | null> }>();
/**
 * The kind of each database the lists named, by platform URL, role and id; kept past the list's
 * 60 seconds (a database never changes its kind), so a pool opened later still gets its size.
 */
const kinds = new Map<string, DatabaseKind>();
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
}

/**
 * The value of `key` while it is fresh, else `load()`; a failure or an unkept value is not kept.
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
  if (hit && hit.expiresAt > now) return hit.settled ? hit.value : own(hit.value);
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
 * platform connection: its list is empty.
 */
export async function listDatabases(opts: ListDatabasesOptions = {}): Promise<DatabaseEntry[]> {
  const role = opts.role ?? currentDbRole();
  if (role === 'dispatch') return [];
  const platformUrl = platformOf(role, opts.env);
  const entries = await cached(lists, `${platformUrl}\0${role}`, REGISTRY_LIST_TTL_MS, () =>
    scrubbing(platformUrl, async () => {
      const list = await platformApi(role, opts.env).databases_list();
      for (const entry of list) kinds.set(credentialKey(platformUrl, entry.id, role), entry.kind);
      return list;
    }),
  );
  return entries.map((entry) => ({ ...entry }));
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

/** The key of an opened credential: the platform URL, the database id, the role and the ring. */
const openedKey = (databaseId: string, role: DbRole, env?: Env): string =>
  `${credentialKey(platformOf(role, env), databaseId, role)}\0${ringDigest(env)}`;

/**
 * Reads and opens the credential of `role` for `databaseId`; null when the role has none there.
 * Only the role's own row is ever read (`database_endpoint` answers the calling login role's) and
 * it opens only with the additional data of that row. A value that does not open throws
 * `SealError`; a malformed key ring throws `DbEnvError` before the platform is asked.
 */
function readCredential(databaseId: string, role: DbRole, env?: Env): Promise<string | null> {
  return scrubbing(platformOf(role, env), async () => {
    // The key ring first (TS6AS11): a malformed DATABASE_SECRET_KEYS is the one error of the
    // lookup, naming the variable and the entry, before any platform call.
    const keys = loadSecretKeys(env ?? process.env);
    const sealed = await platformApi(role, env).database_endpoint(databaseId);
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
  if (role === 'dispatch') return false;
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
  if (role === 'dispatch') return { read: false, moved: false };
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
 * `tenantPool` of tenant-db.ts, TS6AS04b). `fromCredential` tells which of the two it is.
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
  if (role !== 'dispatch' && databaseId !== '') {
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
  if (role !== 'dispatch') {
    const kinds = opts.kinds ?? ['shared', 'dedicated'];
    const states = opts.states ?? ['active', 'draining'];
    const wanted = (await listDatabases({ role, env: opts.env }))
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
  }
  return [...ids].sort();
}
