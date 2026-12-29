// The proof check of two suites of track TS10B that stand outside the acceptance list
// (tools/accept/suites.json is full for good: board order 764, 3). Each command leaves a proof of its
// last run under .tmp/, and the gates (autobuild/plan.json) judge it here:
//   node autobuild/steps/ts10b-proof.mjs moved|rehearse [--partial] [--since=<time>]
//     [--other-code] [--wall=<report>]
// `moved` is `pnpm test:moved` (.tmp/test-moved.json with Vitest's own JSON reports), `rehearse` is
// `pnpm rehearse:typemove` (.tmp/ts10b-rehearse.json). A proof passes when the run ended with exit 0,
// did all it should, ran on the very files of the tree as it is now, and ended after `--since`.
// `--partial`: a run of some folders is enough. `--other-code`: the files may differ (a wall time).
// `--wall=<report>`: the report has the line `Wall time: <command> <n> s` with about that time.
// Every gate checks the hash of this file, as of ts10b-tests.mjs.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';

/** What `code` of a proof is: one hash over every file that can change what the two commands do. */
const CODE =
  'git ls-files -co --exclude-standard -- apps packages templates tools package.json vitest.config.ts' +
  ' | LC_ALL=C sort | xargs sha256sum | sha256sum | cut -c1-64';
const PROOFS = {
  moved: { file: '.tmp/test-moved.json', command: 'test:moved' },
  rehearse: { file: '.tmp/ts10b-rehearse.json', command: 'rehearse:typemove' },
};
/** The folders of a whole `pnpm test:moved`, and those it runs again with every field indexed. */
const FOLDERS = [
  'packages/records/test/',
  'packages/permissions/test/contract/',
  'packages/permissions/test/matrix/',
  'packages/server/test/isolation/',
];
const INDEXED = ['packages/records/test/contract/', 'packages/permissions/test/contract/'];
const MIN_PASSED = 5000;

const [name, ...rest] = process.argv.slice(2);
const has = (key) => rest.includes(`--${key}`);
const option = (key) => rest.find((a) => a.startsWith(`--${key}=`))?.slice(key.length + 3);
const proofOf = PROOFS[name];
if (!proofOf) {
  console.error('usage: ts10b-proof.mjs moved|rehearse [--partial] [--since=<time>] ...');
  process.exit(2);
}
const { file, command } = proofOf;
if (!existsSync(file)) {
  console.error(`${file} is missing: run pnpm ${command} to its end`);
  process.exit(1);
}

const bad = [];
const proof = JSON.parse(readFileSync(file, 'utf8'));
if (proof.exitCode !== 0) bad.push(`the run ended with exit ${proof.exitCode}`);
if (!(proof.seconds > 0)) bad.push('no wall time');
if (Number.isNaN(Date.parse(proof.at))) bad.push('no time of its end');
const since = option('since');
if (since !== undefined) {
  if (Number.isNaN(Date.parse(since))) bad.push(`--since="${since}" is no time`);
  else if (!(Date.parse(proof.at) > Date.parse(since))) bad.push(`it is older than ${since}`);
}
if (!has('other-code')) {
  const code = execFileSync('bash', ['-c', CODE], { encoding: 'utf8' }).trim();
  if (proof.code !== code) bad.push('it is a run of other code');
}

if (name === 'moved') {
  const runs = Array.isArray(proof.runs) ? proof.runs : [];
  const seen = { plain: new Set(), indexed: new Set() };
  let passed = 0;
  for (const { report, indexed } of runs) {
    if (!existsSync(report)) {
      bad.push(`${report} is missing`);
      continue;
    }
    const json = JSON.parse(readFileSync(report, 'utf8'));
    if (json.success !== true || json.numFailedTests !== 0) bad.push(`${report} is not green`);
    passed += json.numPassedTests;
    for (const f of json.testResults) {
      seen[indexed === true ? 'indexed' : 'plain'].add(relative(process.cwd(), f.name));
    }
  }
  if (passed === 0) bad.push('no test passed');
  if (!has('partial')) {
    const lacks = (set, folder) => ![...set].some((f) => f.startsWith(folder));
    for (const folder of FOLDERS) if (lacks(seen.plain, folder)) bad.push(`${folder} did not run`);
    for (const folder of INDEXED) {
      if (lacks(seen.indexed, folder)) bad.push(`${folder} did not run with every field indexed`);
    }
    if (passed < MIN_PASSED) bad.push(`only ${passed} tests passed, at least ${MIN_PASSED} expected`);
  }
} else {
  const r = proof.result ?? {};
  for (const [key, ok, want] of [
    ['requests', r.requests >= 5000, 'at least 5,000'],
    ['afterSwitch', r.afterSwitch >= 1000, 'at least 1,000'],
    ['failed', r.failed === 0, '0'],
    ['lostWrites', r.lostWrites === 0, '0'],
    ['lostEvents', r.lostEvents === 0, '0'],
    ['doubleEvents', r.doubleEvents === 0, '0'],
    ['refused', r.refused >= 0 && r.refused <= r.refusedAllowed, `at most ${r.refusedAllowed}`],
  ]) {
    if (!ok) bad.push(`${key} is ${r[key]}, ${want} asked for`);
  }
}

const wall = option('wall');
if (wall !== undefined) {
  const text = existsSync(wall) ? readFileSync(wall, 'utf8') : '';
  const line = new RegExp(`^Wall time: ${command} (\\d+) s`, 'm').exec(text);
  const n = Number(line?.[1]);
  if (!line) bad.push(`${wall} lacks the line "Wall time: ${command} <n> s"`);
  else if (!(n >= proof.seconds / 2 && n <= proof.seconds * 2)) {
    bad.push(`${wall} says ${n} s, the run took ${proof.seconds} s`);
  }
}

if (bad.length > 0) {
  console.error(`${file}, the proof of pnpm ${command}: ${bad.join('; ')}`);
  process.exit(1);
}
console.log(`pnpm ${command}: passed at ${proof.at} in ${proof.seconds} s`);
