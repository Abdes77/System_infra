// The one full run of `pnpm verify` a step of track TIMPVN owes, and its proof for the gate.
//   node autobuild/steps/gate.mjs full  <step> [--fresh]            run it (20 to 70 minutes: in the background)
//   node autobuild/steps/gate.mjs proof <step> <step before> <test file>...   what the gate reads
// `full` notes the shared files, cleans the test database (--fresh: makes it new), runs verify on three
// CPUs to its end, copies the results and prints the line for the report. It raises no limit.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';

const [mode, step, ...rest] = process.argv.slice(2);
if (!['full', 'proof'].includes(mode) || !/^TIMPVNS\d\d[a-z]?$/.test(step ?? '')) {
  console.error('usage: gate.mjs full <step> [--fresh] | gate.mjs proof <step> <step before> <test file>...');
  process.exit(2);
}
const S = 'packages/server/src';
const T = 'packages/server/test';
/** Files other tracks' tests read: a change after the full run asks for a new one. */
const SHARED = [
  `${S}/connectors/types/index.ts`,
  `${S}/connectors/types/notion.ts`,
  `${S}/intake/sources/index.ts`,
  'packages/config/src/features.ts',
  'packages/i18n/locales/en.json',
  'packages/i18n/locales/ar-XB.json',
  'packages/api-contract/test/contract.test.ts',
  `${T}/connectors/registry.test.ts`,
  `${T}/intake/sources/registry.test.ts`,
];
/** The track's other files, its tests too: a change after the run is named in the report. */
const OWN = [
  ...['notion', 'notion-cells', 'notion-ids', 'notion-lists', 'notion-window'].map((f) => `${S}/intake/sources/${f}.ts`),
  `${T}/intake/sources/fakes/notion.ts`,
  ...['connector', 'fake', 'cells', 'window', 'fake-tables', 'lists', 'harden'].map(
    (f) => `${T}/intake/sources/notion-${f}.test.ts`,
  ),
  `${T}/intake/sources/notion.test.ts`,
  `${T}/live/intake-notion.live.test.ts`,
];
const base = `.tmp/notion-verify-${step}`;
const hash = (f) => (existsSync(f) ? execFileSync('git', ['hash-object', f], { encoding: 'utf8' }).trim() : 'none');
const hashes = (files) => Object.fromEntries(files.map((f) => [f, hash(f)]));

if (mode === 'full') {
  mkdirSync('.tmp', { recursive: true });
  for (const end of ['txt', 'json']) rmSync(`${base}.${end}`, { force: true });
  writeFileSync(`${base}.sha.json`, JSON.stringify(hashes([...SHARED, ...OWN]), null, 1));
  const must = (cmd, args) => {
    const r = spawnSync(cmd, args, { stdio: 'inherit' });
    if (r.status !== 0) {
      console.error(`gate.mjs: ${cmd} ${args.join(' ')} failed; verify was not started`);
      process.exit(1);
    }
  };
  if (rest.includes('--fresh')) {
    must('su', ['postgres', '-c', 'psql -c "drop database if exists erp_test"']);
    must('pnpm', ['db:setup']);
    must('pnpm', ['db:migrate']);
  } else must('pnpm', ['exec', 'tsx', 'tools/db/prune-test-tenants.mjs', '--all']);
  const from = Date.now();
  const run = spawnSync('taskset', ['-c', '0-2', 'pnpm', 'verify'], { stdio: 'inherit' });
  const line = `Verify: exit ${run.status ?? 1} in ${Math.round((Date.now() - from) / 1000)} s`;
  if (existsSync('.tmp/verify/vitest.json') && statSync('.tmp/verify/vitest.json').mtimeMs >= from) {
    copyFileSync('.tmp/verify/vitest.json', `${base}.json`);
  }
  writeFileSync(`${base}.txt`, `${line}\n`);
  console.log(line);
  process.exit(run.status ?? 1);
}

const [before, ...files] = rest;
const bad = [];
try {
  const j = JSON.parse(readFileSync(`${base}.json`, 'utf8'));
  const noted = JSON.parse(readFileSync(`${base}.sha.json`, 'utf8'));
  const now = hashes([...SHARED, ...OWN]);
  for (const f of SHARED) if (now[f] !== noted[f]) bad.push(`${f} changed since the full run: run it again`);
  if (!(j.numTotalTests >= 63_000)) bad.push(`only ${j.numTotalTests} tests: not a full run`);
  if (j.success !== true || j.numFailedTests !== 0 || j.testResults.some((f) => f.status !== 'passed')) {
    bad.push('a file failed');
  }
  for (const f of files) {
    if (!j.testResults.some((r) => String(r.name).endsWith(`/${f}`) && r.status === 'passed')) {
      bad.push(`no passing entry for ${f}`);
    }
  }
  if (!(j.startTime >= statSync(`${base}.sha.json`).mtimeMs)) bad.push('the run began before the files were noted');
  const log = ['log', '-1', '--format=%ct', '-E', `--grep=^${before}[a-z]?: `];
  const at = Number(execFileSync('git', log, { encoding: 'utf8' }));
  if (!(at > 0 && j.startTime > at * 1000)) bad.push(`the run is older than the last commit of ${before}`);
  const report = readFileSync(`autobuild/reports/${step}.md`, 'utf8');
  const line = /^Verify: exit 0 in \d+ s$/m.exec(readFileSync(`${base}.txt`, 'utf8'))?.[0];
  if (line === undefined) bad.push(`${base}.txt has no line "Verify: exit 0 in <s> s"`);
  else if (!report.split(/\r?\n/).includes(line)) bad.push(`the report has no line "${line}"`);
  for (const f of OWN) {
    if (now[f] !== noted[f] && !report.includes(f)) bad.push(`${f} changed after the run and the report does not name it`);
  }
} catch (error) {
  bad.push(`the proof cannot be read: ${error.message}`);
}
if (bad.length > 0) {
  console.error(bad.join('\n'));
  process.exit(1);
}
console.log('full run proved');
