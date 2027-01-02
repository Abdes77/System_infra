// @erp/db/testing: what tests may use to reach the local databases (docs/contracts/tenancy.md
// §9). Nothing outside tests imports this file.
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { channel, subscribe, unsubscribe } from 'node:diagnostics_channel';
import { readdirSync, readFileSync } from 'node:fs';
import type { Socket } from 'node:net';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConstructionPlans } from 'pg-boss';
import postgres from 'postgres';
import type {
  DbRole,
  DbTarget,
  Row,
  SqlRunner,
  TenantDatabase,
  TenantDbOptions,
  TestTenant,
  TestTenantOptions,
} from './contract.ts';
import { currentDbRole } from './db-role.ts';
import { commandEnv, type Env, loadDbEnv, localDbEnv } from './env.ts';
import { newId } from './id.ts';
import { JSON_TYPES } from './json-types.ts';
import { LOCAL_SUPERUSER } from './local-superuser.ts';
import { forceLogFlag, type LogFlag, setLogFlagClock } from './logs.ts';
import { flipToOps, giveBack, type ReachState, reachGate, reachState } from './ops-reach.ts';
import { openQueue, type Queue, type QueueOverrides } from './queue.ts';
import { configuredDomains } from './resolve-tenant.ts';
import {
  endReportingPools,
  openTenantPool,
  reportingPool,
  tenantPool,
  tenantStatement,
} from './tenant-db.ts';

/** Sets the limit of a shared wait on the lock of staff changes in ms (`null`: 3000). */
export { setStaffChangeWaitForTests } from './platform-api.ts';
export { setReportingProbeForTests } from './reporting.ts';
/** Sets the wait for a tenant's place in ms (`null`: 2000), so a test does not wait 2 seconds. */
export { setTenantWorkWaitMs } from './tenant-work.ts';
export type { TestTenant };
export { endReportingPools };

/**
 * The connection URL of one role to one target, from `env` (default: the environment of the run;
 * `localDbEnv('moved')` reaches the databases of the `moved` target).
 */
function urlOf(role: DbRole, target: DbTarget, env?: Env): string {
  // erp_dispatch has no platform URL and nothing to reach there (tenancy.md §1.8).
  if (role === 'dispatch' && target === 'platform') {
    throw new TypeError('withConn: the role "dispatch" has no platform connection');
  }
  const { platformUrl, tenantUrls } = loadDbEnv(role, commandEnv(undefined, env));
  if (target === 'platform') return platformUrl;
  const id = target === 'tenant' ? 'main' : target.slice('tenant:'.length).toLowerCase();
  const url = tenantUrls[id];
  if (!url) throw new Error(`no tenant database "${id}" is configured`);
  return url;
}

/** A fresh tenant id with no platform row behind it: enough for SQL-level tests. */
export function newTenantId(): string {
  return randomUUID();
}

/** One connection to `url`, for a caller that sends its statements one after another. */
function openConn(url: string) {
  const sql = postgres(url, {
    max: 1,
    max_lifetime: null,
    onnotice: () => {},
    types: JSON_TYPES,
  });
  const conn: SqlRunner = {
    async query<R extends Row = Row>(text: string, params: readonly unknown[] = []) {
      const rows = await sql.unsafe(text, params as never[]);
      return rows.map((row) => ({ ...row })) as unknown as R[];
    },
  };
  return { conn, end: () => sql.end({ timeout: 5 }) };
}

/**
 * Runs `fn` on one dedicated connection as the given role. Statements are sent as they are,
 * with no implicit transaction; the connection is closed afterwards, which rolls back
 * whatever was left open (in K1 it is made as good as new instead, `onKeptConn`). `env` names the
 * databases (default: the environment of the run).
 */
export async function withConn<T>(
  role: DbRole,
  target: DbTarget,
  fn: (conn: SqlRunner) => Promise<T>,
  env?: Env,
): Promise<T> {
  const url = urlOf(role, target, env);
  if (handsOn(url)) return onKeptConn(url, false, fn);
  const { conn, end } = openConn(url);
  try {
    return await fn(conn);
  } finally {
    await end();
  }
}

/** How long a test waits for a lock of the tests: under the 120 s its hook has. */
const LOCK_WAIT_MS = 100_000;
const LOCK_POLL_MS = 50;

/**
 * Takes the session advisory lock `key` (int8) on `conn`; fails when another session keeps it
 * longer than `waitMs`. It asks again and again: a session that waits inside `pg_advisory_lock`
 * keeps its snapshot, and every `create index concurrently` in the database waits for that.
 */
export async function waitForLock(
  conn: SqlRunner,
  key: string,
  waitMs = LOCK_WAIT_MS,
): Promise<void> {
  const until = performance.now() + waitMs;
  for (;;) {
    const [row] = await conn.query<{ taken: boolean }>(
      'select pg_try_advisory_lock($1::int8) as taken',
      [key],
    );
    if (row?.taken) return;
    if (performance.now() > until) {
      const holders = await conn.query<{ pid: number }>(
        `select pid from pg_locks
          where locktype = 'advisory' and granted and objsubid = 1
            and database = (select oid from pg_database where datname = current_database())
            and ((classid::int8 << 32) | objid::int8) = $1::int8`,
        [key],
      );
      throw new Error(
        `test lock ${key}: not free after ${waitMs} ms, held by process ${holders.map((h) => h.pid).join(', ')}`,
      );
    }
    await new Promise<void>((resolve) => {
      startTimer(resolve, LOCK_POLL_MS);
    });
  }
}

const lost = (key: string) =>
  new Error(`test lock ${key}: lost before its release, another file may have held it meanwhile`);

/**
 * Takes the lock `key` for a whole test file, on a migrator connection of its own in the platform
 * database, and answers the release. `clean` runs on that connection right after the lock is taken
 * and right before it is given back. Whatever fails, the wait included, ends the connection and with
 * it the lock; so does the death of the process. A lock lost on the way (its connection broke, and
 * the next statement opened another) fails the release: by then the lock may be another file's, so
 * `clean` does not run a second time.
 *
 * The release belongs in a `finally` after the file's cleanup: an after hook that fails keeps the
 * hooks that would run after it from running, and a reused worker would keep the lock.
 *
 *     let release: (() => Promise<void>) | undefined;
 *     beforeAll(async () => {
 *       release = await holdLock(KEY);
 *     }, 120_000);
 *     afterAll(async () => {
 *       try {
 *         await cleanUp();
 *       } finally {
 *         await release?.();
 *       }
 *     });
 */
