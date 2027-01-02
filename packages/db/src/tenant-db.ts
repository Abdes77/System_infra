// getTenantDb: the only way to tenant data (docs/contracts/tenancy.md §4.1). One connection pool
// per database URL, at most `TENANT_POOL_MAX` of them, the least recently used ended first (design
// part-30 2.3); the URL of a database comes from the environment or the registry's sealed
// credential (registry.ts). The database of a tenant comes from `platform.tenants.database_id`
// through `tenant_runtime` and is cached for a short time. A transaction of an app role has a
// deadline (design part-02 2.10): 5 s in an API process, 30 s in a worker, none for the migrator.
// Every transaction reads the tenant's storage state in its prologue; a write of an app role first
// takes the tenant's shared records lock (design part-02 2.15). Every transaction of an app role is
// checked by the database it lands in, `hosting.enter` (design part-30 2.4), in a statement it
// sends anyway; a tenant that moved is looked up and tried once more. A transaction of the role
// `client` first takes a place of its tenant's cap on database work (tenant-work.ts, design part-06
// 2.9), one for all its attempts. A pool of the role `client` is opened only to a database this
// deployment's region serves (design part-31 2.18; `assertServedRegion`), its reporting copy
// included; the roles of the staff side, `admin` and `ops`, reach the databases of every region.
// A handle made with `{ copy: 'reporting' }` reads, as role `client`, on the reporting copy of the
// tenant's database when one is configured and usable (design part-32 2.13), with the same place of
// the cap and the same prologue, `hosting.enter` included; it never writes. Such a read that the
// copy refuses, that is cancelled by a recovery conflict on the copy, or that loses its connection
// to it, runs once more on the database itself, under the place it already holds. Inside
// `withTickReach` (reach.ts, track T12H) a handle made without a role opens the tenant's database by
// the reach of that database, `erp_ops` or `erp_admin`, asked for each attempt; the tenant is looked
// up as the role of the process.
// In a process that called `setDbLimits` with `tenantConnections` the pools of all databases share
// that many connections (db-limits.ts): a pool is then a stand-in that takes a place among them for
// each transaction and each statement (`sharingPool`).
import { AsyncLocalStorage } from 'node:async_hooks';
import postgres from 'postgres';
import { markHeldUp, markInTransaction } from './connection-failure.ts';
import type {
  DatabaseKind,
  DbRole,
  RecordStorage,
  Row,
  TenantDb,
  TenantDbOptions,
  TenantReadTx,
  TenantStorage,
  TenantWriteTx,
} from './contract.ts';
import {
  DatabaseMismatchError,
  TenantMovedError,
  TenantMovingError,
  TenantNotFoundError,
  TenantNotHostedError,
  TransactionTimeoutError,
  UnknownDatabaseError,
  WrongRegionError,
} from './contract.ts';
import { forgetDatabaseId, knownDatabaseId } from './database-ids.ts';
import { connectionPlaces, dbLimits, dbLimitsOfNewPool } from './db-limits.ts';
import { assertNotDispatch, currentDbRole } from './db-role.ts';
import {
  commandEnv,
  type Env,
  loadReportingUrls,
  platformUrlOf,
  positiveIntegerOr,
} from './env.ts';
import { JSON_TYPES } from './json-types.ts';
import { NoAnswerError } from './no-answer.ts';
import { ONLY_ITS_CONNECTIONS, onOneConnection, platformApi } from './platform-api.ts';
import { forgetReach, inTickReach, isPermissionDenied, reachRole } from './reach.ts';
import { insideCrossRegion } from './region-scope.ts';
import { appRegion, servingRegion } from './regions.ts';
import {
  cachedDatabaseUrl,
  databaseRegion,
  databaseUrl,
  environmentUrl,
  forgetCredential,
  knownDatabaseKind,
  knownDatabaseRegion,
  listDatabases,
} from './registry.ts';
import {
  dropReportingState,
  logReportingFallback,
  reportingRoute,
  reportingStatementTimeoutMs,
} from './reporting.ts';
import { isAnswer, isNoAnswer } from './silence.ts';
import { type TenantWorkPlace, takeTenantWorkPlace } from './tenant-work.ts';
import { noteWrite, touchesEnded } from './touch.ts';
import { scrubUrlError } from './url-scrub.ts';

export type Sql = ReturnType<typeof postgres>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Connections of one pool by the kind of its database; one known only from the environment is shared. */
const POOL_SIZES: Readonly<Record<DatabaseKind, number>> = { shared: 10, dedicated: 3, restore: 2 };
const DEFAULT_POOL_MAX = 50;
const DEFAULT_STATEMENT_TIMEOUT_MS = 10_000;
/**
 * How much longer than its limit `sharingPool` waits for an answer: the limit of the driver or of the
 * server ends what still can be ended.
 */
const ANSWER_MARGIN_MS = 100;
const DEFAULT_TRANSACTION_LIMIT_MS = 5_000;
/** `idle_in_transaction_session_timeout` is the limit plus this: the server's own backstop. */
const IDLE_BACKSTOP_MARGIN_MS = 2_000;
/**
 * The largest limit: with the margin it is the largest value PostgreSQL takes for a timeout and
 * the largest delay of a timer (2^31 - 1 ms; a larger delay would run the timer after 1 ms).
 */
const MAX_TRANSACTION_LIMIT_MS = 2_147_483_647 - IDLE_BACKSTOP_MARGIN_MS;

/**
 * `TENANT_STATEMENT_TIMEOUT_MS` read at call time: a positive integer, else the `statementMs` of
 * `setDbLimits`, else 10 s (F-10).
 */
function statementTimeoutMs(): number {
  return positiveIntegerOr(
    process.env.TENANT_STATEMENT_TIMEOUT_MS,
    dbLimits()?.statementMs ?? DEFAULT_STATEMENT_TIMEOUT_MS,
  );
}

let processTransactionLimitMs = DEFAULT_TRANSACTION_LIMIT_MS;

/**
 * Sets how long a tenant transaction of an app role may hold its connection in this process
 * (tenancy.md §4.1): 5000 ms unless called; the workers call it with 30000 before they start.
 * `TENANT_TX_LIMIT_MS` wins over it. Only a positive whole number of milliseconds, at most
 * 2147481647: the limit is switched off only by `TENANT_TX_LIMIT_MS=0`, which a tool sets for
 * its own process.
 */
export function setTransactionLimitMs(ms: number): void {
  if (!Number.isSafeInteger(ms) || ms <= 0 || ms > MAX_TRANSACTION_LIMIT_MS) {
    throw new TypeError(
      `setTransactionLimitMs: the limit must be a whole number of ms from 1 to ${MAX_TRANSACTION_LIMIT_MS}`,
    );
  }
  processTransactionLimitMs = ms;
}

/**
 * The limit of one transaction of `role` in ms, 0 for none: none for the migrator; else
 * `TENANT_TX_LIMIT_MS` read at call time when it is a whole number of at most 2147481647
 * (0 switches the limit off), else the limit of the process.
 */
function transactionLimitMs(role: DbRole): number {
  if (role === 'migrator') return 0;
  const text = (process.env.TENANT_TX_LIMIT_MS ?? '').trim();
  const ms = /^\d+$/.test(text) ? Number(text) : Number.NaN;
  return ms <= MAX_TRANSACTION_LIMIT_MS ? ms : processTransactionLimitMs;
}

/** One log line: the event, a space, one JSON object; never SQL text or parameters. */
function logTransaction(
  event: 'tx.slow' | 'tx.timeout',
  fields: { tenantId: string; role: DbRole; mode: string; ms: number; limitMs: number },
): void {
  console.warn(`${event} ${JSON.stringify({ ...fields, ms: Math.round(fields.ms) })}`);
}

/** `TENANT_POOL_MAX` read at call time: a positive integer, else 50 pools in this process. */
function poolMax(): number {
  const text = (process.env.TENANT_POOL_MAX ?? '').trim();
  const max = /^\d+$/.test(text) ? Number(text) : 0;
  return Number.isSafeInteger(max) && max > 0 ? max : DEFAULT_POOL_MAX;
}

interface Pool {
  sql: Sql;
  /** Whether the URL came from a sealed credential (only such a pool is fetched again on 28P01). */
  sealed: boolean;
  /**
   * Whether a connection of the pool has authenticated: always for an environment URL; for a
   * sealed one once `openTenantPool` proved it (`tenantPool` opens it without a connection).
   */
  proven: boolean;
}
/** The open pools by URL, least recently used first: a use deletes and re-inserts its entry. */
const pools = new Map<string, Pool>();
/** A sealed URL's pool while its first connection is being proven, so it is opened once. */
const openings = new Map<string, Promise<Sql>>();
/** Every pool of a sealed URL, also once it left the map (a concurrent caller's 28P01, review). */
const sealedPools = new WeakSet<Sql>();

