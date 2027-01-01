#!/usr/bin/env node
// Checks of the gates of track TUI02 (autobuild/plan.json). Plain Node, no dependency; no builder edits it.
//   lines <step> 'Line:' ...       the builder's report has a line that begins with each
//   report <step> ['Line:' ...]    the same, and one full verify of exactly this code is proven. "This code" is every file outside
//                                  autobuild/, untracked ones included; no file time is ever read.
//                                  Build gate: the report says "Verify: exit 0" and the step's log (run-verify) proves it, or it
//                                  says "Verify: GitHub": then the gate of the review asks (a step without a review: this gate).
//                                  Review gate: nothing more is asked only when the build was proven by its log and nothing
//                                  differs from the commit of its gate (state.json, current.built). Else, whatever the reports
//                                  say: the log when the review report says "Verify: exit 0", if not a run on GitHub
//                                  A step of SHARED below owes its whole run to a later step instead (orders 1214 and 1263): its
//                                  report or review report says "Whole run owed: <that step>", and no red on this code is untold; the later
//                                  step's gate asks for its review and for every red on its code once more
//   github [<step>]                a complete green run of ci of a pull request of the plan's branch on a commit with this code;
//                                  for the reds before it see below; the step is the one under way when none is named
//                                  Both proofs, GitHub and local, ask for each red on this code for a line in the report or the
//                                  review report: "Red before green: <run id> <job>: <cause>" for each failed job of a run or an
//                                  attempt, a cancelled one too, and "Red before green: local <n>: <cause>" for each local run
//                                  that did not end green (.tmp/<step>-verify.red-<n>.log)
//   run-verify <step>              the local full run, for the session: pnpm verify on a commit, into .tmp/<step>-verify.log, with
//                                  the commit and the state of the tree at its start and its end; keeps an earlier log that is not green
//   absent                         the first part of the track: no page, text, link, call or menu entry of "Check access" and "Who can
//                                  see this?" is in the code of the apps or in a catalog, and the key access.explain is off unless granted
//   pictures <name> ... | all | first [--stored]  each picture at desktop and phone width: stored for the owner's page, and made by
//                                  this gate's own browser run (.tmp/gate-pictures, not older than three hours) unless --stored;
//                                  `first`: those of the first part of the track
//   budget <json> <max s> <spec> ...  Playwright's JSON report: the seconds of these spec files together
//   moved                          the org-units specs hold the titles and at least the assertions they had before the track
//   shell <kB> [<kB later>]        bundle-report.json: the first load at most that much (the second number once the first part of the
//                                  track is in the merge base) over main's reading (K6), or over what
//                                  was measured at the merge base where that reading is older than the merge base (MEASURED)
//   seconds <suite> <max>          docs/acceptance/suites.json: passed after the newest change of code, in that time, with at
//                                  least the passed tests of main's reading plus those of the specs this track added
//   kpi <step> <id> ...            docs/KPI_LOG.md: a row of that step for each id that says "target met" or "target missed";
//                                  a missed one is named under "Not met:" in the step's report
//   requirements <step> [<n> ...]  the report's table names for QU02.<n>, or for QU02.1 to QU02.12, an existing file as proof
//   changed-since <step>           exit 0 when code changed after that step's last commit, 1 when not, 2 when unknown
//   fable <step>                   that step was reviewed on fable, by the plan its own last commit holds (fable leaves the plan again
//                                  between the two reviews), or autobuild/FABLE_OWED.md has its line
import { execFileSync, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, statSync, writeSync } from 'node:fs';