export async function holdLock(
  key: string,
  clean: (conn: SqlRunner) => Promise<unknown> = async () => {},
  waitMs = LOCK_WAIT_MS,
): Promise<() => Promise<void>> {
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let ended!: Promise<void>;
  await new Promise<void>((ready, failed) => {
    ended = withConn('migrator', 'platform', async (conn) => {
      // With the wait still under the hook's 120 s: past those nobody would release the lock.
      await conn.query(`set statement_timeout = '15s'`);
      await waitForLock(conn, key, waitMs);
      const unlock = async () => {
        const [row] = await conn.query<{ freed: boolean }>(
          'select pg_advisory_unlock($1::int8) as freed',
          [key],
        );
        return row?.freed === true;
      };
      try {
        await clean(conn);
        ready();
        await finished;
        const [held] = await conn.query(
          `select from pg_locks
            where locktype = 'advisory' and granted and objsubid = 1 and pid = pg_backend_pid()
              and ((classid::int8 << 32) | objid::int8) = $1::int8`,
          [key],
        );
        if (!held) throw lost(key);
        await clean(conn);
      } catch (error) {
        // What failed is what the caller hears of, not that the lock was gone with it.
        await unlock().catch(() => {});
        throw error;
      }
      if (!(await unlock())) throw lost(key);
    });
    ended.catch(failed);
  });
  return () => {
    finish();
    return ended;
  };
}

/** How long a kept connection waits for its next use before it is closed, in ms. */
const KEEP_MS = 200;
/** The databases of a run; a scratch copy a test drops never has a connection waiting on it. */
const RUN_DATABASE = /^erp_test(?:_platform|_tenant(?:_b)?)?$/;
// Taken when the module loads: a test's fake timers neither hold nor count these.
const { setTimeout: startTimer, clearTimeout: stopTimer } = globalThis;

type Kept = ReturnType<typeof openConn> & { idle?: ReturnType<typeof setTimeout> };
/**
 * The connections that wait for their next use, by their URL (so by role and database); those on which
 * a tenant was once set under `SEEN` and the URL. PostgreSQL never forgets such a setting: put back, it is
 * empty and no longer missing, and a rule can treat the two differently. Only a caller that sets the
 * tenant itself before it reads may have one of those.
 */
const kept = new Map<string, Kept[]>();
const SEEN = 'tenant once set: ';

function takeKept(key: string): Kept | undefined {
  const waiting = kept.get(key)?.pop();
  stopTimer(waiting?.idle);
  return waiting;
}

/** Keeps `mine` for the next use, for `ms` at most; closes it when `most` wait under `key` already. */
async function keep(key: string, mine: Kept, most: number, ms: number): Promise<void> {
  const waiting = kept.get(key) ?? [];
  if (waiting.length >= most) return mine.end();
  kept.set(key, [...waiting, mine]);
  mine.idle = startTimer(() => {
    kept.set(
      key,
      (kept.get(key) ?? []).filter((other) => other !== mine),
    );
    void mine.end();
  }, ms);
  mine.idle.unref();
}

/**
 * Whether `withConn` hands its connection on to the next caller: off, but for K1
 * (tools/kpi/k1.vitest.config.ts). Its cases opened 13,000 connections, and each starts a server
 * process that checks a password and reads the catalog anew, longer than most of what is asked on it.
 */
const handsOn = (url: string): boolean =>
  process.env.ERP_TEST_KEEP_CONNS === '1' && K1_DATABASE.test(new URL(url).pathname.slice(1));
/** The databases of K1: those of a run, and the copy of its self-test, dropped after the last process. */
export const K1_DATABASE = /^erp_(?:test(?:_platform|_tenant(?:_b)?)?|k1_scratch)$/;

/**
 * `withConn` on a connection an earlier call may have used. Between two calls it is made as good as
 * new: what was left open is rolled back, and `discard all` drops the role, the settings, the
 * session's locks, its prepared statements and its temporary tables; the counts of what it read and
 * wrote go to the server's. What cannot be undone is a tenant that was once set (`SEEN`): such a
 * connection goes on only to a caller that `setsTenant`. It is closed instead when the call failed, or
 * ended while a statement of its own still ran, or when nobody could take it (`cleaned`).
 */
async function onKeptConn<T>(
  url: string,
  setsTenant: boolean,
  fn: (conn: SqlRunner) => Promise<T>,
): Promise<T> {
  const mine = (setsTenant ? takeKept(SEEN + url) : takeKept(url)) ?? openConn(url);
  let running = 0;
  let over = false;
  const conn: SqlRunner = {
    async query<R extends Row = Row>(text: string, params: readonly unknown[] = []) {
      if (over) throw new Error('withConn: the connection was used after its call had ended');
      running += 1;
      try {
        return await mine.conn.query<R>(text, params);
      } finally {
        running -= 1;
      }
    },
  };
  /** Where the connection waits next; null: it is closed. */
  let next: string | null = null;
  try {
    const result = await fn(conn);
    over = true;
    if (running === 0) next = await cleaned(mine, url).catch(() => null);
    return result;
  } finally {
    over = true;
    await (next === null ? mine.end() : keep(next, mine, 3, 2_000));
  }
}

/** The roles of the callers that set the tenant themselves (`withTenantConn`, `withKeptConn`). */
const SET_TENANT_ROLES = /^erp_(?:migrator|admin)$/;

/**
 * Takes from a connection what a call left on it; the key of `kept` it belongs under then, null when
 * it is to be closed: once `erp.document_write` was set on it, or a tenant for a role no caller of
 * `SEEN` has. Both settings the migrations know are asked here; a third one belongs here too.
 */
async function cleaned({ conn }: Kept, url: string): Promise<string | null> {
  await conn.query('rollback');
  const [row] = await conn.query<{ no_tenant: boolean; no_write: boolean; role: string }>(
    `select pg_stat_force_next_flush(), session_user as role,
            current_setting('app.tenant_id', true) is null as no_tenant,
            current_setting('erp.document_write', true) is null as no_write`,
  );
  if (!row?.no_write || !(row.no_tenant || SET_TENANT_ROLES.test(row.role))) return null;
  await conn.query('discard all');
  return row.no_tenant ? url : SEEN + url;
}