/**
 * Ends a pool that left the map: a running transaction gets the limit a transaction of an app role
 * has in this process (30 s in a worker), at least 5 s, and 5 s when there is no limit; then its
 * connections are closed.
 */
function endPool(sql: Sql): void {
  sql.end({ timeout: Math.max(5, transactionLimitMs('client') / 1000) }).catch(() => {});
}

/** The pool of `url` if it is open, marked as the most recently used. */
function usePool(url: string): Sql | undefined {
  const pool = pools.get(url);
  if (!pool) return undefined;
  pools.delete(url);
  pools.set(url, pool);
  return pool.sql;
}

/**
 * Keeps `pool` as the most recently used and ends the least recently used ones beyond
 * `TENANT_POOL_MAX`. A transaction on an ended pool finishes in the time `endPool` gives or fails
 * with the driver's connection error; a later statement on it is refused (CONNECTION_ENDED).
 */
function keepPool(url: string, pool: Pool): Sql {
  if (pool.sealed) sealedPools.add(pool.sql);
  pools.delete(url);
  pools.set(url, pool);
  const max = poolMax();
  for (const [oldUrl, old] of pools) {
    if (pools.size <= max) break;
    if (oldUrl === url) continue;
    pools.delete(oldUrl);
    endPool(old.sql);
  }
  return pool.sql;
}

/** The database key of each pool this file opened (`databaseKeyOf` of its URL). */
const poolKeys = new WeakMap<Sql, string>();

/**
 * The name of the database a URL reaches, the same for every role: host, port and database name,
 * never the user or the password. Keys what is kept per database (the flag of logs.ts).
 */
function databaseKeyOf(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname}`;
  } catch {
    // A URL the WHATWG parser refuses (`postgres://user@/db?host=/socket`): the URL without its
    // user and password.
    return url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^@/]*@/i, '$1');
  }
}

/** A pool of the driver of at most `max` connections; idle ones close themselves. */
function driverPool(
  url: string,
  max: number,
  extra: { eager_types?: true; connect_timeout?: number; cancel_timeout?: number } = {},
): Sql {
  return postgres(url, {
    max,
    idle_timeout: 20,
    onnotice: () => {},
    ...extra,
    types: JSON_TYPES,
  });
}

/** Told of what a transaction sends and gets, so that one nobody answers any more ends. */
interface Answers {
  /** Something was sent that the server itself ends within `ms`. */
  sent(ms: number): void;
  /** One of them was answered. */
  came(): void;
}

/** The transactions of a `sharingPool` with `statementMs`; no other transaction is in here. */
const answersOf = new WeakMap<object, Answers>();

/**
 * `Answers` that call `lost` once nothing came for the longest limit of what was sent. The server
 * does one after the other, so each answer gives the next its whole time. `ends` tells that the
 * transaction's own end is sent, which has the same limit and none when nothing before had one.
 */
function answersUntil(
  watch: (ms: number, silent: () => void) => () => void,
  lost: () => void,
): Answers & { ends(): void; stop(): void } {
  let open = 0;
  let longest = 0;
  let over = false;
  let unwatch = (): void => {};
  const again = (): void => {
    unwatch();
    if (open > 0 && !over) unwatch = watch(longest + ANSWER_MARGIN_MS, lost);
  };
  const answers = {
    sent(ms: number) {
      longest = Math.max(longest, ms);
      open += 1;
      if (open === 1) again();
    },
    came() {
      open -= 1;
      again();
    },
    ends() {
      if (longest > 0) answers.sent(longest);
    },
    stop() {
      over = true;
      unwatch();
    },
  };
  return answers;
}

/**
 * The pool of one URL in a process with `tenantConnections`: a stand-in with the members of the
 * driver's pool this package uses. It holds no connection itself; each transaction, reservation and
 * statement takes one of the connections all databases share (`connectionPlaces`) and gives it
 * back. What a transaction's function starts is known as opened inside it.
 *
 * With `statementMs` a connection has that long to open, not the driver's 30 s, a cancel a quarter of
 * it to be answered, not 5 s, and what a transaction sends has its own limit (`answersOf`): whoever
 * waits for a database that does not answer holds a connection all the other databases need.
 */
function sharingPool(url: string, size: number): Sql {
  const statementMs = dbLimits()?.statementMs;
  const own =
    statementMs === undefined
      ? ONLY_ITS_CONNECTIONS
      : {
          ...ONLY_ITS_CONNECTIONS,
          connect_timeout: statementMs / 1000,
          cancel_timeout: statementMs / 4000,
        };
  const places = connectionPlaces(size, () => driverPool(url, 1, own));
  type InTransaction = (tx: postgres.TransactionSql) => unknown;
  type Place = Awaited<ReturnType<typeof places.take>['taken']>;
  /** Runs `silent` after `ms` unless stopped before; never in a process without `statementMs`. */
  const watch = (ms: number, silent: () => void): (() => void) => {
    if (statementMs === undefined) return () => {};
    let stopped = false;
    // What came while this process itself was busy is read first (`setImmediate`).
    const timer = setTimeout(() => setImmediate(() => stopped || silent()), ms);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  };
  /** Notes what a statement's end says of the database. */
  const judge = (place: Place, error: unknown): void => {
    if (isAnswer(error)) place.heard();
    else if (statementMs !== undefined && isNoAnswer(error)) {
      // Those who are refused for it are told that nobody answered, not how this connection ended.
      const opening = (error as { code?: unknown }).code === 'CONNECT_TIMEOUT';
      place.silent(opening ? (error as Error) : new NoAnswerError(statementMs));
    }
  };
  const reserve = () => {
    const { taken, withdraw } = places.take();
    let givenUp = false;
    let waiting: ReturnType<Sql['reserve']> | undefined;
    let noteGivenUp = (): void => {};
    const lease = taken.then(async (place) => {
      const since = performance.now();
      noteGivenUp = () => {
        // The time in the line counted for the caller, so the limit alone says nothing.
        if (statementMs === undefined || performance.now() - since < statementMs / 2) return;
        place.silent(new NoAnswerError(statementMs));
      };
      try {
        if (givenUp) throw new Error('the wait for a connection was given up');
        waiting = place.connection.reserve();
        const own = await waiting;
        noteGivenUp = () => {};
        const release = () => {
          own.release();
          place.release();
        };
        const unsafe = (...args: Parameters<typeof own.unsafe>) => {
          const query = own.unsafe(...args);
          query.then(
            () => place.heard(),
            (error) => judge(place, error),
          );
          const cancel = query.cancel.bind(query);
          // The driver gives up on a server that does not answer a cancel, but not while it waits for
          // the types of the parameters: then the statement never ends, and its slot is lost.
          query.cancel = () => {
            const stop = watch((statementMs ?? 0) / 4 + ANSWER_MARGIN_MS, () =>
              place.silent(new NoAnswerError(statementMs ?? 0)),
            );
            query.then(stop, stop);
            return cancel();
          };
          return query;
        };
        return { unsafe, release } as unknown as postgres.ReservedSql;
      } catch (error) {
        judge(place, error);
        place.release();
        throw error;
      }
    });
    // Given up wherever it waits: in the line, or for a server that does not take the connection.
    const cancel = async () => {
      givenUp = true;
      withdraw();
      noteGivenUp();
      await waiting?.cancel();
    };
    return Object.assign(lease, { cancel });
  };
  const pool = {
    options: { max: places.size },
    async begin(mode: string | InTransaction, fn?: InTransaction) {
      const place = await places.take().taken;
      const inside = (typeof mode === 'string' ? fn : mode) as InTransaction;
      /**
       * The transaction, or null when nothing answered its `begin` for `ms`: `close` then closes the
       * connection, and nothing of it ran. The server's own limits begin only with a transaction.
       */
      const attempt = async (ms: number, close: () => void) => {
        let begun = false;
        let closed = false;
        /** Whether the connection was closed because nothing answered the begun transaction. */
        let lost = false;
        const stop = watch(ms, () => {
          closed = true;
          close();
        });
        const answers = answersUntil(watch, () => {
          lost = true;
          place.silent(gone);
        });
        try {
          const result = await place.connection.begin(
            typeof mode === 'string' ? mode : '',
            (tx) => {
              // Given up this moment, and tried again on a new connection: `inside` runs once.
              if (closed) throw gone;
              begun = true;
              stop();
              place.heard();
              if (statementMs === undefined) return place.run(() => inside(tx));
              answersOf.set(tx, answers);
              // The driver sends the commit or the rollback right after.
              return Promise.resolve(place.run(() => inside(tx))).finally(answers.ends);
            },
          );
          place.heard();
          return { result };
        } catch (error) {
          if (closed) return null;
          if (lost) throw gone;
          // Once begun the error may be of another database, or of the caller.
          if (!begun) judge(place, error);
          throw error;
        } finally {
          stop();
          answers.stop();
        }
      };
      const limit = statementMs ?? 0;
      const gone = new NoAnswerError(limit);
      try {
        // A connection that was open before may be dead alone: then a new one is asked.
        const first =
          statementMs === undefined || place.fresh ? null : await attempt(limit / 4, place.renew);
        const done = first ?? (await attempt(limit + ANSWER_MARGIN_MS, () => place.silent(gone)));
        if (!done) throw gone;
        return done.result;
      } finally {
        place.release();
      }
    },
    reserve,
    unsafe: (text: string, params?: readonly unknown[]) =>
      onOneConnection(pool as unknown as Sql, undefined, (run) => run(text, params)),
    end: ({ timeout = 5 }: { timeout?: number } = {}) => places.end(timeout),
  };
  return pool as unknown as Sql;
}

