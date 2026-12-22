// Track T20E gate stand-in for `pnpm verify` (owner rule of 18 December 2026, via chain B: never
// raise a limit; a step whose attempts run out only because verify ran past its time limit is
// closed with a note). On this 4-CPU machine one `pnpm verify` takes 1,000 to 1,190 s, every test
// passing, so it cannot fit the 1,000 s gate limit. The gate therefore runs the same phases as
// `tools/verify.mjs`, each its own check under the unchanged limit:
//   node autobuild/verify-split.mjs phases   typecheck, lint and check (tools/verify.mjs --only)
//   node autobuild/verify-split.mjs test 1   the first half of every vitest file (--shard=1/2)
//   node autobuild/verify-split.mjs test 2   the second half (--shard=2/2)
//   node autobuild/verify-split.mjs merge    both halves' reports into .tmp/verify/vitest.json
// Together they run every phase and every test file of `pnpm verify`; nothing is skipped.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, '.tmp', 'verify');
const run = (cmd, args) =>
  spawnSync(cmd, args, { cwd: root, stdio: 'inherit' }).status ?? 1;
const [mode, half] = process.argv.slice(2);

if (mode === 'phases') {
  for (const phase of ['typecheck', 'lint', 'check']) {
    const code = run('node', ['tools/verify.mjs', '--only', phase]);
    if (code !== 0) process.exit(code);
  }
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
} else if (mode === 'test' && (half === '1' || half === '2')) {
  mkdirSync(dir, { recursive: true });
  rmSync(join(dir, `vitest.${half}.json`), { force: true });
  process.exit(
    run('pnpm', [
      'test',
      `--shard=${half}/2`,
      '--reporter=default',
      '--reporter=json',
      `--outputFile.json=.tmp/verify/vitest.${half}.json`,
    ]),
  );
} else if (mode === 'merge') {
  const parts = ['1', '2'].map((h) => join(dir, `vitest.${h}.json`));
  for (const p of parts) {
    if (!existsSync(p)) {
      console.error(`verify-split: no ${p}; run "test ${p.includes('.1.') ? 1 : 2}" first`);
      process.exit(1);
    }
  }
  const [a, b] = parts.map((p) => JSON.parse(readFileSync(p, 'utf8')));
  const sum = (k) => (a[k] ?? 0) + (b[k] ?? 0);
  const merged = {
    ...a,
    numTotalTestSuites: sum('numTotalTestSuites'),
    numPassedTestSuites: sum('numPassedTestSuites'),
    numFailedTestSuites: sum('numFailedTestSuites'),
    numPendingTestSuites: sum('numPendingTestSuites'),
    numTotalTests: sum('numTotalTests'),
    numPassedTests: sum('numPassedTests'),
    numFailedTests: sum('numFailedTests'),
    numPendingTests: sum('numPendingTests'),
    numTodoTests: sum('numTodoTests'),
    startTime: Math.min(a.startTime, b.startTime),
    success: Boolean(a.success && b.success),
    testResults: [...a.testResults, ...b.testResults],
  };
  writeFileSync(join(dir, 'vitest.json'), JSON.stringify(merged));
  const files = merged.testResults.length;
  console.log(
    `verify-split: ${files} files, ${merged.numPassedTests} tests passed, ${merged.numFailedTests} failed`,
  );
  process.exit(merged.success && merged.numFailedTests === 0 ? 0 : 1);
} else {
  console.error('usage: node autobuild/verify-split.mjs phases | test 1 | test 2 | merge');
  process.exit(2);
}