/**
 * `withConn` for a transaction of one tenant: sets `app.tenant_id` first, commits when `fn` is done.
 * In K1 it may run on a connection that worked for another tenant before (`onKeptConn`).
 */
export async function withTenantConn<T>(
  role: DbRole,
  target: DbTarget,
  tenantId: string,
  fn: (conn: SqlRunner) => Promise<T>,
): Promise<T> {
  const url = urlOf(role, target);
  const inTenant = async (c: SqlRunner): Promise<T> => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const result = await fn(c);
    await c.query('commit');
    return result;
  };
  return handsOn(url) ? onKeptConn(url, true, inTenant) : withConn(role, target, inTenant);
}

/**
 * `withConn` for the helpers of this file, which run once or more for nearly every tenant of a
 * run: the connection is kept for the next helper instead of opened again (a server process that
 * starts, authenticates and loads the catalog entries of the same tables, for one or two short
 * statements). Two helpers at once have a connection each, one of them is kept. `fn` ends every
 * transaction it begins and sets the tenant itself wherever it needs one: the last use may have
 * left `app.tenant_id` empty. No test statement runs here, so a test's own `withConn` stays a
 * fresh session (in K1 one as good as new). When `fn` fails the connection is closed, as `withConn` does.
 */
async function withKeptConn<T>(
  role: DbRole,
  target: DbTarget,
  fn: (conn: SqlRunner) => Promise<T>,
): Promise<T> {
  const url = urlOf(role, target);
  if (handsOn(url)) return onKeptConn(url, true, fn);
  if (!RUN_DATABASE.test(new URL(url).pathname.slice(1))) return withConn(role, target, fn);
  const mine = takeKept(SEEN + url) ?? openConn(url);
  let result: T;
  try {
    result = await fn(mine.conn);
  } catch (error) {
    await mine.end();
    throw error;
  }
  await keep(SEEN + url, mine, 1, KEEP_MS);
  return result;
}

/**
 * Switches `feature` on for one tenant by `platform.tenant_overrides.features`, as the migrator
 * (the key is inserted into `platform.features` first when no migration filled it). A key that is
 * already `true` is left as it is, so a repeated call writes nothing. For helpers of other
 * packages' tests (`seedPortalUser` of `@erp/server/testing`): no source of `packages/server/src`
 * writes the overrides (TSET attack 3).
 */