const [what, ...args] = process.argv.slice(2);
const stop = (message, code = 1) => {
  console.error(`tui02-checks ${what ?? ''}: ${message}`);
  process.exit(code);
};
const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : stop(`${file} is missing`));
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 }).trim();
/** The same, or null when git refuses. */
const tryGit = (...a) => {
  const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
  return r.status === 0 ? r.stdout.trim() : null;
};
const plain = (text) => text.replace(/\u001b\[[0-9;]*m/g, '');
/** Where the track left main; still right after main was merged into it. */
const base = () => git('merge-base', 'HEAD', 'origin/main');
const CODE = ['apps', 'packages', 'e2e', 'templates', 'tools', 'package.json', 'pnpm-lock.yaml'];
/** Paths of code that differ from the last commit; deleted ones too. */
const dirty = () =>
  git('status', '--porcelain', '-uall', '--', ...CODE, ':!tools/accept')
    .split('\n')
    .filter(Boolean)
    .map((l) => l.replace(/^..?\s+/, '').split(' -> ').pop().replace(/^"|"$/g, ''));
const VERIFIED = /^Verify: exit 0\s*$/m;
const ON_GITHUB = /^Verify: GitHub\s*$/m;
/** Steps whose whole run is the one of a later step that holds their code: that step's gate asks for it on the last commit. */
const SHARED = { TUI02S13b: 'TUI02S13c' };
const REPO = 'abdes77/system_infra';
const NOT_AUTOBUILD = ['--', ':(top)', ':(top,exclude)autobuild'];
const reportOf = (step) => `autobuild/reports/${step}.md`;
const reviewOf = (step) => `autobuild/reports/${step}.review.md`;
const logOf = (step) => `.tmp/${step}-verify.log`;
const current = () => JSON.parse(read('autobuild/state.json')).current;
const few = (files) => files.slice(0, 5).join(', ') + (files.length > 5 ? ` and ${files.length - 5} more` : '');
const isCommit = (sha) => /^[0-9a-f]{40}$/.test(sha ?? '') && tryGit('cat-file', '-e', `${sha}^{commit}`) !== null;
const sameCode = (one, other) => git('diff', '--name-only', '--no-renames', one, other, ...NOT_AUTOBUILD) === '';
/** The files outside autobuild/ in which the working tree differs from a commit: changed, deleted, staged and untracked ones. */
const differs = (commit) =>
  [git('diff', '--name-only', '--no-renames', commit, ...NOT_AUTOBUILD), git('ls-files', '--others', '--exclude-standard', ...NOT_AUTOBUILD)]
    .flatMap((x) => x.split('\n'))
    .filter(Boolean);

const PICTURES = [
  'unit-field', 'unit-filter', 'field-editor-unit', 'field-editor-tags',
  'role-reach', 'role-condition', 'role-condition-kept', 'role-tags', 'role-export', 'role-refusal', 'member-roles-refusal',
  'check-access', 'check-access-record', 'who-can-see', 'record-button',
  'network', 'network-warning', 'network-refused', 'audit-log', 'audit-log-export', 'audit-log-empty', 'plan-roles-per-user',
];
/** What only the second part of the track draws. */
const LATER = ['check-access', 'check-access-record', 'who-can-see', 'record-button'];
const STORED = 'autobuild/reports/TUI02-screens';
const MADE = '.tmp/gate-pictures';

function lines(step, wanted) {
  const have = read(reportOf(step)).split('\n').map((x) => x.replace(/^[-*]\s+/, ''));
  for (const l of wanted) if (!have.some((x) => x.startsWith(l))) stop(`${reportOf(step)} has no line that begins with "${l}"`);
}

const MARK = 'tui02 run-verify';
const mark = (when) => {
  const open = differs('HEAD');
  return { open, line: `${MARK} ${when}: commit ${git('rev-parse', 'HEAD')}, outside autobuild/ ${open.length ? `changed: ${few(open)}` : 'clean'}` };
};

/** The step's local runs that did not end green, by number; the log in place has the number it is kept under. A refusal ran nothing. */
function localReds(step) {
  const kept = existsSync('.tmp')
    ? readdirSync('.tmp').filter((f) => f.startsWith(`${step}-verify.red-`)).map((f) => ({ n: Number(f.match(/red-(\d+)\.log$/)?.[1]), file: `.tmp/${f}` })).filter((r) => r.n)
    : [];
  const reds = kept.sort((a, b) => a.n - b.n);
  if (existsSync(logOf(step))) {
    const text = plain(read(logOf(step))).trimEnd().split('\n');
    const refused = text.at(-1) === 'exit 2 in 0 s' && text[1]?.startsWith('refused: ');
    if (!refused && !/^exit 0 in \d+ s$/.test(text.at(-1))) reds.push({ n: (reds.at(-1)?.n ?? 0) + 1, file: logOf(step), here: true });
  }
  return reds;
}

/** The one local full run. It always ends its log with "exit <code> in <n> s", so whoever waits for that line is told of a refusal. */
function runVerify(step) {
  if (!/^TUI02S\w+$/.test(step ?? '')) stop('name the step: run-verify <step>');
  mkdirSync('.tmp', { recursive: true });
  const red = localReds(step).find((r) => r.here);
  if (red) renameSync(red.file, `.tmp/${step}-verify.red-${red.n}.log`);
  const log = openSync(logOf(step), 'w');
  const from = Date.now();
  const end = (code) => {
    writeSync(log, `exit ${code} in ${Math.round((Date.now() - from) / 1000)} s\n`);
    closeSync(log);
    process.exit(code);
  };
  const start = mark('start');
  writeSync(log, `${start.line}\n`);
  if (start.open.length) {
    writeSync(log, 'refused: the run proves a commit; commit these files first\n');
    writeSync(log, 'exit 2 in 0 s\n');
    closeSync(log);
    process.exit(2);
  }
  const r = spawnSync('pnpm', ['verify'], { stdio: ['ignore', log, log] });
  writeSync(log, `\n${r.error ? `${r.error.message}\n` : ''}${mark('end').line}\n`);
  end(r.status ?? 1);
}

/** The step's log proves a full green verify of the code as it is: one commit from start to end, and nothing differs from it now. */
function proven(step, file) {
  if (!VERIFIED.test(read(file))) stop(`${file} has no line "Verify: exit 0"`);
  const log = logOf(step);
  const text = plain(read(log)).trimEnd().split('\n');
  if (!/^exit 0 in \d+ s$/.test(text.at(-1))) stop(`${log} does not end with "exit 0 in <n> s"`);
  const tests = text.filter((l) => /^\s*Test Files\s/.test(l)).pop() ?? '';
  if (!/\d+ passed/.test(tests) || /failed/.test(tests)) stop(`${log} does not show that all tests passed (not a full pnpm verify)`);
  const marked = (line, when) => (line ?? '').match(new RegExp(`^${MARK} ${when}: commit ([0-9a-f]{40}), outside autobuild/ clean$`))?.[1];
  const [start, end] = [marked(text[0], 'start'), marked(text.at(-2), 'end')];
  if (!start || !end) stop(`${log} does not name a commit with a clean tree at its start and its end (made by run-verify?)`);
  if (start !== end) stop(`${log}: the run began on ${start.slice(0, 9)} and ended on ${end.slice(0, 9)}`);
  if (!isCommit(start)) stop(`${log}: its commit ${start} is not in this repository`);
  const other = differs(start);
  if (other.length) stop(`${log} proves ${start.slice(0, 9)}, and this code differs from it: ${few(other)}`);
  const { branch } = JSON.parse(read('autobuild/plan.json'));
  explained(step, start, runsOfThisCode(branch, start));
  console.log(`${log} proves this code (${start.slice(0, 9)})`);
}

const api = (path) => {
  try {
    return JSON.parse(execFileSync('gh', ['api', `repos/${REPO}/${path}`], { encoding: 'utf8', maxBuffer: 1 << 28 }));
  } catch {
    return stop(`GitHub did not answer (${path}); nothing is proven, by a local log neither, while a red run on this code could be hidden. Ask again later`, 2);
  }
};

// The jobs of .github/workflows/ci.yml by their exact names: a run without one of them is not a whole verify, also when the
// workflow was changed to have fewer parts. More parts than these are held by "every job is green". tui02-checks.test.mjs
// compares the parts with the workflow.
const JOBS = ['static', ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `tests (${n})`), 'verify', ...[1, 2, 3].map((n) => `browser (${n})`), 'second-factor', 'e2e'];
const RED = (conclusion) => Boolean(conclusion) && !['success', 'cancelled', 'skipped', 'neutral'].includes(conclusion);

