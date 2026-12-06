// Vitest global setup: database check, then migrations of the test target.
import { spawnSync } from 'node:child_process';
import { root } from './lib.mjs';

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`);
}

export default function setup() {
  run('node', ['tools/db/ensure.mjs']);
  run('pnpm', ['db:migrate', '--target', 'test']);
}
