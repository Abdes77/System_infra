#!/usr/bin/env node
// Checks of the gates of track TUI01, part B (autobuild/plan.json). Plain Node, no dependency.
//   full <step>     FOR THE TRACK SESSION: runs `pnpm verify` whole and records it: .tmp/<step>-full.json (exit code, seconds,
//                   vitest's counts, a hash of all code as it stands, earlier runs), .tmp/<step>-full.log, .tmp/<step>-vitest.json
//   full-ok <step> [after-review] [or <other step>]   that record has exit 0, belongs to this vitest record and to the code as it
//                   stands now. With "after-review" the gate of the BUILD does not ask yet: the phase comes from
//                   autobuild/state.json, so a review report of an earlier attempt changes nothing; without a state of this step
//                   the review report's presence decides. With "or" the other step's record counts too and is copied
//   github <step>   FOR THE TRACK SESSION (order 1031 of the board): takes GitHub's run on the pushed HEAD as the full run of <step>:
//                   every job of a pull request (JOBS) ended with success on that very commit. Writes the same record as `full`,
//                   with the commit in place of vitest's record; only group-ok reads it
//   group-ok <last step of a group>   the group's last finished step (autobuild/state.json) has a green full run whose code is that
//                   of its own last commit or of a later one. Asked by the first steps of the next group, and by the track
//                   session before `ab.mjs next` and before `ab.mjs finish`: a dropped or blocked last step proves nothing
//   light           typecheck, lint and check side by side; fails when one of them does
//   baseline <commit>   .tmp/tui01-baseline.json is of that commit, has exactly the tests and files that
//                   autobuild/handoff/TUI01/tui01b-baseline.txt names ("commit tests files") and the content of the .json.gz
//                   beside it, which must be there; a lost .tmp file comes back from it
//   report <step> <last>   the builder's report has the line "Verify: by <last>", or, for the last step of its verify group,
//                   "Verify: after review". A review report has a line "Ran: <commands>"
//   shell <step>    apps/client/dist/bundle-report.json (after pnpm bundle:report): at most 350 kB; the "after" of the line
//                   "Shell: <before> -> <after> kB" (the review's, else the report's) is this build's; the rise over the
//                   "after" of the last step that is done (state.json), or over a later shell-now, stays within its budget
//   shell-now       FOR THE TRACK SESSION, after a merge or a repair between two steps: reads the first load and keeps it as
//                   the next step's "before"
//   signin-suite <step> <n>   the report's line "Sign-in suite: <n values> s", and one run now, each at most 420 s
//   suite <id>      the entry of docs/acceptance/suites.json, written by `pnpm accept:run --only <id>`: result "pass"
//                   (for a browser suite that means its full count of tests), taken after the last change of code
//   ours <baseline> <record> <out>   writes the baseline without the tests MAIN itself renamed or removed, for
//                   `tools/test/count.mjs --compare`: a test is left out only when it is missing from the record AND main
//                   changed its file since the baseline's commit AND the file here is main's file to the byte
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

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
// Another command is for the self-test on made-up data only: a gate, without the variable, refuses such a record.
const FULL = process.env.TUI01_FULL_COMMAND ?? 'pnpm verify';
// The jobs of .github/workflows/ci.yml that a pull request runs; `verify` and `e2e` are green only when the others are.
const JOBS = ['static', /^tests\b/, 'verify', /^browser\b/, 'second-factor', 'e2e'];
const GITHUB = 'GitHub: every job of the pull request';
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const same = (a, b) => Math.abs(a - b) <= 0.1;
const full = (step) => ({ json: `.tmp/${step}-full.json`, log: `.tmp/${step}-full.log`, vitest: `.tmp/${step}-vitest.json` });
const shaOf = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

// Everything a full verify reads that a step may change: the hash of a list "mode blob path", taken from the working tree
// (uncommitted and new files included) through a temporary index, so the repository's own index stays as it is, or from a
// commit. Both give the same list for the same code. Reports, documents, acceptance records and the plan are left out.
const TREE_DIRS = ['packages', 'apps', 'tools', 'templates', 'e2e', 'contracts', 'patches', '.github', 'docs/contracts'];
const inTree = (path) =>
  path.includes('/') ? !path.startsWith('tools/accept/') && TREE_DIRS.some((d) => path.startsWith(`${d}/`)) : !path.endsWith('.md');
