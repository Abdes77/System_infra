// pnpm verify: the one gate. Plain Node, no dependencies, so it runs before packages exist.
// Runs the steps in order and stops at the first failure with a non-zero exit code.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function run(command, args) {
  return spawnSync(command, args, { cwd: root, stdio: 'inherit' }).status ?? 1;
}

if (!existsSync(join(root, 'node_modules'))) {
  const status = run('pnpm', ['install', '--frozen-lockfile']);
  if (status !== 0) {
    console.error('verify: FAILED at "pnpm install --frozen-lockfile"');
    process.exit(status);
  }
}

const steps = [
  ['node', 'tools/db/ensure.mjs'],
  ['pnpm', 'typecheck'],
  ['pnpm', 'lint'],
  ['pnpm', 'check'],
  ['pnpm', 'test'],
];
for (const [command, ...args] of steps) {
  const label = [command, ...args].join(' ');
  console.log(`\nverify: ${label}`);
  const status = run(command, args);
  if (status !== 0) {
    console.error(`verify: FAILED at "${label}"`);
    process.exit(status);
  }
}
console.log('\nverify: ok');
