// Vitest global setup: database check, then migrations of the test target (`split` under pnpm test:split).
import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { root } from './lib.mjs';
import { pruneTestTenants, testPlatformDatabase } from './prune-test-tenants.mjs';

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`);
}

/** Removes fake-inbox messages of earlier runs: each sign-in reads the whole directory, so it must not grow. */
function pruneFakeInbox(olderThanMinutes = 5) {
  const dir = join(root, process.env.FAKE_INBOX_DIR || '.tmp/inbox');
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
      if (name.endsWith('.json') && statSync(file).mtimeMs < cutoff) rmSync(file);
    } catch {
      // another run removed it first
    }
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

export default function setup(project) {
  pruneFakeInbox();
  pruneFakePdfs();
  run('node', ['tools/db/ensure.mjs']);
  const target = process.env.ERP_TEST_ENV === 'split' ? 'split' : 'test';
  run('pnpm', ['db:migrate', '--target', target]);
  project.provide('staleTenantsClosed', pruneTestTenants(testPlatformDatabase()));
}
