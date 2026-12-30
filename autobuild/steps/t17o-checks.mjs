// Checks of the gates of track T17O; plain node, no dependency. Every command exits 1 with a
// message when its fact does not hold. <id> is a step id (T17OS01 ...); `review` names the run on
// the code a review changed, which has its own log. The mechanism is that of track T15K.
//
// WHO RUNS THE FULL VERIFY: the orchestrator alone, here (`verify`, `wait`) or on GitHub (`github`);
// it writes the line into the report and runs `verified`. A builder writes `Verify: pending` and
// ends. A reviewer never runs one: when a review after the run changed code, the orchestrator runs
// `verify <id> review` once on the reviewed code. A run is not repeated on content it was already
// run on. Steps T17OS04 to T17OS17 are groups; autobuild/PLAN_REVIEW.md, "Folded on 30 December
// 2026", says which former step went where.
//   ready <id>              what the step needs of other tracks is in this branch (NEEDS and WAITS below), its
//                           brief was refreshed against the merged code (a main of origin/main that is merged here;
//                           T17OS04 to T17OS17 also T15I's commit before it is in main, from T17OS07a on exactly the
//                           newest one merged; T17OS20 to T17OS22: a main that holds T15I archived), and its
//                           protected paths exist. Fetch origin/main first
//   verify <id> [review]    starts a full `pnpm verify` detached; the log is .tmp/<id>[-review]-verify.log.
//                           Starts nothing when a run of this very content (any step's) ended: with exit 0
//                           it takes that log over, with another exit it exits 1 (repair first). A last word
//                           `again` runs a red one again: only when every failed test passes alone
//   wait <id> [review]      waits up to 8.5 minutes for that run and prints its last line
//   github <id> [review]    GitHub's run on the pushed head as the full verify (orders 1031 and 1038 of the board): every job
//                           of ci.yml green on exactly this code; writes the same log as `verify`. Refuses when any run
//                           of this commit or a local one of this content was not green; the last word `again` as in `verify`
//   verified <id>           one full verify ran to its end with exit 0 on the code as it is now, and is in
//                           the report (<id>.md, or <id>.review.md for the run after a review). Steps that
//                           stand on each other may share one run (order 1214 of the board): see `stacked`
//   beside <test path>...   typecheck, lint and check in one lane beside `pnpm test <paths>`
//   start <name> [step]     starts a long run detached (RUNS below: k1, k2, k3, k4, k6, a11y, e2e; k4 and k3 name the
//                           step in their reading, T17OS20 without one); one long run at a time
//   wait <name>             waits up to 8.5 minutes for it and prints its last line
//   k1                      the last K1 reading covers every table, procedure and job, this track's among them
//   k1own                   runs the isolation suite once: its seconds, those of this track's cases, the slowest files
//   base                    prints the merged commit of main (for pnpm kpi:k3:compare --base)
//   k6                      the last K6 reading against the start reading T17OMAIN (merged main without this track)
//   k4                      the last K4 run applied 1700, 1701 and 1702 under load
//   e2e                     the browser suite; run again only when it ended on time with no failed test
//   docs                    what T17OS21 must have written
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [cmd, ...args] = process.argv.slice(2);
const stop = (message) => {
  console.error(`t17o ${cmd ?? ''}: ${message}`);
  process.exit(1);
};
const ok = (message) => console.log(`t17o ${cmd}: ${message}`);
const read = (file, from = root) => (existsSync(join(from, file)) ? readFileSync(join(from, file), 'utf8') : null);
const text = (file) => read(file) ?? stop(`${file} is missing`);

// ---------- the full verify ----------

/** The tree id of everything git would keep, outside `autobuild` and `docs`, as it is on disk now. */
function codeTree() {
  mkdirSync(join(root, '.tmp'), { recursive: true });
  const index = join(root, `.tmp/t17o-index-${process.pid}`);
  const env = { ...process.env, GIT_INDEX_FILE: index };
  const git = (...a) => {
    const r = spawnSync('git', a, { cwd: root, env, encoding: 'utf8' });
    if (r.status !== 0) stop(`git ${a[0]} failed: ${r.stderr}`);
    return r.stdout.trim();
  };
  try {
    const own = spawnSync('git', ['rev-parse', '--git-path', 'index'], { cwd: root, encoding: 'utf8' }).stdout.trim();
    // In a second worktree git answers an absolute path.
    copyFileSync(resolve(root, own), index);
    git('rm', '-r', '-q', '-f', '--cached', '--ignore-unmatch', '--', 'autobuild', 'docs');
    git('add', '-A', '--', '.', ':(exclude)autobuild', ':(exclude)docs');
    return git('write-tree');
  } finally {
    rmSync(index, { force: true });
  }
}

const STEP_ID = /^T17OS\d\d[a-z]?$/;

const logOf = (id, review) => `.tmp/${id}${review ? '-review' : ''}-verify.log`;

function stepArgs() {
  const [id, ...words] = args;
  const known = { verify: ['review', 'again'], wait: ['review'], github: ['review', 'again'], verified: [] }[cmd] ?? [];
  if (!STEP_ID.test(id ?? '') || words.some((w, i) => !known.includes(w) || words.indexOf(w) !== i)) {
    stop(`usage: ${cmd} <step id>${known.map((w) => ` [${w}]`).join('')}`);
  }
  return { id, log: logOf(id, words.includes('review')), again: words.includes('again') };
}
const lastLine = (body) => body.trimEnd().split('\n').pop();

/** One long run at a time in this folder: the file holds the process id of the one that goes on. */
const RUNNING = '.tmp/t17o-running';

/** Runs `command` detached; the log starts with `head` and ends with `exit <code> in <n> s`. */
function detach(command, log, head) {
  const [pid, name] = (read(RUNNING) ?? '').split(' ');
  if (/^\d+$/.test(pid) && (read(`/proc/${pid}/cmdline`, '/') ?? '').includes(name)) {
    stop(`another long run goes on (process ${pid}, log ${name}); wait for it`);
  }
  mkdirSync(join(root, '.tmp'), { recursive: true });
  writeFileSync(join(root, log), `${head}\n`);
  const script = `s=$(date +%s); ( ${command} ) >> ${log} 2>&1; c=$?; echo "exit $c in $(( $(date +%s) - s )) s" >> ${log}`;
  const child = spawn('bash', ['-c', script], { cwd: root, detached: true, stdio: 'ignore' });
  writeFileSync(join(root, RUNNING), `${child.pid} ${log}`);
  child.unref();
  ok(`started; log ${log}`);
}

/** The test reports of the last green full run, for tools/test/count.mjs (T17OS21). */
const COUNTS = '.tmp/verify-counts';
const ENDED = /^exit (\d+) in (\d+) s$/;

