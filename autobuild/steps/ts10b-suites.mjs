// The suites check of the gates of track TS10B (autobuild/plan.json; docs/DECISIONS.md, "TS10B plan,
// 29 December 2026"). It stands in the place of a full `pnpm verify` in every step; the full run is
// made once, in TS10BS35.
//   node autobuild/steps/ts10b-suites.mjs <step> [--also=<folder>,...] [--list] [--base=<commit>]
// It runs the complete test suites of every package, app and tool folder the step changed since it
// was issued (`current.base` of autobuild/state.json, committed or not), and the isolation suites when
// a package that holds, moves or serves tenant data changed. Nothing is left out and nothing is
// judged but the exit code and Vitest's own report: a failed test, a failed file or a folder without
// a passed test fails. `--list` prints the folders and runs nothing.
//
// A green run leaves a proof, .tmp/ts10b-suites/<step>.json, with one hash over every file that can
// change the result. While the tree is still the very same, a second call accepts it, so the gate does
// not repeat the builder's run; after any change it runs again. Every gate checks the hash of this
// file, as of ts10b-tests.mjs.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';

/** The hash of ts10b-proof.mjs: every file that can change what the tests do. */
const CODE =
  'git ls-files -co --exclude-standard -- apps packages templates tools package.json vitest.config.ts' +
  ' | LC_ALL=C sort | xargs sha256sum | sha256sum | cut -c1-64';
const ISOLATION = 'packages/server/test/isolation';
/** The folders whose change can reach a tenant's data. */
const TENANT_DATA = new Set(
  ['db', 'records', 'permissions', 'config', 'jobs', 'server', 'server-admin']
    .map((name) => `packages/${name}`)
    .concat('tools/db'),
);
/** Files of the root that set up every test run, and the suites that look at them. */
const SET_UP = /^(package\.json|vitest\.config\.ts|tsconfig[^/]*\.json|\.env\.[^/]+)$/;
const SET_UP_SUITES = ['tools/db', 'tools/test'];

const run = (command, args) =>
  execFileSync(command, args, { encoding: 'utf8', maxBuffer: 1 << 28 });
const lines = (text) => text.split('\n').filter(Boolean);
const codeHash = () => run('bash', ['-c', `set -o pipefail; ${CODE}`]).trim();
const stop = (message, code = 1) => {
  console.error(message);
  process.exit(code);
};

const [step, ...rest] = process.argv.slice(2);
const option = (key) => rest.find((a) => a.startsWith(`--${key}=`))?.slice(key.length + 3);
if (!/^TS10BS\w+$/.test(step ?? '')) stop('usage: ts10b-suites.mjs <step> [--also=...]', 2);

let base = option('base');
if (base === undefined) {
  const { current } = JSON.parse(readFileSync('autobuild/state.json', 'utf8'));
  if (current?.id !== step || !current.base) stop(`${step} is not the step under way: give --base`, 2);
  base = current.base;
}

const changed = [
  ...lines(run('git', ['diff', '--name-only', '--no-renames', base, '--'])),
  ...lines(run('git', ['ls-files', '-o', '--exclude-standard'])),
];
const tests = lines(run('git', ['ls-files', '-co', '--exclude-standard'])).filter((f) =>
  /\.test\.tsx?$/.test(f),
);
const folders = new Set((option('also') ?? '').split(',').filter(Boolean));
for (const file of changed) {
  const own = /^((?:packages|apps|tools)\/[^/]+)\//.exec(file);
  if (own) folders.add(own[1]);
  else if (SET_UP.test(file)) for (const f of SET_UP_SUITES) folders.add(f);
}
if ([...folders].some((f) => TENANT_DATA.has(f))) folders.add(ISOLATION);
if (folders.has('packages/server')) folders.delete(ISOLATION);
const inside = (folder, file) => file === folder || file.startsWith(`${folder}/`);
const wanted = [...folders].filter((f) => tests.some((t) => inside(f, t))).sort();
if (rest.includes('--list')) {
  console.log(wanted.join('\n') || 'no folder with tests changed');
  process.exit(0);
}
if (wanted.length === 0) {
  console.log(`${step} changed no folder that has tests`);
  process.exit(0);
}

/** What is wrong with a finished run; empty when it is green. */
function faults(proof, code) {
  const bad = [];
  if (proof.exitCode !== 0) bad.push(`Vitest ended with exit ${proof.exitCode}`);
  if (proof.code !== code) bad.push('it is a run of other code');
  for (const f of wanted) if (!proof.folders?.includes(f)) bad.push(`${f} was not run`);
  if (!existsSync(proof.report ?? '')) return [...bad, 'Vitest wrote no report'];
  const report = JSON.parse(readFileSync(proof.report, 'utf8'));
  if (report.success !== true) bad.push('the report is not green');
  const passed = new Set();
  for (const f of report.testResults) {
    const name = relative(process.cwd(), f.name);
    const failed = f.assertionResults.filter((t) => t.status === 'failed');
    for (const t of failed) bad.push(`failed: ${name}: ${t.fullName}`);
    if (f.status !== 'passed' && failed.length === 0) bad.push(`file ${f.status}: ${name}`);
    if (f.assertionResults.some((t) => t.status === 'passed')) passed.add(name);
  }
  for (const f of wanted) {
    if (![...passed].some((name) => inside(f, name))) bad.push(`no test of ${f} passed`);
  }
  return bad;
}

const dir = '.tmp/ts10b-suites';
const file = `${dir}/${step}.json`;
const code = codeHash();
if (existsSync(file)) {
  const proof = JSON.parse(readFileSync(file, 'utf8'));
  if (faults(proof, code).length === 0) {
    console.log(`${step}: green at ${proof.at} in ${proof.seconds} s on this very code: ${proof.folders.join(' ')}`);
    process.exit(0);
  }
}

mkdirSync(dir, { recursive: true });
const report = `${dir}/${step}.report.json`;
const log = `${dir}/${step}.log`;
rmSync(file, { force: true });
rmSync(report, { force: true });
console.log(`${step}: ${wanted.join(' ')} (log: ${log})`);
const out = openSync(log, 'w');
const started = Date.now();
const { status } = spawnSync(
  'pnpm',
  // The closing slash keeps packages/server apart from packages/server-admin.
  ['exec', 'vitest', 'run', ...wanted.map((f) => `${f}/`), '--reporter=default', '--reporter=json', `--outputFile.json=${report}`],
  { stdio: ['ignore', out, out] },
);
const proof = {
  at: new Date().toISOString(),
  step,
  code,
  folders: wanted,
  exitCode: status ?? 1,
  seconds: Math.round((Date.now() - started) / 1000),
  report,
};
const bad = faults(proof, codeHash());
if (bad.length > 0) stop([...bad, `log: ${log}`].join('\n'));
writeFileSync(file, `${JSON.stringify(proof, null, 2)}\n`);
console.log(`${step}: green in ${proof.seconds} s`);