export async function grantTenantFeature(tenantId: string, feature: string): Promise<void> {
  await withKeptConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      feature,
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || $2::jsonb
         where (platform.tenant_overrides.features ->> $3) is distinct from 'true'`,
      [tenantId, JSON.stringify({ [feature]: true }), feature],
    );
  });
}

/**
 * Test seam: the environment that points the connection URL `role` (default: the process role)
 * uses for `target` elsewhere: at `to.url`, or at the database `to.database` of the same server
 * with the same credentials. It names the role-prefixed variable, which wins over the plain one;
 * a test hands each entry to `vi.stubEnv`, so no test outside this package names the variables
 * (`pnpm check:db-access`). Each URL gets its own pool, so the pools of the run stay as they are.
 */
export function dbUrlEnv(
  target: DbTarget,
  to: { url: string } | { database: string },
  role: DbRole = currentDbRole(),
): Record<string, string> {
  if (role === 'dispatch') throw new TypeError('dbUrlEnv: the role "dispatch" has no own names');
  const prefix = role.toUpperCase();
  let url: string;
  if ('url' in to) url = to.url;
  else {
    const u = new URL(urlOf(role, target));
    u.pathname = `/${to.database}`;
    url = u.toString();
  }
  const name =
    target === 'platform'
      ? `${prefix}_PLATFORM_DATABASE_URL`
      : target === 'tenant'
        ? `${prefix}_TENANT_DATABASE_URL`
        : `${prefix}_TENANT_DATABASE_URL_${target.slice('tenant:'.length).toUpperCase()}`;
  return { [name]: url };
}

/** The tenant databases of this run: `main` alone, or `main` and `b` under `pnpm test:split`. */
export function tenantDatabases(): TenantDatabase[] {
  const { tenantUrls } = loadDbEnv('migrator', commandEnv(undefined));
  return Object.entries(tenantUrls).map(([id, url]) => ({
    id,
    target: id === 'main' ? 'tenant' : (`tenant:${id}` as const),
    name: new URL(url).pathname.replace(/^\//, ''),
  }));
}

/**
 * Deletes every row of one tenant in every tenant database (`tenant_fn.purge_tenant`), as the owner: the
 * staff side's role, whichever holds the rights there (ops-reach.ts), may empty only a tenant that a
 * deletion closed (docs/contracts/tenancy.md §2.5).
 */
export async function purgeTenant(tenantId: string): Promise<void> {
  for (const db of tenantDatabases()) {
    await withKeptConn('migrator', db.target, async (conn) => {
      await conn.query('select tenant_fn.purge_tenant($1::uuid)', [tenantId]);
    });
  }
}

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** How long a test waits for the open transactions of other files: some of them take half a minute. */
export const HORIZON_MS = 60_000;
/** The limit of a case or hook that waits for the horizon: that wait, and its own work. */
export const HORIZON_CASE_MS = 90_000;

/**
 * Resolves once the horizon of the change feed (the lowest writing transaction still running) is
 * above `txid`, so a poll of that tenant database returns what that transaction wrote. The horizon
 * is one for the whole PostgreSQL server: another test file's open transaction holds it back, also
 * from a database of its own, so a test waits here instead of asserting its first poll. Polls every 50 ms on one connection
 * of the migrator, outside any transaction; rejects after `timeoutMs`.
 */
export async function waitForHorizonPast(
  databaseId: string,
  txid: bigint | string,
  timeoutMs = HORIZON_MS,
): Promise<void> {
  const wanted = BigInt(txid);
  const db = tenantDatabases().find((d) => d.id === databaseId.toLowerCase());
  if (!db) throw new Error(`no tenant database "${databaseId}" is configured`);
  const deadline = Date.now() + timeoutMs;
  await withConn('migrator', db.target, async (conn) => {
    for (;;) {
      const [row] = await conn.query<{ horizon: string }>(
        'select pg_snapshot_xmin(pg_current_snapshot())::text as horizon',
      );
      const horizon = BigInt(String(row?.horizon));
      if (horizon > wanted) return;
      if (Date.now() >= deadline) {
        throw new Error(
          `waitForHorizonPast: the horizon of "${databaseId}" stayed at ${horizon}, not above ${wanted}, for ${timeoutMs} ms`,
        );
      }
      await pause(50);
    }
  });
}

/**
 * Calls `fn` every 50 ms until it answers a value other than `undefined`, `null` or `false`, and
 * resolves to that value; rejects after `timeoutMs`, or at once when `fn` throws.
 */
export async function pollUntil<T>(
  fn: () => Promise<T | undefined | null | false> | T | undefined | null | false,
  timeoutMs = 10_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value !== undefined && value !== null && value !== false) return value as T;
    if (Date.now() >= deadline) throw new Error(`pollUntil: nothing within ${timeoutMs} ms`);
    await pause(50);
  }
}

/** The plan `createTestTenant` uses when the test names none; created when missing. */
const TEST_PLAN = 'testing';

/**
 * The records layout of this test run: `legacy` when `RECORDS_TEST_LAYOUT=legacy`, else `split`
 * (docs/contracts/tenancy.md §9). The global setup gives the test databases the same default.
 */
export function testRecordLayout(): 'legacy' | 'split' {
  return process.env.RECORDS_TEST_LAYOUT === 'legacy' ? 'legacy' : 'split';
}

/**
 * The flag `logs` of the test databases in this run: `v2` when `LOGS_TEST_FLAG=v2` (`pnpm
 * test:logs-v2`), else `legacy`. The global setup gives the test databases the same flag.
 */
export function testLogFlag(): LogFlag {
  return process.env.LOGS_TEST_FLAG === 'v2' ? 'v2' : 'legacy';
}

/**
 * The per-process seam of the log tables (T11AS03): every `logTables` of this process answers
 * `flag` until `null` is given, without reading or changing any database's flag. A test file
 * that uses it gives `null` again in an `afterEach` or `afterAll` (files share their worker).
 */
export function useTestLogFlag(flag: LogFlag | null): void {
  forceLogFlag(flag);
}

export { setLogFlagClock };

/**
 * Writes the tenant's records state row (`testRecordLayout()`) as the migrator, by one statement
 * and not through `setRecordStorage`: that is a `commitChange`, whose audit row, outbox row and
 * job pointer would make every new test tenant start with a change that tests count. A database id
 * that has no tenant database in this run (a test that only needs the platform rows) gets no row.
 */
async function writeLayoutState(
  tenantId: string,
  target: DbTarget,
  databaseId: string,
): Promise<void> {
  if (!tenantDatabases().some((d) => d.id === databaseId)) return;
  await withKeptConn('migrator', target, async (conn) => {
    await conn.query('begin');
    try {
      await conn.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      await conn.query(
        `insert into tenant.storage_state (tenant_id, key, value, updated_at)
         values ($1::uuid, 'records', $2, now())
         on conflict (tenant_id, key) do update set value = excluded.value, updated_at = now()`,
        [tenantId, testRecordLayout()],
      );
      await conn.query('commit');
    } catch (error) {
      await conn.query('rollback');
      throw error;
    }
  });
}

/**
 * A tenant with its platform rows (`tenants`, `tenant_domains`) and its records state row (the
 * layout of the run, `testRecordLayout()`); no signup, no organization.
 */
export async function createTestTenant(opts: TestTenantOptions = {}): Promise<TestTenant> {
  const tenantId = newId();
  const databaseId = (opts.database ?? 'main').toLowerCase();
  const subdomain = opts.subdomain ?? `t${tenantId.replaceAll('-', '').slice(-14)}`;
  const planKey = opts.planKey ?? TEST_PLAN;
  const status = opts.status ?? 'active';
  // The workspace domain of the run: TENANT_DOMAIN, else APP_DOMAIN, else `erp.test`.
  const host = `${subdomain}.${configuredDomains().tenant || 'erp.test'}`;
  await withKeptConn('migrator', 'platform', async (conn) => {
    await conn.query('begin');
    try {
      // A further database id is registered with the region of `main`.
      await conn.query(
        `insert into platform.databases (id, region, note)
         select $1, region, 'created by createTestTenant' from platform.databases where id = 'main'
         on conflict (id) do nothing`,
        [databaseId],
      );
      if (!opts.planKey) {
        await conn.query(
          `insert into platform.plans (key, name) values ($1, 'Testing') on conflict (key) do nothing`,
          [TEST_PLAN],
        );
      }
      await conn.query(
        `insert into platform.tenants
           (id, name, subdomain, status, region, database_id, plan_key, created_at, closed_at)
         select $1::uuid, $2, $3, $4, d.region, d.id, $5, now(),
                case when $4 = 'closed' then now() end
           from platform.databases d where d.id = $6`,
        [tenantId, `Test ${subdomain}`, subdomain, status, planKey, databaseId],
      );
      await conn.query(
        `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
         values ($1, $2::uuid, 'subdomain', 'active', now())`,
        [host, tenantId],
      );
      await conn.query('commit');
    } catch (error) {
      await conn.query('rollback');
      throw error;
    }
  });
  const target: DbTarget = databaseId === 'main' ? 'tenant' : `tenant:${databaseId}`;
  await writeLayoutState(tenantId, target, databaseId);
  return { tenantId, subdomain, host, databaseId, target };
}

/**
 * Test seam: runs one statement on a connection taken from the pool `getTenantDb` uses for
 * that tenant database and role, outside any transaction and without setting a tenant. With
 * `{ copy: 'reporting' }` the connection comes from the pool of that database's reporting copy.
 */
export async function poolProbe<R extends Row = Row>(
  databaseId: string,
  text: string,
  role?: DbRole,
  opts?: TenantDbOptions,
): Promise<R[]> {
  // The same default as `getTenantDb`: the process role.
  const as = role ?? currentDbRole();
  const rows =
    opts?.copy === 'reporting'
      ? await (await reportingPool(databaseId)).unsafe(text)
      : await tenantStatement(
          await openTenantPool(databaseId, as),
          databaseId,
          as,
          undefined,
          text,
        );
  return rows.map((row) => ({ ...row })) as unknown as R[];
}

/** The client sockets this process opened since this module was loaded, while they are open. */
const openSockets = new Set<Socket>();
const noteSocket = (message: unknown): void => {
  const { socket } = message as { socket: Socket };
  openSockets.add(socket);
  socket.once('close', () => openSockets.delete(socket));
};
subscribe('net.client.socket', noteSocket);

/**
 * The storages of `AsyncLocalStorage` that came into use since this module was loaded. Node 22 keeps
 * a list of every storage in use, `_enable` adds to it at a storage's first `run`, and each promise
 * the process makes walks the whole list. A Node without `_enable` has no such list.
 */
const usedStorages = new Set<AsyncLocalStorage<unknown>>();
const storages = AsyncLocalStorage.prototype as unknown as {
  enabled?: boolean;
  _enable?: () => void;
};
const { _enable: enableStorage } = storages;
const noteStorage = function (this: typeof storages & AsyncLocalStorage<unknown>): void {
  if (!this.enabled) usedStorages.add(this);
  enableStorage?.call(this);
};
if (enableStorage) storages._enable = noteStorage;

/** Node's channel of the requests its HTTP servers take; it keeps its listeners in a list. */
const REQUESTS = 'http.server.request.start';
type ChannelListener = Parameters<typeof unsubscribe>[1];

/**
 * Closes every connection to PostgreSQL opened since this module was loaded, whichever pool holds
 * it. For the last hook of a test file that ends with `vi.resetModules()` (vitest.config.ts): the
 * pools go with their modules, and their idle connections would stay for the 20 seconds of the
 * pools' own timeout, beside those of the next files, until the server refuses more. The storages
 * the file's modules used are switched off too: left on, those of every file before made each
 * promise of the worker slower (41 % of its time after about 200 files) and kept their modules in
 * memory. One that is used again switches itself on. The listeners on Node's channel of requests go
 * too: `auth/after-answer.ts` of `@erp/server` adds one each time it loads, never to take it back.
 */
export async function closeConnections(): Promise<void> {
  unsubscribe('net.client.socket', noteSocket);
  if (storages._enable === noteStorage) storages._enable = enableStorage;
  for (const storage of usedStorages) storage.disable();
  usedStorages.clear();
  const requests = channel(REQUESTS) as unknown as { _subscribers?: ChannelListener[] };
  for (const listener of [...(requests._subscribers ?? [])]) unsubscribe(REQUESTS, listener);
  const ports = new Set(
    Object.entries(process.env)
      .filter(([name, value]) => name.includes('DATABASE_URL') && value)
      .map(([, value]) => Number(new URL(value as string).port || 5432)),
  );
  await Promise.all(
    [...openSockets]
      .filter((socket) => socket.remotePort !== undefined && ports.has(socket.remotePort))
      .map(
        (socket) =>
          new Promise<void>((resolve) => {
            socket.once('close', () => resolve());
            socket.destroy();
          }),
      ),
  );
}

/**
 * Puts `process.env` back to `before`, a copy a test file took before it changed anything: a
 * variable added since is removed, one changed or removed since has its old value again. For the
 * top-level `afterAll` of a file that shares its worker with other files (vitest.config.ts).
 */
export function restoreProcessEnv(before: Readonly<NodeJS.ProcessEnv>): void {
  for (const name of Object.keys(process.env)) {
    if (!Object.hasOwn(before, name)) delete process.env[name];
  }
  for (const [name, value] of Object.entries(before)) {
    if (value !== undefined && process.env[name] !== value) process.env[name] = value;
  }
}

/**
 * Test seam: closes the connections of the pool `getTenantDb` uses for that tenant database and
 * role, each once its queries have finished; the next query opens one again. For a test that
 * fills a whole pool on purpose to look at every connection (`poolProbe` ten times at once): left
 * idle they stay open for 20 seconds, beside the pools of every other test process.
 */
export async function closeTenantPool(databaseId: string, role?: DbRole): Promise<void> {
  await tenantPool(databaseId, role ?? currentDbRole()).close();
}

/**
 * The variable of a local stand-in for the reporting copy of `databaseId` (design part-32 2.15):
 * `REPORTING_TENANT_DATABASE_URL` (`main`) or `REPORTING_TENANT_DATABASE_URL_<ID>`, set to the
 * run's `fromRole` URL of database `fromDatabaseId` with `application_name`, so a read shows which
 * pool ran it. Built at run time from the environment; nothing is connected.
 */
export function reportingStandInEnv(
  databaseId = 'main',
  applicationName = 'erp_reporting',
  fromDatabaseId = databaseId,
  fromRole: 'client' | 'admin' | 'ops' = 'client',
): Record<string, string> {
  const id = databaseId.toLowerCase();
  if (!/^[a-z0-9_]+$/.test(id)) {
    throw new TypeError('reportingStandInEnv: a database id is letters, digits and _');
  }
  const { tenantUrls } = loadDbEnv(fromRole, commandEnv(undefined));
  const from = tenantUrls[fromDatabaseId.toLowerCase()];
  if (!from) throw new Error(`no tenant database "${fromDatabaseId}" is configured`);
  const url = new URL(from);
  url.searchParams.set('application_name', applicationName);
  const name =
    id === 'main'
      ? 'REPORTING_TENANT_DATABASE_URL'
      : `REPORTING_TENANT_DATABASE_URL_${id.toUpperCase()}`;
  return { [name]: url.toString() };
}

export { LOCAL_SUPERUSER };

// ---------- the scratch template ----------

/** What the name of every scratch template starts with: `erp_tpl_<16 hex>`. */
export const SCRATCH_TEMPLATE_PREFIX = 'erp_tpl_';

const dbPackage = join(dirname(fileURLToPath(import.meta.url)), '..');
const templateNames = new Map<string, string>();

/** `file` and every file it imports by a relative path, directly or through one another. */
function withImports(file: string, found = new Set<string>()): Set<string> {
  if (found.has(file)) return found;
  found.add(file);
  for (const [, path] of readFileSync(file, 'utf8').matchAll(/\bfrom '(\.[^']+)'/g)) {
    withImports(join(dirname(file), path as string), found);
  }
  return found;
}

/**
 * The name of the scratch template of this checkout: `erp_tpl_` and 16 hex of a SHA-256 over the
 * files of `packages/db/migrations` (path and content, in path order), the migration runner and the
 * code that gives `erp_ops` its rights (`ops-reach.ts` with what it imports), so a changed migration
 * or right names a new template, the run's log flag (`testLogFlag()`, T11AS03),
 * which the template's `lifecycle.settings` holds, and the gate `OPS_REACH_GATE` (T12HS02b), which
 * decides whether the template is in state A or B. The global setup builds it (fully migrated, one
 * database for the platform and the tenant schemas, as `pnpm db:migrate` does when every URL
 * names one database).
 */
export function scratchTemplateName(): string {
  const gate = reachGate();
  const name = templateNames.get(gate) ?? scratchTemplateNameOf(dbPackage);
  templateNames.set(gate, name);
  return name;
}

/** `scratchTemplateName` of the package folder `root` (a test edits a copy); nothing is remembered. */
export function scratchTemplateNameOf(root: string): string {
  const hash = createHash('sha256');
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) files.push(full);
    }
  };
  walk(join(root, 'migrations'));
  files.push(
    ...new Set([
      join(root, 'src', 'migrate.ts'),
      ...withImports(join(root, 'src', 'ops-reach.ts')),
    ]),
  );
  for (const file of files.sort()) {
    hash.update(`${relative(root, file).split('\\').join('/')}\0`);
    hash.update(readFileSync(file));
    hash.update('\0');
  }
  // A copy writes its log rows as the shared test databases do: the flag is part of the name.
  hash.update(`logs=${testLogFlag()}\0`);
  hash.update(`reach=${reachGate()}\0`);
  return `${SCRATCH_TEMPLATE_PREFIX}${hash.digest('hex').slice(0, 16)}`;
}

const quoteIdent = (name: string): string => `"${name.replaceAll('"', '""')}"`;
const quoteLiteral = (value: string): string => `'${value.replaceAll("'", "''")}'`;

/** Gives the copy `name` of `template` the settings of the database, as superuser. */
const settingsOfCopy = (template: string, name: string): string =>
  `insert into pg_db_role_setting (setdatabase, setrole, setconfig)
   select made.oid, s.setrole, s.setconfig
     from pg_db_role_setting s
     join pg_database t on t.oid = s.setdatabase and t.datname = ${quoteLiteral(template)}
     join pg_database made on made.datname = ${quoteLiteral(name)}`;

/**
 * Creates the database `name` (owner erp_migrator) as a copy of the scratch template, with the
 * template's database privileges and settings (a copy takes neither over by itself): the same as creating
 * it and running every migration, in a fraction of the time. `superuserSql` runs one SQL string
 * as the local superuser in the database `postgres` and answers its unaligned output (the test
 * helpers' own psql; this package starts no process). Answers false, and creates nothing, when
 * the template (default: this checkout's) does not exist (a run without the global setup, or one
 * whose migrations changed since); the caller then migrates.
 */
export function createFromScratchTemplate(
  name: string,
  superuserSql: (sql: string) => string,
  template = scratchTemplateName(),
): boolean {
  const exists = superuserSql(
    `select count(*) from pg_database where datname = ${quoteLiteral(template)}`,
  ).trim();
  if (exists !== '1') return false;
  superuserSql(
    `create database ${quoteIdent(name)} template ${quoteIdent(template)} owner erp_migrator`,
  );
  superuserSql(
    `update pg_database set datacl =
       (select datacl from pg_database where datname = ${quoteLiteral(template)})
      where datname = ${quoteLiteral(name)}`,
  );
  // The settings of the database (`jit`, migration 6192) are no more part of a copy than its privileges.
  superuserSql(settingsOfCopy(template, name));
  return true;
}

/** A scratch database of `scratchInState`. */
export interface ScratchInState {
  name: string;
  /** The URL variables of every role of the target `test`, each naming this database. */
  env: Record<string, string>;
  /** Drops the database and whatever is connected to it; call it in `afterAll` or `finally`. */
  drop(): Promise<void>;
}

/** What the names of the databases of `scratchInState` start with; the time and 8 hex follow. */
const STATE_PREFIX = 'erp_reach_state_';
/** A database of an earlier run is taken for left behind when it is older than this. */
const STATE_LEFT_BEHIND_S = 2 * 60 * 60;

/**
 * A scratch database, fully migrated (platform and tenant side in one), whose record is in `state`
 * (T12H, ops-reach.ts), whatever `OPS_REACH_GATE` says: in A `erp_admin` and `erp_ops` hold the same
 * in the tenant schemas, in B `erp_ops` alone holds the rights. It is a copy of the scratch template,
 * or migrated from empty when there is none. A test whose outcome depends on the state makes its
 * database here; the shared test databases are in the state of the run.
 */
export async function scratchInState(state: ReachState): Promise<ScratchInState> {
  const name = `${STATE_PREFIX}${Math.floor(Date.now() / 1000)}_${randomBytes(4).toString('hex')}`;
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(localDbEnv('test'))) {
    if (!value) continue;
    const url = new URL(value);
    url.pathname = `/${name}`;
    env[key] = url.toString();
  }
  /** One statement at a time as the local superuser in the database `postgres`. */
  const asSuperuser = async (...statements: string[]): Promise<Row[]> => {
    const url = new URL(env.MIGRATOR_TENANT_DATABASE_URL as string);
    url.username = LOCAL_SUPERUSER.name;
    url.password = LOCAL_SUPERUSER.password;
    url.pathname = '/postgres';
    const sql = postgres(url.toString(), { max: 1, onnotice: () => {}, types: JSON_TYPES });
    try {
      let rows: Row[] = [];
      for (const statement of statements) rows = [...(await sql.unsafe(statement))] as Row[];
      return rows;
    } finally {
      await sql.end({ timeout: 5 });
    }
  };
  const dropOf = (database: string) => `drop database if exists "${database}" with (force)`;
  const drop = async () => {
    await asSuperuser(dropOf(name));
  };
  const old = await asSuperuser(
    `select datname::text as name from pg_database
      where datname ~ '^${STATE_PREFIX}[0-9]{10}_[0-9a-f]{8}$'
        and substr(datname, ${STATE_PREFIX.length + 1}, 10)::bigint
            < extract(epoch from now()) - ${STATE_LEFT_BEHIND_S}`,
  );
  for (const row of old) await asSuperuser(dropOf(String(row.name)));

  const template = scratchTemplateName();
  const [present] = await asSuperuser(
    `select datname from pg_database where datname = ${quoteLiteral(template)}`,
  );
  await asSuperuser(
    `create database "${name}"${present ? ` template "${template}"` : ''} owner erp_migrator`,
  );
  try {
    const { connect, migrate } = await import('./migrate.ts');
    if (present) {
      // A copy takes over neither the privileges nor the settings of the database (`createFromScratchTemplate`).
      await asSuperuser(
        `update pg_database set datacl =
           (select datacl from pg_database where datname = ${quoteLiteral(template)})
          where datname = ${quoteLiteral(name)}`,
        settingsOfCopy(template, name),
      );
    } else await migrate({ env, log: () => {}, retryPauseMs: 50 });
    const sql = connect(env.MIGRATOR_TENANT_DATABASE_URL as string);
    try {
      if ((await reachState(sql)) !== state) {
        await (state === 'B' ? flipToOps(sql, 'main') : giveBack(sql, 'main'));
      }
    } finally {
      await sql.end({ timeout: 5 });
    }
  } catch (error) {
    await drop();
    throw error;
  }
  return { name, env, drop };
}

