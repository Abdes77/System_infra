// Vitest global setup: database check, then migrations once `pnpm db:migrate` exists.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './lib.mjs';

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`);
}

export default function setup() {
  run('node', ['tools/db/ensure.mjs']);
  const scripts = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts ?? {};
  if ('db:migrate' in scripts) run('pnpm', ['db:migrate', '--target', 'test']);
}