function verify() {
  const { log, again } = stepArgs();
  const head = `tree ${codeTree()}`;
  // The same content is not run twice: neither after a review that changed no code, nor for a step
  // that changed only documents, nor a red one before something was repaired.
  const ends = readdirSync(join(root, '.tmp'))
    .filter((name) => /^T17OS\d\d[a-z]?(-review)?-verify\.log$/.test(name))
    .map((name) => `.tmp/${name}`)
    .filter((l) => read(l).split('\n', 1)[0] === head)
    .map((l) => [l, ENDED.exec(lastLine(read(l)))])
    .filter(([, end]) => end);
  const green = ends.find(([, end]) => end[1] === '0');
  if (green) {
    // Its log, tree line and end included, becomes this step's, for `wait` and `verified`.
    if (green[0] !== log) copyFileSync(join(root, green[0]), join(root, log));
    return ok(`this content was already verified: exit 0 in ${green[1][2]} s (${green[0]}); nothing started`);
  }
  if (ends.length && !again) {
    stop(`this content already ended with exit ${ends[0][1][1]} (${ends[0][0]}): repair it first, or say \`again\` when every failed test passes alone`);
  }
  // The counts of a green run are kept: every later `verify.mjs`, `beside` included, empties .tmp/verify.
  detach(`pnpm verify && rm -rf ${COUNTS} && cp -r .tmp/verify ${COUNTS}`, log, head);
}

/** The long runs besides `verify`. Their seconds are the last line of their log. */
const SELF = 'node autobuild/steps/t17o-checks.mjs';
const RUNS = {
  k1: () => `pnpm kpi:k1 --gate && ${SELF} k1`,
  k2: () => 'pnpm kpi:k2 --gate',
  k3: (step) => `K3_STEP=${step} pnpm kpi:k3 --gate && pnpm kpi:k3:compare --base "$(${SELF} base)"`,
  k4: (step) => `K4_STEP=${step} pnpm accept:run --only kpi:k4 --strict && ${SELF} k4`,
  k6: (step) => `K6_STEP=${step} pnpm accept:run --only kpi:k6 --strict && ${SELF} k6`,
  a11y: () => 'pnpm accept:run --only test:a11y --strict',
  e2e: () => `${SELF} e2e`,
};

function start() {
  const [name, step = 'T17OS20'] = args;
  if (!Object.hasOwn(RUNS, name ?? '') || !STEP_ID.test(step)) stop(`usage: start ${Object.keys(RUNS).join(' | ')} [step id]`);
  detach(RUNS[name](step), `.tmp/t17o-run-${name}.log`, `${name} for ${step}`);
}

async function wait() {
  const log = Object.hasOwn(RUNS, args[0] ?? '') ? `.tmp/t17o-run-${args[0]}.log` : stepArgs().log;
  const until = Date.now() + 510_000;
  while (!ENDED.test(lastLine(text(log))) && Date.now() < until) {
    await new Promise((done) => setTimeout(done, 5000));
  }
  console.log(lastLine(text(log)));
}

/** The steps that may share one whole run (orders 1214 and 1219 of the board), and the ref that holds the stack. */
const STACK_STEPS = ['T17OS07a', 'T17OS08', 'T17OS10', 'T17OS11', 'T17OS14', 'T17OS17'];
const STACK_REF = 'refs/stack/t17o';

/**
 * One whole run for a stack of steps that stand on each other. The step's report then has the two lines
 *   Stack: <full id of the last commit, the one that run was of; what STACK_REF names now>
 *   Step commit: <full id of the step's own commit in that stack>
 * and in `autobuild/reviews-pending/<step>.review.md`, its own review, the LAST line that begins with
 * `Reviewed:` is `Reviewed: <the same step commit> approved`. A repair goes into the commit of its step and
 * the stack is made anew, never on top: from the step's commit up there are only one commit for each step
 * and those named `T17O closing line: `. Fetch STACK_REF from the stack's branch before every gate.
 * Answers why the run does not count for the step, or null when it does. `ran` is the tree id the run
 * began on, `now` the one at the gate. The step's own checks run on this same code in the gate itself.
 */