/**
 * Environment that makes an API entry connect as the local superuser or as the table owner
 * (`erp_migrator`): the role-prefixed URLs of the client and the admin point at the databases
 * of the current run with the other credentials. Merge it over the environment of the entry.
 */
export function unsafeDbEnv(kind: 'superuser' | 'owner'): Record<string, string> {
  const { platformUrl, tenantUrls } = loadDbEnv('migrator', commandEnv(undefined));
  const as = (url: string): string => {
    const u = new URL(url);
    if (kind === 'superuser') {
      u.username = LOCAL_SUPERUSER.name;
      u.password = LOCAL_SUPERUSER.password;
    }
    return u.toString();
  };
  const out: Record<string, string> = {};
  for (const prefix of ['CLIENT', 'ADMIN']) {
    out[`${prefix}_PLATFORM_DATABASE_URL`] = as(platformUrl);
    for (const [id, url] of Object.entries(tenantUrls)) {
      out[
        id === 'main'
          ? `${prefix}_TENANT_DATABASE_URL`
          : `${prefix}_TENANT_DATABASE_URL_${id.toUpperCase()}`
      ] = as(url);
    }
  }
  return out;
}

/**
 * Environment of a worker entry whose queue is a closed port: it starts and keeps trying, and takes
 * no job of the shared test database. Merge it over the environment of the entry.
 */
