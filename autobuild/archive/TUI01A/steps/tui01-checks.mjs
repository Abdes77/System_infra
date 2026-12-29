#!/usr/bin/env node
// Checks of the gates of track TUI01, part A (autobuild/plan.json). Plain Node, no dependency.
//   report <step>   the builder's report has the line "Verify: exit 0"; a review report either begins with
//                   "No changes needed." or has that line too (the reviewer changed files and ran verify)
//   shell [max kB]  reads apps/client/dist/bundle-report.json (after pnpm bundle:report); default 340
//   record <file>   a vitest JSON record without a failure, newer than the last change of code
//   suite <id>      the entry of docs/acceptance/suites.json, written by `pnpm accept:run --only <id>`: result "pass"
//                   (for a browser suite that means its full count of tests), taken after the last change of code
//   ours <baseline> <record> <out>   writes the baseline without the tests MAIN itself renamed or removed, for
//                   `tools/test/count.mjs --compare`: a test is left out only when it is missing from the record AND main
//                   changed its file since the baseline's commit AND the file here is main's file to the byte
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';

const [what, arg, ...more] = process.argv.slice(2);
const stop = (message) => {
  console.error(`tui01-checks: ${message}`);
  process.exit(1);
};
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
const CODE = ['packages', 'apps', 'tools', 'templates', 'package.json', 'vitest.config.ts', ':!tools/accept'];
// Stops when code changed, committed or not, after the moment `at` (ms) a record was taken.
const newerThanCode = (at, more = []) => {
  const code = [...more, ...CODE];
  const dirty = git('status', '--porcelain', '--', ...code).trim();
  if (dirty) stop(`code changed and is not in the record:\n${dirty}`);
  const last = Number(git('log', '-1', '--format=%ct', '--', ...code).trim()) * 1000;
  if (!(at > last)) stop('the record is older than the last change of code');
};
const VERIFIED = /^Verify: exit 0\s*$/m;

if (what === 'report') {
  const file = `autobuild/reports/${arg}.md`;
  if (!existsSync(file)) stop(`${file} is missing`);
  if (!VERIFIED.test(readFileSync(file, 'utf8'))) stop(`${file} has no line "Verify: exit 0"`);
  const review = `autobuild/reports/${arg}.review.md`;
  if (existsSync(review)) {
    const text = readFileSync(review, 'utf8');
    const head = text.split('\n').filter((l) => l.trim() !== '' && !l.startsWith('#'))[0] ?? '';
    if (!head.trim().startsWith('No changes needed.') && !VERIFIED.test(text)) {
      stop(`${review}: the reviewer changed files, so it needs the line "Verify: exit 0" of a full run`);
    }
  }
} else if (what === 'shell') {
  const max = Number(arg ?? 340);
  const { shellKb } = JSON.parse(readFileSync('apps/client/dist/bundle-report.json', 'utf8'));
  console.log(`shell ${shellKb} kB, at most ${max}`);
  if (!(shellKb <= max)) stop('the first load is too large');
} else if (what === 'record') {
  if (!arg || !existsSync(arg)) stop(`${arg} is missing`);
  const r = JSON.parse(readFileSync(arg, 'utf8'));
  console.log(`${r.numPassedTests} passed, ${r.numFailedTests} failed`);
  if (r.success !== true || r.numFailedTests !== 0) stop('the record has a failure');
  newerThanCode(statSync(arg).mtimeMs);
} else if (what === 'suite') {
  const entry = JSON.parse(readFileSync('docs/acceptance/suites.json', 'utf8')).find((e) => e.id === arg);
  if (!entry) stop(`docs/acceptance/suites.json has no entry ${arg}`);
  console.log(`${arg}: ${entry.result}, ${entry.seconds} s, ${entry.at}, ${JSON.stringify(entry.counts ?? {})}`);
  if (entry.result !== 'pass' || entry.exitCode !== 0) stop(`${arg} did not pass`);
  newerThanCode(Date.parse(entry.at), ['e2e', 'playwright.config.ts', 'pnpm-lock.yaml']);
} else if (what === 'ours') {
  const [record, out] = more;
  if (!arg || !record || !out) stop('ours needs <baseline> <record> <out>');
  const b = JSON.parse(readFileSync(arg, 'utf8'));
  const main = git('merge-base', 'HEAD', 'origin/main').trim();
  const names = (from, to) => new Set(git('diff', '--name-only', '--no-renames', from, ...(to ? [to] : [])).split('\n'));
  const mains = names(b.commit, main);
  const differs = names(main); // the working tree against main
  const root = `${process.cwd()}/`;
  const now = new Map();
  for (const file of JSON.parse(readFileSync(record, 'utf8')).testResults) {
    const f = file.name.startsWith(root) ? file.name.slice(root.length) : file.name;
    for (const a of file.assertionResults) {
      const key = `${f}\0${[...(a.ancestorTitles ?? []), a.title].join(' > ')}`;
      now.set(key, (now.get(key) ?? 0) + 1);
    }
  }
  let left = 0;
  const files = new Set();
  for (const [f, entry] of Object.entries(b.files)) {
    if (!mains.has(f) || differs.has(f)) continue;
    for (const [name, [count, skipped]] of Object.entries(entry.names)) {
      const have = now.get(`${f}\0${name}`) ?? 0;
      if (have >= count) continue;
      left += count - have;
      files.add(f);
      if (have === 0) delete entry.names[name];
      else entry.names[name] = [have, Math.min(skipped, have)];
    }
    entry.tests = Object.values(entry.names).reduce((n, [c]) => n + c, 0);
    entry.skipped = Object.values(entry.names).reduce((n, [, s]) => n + s, 0);
    if (entry.tests === 0) delete b.files[f];
  }
  b.tests = Object.values(b.files).reduce((n, e) => n + e.tests, 0);
  b.skipped = Object.values(b.files).reduce((n, e) => n + e.skipped, 0);
  writeFileSync(out, JSON.stringify(b));
  console.log(`main ${main.slice(0, 9)} itself renamed or removed ${left} tests of the baseline in ${files.size} files:`);
  for (const f of [...files].sort()) console.log(`  ${f}: ${git('log', '-1', '--format=%h %s', main, '--', f).trim()}`);
} else stop('usage: report <step> | shell [max kB] | record <file> | suite <id> | ours <baseline> <record> <out>');
