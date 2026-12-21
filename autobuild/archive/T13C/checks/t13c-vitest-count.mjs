// Track T13C: runs one test file with vitest's JSON reporter and requires at least <min> passed
// tests, none failed, skipped or todo. Usage: node autobuild/checks/t13c-vitest-count.mjs <file> <min>
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [file, minRaw] = process.argv.slice(2);
const min = Number(minRaw);
if (!file || !existsSync(file) || !Number.isInteger(min)) {
  console.error(`t13c-vitest-count: ${file ?? '(no file)'} missing or no minimum`);
  process.exit(1);
}
const dir = mkdtempSync(join(tmpdir(), 't13c-count-'));
const out = join(dir, 'report.json');
const run = spawnSync('pnpm', ['test', file, '--reporter=json', `--outputFile=${out}`], { stdio: ['ignore', 'ignore', 'inherit'] });
let tests = [];
try {
  tests = JSON.parse(readFileSync(out, 'utf8')).testResults.flatMap((f) => f.assertionResults ?? []);
} catch {
  console.error('t13c-vitest-count: no report');
  process.exit(1);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
const passed = tests.filter((t) => t.status === 'passed').length;
const other = tests.filter((t) => t.status !== 'passed');
console.log(`${file}: ${passed} passed, ${other.length} not passed (exit ${run.status})`);
if (run.status !== 0 || passed < min || other.length > 0) {
  for (const t of other) console.error(`  ${t.status}: ${t.fullName ?? t.title}`);
  console.error(`t13c-vitest-count failed: at least ${min} passed and none other required`);
  process.exit(1);
}
