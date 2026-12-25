#!/usr/bin/env node
// Checks of the gates of track TUI01, part A (autobuild/plan.json). Plain Node, no dependency.
//   report <step>   the builder's report has the line "Verify: exit 0"; a review report either begins with
//                   "No changes needed." or has that line too (the reviewer changed files and ran verify)
//   shell [max kB]  reads apps/client/dist/bundle-report.json (after pnpm bundle:report); default 340
//   record <file>   a vitest JSON record without a failure, newer than the last change of code
//   suite <id>      the entry of docs/acceptance/suites.json, written by `pnpm accept:run --only <id>`: result "pass"
//                   (for a browser suite that means its full count of tests), taken after the last change of code
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';

const [what, arg] = process.argv.slice(2);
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
} else stop('usage: report <step> | shell [max kB] | record <file> | suite <id>');
