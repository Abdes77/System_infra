// The gate of one step of @erp/finder: `node packages/finder/test/gate.mjs <name>…` runs
// test/<name>.test.ts of each name and fails unless each ran, passed at least one test and left
// none failed, skipped, pending or todo. Vitest's own exit code alone would let an empty or
// skipped file pass.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const root = resolve(dirname(self), '../../..');
const fileOf = (name) => `packages/finder/test/${name}.test.ts`;

/**
 * The reasons why vitest's JSON report does not prove the files of `names`; none: good.
 * @param {{ testResults?: { name: string, status: string, assertionResults?: { status: string }[] }[] }} report
 * @param {readonly string[]} names
 * @returns {string[]}
 */
export function judge(report, names) {
  const reasons = [];
  for (const name of names) {
    const file = fileOf(name);
    const result = report.testResults?.find((r) =>
      r.name.replaceAll('\\', '/').endsWith(`/${file}`),
    );
    if (!result) {
      reasons.push(`${file} was not run`);
      continue;
    }
    const states = (result.assertionResults ?? []).map((test) => test.status);
    const passed = states.filter((state) => state === 'passed').length;
    const failed = states.filter((state) => state === 'failed').length;
    const left = states.length - passed - failed;
    // A file that cannot be loaded, or a failing hook, fails the file and no test.
    if (failed > 0 || result.status === 'failed') reasons.push(`${file} failed`);
    if (left > 0) reasons.push(`${file} has skipped, pending or todo tests: ${left}`);
    if (passed === 0) reasons.push(`${file} has no passed test`);
  }
  return reasons;
}

function run(names) {
  const missing = names.filter((name) => !existsSync(join(root, fileOf(name))));
  if (missing.length > 0) return missing.map((name) => `${fileOf(name)} is missing`);
  const dir = join(root, '.tmp', 'finder');
  mkdirSync(dir, { recursive: true });
  // One file per process: steps built side by side run their gates at the same time.
  const out = join(dir, `gate-${process.pid}.json`);
  rmSync(out, { force: true });
  const vitest = join(root, 'node_modules', 'vitest', 'vitest.mjs');
  const args = [vitest, 'run', ...names.map(fileOf), '--reporter=json', `--outputFile.json=${out}`];
  const { status } = spawnSync(process.execPath, args, { cwd: root, stdio: 'ignore' });
  if (!existsSync(out)) return [`vitest wrote no report (exit ${status})`];
  const reasons = judge(JSON.parse(readFileSync(out, 'utf8')), names);
  if (status !== 0) reasons.push(`vitest failed (exit ${status}), report in ${out}`);
  return reasons;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(self)) {
  const names = process.argv.slice(2);
  if (names.length === 0) {
    console.error('gate: name at least one test file, as in "gate.mjs purity"');
    process.exit(2);
  }
  const reasons = run(names);
  if (reasons.length > 0) {
    console.error(`gate failed: ${reasons.join('; ')}`);
    process.exit(1);
  }
  console.log(`gate ok: ${names.join(' ')}`);
}