export function closedQueueEnv(): Record<string, string> {
  const names = Object.keys(process.env).filter((name) =>
    /^DISPATCH_TENANT_DATABASE_URL(_[A-Z0-9_]+)?$/.test(name),
  );
  return Object.fromEntries(names.map((name) => [name, 'postgres://nobody:none@127.0.0.1:1/none']));
}

/** A `withTempObjects` session: `query` sends a statement as it is; `attempt` isolates one. */
export interface TempConn extends SqlRunner {
  /** One statement inside a savepoint: its rows, or the error, without ending the transaction. */
  attempt<R extends Row = Row>(
    text: string,
    params?: readonly unknown[],
  ): Promise<{ ok: true; rows: R[] } | { ok: false; code: string; message: string }>;
}

/** Statements a `withTempObjects` session refuses: they would end or leave its transaction. */
const TEMP_SESSION_REFUSED =
  /^\s*(begin|start\s+transaction|commit|end|rollback|abort|savepoint|release|prepare\s+transaction|reset|discard|set\s+(local\s+|session\s+)?session\s+authorization)\b/i;

/** A role of `withTempObjects`; `finder_import`: tenancy.md §1.10. */
export type TempRole = 'client' | 'admin' | 'ops' | 'dispatch' | 'finder_import';
export const TEMP_ROLES: readonly TempRole[] = [
  'client',
  'admin',
  'ops',
  'dispatch',
  'finder_import',
];