/** A new pool of one connection URL with the size of its kind; idle connections close themselves. */
function newPool(url: string, kind: DatabaseKind): Sql {
  const sql =
    dbLimitsOfNewPool()?.tenantConnections === undefined
      ? driverPool(url, POOL_SIZES[kind])
      : sharingPool(url, POOL_SIZES[kind]);
  poolKeys.set(sql, databaseKeyOf(url));
  return sql;
}

/**
 * One statement on `sql` outside any transaction, with the limit of a process that called
 * `setDbLimits` with `statementMs` (none for the migrator): it is cancelled when that has passed.
 */
function oneStatement(
  sql: Sql,
  role: DbRole,
  text: string,
  params: readonly unknown[] = [],
): Promise<postgres.Row[]> {
  return dbLimits()?.statementMs === undefined || role === 'migrator'
    ? sql.unsafe(text, params as never[])
    : onOneConnection(sql, statementTimeoutMs(), (run) => run(text, params));
}

/** The pool of one URL, opened on first use with the size of `kind`. */
function poolOfUrl(url: string, kind: DatabaseKind, sealed: boolean): Sql {
  return usePool(url) ?? keepPool(url, { sql: newPool(url, kind), sealed, proven: !sealed });
}

/** The kind of `databaseId` as far as it is known without waiting; else shared. */
const kindNow = (databaseId: string, role: DbRole, env?: Env): DatabaseKind =>
  knownDatabaseKind(databaseId, role, env) ?? 'shared';

/** Refuses a database of `region` that this deployment does not serve, unless provisioning asks. */
function assertServedRegion(databaseId: string, region: string, env?: Env): void {
  if (servingRegion(region) === appRegion(env) || insideCrossRegion()) return;
  throw new WrongRegionError(databaseId, region);
}

/**
 * `assertServedRegion` for the role `client`, whose region is read from the list when unknown.
 * Internal to this package: the reporting copies (reporting.ts) ask it too.
 */
export async function guardRegion(databaseId: string, role: DbRole, env?: Env): Promise<void> {
  if (role !== 'client') return;
  assertServedRegion(databaseId, await databaseRegion(databaseId, role, env), env);
}

/**
 * The pool for one tenant database id and role, without waiting: from the environment or the
 * registry's warm credential cache (`tenantDatabaseIds` warms it), else `UnknownDatabaseError`;
 * so too for the role `client` while no list has named the database's region.
 * Internal (also used by the test seam); a caller that can wait uses `openTenantPool`.
 */
export function tenantPool(databaseId: string, role: DbRole, env?: Env): Sql {
  if (role === 'client') {
    const region = knownDatabaseRegion(databaseId, role, env);
    if (region === undefined) throw new UnknownDatabaseError(databaseId);
    assertServedRegion(databaseId, region, env);
  }
  const own = environmentUrl(databaseId, role, env);
  if (own !== undefined) return poolOfUrl(own, kindNow(databaseId, role, env), false);
  const cached = cachedDatabaseUrl(databaseId, role, env);
  if (!cached) throw new UnknownDatabaseError(databaseId);
  return poolOfUrl(cached.url, kindNow(databaseId, role, env), cached.fromCredential);
}

/** Whether `error` is PostgreSQL's refusal of a password (SQLSTATE 28P01). */
const isAuthFailure = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '28P01';

/** One log line of a refetched credential: the event and the database id and role only. */
function logRefetch(databaseId: string, role: DbRole): void {
  console.warn(`db.credential_refetch ${JSON.stringify({ databaseId, role })}`);
}

/**
 * The pool of a sealed URL once a connection of it has authenticated (`select 1`): the pool
 * `tenantPool` opened for the URL, else a new one. On a failure the pool is dropped and ended,
 * and the error carries neither the URL nor its password.
 */
async function provenPool(url: string, kind: DatabaseKind, role: DbRole): Promise<Sql> {
  const existing = pools.get(url)?.sql;
  const sql = existing ?? newPool(url, kind);
  try {
    await oneStatement(sql, role, 'select 1');
  } catch (error) {
    if (pools.get(url)?.sql === sql) pools.delete(url);
    sql.end({ timeout: existing ? 5 : 0 }).catch(() => {});
    throw scrubUrlError(error, url);
  }
  const open = pools.get(url);
  if (open) {
    // This pool, or one `tenantPool` opened for the URL meanwhile: the URL authenticates.
    if (open.sql !== sql && !existing) endPool(sql);
    open.proven = true;
    return usePool(url) as Sql;
  }
  // The pool `tenantPool` opened was evicted meanwhile, and so ended: a new one is opened.
  return keepPool(url, { sql: existing ? newPool(url, kind) : sql, sealed: true, proven: true });
}

/**
 * `provenPool` in a process with `tenantConnections`. The pool is known from the start, so all who
 * open it at once share its connections, and each proves it on a connection taken in its own name:
 * one shared proof would let a transaction opened inside another one wait in the line of the outer
 * ones. Only a refused password drops the pool: a place that did not come free says nothing of it.
 */
async function provenSharingPool(url: string, kind: DatabaseKind, role: DbRole): Promise<Sql> {
  const sql = poolOfUrl(url, kind, true);
  try {
    await oneStatement(sql, role, 'select 1');
  } catch (error) {
    if (isAuthFailure(error) && pools.get(url)?.sql === sql) {
      pools.delete(url);
      endPool(sql);
    }
    throw scrubUrlError(error, url);
  }
  const open = pools.get(url);
  // Dropped meanwhile to make room (`TENANT_POOL_MAX`): the URL authenticates all the same.
  if (!open) return keepPool(url, { sql: newPool(url, kind), sealed: true, proven: true });
  open.proven = true;
  return usePool(url) as Sql;
}

/** The kind of a registry database for its pool's size: known, else read from the list. */
async function kindOf(databaseId: string, role: DbRole, env?: Env): Promise<DatabaseKind> {
  const known = knownDatabaseKind(databaseId, role, env);
  if (known) return known;
  // The list only sizes the pool: the credential, read beside it, decides whether it opens.
  const list = await listDatabases({ role, env }).catch(() => []);
  return list.find((entry) => entry.id === databaseId)?.kind ?? 'shared';
}

/** The pool of a database the environment does not name, from its sealed credential. */
async function sealedPool(
  databaseId: string,
  role: DbRole,
  env: Env | undefined,
  refetch: boolean,
): Promise<Sql> {
  const url = await databaseUrl(databaseId, role, env);
  // Asked again after the wait: provisioning may have ended meanwhile, and its scope with it.
  await guardRegion(databaseId, role, env);
  if (pools.get(url)?.proven) return usePool(url) as Sql;
  const shares = dbLimits()?.tenantConnections !== undefined;
  let opening = shares
    ? kindOf(databaseId, role, env).then((kind) => provenSharingPool(url, kind, role))
    : openings.get(url);
  if (!opening) {
    const started = kindOf(databaseId, role, env).then((kind) => provenPool(url, kind, role));
    opening = started;
    openings.set(url, started);
    const done = (): void => {
      if (openings.get(url) === started) openings.delete(url);
    };
    started.then(done, done);
  }
  try {
    const sql = await opening;
    // And after the first connection: what provisioning left behind runs nothing on it.
    await guardRegion(databaseId, role, env);
    return sql;
  } catch (error) {
    // A rotated password: the cached credential is dropped and read once more (design 2.3).
    if (!refetch || !isAuthFailure(error)) throw error;
    forgetCredential(databaseId, role, env);
    logRefetch(databaseId, role);
    return sealedPool(databaseId, role, env, false);
  }
}