const jobsOf = (path) => {
  const { jobs, total_count: total } = api(`${path}/jobs?per_page=100`);
  return total > jobs.length ? stop(`${path}: too many jobs to read`) : jobs;
};

/** Every ci run for a pull request on a commit with exactly this code, on whatever branch; `known: false` when git lacks the commit. */
function runsOfThisCode(branch, code) {
  const found = new Map();
  const list = (query, take) => {
    for (let page = 1; ; page += 1) {
      const runs = api(`actions/workflows/ci.yml/runs?${query}&event=pull_request&per_page=100&page=${page}`).workflow_runs;
      for (const run of runs) take(run);
      if (runs.length < 100) return;
    }
  };
  const asked = new Set();
  for (const tip of ['HEAD', code]) {
    for (const sha of git('rev-list', '--first-parent', '-n', '30', tip).split('\n')) {
      if (asked.has(sha) || !sameCode(sha, code)) break;
      asked.add(sha);
      list(`head_sha=${sha}`, (run) => found.set(run.id, { ...run, known: true }));
    }
  }
  // The same code can also stand on a commit further back, or on one that a later push took off the branch.
  list(`branch=${encodeURIComponent(branch)}`, (run) => {
    if (found.has(run.id)) return;
    const known = isCommit(run.head_sha);
    if (!known || sameCode(run.head_sha, code)) found.set(run.id, { ...run, known });
  });
  return [...found.values()];
}

/** A red on this code that went away by itself is explained by cause, never passed over: every proof, on GitHub or local, asks here. */
function explained(step, code, runs, also = []) {
  const files = (step ? [step, ...also] : also).flatMap((s) => [reportOf(s), reviewOf(s)]).filter((f) => existsSync(f));
  const told = files.flatMap((f) => readFileSync(f, 'utf8').split('\n')).map((l) => l.replace(/^[-*]\s+/, ''));
  const untold = new Set();
  const ask = (red, where) => {
    const line = `Red before green: ${red}:`;
    if (!told.some((l) => l.startsWith(line) && l.slice(line.length).trim())) untold.add(`"${line} <cause>" (${where})`);
  };
  for (const run of runs) {
    const last = run.run_attempt ?? 1;
    for (let n = 1; n <= last; n += 1) {
      const { conclusion } = n === last ? run : api(`actions/runs/${run.id}/attempts/${n}`);
      if (n === last && conclusion === 'success') continue;
      const red = jobsOf(`actions/runs/${run.id}/attempts/${n}`).filter((j) => RED(j.conclusion)).map((j) => j.name);
      // `verify` and `e2e` only repeat what another job said; in a cancelled run they are red because the others were cancelled.
      const own = red.filter((name) => name !== 'verify' && name !== 'e2e');
      const names = own.length ? own : !RED(conclusion) ? [] : red.length ? red : ['ci'];
      const where = `attempt ${n}${run.known ? '' : `; its commit is not in this clone, "git fetch origin ${run.head_sha}" tells whether it is this code`}`;
      for (const name of names) ask(`${run.id} ${name}`, where);
    }
  }
  for (const { n, file } of step ? localReds(step) : []) {
    // A log that does not name its commit could be of this code.
    const at = plain(read(file)).match(new RegExp(`^${MARK} start: commit ([0-9a-f]{40}),`))?.[1];
    if (!isCommit(at) || sameCode(at, code)) ask(`local ${n}`, file);
  }
  if (untold.size) stop(`this code was red before; the report or the review report needs a line ${[...untold].join(' and ')}`);
}