/**
 * Runs `fn` as the given app role (`erp_<role>`) in one transaction that may create temporary
 * objects whether or not the database grants `TEMP` to the role, and leaves nothing behind.
 *
 * On one dedicated connection as `LOCAL_SUPERUSER` (the migrator's URL of `target` with the
 * superuser's credentials): `begin`; `set local lock_timeout = '30s'`;
 * `grant temporary on database <current database> to erp_<role>`; a deferred guard that makes
 * any commit of this transaction fail; `set local session authorization erp_<role>`. Then
 * `fn(conn)`, and always `rollback` (also when `fn` or the setup throws) and close. The grant is
 * never committed: no other session sees it, and the role's privileges afterwards are what they
 * were before. Inside `fn`, `current_user` and `session_user` are `erp_<role>`.
 *
 * The cost: the uncommitted grant locks the database's row in `pg_database` until the rollback,
 * so a second `withTempObjects` session on the same database waits for the first; a wait of
 * more than 30 seconds fails with SQLSTATE 55P03 instead of hanging. Keep a session short
 * (plant, call, read, end), open several short sessions rather than one long one, and give
 * every test that uses this helper an explicit Vitest timeout.
 *
 * What `fn` must not do: transaction control, `reset`, `discard` and `set session
 * authorization` are refused when a statement starts with them. A `commit` hidden later in a
 * multi-statement text still cannot keep the grant: the deferred guard fails at commit time and
 * the transaction is rolled back (`discard temp` cannot drop the guard either: it has a pending
 * trigger event). But the session then runs the rest of `fn` outside any transaction, as the
 * superuser. The same superuser rights come back with a hidden `reset session authorization`,
 * `set session authorization` or `rollback` (which ends the `set local`), and with
 * `set_config('session_authorization', …)`, which the server allows because the connection
 * signed in as a superuser. Tests never send any of these.
 */
