// Track TVSP2, planner's check (not a builder file; protected in every step).
// node autobuild/checks/baseline-refresh.mjs --old <step or commit>
// A new tools/test/count-baseline.json must not hide a test this track lost. This compares it with
// the older one (`--old TVSP2S05b`: as that step last committed it; `--old HEAD`: as committed) and
// accepts a difference only when main itself made it:
// - a file of the old baseline that the new one does not have: only when the file exists neither
//   here nor in the last merged main (main deleted or renamed it). A file that exists but was not
//   collected is a loss;
// - a test name that is gone, or that is newly skipped: only when the file is main's own version
//   (this track did not change it), or main's version does not hold the test's title either.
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
    if (unchanged || !(mainText(f) ?? '').includes(name.split(' > ').at(-1))) accepted.push(`${what} (main's own change)`);
    else lost.push(what);
  }
}
for (const a of accepted) console.log(a);
if (lost.length) {
  console.error(`baseline-refresh: the new baseline would hide ${lost.length} lost tests:\n  ${lost.join('\n  ')}`);
  process.exit(1);
}
const size = (b) => `${Object.keys(b.files).length} files, ${b.tests} tests`;
console.log(`baseline-refresh ok: ${size(old)} at ${from} -> ${size(now)}; ${accepted.length} differences, each main's own`);