function stacked(id, report, ran, now) {
  if (!STACK_STEPS.includes(id)) return `${id} is no step that may share a run`;
  const lines = (body, name) => [...body.matchAll(new RegExp(`^${name}: ([0-9a-f]{40})$`, 'gm'))].map((m) => m[1]);
  const [stacks, steps] = [lines(report, 'Stack'), lines(report, 'Step commit')];
  if (stacks.length !== 1 || steps.length !== 1) return 'the report needs one line "Stack: <commit>" and one "Step commit: <commit>"';
  const [stack, step] = [stacks[0], steps[0]];
  const git = (env, ...a) => {
    const r = spawnSync('git', a, { cwd: root, env: { ...process.env, ...env }, encoding: 'utf8' });
    return r.status === 0 ? r.stdout.trim() : null;
  };
  const treeOf = (commit) => {
    const env = { GIT_INDEX_FILE: join(root, `.tmp/t17o-stack-${process.pid}`) };
    try {
      if (git(env, 'read-tree', commit) === null) stop(`git cannot read ${commit}`);
      if (git(env, 'rm', '-r', '-q', '-f', '--cached', '--ignore-unmatch', '--', 'autobuild', 'docs') === null) stop('git rm failed');
      return git(env, 'write-tree') ?? stop('git write-tree failed');
    } finally {
      rmSync(env.GIT_INDEX_FILE, { force: true });
    }
  };
  const top = git({}, 'rev-parse', '--verify', '-q', `${STACK_REF}^{commit}`);
  if (top !== stack) return `the stack's last commit is now ${top ?? `unknown (no ${STACK_REF})`}, not ${stack}`;
  const line = git({}, 'rev-list', '--first-parent', '--parents', stack);
  if (line === null) return `git cannot list the commits under ${stack}`;
  const above = line.split('\n').map((l) => l.split(' '));
  const at = above.findIndex(([commit]) => commit === step);
  if (at < 0) return `${step} is not a commit the stack ${stack} stands on`;
  if (above.slice(0, at).some((ids) => ids.length > 2)) return `something is merged between ${step} and ${stack}`;
  const names = above.slice(0, at + 1).map(([commit]) => git({}, 'log', '-1', '--format=%s', commit) ?? '');
  const stepNames = names.filter((n) => !n.startsWith('T17O closing line: ')).map((n) => n.split(':', 1)[0]);
  if (stepNames.at(-1) !== id) return `the commit ${step} is not named "${id}: ..."`;
  if (stepNames.some((n, k) => !STACK_STEPS.includes(n) || stepNames.indexOf(n) !== k)) return `above ${step} there is more than one commit for each step: ${stepNames.join(', ')}`;
  // A closing line above the step is for what no step may change; one that changes the step's files is a repair.
  const files = (commit) => (git({}, 'diff-tree', '-r', '--no-commit-id', '--name-only', '--no-renames', commit, '--', '.', ':(exclude)autobuild', ':(exclude)docs') ?? stop(`git cannot read ${commit}`)).split('\n').filter(Boolean);
  const own = new Set(files(step));
  const again = above.slice(0, at).filter((_, k) => names[k].startsWith('T17O closing line: ')).flatMap(([commit]) => files(commit).filter((f) => own.has(f)).map((f) => `${commit} ${f}`));
  if (again.length) return `a closing line above ${step} changes the step's files: ${again.join(', ')}`;
  if (ran !== treeOf(stack)) return `the run is not one of the code of ${stack}`;
  if (now !== treeOf(step)) return `the code is not that of the step's commit ${step}`;
  // docs and autobuild are outside the tree id: shared lists and reports may differ, these two may not.
  const kept = ['docs/contracts', 'autobuild/steps', ':(exclude)autobuild/steps/t17o-checks.mjs'];
  const other = [git({}, 'diff', '--name-only', step, '--', ...kept), git({}, 'ls-files', '--others', '--', ...kept)];
  if (other.some((names) => names !== '')) return `contracts or briefs differ from ${step}: ${other.map((o) => o ?? 'git failed').join(' ').trim()}`;
  // A red run of the step's own code is not covered by a green one of the stack.
  const red = readdirSync(join(root, '.tmp')).filter((n) => n.endsWith('.log') && read(`.tmp/${n}`).startsWith(`tree ${now}\n`) && /^exit [1-9]\d* in/.test(lastLine(read(`.tmp/${n}`))));
  if (red.length) return `a whole run of the step's own code was red: .tmp/${red[0]}`;
  const file = `autobuild/reviews-pending/${id}.review.md`;
  const review = read(file);
  if (review === null) return `${file} is missing: a step of a stack has its own review before the run counts`;
  const said = review.split('\n');
  const place = said.findLastIndex((l) => /^\W*Reviewed\b/i.test(l));
  const last = said[place] ?? '';
  if (last.trimEnd() !== `Reviewed: ${step} approved`) return `the last "Reviewed:" line of ${file} is "${last}", want "Reviewed: ${step} approved"`;
  if (said.slice(place + 1).some((l) => /^\W*(Final |Overall )?Verdict\b/i.test(l))) return `${file} has a verdict after its last "Reviewed:" line`;
  const second = `autobuild/reviews-pending/${id}.repair.review.md`;
  if (read(second) !== null) return `${second} is a second review: put it into ${file}, whose last word counts`;
  return null;
}

/** The report's line; a list mark, bold, backticks and a full stop around it do not matter. */
const VERIFY_LINE = /^\s*(?:[-*]\s+)?[*_`]*Verify:[*_`]*\s*[*_`]*exit 0 in (\d+) s[*_`]*\.?[*_`]*\s*$/m;

/** Jobs of ci.yml that only run on main; every other job has to be green. */
const MAIN_ONLY = ['migrate', 'deploy'];
/** Without one of these the list was not read as it stands in ci.yml. */
const KNOWN_JOBS = ['static', 'tests', 'verify', 'browser', 'second-factor', 'e2e'];

/** The names GitHub gives the jobs of ci.yml, one for each part of a matrix, without those that only run on main. */
function gateJobs() {
  const file = '.github/workflows/ci.yml';
  const jobs = text(file).split(/^jobs:[ \t]*$/m)[1] ?? stop(`${file} has no jobs`);
  const found = jobs.split(/^(?= {2}[\w-]+:[ \t]*$)/m).flatMap((job) => {
    const id = /^ {2}([\w-]+):/.exec(job)?.[1];
    if (id === undefined || MAIN_ONLY.includes(id)) return [];
    // Another name, a second list or lists of another form would make names this cannot tell.
    const matrix = /^ {6}matrix:[ \t]*\n((?: {8}.*\n)*)/m.exec(job)?.[1];
    const list = /^ {8}[\w-]+: \[([^\]\n]*)\][ \t]*\n$/.exec(matrix ?? '')?.[1];
    if (/^ {4}name:/m.test(job) || (/^ +matrix:/m.test(job) && !list)) stop(`${file}: the names of the job ${id} cannot be told here; teach gateJobs() its form`);
    return list ? list.split(',').map((part) => ({ id, name: `${id} (${part.trim()})` })) : [{ id, name: id }];
  });
  const lost = KNOWN_JOBS.filter((id) => !found.some((job) => job.id === id));
  if (lost.length) stop(`${file} has no job ${lost.join(', ')}`);
  return found.map((job) => job.name);
}

/** The logs in .tmp of a whole run that began on the tree id `code` and ended with another exit than 0. */
const redLogs = (code) =>
  readdirSync(join(root, '.tmp'))
    .filter((name) => name.endsWith('.log'))
    .map((name) => `.tmp/${name}`)
    .filter((file) => read(file).startsWith(`tree ${code}\n`) && (ENDED.exec(lastLine(read(file)))?.[1] ?? '0') !== '0');

/** The whole run of GitHub on the pushed head of the draft pull request, in place of a local one. */
function github() {
  const { log, again } = stepArgs();
  const out = (tool, ...a) => {
    const r = spawnSync(tool, a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
    if (r.status !== 0) stop(`${tool} ${a.slice(0, 2).join(' ')} failed: ${r.stderr.slice(0, 300)}`);
    return r.stdout;
  };
  const sha = out('git', 'rev-parse', 'HEAD').trim();
  if (out('git', 'status', '--porcelain', '--', '.', ':(exclude)autobuild', ':(exclude)docs').trim()) stop('the working tree differs from HEAD: GitHub tested the commit, not this');
  const repo = 'repos/Abdes77/System_infra';
  const runs = JSON.parse(out('gh', 'api', `${repo}/actions/workflows/ci.yml/runs?head_sha=${sha}&event=pull_request&per_page=100`)).workflow_runs;
  const [run, ...older] = runs.sort((a, b) => b.run_number - a.run_number);
  if (!run) stop(`GitHub has no run of ${sha}`);
  if (run.status !== 'completed' || run.conclusion !== 'success') stop(`run ${run.id} of ${sha}: ${run.status} ${run.conclusion ?? ''}`);
  if (run.run_attempt !== 1) stop(`run ${run.id} is attempt ${run.run_attempt}: a red run made green by running it again is no proof`);
  // The same content is not run twice, as in `verify`: an older run that was not green, here or there, still counts.
  const code = codeTree();
  const notGreen = [
    ...older.filter((o) => o.conclusion !== 'success').map((o) => `run ${o.id} of ${sha} (${o.conclusion ?? o.status})`),
    ...redLogs(code).map((file) => `the local run in ${file}`),
  ];
  if (notGreen.length && !again) stop(`not green before on this very content: ${notGreen.join(', ')}. Repair it first, or say \`again\` when every failed test passes alone, with a report line that names them and the cause`);
  const { jobs, total_count: total } = JSON.parse(out('gh', 'api', `${repo}/actions/runs/${run.id}/jobs?per_page=100`));
  if (jobs.length !== total) stop(`only ${jobs.length} of ${total} jobs were read`);
  const red = jobs.filter((j) => j.conclusion !== 'success' && !(j.conclusion === 'skipped' && MAIN_ONLY.includes(j.name)));
  if (red.length) stop(`not green: ${red.map((j) => `${j.name} (${j.conclusion})`).join(', ')}`);
  const absent = gateJobs().filter((name) => !jobs.some((j) => j.name === name));
  if (absent.length) stop(`the run has no job ${absent.join(', ')}`);
  // GitHub tests the merge of the head into main: the same code only while the head holds that main.
  const body = out('gh', 'api', `${repo}/actions/jobs/${jobs.find((j) => j.name === 'static').id}/logs`);
  const [, tested, base] = /Merge ([0-9a-f]{40}) into ([0-9a-f]{40})/.exec(body) ?? stop('the log does not say which merge was tested');
  if (tested !== sha) stop(`the run tested ${tested}, HEAD is ${sha}`);
  if (spawnSync('git', ['merge-base', '--is-ancestor', base, sha], { cwd: root }).status !== 0) stop(`the run tested HEAD merged into main ${base}, which is not in this branch: merge main, push, run again`);
  const seconds = Math.round((Date.parse(run.updated_at) - Date.parse(run.run_started_at)) / 1000);
  // GitHub hands over no test reports: counts of an earlier step must not pass for this one's (T17OS21 has its own way then).
  rmSync(join(root, COUNTS), { recursive: true, force: true });
  writeFileSync(join(root, log), `tree ${code}\nGitHub run ${run.id} of ${sha}, main ${base}: ${jobs.length} jobs, all green but the skipped ${MAIN_ONLY.join(' and ')}\nexit 0 in ${seconds} s\n`);
  ok(`run ${run.id} of ${sha} is green; write into the report: Verify: exit 0 in ${seconds} s (and that it is GitHub run ${run.id})`);
}

