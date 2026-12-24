// Vitest global setup: database check, then migrations of the test target (`split` under pnpm test:split)
// and of the targets `multi` and `moved`.
// Every node project of vitest.config.ts names this file; the work runs once per vitest process,
// whichever project asks first, and every project is given the same counts.
import { spawn, spawnSync } from 'node:child_process';
import { readdirSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { lockedSql, psql, root, TEST_LOCKS } from './lib.mjs';
import {
  assertLocalTestDatabases,
  deleteClosedTestTenants,
  deleteOldTestRows,
  pruneTestTenants,
  SETUP_OLD_ROWS,
  testPlatformDatabase,
} from './prune-test-tenants.mjs';

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`);
}

/**
 * Runs the commands at the same time and waits for all of them, also when one fails; each one's
 * output is written as a whole, in the order given. Throws with the names of those that failed.
 */
export async function runTogether(commands) {
  const ended = await Promise.all(
    commands.map(
      ([cmd, args]) =>
        new Promise((done) => {
          const child = spawn(cmd, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
          let output = '';
          for (const stream of [child.stdout, child.stderr]) {
            stream.setEncoding('utf8');
            stream.on('data', (text) => {
              output += text;
            });
          }
          child.on('error', (error) => done({ code: null, output: `${output}${error.message}\n` }));
          child.on('close', (code) => done({ code, output }));
        }),
    ),
  );
  for (const { output } of ended) process.stdout.write(output);
  const failed = commands.filter((_, i) => ended[i].code !== 0);
  if (failed.length > 0) {
    throw new Error(`${failed.map(([cmd, args]) => `${cmd} ${args.join(' ')}`).join(', ')} failed`);
  }
}

/** Removes the files of `dir` that `keep` does not spare and that were last written before `cutoff`. */
function removeOld(dir, cutoff, keep = () => false) {
  let names = [];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    const file = join(dir, name);
    try {
      if (!keep(name) && statSync(file).mtimeMs < cutoff) rmSync(file);
    } catch {
      // another run removed it first
    }
  }
}

/**
 * Removes fake-inbox messages of earlier runs: `readFakeInbox` and the browser helpers read the
 * whole directory, so it must not grow (`signInAs` opens only what was written since its send). The idempotency markers the fake email provider keeps in `.keys` go with them: every
 * send writes one, and each test process walks them all at its first send.
 */
export function pruneFakeInbox(
  olderThanMinutes = 5,
  dir = join(root, process.env.FAKE_INBOX_DIR || '.tmp/inbox'),
) {
  const cutoff = Date.now() - olderThanMinutes * 60_000;
  // A message's temporary (`.<name>.json.tmp`) is left only by a process that stopped mid-send.
  removeOld(dir, cutoff, (name) => !name.endsWith('.json') && !name.endsWith('.json.tmp'));
  removeOld(join(dir, '.keys'), cutoff);
}

/** The tenant databases of the test target: `erp_test`, or the two of `split`. */
function testTenantDatabases(target) {
  return target === 'split' ? ['erp_test_tenant', 'erp_test_tenant_b'] : ['erp_test'];
}

/**
 * Sets `storage.defaults` (key `records`) of the test tenant databases to the layout of the run
 * (`RECORDS_TEST_LAYOUT=legacy`, else `split`), as the local superuser, so tenants made without
 * `createTestTenant` follow the run. A database without the table is left alone.
 */
function setTestRecordDefaults(target) {
  const value = process.env.RECORDS_TEST_LAYOUT === 'legacy' ? 'legacy' : 'split';
  for (const db of testTenantDatabases(target)) {
    psql(
      `do $$ begin
         if to_regclass('storage.defaults') is not null then
           update storage.defaults set value = '${value}', updated_at = now()
            where key = 'records' and value <> '${value}';
         end if;
       end $$`,
      { db },
    );
  }
}

/**
 * The flag `logs` of this run's test databases: `LOGS_TEST_FLAG`, `legacy` (the default) or `v2`
 * (`pnpm test:logs-v2`); any other value is refused, so a typo never runs the suite on a state
 * nobody asked for.
 */
export function logsTestFlag(env = process.env) {
  const value = env.LOGS_TEST_FLAG ?? '';
  if (value === '') return 'legacy';
  if (value === 'legacy' || value === 'v2') return value;
  throw new Error(`LOGS_TEST_FLAG must be "legacy" or "v2", not "${value}"`);
}

/**
 * Sets `lifecycle.settings` `logs` of one database to `value`, as the local superuser. A database
 * without the table (before migration 1120) is left alone.
 */
export function setLogsFlagOf(db, value) {
  if (value !== 'legacy' && value !== 'v2') throw new Error(`unknown logs flag "${value}"`);
  psql(
    `do $$ begin
       if to_regclass('lifecycle.settings') is not null then
         update lifecycle.settings set value = '${value}', updated_at = now()
          where key = 'logs' and value <> '${value}';
       end if;
     end $$`,
    { db },
  );
}

/**
 * Sets the flag `logs` of every tenant database of the run (`test`, `split`) to `LOGS_TEST_FLAG`
 * (default `legacy`; decision "Final build, track T11A"): the shared test databases do not
 * depend on whether they held an audit row when `1120` ran.
 */
function setTestLogsFlag(target) {
  const value = logsTestFlag();
  for (const db of testTenantDatabases(target)) setLogsFlagOf(db, value);
}

/** The tenant databases of target `multi` (`localDbEnv('multi')`): `main`, then `b`. */
const MULTI_TENANT_DATABASES = ['erp_multi_a', 'erp_multi_b'];

/**
 * Brings the migrated target `multi` to the state its tests start from, as the local superuser,
 * whichever of them runs first: database `b` is registered in `erp_multi_platform` (a move of a
 * tenant to `b` is refused as `DATABASE_NOT_ACTIVE` otherwise; `main` is registered by the
 * migrations), and both tenant databases hold the run's flag `logs` (a freshly migrated one says
 * `v2`), as the other databases of the run do. A row of `b` that is there already is kept.
 */
export function prepareMultiTarget() {
  psql(
    `insert into platform.databases (id, region, note)
     select 'b', region, 'the second tenant database of target multi' from platform.databases
      where id = 'main'
     on conflict (id) do nothing`,
    { db: 'erp_multi_platform' },
  );
  const value = logsTestFlag();
  for (const db of MULTI_TENANT_DATABASES) setLogsFlagOf(db, value);
}

/**
 * Deletes pointers older than `olderThanMinutes` from `jobs.due` of the test tenant databases,
 * as the local superuser: tests write a pointer with every change and nothing consumes them.
 * A database without the table is left alone.
 */
function pruneTestPointers(target, olderThanMinutes = 5) {
  for (const db of testTenantDatabases(target)) {
    psql(
      lockedSql(
        'prune',
        `do $$ begin
           if to_regclass('jobs.due') is not null then
             delete from jobs.due where created_at < now() - make_interval(mins => ${olderThanMinutes});
           end if;
         end $$`,
      ),
      { db },
    );
  }
}

/**
 * Drops scratch queue schemas (`pgboss_t_<unix seconds>_<random>`, made by `scratchQueue` of
 * `@erp/db/testing`) older than `olderThanMinutes` in the test tenant databases, as the local
 * superuser: a test run that was killed leaves its schema behind.
 */
function pruneScratchQueues(target, olderThanMinutes = 15) {
  for (const db of testTenantDatabases(target)) {
    psql(
      lockedSql(
        'prune',
        `do $$ declare s text; begin
           for s in select nspname from pg_namespace
                     where nspname ~ '^pgboss_t_[0-9]+_[0-9a-f]+$'
                       and split_part(nspname, '_', 3)::bigint
                           < extract(epoch from now()) - ${olderThanMinutes * 60}
           loop
             execute format('drop schema %I cascade', s);
           end loop;
         end $$`,
      ),
      { db },
    );
  }
}

/** Removes documents the fake PDF renderer kept in earlier runs, so the folder does not grow. */
function pruneFakePdfs(olderThanMinutes = 5) {
  const dir = resolve(root, process.env.FAKE_PDF_DIR || '.tmp/fake-pdf');
  const cutoff = Date.now() - olderThanMinutes * 60_000;
  let names = [];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    const file = join(dir, name);
    try {
      if (/\.json(\.part)?$/.test(name) && statSync(file).mtimeMs < cutoff) rmSync(file);
    } catch {
      // another run removed it first
    }
  }
}

/**
 * The cutoffs and the time limit of the delete in the setup: only tenants made more than 2 hours
 * ago and closed more than 60 minutes ago, so a suite that is still running never loses one.
 * One tenant took 32 to 34 ms to delete one at a time (200 tenants, one or two tenant
 * databases), and one `pnpm test` run left 1,117 tenants: 55 seconds delete about 1,600, more
 * than a run leaves. The setup deletes four at a time (`parallel`) in groups of 100: 11.5 ms a
 * tenant instead of 32.9 on 4 CPUs while no test runs yet (TVSPS04), so a run's leftover takes
 * about 13 s. `wait: false`: when another process holds the delete lock, that one deletes and
 * this setup goes on.
 */
export const SETUP_DELETE = {
  closedMinutes: 60,
  createdMinutes: 120,
  timeLimitMs: 55_000,
  parallel: 4,
  groupSize: 100,
  wait: false,
};

/**
 * Deletes closed test tenants of earlier runs within the limit; returns how many. A refused or
 * failed delete is logged and the run goes on.
 */
export async function deleteStaleTestTenants(options = SETUP_DELETE) {
  try {
    const { deleted, failed, busy } = await deleteClosedTestTenants({
      ...options,
      onError: (id, error) =>
        console.warn(`global setup: tenant ${id} not deleted: ${error?.message ?? error}`),
    });
    if (failed > 0) console.warn(`global setup: ${failed} closed test tenants were not deleted`);
    if (busy) console.warn('global setup: another process is deleting closed test tenants');
    return deleted;
  } catch (error) {
    console.warn(`global setup: closed test tenants not deleted: ${error?.message ?? error}`);
    return 0;
  }
}

/**
 * Deletes the old rows of earlier runs that outlive their tenants (`deleteOldTestRows`), within
 * the setup's cutoff and limit; returns how many. Like the tenants: a refusal or a failure is
 * logged and the run goes on.
 */
export async function deleteOldRows(options = SETUP_OLD_ROWS) {
  try {
    const { deleted, busy } = await deleteOldTestRows({
      ...options,
      onError: (table, error) =>
        console.warn(`global setup: old rows of ${table} not deleted: ${error?.message ?? error}`),
    });
    if (busy) console.warn('global setup: another process is deleting old test rows');
    return deleted;
  } catch (error) {
    console.warn(`global setup: old test rows not deleted: ${error?.message ?? error}`);
    return 0;
  }
}

/** Scratch templates: this checkout's (`erp_tpl_<16 hex>`) and a build in progress (`…_new_<pid>`). */
const TEMPLATE_NAME = /^erp_tpl_[0-9a-f]{16}(_new_[0-9]+)?$/;

/**
 * Builds the scratch template of this checkout (`scratchTemplateName` of `@erp/db/testing`) when
 * it is missing: a database migrated by `migrate` with every URL of the local `test` target
 * pointed at it, renamed into place when done and closed to connections, so that
 * `createFromScratchTemplate` can copy it. Templates of other migrations are dropped (a drop that
 * fails, because a copy is being made from it, is left for a later run). Runs under the template
 * lock, which is taken in the `postgres` database because a template serves every database of the
 * server: two processes never build or drop at the same time. Returns the template's name.
 */
export async function buildScratchTemplate() {
  const { scratchTemplateName } = await import('../../packages/db/src/testing.ts');
  const { localDbEnv } = await import('../../packages/db/src/env.ts');
  const { migrate } = await import('../../packages/db/src/migrate.ts');
  const { default: postgres } = await import('postgres');
  const name = scratchTemplateName();
  const local = localDbEnv('test');
  const lockUrl = new URL(local.MIGRATOR_PLATFORM_DATABASE_URL);
  lockUrl.pathname = '/postgres';
  const lock = postgres(lockUrl.toString(), { max: 1, onnotice: () => {} });
  try {
    await lock.unsafe('select pg_advisory_lock($1, $2)', [
      TEST_LOCKS.namespace,
      TEST_LOCKS.template,
    ]);
    const present = psql('select datname from pg_database order by 1')
      .split('\n')
      .filter((d) => TEMPLATE_NAME.test(d));
    for (const old of present.filter((d) => d !== name)) {
      try {
        psql(`drop database if exists "${old}"`);
      } catch (error) {
        console.warn(`global setup: template ${old} not dropped: ${error?.message ?? error}`);
      }
    }
    if (present.includes(name)) return name;
    const building = `${name}_new_${process.pid}`;
    psql(`create database "${building}" owner erp_migrator`);
    try {
      const env = {};
      for (const [key, value] of Object.entries(local)) {
        const url = new URL(value);
        url.pathname = `/${building}`;
        env[key] = url.toString();
      }
      await migrate({ env, log: () => {}, retryPauseMs: 50 });
      // Migrated from empty, it says `v2`; its copies write as the shared databases of the run do
      // (the flag is part of the template's name, `scratchTemplateName`).
      setLogsFlagOf(building, logsTestFlag());
      psql(`alter database "${building}" rename to "${name}"`);
      psql(`alter database "${name}" with allow_connections false`);
    } catch (error) {
      psql(`drop database if exists "${building}" with (force)`);
      throw error;
    }
    return name;
  } finally {
    await lock.end({ timeout: 5 });
  }
}

/**
 * When the setup compacts a grown test database, and how long it may take. Runs bloat the local
 * databases: deleting a run's rows gives no space back, and nearly all of it is empty index space
 * that later runs drag along. At 1.8 GB a verify took 1,591 to 1,789 s against 1,150 s after a
 * compaction, at 355 MB there was no difference (TVSP2), and one clean run leaves 340 MB: hence
 * `thresholdMb`. Only relations of `relationMb` or more that take over `slack` times what their
 * live rows need are rewritten, so a database that is large with rows in use is not compacted
 * again by every run. `vacuum full` took 1.2 s from 897 to 55 MB, `reindex database` 1.0 s to 89.
 */
export const SETUP_COMPACT = {
  thresholdMb: 500,
  relationMb: 4,
  slack: 4,
  timeLimitMs: 20_000,
  lockTimeoutMs: 250,
};

/** The databases this run uses and may compact: the platform database and the tenant databases. */
const runDatabases = (target) => [
  ...new Set([testPlatformDatabase(), ...testTenantDatabases(target)]),
];

/**
 * Marks `database` as used by this run for as long as the handle is open: one idle connection
 * that holds the lock `TEST_LOCKS.run` shared. Taking it waits while another run compacts the
 * test databases, so a run that starts meanwhile waits here, in its setup, and not in its cases.
 *
 * `compact(options)` compacts the databases of `databases` that have grown past `thresholdMb`
 * (`vacuum full` of every relation of at least `relationMb` that is mostly empty by `slack`, the
 * system catalogs included) and
 * answers `{ compacted: [{ database, beforeMb, afterMb }], skipped, seconds }`. It does nothing,
 * and never waits, when
 * - the environment names anything but local test databases (`assertLocalTestDatabases`; throws);
 * - another process deletes test tenants (the delete lock) or another run is alive (its shared
 *   lock): `skipped` is `busy`;
 * - any other connection uses one of the databases: `skipped` is `in use`.
 * A lock it cannot have within `lockTimeoutMs`, or a statement past what is left of `timeLimitMs`,
 * ends that one relation; `onError` is told and the others go on until the time is up.
 */
export async function holdTestDatabases(
  database = testPlatformDatabase(),
  { target = process.env.ERP_TEST_ENV === 'split' ? 'split' : 'test' } = {},
) {
  assertLocalTestDatabases(process.env);
  const { localDbEnv } = await import('../../packages/db/src/env.ts');
  const { default: postgres } = await import('postgres');
  const url = new URL(localDbEnv(target).MIGRATOR_PLATFORM_DATABASE_URL);
  url.pathname = `/${database}`;
  const sql = postgres(url.toString(), {
    max: 1,
    max_lifetime: null,
    onnotice: () => {},
    connection: { application_name: 'erp test run' },
  });
  const release = () => sql.end({ timeout: 5 });
  const { namespace, delete: deleteKey, run: runKey } = TEST_LOCKS;
  const tryLock = async (key) =>
    (await sql`select pg_try_advisory_lock(${namespace}::int, ${key}::int) as got`)[0].got;
  const unlock = (key) => sql`select pg_advisory_unlock(${namespace}::int, ${key}::int)`;
  try {
    await sql`select pg_advisory_lock_shared(${namespace}::int, ${runKey}::int)`;
  } catch (error) {
    await release();
    throw error;
  }

  const sizeMb = async (name) =>
    Number((await sql`select pg_database_size(${name}::name) as bytes`)[0].bytes) / 1048576;

  async function compact(options = {}) {
    const {
      databases = runDatabases(target),
      thresholdMb,
      relationMb,
      slack,
      timeLimitMs,
      lockTimeoutMs,
      onError,
      clock = Date.now,
    } = { ...SETUP_COMPACT, ...options };
    assertLocalTestDatabases(process.env);
    const started = clock();
    const result = (compacted, skipped) => ({
      compacted,
      skipped,
      seconds: (clock() - started) / 1000,
    });
    const grown = [];
    for (const name of databases) {
      const beforeMb = await sizeMb(name);
      if (beforeMb >= thresholdMb) grown.push({ database: name, beforeMb });
    }
    if (grown.length === 0) return result([], null);
    if (!(await tryLock(deleteKey))) return result([], 'busy');
    try {
      // Refused while any other run holds it shared; this session's own shared hold does not count.
      if (!(await tryLock(runKey))) return result([], 'busy');
      try {
        const [others] = await sql`
          select count(*)::int as n from pg_stat_activity
           where datname = any(${grown.map((g) => g.database)}::text[])
             and backend_type = 'client backend' and pid <> pg_backend_pid()`;
        if (others.n > 0) return result([], 'in use');
        const compacted = [];
        for (const { database: name, beforeMb } of grown) {
          const done = compactRelations(name, {
            relationMb,
            slack,
            lockTimeoutMs,
            left: () => timeLimitMs - (clock() - started),
            onError,
          });
          if (done > 0) {
            compacted.push({ database: name, beforeMb, afterMb: await sizeMb(name) });
          }
        }
        return result(compacted, null);
      } finally {
        await unlock(runKey);
      }
    } finally {
      await unlock(deleteKey);
    }
  }
  return { compact, release };
}

/**
 * `vacuum full` of the mostly empty relations of `database`, the largest first; returns how many
 * were rewritten. What live rows need is an estimate from the statistics: their width and 60 bytes
 * per row for the row itself and for its entry in each index.
 */
function compactRelations(database, { relationMb, slack, lockTimeoutMs, left, onError }) {
  const relations = psql(
    `select relation from (
       select c.oid::regclass as relation,
              pg_relation_size(c.oid) + pg_indexes_size(c.oid) as size,
              greatest(s.n_live_tup, c.reltuples, 0) as live,
              coalesce((select sum(p.avg_width) from pg_stats p
                         where p.schemaname = s.schemaname and p.tablename = s.relname), 100)
                + 60 * (1 + (select count(*) from pg_index i where i.indrelid = c.oid)) as width
         from pg_class c join pg_stat_all_tables s on s.relid = c.oid
        where c.relkind = 'r' and not c.relisshared) x
      where size >= ${relationMb} * 1048576::numeric and size > ${slack} * live * width
      order by size desc`,
    { db: database },
  );
  let done = 0;
  for (const relation of relations === '' ? [] : relations.split('\n')) {
    const ms = Math.floor(left());
    if (ms < 100) break;
    try {
      psql(`vacuum (full, analyze) ${relation}`, {
        db: database,
        settings: { lock_timeout: lockTimeoutMs, statement_timeout: ms },
      });
      done += 1;
    } catch (error) {
      onError?.(relation, error);
    }
  }
  return done;
}

/** Compacts grown test databases in the setup; a refusal or a failure is logged, the run goes on. */
export async function compactGrownDatabases(held, options = {}) {
  try {
    const { compacted, skipped, seconds } = await held.compact({
      onError: (relation, error) =>
        console.warn(`global setup: ${relation} not compacted: ${error?.message ?? error}`),
      ...options,
    });
    if (skipped) console.warn(`global setup: grown test databases not compacted: ${skipped}`);
    for (const { database, beforeMb, afterMb } of compacted) {
      console.log(
        `global setup: ${database} compacted, ${beforeMb.toFixed(0)} MB -> ${afterMb.toFixed(0)} MB`,
      );
    }
    if (compacted.length > 0) console.log(`global setup: compacted in ${seconds.toFixed(1)} s`);
    return compacted.length;
  } catch (error) {
    console.warn(`global setup: grown test databases not compacted: ${error?.message ?? error}`);
    return 0;
  }
}

/** This run's hold on its test databases, from the setup to the last teardown. */
let runHold;

/** Ends what the setup left open for the length of the run: the one connection of its hold. */
async function endRun() {
  const held = runHold;
  runHold = undefined;
  await held?.release();
}

/** The setup's work, once per process: what it gives the projects. */
async function prepare() {
  try {
    return await prepareDatabases();
  } catch (error) {
    await endRun();
    throw error;
  }
}

async function prepareDatabases() {
  const started = Date.now();
  pruneFakeInbox();
  pruneFakePdfs();
  run('node', ['tools/db/ensure.mjs']);
  const target = process.env.ERP_TEST_ENV === 'split' ? 'split' : 'test';
  // From here on another run sees this one, and this one waits for a run that compacts.
  try {
    runHold = await holdTestDatabases();
  } catch (error) {
    console.warn(`global setup: test databases not held: ${error?.message ?? error}`);
  }
  // Three targets at the same time: each has databases of its own, platform and tenant; the
  // migrator's locks are advisory locks, which count per database, and the roles, all that the
  // targets share, are there already (ensure.mjs).
  //
  // Target `multi` (two tenant databases, design part 30, 2.8) is migrated here once per run,
  // so no test file migrates it (docs/DECISIONS.md, TS6AS05a).
  //
  // `moved` (tests that make generated tables, design part 33, 2.3) is ready before any file runs.
  // Without the generated phase: each test runs it for its own tenants only.
  await runTogether([
    ['pnpm', ['db:migrate', '--target', target]],
    ['pnpm', ['db:migrate', '--target', 'multi']],
    ['pnpm', ['db:migrate', '--target', 'moved', '--no-generated']],
  ]);
  setTestRecordDefaults(target);
  setTestLogsFlag(target);
  prepareMultiTarget();
  pruneTestPointers(target);
  pruneScratchQueues(target);
  try {
    await buildScratchTemplate();
  } catch (error) {
    // The helpers then create and migrate their scratch databases themselves.
    console.warn(`global setup: scratch template not built: ${error?.message ?? error}`);
  }
  // Before the tenants: deleting them opens pools of this process, and a used database is left alone.
  if (runHold) await compactGrownDatabases(runHold);
  const staleTenantsClosed = pruneTestTenants(testPlatformDatabase());
  const staleTenantsDeleted = await deleteStaleTestTenants();
  // After the tenants: the rows of a tenant deleted just now have no tenant any more.
  const oldRowsDeleted = await deleteOldRows();
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    `global setup: ok in ${seconds} s (closed ${staleTenantsClosed}, deleted ${staleTenantsDeleted} stale test tenants, ${oldRowsDeleted} old rows)`,
  );
  return { staleTenantsClosed, staleTenantsDeleted, oldRowsDeleted };
}

/**
 * A global setup that runs `work` once for every project of a vitest process that names it (each
 * project loads the file on its own and calls its setup in turn): the first call starts the work,
 * every call gives its project what the work answered (`provide`), and the last teardown forgets
 * it, so a later run of the same process (watch mode) works again, and calls `end`. The work leaves
 * nothing running behind it: whatever it starts, it has awaited before it answers, but for what
 * `end` ends.
 */
export function onceForAllProjects(work, key = Symbol.for('erp.test.global-setup'), end) {
  return async function setup(project) {
    if (!globalThis[key]) globalThis[key] = { users: 0, work: undefined };
    const shared = globalThis[key];
    shared.users += 1;
    if (!shared.work) {
      shared.work = work();
      // Of the same load of this file as the work: each load has its own module variables.
      shared.end = end;
    }
    const provided = await shared.work;
    for (const [name, value] of Object.entries(provided)) project.provide(name, value);
    return async () => {
      shared.users -= 1;
      if (shared.users > 0) return;
      delete globalThis[key];
      await shared.end?.();
    };
  };
}

export default onceForAllProjects(prepare, undefined, endRun);