/** Order 1031: a green run of ci of the track's pull request is the full verify of exactly this code. */
function onGithub(step) {
  const open = differs('HEAD');
  if (open.length) stop(`not committed, so no run on GitHub can hold it: ${few(open)}`);
  const { branch } = JSON.parse(read('autobuild/plan.json'));
  const runs = runsOfThisCode(branch, git('rev-parse', 'HEAD'));
  const seen = [];
  let green = null;
  for (const run of runs.filter((r) => r.known)) {
    let why = run.conclusion ?? run.status;
    if (run.conclusion === 'success' && run.head_branch !== branch) why = `green on branch ${run.head_branch}, not ${branch}`;
    else if (run.conclusion === 'success') {
      // migrate and deploy run on main only; everything else must be there and green.
      const mine = jobsOf(`actions/runs/${run.id}`).filter((j) => !/^(migrate|deploy)\b/.test(j.name));
      const bad = mine.filter((j) => j.conclusion !== 'success').map((j) => `${j.name} ${j.conclusion}`);
      bad.push(...JOBS.filter((n) => !mine.some((j) => j.name === n)).map((n) => `no job ${n}`));
      if (bad.length === 0) green ??= { run, jobs: mine.length };
      why = bad.join(', ') || 'green';
    }
    seen.push(`${run.id} on ${run.head_sha.slice(0, 9)}: ${why}`);
  }
  if (!green) stop(`no complete green run of ci holds this code (${seen.join('; ') || 'no run at all'})`);
  explained(step, git('rev-parse', 'HEAD'), runs);
  console.log(`GitHub run ${green.run.id} is green on ${green.run.head_sha} (${green.jobs} jobs), the same code as here`);
}

/** Why the review's gate has to see a proof; empty when the build's gate saw one of exactly this code. */
function unprovenSince(step, built) {
  if (!isCommit(built)) return ['autobuild/state.json names no commit of the build (current.built)'];
  // The report as its gate judged it: a later edit of it proves nothing.
  const judged = tryGit('show', `${built}:${reportOf(step)}`) ?? '';
  const why = [];
  if (!VERIFIED.test(judged) || ON_GITHUB.test(judged)) why.push('the build was not proven by a local run');
  if ([reportOf(step), reviewOf(step)].some((f) => ON_GITHUB.test(read(f)))) why.push('a report says "Verify: GitHub"');
  const other = differs(built);
  if (other.length) why.push(`changed since the build's gate (${built.slice(0, 9)}): ${few(other)}`);
  return why;
}

/** The seconds and the number of tests per spec file of Playwright's JSON report. */
function specs(file) {
  const per = new Map();
  const walk = (suite, name) => {
    for (const s of suite.specs ?? [])
      for (const t of s.tests ?? []) {
        const e = per.get(name) ?? { ms: 0, tests: 0 };
        e.tests += 1;
        e.ms += (t.results ?? []).reduce((n, r) => n + r.duration, 0);
        per.set(name, e);
      }
    for (const s of suite.suites ?? []) walk(s, name);
  };
  for (const s of JSON.parse(read(file)).suites ?? []) walk(s, s.file);
  return per;
}

/**
 * The first load of a merge base whose own K6 reading in autobuild/kpi.json is of older code; by the full commit id, so any
 * other merge base is read from its kpi.json. A line here is measured, never estimated: `pnpm bundle:report` in a clean
 * worktree of exactly that commit.
 * 84d043c3e: its kpi.json says 319.73 kB, measured at 491485be2; code of the first load came after that. Measured on
 * 24 December 2026 in five builds: 321.26 to 321.27 kB (median 321.27); 491485be2 gives 319.73 again (docs/DECISIONS.md).
 */
