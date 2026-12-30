// Checks of the gates of track T18L; plain node, no dependency. Every command exits 1 with a
// message when its fact does not hold. <id> is a step id (T18LS01 ...); `review` names the
// run after the review, which has its own log.
//   verify <id> [review]    starts a full `pnpm verify` detached; one log per run, <runs>/<id>[-review]-verify-<run>.log
//   verify <id>=<commit> <id>=<commit> ...   one full run for a group of steps, each built, reviewed and
//                           committed as one commit with its review report in it (board order 159). The commits
//                           follow each other in this order, the last is HEAD, the tree is clean, and no two of
//                           them change the same file outside autobuild/ and docs/; else it refuses before it
//                           starts. It prints the table of the files for the reports. One log for the group,
//                           <runs>/T18L-group-verify-<run>.log, and a record per step, <runs>/<id>-review-verify.json
//                           (<id>-verify.json for a step the plan gives no review); copy them together.
//                           `wait <id> review` waits for the run; `verified <id>` counts it only for the code
//                           of that step's own commit, proves the rules above again from git, and wants the
//                           report as that commit has it: only lines that begin with "Verify:" may be added
//   wait <id> [review] [for=<s>]   waits up to 8.5 minutes for that run and prints its last line.
//                           Exit 0: it passed; 1: it failed; 2: it died without an end; 3: it still runs
//   verified <id>           a full verify of the code as it is now exited 0 and is in the report. Only while
//                           autobuild/state.json says that this step is being built, and the plan gives it a
//                           review, it answers "full verify due after the review" instead
//   beside ['with:<seconds>=<command>'] <test path>...   `tools/db/ensure.mjs` once, then typecheck,
//                           lint and check beside `pnpm test <paths>`, and beside them each command
//                           after `with:`, which must not use the test database; every failure is reported
//   alone <command>...      runs one command that uses the test database, with nothing else on it
//   needs <part>...         what other tracks bring and a step stands on is in this branch
//   kl <KL1|KL2|KL3|KL4>    runs that KPI at its full size and judges the line this very run printed
//   k1 [tables=a,b] [procedures=x.y,z]   the last K1 reading covered everything, these included
//   k1-time-only            the last accept:run of K1 stopped at its time limit without a failed test
//   k4                      the last K4 run applied every migration of the track under load
//   k6 start <id>           three K6 runs; their median is the start reading of the track
//   k6 compare <id> [measured]   one K6 run (or the one just measured) against that start reading
//   e2e                     the browser suite; run again only when it ended on time with no failed test
//   docs                    what T18LS26 must have written
// verify, beside, alone, kl, k6 and e2e hold one lock for the whole machine (LOCK): two full
// suites, or two users of the one local test database, never run at the same time. They refuse
// at once and name the holder; they never wait for it.
// <runs>, the folder of the records and logs of `verify`, is .tmp of this tree, or the absolute path in
// T18L_RUNS. So a run made in another worktree counts here, and only when its code tree is the same.
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  appendFileSync,
  closeSync,
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const root = join(dirname(self), '..', '..');
const [cmd, ...args] = process.argv.slice(2);
const stop = (message, code = 1) => {
  console.error(`t18l ${cmd ?? ''}: ${message}`);
  process.exit(code);
};
const ok = (message) => console.log(`t18l ${cmd}: ${message}`);
const read = (file) => (existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8') : null);
const text = (file) => read(file) ?? stop(`${file} is missing`);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------- one user of the test database on this machine ----------

const LOCK = '/tmp/t18l-test-database.lock';
const MARK = 'T18L_LOCK';

const proc = (pid, file) => {
  try {
    return readFileSync(`/proc/${pid}/${file}`, 'utf8');
  } catch {
    return '';
  }
};
const netOf = (pid) => {
  try {
    return readlinkSync(`/proc/${pid}/ns/net`);
  } catch {
    return null;
  }
};
/** When process `pid` started (clock ticks since boot): a pid that was used again has another one. */
const startOf = (pid) => proc(pid, 'stat').split(') ').pop().split(' ')[19] ?? '';
const isAlive = (p) =>
  p !== null && startOf(p.pid) !== '' && startOf(p.pid) === p.start && !/^Z/.test(proc(p.pid, 'stat').split(') ').pop());
const processes = () => readdirSync('/proc').filter((pid) => /^\d+$/.test(pid) && Number(pid) !== process.pid);
const commandOf = (pid) => proc(pid, 'cmdline').split('\0').join(' ').trim();
/** What a run left behind when its first process is gone. The database server and turbo's daemon may stay. */
const leftOf = (token) =>
  processes().filter(
    (pid) => proc(pid, 'environ').split('\0').includes(`${MARK}=${token}`) && !/^(postgres|turbo|pg_ctl)/.test(proc(pid, 'comm')),
  );
const lockHolder = () => {
  try {
    return JSON.parse(readFileSync(LOCK, 'utf8'));
  } catch {
    return null;
  }
};
const writeLock = (holder) => {
  const draft = `${LOCK}.${process.pid}`;
  writeFileSync(draft, JSON.stringify(holder));
  return draft;
};
let handedOver = false; // the detached run of `verify` holds the lock of the command that started it
function release(token) {
  if (!handedOver && lockHolder()?.token === token) rmSync(LOCK, { force: true });
}

/** Takes the lock for this process or stops; it is given back when the process ends. */
function takeLock(what) {
  const token = randomUUID();
  const mine = { token, pid: process.pid, start: startOf(process.pid), what, root, at: new Date().toISOString() };
  const draft = writeLock(mine);
  process.on('exit', () => rmSync(draft, { force: true })); // `stop` ends the process without `finally`
  try {
    for (let n = 0; ; n++) {
      try {
        linkSync(draft, LOCK);
        break;
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        const holder = lockHolder();
        if (holder === null) continue; // it was given back this moment
        const left = isAlive(holder) ? [] : leftOf(holder.token);
        const who = `"${holder.what}" in ${holder.root} since ${holder.at}`;
        if (isAlive(holder)) stop(`the test database is in use by ${who} (process ${holder.pid}); wait for it, then start again`);
        if (left.length) stop(`${who} ended, but its processes ${left.join(', ')} still run; end them by these numbers, then start again`);
        if (n > 5) stop(`cannot take ${LOCK}`);
        // Its holder is gone: move that very lock away, never one taken meanwhile.
        const old = `${LOCK}.old.${process.pid}`;
        if (lockHolder()?.token === holder.token) renameSync(LOCK, old);
        rmSync(old, { force: true });
      }
    }
  } finally {
    rmSync(draft, { force: true });
  }
  process.on('exit', () => release(token));
  for (const name of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(name, () => process.exit(1));
  // A run in another network namespace has a PostgreSQL of its own; one whose namespace cannot be read counts as ours.
  const ours = netOf('self');
  const elsewhere = (pid) => ours !== null && ![null, ours].includes(netOf(pid));
  const other = processes().filter((pid) => !elsewhere(pid) && /\bvitest(\.mjs)?\b/.test(commandOf(pid)) && /^(node|vitest)/.test(proc(pid, 'comm')));
  if (other.length) stop(`a test run started by hand uses the test database (process ${other[0]}: ${commandOf(other[0]).slice(0, 120)}); wait for it`);
  process.env[MARK] = token;
  return mine;
}

// ---------- the full verify ----------

/**
 * What the code tree leaves out: what the orchestrator, the reports and the KPI runs write after a run,
 * and what no test reads. Every other document counts as code, because tests and `pnpm check` read them
 * (docs/contracts, HOWTO, RUNBOOK, HUMAN_TODO, ARCHITECTURE and more). `docs/DECISIONS.md` is read by
 * `check` alone, which the `beside` of every gate runs again. Of `autobuild` the named parts stay in.
 */
const LEFT_OUT = [
  'autobuild',
  ...['*.mjs', 'archive', 'handoff', 'specs'].map((p) => `:(exclude,glob)autobuild/${p}${p.includes('*') ? '' : '/**'}`),
];
const LEFT_OUT_DOCS = ['docs/DECISIONS.md', 'docs/KPI_LOG.md', 'docs/acceptance'];
const COUNTS = 'files that count (all but the reports, plan, steps and state of autobuild/ and docs/DECISIONS.md, KPI_LOG.md and acceptance)';
/** The id of a code tree: `fill` puts files into an empty index of its own, LEFT_OUT comes off. */
function treeOf(fill) {
  mkdirSync(join(root, '.tmp'), { recursive: true });
  const index = join(root, `.tmp/t18l-index-${process.pid}`);
  const git = (...a) => {
    const r = spawnSync('git', a, { cwd: root, env: { ...process.env, GIT_INDEX_FILE: index }, encoding: 'utf8', maxBuffer: 1 << 28 });
    if (r.status !== 0) stop(`git ${a[0]} failed: ${r.stderr}`);
    return r.stdout.trim();
  };
  try {
    fill(git, index);
    for (const paths of [LEFT_OUT, LEFT_OUT_DOCS]) git('rm', '-r', '-q', '-f', '--cached', '--ignore-unmatch', '--', ...paths);
    return git('write-tree');
  } finally {
    rmSync(index, { force: true });
  }
}
/** The code tree as it is on disk now: everything git would keep, committed or not. */
const codeTree = () =>
  treeOf((git, index) => {
    const own = spawnSync('git', ['rev-parse', '--git-path', 'index'], { cwd: root, encoding: 'utf8' }).stdout.trim();
    const from = own.startsWith('/') ? own : join(root, own);
    copyFileSync(from, index);
    // Git reads a file again when its time is not older than the index; a copy with a newer time would hide
    // an edit of the same size made in the second in which the index was written.
    const at = Math.floor(statSync(from).mtimeMs / 1000);
    utimesSync(index, at, at);
    const hidden = git('ls-files', '-v', '-z').split('\0').filter((l) => /^[a-zS] /.test(l));
    if (hidden.length) stop(`git is told not to look at these files (assume-unchanged or skip-worktree), so their code cannot be proved: ${hidden.slice(0, 10).map((l) => l.slice(2)).join(', ')}`);
    git('add', '-A', '--', '.');
  });
/** The code tree of a commit. */
const codeTreeOf = (commit) => treeOf((git) => git('read-tree', commit));

const STEP = /^T18LS\d\d[a-z]?$/;
function stepArgs() {
  const [id, ...rest] = args;
  const forArg = rest.find((a) => /^for=\d+$/.test(a));
  const others = rest.filter((a) => a !== forArg);
  if (!STEP.test(id ?? '') || others.length > 1 || (others.length === 1 && others[0] !== 'review') || (forArg && cmd !== 'wait')) {
    stop(`usage: ${cmd} <step id>${cmd === 'verified' ? '' : ' [review]'}${{ wait: ' [for=<seconds>]', verify: ' | verify <step id>=<commit> <step id>=<commit>...' }[cmd] ?? ''}`);
  }
  return { id, name: `${id}${others.length ? '-review' : ''}`, seconds: forArg ? Number(forArg.slice(4)) : 510 };
}
/** Where `verify` keeps its records and logs. A record names its log by file name (older ones by `.tmp/<name>`). */
const RUNS = process.env.T18L_RUNS || join(root, '.tmp');
const logOf = (record) => join(RUNS, basename(record.log));
const readRun = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null);
function runsFolder() {
  if (!isAbsolute(RUNS)) stop(`T18L_RUNS must be an absolute path, not "${RUNS}"`);
  if (process.env.T18L_RUNS && !existsSync(RUNS)) stop(`T18L_RUNS: ${RUNS} does not exist`);
}
const lastLine = (body) => body.trimEnd().split('\n').pop();
const END = /^exit (\d+) in (\d+) s, run ([0-9a-f]{8}), tree ([0-9a-f]{40}|changed)$/;
/** The run a step's `verify` started last: `{ run, pid, start, tree, log }`. */
const runOf = (name) => JSON.parse(readRun(join(RUNS, `${name}-verify.json`)) ?? 'null');

const BLOCKED = /^STATUS:\s*BLOCKED\b/m;
/** What a report says, without its `Verify:` lines (they come after the run) and empty lines. */
const saidIn = (report) => report.split('\n').map((l) => l.trimEnd()).filter((l) => l && !l.startsWith('Verify:')).join('\n');
/**
 * The group that `<id>=<commit>` pairs name, read from git and the plan alone: `{ steps }`, each
 * `{ id, commit, name, report, said, files, tree }` with its report and the code tree of its commit, or `{ why }` when they may not share
 * a run. The start of a run and `verified` both ask it, so a record cannot say what git does not.
 */
function groupOf(pairs) {
  const git = (...a) => {
    const r = spawnSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
    return r.status === 0 ? r.stdout : null;
  };
  if (pairs.length < 2) return { why: 'a group has at least two steps' };
  const plan = JSON.parse(text('autobuild/plan.json')).steps;
  const steps = [];
  const owners = new Map();
  for (const pair of pairs) {
    const [, id, given] = /^([^=]+)=([^=]+)$/.exec(pair) ?? [];
    if (!id || !STEP.test(id)) return { why: `"${pair}" is not <step id>=<commit>` };
    const step = plan.find((s) => s.id === id);
    if (!step) return { why: `${id} is not in autobuild/plan.json` };
    if (steps.some((s) => s.id === id)) return { why: `${id} is named twice` };
    const commit = git('rev-parse', '--verify', '--quiet', '--end-of-options', `${given}^{commit}`)?.trim();
    if (!commit) return { why: `${id}: there is no commit ${given}` };
    const parents = git('rev-list', '--parents', '-n', '1', commit).trim().split(' ').slice(1);
    if (parents.length !== 1) return { why: `${id}: ${commit} has ${parents.length} parents, a step's commit has one` };
    const last = steps.at(-1);
    if (last && parents[0] !== last.commit) {
      if (last.commit === commit) return { why: `${last.id} and ${id} name the same commit ${commit}` };
      if (git('merge-base', '--is-ancestor', last.commit, commit) === null) {
        return { why: `${id} (${commit}) does not follow ${last.id} (${last.commit}): the commits are not on one line in the given order` };
      }
      const between = git('log', '--format=%h %s', `${last.commit}..${commit}^`).trim().split('\n');
      return { why: `between ${last.id} and ${id} lie commits of no named step: ${between.join('; ')}` };
    }
    // Without rename detection a renamed file is there with both names.
    const all = git('diff-tree', '-r', '--no-commit-id', '--name-only', '--no-renames', '--ignore-submodules=none', '-z', commit).split('\0').filter(Boolean);
    const name = step.review ? `${id}-review` : id;
    const report = `autobuild/reports/${id}${step.review ? '.review' : ''}.md`;
    const said = all.includes(report) ? (git('cat-file', 'blob', `${commit}:${report}`) ?? '') : '';
    if (!said.trim()) return { why: `${id}: its commit ${commit} does not bring ${report}` };
    if (BLOCKED.test(said)) return { why: `${id}: ${report} in ${commit} says STATUS: BLOCKED` };
    const files = all.filter((f) => !/^(autobuild|docs)\//.test(f));
    for (const f of files) owners.set(f, [...(owners.get(f) ?? []), id]);
    steps.push({ id, commit, name, report, said, files });
  }
  const end = steps.at(-1).commit;
  const rewritten = steps.find((s) => git('cat-file', 'blob', `${end}:${s.report}`) !== s.said);
  if (rewritten) return { why: `${rewritten.report} is not the same in ${end}, the last commit, as in the commit of ${rewritten.id}` };
  const twice = [...owners].filter(([, ids]) => ids.length > 1);
  if (twice.length) return { why: `these files are changed by more than one step: ${twice.map(([f, ids]) => `${f} (${ids.join(', ')})`).join('; ')}` };
  return { steps: steps.map((s) => ({ ...s, tree: codeTreeOf(s.commit) })) };
}
/** The first lines of a log. That of a group names every step with its commit and code tree. */
const headOf = (run, tree, steps = []) =>
  [`run ${run}, tree ${tree}`, ...(steps.length ? [`group of ${steps.length} steps`] : []), ...steps.map((s) => `${s.id}=${s.commit}, tree ${s.tree}`), ''].join('\n');

function refuseIfRunning(name) {
  const before = runOf(name);
  if (isAlive(before)) stop(`run ${before.run} of ${name} still runs (process ${before.pid}, log ${logOf(before)}); use wait`);
}

function verify() {
  if (args.some((a) => a.includes('='))) return verifyGroup();
  const { name } = stepArgs();
  runsFolder();
  refuseIfRunning(name);
  const mine = takeLock(`verify ${name}`);
  const tree = codeTree();
  launch(mine, name, tree, [], [{ name, tree }]);
}

function verifyGroup() {
  runsFolder();
  const { why, steps } = groupOf(args);
  if (why) stop(why);
  const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  const last = steps.at(-1);
  const head = git('rev-parse', 'HEAD').stdout.trim();
  if (head !== last.commit) stop(`HEAD is ${head}, not the commit of ${last.id}, the last step (${last.commit})`);
  const status = git('status', '--porcelain', '--untracked-files=all', '--ignore-submodules=none');
  if (status.status !== 0) stop(`git status failed: ${status.stderr}`);
  if (status.stdout) stop(`the working tree is not clean:\n${status.stdout.trimEnd().split('\n').slice(0, 10).join('\n')}`);
  for (const { name } of steps) refuseIfRunning(name);
  const mine = takeLock(`verify ${steps.map((s) => s.id).join(' ')}`);
  if (codeTree() !== last.tree) stop(`the code on disk is not that of ${last.commit}`);
  console.log('| Step | Commit | Files outside autobuild/ and docs/ |\n|---|---|---|');
  for (const s of steps) console.log(`| ${s.id} | ${s.commit} | ${s.files.map((f) => `\`${f}\``).join(', ') || 'none'} |`);
  console.log(`\nNo file outside autobuild/ and docs/ twice: ${steps.flatMap((s) => s.files).length} files, each changed by one step.\n`);
  const group = steps.map((s) => `${s.id}=${s.commit}`);
  launch(mine, 'T18L-group', last.tree, steps, steps.map(({ name, tree }) => ({ name, tree, group })));
}

/** Starts the detached run on the code `tree` with one log and writes the records that name it. */
function launch(mine, name, tree, steps, records) {
  const run = mine.token.slice(0, 8);
  const log = `${name}-verify-${run}.log`;
  writeFileSync(join(RUNS, log), headOf(run, tree, steps));
  const child = spawn(process.execPath, [self, '_verify', name, run, tree, mine.token], { cwd: root, detached: true, stdio: 'ignore' });
  child.unref();
  // The lock and the record now name the process that lives as long as the run.
  const heir = { ...mine, pid: child.pid, start: startOf(child.pid) };
  renameSync(writeLock(heir), LOCK);
  handedOver = true;
  for (const { name: of, ...rest } of records) {
    writeFileSync(join(RUNS, `${of}-verify.json`), JSON.stringify({ run, pid: heir.pid, start: heir.start, ...rest, log }));
  }
  ok(`run ${run} started; log ${join(RUNS, log)}`);
}

/** The detached run itself. The tree is read again at the end: a change during the run certifies nothing. */
async function verifyRun() {
  const [name, run, tree, token] = args;
  for (let n = 0; lockHolder()?.pid !== process.pid; n++) {
    if (n > 100) process.exit(1);
    await sleep(100);
  }
  process.on('exit', () => release(token));
  const log = join(RUNS, `${name}-verify-${run}.log`);
  const began = Date.now();
  const fd = openSync(log, 'a');
  const child = spawn('pnpm', ['verify'], { cwd: root, stdio: ['ignore', fd, fd] });
  const code = await new Promise((resolve) => {
    child.on('error', () => resolve(127));
    child.on('close', (c) => resolve(c ?? 1));
  });
  closeSync(fd);
  const after = codeTree();
  appendFileSync(log, `\nexit ${code} in ${Math.round((Date.now() - began) / 1000)} s, run ${run}, tree ${after === tree ? tree : 'changed'}\n`);
}

async function wait() {
  const { name, seconds } = stepArgs();
  runsFolder();
  const record = runOf(name) ?? stop(`no run of ${name} was started`, 2);
  const log = logOf(record);
  const until = Date.now() + seconds * 1000;
  for (;;) {
    const alive = isAlive(record);
    const line = lastLine(readRun(log) ?? stop(`${log} is missing`, 2));
    const end = END.exec(line);
    if (end) {
      console.log(line);
      if (end[1] === '0' && end[4] === 'changed') stop('it passed, but the code tree changed while it ran: it proves nothing, start another');
      process.exit(end[1] === '0' ? 0 : 1);
    }
    if (!alive) stop(`run ${record.run} died without an end (log ${log}); its last line: ${line}`, 2);
    if (Date.now() >= until) stop(`run ${record.run} still runs; its last line: ${line}`, 3);
    await sleep(Math.min(5000, Math.max(200, until - Date.now())));
  }
}

/**
 * True only while the state says that this very step is in its build phase and the plan gives it a
 * review: the one full run is then made after the review, and the gate of the review asks for it.
 * Whatever cannot be read, another step, another phase or a step without a review: false.
 */
function reviewFollows(id) {
  try {
    const { current } = JSON.parse(read('autobuild/state.json'));
    const step = JSON.parse(read('autobuild/plan.json')).steps.find((s) => s.id === id);
    return current.id === id && current.phase === 'build' && typeof step.review === 'object' && step.review !== null;
  } catch {
    return false;
  }
}

/** The jobs of .github/workflows/ci.yml that together are a whole verify and the browser suites. */
const JOBS = ['static', ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `tests (${n})`), 'verify', ...[1, 2, 3].map((n) => `browser (${n})`), 'second-factor', 'e2e'];
/** The jobs a pull request skips by design; every other job must have ended `success`. */
const MAY_SKIP = ['migrate', 'deploy'];
/**
 * GitHub's run in place of a local one (order 1031 of the board). A report names it in the line
 * `Verify: GitHub, every job green on <commit>`. It counts only when that commit holds exactly the code of
 * this tree and is on the pushed branch, and in the newest run of ci.yml on it all jobs of JOBS are there
 * and every job ended `success`. A pull request's run tests the **merge** of the commit into `main`, so
 * `main` as that run took it must be inside the commit: only then the merge is the commit's own code.
 * A failed job may be run again once (autobuild/COORDINATION.md); the answer then names it.
 * Null: no report names one. Otherwise `{ commit, note }`, or `{ why }`.
 */
function onGithub(id, now) {
  const lines = [`${id}.review.md`, `${id}.md`].flatMap((f) => (read(`autobuild/reports/${f}`) ?? '').split('\n'));
  const commit = lines.map((l) => /^Verify: GitHub, every job green on ([0-9a-f]{40})$/.exec(l)?.[1]).find(Boolean);
  if (!commit) return null;
  const run = (c, ...a) => spawnSync(c, a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  const { branch } = JSON.parse(text('autobuild/plan.json'));
  if (run('git', 'fetch', '-q', 'origin', `refs/heads/${branch}`).status !== 0) return { why: `cannot fetch ${branch}` };
  const inside = (a, b) => run('git', 'merge-base', '--is-ancestor', a, b).status === 0;
  if (!inside(commit, 'FETCH_HEAD')) return { why: `${commit} is not on the pushed ${branch}` };
  if (codeTreeOf(commit) !== now) return { why: `${commit} holds other code than this tree` };
  const repo = /([^/:]+\/[^/]+?)(?:\.git)?\/?$/.exec(run('git', 'remote', 'get-url', 'origin').stdout.trim())?.[1];
  const ask = (path) => {
    const r = run('gh', 'api', `repos/${repo}/actions/${path}`);
    return r.status === 0 ? r.stdout : stop(`GitHub did not answer ${path}: ${(r.stderr ?? '').slice(0, 200)}`);
  };
  const newest = JSON.parse(ask(`runs?head_sha=${commit}&per_page=100`))
    .workflow_runs.filter((r) => r.path.split('@')[0] === '.github/workflows/ci.yml' && r.head_sha === commit)
    .sort((a, b) => b.id - a.id)[0];
  if (!newest) return { why: `GitHub has no run of ci.yml on ${commit}` };
  if (newest.run_attempt > 2) return { why: `the run on ${commit} was repeated ${newest.run_attempt - 1} times, once is allowed` };
  const jobsOf = (attempt) => {
    const all = JSON.parse(ask(`runs/${newest.id}/attempts/${attempt}/jobs?per_page=100`));
    return all.total_count === all.jobs.length ? all.jobs : stop(`run ${newest.id} has more than 100 jobs`);
  };
  const green = (j) => j.status === 'completed' && j.conclusion === 'success';
  const skipped = (j) => MAY_SKIP.includes(j.name) && j.conclusion === 'skipped';
  const jobs = jobsOf(newest.run_attempt);
  const missing = JOBS.filter((name) => !jobs.some((j) => j.name === name));
  const bad = [...missing, ...jobs.filter((j) => !green(j) && !skipped(j)).map((j) => j.name)];
  if (bad.length) return { why: `not green on ${commit}: ${bad.join(', ')}` };
  const first = newest.run_attempt === 1 ? jobs : jobsOf(1);
  if (newest.event === 'pull_request') {
    // Every attempt of a run tests the same merge; the log of the checkout names its two sides.
    const job = first.find((j) => j.name === 'static');
    const merge = job && /HEAD is now at [0-9a-f]+ Merge ([0-9a-f]{40}) into ([0-9a-f]{40})\s/.exec(ask(`jobs/${job.id}/logs`));
    if (!merge || merge[1] !== commit) return { why: `the log of run ${newest.id} does not say that it tested ${commit}` };
    if (!inside(merge[2], commit)) {
      return { why: `run ${newest.id} tested ${commit} merged into main ${merge[2]}, which the commit does not hold: that is other code; merge main first, or run locally` };
    }
  } else if (newest.event !== 'push') return { why: `run ${newest.id} was started by ${newest.event}` };
  const again = newest.run_attempt === 1 ? [] : first.filter((j) => !green(j) && !skipped(j)).map((j) => j.name);
  return { commit, note: again.length ? `; green only when run again: ${again.join(', ')}` : '' };
}

/**
 * What a record says of a group, held against git: `{ ran }`, the code tree its run must have had, or `{ why }`.
 * A single run had the tree of its record. That of a group had the tree of the last commit, the record must
 * hold the tree of this step's own commit, and the log must begin with this very group. The step's report must
 * still say what its commit says, but for the `Verify:` line: a review that went on after the start does not count.
 */
function ranOn(record, id, name) {
  const body = readRun(logOf(record)) ?? '';
  if (!('group' in record)) {
    return /^.*\ngroup of \d+ steps\n/.test(body) ? { why: `${logOf(record)} is the log of a group, the record of ${name} names none` } : { ran: record.tree };
  }
  const { group } = record;
  if (!Array.isArray(group) || !group.every((g) => /^\w+=[0-9a-f]{40}$/.test(g))) return { why: `the group in the record of ${name} cannot be read` };
  const { why, steps } = groupOf(group);
  if (why) return { why: `the group of run ${record.run} does not hold: ${why}` };
  const mine = steps.find((s) => s.id === id);
  if (mine?.name !== name) return { why: `${name} is not in the group of run ${record.run} (${steps.map((s) => s.name).join(', ')})` };
  if (record.tree !== mine.tree) return { why: `the record of ${name} does not hold the code tree of ${mine.commit}` };
  if (saidIn(read(mine.report) ?? '') !== saidIn(mine.said)) return { why: `${mine.report} says something else than in ${mine.commit}, before run ${record.run}; only "Verify:" lines may be added` };
  const ran = steps.at(-1).tree;
  if (!body.startsWith(headOf(record.run, ran, steps))) return { why: `${logOf(record)} is not the log of this group` };
  return { ran };
}

function verified() {
  const { id } = stepArgs();
  runsFolder();
  if (reviewFollows(id)) return console.log('full verify due after the review');
  if (BLOCKED.test(read(`autobuild/reports/${id}.review.md`) ?? '')) stop(`the review of ${id} says STATUS: BLOCKED`);
  const now = codeTree();
  const why = [];
  const hub = onGithub(id, now);
  if (hub?.commit) return ok(`GitHub's run of this code is green in all ${JOBS.length} jobs (${hub.commit})${hub.note}`);
  if (hub) why.push(hub.why);
  for (const [name, report] of [
    [id, `autobuild/reports/${id}.md`],
    [`${id}-review`, `autobuild/reports/${id}.review.md`],
  ]) {
    const record = runOf(name);
    if (record === null) {
      why.push(`no run of ${name}`);
      continue;
    }
    const { ran, why: fault } = ranOn(record, id, name);
    if (fault) {
      why.push(fault);
      continue;
    }
    const line = lastLine(readRun(logOf(record)) ?? '');
    const end = END.exec(line);
    if (!end) why.push(`run ${record.run} of ${name} has no end: "${line}"`);
    else if (end[1] !== '0') why.push(`run ${record.run} of ${name} exited ${end[1]}`);
    else if (end[4] === 'changed') why.push(`${COUNTS} changed while run ${record.run} of ${name} ran`);
    else if (end[3] !== record.run || end[4] !== ran) why.push(`${logOf(record)} is not the log of run ${record.run}`);
    else if (record.tree !== now) why.push(`run ${record.run} of ${name} is stale: ${COUNTS} changed since`);
    else if (!(read(report) ?? '').split('\n').includes(`Verify: exit 0 in ${end[2]} s, run ${record.run}`)) {
      why.push(`${report} lacks the line "Verify: exit 0 in ${end[2]} s, run ${record.run}"`);
    } else return ok(`full pnpm verify of this code exited 0 in ${end[2]} s (${logOf(record)})`);
  }
  stop(why.join('; '));
}

// ---------- the static checks beside tests, and one command alone ----------

/** Runs a command to its end; `how`: 'show' its output, 'keep' it, or both ('tee'). */
function run(command, argv, how = 'show', env = {}) {
  return new Promise((resolve) => {
    let out = '';
    const stdio = how === 'show' ? 'inherit' : 'pipe';
    const child = spawn(command, argv, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', stdio, stdio] });
    for (const from of [child.stdout, child.stderr]) {
      from?.on('data', (d) => {
        out += d;
        if (how === 'tee') process.stdout.write(d);
      });
    }
    child.on('error', (e) => resolve({ code: 127, out: `${out}${e}` }));
    child.on('close', (code) => resolve({ code: code ?? 1, out }));
  });
}

const LARGE = ['packages/db', 'packages/records'];
/**
 * typecheck, lint and check use no database, so they run beside the tests: at the same time, or
 * one after another beside the large sets, which need the CPUs. All must exit 0.
 */
async function beside() {
  // `with:<seconds>=<command>`: a gate command on another database, with a time limit of its own.
  const others = [];
  const tested = [];
  for (const arg of args) {
    const m = /^with:(\d+)=(\S.*)$/s.exec(arg);
    if (m) others.push({ seconds: m[1], command: m[2] });
    else if (arg.startsWith('with')) stop(`"${arg}" is not with:<seconds>=<command>`);
    else tested.push(arg);
  }
  if (tested.length === 0) stop("usage: beside ['with:<seconds>=<command>'] <test path>...");
  for (const path of tested) if (!path.startsWith('-') && !existsSync(join(root, path))) stop(`${path} does not exist`);
  takeLock(`beside ${args.join(' ')}`);
  if ((await run('node', ['tools/db/ensure.mjs'])).code !== 0) stop('node tools/db/ensure.mjs failed');
  const phase = async (name) => ({ name: `pnpm ${name}`, ...(await run('pnpm', [name], 'keep')) });
  const other = async ({ seconds, command }) => ({ name: `"${command}" (at most ${seconds} s)`, ...(await run('timeout', [seconds, 'bash', '-c', command], 'keep')) });
  const names = ['typecheck', 'lint', 'check'];
  const lane = async () => {
    if (!tested.some((a) => LARGE.includes(a.replace(/\/$/, '')))) return Promise.all(names.map(phase));
    const done = [];
    for (const name of names) done.push(await phase(name));
    return done;
  };
  const [phases, tests, more] = await Promise.all([lane(), run('pnpm', ['test', ...tested]), Promise.all(others.map(other))]);
  for (const m of more) console.log(`\n--- ${m.name} exited ${m.code}\n${m.out.slice(-1500)}`);
  const bad = [...phases, ...more].filter((p) => p.code !== 0);
  for (const b of bad) console.error(`\n--- ${b.name} exited ${b.code}\n${b.out.slice(-6000)}`);
  const failed = bad.map((b) => b.name);
  if (tests.code !== 0) failed.push(`pnpm test ${tested.join(' ')}`);
  if (failed.length) stop(`failed: ${failed.join('; ')}`);
  ok(`typecheck, lint, check${others.map((o) => `, "${o.command}"`).join('')} and the tests passed`);
}

async function alone() {
  if (args.length === 0) stop('usage: alone <command>...');
  takeLock(args.join(' '));
  const { code } = await run(args[0], args.slice(1));
  process.exit(code);
}

// ---------- the KPIs of the ledger ----------

const LEDGER_TESTS = 'packages/server/test/ledger';
const KL = {
  KL1: {
    file: `${LEDGER_TESTS}/balances.test.ts`,
    line: /^KL1: (\d+) operations, (\d+) entities, (\d+) years, (\d+) differences$/,
    good: ([n, entities, years, differences]) => n >= 2000 && entities >= 3 && years >= 2 && differences === 0,
    want: 'at least 2000 operations, 3 entities, 2 years, 0 differences',
  },
  KL2: {
    file: 'packages/db/test/ledger/guards.test.ts',
    line: /^KL2: (\d+) of (\d+) refused$/,
    good: ([refused, tried]) => refused === tried && tried >= 60,
    want: 'all of at least 60 refused',
  },
  KL3: {
    file: `${LEDGER_TESTS}/gap-free.test.ts`,
    line: /^KL3: (\d+) postings, (\d+) refused, (\d+) numbers, (\d+) gaps, (\d+) duplicates$/,
    good: ([n, refused, numbers, gaps, twice]) => n === 200 && refused === 20 && numbers === 180 && gaps + twice === 0,
    want: '200 postings, 20 refused, 180 numbers, 0 gaps, 0 duplicates',
  },
  KL4: {
    file: `${LEDGER_TESTS}/post-latency.test.ts`,
    line: /^KL4: (\d+) runs, (\d+) lines, p95 ([\d.]+) ms$/,
    good: ([runs, lines, p95]) => runs >= 100 && lines >= 50 && p95 <= 800,
    want: 'at least 100 runs, 50 lines, p95 at most 800 ms',
  },
};
async function kl() {
  const [name] = args;
  if (args.length !== 1 || !Object.hasOwn(KL, name)) stop(`usage: kl <${Object.keys(KL).join(' | ')}>`);
  const { file, line, good, want } = KL[name];
  if (!existsSync(join(root, file))) stop(`${file} does not exist`);
  takeLock(`kl ${name}`);
  const { code, out } = await run('pnpm', ['test', file], 'tee', { KL_RUN: '1', NO_COLOR: '1' });
  if (code !== 0) stop(`${name}: pnpm test ${file} exited ${code}`);
  const lines = out.split('\n').map((l) => l.replace(/\u001b\[[0-9;]*m/g, '').trim());
  const found = lines.map((l) => line.exec(l)).filter(Boolean);
  if (found.length !== 1) stop(`${name}: this run printed ${found.length} lines of the form ${line.source}, want one`);
  if (!good(found[0].slice(1).map(Number))) stop(`"${found[0][0]}" misses the target: ${want}`);
  ok(found[0][0]);
}

// ---------- readings ----------

const kpi = (id) => {
  const reading = JSON.parse(text('autobuild/kpi.json'))[id];
  if (!reading) stop(`autobuild/kpi.json has no reading ${id}`);
  if (reading.pass !== true) stop(`${id} does not pass: ${reading.detail}`);
  return reading;
};

function k1() {
  const named = { tables: [], procedures: [] };
  for (const arg of args) {
    const [name, list] = arg.split('=');
    if (!Object.hasOwn(named, name) || !list) stop('usage: k1 [tables=a,b] [procedures=x.y,z]');
    named[name] = list.split(',');
  }
  const { detail } = kpi('K1');
  for (const name of ['tenant tables', 'tenant procedures']) {
    const m = new RegExp(`${name} covered (\\d+) of (\\d+)`).exec(detail);
    if (!m) stop(`the K1 reading does not say "${name} covered": ${detail}`);
    if (m[1] !== m[2]) stop(`${name}: ${m[1]} of ${m[2]} covered`);
  }
  const rows = text('packages/db/test/tenant-rows.ts');
  for (const table of named.tables) {
    if (!new RegExp(`^  ${table}:`, 'm').test(rows)) stop(`packages/db/test/tenant-rows.ts has no factory ${table}`);
  }
  if (named.procedures.length) {
    const inputs = text('packages/server/test/isolation-inputs/ledger.ts');
    for (const name of named.procedures) {
      if (!inputs.includes(`'${name}'`)) stop(`isolation-inputs/ledger.ts has no input for ${name}`);
    }
  }
  ok(detail);
}

/** Passes only when the last accept:run stopped K1 at its time limit; the gate then runs K1 to its end. */
function k1TimeOnly() {
  const entry = JSON.parse(text('docs/acceptance/suites.json')).find((s) => s.id === 'kpi:k1');
  if (!entry || Date.now() - Date.parse(entry.at) > 600_000) stop('no fresh kpi:k1 entry in docs/acceptance/suites.json');
  if (entry.timedOut !== true) stop(`kpi:k1 ended "${entry.result}" and not on time: that is a failure`);
  if ((entry.counts?.failed ?? 0) > 0) stop('kpi:k1 had a failed test before its time limit');
  ok(`kpi:k1 stopped at its time limit after ${entry.seconds} s; it stays recorded as missed and now runs to its end`);
}

const MIGRATIONS = ['1800_ledger_accounts', '1801_ledger_balances', '1802_ledger_journal', '1803_ledger_settings', '1804_ledger_guard_repair', '1805_rt_ledger_entry_posted_idx', '1806_retained_ledger_accounts'];
function k4() {
  const { detail } = kpi('K4');
  // A later repair of the track (18xx) counts too.
  const repairs = [MIGRATED, 'packages/db/migrations/platform'].flatMap((dir) => readdirSync(join(root, dir))).filter((f) => /^18\d\d_.*\.sql$/.test(f)).map((f) => f.slice(0, -4));
  const missing = [...new Set([...MIGRATIONS, ...repairs])].filter((name) => !detail.includes(name));
  if (missing.length) stop(`the run did not apply ${missing.join(', ')} under load: ${detail}`);
  ok(detail);
}

const median = (list) => [...list].sort((x, y) => x - y)[Math.floor(list.length / 2)];
/** One K6 run as `pnpm kpi:k6 --gate` makes it; the targets (150 ms, 350 kB) hold for every run. */
async function k6Run(id) {
  const { code } = await run('pnpm', ['kpi:k6', '--gate'], 'show', { K6_STEP: id });
  if (code !== 0) stop(`pnpm kpi:k6 --gate exited ${code}`);
  return kpi('K6').value;
}

/**
 * The rule, fixed before any measurement. Start: three runs, their median. Compare: the shell at
 * most 1.0 kB above the start, or at most the ceiling of a line `- T18LS25: K6 at most <X> kB: <why>` in
 * docs/DECISIONS.md. Navigation at most 30 ms above the start; when the first
 * run is above it, two more runs are made and the median of the three counts, whatever they say.
 */
async function k6() {
  const [mode, id, given] = args;
  if (!['start', 'compare'].includes(mode) || !STEP.test(id ?? '') || (given !== undefined && !(mode === 'compare' && given === 'measured'))) {
    stop('usage: k6 start <step id> | k6 compare <step id> [measured]');
  }
  const rows = (step) =>
    [...text('docs/KPI_LOG.md').matchAll(/^\| \S+ \| (\S+) \| K6 \| navigation p95 ([\d.]+) ms; shell ([\d.]+) kB/gm)]
      .filter((m) => m[1] === step)
      .map((m) => ({ navP95Ms: Number(m[2]), shellKb: Number(m[3]) }));
  takeLock(`k6 ${mode} ${id}`);
  if (mode === 'start') {
    const values = [];
    for (let n = 0; n < 3; n++) values.push(await k6Run(id));
    return ok(`start: p95 ${median(values.map((v) => v.navP95Ms))} ms (median of ${values.map((v) => v.navP95Ms).join(', ')}), shell ${median(values.map((v) => v.shellKb))} kB`);
  }
  const first = rows('T18LS01').slice(-3);
  if (first.length < 3) stop(`docs/KPI_LOG.md has ${first.length} K6 rows of T18LS01, want three (the start reading)`);
  const start = { navP95Ms: median(first.map((v) => v.navP95Ms)), shellKb: median(first.map((v) => v.shellKb)) };
  if (given && rows(id).length === 0) stop(`docs/KPI_LOG.md has no K6 row of ${id}`);
  const values = [given ? kpi('K6').value : await k6Run(id)];
  if (values[0].navP95Ms > start.navP95Ms + 30) values.push(await k6Run(id), await k6Run(id));
  const nav = median(values.map((v) => v.navP95Ms));
  const shell = Math.max(...values.map((v) => v.shellKb));
  const ceilings = [...text('docs/DECISIONS.md').matchAll(/^- T18LS25: K6 at most ([\d.]+) kB: \S/gm)].map((m) => Number(m[1]));
  const most = Math.min(350, Math.max(start.shellKb + 1, ...ceilings));
  const now = `shell ${shell} kB (start ${start.shellKb}, at most ${most.toFixed(2)}), p95 ${nav} ms of ${values.map((v) => v.navP95Ms).join(', ')} (start ${start.navP95Ms}, at most ${(start.navP95Ms + 30).toFixed(1)})`;
  if (shell > most + 1e-9) stop(`${now}: the shell is over`);
  if (nav > start.navP95Ms + 30) stop(`${now}: navigation is over`);
  ok(now);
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
        return readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(`T18L_E2E_RUN=${mark}`);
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
  takeLock('e2e');
  const state = JSON.parse(read('autobuild/state.json') ?? '{}').current ?? {};
  const key = `${state.id ?? 'none'}.${state.phase ?? ''}.${state.attempt ?? 0}`;
  const marker = join(root, '.tmp/t18l-e2e-failed');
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
      env: { ...process.env, T18L_E2E_RUN: mark },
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
    console.error(`t18l e2e: run ${n} ended on the time limit with no failed test`);
  }
  give('test:e2e ended on its time limit twice, alone, with no failed test: time only');
}

// ---------- the documents ----------

/** The text of the section `heading`, up to the next heading of level 2. */
function section(file, heading) {
  const all = `\n${text(file)}`;
  const at = all.indexOf(`\n${heading}\n`);
  if (at < 0) stop(`${file} has no heading "${heading}"`);
  const rest = all.slice(at + heading.length + 1);
  const end = rest.indexOf('\n## ');
  return end < 0 ? rest : rest.slice(0, end);
}

function docs() {
  const wanted = [
    ['docs/ARCHITECTURE.md', '## Ledger core (track T18L)', [
      'rt_ledger_account', 'rt_ledger_entry', 'rt_ledger_line', 'ledger_balances', 'ledger_settings', 'pack_id',
      'ledger_entry_state', 'ledger_entry_check', 'ledger_entry_balances', 'ledger_account_guard', 'ledger_balances_guard',
      'ledgerTypes', 'installChart', 'postEntry', 'createSystemEntry', 'postManualEntry', 'reverseEntry',
      'reverseSystemEntry', 'systemReads', 'postedSums', 'ledgerSums', 'ledgerSumsSystem', 'fullLedgerReader', 'verifyBalances', 'requirePack',
      'ledger.chart.install', 'ledger.entries.check', 'ledger.entries.post', 'ledger.entries.reverse',
      'ledger.settings.get', 'ledger.settings.set', 'ledger.entry.posted', 'ledger.entry.reversed',
      'ledgeraccounts', '### What the server offers to TUI15', 'docs/design/part-60.md', 'autobuild/UI_DEFERRED.md']],
    ['docs/RUNBOOK.md', '## Ledger (track T18L)', [
      'verify-balances', 'period_locked', 'pack_not_applied', 'money.packs.apply', 'ledger.chart.install', 'finance.periods.lock']],
    ['docs/BUILD_REPORT.md', '## Final build, track T18L', [
      'KL1', 'KL2', 'KL3', 'KL4', 'K1', 'K2', 'K4', 'K6', 'KA', 'docs/contracts/tenancy.md',
      'docs/contracts/records.md', 'docs/contracts/permissions.md', 'Not verified', 'Deploy']],
  ];
  for (const [file, heading, words] of wanted) {
    const body = section(file, heading);
    const missing = words.filter((w) => !body.includes(w));
    if (missing.length) stop(`${file}, "${heading}" does not name: ${missing.join(', ')}`);
  }
  if (!/^\| `?(pnpm )?verify`? \|.*\bexit 0\b.*\b\d+ s\b/m.test(section('docs/BUILD_REPORT.md', '## Final build, track T18L'))) {
    stop('docs/BUILD_REPORT.md, "## Final build, track T18L" has no table row `| verify | ... exit 0 in <n> s ... |`');
  }
  if (!text('docs/HUMAN_TODO.md').includes('`ledger.core`')) stop('docs/HUMAN_TODO.md does not name `ledger.core`');
  if (/no package imports it yet \(track T18L/.test(text('docs/ARCHITECTURE.md').replace(/\s+/g, ' '))) {
    stop('docs/ARCHITECTURE.md still says that no package imports @erp/ledger');
  }
  if (/The package is not used by the app yet\. `packages\/ledger`/.test(text('docs/ARCHITECTURE.md').replace(/\s+/g, ' '))) {
    stop('docs/ARCHITECTURE.md still says that the app does not use packages/ledger');
  }
  ok('the documents hold their T18L text');
}

// ---------- what other tracks must have brought ----------

const has = (file, ...words) => () => {
  const body = read(file);
  return body === null ? `${file} is missing` : words.filter((w) => !body.includes(w)).map((w) => `${file} has no "${w}"`)[0];
};
/** A name in any file below `dir`: other tracks may have placed it in another file than designed. */
const named = (dir, ...words) => () => {
  for (const word of words) {
    const r = spawnSync('git', ['grep', '-lF', '--untracked', '-e', word, '--', dir], { cwd: root, encoding: 'utf8' });
    if (r.status !== 0) return `nothing under ${dir} names ${word}`;
  }
};
const MIGRATED = 'packages/db/migrations/tenant';
const anyOf = (what, ...files) => () => (files.some((f) => existsSync(join(root, f))) ? undefined : `${what} (none of ${files.join(', ')})`);
/** A track is closed when its run was moved to the archive (`autobuild/CHAIN.md` step 6 a). */
const closed = (track) => anyOf(`track ${track} is not closed in this branch`, `autobuild/archive/${track}/plan.json`);
const reviewed = (track, id) =>
  anyOf(`${id} has no review report`, `autobuild/reports/${id}.review.md`, `autobuild/archive/${track}/reports/${id}.review.md`);
// The document foundations (track T15D) are named by what they are, not by step ids, which its own
// plan has renumbered once already.
const PARTS = {
  T14K: [closed('T14K'), has(`${MIGRATED}/1420_money_country_packs.sql`, 'country_pack_entities'), has('packages/server/src/packs/index.ts', 'requirePack'), has('packages/server/src/packs/apply.ts', 'definePackApplier')],
  T12D: [closed('T12D'), named('packages/records/src', 'NAMED_ACTION_PATTERN'), named('packages/records/src/contract.ts', 'allows(')],
  T14F: [reviewed('T14F', 'T14FS05'), named('packages/records/src/contract.ts', 'legalEntity:'), named('packages/records/src', 'legalEntity')],
  T14N: [named('packages/records/src', '{FY}'), named('packages/server/src/money', 'raiseCounter')],
  'documents.guards': [named(MIGRATED, 'tenant_fn.document_guard'), named(MIGRATED, 'tenant_fn.document_line_guard'), named(MIGRATED, 'tenant.period_locks')],
  'finance.periods': [named('packages/server/src/finance', 'assertPeriodOpen'), named('packages/config/src/features.ts', 'finance.periods')],
  'documents.registry': [named('packages/records/src/model', 'TYPED_TABLES'), named('packages/records/src/model', 'mapAll')],
  'documents.store': [named('packages/records/src/store', 'document_posted'), named('packages/records/src/store', 'dropSystem')],
  'documents.system': [named('packages/records/src', 'insertSystemRows'), named('packages/records/src', 'writeSystemColumns'), named('packages/records/src', 'lockDocument'), named('packages/records/src', 'readChildren')],
  'documents.numbers': [named('packages/records/src', 'takePostingNumber'), named('packages/records/src/contract.ts', "'post'")],
  'closed.T14F': [closed('T14F')],
  'closed.T14N': [closed('T14N')],
  'closed.T15D': [closed('T15D')],
};
function needs() {
  if (args.length === 0) stop(`usage: needs <${Object.keys(PARTS).join(' | ')}>...`);
  const why = [];
  for (const part of args) {
    if (!Object.hasOwn(PARTS, part)) stop(`unknown part ${part}`);
    for (const check of PARTS[part]) {
      const missing = check();
      if (missing) why.push(`${part}: ${missing}`);
    }
  }
  if (why.length) stop(`${why.join('; ')}. Merge the branch that brings it first (autobuild/steps/NEEDS.md)`);
  ok(`${args.join(', ')} in this branch`);
}

const commands = { verify, _verify: verifyRun, wait, verified, beside, alone, needs, kl, k1, 'k1-time-only': k1TimeOnly, k4, k6, e2e, docs };
if (!Object.hasOwn(commands, cmd ?? '')) stop(`usage: ${Object.keys(commands).filter((c) => !c.startsWith('_')).join(' | ')}`);
await commands[cmd]();
