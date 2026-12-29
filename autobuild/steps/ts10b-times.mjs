// The check of TS10BS32a (autobuild/plan.json): the suites that stand at their time limit were
// measured on this track and on `main`, and nobody helped himself with a limit or a missing case:
//   node autobuild/steps/ts10b-times.mjs <report> [--base=<commit>]
// - tools/accept is `main`'s, file by file, so no limit, floor or cap is higher than there;
// - no test file that was there when the step was issued is gone, none is skipped, and the test files
//   hold no fewer cases (calls of `it` and `test`) in all;
// - the report has for each of the four suites one line, whole runs in seconds with exit 0:
//     Time: <suite> | limit <n> | before <n> | main <n or -> | after <n>
//   `main` may be `-` only when `before` is inside the limit;
// - a suite that ends over its limit has its line in autobuild/FINDINGS.md (TS10B-F<n>) with both times.
//   When `main` is inside the limit there, the track is the cause: that fails.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const SUITES = ['test:legacy', 'kpi:k1', 'kpi:k2', 'kpi:k4'];
const LIST = 'tools/accept/suites.json';
const [file, ...rest] = process.argv.slice(2);
if (!file) {
  console.error('usage: ts10b-times.mjs <report> [--base=<commit>]');
  process.exit(2);
}
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
const lines = (text) => text.split('\n').filter(Boolean);
const bad = [];

const main = git('merge-base', 'HEAD', 'origin/main').trim();
for (const f of lines(git('diff', '--name-only', main, '--', 'tools/accept'))) {
  bad.push(`${f} is not main's`);
}
for (const f of lines(git('ls-files', '-o', '--exclude-standard', '--', 'tools/accept'))) {
  bad.push(`${f} is new`);
}

let base = rest.find((a) => a.startsWith('--base='))?.slice(7);
if (base === undefined) {
  const { current } = JSON.parse(readFileSync('autobuild/state.json', 'utf8'));
  if (current?.id !== 'TS10BS32a' || !current.base) {
    console.error('TS10BS32a is not the step under way: give --base');
    process.exit(2);
  }
  base = current.base;
}
const isTest = (f) => /^(apps|packages|tools)\/.*\.test\.tsx?$/.test(f);
const cases = (text) => (text.match(/\b(?:it|test)(?:\.\w+)*\s*\(/g) ?? []).length;
const skips = (text) => (text.match(/\.(?:skip|skipIf|runIf|todo|only)\b/g) ?? []).length;
const touched = lines(git('diff', '--name-status', '--no-renames', base, '--'))
  .map((l) => l.split('\t'))
  .filter(([, f]) => isTest(f));
const added = lines(git('ls-files', '-o', '--exclude-standard')).filter(isTest);
let casesBefore = 0;
let casesNow = 0;
const sum = (text) => {
  casesNow += cases(text);
  return skips(text);
};
for (const [status, f] of touched) {
  const old = status === 'A' ? '' : git('show', `${base}:${f}`);
  casesBefore += cases(old);
  if (!existsSync(f)) bad.push(`${f} is gone`);
  else if (sum(readFileSync(f, 'utf8')) > skips(old)) bad.push(`${f} has a new skip, runIf or only`);
}
for (const f of added) if (sum(readFileSync(f, 'utf8')) > 0) bad.push(`${f} has a skip, runIf or only`);
if (casesNow < casesBefore) bad.push(`the changed test files hold ${casesNow} cases, before ${casesBefore}`);

const report = readFileSync(file, 'utf8');
const findings = lines(readFileSync('autobuild/FINDINGS.md', 'utf8')).filter((l) => /TS10B-F\d+/.test(l));
const list = JSON.parse(readFileSync(LIST, 'utf8')).suites;
for (const id of SUITES) {
  const m = new RegExp(
    `^Time: ${id} \\| limit (\\d+) \\| before (\\d+) \\| main (\\d+|-) \\| after (\\d+)$`,
    'm',
  ).exec(report);
  if (!m) {
    bad.push(`${file} lacks the line "Time: ${id} | limit <n> | before <n> | main <n> | after <n>"`);
    continue;
  }
  const [limit, before, onMain, after] = m.slice(1).map((n) => (n === '-' ? null : Number(n)));
  if (limit !== list.find((s) => s.id === id)?.timeout) bad.push(`${id}: ${limit} s is not its limit`);
  if ((before > limit || after > limit) && onMain === null) bad.push(`${id}: not measured on main`);
  if (after <= limit || onMain === null) continue;
  if (onMain <= limit) bad.push(`${id}: ${after} s, over its limit by this track alone (main ${onMain} s)`);
  else if (!findings.some((l) => l.includes(id) && l.includes(`${after} s`) && l.includes(`${onMain} s`))) {
    bad.push(`${id}: no finding TS10B-F<n> in autobuild/FINDINGS.md with "${after} s" and "${onMain} s"`);
  }
}

if (bad.length > 0) {
  console.error(bad.join('\n'));
  process.exit(1);
}
console.log(`four suites measured; ${casesNow} cases in the changed test files, before ${casesBefore}`);
