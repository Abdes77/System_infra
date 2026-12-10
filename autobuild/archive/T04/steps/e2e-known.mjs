// Plan tooling of track T04 (not product code; archived with the briefs when the track closes).
//
//   node autobuild/steps/e2e-known.mjs [arguments for `playwright test`]
//
// Runs the browser suite and fails on every failed, flaky or skipped test, with one exception
// the track's spec allows: until track T00 is merged, four accessibility scans fail because of
// the search box (autobuild/audit/health-run.md), and T04 does not repair them. Those four, by
// file and title and only when that axe rule is the one finding of the scan, are tolerated while
// tools/checks/frozen.mjs (which arrives with T00) is absent. Once T00 is merged nothing is
// tolerated. Examples:
//   node autobuild/steps/e2e-known.mjs                 the whole suite (pnpm test:e2e)
//   node autobuild/steps/e2e-known.mjs e2e/a11y        the accessibility scans (pnpm test:a11y)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const report = join(root, '.tmp', 't04-e2e-report.json');

/** The four scans the audit of 7 December 2026 found failing; repaired by track T00. */
const KNOWN_FILE = 'a11y/client.spec.ts';
const KNOWN_TITLES = [
  'CRM dashboard, companies list and the deals board',
  'a record form in a drawer, and a record detail page',
  'billing and members',
  "the builder's page editor, roles editor and version history",
];
const KNOWN_RULE = 'aria-allowed-attr';
const t00Merged = existsSync(join(root, 'tools', 'checks', 'frozen.mjs'));

mkdirSync(dirname(report), { recursive: true });
rmSync(report, { force: true });
const run = spawnSync(
  'pnpm',
  ['exec', 'playwright', 'test', '--trace', 'off', '--reporter=line,json', ...process.argv.slice(2)],
  {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: report },
  },
);
if (!existsSync(report)) {
  console.error(`e2e-known: playwright wrote no report (exit ${run.status}); the suite did not run`);
  process.exit(1);
}

const data = JSON.parse(readFileSync(report, 'utf8'));
const specs = [];
const walk = (suite) => {
  for (const spec of suite.specs ?? []) specs.push(spec);
  for (const child of suite.suites ?? []) walk(child);
};
for (const suite of data.suites ?? []) walk(suite);

const textOf = (spec) =>
  (spec.tests ?? [])
    .flatMap((t) => t.results ?? [])
    .flatMap((r) => [r.error?.message ?? '', ...(r.errors ?? []).map((e) => e.message ?? '')])
    .join('\n');
const statusOf = (spec) => {
  const statuses = (spec.tests ?? []).map((t) => t.status);
  if (statuses.includes('unexpected')) return 'failed';
  if (statuses.includes('flaky')) return 'flaky';
  if (statuses.length === 0 || statuses.includes('skipped')) return 'skipped';
  return 'passed';
};
const fileOf = (spec) => String(spec.file ?? '').replaceAll('\\', '/');
/** The axe rules named in a failed scan's message: `[critical] <rule>: ...` (e2e/a11y/scan.ts). */
const rulesOf = (spec) => [
  ...new Set([...textOf(spec).matchAll(/\[(?:serious|critical)\] ([a-z0-9-]+):/g)].map((m) => m[1])),
];
/** Tolerated only when the search-box rule is the one and only finding of the failed scan. */
const isKnown = (spec) => {
  const rules = rulesOf(spec);
  return (
    !t00Merged &&
    fileOf(spec).endsWith(KNOWN_FILE) &&
    KNOWN_TITLES.includes(spec.title) &&
    rules.length === 1 &&
    rules[0] === KNOWN_RULE
  );
};

const passed = specs.filter((s) => statusOf(s) === 'passed');
const known = specs.filter((s) => statusOf(s) === 'failed' && isKnown(s));
const bad = specs.filter((s) => statusOf(s) !== 'passed' && !known.includes(s));
const errors = [
  ...(data.errors ?? []).map((e) => `suite error: ${String(e.message ?? e).split('\n')[0]}`),
  ...bad.map((s) => `${statusOf(s)}: ${fileOf(s)}:${s.line} "${s.title}"`),
];
if (specs.length === 0) errors.push('no test ran');

for (const s of known) console.log(`e2e-known: tolerated until T00 is merged: ${fileOf(s)} "${s.title}"`);
console.log(
  `e2e-known: ${passed.length} passed, ${known.length} tolerated (search box, T00 ${t00Merged ? 'merged' : 'not merged'}), ${bad.length} not allowed, of ${specs.length}`,
);
if (errors.length > 0) {
  console.error(`e2e-known: FAILED\n${errors.map((e) => `  ${e}`).join('\n')}`);
  process.exit(1);
}