function verified() {
  const { id } = stepArgs();
  const now = codeTree();
  const why = [];
  for (const [log, report] of [
    [logOf(id, false), `autobuild/reports/${id}.md`],
    [logOf(id, true), `autobuild/reports/${id}.review.md`],
  ]) {
    const body = read(log);
    if (body === null) {
      why.push(`${log} is missing (in a new container: run verify and wait once more)`);
      continue;
    }
    const end = /^exit 0 in (\d+) s$/.exec(lastLine(body));
    const said = VERIFY_LINE.exec(read(report) ?? '');
    const ran = /^tree ([0-9a-f]{40})$/.exec(body.split('\n', 1)[0])?.[1];
    // A run of other code counts only for a step of a stack, and only for its first report.
    const inStack = ran !== now && report === `autobuild/reports/${id}.md` && /^Stack:/m.test(read(report) ?? '');
    if (!end) why.push(`the last line of ${log} is "${lastLine(body)}", want "exit 0 in <n> s"`);
    else if (ran !== now && !inStack) why.push(`${log} is stale: files outside autobuild/ and docs/ changed since that run began`);
    else if (!said) why.push(`${report} lacks the line "Verify: exit 0 in ${end[1]} s"`);
    else if (said[1] !== end[1]) why.push(`${report} says ${said[1]} s, ${log} ${end[1]} s`);
    else {
      const no = inStack ? stacked(id, read(report), ran, now) : null;
      if (no) why.push(`${log} does not count for ${id}: ${no}`);
      else return ok(`full pnpm verify of ${inStack ? `the stack (${read(report).match(/^Stack:.*|^Step commit:.*/gm).join(', ')})` : 'this code'} exited 0 in ${end[1]} s (${log})`);
    }
  }
  stop(why.join('; '));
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
      const { code, out } = await run('node', ['tools/verify.mjs', '--only', name], true);
      if (code !== 0) bad.push({ name: `node tools/verify.mjs --only ${name}`, code, out });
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

/** The names this track adds; `k1` finds them where the K1 suite takes its lists from. */
const TABLES = ['rt_purchase_order', 'rt_purchase_order_line', 'rt_purchase_receipt', 'rt_purchase_receipt_line'];
const PROCEDURES = [
  'purchasing.orders.calculate', 'purchasing.orders.place', 'purchasing.orders.close', 'purchasing.orders.cancel',
  'purchasing.receipts.fromOrder', 'purchasing.receipts.post', 'purchasing.receipts.reverse',
];

function k1() {
  const { detail } = kpi('K1');
  for (const name of ['tenant tables', 'tenant procedures', 'tenant jobs']) {
    const m = new RegExp(`${name} covered (\\d+) of (\\d+)`).exec(detail);
    if (!m) stop(`the K1 reading does not say "${name} covered": ${detail}`);
    if (m[1] !== m[2] || m[1] === '0') stop(`${name}: ${m[1]} of ${m[2]} covered`);
  }
  const lists = [
    ['packages/db/src/tenant-tables.ts', TABLES, (t) => `${t}:`],
    ['packages/server/test/isolation-inputs/purchasing.ts', PROCEDURES, (p) => `'${p}'`],
  ];
  for (const [file, names, form] of lists) {
    const missing = names.filter((n) => !text(file).includes(form(n)));
    if (missing.length) stop(`${file} does not name ${missing.join(', ')}`);
  }
  ok(detail);
}

function k4() {
  const { detail } = kpi('K4');
  const missing = ['1700_purchasing_line_guard', '1701_purchasing_orders', '1702_purchasing_receipts'].filter((m) => !detail.includes(m));
  if (missing.length) stop(`the run did not apply ${missing.join(', ')} under load: ${detail}`);
  ok(detail);
}

/** The titles the K1 suite gives this track's cases: hand-written, generated per procedure and per table. */
const OWN_CASE = /^(part 17 case |tenant procedure purchasing\.|tenant job purchasing\.|tenant table rt_purchase_)/;

/** A measurement for the report of T17OS14, no gate: exits 0 whatever the seconds are, 1 when the suite is red. */
async function k1own() {
  mkdirSync(join(root, '.tmp'), { recursive: true });
  const file = '.tmp/t17o-k1own.json';
  rmSync(join(root, file), { force: true });
  const from = Date.now();
  const { code, out } = await run('pnpm', ['test:contract', 'packages/server/test/isolation', '--reporter=json', `--outputFile=${file}`], true);
  const seconds = Math.round((Date.now() - from) / 1000);
  const { testResults: files = [] } = JSON.parse(read(file) ?? stop(`the suite left no report (exit ${code}): ${out.slice(-2000)}`));
  const sum = (cases) => Math.round(cases.reduce((ms, c) => ms + (c.duration ?? 0), 0) / 100) / 10;
  const own = files.flatMap((f) => f.assertionResults ?? []).filter((c) => OWN_CASE.test(c.title));
  if (own.length === 0) stop('the suite ran no case of this track');
  console.log(`isolation suite: ${seconds} s (acceptance limit of kpi:k1: 240 s)`);
  console.log(`Own K1 cases: ${sum(own)} s (${own.length} cases, summed over parallel workers)`);
  const slow = files.map((f) => ({ name: f.name.split('/').pop(), s: sum(f.assertionResults ?? []) })).sort((a, b) => b.s - a.s);
  for (const f of slow.slice(0, 5)) console.log(`  ${f.s} s ${f.name}`);
  if (code !== 0) stop(`the isolation suite exited ${code}`);
}

const k6Rows = (step) =>
  [...text('docs/KPI_LOG.md').matchAll(new RegExp(`^\\| \\S+ \\| ${step} \\| K6 \\| navigation p95 ([\\d.]+) ms; shell ([\\d.]+) kB`, 'gm'))];

/** A line of T17OS20 (or of a repeated acceptance, T17OS20a) in docs/DECISIONS.md that names the exact value explains a worse reading. */
const explained = (id, value, unit) =>
  text('docs/DECISIONS.md')
    .split('\n')
    .filter((l) => new RegExp(`^- T17OS20[a-z]?: ${id} `).test(l))
    .some((l) => new RegExp(`(^|[^\\d.])${String(value).replace('.', '\\.')} ${unit}(?![A-Za-z])`).test(l));

/** At most 1.0 kB and 30 ms above the start; more only with a line of T17OS20 naming the exact value. */
function k6() {
  const { value } = kpi('K6');
  const start = k6Rows('T17OMAIN').at(-1);
  if (!start) stop('docs/KPI_LOG.md has no K6 row T17OMAIN (the start reading on the merged main)');
  const over = [];
  const grown = Math.round((value.shellKb - Number(start[2])) * 100) / 100;
  const slower = Math.round((value.navP95Ms - Number(start[1])) * 10) / 10;
  if (grown > 1 && !explained('K6', value.shellKb, 'kB')) over.push(`the shell grew ${grown} kB (at most 1.0)`);
  if (slower > 30 && !explained('K6', value.navP95Ms, 'ms')) over.push(`navigation p95 rose ${slower} ms (at most 30)`);
  const now = `shell ${value.shellKb} kB (start ${start[2]}), p95 ${value.navP95Ms} ms (start ${start[1]})`;
  if (over.length) stop(`${now}: ${over.join('; ')}, and docs/DECISIONS.md has no line "- T17OS20: K6 ..." with that exact value`);
  ok(now);
}

// ---------- what a step waits for ----------

const RECORDS = 'packages/records/src';
const MIGRATIONS = 'packages/db/migrations/tenant';
const INVOICING = 'packages/server/src/invoicing';

/**
 * Each need: where it comes from, and facts `[path, pattern]`. A path that is a folder is searched
 * with every file below it; without a pattern the path must exist. T12D, T14F, T14N and T15D are in
 * `main` since 4117a99956 (autobuild/archive), so theirs name the track and hold there. T15I is not
 * in `main` yet: its needs name the step of its plan that brings them, and its branch is merged here
 * before it, as the commit `newestT15I` finds (PLAN_REVIEW.md, "How the run waits"). When a merged name differs, the orchestrator corrects the pattern here while refreshing the
 * brief (autobuild/PLAN_REVIEW.md, "How the run waits"); a fact is never deleted because it is
 * missing.
 */
const NEEDS = {
  guards: ['T15D', [
    [MIGRATIONS, /function tenant_fn\.document_guard\s*\(/],
    [MIGRATIONS, /function tenant_fn\.document_line_guard\s*\(/],
    [MIGRATIONS, /create table tenant\.period_locks\b/],
    // The repaired bodies: the owner passes, and no row moves to another tenant.
    [`${MIGRATIONS}/1515_documents_repair.sql`, /if current_user = 'erp_migrator' then/],
    [`${MIGRATIONS}/1515_documents_repair.sql`, /stays with its tenant/]]],
  tables: ['T15D', [
    ['packages/db/src/tenant-tables.ts', /\brt_invoice\b/],
    ['packages/db/test/documents/guards.test.ts'],
    ['packages/db/test/documents/tenant-move.test.ts'],
    ['packages/server-admin/src/lifecycle/export-columns.ts', /\brt_invoice_line:/]]],
  registry: ['T15D', [
    ...['TYPED_TABLES', 'typedTable', 'documentTypeOf', 'fieldOfColumn', 'isSystemField'].map((n) => [
      `${RECORDS}/model`, new RegExp(`export (const|function) ${n}\\b`)]),
    ['packages/records/test/documents/triggers.test.ts']]],
  storeRules: ['T15D', [
    [`${RECORDS}/store`, /'document_posted'/],
    [`${RECORDS}/store/document-locks.ts`, /export async function lockWithParents\b/],
    [`${RECORDS}/store/system-fields.ts`, /export function withoutSystemFields\b/]]],
  systemWrites: ['T15D', ['lockDocument', 'readChildren', 'writeSystemColumns', 'writeSystemRows', 'insertSystemRows'].map((n) => [
    `${RECORDS}/store/documents.ts`, new RegExp(`export async function ${n}\\b`)])],
  numberAtPost: ['T15D', [
    [`${RECORDS}/contract.ts`, /at\?:\s*'create' \| 'post'/],
    [`${RECORDS}/store/documents.ts`, /export async function takePostingNumber\b/]]],
  periods: ['T15D', [
    ['packages/server/src/finance/periods.ts', /export async function assertPeriodOpen\b/],
    ['packages/server/test/finance/documents-flow.test.ts']]],
  entityField: ['T14F', [[`${RECORDS}/contract.ts`, /'legalEntity'/], [`${RECORDS}/store/entity-values.ts`]]],
  fiscalNumbers: ['T14N', [[`${RECORDS}/model/pattern.ts`, /\bFYY\b/]]],
  tags: ['T12D', [[`${RECORDS}/contract.ts`, /\btags\?:/]]],
  actions: ['T12D', [
    [`${RECORDS}/contract.ts`, /\bactions\?:/],
    [`${RECORDS}/contract.ts`, /\ballows\(typeId/]]],
  product: ['T15IS01a', [
    ['templates/crm/objects/product.json'],
    ['templates/crm/objects/company.json', /"vat_number"/]]],
  template: ['T15IS01b', [
    ['templates/crm/objects/invoice.json'],
    ['templates/crm/objects/invoice_line.json']]],
  // `pnpm seed` fills every type of the template but documents and their lines; the intake knows
  // the field type legalEntity. Without them a document type in the template breaks both.
  templateTools: ['T15IS05c', [
    ['tools/seed/index.mjs', /export function seededTypes\b/],
    ['packages/intake/src/types.ts', /'legalEntity'/],
    ['tools/seed/template-intake.ts', /\blegalEntity\b/]]],
  invoicingRoles: ['T15IS14', [
    ['templates/crm/objects/roles.json', /"finance"/],
    ['templates/crm/objects/roles.json', /"actions"/],
    ['packages/permissions/test/matrix/part-15-invoicing.test.ts']]],
  invoicingContext: ['T15IS04', [
    [`${INVOICING}/context.ts`, /\binvoicingTypes\b/],
    [`${INVOICING}/context.ts`, /export function columns\b/],
    [`${INVOICING}/errors.ts`, /class InvoicingNotFound\b/],
    [`${INVOICING}/calculate.ts`]]],
  invoicingInputs: ['T15IS11b', [
    ['packages/server/test/isolation-inputs/invoicing.ts'],
    ['packages/server/src/procedures/invoicing.ts']]],
  invoicingEvents: ['T15IS08', [
    [`${INVOICING}/events.ts`, /export function rowEvents\b/],
    [`${INVOICING}/events.ts`, /export function recordDetail\b/]]],
  invoicingRecalc: ['T15IS08', [
    [`${INVOICING}/recalc.ts`],
    [`${INVOICING}/jobs.ts`, /registerInvoicingJobs\b/],
    [`${INVOICING}/jobs.ts`, /\bgated: true\b/],
    [`${INVOICING}/reaction.ts`, /registerRecordReaction\('invoicing\.recalc'/]]],
  invoicingPost: ['T15IS06', [
    [`${INVOICING}/post.ts`],
    ['packages/permissions/test/contract/system-importers.allow.json', /invoicing\/post\.ts/]]],
  invoicingCredit: ['T15IS09', [[`${INVOICING}/credit.ts`]]],
  invoicingPayments: ['T15IS10', [[`${INVOICING}/payments.ts`]]],
  // The hook member, or part 60's one member for every module (docs/design/part-60.md, D11).
  invoicingHook: ['T15IS13', [['packages/blocks/src/hooks.ts', /\b(invoicing|modules)\?:/]]],
  invoicingUpgrade: ['T15IS15', [['packages/server-admin/test/invoicing-upgrade.test.ts']]],
  t15dClosed: ['T15D', [['docs/BUILD_REPORT.md', /^## Final build, track T15D/m]]],
  t15iClosed: ['T15IS20', [['docs/BUILD_REPORT.md', /^## Final build, track T15I/m]]],
};
const D_TABLES = ['guards', 'tables', 'registry', 'entityField'];
const D_STORE = [...D_TABLES, 'storeRules', 'systemWrites'];
const TYPES = [...D_STORE, 'numberAtPost', 'fiscalNumbers', 'tags', 'actions', 'product', 'template', 'templateTools'];
const CONTEXT = [...TYPES, 'invoicingContext'];
/** What writes an order or a receipt: the events and the audit form of a system write are T15I's. */
const WRITES = [...CONTEXT, 'invoicingRoles', 'invoicingInputs', 'periods', 'invoicingEvents', 'invoicingRecalc'];
const ALL = [...WRITES, 'invoicingPost', 'invoicingCredit', 'invoicingPayments', 'invoicingHook', 'invoicingUpgrade', 't15dClosed', 't15iClosed'];
/** The steps that wait for nothing of another track. */
const FREE = ['T17OS01', 'T17OS02a', 'T17OS06a'];
/**
 * What each other step waits for; T17OS02, T17OS03 and T17OS06b for nothing that is not in `main`.
 * Why a step does not wait for more of T15I stands in autobuild/PLAN_REVIEW.md, "What waits for
 * what". A replacement of a step (T17OS08a) has the needs of the step it replaces.
 */
const WAITS = {
  T17OS02: D_TABLES,
  T17OS03: D_STORE,
  T17OS06b: D_TABLES,
  T17OS04: [...CONTEXT, 'invoicingRoles'],
  T17OS07a: WRITES,
  T17OS08: [...WRITES, 'invoicingPost'],
  T17OS10: [...WRITES, 'invoicingPost', 'invoicingCredit'],
  T17OS11: [...WRITES, 'invoicingHook', 'invoicingUpgrade'],
  T17OS14: WRITES,
  T17OS17: [...WRITES, 't15dClosed'],
  T17OS20: ALL,
  T17OS21: ALL,
  T17OS22: ALL,
};

/** The steps built on T15I's branch before it is in `main`, by decision of the chain session (30 December 2026). */
const EARLY = /^T17OS(04|07|08|10|11|14|17)[a-z]?$/;
/** Those of them whose brief has to name the newest T15I merged here; T17OS04 was built before the last merge of it. */
const NEWEST = /^T17OS(07|08|10|11|14|17)[a-z]?$/;
/** Where a closed track lies in `main`. */
const T15I_ARCHIVE = 'autobuild/archive/T15I';

const gitSays = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8' }).status === 0;
const isMerged = (sha) => gitSays('merge-base', '--is-ancestor', sha, 'HEAD');
const fullId = (name) => spawnSync('git', ['rev-parse', '-q', '--verify', `${name}^{commit}`], { cwd: root, encoding: 'utf8' }).stdout.trim() || null;

/** Why `sha` is no commit of `main` this branch stands on, or null. */
function notOfMain(sha, id) {
  if (!isMerged(sha)) return `main ${sha}, which the brief of ${id} was refreshed against, is not merged into HEAD`;
  if (fullId('origin/main') === null) return 'origin/main is not here: fetch it';
  if (!gitSays('merge-base', '--is-ancestor', sha, 'origin/main')) return `${sha}, which the brief of ${id} calls main, is not on origin/main`;
  return null;
}

/**
 * The newest commit of T15I merged into this branch before it was in `main`: the other parent of the
 * last merge on the branch's own line that is named `... merge of T15I at <that commit>...`, or null.
 * T15I's branch has changed its name meanwhile, so no ref of it is asked.
 */
function newestT15I() {
  const log = spawnSync('git', ['log', '--first-parent', '--merges', '--format=%P %s', 'HEAD'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (log.status !== 0) stop(`git log failed: ${log.stderr}`);
  for (const line of log.stdout.split('\n')) {
    const [, other, named] = /^[0-9a-f]{40} ([0-9a-f]{40}) .*\bmerge of T15I at ([0-9a-f]{7,40})\b/.exec(line) ?? [];
    if (other === undefined) continue;
    return other.startsWith(named) ? other : stop(`the merge named "merge of T15I at ${named}" has the parent ${other}`);
  }
  return null;
}

/** What the brief's line `Refreshed against:` lacks: it must name the code of other tracks this branch holds. */
function refreshed(id) {
  const line = /^Refreshed against: (.*)$/m.exec(text(`autobuild/steps/${id}.md`))?.[1] ?? '';
  const early = /^T15I ([0-9a-f]{7,40}) \(main ([0-9a-f]{7,40})\)$/.exec(line);
  const main = /^main ([0-9a-f]{7,40})\b/.exec(line);
  const newest = NEWEST.test(id) ? (newestT15I() ?? stop('this branch has no merge named "merge of T15I at <commit>"')) : null;
  if (early && EARLY.test(id)) {
    const [, invoices, base] = early;
    const why = [notOfMain(base, id)];
    if (!isMerged(invoices)) why.push(`${invoices}, which the brief of ${id} was refreshed against, is not merged into HEAD`);
    else if (newest !== null && fullId(invoices) !== newest) why.push(`the brief of ${id} was refreshed against T15I ${invoices}, the newest merged here is ${newest}: compare it with that one`);
    else if (newest !== null && gitSays('cat-file', '-e', `HEAD:${T15I_ARCHIVE}`)) why.push(`T15I is closed in the main merged here: the brief of ${id} has to be refreshed against that main`);
    return why.filter((one) => one !== null);
  }
  if (!main) {
    const form = EARLY.test(id) ? '"Refreshed against: T15I <commit> (main <commit>)" or "Refreshed against: main <commit>"' : '"Refreshed against: main <commit>"';
    return [`autobuild/steps/${id}.md is not refreshed against the merged code (its line ${form})`];
  }
  const no = notOfMain(main[1], id);
  if (no !== null) return [no];
  if (newest !== null && !gitSays('merge-base', '--is-ancestor', newest, main[1])) return [`main ${main[1]}, which the brief of ${id} was refreshed against, does not hold T15I ${newest}, the newest merged here`];
  if (/^T17OS2\d/.test(id) && !gitSays('cat-file', '-e', `${main[1]}:${T15I_ARCHIVE}`)) return [`main ${main[1]} has no ${T15I_ARCHIVE}: track T15I is not closed in main`];
  return [];
}

/** The files at `path`, or below it when it is a folder. */
function filesAt(path) {
  const full = join(root, path);
  if (!existsSync(full)) return [];
  if (!statSync(full).isDirectory()) return [full];
  return readdirSync(full, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
}

function ready() {
  const [id] = args;
  if (!STEP_ID.test(id ?? '')) stop('usage: ready <step id>');
  if (!existsSync(join(root, `autobuild/steps/${id}.md`))) stop(`there is no step ${id}`);
  const why = [];
  const step = JSON.parse(text('autobuild/plan.json')).steps.find((s) => s.id === id);
  if (!step) stop(`autobuild/plan.json has no step ${id}`);
  // One missing path switches off the whole protection of a step (pathsHash in ab.mjs).
  for (const path of step.protect ?? []) {
    if (!existsSync(join(root, path))) why.push(`protected path ${path} does not exist: correct "protect" of ${id} in autobuild/plan.json`);
  }
  const names = FREE.includes(id) ? [] : (WAITS[id] ?? WAITS[id.replace(/[a-z]$/, '')]);
  if (!names) stop(`${id} is in neither FREE nor WAITS of this script: write there what it waits for`);
  if (names.length === 0) {
    if (why.length) stop(`${id} is not ready.\n  ${why.join('\n  ')}`);
    return ok(`${id} waits for no other track`);
  }
  for (const name of names) {
    const [from, facts] = NEEDS[name];
    for (const [path, pattern] of facts) {
      const files = filesAt(path);
      const there = pattern ? files.some((f) => pattern.test(readFileSync(f, 'utf8'))) : files.length > 0;
      if (!there) why.push(`${from}: ${path}${pattern ? ` has nothing that matches ${pattern}` : ' is missing'}`);
    }
  }
  // T17OS02, T17OS03 and T17OS06b need nothing of T15I and name a commit of `main`.
  why.push(...refreshed(id));
  if (/^Option: not settled yet/m.test(text(`autobuild/steps/${id}.md`))) why.push(`autobuild/steps/${id}.md has a line "Option: not settled yet": the orchestrator settles it while refreshing`);
  if (/^T17OS20[a-z]?$/.test(id)) why.push(...mergeFacts());
  if (why.length) stop(`${id} is not ready.\n  ${why.join('\n  ')}`);
  ok(`${id}: ${names.length} needs are in this branch`);
}

const mergeLine = () => text('docs/DECISIONS.md').split('\n').filter((l) => l.startsWith('- T17O merge: ')).at(-1) ?? '';
const mergedMain = () => /^- T17O merge: main ([0-9a-f]{7,40})\b/.exec(mergeLine())?.[1];

/** The time limit of kpi:k1 in tools/accept/suites.json, in seconds. */
const K1_LIMIT = JSON.parse(text('tools/accept/suites.json')).suites.find((s) => s.id === 'kpi:k1').timeout;

/**
 * What this track adds to K1, in seconds, from the readings in its reports: T17OS02 (tables) and
 * T17OS07a to T17OS14 (procedures, job, own cases). A reading before minus one after, never below 0.
 */
function k1Added() {
  const seconds = (id, label) => {
    const m = new RegExp(`^\\W*${label}:\\W*(\\d+)`, 'm').exec(read(`autobuild/reports/${id}.md`) ?? '');
    return m ? Number(m[1]) : null;
  };
  const pairs = [
    [seconds('T17OS02', 'K1 seconds before'), seconds('T17OS02', 'K1 seconds')],
    [seconds('T17OS07a', 'K1 seconds before'), seconds('T17OS14', 'K1 seconds')],
  ];
  if (pairs.flat().includes(null)) return null;
  return pairs.reduce((sum, [before, after]) => sum + Math.max(0, after - before), 0);
}

/** Prints the merged commit of main, the base `pnpm kpi:k3:compare` measures this branch against. */
function base() {
  console.log(mergedMain() ?? stop('docs/DECISIONS.md has no line "- T17O merge: main <commit> ..."'));
}

/** The orchestrator's merge of main before the acceptance, and the start reading taken on it. */
function mergeFacts() {
  const why = [];
  const sha = mergedMain();
  if (!sha) why.push('docs/DECISIONS.md has no line "- T17O merge: main <commit> ..."');
  else if (!isMerged(sha)) why.push(`main ${sha} is not merged into HEAD`);
  if (k6Rows('T17OMAIN').length === 0) why.push('docs/KPI_LOG.md has no K6 row T17OMAIN');
  const there = /\bK1 there: (\d+) s of \d+/.exec(mergeLine())?.[1];
  const added = k1Added();
  if (!there) why.push('the merge line lacks "K1 there: <n> s of 240" (the time of pnpm kpi:k1 on that main)');
  if (added === null) why.push('the reports of T17OS02, T17OS07a and T17OS14 lack a line "K1 seconds before: <n>" or "K1 seconds: <n>"');
  if (there && added !== null && Number(there) + added >= K1_LIMIT) {
    why.push(`K1 takes ${there} s on main and ${added} s more with this track, of ${K1_LIMIT} s: report it to main's keeper before the acceptance (autobuild/PLAN_REVIEW.md)`);
  }
  return why;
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
        return readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(`T17O_E2E_RUN=${mark}`);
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
  const marker = join(root, '.tmp/t17o-e2e-failed');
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
      env: { ...process.env, T17O_E2E_RUN: mark },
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
    console.error(`t17o e2e: run ${n} ended on the time limit with no failed test`);
  }
  give('test:e2e ended on its time limit twice, alone, with no failed test: time only');
}

// ---------- the documents ----------

/** The steps the build report names. */
const STEPS = existsSync(join(root, 'autobuild/plan.json')) ? JSON.parse(text('autobuild/plan.json')).steps.map((s) => s.id) : [];

/** The text of the section `heading`, up to the next heading of level 2. */
function section(file, heading) {
  const all = `\n${text(file)}`;
  const at = all.indexOf(`\n${heading}\n`);
  if (at < 0) stop(`${file} has no heading "${heading}"`);
  const rest = all.slice(at + heading.length + 1);
  const end = rest.indexOf('\n## ');
  return end < 0 ? rest : rest.slice(0, end);
}

/**
 * The existing lines T17OS21 may change, as patterns under their file; the build report also has its
 * verdict cells. The orchestrator adds a pattern while refreshing the brief, for a sentence of a
 * merged document that this track makes untrue, and quotes the sentence in the brief.
 */
const MAY_CHANGE = {
  'docs/ARCHITECTURE.md': [/@erp\/purchasing/],
  'docs/HOWTO.md': [],
  'docs/RUNBOOK.md': [],
  'docs/THREAT_MODEL.md': [],
  'docs/HUMAN_TODO.md': [],
};

/**
 * What the documents are compared with: the commit before this step. The builder's work is
 * committed before the review, so HEAD would make the step's own lines "existing" ones and refuse
 * a reviewer's correction of them.
 */
function docsBase() {
  const log = spawnSync('git', ['log', '--first-parent', '--format=%H %s'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (log.status !== 0) stop(`git log failed: ${log.stderr}`);
  const oldest = log.stdout.split('\n').filter((l) => /^\S+ T17OS21[a-z]?:/.test(l)).at(-1);
  return oldest ? `${oldest.split(' ')[0]}^` : 'HEAD';
}

function docs() {
  const wanted = [
    ['docs/ARCHITECTURE.md', '## Purchase orders and goods receipts (track T17O)', [
      ...TABLES, ...PROCEDURES, 'document_line_guard_op', 'erp.document_write', 'stock-hooks.ts', 'lockOrders', 'purchasing.recalc',
      'purchasing.order.placed', 'purchasing.order.closed', 'purchasing.order.cancelled', 'purchasing.receipt.posted', 'purchasing.receipt.reversed',
      'over_receipt', 'purchase_orders', 'purchases', 'purchasing.orders', 'autobuild/UI_DEFERRED.md']],
    ['docs/HOWTO.md', '## Add a document table', ['document_line_guard_op', 'operational', 'typed-tables/purchasing.ts']],
    ['docs/RUNBOOK.md', '## Purchase orders and goods receipts (track T17O)', [
      'over_receipt', 'available', 'order_not_open', 'already_invoiced', 'purchasing.orders.close', 'purchasing.recalc', '1700', '1701', '1702']],
    ['docs/BUILD_REPORT.md', '## Final build, track T17O', [
      'KP2', 'KP3', 'KP4', 'K1', 'K2', 'K3', 'K4', 'K6', 'KA', ...STEPS, 'docs/contracts/tenancy.md', 'docs/contracts/permissions.md',
      'Not verified', 'Deploy', 'T17I', 'T17S', 'T17E']],
  ];
  for (const [file, heading, words] of wanted) {
    const body = section(file, heading);
    const missing = words.filter((w) => !body.includes(w));
    if (missing.length) stop(`${file}, "${heading}" does not name: ${missing.join(', ')}`);
  }
  for (const [file, words] of [
    ['docs/THREAT_MODEL.md', ['document_line_guard_op']],
    ['docs/HUMAN_TODO.md', ['`purchasing.orders`']],
  ]) {
    const missing = words.filter((w) => !text(file).includes(w));
    if (missing.length) stop(`${file} does not name: ${missing.join(', ')}`);
  }
  // Every other existing line stays as it is.
  const diff = spawnSync('git', ['diff', '--unified=0', '--no-color', '--no-ext-diff', docsBase(), '--', 'docs'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (diff.status !== 0) stop(`git diff failed: ${diff.stderr}`);
  let file = '';
  let cells = 0;
  for (const line of diff.stdout.split('\n')) {
    if (line.startsWith('--- ')) file = line.slice(4).replace(/^a\//, '');
    else if (line.startsWith('-')) {
      const old = line.slice(1);
      if (file === 'docs/BUILD_REPORT.md' && old.startsWith('| ')) cells++;
      else if (!(MAY_CHANGE[file] ?? []).some((re) => re.test(old))) stop(`${file}: an existing line was changed or removed: ${old.slice(0, 160)}`);
    }
  }
  if (cells > 8) stop(`docs/BUILD_REPORT.md: ${cells} existing table rows changed; only the cells report.mjs names may change (at most 8)`);
  ok('the documents hold their T17O text and nothing else changed');
}

const commands = { ready, verify, github, start, wait, verified, beside, k1, k1own, base, k4, k6, e2e, docs };
if (!Object.hasOwn(commands, cmd ?? '')) stop(`usage: ${Object.keys(commands).join(' | ')}`);
await commands[cmd]();
