// getTenantDb: the only way to tenant data (docs/contracts/tenancy.md §4.1). One connection pool
// per database URL; the database of a tenant comes from `platform.tenants.database_id` through
// `tenant_runtime` and is cached for a short time. A transaction of an app role has a deadline
// (design part-02 2.10): 5 s in an API process, 30 s in a worker, none for the migrator. Every
// transaction reads the tenant's storage state in its prologue; a write of an app role first
// takes the tenant's shared records lock (design part-02 2.15). A transaction of the role `client`
// first takes a place of its tenant's cap on database work (tenant-work.ts, design part-06 2.9).
// A handle made with `{ copy: 'reporting' }` reads, as role `client`, on the reporting copy of the
// tenant's database when one is configured and usable (design part-32 2.13), with the same place of
// the cap and the same prologue; it never writes. Such a read that is cancelled by a recovery
// conflict on the copy, or loses its connection to it, runs once more on the database itself, under
// the place it already holds.
import { AsyncLocalStorage } from 'node:async_hooks';
import postgres from 'postgres';
import type {
  DbRole,
  RecordStorage,
  Row,
  TenantDb,
  TenantDbOptions,
  TenantReadTx,
  TenantStorage,
  TenantWriteTx,
} from './contract.ts';
import { TenantNotFoundError, TransactionTimeoutError } from './contract.ts';
import { assertNotDispatch, currentDbRole } from './db-role.ts';
import {
  commandEnv,
  type Env,
  loadReportingUrls,
  platformUrlOf,
  positiveIntegerOr,
  tenantUrlOf,
} from './env.ts';
import { platformApi } from './platform-api.ts';
import {
  dropReportingState,
  logReportingFallback,
  reportingRoute,
  reportingStatementTimeoutMs,
} from './reporting.ts';
import { type TenantWorkPlace, takeTenantWorkPlace } from './tenant-work.ts';

export type Sql = ReturnType<typeof postgres>;

const asJsonText = (x: unknown): string => (typeof x === 'string' ? x : JSON.stringify(x));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POOL_SIZE = 10;
const DATABASE_CACHE_MS = 60_000;
const DEFAULT_STATEMENT_TIMEOUT_MS = 10_000;
const DEFAULT_TRANSACTION_LIMIT_MS = 5_000;
/** `idle_in_transaction_session_timeout` is the limit plus this: the server's own backstop. */
const IDLE_BACKSTOP_MARGIN_MS = 2_000;
/**
 * The largest limit: with the margin it is the largest value PostgreSQL takes for a timeout and
 * the largest delay of a timer (2^31 - 1 ms; a larger delay would run the timer after 1 ms).
 */
const MAX_TRANSACTION_LIMIT_MS = 2_147_483_647 - IDLE_BACKSTOP_MARGIN_MS;