const MEASURED = {
  '84d043c3e2791e683ac052c0235149cf3962673e': 321.27,
  // Its kpi.json says 319.4 kB; five builds on 24 December 2026: 319.80 to 319.81 kB (docs/DECISIONS.md).
  b069e2035d6d9f1ce5a3ecde15fcf144e3bffd26: 319.8,
  // Its kpi.json says 325.57 kB; five builds on 29 December 2026: 344.23 to 344.25 kB (docs/DECISIONS.md).
  '5067f0a710cb587fff01f65027bb8b93a98498b7': 344.24,
  // Its kpi.json says 344.85 kB, read before its last code; five builds on 30 December 2026: 344.83 to 344.85 kB (docs/DECISIONS.md).
  '13d894911dba99b19496a64bc8a69fadeb7e6287': 344.85,
  // Its kpi.json says 348.26 kB, read at an earlier commit; five builds on 30 December 2026: 349.97 to 350.00 kB (docs/DECISIONS.md).
  e7da8fba172510dc76c4a89ffe67cc4f6e331bce: 349.99,
  // Its kpi.json says 348.26 kB too; five builds on 30 December 2026: 350.02 to 350.03 kB, over the limit by itself (docs/DECISIONS.md).
  b7b7de539b9230d006aee5d5e409dd51e8951c4b: 350.02,
  // Its kpi.json says 348.26 kB too; five builds on 30 December 2026: 340.61 to 340.63 kB (docs/DECISIONS.md).
  '5656e4d24aca2e9c3df57677521455c9310e188b': 340.62,
  // Its kpi.json says 348.26 kB too; five builds on 30 December 2026: 340.74 to 340.75 kB (docs/DECISIONS.md).
  'c504fa1d677cbf7410e7004a2f47b9940d253d04': 340.75,
  // Its kpi.json says 341.16 kB; three builds on 30 December 2026: 341.14 to 341.15 kB (docs/DECISIONS.md).
  '44b7b2e62cd7eb4ea2c109ae3f6781240d9644b2': 341.15,
  // Its kpi.json says 348.3 kB; five builds on 30 December 2026: 340.75 to 340.77 kB (docs/DECISIONS.md).
  '37dc321c4cc4798b9eaf7f5836ab648c349632b4': 340.77,
  // Its kpi.json says 342.12 kB; three builds on 31 December 2026: 341.93 to 341.95 kB (docs/DECISIONS.md).
  ac70546eece2ed0756f061a6728b1f52b8a6af65: 341.94,
  // Its kpi.json says 342.12 kB; three builds on 31 December 2026: 341.95 to 341.96 kB (docs/DECISIONS.md).
  '833fdb67bbf2083fef348a5d899e77c5627f2d84': 341.95,
  // Its kpi.json says 342.12 kB; two builds on 31 December 2026: 341.94 and 341.96 kB (docs/DECISIONS.md).
  ebb138158a6e39e2f6c6f6a460751aa84446cb63: 341.95,
  // Its kpi.json says 341.96 kB, read before bundle 22; two builds on 1 January 2027: 348.72 kB both (docs/DECISIONS.md).
  '07ecfa14fac51d12adf7bfb828f83fcb52da6c67': 348.72,
  // Its kpi.json says 341.96 kB too; two builds on 1 January 2027: 349.11 kB both (docs/DECISIONS.md).
  a2562ec47dcbf926b10e7d53398ee2b1bc626c64: 349.11,
  // Its kpi.json says 349.8 kB, read before bundle 23's cut; two builds on 1 January 2027: 327.82 and 327.83 kB (docs/DECISIONS.md).
  a41261b5da712850faf4ecaf1e5ebb41440e702f: 327.83,
};

/** Is in main once the first part of the track is (plan.json, note "LANDING"). */
const FIRST_LANDED = 'autobuild/archive/TUI02A/plan.json';

