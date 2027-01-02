// The long tests of the steps of track TOF1 that touch what uses `@erp/db` (orders 1263, 1031 and
// 1214; docs/DECISIONS.md, TOF1S01a): one part of all tests of the four packages below, every Vitest
// project. `node autobuild/steps/tof1-gate.mjs <part>/<parts>`; `--list` only says what it would do.
//
// autobuild/ab.mjs has one list of checks for both phases of a step:
// - after the build the work is uncommitted (`cmdGate` commits it once these checks passed): always
//   everything runs, whatever changed;
// - after the review HEAD is `current.built` of autobuild/state.json, the tree these tests passed on,
//   and only the review's own changes are on top. They are compared with that commit, new and deleted
//   files counted, committed or not. The four packages use each other's code in their tests (db takes
//   from server and server-admin, server from server-admin), so one changed file of code runs all four.
//   A changed text runs the packages that read it; nothing of either kind runs nothing and says so.
// Whatever cannot be told for certain runs everything.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const PACKAGES = ['packages/server', 'packages/server-admin', 'packages/api-contract', 'packages/db'];
/** What ab.mjs and the review write about the step itself; no test reads it. */
const OWN_FILES = /^autobuild\/(state\.json|reports\/TOF1S[0-9a-z]+(\.review)?\.md|failed\/TOF1S[^/]+\.patch)$/;
const TEXT = /^(docs|autobuild)\/.+\.md$/;

const [part = '', ...rest] = process.argv.slice(2);
const [, n, count] = /^([1-9]\d*)\/([1-9]\d*)$/.exec(part) ?? [];
if (!n || Number(n) > Number(count)) {
  console.error('tof1-gate: say which part, for example 1/6');
  process.exit(2);
}

/** The output of a git command; `ok` lists the exit codes that are an answer. */
function git(args, ok = [0]) {
  const r = spawnSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 1 << 28,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
  });
  if (r.error || !ok.includes(r.status)) throw new Error(`git ${args[0]} did not answer`);
  return r.stdout;
}
const names = (text) => text.split('\0').filter(Boolean);

/** The packages whose files name this text in quotes, or at the end of a template. */
function readersOf(file) {
  const name = basename(file).replace(/[^A-Za-z0-9_-]/g, '\\$&');
  const pattern = `(${name}['"]|\\$\\{[^\`]*${name}\`)`;
  const hits = names(git(['grep', '-lzE', '--untracked', pattern, '--', 'packages', 'tools', ':!tools/checks'], [0, 1]));
  const own = PACKAGES.filter((p) => hits.some((h) => h.startsWith(`${p}/`)));
  // Read by a helper elsewhere: which of the four use that helper is not known.
  const helper = (h) => /\.(ts|tsx|mjs|js)$/.test(h) && !/\.test\.tsx?$/.test(h);
  return hits.some((h) => helper(h) && !PACKAGES.some((p) => h.startsWith(`${p}/`))) ? PACKAGES : own;
}

function decide() {
  const all = (why) => ({ run: PACKAGES, why });
  try {
    const current = JSON.parse(readFileSync('autobuild/state.json', 'utf8')).current;
    if (current?.phase !== 'review') return all(`phase ${current?.phase ?? 'unknown'}: everything runs`);
    if (!/^[0-9a-f]{40}$/.test(current.built ?? '')) return all('the built commit is not known');
    const changed = [
      ...names(git(['diff', '--name-only', '--no-renames', '-z', current.built, '--'])),
      ...names(git(['ls-files', '--others', '--exclude-standard', '-z'])),
    ].filter((f) => !OWN_FILES.test(f));
    const code = changed.filter((f) => !TEXT.test(f));
    if (code.length) return all(`the review of ${current.id} changed ${code.join(', ')}`);
    const read = new Map(changed.map((f) => [f, readersOf(f)]));
    const run = PACKAGES.filter((p) => [...read.values()].some((r) => r.includes(p)));
    const texts = `only texts (${changed.join(', ')})`;
    const since = `since the build ${current.built.slice(0, 10)}, on which these tests passed`;
    return run.length
      ? { run, why: `the review of ${current.id} changed ${texts} ${since}; these packages read them` }
      : { run, why: `the review of ${current.id} changed nothing that these tests run or read${changed.length ? ` (texts: ${changed.join(', ')})` : ''} ${since}` };
  } catch (e) {
    return all(`it could not be told what changed (${e.message})`);
  }
}

const { run, why } = decide();
if (!run.length) {
  console.log(`tof1-gate ${part}: skipped. ${why}.`);
  process.exit(0);
}
console.log(`tof1-gate ${part}: runs ${run.join(', ')}. ${why}.`);
if (rest.includes('--list')) process.exit(0);
spawnSync('pg_ctlcluster', ['16', 'main', 'start'], { stdio: 'ignore' });
const r = spawnSync('pnpm', ['test', ...run.map((p) => `${p}/`), '--shard', part], { stdio: 'inherit' });
process.exit(r.status ?? 1);