/** `TENANT_STATEMENT_TIMEOUT_MS` read at call time: a positive integer, else 10 s (F-10). */
function statementTimeoutMs(): number {
  return positiveIntegerOr(process.env.TENANT_STATEMENT_TIMEOUT_MS, DEFAULT_STATEMENT_TIMEOUT_MS);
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

const pools = new Map<string, Sql>();

/** The pool of one connection URL, created on first use; idle connections close themselves. */
function poolOfUrl(url: string): Sql {
  let sql = pools.get(url);
  if (!sql) {
    sql = postgres(url, {
      max: POOL_SIZE,
      idle_timeout: 20,
      onnotice: () => {},
      // Parameters are sent as they are: a string for a json parameter is the JSON text.
      types: {
        json: { to: 114, from: [114, 3802], serialize: asJsonText, parse: JSON.parse },
        jsonb: { to: 3802, from: [], serialize: asJsonText, parse: JSON.parse },
      },
    });
    pools.set(url, sql);
  }
  return sql;
}

/** The URLs whose pools serve a reporting copy, for `endReportingPools`. */
const reportingUrls = new Set<string>();

/** The pool of a reporting copy's URL: `poolOfUrl`, remembered as a reporting pool. */
function reportingPoolOfUrl(url: string): Sql {
  reportingUrls.add(url);
  return poolOfUrl(url);
}

/**
 * The pool of the reporting copy of one tenant database id; internal (the test seam). Only the
 * variable of that id is read.
 */
export function reportingPool(databaseId: string, env?: Env): Sql {
  const url = loadReportingUrls(env ?? process.env)[databaseId.toLowerCase()];
  if (!url) throw new Error(`no reporting copy of tenant database "${databaseId}" is configured`);
  return reportingPoolOfUrl(url);
}

/** Ends every pool opened for a reporting URL; a later read opens a new one. Internal (tests). */
export async function endReportingPools(): Promise<void> {
  const urls = [...reportingUrls];
  reportingUrls.clear();
  await Promise.all(
    urls.map((url) => {
      const sql = pools.get(url);
      pools.delete(url);
      return sql?.end({ timeout: 5 });
    }),
  );
}

/**
 * One fixed statement of reporting.ts, outside any transaction and with no tenant set: on the
 * `erp_client` pool of the database `databaseId` itself, or with `copyUrl` on the pool of that
 * reporting copy. Internal to this package.
 */
export async function reportingStatement(
  databaseId: string,
  env: Env | undefined,
  copyUrl: string | null,
  text: string,
  params: readonly unknown[] = [],
): Promise<Row[]> {
  const sql =
    copyUrl === null ? tenantPool(databaseId, 'client', env) : reportingPoolOfUrl(copyUrl);
  const rows = await sql.unsafe(text, params as never[]);
  return rows.map((row) => ({ ...row }));
}

/** The connection URL of one tenant database id and role. */
function tenantUrl(databaseId: string, role: DbRole, env?: Env): string {
  const url = tenantUrlOf(role, databaseId, commandEnv(undefined, env));
  if (!url) throw new Error(`no tenant database "${databaseId}" is configured`);
  return url;
}

/** The pool for one tenant database id and role; internal (also used by the test seam). */
export function tenantPool(databaseId: string, role: DbRole, env?: Env): Sql {
  return poolOfUrl(tenantUrl(databaseId, role, env));
}

const databaseKeys = new Map<string, string>();

/**
 * The name of the database a URL reaches, the same for every role: host, port and database name,
 * never the user or the password. Keys what is kept per database (the flag of logs.ts).
 */
function databaseKeyOf(url: string): string {
  let key = databaseKeys.get(url);
  if (key === undefined) {
    let parsed: URL | undefined;
    try {
      parsed = new URL(url);
    } catch {
      // A URL the WHATWG parser refuses (`postgres://user@/db?host=/socket`): the URL without
      // its user and password.
    }
    key = parsed
      ? `${parsed.host}${parsed.pathname}`
      : url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^@/]*@/i, '$1');
    databaseKeys.set(url, key);
  }
  return key;
}

const databaseIds = new Map<string, { databaseId: string; at: number }>();

/**
 * The `database_id` of a tenant, read from the live platform database and cached for a short
 * time. Internal to this package (also used by snapshot.ts).
 */
export async function databaseIdOf(tenantId: string, role: DbRole, env?: Env): Promise<string> {
  const platformUrl = platformUrlOf(role, commandEnv(undefined, env));
  const key = `${platformUrl}|${tenantId}`;
  const cached = databaseIds.get(key);
  if (cached && Date.now() - cached.at < DATABASE_CACHE_MS) return cached.databaseId;
  const runtime = await platformApi(role, env).tenant_runtime(tenantId);
  if (!runtime) throw new TenantNotFoundError(tenantId);
  databaseIds.set(key, { databaseId: runtime.databaseId, at: Date.now() });
  return runtime.databaseId;
}

/**
 * The admin role's pool of one tenant's database, found by the tenant's `database_id`. Internal
 * to this package (restore.ts): the database id and URL never leave it.
 */
export async function tenantAdminPool(tenantId: string): Promise<Sql> {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) {
    throw new TypeError('tenantAdminPool: the tenant id must be a UUID');
  }
  return tenantPool(await databaseIdOf(tenantId, 'admin', undefined), 'admin');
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
}