/** When this process last asked for the pool of a database, by role and id. */
const usedAt = new Map<string, number>();

/**
 * When this process last used the tenant database `databaseId` as `role`, by the wall clock; for a
 * database nobody writes to, which the registry does not say is in use (`touched_at`). Internal to
 * this package (role-safety.ts).
 */
export const databaseUsedAt = (databaseId: string, role: DbRole): number | undefined =>
  usedAt.get(`${role}:${databaseId}`);

/** Notes a use now. */
function noteDatabaseUse(databaseId: string, role: DbRole): void {
  usedAt.set(`${role}:${databaseId}`, Date.now());
}

/**
 * The pool for one tenant database id and role. For the role `client` the region of the database
 * is judged first (`databaseRegion`: a platform call only for an id no list of this process has
 * named): one another region serves is refused with `WrongRegionError` before anything is looked
 * up or opened. An id the environment names then gets its pool at once; any other id goes through
 * the registry (`databaseUrl`), and a pool of a sealed URL is handed out only once a connection of
 * it has authenticated: on SQLSTATE 28P01 the pool and the cached credential are dropped and the
 * credential is fetched once more, before any statement of the caller.
 * Internal to this package; never exported from `@erp/db`.
 */
export async function openTenantPool(databaseId: string, role: DbRole, env?: Env): Promise<Sql> {
  await guardRegion(databaseId, role, env);
  noteDatabaseUse(databaseId, role);
  const own = environmentUrl(databaseId, role, env);
  if (own !== undefined) return poolOfUrl(own, kindNow(databaseId, role, env), false);
  return sealedPool(databaseId, role, env, true);
}

/**
 * After `failure` on `sql` before any statement of the caller reached the server: when it is an
 * authentication failure (28P01) on a pool of a sealed URL, drops the pool and the cached
 * credential and answers the pool of the credential read once more; else undefined. A pool a
 * concurrent caller already dropped (or one evicted meanwhile) is not dropped twice: this caller
 * gets the pool of the credential as it is now, itself read once more on another 28P01.
 * Internal to this package (purge.ts, for a transaction of its own).
 */
export async function poolAfterAuthFailure(
  sql: Sql,
  failure: unknown,
  databaseId: string,
  role: DbRole,
  env: Env | undefined,
): Promise<Sql | undefined> {
  if (!isAuthFailure(failure) || !sealedPools.has(sql)) return undefined;
  let dropped = false;
  for (const [url, pool] of pools) {
    if (pool.sql !== sql) continue;
    pools.delete(url);
    endPool(sql);
    forgetCredential(databaseId, role, env);
    logRefetch(databaseId, role);
    dropped = true;
    break;
  }
  return sealedPool(databaseId, role, env, !dropped);
}

/**
 * One statement on `sql`, the pool `openTenantPool(databaseId, role, env)` answered, outside any
 * transaction. When a rotated password refuses a new connection of a warm sealed pool (28P01), the
 * statement has not reached the server: the pool and the credential are dropped and it runs once
 * more on the credential read once more. Internal to this package (storage.ts, testing.ts,
 * `purgeTenantData`).
 */
export async function tenantStatement(
  sql: Sql,
  databaseId: string,
  role: DbRole,
  env: Env | undefined,
  text: string,
  params: readonly unknown[] = [],
): Promise<postgres.Row[]> {
  let again: Sql | undefined;
  try {
    return await oneStatement(sql, role, text, params);
  } catch (failure) {
    again = await poolAfterAuthFailure(sql, failure, databaseId, role, env);
    if (!again) throw failure;
  }
  return oneStatement(again, role, text, params);
}

/** The URLs whose pools serve a reporting copy, for `endReportingPools`. */
const reportingUrls = new Set<string>();

/**
 * The pool of the reporting copy of `databaseId` at `url`: one of this process's pools like any
 * other (its size is that of the database's kind, `TENANT_POOL_MAX` counts it), remembered as a
 * reporting pool. Its URL comes from the environment only.
 */
function reportingPoolOfUrl(url: string, databaseId: string, env?: Env): Sql {
  reportingUrls.add(url);
  return poolOfUrl(url, kindNow(databaseId, 'client', env), false);
}

/**
 * The pool of the reporting copy of one tenant database id; internal (the test seam). Only the
 * variable of that id is read, after the region guard.
 */
export async function reportingPool(databaseId: string, env?: Env): Promise<Sql> {
  await guardRegion(databaseId, 'client', env);
  const url = loadReportingUrls(env ?? process.env)[databaseId.toLowerCase()];
  if (!url) throw new Error(`no reporting copy of tenant database "${databaseId}" is configured`);
  return reportingPoolOfUrl(url, databaseId, env);
}

/** Ends every pool opened for a reporting URL; a later read opens a new one. Internal (tests). */
export async function endReportingPools(): Promise<void> {
  const urls = [...reportingUrls];
  reportingUrls.clear();
  await Promise.all(
    urls.map((url) => {
      const pool = pools.get(url);
      pools.delete(url);
      return pool?.sql.end({ timeout: 5 });
    }),
  );
}

/**
 * One fixed statement of reporting.ts, outside any transaction and with no tenant set: on the
 * `erp_client` pool of the database `databaseId` itself, or with `copyUrl` on the pool of that
 * reporting copy, or on `own`, a connection to it that the caller closes. Internal to this package.
 */
export async function reportingStatement(
  databaseId: string,
  env: Env | undefined,
  copyUrl: string | null,
  text: string,
  params: readonly unknown[] = [],
  own?: Sql,
): Promise<Row[]> {
  // `openTenantPool` asks the region guard; the pool of a copy is opened by its URL alone.
  if (copyUrl !== null) await guardRegion(databaseId, 'client', env);
  const rows =
    copyUrl === null
      ? await tenantStatement(
          await openTenantPool(databaseId, 'client', env),
          databaseId,
          'client',
          env,
          text,
          params,
        )
      : await oneStatement(
          own ?? reportingPoolOfUrl(copyUrl, databaseId, env),
          'client',
          text,
          params,
        );
  return rows.map((row) => ({ ...row }));
}

/**
 * Runs `work` with a connection of its own to the reporting copy at `url`, for `reportingStatement`,
 * and closes it at once when `work` ends, also while the copy still owes an answer. The connection
 * is in no pool and nothing writes on it; in a process with `tenantConnections` it is one of those
 * that all databases share. Internal to this package (reporting.ts).
 */
export async function withReportingConnection<T>(
  url: string,
  work: (own: Sql) => Promise<T>,
): Promise<T> {
  const own =
    dbLimits()?.tenantConnections === undefined
      ? postgres(url, { max: 1, onnotice: () => {}, types: JSON_TYPES })
      : sharingPool(url, 1);
  try {
    return await work(own);
  } finally {
    own.end({ timeout: 0 }).catch(() => {});
  }
}

/**
 * Ends every pool of this process (a tool before it exits; tests), and waits for the touches its
 * last writes started, 5 seconds at most (touch.ts).
 */
export async function endTenantPools(): Promise<void> {
  const open = [...pools.values()];
  pools.clear();
  await Promise.all(open.map(({ sql }) => sql.end({ timeout: 5 }).catch(() => {})));
  await touchesEnded();
}

/**
 * The `database_id` of a tenant, read from the live platform database; each answer of
 * `tenant_runtime` is kept for a short time (database-ids.ts). Internal to this package (also used
 * by snapshot.ts).
 */
export async function databaseIdOf(tenantId: string, role: DbRole, env?: Env): Promise<string> {
  const known = knownDatabaseId(platformUrlOf(role, commandEnv(undefined, env)), tenantId);
  if (known !== undefined) return known;
  const runtime = await platformApi(role, env).tenant_runtime(tenantId);
  if (!runtime) throw new TenantNotFoundError(tenantId);
  return runtime.databaseId;
}