export async function withTempObjects<T>(
  role: TempRole,
  target: DbTarget,
  fn: (conn: TempConn) => Promise<T>,
): Promise<T> {
  if (!TEMP_ROLES.includes(role)) {
    throw new TypeError(`withTempObjects: "${String(role)}" is not an app role`);
  }
  if (role === 'dispatch' && target === 'platform') {
    throw new TypeError('withTempObjects: the role "dispatch" has no platform connection');
  }
  const url = new URL(urlOf('migrator', target));
  url.username = LOCAL_SUPERUSER.name;
  url.password = LOCAL_SUPERUSER.password;
  const sql = postgres(url.toString(), {
    max: 1,
    max_lifetime: null,
    onnotice: () => {},
    types: JSON_TYPES,
  });
  const run = async <R extends Row>(text: string, params: readonly unknown[] = []) => {
    const rows = await sql.unsafe(text, params as never[]);
    return rows.map((row) => ({ ...row })) as unknown as R[];
  };
  const checked = (text: string): string => {
    if (TEMP_SESSION_REFUSED.test(text)) {
      throw new TypeError(
        `withTempObjects: transaction control is refused inside the session: ${text.trim().slice(0, 40)}`,
      );
    }
    return text;
  };
  let savepoints = 0;
  const conn: TempConn = {
    async query<R extends Row = Row>(text: string, params: readonly unknown[] = []) {
      return run<R>(checked(text), params);
    },
    async attempt<R extends Row = Row>(text: string, params: readonly unknown[] = []) {
      checked(text);
      const name = `with_temp_objects_${++savepoints}`;
      await run(`savepoint ${name}`);
      try {
        const rows = await run<R>(text, params);
        await run(`release savepoint ${name}`);
        return { ok: true as const, rows };
      } catch (err) {
        await run(`rollback to savepoint ${name}`);
        await run(`release savepoint ${name}`);
        const e = err as { code?: unknown; message?: unknown };
        return {
          ok: false as const,
          code: typeof e.code === 'string' ? e.code : '',
          message: typeof e.message === 'string' ? e.message : String(err),
        };
      }
    },
  };
  try {
    await run('begin');
    await run(`set local lock_timeout = '30s'`);
    const [current] = await run<{ db: string }>('select quote_ident(current_database()) as db');
    await run(`grant temporary on database ${current?.db} to erp_${role}`);
    // The guard: a deferred foreign key that is violated, so a commit sent by `fn` fails and
    // rolls the transaction back instead of committing the grant.
    await run('create temporary table with_temp_objects_parent (id int primary key)');
    await run(
      `create temporary table with_temp_objects_guard (id int references with_temp_objects_parent
         deferrable initially deferred)`,
    );
    await run('insert into with_temp_objects_guard values (1)');
    await run(`set local session authorization erp_${role}`);
    return await fn(conn);
  } finally {
    try {
      await run('rollback');
    } finally {
      await sql.end({ timeout: 5 });
    }
  }
}

/** Options of `scratchQueue`: the overrides `ensureQueues` gets (short waits for tests). */
export interface ScratchQueueOptions extends QueueOverrides {
  /** The tenant database id (default `main`). */
  databaseId?: string;
}

/** A queue in a private pg-boss schema; `drop()` closes it and drops the schema. */
export interface ScratchQueue {
  queue: Queue;
  schema: string;
  drop(): Promise<void>;
  /**
   * Moves the start of the active job `id` back by `seconds`, and the monitor claim of its queue
   * with it, as if that much time had passed since it was fetched: pg-boss expires a job once
   * `started_on + expire_seconds` is before its `job_now()`, in a supervise pass that claims the
   * queue at most once per monitor interval (`monitor_claim_on`). A test of an expiry uses it
   * instead of waiting for the expiry on the wall clock. Throws unless exactly one active job of
   * this schema moved.
   */
  age(id: string, seconds: number): Promise<void>;
}

/** The prefix of scratch queue schemas; `tools/db/global-setup.mjs` drops old ones. */
export const SCRATCH_QUEUE_PREFIX = 'pgboss_t_';

/** The grant statements of migration 0201 for schema `pgboss`, for another schema name. */
function pgbossGrants(schema: string): string {
  const file = readFileSync(
    new URL('../migrations/tenant/0201_jobs_tables.sql', import.meta.url),
    'utf8',
  );
  const m = /-- pgboss grants: begin\n([\s\S]*?)-- pgboss grants: end/.exec(file);
  if (!m?.[1]) throw new Error('0201_jobs_tables.sql has no block "-- pgboss grants"');
  return m[1].replace(/\bpgboss\b/g, schema);
}

/**
 * Creates a private pg-boss schema `pgboss_t_<unix seconds>_<random>` as the migrator (the
 * construction plan with that name, then the grants of 0201 for it), opens a queue on it as
 * `erp_dispatch` (supervise and monitor interval 1 s, no timer) and runs `ensureQueues` with the
 * given overrides. Parallel test files never fetch each other's jobs. The product never calls it.
 */
export async function scratchQueue(options: ScratchQueueOptions = {}): Promise<ScratchQueue> {
  const { databaseId = 'main', ...overrides } = options;
  const schema = `${SCRATCH_QUEUE_PREFIX}${Math.floor(Date.now() / 1000)}_${randomBytes(4).toString('hex')}`;
  const target: DbTarget = databaseId === 'main' ? 'tenant' : `tenant:${databaseId}`;
  const asMigrator = async (text: string): Promise<void> => {
    const sql = postgres(urlOf('migrator', target), {
      max: 1,
      onnotice: () => {},
      types: JSON_TYPES,
    });
    try {
      // Several statements in one simple query (the plan carries its own BEGIN and COMMIT).
      await sql.unsafe(text).simple();
    } finally {
      await sql.end({ timeout: 5 });
    }
  };
  await asMigrator(getConstructionPlans(schema, { createSchema: true }));
  const dropSchema = () => asMigrator(`drop schema if exists ${schema} cascade`);
  try {
    await asMigrator(pgbossGrants(schema));
  } catch (error) {
    await dropSchema();
    throw error;
  }
  let queue: Queue;
  try {
    queue = await openQueue({ databaseId, schema, superviseIntervalSeconds: 1 });
  } catch (error) {
    await dropSchema();
    throw error;
  }
  try {
    await queue.ensureQueues(overrides);
  } catch (error) {
    await queue.close({ timeoutMs: 1000 });
    await dropSchema();
    throw error;
  }
  return {
    queue,
    schema,
    async drop() {
      await queue.close({ timeoutMs: 1000 });
      await dropSchema();
    },
    async age(id, seconds) {
      await withConn('dispatch', target, async (c) => {
        await c.query('begin');
        const moved = await c.query<{ name: string }>(
          `update ${schema}.job set started_on = started_on - make_interval(secs => $2)
            where id = $1::uuid and state = 'active' returning name`,
          [id, seconds],
        );
        if (moved.length !== 1) {
          throw new Error(`scratchQueue.age: no active job ${id} in ${schema}`);
        }
        await c.query(
          `update ${schema}.queue
              set monitor_claim_on = monitor_claim_on - make_interval(secs => $2),
                  monitor_on = monitor_on - make_interval(secs => $2)
            where name = $1`,
          [moved[0]?.name, seconds],
        );
        await c.query('commit');
      });
    },
  };
}