const testCount = (text) => (text.match(/^\s*test\(/gm) ?? []).length;

/** Whether the step `id` stands on `step` in the plan, directly or through others. */
function standsOn(plan, id, step, seen = new Set()) {
  const before = plan.steps.find((s) => s.id === id)?.depends_on ?? [];
  return before.some((d) => d === step || (!seen.has(d) && standsOn(plan, d, step, seen.add(d))));
}

/**
 * Whether the whole run of `step` is left to the later step of SHARED. That step must be ahead in the plan, stand on this one and
 * ask for the proof in its own gate; what is known red on this code must be told here as in every other proof.
 */
function owed(step, plan) {
  const later = SHARED[step];
  if (!later) return false;
  const said = [reportOf(step), reviewOf(step)].some((f) =>
    readFileSync(f, 'utf8').split('\n').some((l) => l.replace(/^[-*]\s+/, '').trim() === `Whole run owed: ${later}`),
  );
  if (!said) return false;
  if (!standsOn(plan, later, step)) stop(`${later} does not stand on ${step} in autobuild/plan.json, so its run cannot hold this code`);
  // Nothing but the bare command, with line names in quotes: `|| true` or a variable it needs would make it prove nothing.
  const bare = new RegExp(`^node autobuild/steps/tui02-checks\\.mjs report ${later}( '[^'\\n]*')*$`);
  const asks = (plan.steps.find((s) => s.id === later).checks ?? []).some((c) => typeof c === 'string' && bare.test(c));
  if (!asks) stop(`the gate of ${later} does not ask for a whole run ("report ${later}"), so nothing would prove this code`);
  const state = JSON.parse(read('autobuild/state.json')).steps?.[later];
  if (['done', 'skipped', 'blocked'].includes(state?.status)) stop(`${later} is ${state.status}: its run cannot hold this code any more`);
  const open = differs('HEAD');
  if (open.length) stop(`not committed: ${few(open)}`);
  const code = git('rev-parse', 'HEAD');
  const runs = runsOfThisCode(plan.branch, code);
  const newest = runs.filter((run) => run.status === 'completed' && run.conclusion !== 'cancelled').sort((x, y) => y.id - x.id)[0];
  if (newest && newest.conclusion !== 'success') stop(`run ${newest.id} on this code ended ${newest.conclusion}: repair it or have it green, then nothing is owed`);
  const local = localReds(step).find((red) => red.here);
  if (local) stop(`the newest local run (${local.file}) did not end green: repair it or have it green, then nothing is owed`);
  explained(step, code, runs);
  console.log(`the whole run of ${step} is owed: the gate of ${later} asks for it on the commit that holds both`);
  return true;
}

/**
 * For each step that stands on one of SHARED in the same part of the plan, before its own proof counts: the step that may owe and the
 * one that holds the run are reviewed, and no run on the code of the first is open or red untold. `github` asks it too, so that the
 * session sees it before a try of a review is spent.
 */
function settled(step, plan) {
  const planned = (id) => plan.steps.find((s) => s.id === id);
  const steps = JSON.parse(read('autobuild/state.json')).steps ?? {};
  for (const [from, later] of Object.entries(SHARED)) {
    if (!planned(from) || planned(from).milestone !== planned(step)?.milestone || !standsOn(plan, step, from)) continue;
    for (const id of step === later ? [from] : [from, later]) {
      const { status, review } = steps[id] ?? {};
      if (status !== 'done' || review !== 'applied') stop(`${id} is ${status ?? 'unknown'} with review ${review ?? 'none'}: its code has no independent review of its own`);
    }
    const at = git('log', '-1', '--format=%H', `--grep=^${from}: `);
    if (!at) stop(`no commit of ${from}`);
    const runs = runsOfThisCode(plan.branch, at);
    const open = runs.filter((run) => run.status !== 'completed').map((run) => run.id);
    if (open.length) stop(`a run on the code of ${from} is not over (${open.join(', ')}): wait for it`);
    explained(step, at, runs, [from, later]);
  }
}

const commands = {
  lines: ([step, ...wanted]) => lines(step, wanted),
  github: ([given]) => {
    const step = given ?? current()?.id;
    settled(step, JSON.parse(read('autobuild/plan.json')));
    onGithub(step);
  },
  'run-verify': ([step]) => runVerify(step),
  report: ([step, ...wanted]) => {
    lines(step, wanted);
    const plan = JSON.parse(read('autobuild/plan.json'));
    const planned = plan.steps.find((s) => s.id === step);
    if (!planned) stop(`${step} is not in autobuild/plan.json`);
    const now = current();
    if (now?.id !== step) stop(`${step} is not the step under way in autobuild/state.json (${now?.id ?? 'none'})`);
    if (now.phase !== 'review') {
      settled(step, plan);
      if (!ON_GITHUB.test(read(reportOf(step)))) proven(step, reportOf(step));
      else if (planned.review) console.log('the full verify runs on GitHub; the gate of the review asks for it');
      else onGithub(step);
      return;
    }
    settled(step, plan);
    const why = unprovenSince(step, now.built);
    if (why.length === 0) return console.log(`the build was proven, and nothing outside autobuild/ changed since (${now.built.slice(0, 9)})`);
    console.log(`a proof is needed: ${why.join('; ')}`);
    if (VERIFIED.test(read(reviewOf(step)))) proven(step, reviewOf(step));
    else if (!owed(step, plan)) onGithub(step);
  },
  pictures: (given) => {
    const stored = given.includes('--stored');
    const wanted = given.filter((n) => n !== '--stored');
    const names = wanted[0] === 'all' ? PICTURES : wanted[0] === 'first' ? PICTURES.filter((n) => !LATER.includes(n)) : wanted;
    if (names.length === 0) stop('name at least one picture');
    let sum = 0;
    for (const name of names) {
      if (!PICTURES.includes(name)) stop(`"${name}" is not a picture of this track`);
      for (const width of ['desktop', 'phone']) {
        const file = `${STORED}/${name}-${width}.jpg`;
        if (!existsSync(file)) stop(`${file} is missing`);
        const { size } = statSync(file);
        if (size < 3000 || size > 300_000) stop(`${file} has ${size} bytes (3,000 to 300,000 expected)`);
        sum += size;
        const made = `${MADE}/${name}-${width}.jpg`;
        if (!stored && !(existsSync(made) && Date.now() - statSync(made).mtimeMs < 3 * 3_600_000)) stop(`${made}: this gate's browser run did not make it`);
      }
    }
    if (sum > 8_000_000) stop('the pictures are over 8 MB together');
    console.log(`${names.length * 2} pictures, ${Math.round(sum / 1000)} kB`);
  },
  budget: ([file, max, ...files]) => {
    const per = specs(file);
    let ms = 0;
    for (const f of files) {
      const e = per.get(f.replace(/^e2e\//, ''));
      if (!e) stop(`${file} has no run of ${f}`);
      ms += e.ms;
      console.log(`${f}: ${Math.round(e.ms / 1000)} s, ${e.tests} tests`);
    }
    const s = Math.round(ms / 1000);
    console.log(`together ${s} s, at most ${max} s`);
    if (!(s <= Number(max))) stop(`${s} s together, at most ${max} s`);
  },
  moved: () => {
    for (const f of ['e2e/org-units.spec.ts', 'e2e/a11y/org-units.spec.ts']) {
      const [was, is] = [git('show', `${base()}:${f}`), read(f)];
      const titles = (t) => [...t.matchAll(/\btest\(\s*(['"`])([\s\S]*?)\1\s*,/g)].map((m) => m[2]).sort().join('\n');
      if (titles(was) !== titles(is)) stop(`${f}: the test titles differ from before the track`);
      for (const call of ['expect', 'scan', 'scanBoth']) {
        const n = (t) => (t.match(new RegExp(`\\b${call}(?:\\.soft|\\.poll)?\\(|\\b${call}\\s*\\n\\s*\\.(?:soft|poll)\\(`, 'g')) ?? []).length;
        if (n(is) < n(was)) stop(`${f}: ${n(is)} calls of ${call}, ${n(was)} before the track`);
      }
      if (is.includes('withPlan')) stop(`${f} still uses withPlan`);
    }
  },
  shell: ([alone, later]) => {
    const { shellKb } = JSON.parse(read('apps/client/dist/bundle-report.json'));
    const start = MEASURED[base()] ?? JSON.parse(git('show', `${base()}:autobuild/kpi.json`)).K6.value.shellKb;
    const delta = later !== undefined && tryGit('cat-file', '-e', `${base()}:${FIRST_LANDED}`) !== null ? later : alone;
    const max = Math.min(350, start + Number(delta));
    console.log(`shell ${shellKb} kB, at most ${max.toFixed(2)} (main ${start} + ${delta})`);
    if (!(shellKb <= max)) stop('the first load is too large');
  },
  seconds: ([id, max]) => {
    const suite = JSON.parse(read('docs/acceptance/suites.json')).find((s) => s.id === id);
    if (suite?.result !== 'pass') stop(`${id} has no passing reading`);
    if (!(suite.seconds <= Number(max))) stop(`${id} took ${suite.seconds} s, at most ${max}`);
    const newest = Date.parse(git('log', '-1', '--format=%cI', '--', ...CODE, ':!tools/accept'));
    const touched = dirty().filter((f) => existsSync(f)).map((f) => statSync(f).mtimeMs);
    if (!(Date.parse(suite.at) > Math.max(newest, ...touched))) stop(`the reading of ${id} (${suite.at}) is older than the code`);
    const before = JSON.parse(git('show', `${base()}:docs/acceptance/suites.json`)).find((s) => s.id === id)?.counts?.passed ?? 0;
    const dir = id === 'test:a11y' ? 'e2e/a11y' : 'e2e';
    const added = git('diff', '--name-only', '--diff-filter=A', base(), 'HEAD', '--', dir).split('\n').filter((f) => f.endsWith('.spec.ts') && existsSync(f));
    const least = before + added.reduce((n, f) => n + testCount(read(f)), 0);
    if (!((suite.counts?.passed ?? 0) >= least)) stop(`${id}: ${suite.counts?.passed} passed, at least ${least} expected`);
    console.log(`${id} ${suite.seconds} s, ${suite.counts.passed} passed (at least ${least})`);
  },
  kpi: ([step, ...ids]) => {
    const rows = read('docs/KPI_LOG.md').split('\n').filter((l) => l.startsWith('|')).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
    const report = existsSync(reportOf(step)) ? readFileSync(reportOf(step), 'utf8') : '';
    const notMet = report.split('\n').map((l) => l.replace(/^[-*]\s+/, '')).filter((l) => l.startsWith('Not met:')).join(' ');
    for (const id of ids) {
      const row = rows.filter((r) => r[1] === step && r[2] === id).pop();
      if (!row) stop(`docs/KPI_LOG.md has no row "${step} | ${id}"`);
      const text = row.slice(3).join(' ');
      if (/target missed/.test(text)) {
        if (!new RegExp(`\\b${id}\\b`).test(notMet)) stop(`${id} missed its target and is not named under "Not met:"`);
      } else if (!/target met/.test(text)) stop(`the row of ${id} says neither "target met" nor "target missed"`);
    }
  },
  requirements: ([step, ...ids]) => {
    const rows = read(reportOf(step)).split('\n').filter((l) => l.startsWith('|'));
    for (const n of ids.length ? ids : Array.from({ length: 12 }, (_, i) => i + 1)) {
      const row = rows.find((l) => l.split('|')[1].trim() === `QU02.${n}`);
      if (!row) stop(`${reportOf(step)} has no table row that begins with QU02.${n}`);
      if (![...row.matchAll(/`([^`\s]+)`/g)].some((m) => m[1].includes('/') && existsSync(m[1]))) stop(`QU02.${n}: no existing file is named in backticks`);
    }
  },
  'changed-since': ([step]) => {
    const at = git('log', '-1', '--format=%H', `--grep=^${step}: `);
    if (!at) stop(`no commit of ${step}`, 2);
    const paths = [...CODE, ':!tools/accept'];
    const changed = git('diff', '--name-only', at, '--', ...paths) !== '' || dirty().length > 0;
    console.log(changed ? `code changed after ${step}` : `no change of code after ${step}`);
    process.exit(changed ? 0 : 1);
  },
  fable: ([id]) => {
    if (!/^TUI02S\w+$/.test(id ?? '')) stop('name a step of the plan: fable <step>');
    if (existsSync('autobuild/FABLE_OWED.md') && new RegExp(`TUI02[^\\n]*\\b${id}\\b`).test(readFileSync('autobuild/FABLE_OWED.md', 'utf8'))) return console.log(`the review of ${id} on fable is written down as owed`);
    const at = git('log', '-1', '--format=%H', `--grep=^${id}: `);
    if (!at) stop(`no commit of ${id}, and autobuild/FABLE_OWED.md has no line of it`);
    const step = JSON.parse(git('show', `${at}:autobuild/plan.json`)).steps.find((s) => s.id === id);
    if (step?.review?.model !== 'fable') stop(`${id} was planned without a fable review and autobuild/FABLE_OWED.md has no line "| TUI02 | ${id} | …"`);
    const review = JSON.parse(read('autobuild/state.json')).steps?.[id]?.review;
    if (review !== 'applied') stop(`the review of ${id} is "${review}", not applied`);
    console.log(`${id} was reviewed on fable`);
  },
  absent: () => {
    const found = [];
    for (const f of ['apps/client/src/screens/settings.access-explain.tsx', 'packages/blocks/src/record-access.tsx']) if (existsSync(f)) found.push(f);
    const files = git('ls-files', '--cached', '--others', '--exclude-standard', '--', 'apps', 'packages').split('\n').filter((f) => existsSync(f));
    // What the apps draw and what fills their menus. The server's own two procedures are there, behind the key.
    const drawn = files.filter((f) => /^(apps\/[^/]+|packages\/(blocks|blocks-staff|builder|runtime|ui|site)|packages\/server\/src\/(shell|procedures))\/.*\.(tsx?|mjs)$/.test(f) && !/\/test\/|\.test\.tsx?$/.test(f));
    for (const f of drawn) {
      const code = readFileSync(f, 'utf8');
      const server = f.startsWith('packages/server/');
      if (/['"`/]access-explain['"`?/]/.test(code) || (!server && /\baccess\s*\.\s*(explain|viewers)\s*\./.test(code))) found.push(f);
    }
    for (const f of files.filter((x) => /^packages\/(i18n|server\/src\/(.+\/)?[^/]+)\/locales\/en\.json$/.test(x))) {
      const walk = (value, path) => {
        if (typeof value === 'string') {
          if (/\bcheck access\b|\bwho can see this(?: record)?\s*(\?|$)/i.test(value)) found.push(`${f} ${path}`);
        } else for (const [k, v] of Object.entries(value ?? {})) walk(v, path ? `${path}.${k}` : k);
      };
      walk(JSON.parse(readFileSync(f, 'utf8')), '');
    }
    if (found.length) stop(`something leads to "Check access" or "Who can see this?", or draws it: ${found.join(', ')}`);
    const about = read('packages/config/src/features.ts').match(/key: 'access\.explain',\s*description:\s*(['"])([\s\S]*?)\1/)?.[2];
    if (!/off unless granted$/.test(about ?? '')) stop('packages/config/src/features.ts: access.explain is not described as "off unless granted"');
    console.log(`nothing in ${drawn.length} files leads to "Check access" or "Who can see this?"`);
  },
};
if (!commands[what]) stop('unknown command; the head of this file lists them');
try {
  commands[what](args);
} catch (e) {
  stop(e instanceof Error ? e.message : String(e), 2);
}