/** Where one transaction runs, chosen before it begins. */
interface TxRoute {
  /** The tenant's database id. */
  databaseId: string;
  sql: Sql;
  /**
   * What `transactionDatabaseKey` gives: `databaseKeyOf` the URL of the database itself, and for a
   * run on the reporting copy `copyKeyOf` its URL, which is never the key of a database itself.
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
const copyKeyOf = (url: string): string => `reporting copy of ${databaseKeyOf(url)}`;

/** The route to the tenant's database itself, by its `database_id`. */
async function mainRouteOf(tenantId: string, { role, env, copy }: TenantContext): Promise<TxRoute> {
  const databaseId = await databaseIdOf(tenantId, role, env);
  const url = tenantUrl(databaseId, role, env);
  const route: TxRoute = {
    databaseId,
    sql: poolOfUrl(url),
    databaseKey: databaseKeyOf(url),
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
 * holds no place of the tenant's cap: this runs before `inTenantTransaction` takes one.
 */
async function copyRouteOf(
  tenantId: string,
  { role, env, copy }: TenantContext,
): Promise<TxRoute | null> {
  if (copy !== 'reporting' || role !== 'client') return null;
  const databaseId = await databaseIdOf(tenantId, role, env);
  const { state, url } = await reportingRoute(databaseId, env);
  if (state.usable && url !== null) {
    return {
      databaseId,
      sql: reportingPoolOfUrl(url),
      databaseKey: copyKeyOf(url),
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

/**
 * One transaction of the tenant, `read only` or `read write`, with `app.tenant_id` set. A read of a
 * reporting handle chooses its pool first (`copyRouteOf`), then goes the way of every transaction:
 * the place of the tenant's cap, the deadline, the prologue. When it ran on the copy and was
 * cancelled by a recovery conflict or lost its connection (then the copy's kept state is dropped
 * and `reporting.fallback` with reason `error` is written), it runs once more on the database
 * itself, under the place the first run took: at most one rerun, and never of a run on the database
 * itself. A place the cap refuses (`TenantBusyError`) is no failure of the copy: it is passed on.
 */
async function inTenantTransaction<T>(
  tenantId: string,
  context: TenantContext,
  mode: 'read only' | 'read write',
  fn: (tx: TenantWriteTx) => Promise<T>,
): Promise<T> {
  const copyRoute = context.copy ? await copyRouteOf(tenantId, context) : null;
  // A transaction opened inside a running one of the same tenant that has not ended runs under
  // the place that one holds (so nesting cannot block itself); any other transaction of the role
  // `client` takes its own place of its own tenant, and gives it back exactly once when it ends.
  // The migrator and the admin role are never counted.
  const outer = storageScopes().getStore();
  let place: TenantWorkPlace | null = null;
  let inherited: StorageScope | null = null;
  // Before each run: one place for the call, however often it runs. A rerun takes one only when
  // the transaction whose place the first run was under has ended meanwhile.
  const settlePlace = async (): Promise<void> => {
    if (place) return;
    const holder = outer?.placeHolder;
    inherited =
      outer?.tenantId === tenantId && !outer.ended && holder && !holder.ended ? holder : null;
    if (inherited === null && context.role === 'client') {
      place = await takeTenantWorkPlace(tenantId);
    }
  };
  const run = async (route: TxRoute | null): Promise<T> => {
    // The scope `fn` and what it starts see; ended with the transaction, so each run has its own.
    const scope: StorageScope = {
      storage: null,
      ended: false,
      tenantId,
      databaseKey: '',
      placeHolder: inherited,
    };
    if (place) scope.placeHolder = scope;
    try {
      return await runTenantTransaction(tenantId, context, mode, fn, scope, route);
    } finally {
      scope.ended = true;
    }
  };
  await settlePlace();
  try {
    if (copyRoute) {
      try {
        return await run(copyRoute);
      } catch (failure) {
        const cause = rerunCause(failure);
        if (cause === null) throw failure;
        if (cause === 'connection') {
          dropReportingState(copyRoute.databaseId);
          logReportingFallback(copyRoute.databaseId, 'error');
        }
      }
      await settlePlace();
    }
    return await run(null);
  } finally {
    (place as TenantWorkPlace | null)?.release();
  }
}

/**
 * The transaction of `inTenantTransaction`, run in `scope` once its place is settled: on `given`
 * (the reporting copy), else on the tenant's database itself. With a
 * limit, its deadline starts once it holds its connection (after `begin`, so not while it waits
 * for the pool). When the deadline passes, the statements it is running are cancelled, every
 * later `tx.query` rejects with `TransactionTimeoutError`, and so does the call once the
 * transaction is rolled back; the settings end with it, so the connection goes back to the pool
 * without a tenant and with the server's settings.
 */
async function runTenantTransaction<T>(
  tenantId: string,
  context: TenantContext,
  mode: 'read only' | 'read write',
  fn: (tx: TenantWriteTx) => Promise<T>,
  scope: StorageScope,
  given: TxRoute | null,
): Promise<T> {
  const { role } = context;
  const route = given ?? (await mainRouteOf(tenantId, context));
  const { sql, databaseKey } = route;
  const limitMs = transactionLimitMs(role);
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
  // Set by the transaction's callback: stops its deadline once `sql.begin` has settled.
  let disarm = (): void => {};
  // Known once the tenant's database is: set before `fn` and what it starts can see the scope.
  scope.databaseKey = databaseKey;
  let result: T;
  try {
    result = (await sql.begin(mode, (tx) => {
      const started = performance.now();
      const beganAt = new Date();
      ended.startedAt = started;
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
          let rows: Awaited<typeof pending>;
          try {
            rows = await pending;
          } catch (failure) {
            running.delete(pending);
            throw isEnded() ? expire() : failure;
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
            const statementMs = route.statementMs;
            params.push(`${limitMs > 0 ? Math.min(statementMs, limitMs) : statementMs}ms`);
            settings.push(`set_config('statement_timeout', $${params.length}, true)`);
            if (limitMs > 0) {
              params.push(`${limitMs + IDLE_BACKSTOP_MARGIN_MS}ms`);
              settings.push(
                `set_config('idle_in_transaction_session_timeout', $${params.length}, true)`,
              );
            }
          }
          const locks = role !== 'migrator' && mode === 'read write';
          let stateRow: Row | undefined;
          if (locks) {
            // A write of an app role takes the tenant's shared records lock in its second
            // statement and reads the storage state in a third: a statement's snapshot is taken
            // before it waits for the lock, so only a later one sees a state committed meanwhile.
            // Its limits are set with the tenant, in the first statement: the server arms the
            // statement timeout when a statement starts, so a timeout set beside the lock would
            // leave the wait for the lock without the server's backstop.
            const setTenant = `set_config('app.tenant_id', $${params.length + 1}, true)`;
            await query(`select ${[setTenant, ...settings].join(', ')}`, [...params, tenantId]);
            await query(`select ${sharedRecordsLock(1)}`, [tenantId]);
            [stateRow] = await query(`select ${STORAGE_COLUMNS}`);
          } else {
            // Every other transaction reads the state in its second statement, after the tenant
            // is set, beside its limits.
            await query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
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
    if (ended.timedOut) {
      log('tx.timeout');
      throw ended.timedOut;
    }
    log('tx.slow');
    throw failure;
  }
  scope.ended = true;
  log('tx.slow');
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
 * application code uses `getTenantDb`. `opts.copy = 'reporting'` gives a handle that reads on
 * the reporting copy (role `client`, when usable) and never writes.
 */
export function tenantDbFor(
  tenantId: string,
  role: DbRole,
  env?: Env,
  opts?: TenantDbOptions,
): TenantDb {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) {
    throw new TypeError('getTenantDb: the tenant id must be a UUID');
  }
  assertNotDispatch(role, 'getTenantDb');
  const copy = copyOf(opts);
  const context: TenantContext = copy ? { role, env, copy } : { role, env };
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
 */
export function getTenantDb(tenantId: string, role?: DbRole, opts?: TenantDbOptions): TenantDb {
  return tenantDbFor(tenantId, role ?? currentDbRole(), undefined, opts);
}

/**
 * Deletes every row of one tenant in its database: `tenant_fn.purge_tenant` on the admin role,
 * which only the staff API's tenant deletion calls. Nothing is written to the audit log or the
 * outbox, since those rows go too.
 */
export async function purgeTenantData(tenantId: string): Promise<void> {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) {
    throw new TypeError('purgeTenantData: the tenant id must be a UUID');
  }
  const databaseId = await databaseIdOf(tenantId, 'admin', undefined);
  await tenantPool(databaseId, 'admin').unsafe('select tenant_fn.purge_tenant($1::uuid)', [
    tenantId,
  ]);
}