/**
 * One statement outside any transaction on the tenant database `databaseId`, as the role of its
 * reach (reach.ts). A kept answer that is wrong by now meets a 42501, which undoes the statement
 * whole: the reach is asked again and the statement runs once more. `TenantReachOffError` where
 * this process does not reach the database: nothing was sent. Internal to this package.
 */
export async function reachStatement(
  databaseId: string,
  env: Env | undefined,
  text: string,
  params: readonly unknown[] = [],
): Promise<postgres.Row[]> {
  const run = async (): Promise<postgres.Row[]> => {
    const role = await reachRole(databaseId, env);
    const sql = await openTenantPool(databaseId, role, env);
    return tenantStatement(sql, databaseId, role, env, text, params);
  };
  try {
    return await run();
  } catch (failure) {
    if (!isPermissionDenied(failure)) throw failure;
    forgetReach(databaseId, env);
    return run();
  }
}

/**
 * `reachStatement` for one transaction: `fn` makes every statement of it on the `tx` it is given. A
 * kept answer that is wrong by now, or a rotated password, undoes the transaction whole, and `fn`
 * runs once more from its start, but never once `ran()` is true: a refusal met after that is the
 * caller's own. Internal to this package.
 */
export async function reachTransaction(
  databaseId: string,
  env: Env | undefined,
  fn: (tx: postgres.TransactionSql) => Promise<void>,
  ran: () => boolean = () => false,
): Promise<void> {
  const run = async (): Promise<void> => {
    const role = await reachRole(databaseId, env);
    const sql = await openTenantPool(databaseId, role, env);
    try {
      await sql.begin(fn);
    } catch (failure) {
      const again = ran()
        ? undefined
        : await poolAfterAuthFailure(sql, failure, databaseId, role, env);
      if (!again) throw failure;
      await again.begin(fn);
    }
  };
  try {
    await run();
  } catch (failure) {
    if (ran() || !isPermissionDenied(failure)) throw failure;
    forgetReach(databaseId, env);
    await run();
  }
}

/** Single statements on one tenant's database, each by its reach (`reachStatement`). */
export interface TenantReachPool {
  unsafe(text: string, params?: readonly unknown[]): Promise<postgres.Row[]>;
}

/**
 * The way to one tenant's database for the owner functions the staff side calls (restore.ts), found
 * by the tenant's `database_id`, which is looked up as `erp_admin`. Internal to this package: the
 * database id and URL never leave it.
 */
export async function tenantReachPool(tenantId: string): Promise<TenantReachPool> {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) {
    throw new TypeError('tenantReachPool: the tenant id must be a UUID');
  }
  const databaseId = await databaseIdOf(tenantId, 'admin', undefined);
  return { unsafe: (text, params) => reachStatement(databaseId, undefined, text, params) };
}

const RECORD_STORAGES: readonly string[] = ['legacy', 'copying', 'split'] satisfies RecordStorage[];

/**
 * The state of the transaction's tenant as two sub-selects: its `storage_state` row with key
 * `records` and the row of `storage.defaults`. Runs only after `app.tenant_id` is set.
 */
const STORAGE_COLUMNS = `(select s.value from tenant.storage_state s
     where s.tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
       and s.key = 'records') as records_state,
   (select d.value from storage.defaults d where d.key = 'records') as records_default`;
/**
 * The shared records lock of a tenant, held until the transaction ends. The online step takes
 * the same key exclusively for its flip (design part-02 2.15, section 3). `$n` is the tenant id;
 * the cast makes its text the canonical lower-case form `tenant_id::text` gives in SQL.
 */
const sharedRecordsLock = (n: number): string =>
  `pg_advisory_xact_lock_shared(hashtextextended('erp.records:' || ($${n}::uuid)::text, 0))`;

/**
 * The error of design part-30 2.4 for a failure of the statement that calls `hosting.enter`: its
 * `raise exception '<CODE>'` (SQLSTATE P0001, the code as the whole message, a detail for two of
 * them); undefined for any other failure. Only that statement's failures are passed here, so the
 * same text raised later by the caller's own SQL stays the driver's error.
 */
function hostingRefusal(failure: unknown, tenantId: string, databaseId: string): Error | undefined {
  if (typeof failure !== 'object' || failure === null) return undefined;
  const { code, message, detail } = failure as {
    code?: unknown;
    message?: unknown;
    detail?: unknown;
  };
  if (code !== 'P0001') return undefined;
  const said = typeof detail === 'string' ? detail : '';
  switch (message) {
    case 'TENANT_MOVED':
      return new TenantMovedError(tenantId, databaseId, said);
    case 'TENANT_MOVING':
      return new TenantMovingError(tenantId, databaseId);
    case 'TENANT_NOT_HOSTED':
      return new TenantNotHostedError(tenantId, databaseId);
    case 'DATABASE_MISMATCH':
      return new DatabaseMismatchError(databaseId, said);
    default:
      return undefined;
  }
}

/** The state from the prologue's row; an unknown or missing value throws. */
function storageOf(row: Row | undefined): TenantStorage {
  const value = row?.records_state ?? row?.records_default;
  if (typeof value !== 'string' || !RECORD_STORAGES.includes(value)) {
    throw new Error(`unknown record storage state "${String(value)}"`);
  }
  return Object.freeze({ records: value as RecordStorage });
}

/**
 * What `currentTenantStorage` finds: the state of one transaction, until it has ended. `tenantId`
 * is the transaction's tenant; `placeHolder` is the scope whose transaction holds the place of the
 * tenant's cap this one runs under (itself, the running transaction it was opened in, or `null`
 * when none: a role that is not counted).
 */
interface StorageScope {
  storage: TenantStorage | null;
  ended: boolean;
  /** The transaction's tenant and the key of its database (`transactionDatabaseKey`). */
  tenantId: string;
  databaseKey: string;
  placeHolder: StorageScope | null;
}
const SCOPES_KEY = Symbol.for('erp.db.tenantStorage');
/**
 * One store for the process: an online step loads its own copy of this package (tenancy.md §8),
 * and both copies must read the same transactions, so the instance lives on `globalThis`.
 */
function storageScopes(): AsyncLocalStorage<StorageScope> {
  const holder = globalThis as { [SCOPES_KEY]?: AsyncLocalStorage<StorageScope> };
  holder[SCOPES_KEY] ??= new AsyncLocalStorage<StorageScope>();
  return holder[SCOPES_KEY];
}

/** The database key of each transaction handle this file made, while it may be used. */
const transactionKeys = new WeakMap<object, string>();

/**
 * The key of the database a tenant transaction runs on (host, port and database name; the same
 * for every tenant of that database; a read on a reporting copy has the copy's own key, never the
 * database's), or undefined for a handle that is not a running tenant transaction. A handle this
 * file made is known by itself; a wrapper of it (`{ ...tx }`) by the running transaction of the
 * same tenant. Internal to this package (logs.ts).
 */
export function transactionDatabaseKey(tx: { readonly tenantId: string }): string | undefined {
  const own = transactionKeys.get(tx);
  if (own !== undefined) return own;
  const scope = storageScopes().getStore();
  if (!scope || scope.ended || scope.tenantId !== tx.tenantId) return undefined;
  return scope.databaseKey;
}

/**
 * The storage state of the running tenant transaction: the very object its `tx.storage` holds.
 * Throws outside a tenant transaction and once that transaction has ended.
 */
export function currentTenantStorage(): TenantStorage {
  const scope = storageScopes().getStore();
  if (!scope?.storage || scope.ended) {
    throw new Error('currentTenantStorage: no tenant transaction is running');
  }
  return scope.storage;
}

interface TenantContext {
  role: DbRole;
  env: Env | undefined;
  /** Set for a handle made with `{ copy: 'reporting' }`: it reads only, never writes. */
  copy?: 'reporting';
  /** Set for a handle made without a role: `role` is then that of the process. */
  bare?: true;
  /**
   * Set for a transaction that opens by the reach of the database (a bare handle inside
   * `withTickReach`): the role that looks the tenant up on the platform, and notes a write there.
   */
  platformRole?: DbRole;
}

/** The context a transaction of `context` runs with, decided where it begins. */
const scoped = (context: TenantContext): TenantContext =>
  context.bare && inTickReach() ? { ...context, platformRole: context.role } : context;

