// Vitest global setup: database check, then migrations of the test target (`split` under pnpm test:split).
import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { psql, root } from './lib.mjs';
import {
  deleteClosedTestTenants,
  pruneTestTenants,
  testPlatformDatabase,
} from './prune-test-tenants.mjs';

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`);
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
 * Deletes pointers older than `olderThanMinutes` from `jobs.due` of the test tenant databases,
 * as the local superuser: tests write a pointer with every change and nothing consumes them.
 * A database without the table is left alone.
 */
function pruneTestPointers(target, olderThanMinutes = 5) {
  for (const db of testTenantDatabases(target)) {
    psql(
      `do $$ begin
         if to_regclass('jobs.due') is not null then
           delete from jobs.due where created_at < now() - make_interval(mins => ${olderThanMinutes});
         end if;
       end $$`,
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
      `do $$ declare s text; begin
         for s in select nspname from pg_namespace
                   where nspname ~ '^pgboss_t_[0-9]+_[0-9a-f]+$'
                     and split_part(nspname, '_', 3)::bigint
                         < extract(epoch from now()) - ${olderThanMinutes * 60}
         loop
           execute format('drop schema %I cascade', s);
         end loop;
       end $$`,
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
 * One tenant took 32 to 34 ms to delete (200 tenants, one or two tenant databases), and one
 * `pnpm test` run left 1,117 tenants: 55 seconds delete about 1,600, more than a run leaves.
 */
export const SETUP_DELETE = {
  closedMinutes: 60,
  createdMinutes: 120,
  timeLimitMs: 55_000,
};

/**
 * Deletes closed test tenants of earlier runs within the limit; returns how many. A refused or
 * failed delete is logged and the run goes on.
 */
export async function deleteStaleTestTenants(options = SETUP_DELETE) {
  try {
    const { deleted, failed } = await deleteClosedTestTenants({
      ...options,
      onError: (id, error) =>
        console.warn(`global setup: tenant ${id} not deleted: ${error?.message ?? error}`),
    });
    if (failed > 0) console.warn(`global setup: ${failed} closed test tenants were not deleted`);
    return deleted;
  } catch (error) {
    console.warn(`global setup: closed test tenants not deleted: ${error?.message ?? error}`);
    return 0;
  }
}

export default async function setup(project) {
  pruneFakeInbox();
  pruneFakePdfs();
  run('node', ['tools/db/ensure.mjs']);
  const target = process.env.ERP_TEST_ENV === 'split' ? 'split' : 'test';
  run('pnpm', ['db:migrate', '--target', target]);
  setTestRecordDefaults(target);
  pruneTestPointers(target);
  pruneScratchQueues(target);
  project.provide('staleTenantsClosed', pruneTestTenants(testPlatformDatabase()));
  project.provide('staleTenantsDeleted', await deleteStaleTestTenants());
}
