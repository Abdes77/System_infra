// Checks of the gates of track T15U; plain node, no dependency (the form of T14K's helper,
// autobuild/archive/T14K/steps/t14k-checks.mjs). Every command exits 1 with a message when its
// fact does not hold. <id> is a step id (T15US01 ...); `review` names the reviewer's own run.
//   waits <id>              the orchestrator's proof that what a waiting step needs is in the branch
//   verify <id> [review]    rebuilds erp_test, then a full `pnpm verify`, detached; the log is .tmp/<id>[-review]-verify.log
//   wait <id> [review]      waits up to 8.5 minutes for that run and prints its last line
//   verified <id>           a full verify of the code as it is now exited 0 and is in the report, or (board order
//                           1031) every GitHub job is green on a pushed commit that holds exactly this code
//   beside <test path>...   typecheck, lint and check in one lane beside `pnpm test <paths>`
//   k1                      the last K1 reading passes and covers every table, procedure and job
//   time-only <suite>       the last accept:run stopped that suite (kpi:k1, kpi:k2) on time, no failed case
//   k4 <migration>...       the last K4 run applied these migrations under load
//   ku1 <json> <least>      the posting cases (KU1-T15U) and the whole invoicing folder (KI2-T15U) passed
//   e2e                     the browser suite; run again only when it ended on time with no failed test
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [cmd, ...args] = process.argv.slice(2);
const stop = (message) => {
  console.error(`t15u ${cmd ?? ''}: ${message}`);
  process.exit(1);
};
const ok = (message) => console.log(`t15u ${cmd}: ${message}`);
const read = (file) => (existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8') : null);
const text = (file) => read(file) ?? stop(`${file} is missing`);

// ---------- the full verify ----------

/** The tree id of everything git would keep, outside `autobuild` and `docs`, as it is on disk now. */
function codeTree() {
  mkdirSync(join(root, '.tmp'), { recursive: true });
  const index = join(root, `.tmp/t15u-index-${process.pid}`);
  const env = { ...process.env, GIT_INDEX_FILE: index };
  const git = (...a) => {
    const r = spawnSync('git', a, { cwd: root, env, encoding: 'utf8' });
    if (r.status !== 0) stop(`git ${a[0]} failed: ${r.stderr}`);
    return r.stdout.trim();
  };
  try {
    const own = spawnSync('git', ['rev-parse', '--git-path', 'index'], { cwd: root, encoding: 'utf8' }).stdout.trim();
    copyFileSync(join(root, own), index);
    git('rm', '-r', '-q', '-f', '--cached', '--ignore-unmatch', '--', 'autobuild', 'docs');
    git('add', '-A', '--', '.', ':(exclude)autobuild', ':(exclude)docs');
    return git('write-tree');
  } finally {
    rmSync(index, { force: true });
  }
}

function stepArgs() {
  const [id, who] = args;
  if (!/^T15US\d\d[a-z]?$/.test(id ?? '') || (who !== undefined && who !== 'review')) {
    stop(`usage: ${cmd} <step id>${cmd === 'verified' ? '' : ' [review]'}`);
  }
  return { id, log: `.tmp/${id}${who ? '-review' : ''}-verify.log` };
}
const lastLine = (body) => body.trimEnd().split('\n').pop();

function verify() {
  const { log } = stepArgs();
  const tree = codeTree();
  writeFileSync(join(root, log), `tree ${tree}\n`);
  // The local test database only grows, and tests that read every tenant table slow with it (board
  // orders 165, 166): each full verify starts on a new one. dropdb refuses while anything uses it.
  const fresh = `su postgres -c "dropdb --if-exists erp_test" && pnpm db:setup && pnpm db:migrate --target test`;
  const script = `( ${fresh} ) >> ${log} 2>&1 || { printf "erp_test was not rebuilt\\nexit 1 in 0 s\\n" >> ${log}; exit 1; }; s=$(date +%s); pnpm verify >> ${log} 2>&1; c=$?; echo "exit $c in $(( $(date +%s) - s )) s" >> ${log}`;
  spawn('bash', ['-c', script], { cwd: root, detached: true, stdio: 'ignore' }).unref();
  ok(`started; log ${log}`);
}

async function wait() {
  const { log } = stepArgs();
  const until = Date.now() + 510_000;
  while (!/^exit \d+ in \d+ s$/.test(lastLine(text(log))) && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  console.log(lastLine(text(log)));
}

function verified() {
  const { id } = stepArgs();
  const now = codeTree();
  const why = [];
  for (const [log, report] of [
    [`.tmp/${id}-verify.log`, `autobuild/reports/${id}.md`],
    [`.tmp/${id}-review-verify.log`, `autobuild/reports/${id}.review.md`],
  ]) {
    const body = read(log);
    if (body === null) {
      why.push(`${log} is missing`);
      continue;
    }
    const end = /^exit 0 in (\d+) s$/.exec(lastLine(body));
    const said = /^Verify: exit 0 in (\d+) s$/m.exec(read(report) ?? '');
    if (!end) why.push(`the last line of ${log} is "${lastLine(body)}", want "exit 0 in <n> s"`);
    else if (body.split('\n', 1)[0] !== `tree ${now}`) why.push(`${log} is stale: files outside autobuild/ and docs/ changed since that run began`);
    else if (!said) why.push(`${report} lacks the line "Verify: exit 0 in ${end[1]} s"`);
    else if (said[1] !== end[1]) why.push(`${report} says ${said[1]} s, ${log} ${end[1]} s`);
    else return ok(`full pnpm verify of this code exited 0 in ${end[1]} s (${log})`);
  }
  if (onGitHub(id, why)) return;
  stop(why.join('; '));
}

/** The tree of a commit, or of the disk (null), without `autobuild`: only that folder may differ (order 1031). */
function treeWithoutRun(sha) {
  mkdirSync(join(root, '.tmp'), { recursive: true });
  const index = join(root, `.tmp/t15u-gh-index-${process.pid}`);
  const git = (...a) => {
    const r = spawnSync('git', a, { cwd: root, env: { ...process.env, GIT_INDEX_FILE: index }, encoding: 'utf8' });
    if (r.status !== 0) stop(`git ${a[0]} failed: ${r.stderr}`);
    return r.stdout.trim();
  };
  try {
    git('read-tree', sha ?? 'HEAD');
    if (sha === null) git('add', '-A');
    git('rm', '-r', '-q', '-f', '--cached', '--ignore-unmatch', '--', 'autobuild');
    return git('write-tree');
  } finally {
    rmSync(index, { force: true });
  }
}

/**
 * Board order 1031: every job green on the pushed head of the track's draft pull request takes the place of
 * the local run. That head is pushed by the gate of the build, so the build's gate only takes the
 * builder's word that the run is owed, and the review's gate, which alone ends a step, wants it green.
 */
function onGitHub(id, why) {
  const { current } = JSON.parse(text('autobuild/state.json'));
  if (current?.id !== id) return false;
  if (current.phase === 'build') {
    if (!/^Full verify: on GitHub, owed at the review$/m.test(read(`autobuild/reports/${id}.md`) ?? '')) return false;
    ok('the full verify runs on GitHub and is owed at the gate of the review');
    return true;
  }
  const sha = /^Verify: GitHub, every job green on ([0-9a-f]{40})$/m.exec(read(`autobuild/reports/${id}.review.md`) ?? '')?.[1];
  if (!sha) return false;
  if (treeWithoutRun(sha) !== treeWithoutRun(null)) {
    why.push(`files outside autobuild/ differ from ${sha}, the commit GitHub ran`);
    return false;
  }
  const r = spawnSync('gh', ['api', `repos/Abdes77/System_infra/commits/${sha}/check-runs?per_page=100`], { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) {
    why.push(`GitHub could not be asked: ${r.stderr.slice(0, 200)}`);
    return false;
  }
  // A job that was started again counts by its newest run.
  const newest = new Map();
  for (const c of JSON.parse(r.stdout).check_runs) if (!newest.has(c.name) || newest.get(c.name).id < c.id) newest.set(c.name, c);
  const jobs = [...newest.values()];
  const bad = jobs.filter((c) => c.status !== 'completed' || !['success', 'skipped', 'neutral'].includes(c.conclusion));
  for (const name of ['static', 'verify', 'e2e']) {
    if (!jobs.some((c) => c.name.startsWith(name) && c.conclusion === 'success')) why.push(`GitHub has no green job ${name} on ${sha}`);
  }
  if (bad.length) why.push(`not green on GitHub: ${bad.map((c) => c.name).join(', ')}`);
  if (why.some((w) => w.includes('GitHub'))) return false;
  ok(`every GitHub job is green on ${sha}, which holds this code`);
  return true;
}

// ---------- the static checks beside tests ----------

function run(command, argv, quiet) {
  return new Promise((resolve) => {
    let out = '';
    const child = spawn(command, argv, { cwd: root, stdio: ['ignore', quiet ? 'pipe' : 'inherit', quiet ? 'pipe' : 'inherit'] });
    child.stdout?.on('data', (d) => (out += d));
    child.stderr?.on('data', (d) => (out += d));
    child.on('error', (e) => resolve({ code: 127, out: `${out}${e}` }));
    child.on('close', (code) => resolve({ code: code ?? 1, out }));
  });
}

/** As `pnpm verify` does it: ensure alone, then the static lane beside the tests. All must exit 0. */
async function beside() {
  if (args.length === 0) stop('usage: beside <test path>...');
  for (const path of args) if (!path.startsWith('-') && !existsSync(join(root, path))) stop(`${path} does not exist`);
  if ((await run('node', ['tools/db/ensure.mjs'])).code !== 0) stop('node tools/db/ensure.mjs failed');
  const lane = async () => {
    const bad = [];
    for (const name of ['typecheck', 'lint', 'check']) {
      const { code, out } = await run('pnpm', [name], true);
      if (code !== 0) bad.push({ name: `pnpm ${name}`, code, out });
    }
    return bad;
  };
  const [bad, tests] = await Promise.all([lane(), run('pnpm', ['test', ...args])]);
  for (const b of bad) console.error(`\n--- ${b.name} exited ${b.code}\n${b.out.slice(-6000)}`);
  const failed = bad.map((b) => b.name);
  if (tests.code !== 0) failed.push(`pnpm test ${args.join(' ')}`);
  if (failed.length) stop(`failed: ${failed.join('; ')}`);
  ok('typecheck, lint, check and the tests passed');
}

// ---------- readings ----------

const kpi = (id) => {
  const reading = JSON.parse(text('autobuild/kpi.json'))[id];
  if (!reading) stop(`autobuild/kpi.json has no reading ${id}`);
  if (reading.pass !== true) stop(`${id} does not pass: ${reading.detail}`);
  return reading;
};

function k1() {
  const { detail } = kpi('K1');
  for (const name of ['tenant tables', 'tenant procedures', 'tenant jobs']) {
    const m = new RegExp(`${name} covered (\\d+) of (\\d+)`).exec(detail);
    if (!m) stop(`the K1 reading does not say "${name} covered": ${detail}`);
    if (m[1] !== m[2]) stop(`${name}: ${m[1]} of ${m[2]} covered`);
  }
  ok(detail);
}

/** Passes only when the last accept:run stopped the suite at its time limit; the gate then runs it to its end. */
function timeOnly() {
  const [id] = args;
  if (!['kpi:k1', 'kpi:k2'].includes(id)) stop('usage: time-only <kpi:k1 | kpi:k2>');
  const entry = JSON.parse(text('docs/acceptance/suites.json')).find((s) => s.id === id);
  if (!entry || Date.now() - Date.parse(entry.at) > 600_000) stop(`no fresh ${id} entry in docs/acceptance/suites.json`);
  if (entry.timedOut !== true) stop(`${id} ended "${entry.result}" and not on time: that is a failure`);
  if ((entry.counts?.failed ?? 0) > 0) stop(`${id} had a failed test before its time limit`);
  ok(`${id} stopped at its time limit after ${entry.seconds} s; it stays recorded as missed and now runs to its end`);
}

function k4() {
  if (args.length === 0) stop('usage: k4 <migration>...');
  const { detail } = kpi('K4');
  for (const name of args) if (!detail.includes(name)) stop(`the run did not apply ${name} under load: ${detail}`);
  ok(detail);
}

/** One JSON report of packages/server/test/invoicing: every test passed, none skipped, enough US cases. */
function ku1() {
  const [file, least] = args;
  if (!file || !(Number(least) > 0)) stop('usage: ku1 <vitest json> <least number of us-tax cases>');
  const report = JSON.parse(text(file));
  if (report.success !== true || report.numFailedTests !== 0 || report.numFailedTestSuites !== 0) {
    stop(`${report.numFailedTests} failed tests, ${report.numFailedTestSuites} failed files`);
  }
  if (report.numPendingTests !== 0 || report.numTodoTests !== 0) stop('a test of the folder is skipped or todo');
  const us = report.testResults.filter((f) => String(f.name).includes('/invoicing/us-tax/'));
  const cases = us.flatMap((f) => f.assertionResults);
  if (cases.length < Number(least)) stop(`${cases.length} cases in us-tax, want at least ${least}`);
  ok(`KU1-T15U: ${cases.length} of ${cases.length}; KI2-T15U: ${report.numPassedTests} tests of the invoicing folder passed`);
}

// ---------- the waiting rule ----------

/** Runs every proof of `waits_for` in autobuild/plan.json that names the step. */
function waits() {
  const [id] = args;
  const plan = JSON.parse(text('autobuild/plan.json'));
  if (!plan.steps.some((s) => s.id === id)) stop('usage: waits <step id>');
  const mine = plan.waits_for.filter((w) => w.step === id);
  for (const w of mine) {
    const r = spawnSync('bash', ['-c', w.check], { cwd: root, encoding: 'utf8' });
    if (r.status !== 0) stop(`${id} still waits for: ${w.waits_for}\n  proof that failed: ${w.check}\n${r.stderr}`);
  }
  ok(mine.length ? `${id}: everything it waits for is in the branch` : `${id} waits for nothing outside this track`);
}

// ---------- the browser suite ----------

// Playwright writes error-context.md for a test that failed, not for one cut off by the time limit.
const filesNamed = (dir, name) =>
  existsSync(dir) ? readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith(name)) : [];

/**
 * Ends what a suite killed at its time limit left running (the dev stack and its children run in
 * a process group of their own and would keep the ports). Only processes that carry the mark this
 * command put into the environment of its own run are touched.
 */
async function endLeftovers(mark) {
  const marked = () =>
    readdirSync('/proc').filter((pid) => {
      if (!/^\d+$/.test(pid) || Number(pid) === process.pid) return false;
      try {
        return readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(`T15U_E2E_RUN=${mark}`);
      } catch {
        return false;
      }
    });
  const signal = (name) => {
    for (const pid of marked()) {
      try {
        process.kill(Number(pid), name);
      } catch {
        // it ended by itself
      }
    }
  };
  signal('SIGTERM');
  for (let s = 0; s < 35 && marked().length > 0; s++) await new Promise((resolve) => setTimeout(resolve, 1000));
  signal('SIGKILL');
}

/**
 * `test:e2e` alone. It is run a second time only when it ended on its time limit and no test had
 * failed. After a failed test the gate's own rerun of a failed check stops here at once, so a
 * failed test is never retried within one attempt.
 */
async function e2e() {
  const state = JSON.parse(read('autobuild/state.json') ?? '{}').current ?? {};
  const key = `${state.id ?? 'none'}.${state.phase ?? ''}.${state.attempt ?? 0}`;
  const marker = join(root, '.tmp/t15u-e2e-failed');
  if (existsSync(marker) && readFileSync(marker, 'utf8').split('\n')[0] === key) {
    stop(`already failed in this attempt: ${readFileSync(marker, 'utf8').split('\n').slice(1).join(' ')}`);
  }
  const give = (why) => {
    mkdirSync(join(root, '.tmp'), { recursive: true });
    writeFileSync(marker, `${key}\n${why}`);
    stop(why);
  };
  rmSync(marker, { force: true });
  for (let n = 1; n <= 2; n++) {
    const started = Date.now();
    const mark = randomUUID();
    const r = spawnSync('pnpm', ['accept:run', '--only', 'test:e2e', '--strict'], {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, T15U_E2E_RUN: mark },
    });
    if (r.status === 0) return ok(n === 1 ? 'passed' : 'passed on the second run; the first ended on time with no failed test');
    const entry = JSON.parse(read('docs/acceptance/suites.json') ?? '[]').find((s) => s.id === 'test:e2e');
    if (!entry || !(Date.parse(entry.at) >= started - 1000)) give('accept:run ended without an entry of this run');
    const failed =
      (entry.counts?.failed ?? 0) > 0 ||
      /\u2718|^\s*x\s+\d+ |\b\d+ (failed|flaky)\b/m.test(entry.tail ?? '') ||
      filesNamed(join(root, '.tmp/test-results'), 'error-context.md').length > 0;
    if (entry.timedOut !== true) give(`test:e2e ended "${entry.result}"; read its tail in docs/acceptance/suites.json`);
    await endLeftovers(mark);
    if (failed) give('test:e2e ran out of time and a test had failed; that is a failure, not a matter of time');
    console.error(`t15u e2e: run ${n} ended on the time limit with no failed test`);
  }
  give('test:e2e ended on its time limit twice, alone, with no failed test: time only');
}

const commands = { waits, verify, wait, verified, beside, k1, 'time-only': timeOnly, k4, ku1, e2e };
if (!Object.hasOwn(commands, cmd ?? '')) stop(`usage: ${Object.keys(commands).join(' | ')}`);
await commands[cmd]();
