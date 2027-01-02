// One part of the slow tests (`*.slow.test.ts`, which `pnpm verify` leaves out), for the nightly run
// .github/workflows/slow-tests.yml:
//   node tools/test/slow-night.mjs unnamed|suites [--list]
// `suites` are the files that a command somebody starts by hand names (tools/accept/suites.json and
// the scripts of package.json, those with ERP_SLOW_TESTS=1); `unnamed` are all others. No list is
// kept: the files are found by their name, so a new one is in one of the parts by itself. It is red
// when a part has no file, when a test fails or is skipped, and when Vitest did not run a file it was
// given (a file outside every project would be left out without a word). `--list` only names the files.
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
export const PARTS = ['unnamed', 'suites'];

/** Every slow test file of the repository, from its root. */
export function slowFiles() {
  const args = ['ls-files', '--cached', '--others', '--exclude-standard', '--deduplicate'];
  const found = spawnSync('git', [...args, '--', '*.slow.test.ts', '*.slow.test.tsx'], {
    cwd: root,
    encoding: 'utf8',
  });
  if (found.status !== 0) throw new Error(`git ls-files failed: ${found.stderr}`);
  return found.stdout.split('\n').filter(Boolean).sort();
}

/** The commands that run slow tests and are started by hand. */
export function suiteCommands() {
  const read = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'));
  return [
    ...read('tools/accept/suites.json').suites.map((s) => s.command),
    ...Object.values(read('package.json').scripts),
  ].filter((command) => /\bERP_SLOW_TESTS=1\b/.test(command));
}

/** The files of a part: a command names a file by its path or by a folder above it. */
export function partOf(part, files, commands) {
  const paths = commands.flatMap((c) => c.split(/\s+/)).filter((w) => w.includes('/'));
  const named = (file) =>
    paths.some((p) => file === p || file.startsWith(`${p.replace(/\/$/, '')}/`));
  return files.filter((file) => named(file) === (part === 'suites'));
}

/** The files that did not run whole by Vitest's JSON report: not in it, no test, or one that did not pass. */
export function notRun(files, report, from = root) {
  const whole = ({ assertionResults: tests }) =>
    tests.length > 0 && tests.every((t) => t.status === 'passed');
  const ran = new Set(report.testResults.filter(whole).map((r) => relative(from, r.name)));
  return files.filter((file) => !ran.has(file));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [part = '', ...more] = process.argv.slice(2);
  if (!PARTS.includes(part) || more.some((a) => a !== '--list')) {
    console.error('usage: node tools/test/slow-night.mjs unnamed|suites [--list]');
    process.exit(2);
  }
  const files = partOf(part, slowFiles(), suiteCommands());
  if (files.length === 0) {
    console.error(`slow-night: no slow test file is found for the part ${part}`);
    process.exit(1);
  }
  if (more.length > 0) {
    console.log(files.join('\n'));
    process.exit(0);
  }
  const report = join(root, '.tmp', 'slow-night', `${part}.json`);
  rmSync(report, { force: true });
  const reporters = ['--reporter=default', '--reporter=json', `--outputFile.json=${report}`];
  const run = spawnSync('pnpm', ['test', ...reporters, ...files], {
    cwd: root,
    env: { ...process.env, ERP_SLOW_TESTS: '1' },
    stdio: 'inherit',
  });
  if (run.error) console.error(run.error);
  if (run.status !== 0) process.exit(run.status ?? 1);
  const missing = notRun(files, JSON.parse(readFileSync(report, 'utf8')));
  if (missing.length > 0) {
    console.error(`slow-night: not run, or not every test of it: ${missing.join(', ')}`);
    process.exit(1);
  }
  console.log(`slow-night: ${files.length} files of the part ${part} passed`);
}