const hashOf = (entries) => {
  const kept = entries.filter(([, , path]) => inTree(path)).map((e) => e.join(' '));
  if (kept.length === 0) stop('no code found: run this in the root of the repository');
  return createHash('sha256').update(kept.sort().join('\0')).digest('hex');
};
const treeHash = () => {
  mkdirSync('.tmp', { recursive: true });
  const index = `${process.cwd()}/.tmp/tui01-index-${process.pid}`;
  const env = { ...process.env, GIT_INDEX_FILE: index };
  const run = (...args) => execFileSync('git', args, { encoding: 'utf8', env, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    run('read-tree', 'HEAD');
    run('add', '--all');
    const list = run('ls-files', '-s', '-z').split('\0').filter(Boolean);
    return hashOf(list.map((l) => [l.slice(0, 6), l.slice(7, l.indexOf(' ', 7)), l.slice(l.indexOf('\t') + 1)]));
  } finally {
    rmSync(index, { force: true });
    rmSync(`${index}.lock`, { force: true });
  }
};
const commitHash = (commit) => {
  const text = execFileSync('git', ['ls-tree', '-r', '-z', commit], { encoding: 'utf8', maxBuffer: 1 << 28 });
  const list = text.split('\0').filter(Boolean);
  return hashOf(list.map((l) => [l.slice(0, 6), l.slice(l.indexOf(' ', 7) + 1, l.indexOf('\t')), l.slice(l.indexOf('\t') + 1)]));
};
// What ab.mjs wrote about the steps; null without a run.
const state = () => {
  try {
    return readJson('autobuild/state.json');
  } catch {
    return null;
  }
};
const HANDOFF = 'autobuild/handoff/TUI01';
// Why the record of `step` does not prove the code as it stands; null when it does.
const unproven = (step, tree) => {
  const { json, vitest } = full(step);
  if (!existsSync(json)) return `${json} is missing: the track session runs "full ${step}"`;
  const r = readJson(json);
  if (r.command !== FULL) return `${json} is of "${r.command}", not of "${FULL}"`;
  if (r.exitCode !== 0) return `the full run of ${step} ended with exit ${r.exitCode} (${full(step).log})`;
  if (r.tree !== tree) return `the code changed since the full run of ${step} (${r.at}): the track session runs "full" again`;
  if (!existsSync(vitest) || shaOf(vitest) !== r.vitestSha) return `${vitest} is not the record of that run`;
  return null;
};
// The verify groups, each named by its last step (TUI01B-DESIGN.md, section 7).
const GROUPS = {
  S12: ['S10', 'S11', 'S11b', 'S12'],
  // One whole run for the steps of the former groups 2 and 3 (orders 159 and 1123 of the board).
  S20: ['S13', 'S14', 'S14b', 'S14c', 'S15', 'S17', 'S17b', 'S18', 'S19', 'S20'],
  S21: ['S21'],
  S23: ['S22', 'S23'],
};
// The kB a step may add to the client's first load, in the order of the plan (TUI01B-DESIGN.md, section 7); S11 to S21 together 2.9.
const BUDGET = { S10: 0.4, S11: 0, S11b: 0.4, S12: 0.2, S13: 0.2, S14: 0.4, S14b: 0.2, S15: 0.3, S17: 0.2, S18: 0.1, S19: 0.2, S20: 0.5, S21: 0.2 };
// The first load of the start commit with main 67c333883b was read as 347.96 kB; S10 states its own reading, which must lie there.
const START = [347.5, 348.4];
const SHELL_NOW = `${HANDOFF}/shell-now.json`;
// The "Shell:" line of a step: of its review when `review`, else of its report.
const shellLine = (step, review) => {
  for (const file of [...(review ? [`autobuild/reports/${step}.review.md`] : []), `autobuild/reports/${step}.md`]) {
    const line = existsSync(file) ? readFileSync(file, 'utf8').match(/^Shell: ([\d.]+) -> ([\d.]+) kB\s*$/m) : null;
    if (line) return { before: Number(line[1]), after: Number(line[2]), file };
  }
  return null;
};
// The steps with a budget that ab.mjs calls done, in the order of the plan. A blocked step's report stays, its work does not.
const doneSteps = (steps = {}) => Object.keys(BUDGET).filter((k) => steps[`TUI01${k}`]?.status === 'done');

if (what === 'full') {
  if (!arg) stop('full needs <step>');
  const { json, log, vitest } = full(arg);
  const earlier = existsSync(json) ? (({ earlier: before = [], ...last }) => [...before, last])(readJson(json)) : [];
  const tree = treeHash();
  rmSync(json, { force: true });
  rmSync(vitest, { force: true });
  const at = new Date().toISOString();
  const out = openSync(log, 'w');
  const { status, signal } = spawnSync(FULL, { shell: true, stdio: ['ignore', out, out] });
  closeSync(out);
  const seconds = Math.round((Date.now() - Date.parse(at)) / 1000);
  let exitCode = status ?? 1;
  const record = '.tmp/verify/vitest.json';
  let counts = null;
  let vitestSha = null;
  if (existsSync(record)) {
    const r = readJson(record);
    counts = { passed: r.numPassedTests, failed: r.numFailedTests, pending: r.numPendingTests ?? 0, total: r.numTotalTests };
    copyFileSync(record, vitest);
    vitestSha = shaOf(vitest);
  } else if (exitCode === 0) exitCode = 1; // a green run without its record proves nothing
  const changed = treeHash() !== tree;
  if (changed) exitCode = exitCode || 1;
  const text = `${JSON.stringify({ step: arg, command: FULL, at, seconds, exitCode, signal, tree, changedWhileRunning: changed, counts, vitestSha, earlier }, null, 2)}\n`;
  writeFileSync(json, text);
  mkdirSync(HANDOFF, { recursive: true });
  writeFileSync(`${HANDOFF}/${arg}-full.json`, text);
  console.log(`full ${arg}: exit ${exitCode}, ${seconds} s, ${JSON.stringify(counts)}, code ${tree.slice(0, 12)}${changed ? ', THE CODE CHANGED WHILE IT RAN' : ''}; ${log}`);
  process.exit(exitCode === 0 ? 0 : 1);
} else if (what === 'full-ok') {
  if (!arg) stop('full-ok needs <step>');
  if (more.includes('after-review')) {
    const current = state()?.current;
    const building = current?.id === arg ? current.phase === 'build' : !existsSync(`autobuild/reports/${arg}.review.md`);
    if (building) {
      console.log(`${arg}: the full run comes after the review; this gate does not ask for it`);
      process.exit(0);
    }
  }
  const other = more.includes('or') ? more[more.indexOf('or') + 1] : null;
  const tree = treeHash();
  const why = unproven(arg, tree);
  if (why) {
    const whyOther = other ? unproven(other, tree) : 'none';
    if (whyOther) stop(other ? `${why}; ${whyOther}` : why);
    for (const key of ['json', 'vitest', 'log']) if (existsSync(full(other)[key])) copyFileSync(full(other)[key], full(arg)[key]);
    console.log(`${arg}: the full run of ${other} was made on this very code`);
  }
  const r = readJson(full(arg).json);
  console.log(`full run: exit 0, ${r.seconds} s, ${JSON.stringify(r.counts)}, code ${tree.slice(0, 12)}`);
} else if (what === 'github') {
  if (!arg) stop('github needs <step>');
  const commit = git('rev-parse', 'HEAD').trim();
  const pushed = git('rev-parse', '@{u}').trim();
  if (commit !== pushed) stop(`HEAD ${commit.slice(0, 9)} is not what is pushed (${pushed.slice(0, 9)})`);
  const answer = execFileSync('gh', ['api', `repos/Abdes77/System_infra/commits/${commit}/check-runs?per_page=100&filter=latest`], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const all = JSON.parse(answer).check_runs.filter((r) => r.app?.slug === 'github-actions');
  const named = (job) => all.filter((r) => (typeof job === 'string' ? r.name === job : job.test(r.name)));
  const missing = JOBS.filter((job) => named(job).length === 0);
  if (missing.length) stop(`GitHub has no run of ${missing.join(', ')} on ${commit.slice(0, 9)}`);
  if (named(/^tests\b/).length !== 8 || named(/^browser\b/).length !== 3) stop('not all parts of the tests or of the browser suite ran');
  // `migrate` and `deploy` belong to main and are skipped on a pull request; nothing else may be.
  const bad = all.filter((r) => r.conclusion !== 'success' && !(['migrate', 'deploy'].includes(r.name) && r.conclusion === 'skipped'));
  if (bad.length) stop(`not green on ${commit.slice(0, 9)}: ${bad.map((r) => `${r.name} ${r.conclusion ?? r.status}`).join(', ')}`);
  const from = Math.min(...all.filter((r) => r.conclusion === 'success').map((r) => Date.parse(r.started_at)));
  const to = Math.max(...all.filter((r) => r.conclusion === 'success').map((r) => Date.parse(r.completed_at)));
  const record = { step: arg, command: GITHUB, commit, at: new Date(from).toISOString(), seconds: Math.round((to - from) / 1000), exitCode: 0, tree: commitHash(commit), jobs: all.map((r) => `${r.name}: ${r.conclusion}`).sort() };
  mkdirSync('.tmp', { recursive: true });
  mkdirSync(HANDOFF, { recursive: true });
  for (const file of [full(arg).json, `${HANDOFF}/${arg}-full.json`]) writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`GitHub on ${commit.slice(0, 9)}: ${record.jobs.length} jobs, all green, ${record.seconds} s, kept as the full run of ${arg}`);
} else if (what === 'group-ok') {
  const group = GROUPS[(arg ?? '').replace(/^TUI01/, '')];
  if (!group) stop(`group-ok needs the last step of a group: ${Object.keys(GROUPS).join(', ')}`);
  const run = state();
  if (!run) stop('autobuild/state.json is missing');
  const last = group.map((k) => `TUI01${k}`).filter((id) => run.steps[id]?.status === 'done').at(-1);
  if (!last) {
    console.log(`no step of the group of ${arg} was built: nothing to prove`);
    process.exit(0);
  }
  const who = `${last}, the last finished step of the group${run.steps[last].review === 'dropped' ? ' (its review was dropped)' : ''}`;
  const file = [full(last).json, `${HANDOFF}/${last}-full.json`].find((f) => existsSync(f));
  if (!file) stop(`no full run of ${who}: the track session runs "full ${last}"`);
  const r = readJson(file);
  if (r.command !== FULL && !(r.command === GITHUB && r.commit)) stop(`${file} is of "${r.command}", not of "${FULL}"`);
  if (r.exitCode !== 0) stop(`the full run of ${who} ended with exit ${r.exitCode}: repair, then "full ${last}" again`);
  // The code of the run is the code the group ended on, or that of a later commit (a repair, a merge).
  const end = git('log', '--first-parent', '-1', '--format=%H', `--grep=^${last}: `).trim();
  if (!end) stop(`no commit of ${last} on this branch`);
  const commits = [end, ...git('rev-list', '--first-parent', '--reverse', `${end}..HEAD`).split('\n').filter(Boolean)];
  const proven = commits.find((c) => commitHash(c) === r.tree);
  if (!proven) stop(`the full run of ${last} (${r.at}) is of other code than each commit from ${end.slice(0, 9)} on: "full ${last}" again`);
  console.log(`group of ${arg}: full run of ${last}, exit 0, ${r.seconds} s, code of ${proven.slice(0, 9)}`);
} else if (what === 'light') {
  const ensure = spawnSync('node', ['tools/db/ensure.mjs'], { stdio: 'inherit' });
  if (ensure.status !== 0) stop('the database is not there');
  const runs = ['typecheck', 'lint', 'check'].map(
    (name) =>
      new Promise((done) => {
        const began = Date.now();
        let output = '';
        const child = spawn('pnpm', [name], { stdio: ['ignore', 'pipe', 'pipe'] });
        for (const stream of [child.stdout, child.stderr]) stream.on('data', (part) => (output += part));
        child.on('error', (error) => done({ name, code: 1, output: String(error), seconds: 0 }));
        child.on('close', (code) => done({ name, code: code ?? 1, output, seconds: Math.round((Date.now() - began) / 1000) }));
      }),
  );
  const results = await Promise.all(runs);
  for (const r of results) if (r.code !== 0) console.error(`--- pnpm ${r.name}\n${r.output.slice(-20000)}`);
  for (const r of results) console.log(`pnpm ${r.name}: exit ${r.code}, ${r.seconds} s`);
  if (results.some((r) => r.code !== 0)) process.exit(1);
} else if (what === 'baseline') {
  const file = '.tmp/tui01-baseline.json';
  const kept = `${HANDOFF}/tui01b-baseline.json.gz`;
  const numbers = `${HANDOFF}/tui01b-baseline.txt`;
  if (!arg) stop('baseline needs <commit>');
  for (const f of [kept, numbers]) if (!existsSync(f)) stop(`${f} is missing: the track session takes the baseline and keeps it there`);
  const copy = gunzipSync(readFileSync(kept));
  if (!existsSync(file)) {
    mkdirSync('.tmp', { recursive: true });
    writeFileSync(file, copy);
    console.log(`${file} brought back from ${kept}`);
  }
  if (!readFileSync(file).equals(copy)) stop(`${file} and ${kept} differ`);
  const line = readFileSync(numbers, 'utf8').trim().match(/^([0-9a-f]{7,40}) (\d+) (\d+)$/);
  if (!line) stop(`${numbers} is not "<commit> <tests> <files>"`);
  const b = readJson(file);
  const sameCommit = (x, y) => x.length >= 7 && y.length >= 7 && (x.startsWith(y) || y.startsWith(x));
  for (const c of [String(b.commit), line[1]]) if (!sameCommit(c, arg)) stop(`the baseline is of ${c}, not of ${arg}`);
  // Counted from the files, so that a wrong total in the head does not pass.
  const entries = Object.values(b.files);
  const tests = entries.reduce((n, e) => n + e.tests, 0);
  if (b.tests !== tests) stop(`${file} says ${b.tests} tests and holds ${tests}`);
  if (tests !== Number(line[2]) || entries.length !== Number(line[3])) {
    stop(`${file} has ${tests} tests in ${entries.length} files, ${numbers} says ${line[2]} in ${line[3]}`);
  }
  console.log(`baseline of ${b.commit}: ${tests} tests in ${entries.length} files, ${b.skipped} skipped, taken ${b.taken}`);
} else if (what === 'report') {
  // A step in the middle of a verify group is proven by the full run after the group's last step.
  const last = more[0];
  if (!last) stop('report needs <step> <last step of its verify group>');
  const file = `autobuild/reports/${arg}.md`;
  if (!existsSync(file)) stop(`${file} is missing`);
  const want = `Verify: ${arg === last ? 'after review' : `by ${last}`}`;
  if (!readFileSync(file, 'utf8').split('\n').some((l) => l.trim() === want)) stop(`${file} has no line "${want}"`);
  const review = `autobuild/reports/${arg}.review.md`;
  if (existsSync(review) && !/^Ran: \S/m.test(readFileSync(review, 'utf8'))) {
    stop(`${review} has no line "Ran: <commands>": a review runs the tests`);
  }
} else if (what === 'shell') {
  const max = 350;
  const key = (arg ?? '').replace(/^TUI01/, '');
  if (!(key in BUDGET)) stop(`shell needs a step with a budget: ${Object.keys(BUDGET).join(', ')}`);
  const { shellKb } = readJson('apps/client/dist/bundle-report.json');
  const run = state();
  const building = run?.current?.id === arg && run.current.phase === 'build';
  const mine = shellLine(arg, !building);
  if (!mine) stop(`the report of ${arg} has no line "Shell: <before> -> <after> kB"`);
  if (!same(mine.after, shellKb)) stop(`${mine.file} says ${mine.after} kB, this build has ${shellKb} kB: write the line anew`);
  const done = doneSteps(run?.steps).filter((k) => k !== key);
  const now = existsSync(SHELL_NOW) ? readJson(SHELL_NOW) : null;
  let from = null;
  // A reading taken after a merge counts until another step is done.
  if (now && done.every((k) => now.done.includes(k))) from = { kb: now.shellKb, file: SHELL_NOW };
  else if (done.length > 0) {
    const last = done.at(-1);
    const line = shellLine(`TUI01${last}`, run.steps[`TUI01${last}`].review !== 'dropped');
    if (!line) stop(`TUI01${last} is done without a line "Shell:": the track session runs "shell-now"`);
    from = { kb: line.after, file: line.file };
  } else if (!(mine.before >= START[0] && mine.before <= START[1])) stop(`${mine.before} kB before the first step is not between ${START.join(' and ')} kB`);
  const before = from ? from.kb : mine.before;
  const rise = shellKb - before;
  console.log(`first load ${shellKb} kB, at most ${max}; ${rise.toFixed(2)} kB more than ${before} (${from ? from.file : 'the start'}), budget ${BUDGET[key]}`);
  if (!(shellKb <= max)) stop('the first load is too large');
  // 0.05 kB is the rounding of two readings.
  if (rise > BUDGET[key] + 0.05) stop(`${arg} adds ${rise.toFixed(2)} kB to the first load, its budget is ${BUDGET[key]}`);
} else if (what === 'shell-now') {
  const run = state();
  if (run?.current?.issued) stop(`${run.current.id} is being worked on: this reading is taken between two steps`);
  const { status } = spawnSync('pnpm bundle:report', { shell: true, stdio: 'inherit' });
  if (status !== 0) stop('pnpm bundle:report failed');
  const { shellKb } = readJson('apps/client/dist/bundle-report.json');
  const commit = git('rev-parse', 'HEAD').trim();
  mkdirSync(HANDOFF, { recursive: true });
  writeFileSync(SHELL_NOW, `${JSON.stringify({ shellKb, commit, at: new Date().toISOString(), done: doneSteps(run?.steps) }, null, 2)}\n`);
  console.log(`first load now ${shellKb} kB at ${commit.slice(0, 9)}: the next step's "before" (${SHELL_NOW})`);
  if (!(shellKb <= 350)) stop('the first load is too large');
} else if (what === 'signin-suite') {
  const LIMIT = 420;
  const count = Number(more[0] ?? 1);
  const file = `autobuild/reports/${arg}.md`;
  const line = existsSync(file) ? readFileSync(file, 'utf8').match(/^Sign-in suite: (.+)$/m) : null;
  const values = line ? [...line[1].matchAll(/([\d.]+) s\b/g)].map((m) => Number(m[1])) : [];
  if (values.length !== count) stop(`${file} needs the line "Sign-in suite:" with ${count} value(s) in seconds`);
  if (values.some((v) => !(v > 0 && v <= LIMIT))) stop(`${line[0]}: each at most ${LIMIT} s`);
  const began = Date.now();
  const { status } = spawnSync('pnpm test:second-factor', { shell: true, stdio: 'inherit' });
  const seconds = (Date.now() - began) / 1000;
  console.log(`sign-in suite: exit ${status}, ${seconds.toFixed(1)} s, at most ${LIMIT}`);
  if (status !== 0) stop('the sign-in suite failed');
  if (!(seconds <= LIMIT)) stop('the sign-in suite is too slow');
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
} else stop('usage: full <step> | full-ok <step> [after-review] [or <step>] | group-ok <last step> | light | baseline <commit> | report <step> <last> | shell <step> | shell-now | signin-suite <step> <n> | suite <id> | ours <baseline> <record> <out>');
