// Vitest global setup: database check, then migrations of the test target (`split` under pnpm test:split).
import { spawnSync } from 'node:child_process';
import { root } from './lib.mjs';
import { pruneTestTenants, testPlatformDatabase } from './prune-test-tenants.mjs';

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`);
}

export default function setup(project) {
  run('node', ['tools/db/ensure.mjs']);
  const target = process.env.ERP_TEST_ENV === 'split' ? 'split' : 'test';
  run('pnpm', ['db:migrate', '--target', target]);
  project.provide('staleTenantsClosed', pruneTestTenants(testPlatformDatabase()));
}
