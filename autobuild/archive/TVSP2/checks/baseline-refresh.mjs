// Track TVSP2, planner's check (not a builder file; protected in every step).
// node autobuild/checks/baseline-refresh.mjs --old <step or commit> [--main <report>]
// A new tools/test/count-baseline.json must not hide a test this track lost. This compares it with
// the older one (`--old TVSP2S05b`: as that step last committed it; `--old HEAD`: as committed) and
// accepts a difference only when main itself made it:
// - a file of the old baseline that the new one does not have: only when the file exists neither
//   here nor in the last merged main (main deleted or renamed it). A file that exists but was not
//   collected is a loss;
// - a test name that is gone, or that is newly skipped: only when the file is main's own version
//   (this track did not change it), or main's version does not hold the test's title either.
// `--main <report>`: main's real list of tests, vitest's JSON report of a run that only collects, made
// in a worktree of the merged main (`git worktree add --detach <dir> <main>`, `pnpm install`,
// `vitest run -t '^$no-test-has-this-name^' --reporter=json --outputFile.json=<report>`). A name is then
// main's own change exactly when that list does not hold it either (file, whole name and how often),
// not when its last title is missing from main's text, which a longer title or a renamed `describe`
// answers wrongly; and every test of that list must be in the new baseline: none of main's is lost.
// The report must hold every test file of the merged main that a run collects (all but the slow, the
// standby and the pending contract tests), each with at least one test: an empty or partial one fails.
// Names skipped now that the old baseline did not have as skipped are listed, main's new ones too: a
// report that only collects cannot say what main skips.
// Prints every difference it accepts, then `baseline-refresh ok: …`; exits 1 on a loss.
//
// After a later merge of main: run the tests, `node tools/test/count.mjs --write
// tools/test/count-baseline.json <reports>`, this check with `--old HEAD`, then commit with the
// subject `TVSP2: count baseline refreshed after merge of main <sha>` (guards.mjs reads it).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { planBase, stepCommits } from './base.mjs';

const i = process.argv.indexOf('--old');
const from = i > 0 ? process.argv[i + 1] : null;
if (!from) {
  console.error('usage: node autobuild/checks/baseline-refresh.mjs --old <step or commit>');
  process.exit(2);
}
const FILE = 'tools/test/count-baseline.json';
const git = (args) => spawnSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 29 });
const rev = /^TVSP2S\d+[a-z]*$/.test(from) ? stepCommits(from)[0] : from;
const shown = rev ? git(['show', `${rev}:${FILE}`]) : { status: 1 };
if (shown.status !== 0) {
  console.error(`baseline-refresh: no ${FILE} at ${from}`);
  process.exit(1);
}
const old = JSON.parse(shown.stdout);
const now = JSON.parse(readFileSync(FILE, 'utf8'));
const base = planBase();
const inMain = new Map();
const mainText = (f) => {
  if (!inMain.has(f)) {
    const r = git(['show', `${base}:${f}`]);
    inMain.set(f, r.status === 0 ? r.stdout : null);
  }
  return inMain.get(f);
};
const lost = [];
const accepted = [];

/** Main's own tests by file and whole name, from the report of `--main`; null without it. */
const m = process.argv.indexOf('--main');
const mains = m > 0 ? new Map() : null;
if (mains) {
  const tracked = new Set(git(['ls-tree', '-r', '--name-only', base]).stdout.split('\n'));
  for (const t of JSON.parse(readFileSync(process.argv[m + 1], 'utf8')).testResults) {
    const parts = t.name.split('/');
    const at = parts.findIndex((_, k) => tracked.has(parts.slice(k).join('/')));
    if (at < 0 || t.status === 'failed') {
      lost.push(`--main: ${t.name} ${at < 0 ? `is no file of ${base.slice(0, 12)}` : 'could not be collected'}`);
      continue;
    }
    const names = new Map();
    for (const a of t.assertionResults ?? []) {
      const name = [...(a.ancestorTitles ?? []), a.title].join(' > ');
      names.set(name, (names.get(name) ?? 0) + 1);
    }
    mains.set(parts.slice(at).join('/'), names);
  }
  const pending = JSON.parse(git(['show', `${base}:tools/contract-pending.json`]).stdout);
  const wanted = [...tracked].filter(
    (f) =>
      /^(packages|apps|tools)\/.*\.test\.tsx?$/.test(f) &&
      !/\.(slow|replica)\.test\.tsx?$/.test(f) &&
      !pending.some((x) => f === x || f.startsWith(`${x}/`)),
  );
  if (!wanted.length) lost.push(`--main: no test file found in ${base.slice(0, 12)}`);
  for (const f of wanted) if (!mains.get(f)?.size) lost.push(`--main: the report has no test of ${f}`);
  for (const [f, names] of mains)
    for (const [name, n] of names)
      if ((now.files[f]?.names[name]?.[0] ?? 0) < n) lost.push(`a test of main is missing: ${f} > ${name}`);
}
for (const [f, was] of Object.entries(old.files)) {
  const is = now.files[f];
  if (!is) {
    if (existsSync(f)) lost.push(`${f} exists but was not collected`);
    else if (mainText(f) !== null) lost.push(`${f} was deleted by this track`);
    else accepted.push(`file gone in main: ${f} (${was.tests} tests)`);
    continue;
  }
  const unchanged = existsSync(f) && mainText(f) === readFileSync(f, 'utf8');
  for (const [name, [n, s]] of Object.entries(was.names)) {
    const [cn, cs] = is.names[name] ?? [0, 0];
    if (cn >= n && cs <= s) continue;
    const what = `${cn < n ? 'name gone' : 'newly skipped'}: ${f} > ${name}`;
    const own = mains && cn < n ? (mains.get(f)?.get(name) ?? 0) <= cn : !(mainText(f) ?? '').includes(name.split(' > ').at(-1));
    if (unchanged || own) accepted.push(`${what} (main's own change)`);
    else lost.push(what);
  }
}
for (const a of accepted) console.log(a);
for (const [f, is] of Object.entries(now.files))
  for (const [name, [, skipped]] of Object.entries(is.names))
    if (skipped > (old.files[f]?.names[name]?.[1] ?? 0)) console.log(`skipped, not in the old baseline: ${f} > ${name}`);
if (lost.length) {
  console.error(`baseline-refresh: the new baseline would hide ${lost.length} lost tests:\n  ${lost.join('\n  ')}`);
  process.exit(1);
}
const size = (b) => `${Object.keys(b.files).length} files, ${b.tests} tests`;
if (mains) {
  const tests = [...mains.values()].flatMap((names) => [...names.values()]).reduce((a, b) => a + b, 0);
  console.log(`baseline-refresh: main ${base.slice(0, 12)} has ${mains.size} files, ${tests} tests, all in the new baseline`);
}
console.log(`baseline-refresh ok: ${size(old)} at ${from} -> ${size(now)}; ${accepted.length} differences, each main's own`);
