// Vitest global setup: database check, then migrations of the test target (`split` under pnpm
// test:split, `moved` under pnpm test:moved) and of the targets `multi` and `moved`.
// Every node project of vitest.config.ts names this file; the work runs once per vitest process,
// whichever project asks first, and every project is given the same counts.
import { spawn, spawnSync } from 'node:child_process';
import { readdirSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { lockedSql, psql, root, TEST_LOCKS } from './lib.mjs';
import {
  deleteClosedTestTenants,
  deleteOldTestRows,
  pruneTestTenants,
  SETUP_OLD_ROWS,
  testPlatformDatabase,
  testTarget,
} from './prune-test-tenants.mjs';
import { rebuildGrown, useTestDatabases } from './rebuild-grown.mjs';
import { databaseReport, diskWaits } from './throwaway.mjs';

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

/** The tenant databases of the test target: `erp_test`, the two of `split`, or the one of `moved`. */
function testTenantDatabases(target) {
  if (target === 'moved') return ['erp_moved_tenant'];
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
 * Whether this run places the sample json type of its test tenants in a generated table
 * (`RECORDS_TEST_PLACEMENT=moved`, `pnpm test:moved`). Refused on another target than `moved`: the
 * frozen catalog tests read every table of schema `tenant` there. So is any other value.
 */
export function movedPlacementRun(env = process.env) {
  const value = env.RECORDS_TEST_PLACEMENT ?? '';
  if (value === '') return false;
  if (value !== 'moved') {
    throw new Error(`RECORDS_TEST_PLACEMENT must be "moved" or empty, not "${value}"`);
  }
  if (env.ERP_TEST_ENV !== 'moved') {
    throw new Error('RECORDS_TEST_PLACEMENT=moved needs ERP_TEST_ENV=moved: run pnpm test:moved');
  }
  return true;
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
 * Sets the flag `logs` of every tenant database of the run (`test`, `split`, `moved`) to `LOGS_TEST_FLAG`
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
 * Declares this run on the test databases until its end (`atEnd`), in every environment, and, when
 * no other run is there, rebuilds the databases of the target if they have grown. A refusal or a
 * failure of the rebuild is logged and the run goes on with the databases as they are;
 * `ensure.mjs` then makes one that is missing. Without the lock there is no run.
 */
async function claimTestDatabases(target, atEnd) {
  const { alone, failure, end } = await useTestDatabases((lock) => rebuildGrown(target, lock));
  atEnd(end);
  if (alone === 'rebuilt') console.log('global setup: the grown test databases were rebuilt');
  if (alone === 'in use') {
    console.warn('global setup: the test databases have grown but are in use: not rebuilt');
  }
  if (failure !== undefined) {
    console.warn(`global setup: test databases not rebuilt: ${failure?.message ?? failure}`);
    run('node', ['tools/db/ensure.mjs']);
  }
}

/** Says at the end of a run how the database fared; a report that fails never fails the run. */
function reportDatabase(waitsBefore) {
  try {
    console.log(`global setup: ${databaseReport(waitsBefore)}`);
  } catch (error) {
    console.warn(`global setup: no report of the database: ${error?.message ?? error}`);
  }
}

/** The setup's work, once per process: what it gives the projects. */
async function prepare(atEnd) {
  const started = Date.now();
  const moved = movedPlacementRun();
  pruneFakeInbox();
  pruneFakePdfs();
  run('node', ['tools/db/ensure.mjs']);
  const target = testTarget();
  await claimTestDatabases(target, atEnd);
  const waitsBefore = diskWaits();
  atEnd(() => reportDatabase(waitsBefore));
  // Three targets at the same time: each has databases of its own, platform and tenant; the
  // migrator's locks are advisory locks, which count per database, and the roles, all that the
  // targets share, are there already (ensure.mjs).
  //
  // Target `multi` (two tenant databases, design part 30, 2.8) is migrated here once per run,
  // so no test file migrates it (docs/DECISIONS.md, TS6AS05a).
  //
  // `moved` (tests that make generated tables, design part 33, 2.3) is ready before any file runs.
  // Without the generated phase: each test runs it for its own tenants only. Under `pnpm test:moved`
  // it is the run's own target and is migrated once.
  //
  // `migrationsStartedAt`: the day they made the dated parts for. A run that passes midnight UTC
  // finds one more part due than they could make (packages/db/test/dated/parts-support.ts).
  const migrationsStartedAt = Date.now();
  await runTogether([
    ...(target === 'moved' ? [] : [['pnpm', ['db:migrate', '--target', target]]]),
    ['pnpm', ['db:migrate', '--target', 'multi']],
    ['pnpm', ['db:migrate', '--target', 'moved', '--no-generated']],
  ]);
  setTestRecordDefaults(target);
  setTestLogsFlag(target);
  prepareMultiTarget();
  if (moved) {
    const { useMovedSample } = await import('./moved-sample.ts');
    atEnd(await useMovedSample());
  }
  pruneTestPointers(target);
  pruneScratchQueues(target);
  try {
    await buildScratchTemplate();
  } catch (error) {
    // The helpers then create and migrate their scratch databases themselves.
    console.warn(`global setup: scratch template not built: ${error?.message ?? error}`);
  }
  const staleTenantsClosed = pruneTestTenants(testPlatformDatabase());
  const staleTenantsDeleted = await deleteStaleTestTenants();
  // After the tenants: the rows of a tenant deleted just now have no tenant any more.
  const oldRowsDeleted = await deleteOldRows();
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    `global setup: ok in ${seconds} s (closed ${staleTenantsClosed}, deleted ${staleTenantsDeleted} stale test tenants, ${oldRowsDeleted} old rows)`,
  );
  return { staleTenantsClosed, staleTenantsDeleted, oldRowsDeleted, migrationsStartedAt };
}

/**
 * A global setup that runs `work` once for every project of a vitest process that names it (each
 * project loads the file on its own and calls its setup in turn): the first call starts the work,
 * every call gives its project what the work answered (`provide`), and the last teardown forgets
 * it, so a later run of the same process (watch mode) works again. The work leaves nothing
 * running behind it but what it hands to `atEnd`: the last teardown calls and awaits those.
 */
export function onceForAllProjects(work, key = Symbol.for('erp.test.global-setup')) {
  return async function setup(project) {
    if (!globalThis[key]) globalThis[key] = { users: 0, work: undefined, ends: [] };
    const shared = globalThis[key];
    shared.users += 1;
    shared.work ??= work((end) => shared.ends.push(end));
    const provided = await shared.work;
    for (const [name, value] of Object.entries(provided)) project.provide(name, value);
    return () => {
      shared.users -= 1;
      if (shared.users > 0) return undefined;
      delete globalThis[key];
      return Promise.all(shared.ends.map((end) => end()));
    };
  };
}

export default onceForAllProjects(prepare);