/** Where one attempt of a transaction runs, chosen before it begins. */
interface TxRoute {
  /** The tenant's database id. */
  databaseId: string;
  sql: Sql;
  /**
   * What `transactionDatabaseKey` gives: the key of the pool's URL (`databaseKeyOf`), and for a run
   * on the reporting copy `copyKeyOf` it, which is never the key of a database itself.
   */
  databaseKey: string;
  /** The statement time limit (ms) of an app role, before the deadline caps it. */
  statementMs: number;
  /** For a handle with the option: `tx.source`, and `tx.asOf` (null: when it began). */
  copy?: { source: 'reporting' | 'main'; asOf: Date | null };
}

/**
 * The key of a reporting copy's transactions. It is never the key of a database itself, also when
 * the copy is reached at that database's address (a local stand-in, a proxy that tells the two
 * apart by a parameter of the URL): what a process keeps per database (the flag of logs.ts) is
 * never what a copy answered, which may be behind. A host holds no space, so no `databaseKeyOf`
 * starts like this.
 */
const copyKeyOf = (key: string): string => `reporting copy of ${key}`;

/** The route to the tenant's database itself, on `sql`, its pool. */
function mainRoute(databaseId: string, sql: Sql, { copy }: TenantContext): TxRoute {
  const route: TxRoute = {
    databaseId,
    sql,
    databaseKey: poolKeys.get(sql) ?? '',
    statementMs: statementTimeoutMs(),
  };
  if (copy) route.copy = { source: 'main', asOf: null };
  return route;
}

/**
 * The route of a read of a reporting handle to the reporting copy of the tenant's database, or null
 * when it runs on the database itself: any role but `client` (which never asks for the copy's state
 * and opens no reporting pool), no copy, or one that is behind or broken (that writes
 * `reporting.fallback`). The check of the copy (up to 2 s, on the pools, outside any transaction)
 * holds no place of the tenant's cap: this runs before `inTenantTransaction` takes one. The copy of
 * a database another region serves is refused as that database is (`guardRegion`): before its
 * variable is read, and once more after the wait for its state, before a pool of it is taken.
 */
async function copyRouteOf(
  tenantId: string,
  { role, env, copy, platformRole }: TenantContext,
): Promise<TxRoute | null> {
  if (copy !== 'reporting' || role !== 'client' || platformRole) return null;
  const databaseId = await databaseIdOf(tenantId, role, env);
  await guardRegion(databaseId, role, env);
  const { state, url } = await reportingRoute(databaseId, env);
  if (state.usable && url !== null) {
    await guardRegion(databaseId, role, env);
    const sql = reportingPoolOfUrl(url, databaseId, env);
    return {
      databaseId,
      sql,
      databaseKey: copyKeyOf(poolKeys.get(sql) ?? ''),
      statementMs: reportingStatementTimeoutMs(),
      copy: { source: 'reporting', asOf: state.asOf },
    };
  }
  if (state.reason === 'lag' || state.reason === 'error') {
    logReportingFallback(databaseId, state.reason);
  }
  return null;
}

/**
 * Error codes of a lost or refused connection: the socket errors the driver passes on, the
 * driver's own, and PostgreSQL's connection exceptions (class 08), shutdowns (57P01 to 57P03)
 * and too many connections (53300).
 */
const CONNECTION_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ECONNABORTED',
  'ETIMEDOUT',
  'EPIPE',
  'EHOSTUNREACH',
  'EHOSTDOWN',
  'ENETUNREACH',
  'ENETDOWN',
  'ENOTFOUND',
  'EAI_AGAIN',
  'CONNECTION_CLOSED',
  'CONNECTION_DESTROYED',
  'CONNECTION_ENDED',
  'CONNECT_TIMEOUT',
  '57P01',
  '57P02',
  '57P03',
  '53300',
]);

/**
 * Why a read that failed on the reporting copy runs once more on the database itself: `conflict`
 * for SQLSTATE 40001 with "conflict with recovery", or 40P01 with that text (PostgreSQL's code when
 * the read's buffer pin deadlocks with replay), `connection` for a lost or refused connection; null
 * for anything else (`TenantBusyError` of the tenant's cap included), which is passed on unchanged.
 */
function rerunCause(failure: unknown): 'conflict' | 'connection' | null {
  if (failure === null || typeof failure !== 'object') return null;
  const { code, message } = failure as { code?: unknown; message?: unknown };
  if (typeof code !== 'string') return null;
  if (code === '40001' || code === '40P01') {
    return typeof message === 'string' && message.includes('conflict with recovery')
      ? 'conflict'
      : null;
  }
  return CONNECTION_CODES.has(code) || /^08[0-9A-Z]{3}$/.test(code) ? 'connection' : null;
}

/** How a `TenantDb` was made, for `runWriteTransaction`; nothing else can reach it. */
const contexts = new WeakMap<TenantDb, TenantContext>();

/** The place of the tenant's cap a transaction runs under: its own (`self`), or this scope's. */
type PlaceHolder = 'self' | StorageScope | null;

/**
 * One transaction of the tenant under the cap on its database work (tenant-work.ts): one opened
 * inside a running one of the same tenant that has not ended runs under the place that one holds
 * (so nesting cannot block itself); any other transaction of the role `client` takes its own place
 * of its own tenant before it asks for a connection, and gives it back exactly once when it ends,
 * however often it was attempted. The migrator and the admin role are never counted.
 *
 * A read of a reporting handle first chooses its pool (`copyRouteOf`), then goes the way of every
 * transaction: the place, `hosting.enter`, the deadline, the prologue. When it ran on the copy, it
 * runs once more on the database itself, under the place the first run took, in three cases:
 * `hosting.enter` refused it there before `fn` ran (the copy may be behind a move, or is none of
 * this database: the database itself decides, with its own look-up of a tenant that moved); it was
 * cancelled by a recovery conflict; it lost its connection. A refusal as another database and a
 * lost connection drop the copy's kept state and write `reporting.fallback` with reason `error`.
 * At most one rerun of a run on the copy; a place the cap refuses (`TenantBusyError`) is no failure
 * of the copy: it is passed on.
 */
async function inTenantTransaction<T>(
  tenantId: string,
  given: TenantContext,
  mode: 'read only' | 'read write',
  fn: (tx: TenantWriteTx) => Promise<T>,
): Promise<T> {
  const context = scoped(given);
  const copyRoute = context.copy ? await copyRouteOf(tenantId, context) : null;
  const outer = storageScopes().getStore();
  let place: TenantWorkPlace | null = null;
  let inherited: StorageScope | null = null;
  // Before each run: one place for the call, however often it runs. A rerun takes one only when
  // the transaction whose place the first run was under has ended meanwhile.
  const settlePlace = async (): Promise<PlaceHolder> => {
    if (place) return 'self';
    const holder = outer?.placeHolder;
    inherited =
      outer?.tenantId === tenantId && !outer.ended && holder && !holder.ended ? holder : null;
    if (inherited === null && context.role === 'client' && !context.platformRole) {
      place = await takeTenantWorkPlace(tenantId);
    }
    return place ? 'self' : inherited;
  };
  let placeHolder = await settlePlace();
  try {
    if (copyRoute) {
      const entered: Entered = {};
      const attempt: Attempt = { started: false, ran: false };
      try {
        return await transactionOn(
          copyRoute,
          attempt,
          tenantId,
          context,
          mode,
          fn,
          placeHolder,
          entered,
        );
      } catch (failure) {
        const refused = entered.refusal !== undefined && failure === entered.refusal;
        const cause = refused ? 'refused' : rerunCause(failure);
        if (cause === null) throw failure;
        if (cause === 'connection' || failure instanceof DatabaseMismatchError) {
          dropReportingState(copyRoute.databaseId);
          logReportingFallback(copyRoute.databaseId, 'error');
        }
      }
      placeHolder = await settlePlace();
    }
    return await routedTransaction(tenantId, context, mode, fn, placeHolder);
  } finally {
    (place as TenantWorkPlace | null)?.release();
  }
}

/**
 * One transaction of the tenant, `read only` or `read write`, with `app.tenant_id` set, on the
 * database `platform.tenants.database_id` names. When that database refuses the tenant as moved
 * or not hosted (`TenantMovedError`, `TenantNotHostedError`, raised by `hosting.enter` before the
 * caller's function ran), the cached database id is dropped and `tenant_runtime` read again: the
 * whole transaction runs once more on the new database when the id changed, else the refusal is
 * thrown. There is never a third attempt; `TenantMovingError` and `DatabaseMismatchError` are
 * never retried.
 */
