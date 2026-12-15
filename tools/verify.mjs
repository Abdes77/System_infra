// pnpm verify: the one gate. Plain Node, no dependencies, so it runs before packages exist.
// Runs `node tools/db/ensure.mjs` alone, then typecheck, lint, check and the tests without one
// waiting for another (the arrangement in LANES, chosen by measurement: docs/DECISIONS.md,
// TVSPS03); a failing phase stops the others and verify exits non-zero. The runner is
// tools/verify-run.mjs. `node tools/verify.mjs --only <phase>` runs ensure and that one phase.
// The test phase writes vitest's JSON report to .tmp/verify/vitest.json; .tmp/verify/ is
// emptied when verify starts.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main, parseArgs } from './verify-run.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const reportDir = join(root, '.tmp', 'verify');

const phases = {
  ensure: {
    label: 'node tools/db/ensure.mjs',
    command: 'node',
    args: ['tools/db/ensure.mjs'],
    stream: true,
  },
  typecheck: { label: 'pnpm typecheck', command: 'pnpm', args: ['typecheck'] },
  lint: { label: 'pnpm lint', command: 'pnpm', args: ['lint'] },
  check: { label: 'pnpm check', command: 'pnpm', args: ['check'] },
  test: {
    label: 'pnpm test',
    command: 'pnpm',
    args: [
      'test',
      '--reporter=default',
      '--reporter=json',
      '--outputFile.json=.tmp/verify/vitest.json',
    ],
    stream: true,
  },
};

// The tests beside one lane that runs typecheck, lint and check in turn.
const LANES = [['typecheck', 'lint', 'check'], ['test']];

const argv = process.argv.slice(2);
const args = parseArgs(argv);
if (args.error) {
  console.error(`verify: ${args.error}`);
  process.exit(2);
}

if (!existsSync(join(root, 'node_modules'))) {
  const status =
    spawnSync('pnpm', ['install', '--frozen-lockfile'], { cwd: root, stdio: 'inherit' }).status ??
    1;
  if (status !== 0) {
    console.error('verify: FAILED at "pnpm install --frozen-lockfile"');
    process.exit(status);
  }
}

const status = await main(argv, {
  phases,
  lanes: LANES,
  reportDir,
  cwd: root,
  inherit: true,
  signals: true,
});
process.exit(status);
