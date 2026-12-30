// The test check of the gates of track TS10B (autobuild/plan.json). Runs the given files or folders
// with Vitest and judges its JSON report:
//   node autobuild/steps/ts10b-tests.mjs <name> --min=<n> <path>... -- '<title>'...
// It fails when a test did not pass, a title of the step has no passing test that starts so, or
// fewer than <n> tests passed. The tests main itself skips in those folders are the one exception,
// each by file and full name (KNOWN_SKIPS): no builder may change them, and nothing else may be
// skipped. A known test that is gone from the report fails too. `--report=<file>` judges an
// existing report without a run. Every gate checks the hash of this file (plan.json), so a change
// here needs a change of the plan (autobuild/PLAN_REVIEW.md, "Tests main skips").
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { relative } from 'node:path';

const KNOWN_SKIPS = [
  // `it.runIf(storage === 'table')` in a loop over both storages: never runs for json.
  [
    'packages/records/test/org-unit-field/writes.test.ts',
    'orgUnit values and the default on json storage the unit check keeps the value in its typed uuid column',
  ],
  // Needs KB1_RUN (a measurement).
  [
    'packages/records/test/totals-then-by.kpi.test.ts',
    'KB1: the totals of a pivot over 100,000 records totals one pivot over 100,000 records in at most 1,000 ms at p95 of 10 runs',
  ],
  // Need TOTALS_AT_PLAN=1 and a file an earlier track's gate placed.
  [
    'packages/records/test/totals/sql-text.test.ts',
    "totals statement texts on json storage sends without moneyCounts the texts of main's totals (TOTALS_AT_PLAN=1)",
  ],
  [
    'packages/records/test/totals/sql-text.test.ts',
    "totals statement texts on table storage sends without moneyCounts the texts of main's totals (TOTALS_AT_PLAN=1)",
  ],
  // Need two tenant databases (`pnpm test:split`).
  [
    'packages/jobs/test/schedules.test.ts',
    "schedules per tenant database (pnpm test:split) queues a tenant of database b once, in b's queue, and not in main's",
  ],
  [
    'packages/jobs/test/split.test.ts',
    "one queue per tenant database (pnpm test:split) dispatches a tenant of database b from b's pointers into b's queue only",
  ],
  [
    'packages/jobs/test/split.test.ts',
    'one queue per tenant database (pnpm test:split) runJobsUntilIdle runs the jobs of a tenant of database b',
  ],
];

const args = process.argv.slice(2);
const cut = args.indexOf('--');
const titles = cut < 0 ? [] : args.slice(cut + 1);
const [name, ...rest] = cut < 0 ? args : args.slice(0, cut);
const option = (key) => rest.find((a) => a.startsWith(`--${key}=`))?.slice(key.length + 3);
const paths = rest.filter((a) => !a.startsWith('--'));
const min = Number(option('min'));
if (!name || paths.length === 0 || !Number.isInteger(min) || min < 1) {
  console.error("usage: ts10b-tests.mjs <name> --min=<n> <path>... -- '<title>'...");
  process.exit(2);
}

let file = option('report');
if (file === undefined) {
  file = `.tmp/ts10b-${name}.json`;
  mkdirSync('.tmp', { recursive: true });
  rmSync(file, { force: true });
  spawnSync(
    'pnpm',
    ['exec', 'vitest', 'run', ...paths, '--reporter=json', `--outputFile=${file}`],
    { stdio: 'ignore' },
  );
}
if (!existsSync(file)) {
  console.error(`${file}: Vitest wrote no report`);
  process.exit(1);
}

const report = JSON.parse(readFileSync(file, 'utf8'));
const files = report.testResults.map((f) => ({ ...f, name: relative(process.cwd(), f.name) }));
const tests = files.flatMap((f) => f.assertionResults.map((t) => ({ ...t, file: f.name })));
const passed = tests.filter((t) => t.status === 'passed');
const bad = [];

// Each known skip of the folders run excuses one test, and that test must be there.
const excused = new Set();
for (const [knownFile, fullName] of KNOWN_SKIPS) {
  if (!paths.some((p) => knownFile === p || knownFile.startsWith(`${p.replace(/\/+$/, '')}/`))) {
    continue;
  }
  const found = tests.find((t) => t.file === knownFile && t.fullName === fullName);
  if (!found) bad.push(`the known test is gone: ${knownFile}: ${fullName}`);
  else if (['skipped', 'pending'].includes(found.status)) excused.add(found);
}
for (const t of tests) {
  if (t.status !== 'passed' && !excused.has(t)) bad.push(`${t.status}: ${t.file}: ${t.fullName}`);
}
for (const f of files) {
  if (f.status !== 'passed' && !f.assertionResults.some((t) => t.status === 'failed')) {
    bad.push(`file ${f.status}: ${f.name}`);
  }
}
if (passed.length < min) bad.push(`only ${passed.length} tests passed, at least ${min} expected`);
for (const title of titles) {
  if (!passed.some((t) => t.title.startsWith(title))) bad.push(`no passing test titled ${title}`);
}
if (bad.length > 0) {
  console.error(bad.join('\n'));
  process.exit(1);
}
console.log(`${passed.length} tests passed, ${excused.size} skipped as on main`);