async function routedTransaction<T>(
  tenantId: string,
  context: TenantContext,
  mode: 'read only' | 'read write',
  fn: (tx: TenantWriteTx) => Promise<T>,
  placeHolder: PlaceHolder,
): Promise<T> {
  const { role, env } = context;
  const databaseId = await databaseIdOf(tenantId, role, env);
  // The refusal of this attempt's own `enter` statement: only that one is retried, never one that
  // reached here from `fn` (say a nested transaction's), since `fn` has run then.
  const entered: Entered = {};
  try {
    return await onDatabase(databaseId, tenantId, context, mode, fn, placeHolder, entered);
  } catch (failure) {
    if (
      failure !== entered.refusal ||
      !(failure instanceof TenantMovedError || failure instanceof TenantNotHostedError)
    ) {
      throw failure;
    }
    forgetDatabaseId(platformUrlOf(role, commandEnv(undefined, env)), tenantId, databaseId);
    const now = await databaseIdOf(tenantId, role, env);
    if (now === databaseId) throw failure;
    return onDatabase(now, tenantId, context, mode, fn, placeHolder, {});
  }
}

/** Set by a transaction to the error its `hosting.enter` statement was refused with. */
interface Entered {
  refusal?: Error;
}

/** How far an attempt came: `started` once it holds its connection, `ran` once `fn` was called. */
interface Attempt {
  started: boolean;
  ran: boolean;
}

/**
 * `routedTransaction` on the database `databaseId`: as the role of the context, or in the scope of
 * `withTickReach` as that of the database's reach. A kept reach that is wrong by now (the database
 * changed its state) meets a 42501 before `fn` ran: the reach is asked again and the transaction
 * runs once more. One raised by `fn` is the caller's and never runs anything again.
 */
async function onDatabase<T>(
  databaseId: string,
  tenantId: string,
  context: TenantContext,
  mode: 'read only' | 'read write',
  fn: (tx: TenantWriteTx) => Promise<T>,
  placeHolder: PlaceHolder,
  entered: Entered,
): Promise<T> {
  const attempt: Attempt = { started: false, ran: false };
  const as = (own: TenantContext): Promise<T> =>
    asRole(databaseId, tenantId, own, mode, fn, placeHolder, entered, attempt);
  if (!context.platformRole) return as(context);
  const byReach = async (): Promise<T> =>
    as({ ...context, role: await reachRole(databaseId, context.env) });
  try {
    return await byReach();
  } catch (failure) {
    if (attempt.ran || !isPermissionDenied(failure)) throw failure;
  }
  forgetReach(databaseId, context.env);
  attempt.started = false;
  return byReach();
}

/**
 * One transaction on the database `databaseId` as the role of `context`. With a limit, its deadline
 * starts once it holds its connection (after `begin`, so not while it waits for the pool). When the
 * deadline passes, the statements it is running are cancelled, every later `tx.query` rejects with
 * `TransactionTimeoutError`, and so does the call once the transaction is rolled back; the settings
 * end with it, so the connection goes back to the pool without a tenant and with the server's
 * settings.
 */
async function asRole<T>(
  databaseId: string,
  tenantId: string,
  context: TenantContext,
  mode: 'read only' | 'read write',
  fn: (tx: TenantWriteTx) => Promise<T>,
  placeHolder: PlaceHolder,
  entered: Entered,
  attempt: Attempt,
): Promise<T> {
  const { role, env } = context;
  const sql = await openTenantPool(databaseId, role, env);
  let again: Sql | undefined;
  try {
    return await transactionOn(
      mainRoute(databaseId, sql, context),
      attempt,
      tenantId,
      context,
      mode,
      fn,
      placeHolder,
      entered,
    );
  } catch (failure) {
    // A rotated password refused a new connection of a sealed pool before the transaction began,
    // so `fn` has not run: the credential is read once more and the transaction runs once more.
    if (attempt.started) throw failure;
    again = await poolAfterAuthFailure(sql, failure, databaseId, role, env);
    if (!again) throw failure;
  }
  return transactionOn(
    mainRoute(databaseId, again, context),
    attempt,
    tenantId,
    context,
    mode,
    fn,
    placeHolder,
    entered,
  );
}

/**
 * One attempt of `inTenantTransaction` on the pool of `route` (the database itself, or its
 * reporting copy).
 */
async function transactionOn<T>(
  route: TxRoute,
  attempt: Attempt,
  tenantId: string,
  { role, env, platformRole }: TenantContext,
  mode: 'read only' | 'read write',
  fn: (tx: TenantWriteTx) => Promise<T>,
  placeHolder: PlaceHolder,
  entered: Entered,
): Promise<T> {
  const { databaseId, sql, databaseKey } = route;
  const limitMs = transactionLimitMs(role);
  /** The `statement_timeout` of the transaction, unless it is the migrator's. */
  const statementLimitMs = limitMs > 0 ? Math.min(route.statementMs, limitMs) : route.statementMs;
  // Set once the transaction holds its connection; `timedOut` once its deadline has passed.
  const ended: { startedAt: number | null; timedOut: TransactionTimeoutError | null } = {
    startedAt: null,
    timedOut: null,
  };
  const log = (event: 'tx.slow' | 'tx.timeout') => {
    if (limitMs === 0 || ended.startedAt === null) return;
    const ms = performance.now() - ended.startedAt;
    if (event === 'tx.timeout' || ms > limitMs / 2) {
      logTransaction(event, { tenantId, role, mode, ms, limitMs });
    }
  };
  // True while a write waits for the tenant's locks: nothing of `fn` has run yet.
  let waiting = false;
  // Set by the transaction's callback: stops its deadline once `sql.begin` has settled.
  let disarm = (): void => {};
  // The state `fn` and what it starts see; ended with the transaction. A refused attempt has its
  // own scope, which nothing ever saw, so the next attempt starts with a fresh one.
  const scope: StorageScope = {
    storage: null,
    ended: false,
    tenantId,
    databaseKey,
    placeHolder: placeHolder === 'self' ? null : placeHolder,
  };
  if (placeHolder === 'self') scope.placeHolder = scope;
  let result: T;
  try {
    // Read committed, the server's own level, and it must stay so: `hosting.enter` sees a mark set while
    // it waited for the hosting lock only because its look takes a new snapshot.
    result = (await sql.begin(mode, (tx) => {
      const started = performance.now();
      const beganAt = new Date();
      ended.startedAt = started;
      attempt.started = true;
      return new Promise<T>((resolve, reject) => {
        // `open` until the callback has settled: `done` when `fn` settled in time, so `sql.begin`
        // commits or rolls back as it would without a limit; `expired` when the deadline passed.
        let state: 'open' | 'done' | 'expired' = 'open';
        const running = new Set<{ cancel(): Promise<void> }>();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const passed = () => limitMs > 0 && performance.now() - started >= limitMs;
        // `sql.begin` can settle while the callback is still `open`: the connection was lost.
        // The transaction is over then, so its timer goes too, and a `fn` still running gets
        // the driver's refusal for a later statement, not a timeout that did not happen.
        disarm = () => {
          if (state === 'open') state = 'done';
          clearTimeout(timer);
        };
        // Ends the transaction: cancels the running statements and rejects once the cancel
        // requests have reached the server, so `sql.begin` rolls back only then. A cancel that
        // arrives while the server waits for the next command is ignored, so none can reach a
        // statement of a later transaction on this connection. After `done` nothing is ended
        // here: the timer is cleared before the commit, which the statement timeout bounds.
        const expire = (): TransactionTimeoutError => {
          if (state === 'open') {
            state = 'expired';
            scope.ended = true;
            ended.timedOut = new TransactionTimeoutError(limitMs);
            clearTimeout(timer);
            const error = ended.timedOut;
            const cancels = [...running].map((q) => q.cancel().catch(() => {}));
            void Promise.all(cancels).then(() => reject(error));
          }
          return ended.timedOut as TransactionTimeoutError;
        };
        // Whether the transaction is ended: also when the deadline passed before its timer ran.
        const isEnded = () => state === 'expired' || (state === 'open' && passed());
        const finish = (settle: () => void): void => {
          if (state !== 'open') return;
          if (passed()) {
            expire();
            return;
          }
          state = 'done';
          clearTimeout(timer);
          settle();
        };
        const query = async <R extends Row = Row>(
          text: string,
          params: readonly unknown[] = [],
        ): Promise<R[]> => {
          if (isEnded()) throw expire();
          // Never the simple protocol: it would accept several statements in one text, and
          // `commit; ...` would leave the transaction and its tenant.
          const pending = tx.unsafe(text, params as never[], { simple: false });
          running.add(pending);
          const answers = role === 'migrator' ? undefined : answersOf.get(tx);
          answers?.sent(statementLimitMs);
          let rows: Awaited<typeof pending>;
          try {
            rows = await pending;
          } catch (failure) {
            running.delete(pending);
            throw isEnded() ? expire() : failure;
          } finally {
            answers?.came();
          }
          running.delete(pending);
          // A result that arrives after the deadline is not handed over: it is rolled back.
          if (isEnded()) throw expire();
          return rows.map((row) => ({ ...row })) as unknown as R[];
        };
        const run = async (): Promise<T> => {
          // The time limits. A costly query ends with SQLSTATE 57014 instead of holding the
          // connection (F-10), within the limit; with a limit the server also ends a transaction
          // left idle past it (the backstops of design 2.10). Like the tenant, both end with the
          // transaction, so the pooled connection keeps no tenant. Migrations are not limited.
          const settings: string[] = [];
          const params: string[] = [];
          if (role !== 'migrator') {
            params.push(`${statementLimitMs}ms`);
            settings.push(`set_config('statement_timeout', $${params.length}, true)`);
            if (limitMs > 0) {
              params.push(`${limitMs + IDLE_BACKSTOP_MARGIN_MS}ms`);
              settings.push(
                `set_config('idle_in_transaction_session_timeout', $${params.length}, true)`,
              );
            }
          }
          // Every transaction of an app role is checked by the database it lands in,
          // `hosting.enter(tenant, the database id it was routed by, write)` (design part-30
          // 2.4), before any read of tenant rows and before `fn`; the migrator skips it (tools
          // know which database they address). Only a failure of that statement is mapped to the
          // errors of 2.4.
          const enters = role !== 'migrator';
          const entering = async (text: string, values: readonly unknown[]): Promise<void> => {
            try {
              await query(text, values);
            } catch (failure) {
              const refusal = hostingRefusal(failure, tenantId, databaseId);
              if (!refusal) throw failure;
              // A wrong URL for this id (TS6AS11): the cached credential is dropped, so the next
              // transaction reads it again and a corrected registry row takes effect at once
              // rather than after the cache's 5 minutes. This transaction is never retried. The
              // reporting copy's URL is no credential: `inTenantTransaction` answers its refusal.
              if (refusal instanceof DatabaseMismatchError && route.copy?.source !== 'reporting') {
                forgetCredential(databaseId, role, env);
              }
              entered.refusal = refusal;
              throw refusal;
            }
          };
          const locks = enters && mode === 'read write';
          let stateRow: Row | undefined;
          if (locks) {
            // A write of an app role takes the tenant's shared records lock in its second
            // statement and reads the storage state in a third: a statement's snapshot is taken
            // before it waits for the lock, so only a later one sees a state committed meanwhile.
            // Its limits are set with the tenant, in the first statement: the server arms the
            // statement timeout when a statement starts, so a timeout set beside the lock would
            // leave the wait for the lock without the server's backstop. `hosting.enter` rides
            // the second statement for the same reason: it takes the hosting lock a move holds
            // exclusively, and reads the tenant's hosting row after that wait.
            const setTenant = `set_config('app.tenant_id', $${params.length + 1}, true)`;
            await query(`select ${[setTenant, ...settings].join(', ')}`, [...params, tenantId]);
            waiting = true;
            await entering(`select hosting.enter($1::uuid, $2, true), ${sharedRecordsLock(1)}`, [
              tenantId,
              databaseId,
            ]);
            waiting = false;
            [stateRow] = await query(`select ${STORAGE_COLUMNS}`);
          } else {
            // Every other transaction reads the state in its second statement, after the tenant
            // is set, beside its limits; a read of an app role calls `hosting.enter` with the
            // tenant (`set_config` comes first, so `$1` is text and `$1::uuid` a cast).
            if (enters) {
              await entering(
                `select set_config('app.tenant_id', $1, true), hosting.enter($1::uuid, $2, false)`,
                [tenantId, databaseId],
              );
            } else {
              await query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
            }
            [stateRow] = await query(`select ${[...settings, STORAGE_COLUMNS].join(', ')}`, params);
          }
          const storage = storageOf(stateRow);
          scope.storage = storage;
          const where = route.copy;
          const handle: TenantWriteTx & Pick<TenantReadTx, 'source' | 'asOf'> = where
            ? {
                tenantId,
                storage,
                query,
                source: where.source,
                asOf: new Date((where.asOf ?? beganAt).getTime()),
              }
            : { tenantId, storage, query };
          transactionKeys.set(handle, databaseKey);
          attempt.ran = true;
          return storageScopes().run(scope, () => fn(handle));
        };
        if (limitMs > 0) timer = setTimeout(expire, limitMs);
        run().then(
          (value) => finish(() => resolve(value)),
          (failure) => finish(() => reject(failure)),
        );
      });
    })) as T;
  } catch (failure) {
    scope.ended = true;
    disarm();
    // Once `begin` succeeded (its callback ran) the failure belongs to a started transaction: never
    // a connection failure a client may simply retry (`isDbUnavailable`, design part 31,
    // 2.10). Before it, nothing of the transaction ran.
    if (ended.startedAt !== null) markInTransaction(failure);
    if (waiting) {
      const code = (failure as { code?: unknown } | null)?.code;
      if (ended.timedOut) markHeldUp(ended.timedOut);
      else if (code === '57014' || code === '55P03') markHeldUp(failure);
    }
    if (ended.timedOut) {
      log('tx.timeout');
      throw ended.timedOut;
    }
    log('tx.slow');
    throw failure;
  }
  scope.ended = true;
  log('tx.slow');
  // Committed, on this database: a dedicated one is noted as in use, beside the caller's way.
  if (mode === 'read write') noteWrite(databaseId, platformRole ?? role, env);
  return result;
}

/** The `copy` of `getTenantDb`'s options: none, or `'reporting'`; anything else throws. */
function copyOf(opts: TenantDbOptions | undefined): 'reporting' | undefined {
  if (opts === undefined) return undefined;
  if (opts === null || typeof opts !== 'object') {
    throw new TypeError('getTenantDb: the options must be an object');
  }
  if (opts.copy === undefined) return undefined;
  if (opts.copy !== 'reporting') throw new TypeError('getTenantDb: copy must be "reporting"');
  return 'reporting';
}

/**
 * Tenant data of one tenant. `env` is for the online-step runner, which names its own target;
 * application code uses `getTenantDb`. `opts.copy = 'reporting'` gives a handle that reads on the
 * reporting copy (role `client`, when usable) and never writes. `bare`: the caller named no role,
 * so `role` is that of the process, and a transaction inside `withTickReach` opens by the reach.
 */
export function tenantDbFor(
  tenantId: string,
  role: DbRole,
  env?: Env,
  opts?: TenantDbOptions,
  bare = false,
): TenantDb {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) {
    throw new TypeError('getTenantDb: the tenant id must be a UUID');
  }
  assertNotDispatch(role, 'getTenantDb');
  const copy = copyOf(opts);
  const context: TenantContext = { role, env, ...(copy ? { copy } : {}) };
  if (bare) context.bare = true;
  const db: TenantDb = {
    tenantId,
    ...(copy ? { copy } : {}),
    read<T>(fn: (tx: TenantReadTx) => Promise<T>): Promise<T> {
      return inTenantTransaction(tenantId, context, 'read only', fn);
    },
  };
  contexts.set(db, context);
  return db;
}

/**
 * The one writable tenant transaction. Internal to this package and not exported from its entry
 * points: only `commitChange` (write-path.ts) calls it.
 */
export async function runWriteTransaction<T>(
  db: TenantDb,
  fn: (tx: TenantWriteTx) => Promise<T>,
): Promise<T> {
  const context = contexts.get(db);
  if (!context) throw new TypeError('commitChange: the database handle is not from getTenantDb');
  // A reporting handle never writes: refused before any lookup or statement.
  if (context.copy) throw new TypeError('the reporting copy is read-only');
  return inTenantTransaction(db.tenantId, context, 'read write', fn);
}

/**
 * The only way to tenant data: routes by `tenants.database_id`, cached. With
 * `{ copy: 'reporting' }` the reads of role `client` may run on the database's reporting copy.
 * Without a role a transaction runs as the role of the process, and inside `withTickReach` as the
 * one its database is reached by.
 */
export function getTenantDb(tenantId: string, role?: DbRole, opts?: TenantDbOptions): TenantDb {
  return tenantDbFor(tenantId, role ?? currentDbRole(), undefined, opts, role === undefined);
}
