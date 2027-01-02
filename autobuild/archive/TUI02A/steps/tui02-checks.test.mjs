// Tests of the proof of a full verify in tui02-checks.mjs (`report`, `github`, `run-verify`), and of `absent`, `fable`,
// `requirements`, `pictures first` and `shell`, each in a throwaway git repository
// with a fake `gh` and a fake `pnpm`. Run: node --test autobuild/steps/tui02-checks.test.mjs
// TUI02_CHECKS=<file> runs them against another version of the script.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const script = process.env.TUI02_CHECKS ?? join(here, 'tui02-checks.mjs');
const BRANCH = 'track/one';
const STEP = 'TUI02S08a';
const REPORT = `autobuild/reports/${STEP}.md`;
const REVIEW = `autobuild/reports/${STEP}.review.md`;
const LOG = `.tmp/${STEP}-verify.log`;
const RUN = 'tui02 run-verify';
const JOBS = [
  'static', 'tests (1)', 'tests (2)', 'tests (3)', 'tests (4)', 'tests (5)', 'tests (6)', 'tests (7)', 'tests (8)',
  'verify', 'browser (1)', 'browser (2)', 'browser (3)', 'second-factor', 'e2e', 'migrate', 'deploy',
];
const made = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

const GH = `#!/usr/bin/env node
const { runs, jobs } = JSON.parse(require('fs').readFileSync(process.env.FAKE_GH, 'utf8'));
const url = new URL('https://x/' + process.argv[3]);
const q = url.searchParams;
const one = url.pathname.match(/runs\\/(\\d+)\\/attempts\\/(\\d+)$/);
if (process.env.FAKE_GH_DOWN) process.exit(1);
const m = url.pathname.match(/runs\\/(\\d+)(?:\\/attempts\\/(\\d+))?\\/jobs$/);
if (one) {
  const run = runs.find((r) => r.id === Number(one[1]));
  console.log(JSON.stringify({ ...run, conclusion: run.before[one[2] - 1], run_attempt: Number(one[2]) }));
} else if (m) {
  const run = runs.find((r) => r.id === Number(m[1]));
  const list = jobs[m[1] + '/' + (m[2] ?? run.run_attempt)] ?? [];
  console.log(JSON.stringify({ total_count: list.length, jobs: list }));
} else if (url.pathname.endsWith('/actions/workflows/ci.yml/runs')) {
  const all = runs.filter((r) => (!q.get('head_sha') || r.head_sha === q.get('head_sha')) && (!q.get('branch') || r.head_branch === q.get('branch')));
  const [per, page] = [Number(q.get('per_page') ?? 30), Number(q.get('page') ?? 1)];
  console.log(JSON.stringify({ total_count: all.length, workflow_runs: all.slice((page - 1) * per, page * per) }));
} else process.exit(1);
`;
const PNPM = `#!/usr/bin/env node
if (process.argv[2] !== 'verify') process.exit(9);
console.log(' Test Files  12 passed (12)');
const during = process.env.FAKE_DURING;
if (during) require('child_process').execSync(during);
process.stdout.write('last words without a line end');
process.exit(Number(process.env.FAKE_EXIT ?? 0));
`;

/** A repository in which STEP is under way, in its build. */
function repo({ review = { model: 'x', effort: 'high' } } = {}) {
  const top = mkdtempSync(join(tmpdir(), 'tui02-checks-'));
  made.push(top);
  const dir = join(top, 'repo');
  const bin = join(top, 'bin');
  mkdirSync(dir);
  mkdirSync(bin);
  for (const [name, text] of [['gh', GH], ['pnpm', PNPM]]) {
    writeFileSync(join(bin, name), text);
    chmodSync(join(bin, name), 0o755);
  }
  const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim();
  const write = (file, text) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  };
  const add = (file, text) => appendFileSync(join(dir, file), text);
  const commit = (message) => {
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  const db = { runs: [], jobs: {} };
  const run = (args, env = {}) => {
    writeFileSync(join(top, 'gh.json'), JSON.stringify(db));
    const r = spawnSync(process.execPath, ['autobuild/steps/tui02-checks.mjs', ...args], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, ...env, FAKE_GH: join(top, 'gh.json'), PATH: `${bin}${delimiter}${process.env.PATH}` },
    });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  const state = (current) => write('autobuild/state.json', JSON.stringify({ current: { id: STEP, ...current } }));
  git('init', '-q', '-b', BRANCH);
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'test');
  git('config', 'commit.gpgsign', 'false');
  mkdirSync(join(dir, 'autobuild/steps'), { recursive: true });
  copyFileSync(script, join(dir, 'autobuild/steps/tui02-checks.mjs'));
  write('.gitignore', '.tmp/\n');
  write('autobuild/plan.json', JSON.stringify({ branch: BRANCH, steps: [{ id: STEP, ...(review && { review }) }] }));
  write('packages/a/index.ts', 'export const a = 1;\n');
  write('packages/a/old.ts', 'export const old = 1;\n');
  write('vitest.config.ts', 'export default {};\n');
  state({ phase: 'build' });
  commit('start');
  const t = {
    dir, git, write, add, commit, run, state,
    report: (...lines) => write(REPORT, ['STATUS: DONE', 'Browser seconds: 3', ...lines, ''].join('\n')),
    review: (...lines) => write(REVIEW, ['Read it all.', ...lines, ''].join('\n')),
    gate: (env) => run(['report', STEP, 'Browser seconds:'], env),
    /** What the build's gate does when it passes: it commits, then writes that commit into the state. */
    built: () => {
      state({ phase: 'review' });
      const sha = commit(`${STEP}: a title`);
      state({ phase: 'review', built: sha });
      return sha;
    },
    /** A log as a green run writes it, dated an hour ahead, so that file times speak for it. */
    log: (sha, { start = `commit ${sha}, outside autobuild/ clean`, end = `commit ${sha}, outside autobuild/ clean`, tests = '12 passed (12)', last = 'exit 0 in 1 s' } = {}) => {
      write(LOG, `${RUN} start: ${start}\n Test Files  ${tests}\n\n${RUN} end: ${end}\n${last}\n`);
      const later = Date.now() / 1000 + 3600;
      utimesSync(join(dir, LOG), later, later);
    },
    open: (id) => { db.runs.find((r) => r.id === id).status = 'in_progress'; },
    /** A ci run of the pull request; `jobs` changes conclusions, null takes the job out; `before` are earlier attempts. */
    ci: (id, sha, { conclusion = 'success', branch = BRANCH, jobs = {}, before = [] } = {}) => {
      const list = (change) => JOBS.filter((n) => change[n] !== null)
        .map((name) => ({ name, conclusion: change[name] ?? (/^(migrate|deploy)$/.test(name) ? 'skipped' : 'success') }));
      db.runs.unshift({ id, head_sha: sha, head_branch: branch, event: 'pull_request', status: 'completed', conclusion, run_attempt: before.length + 1, before: before.map((b) => (Object.values(b).includes('failure') ? 'failure' : 'cancelled')) });
      [...before, jobs].forEach((change, i) => { db.jobs[`${id}/${i + 1}`] = list(change); });
    },
  };
  return t;
}
const passes = (r) => assert.equal(r.code, 0, r.out);
const refuses = (r, why) => {
  assert.equal(r.code, 1, `expected a refusal, got ${r.code}: ${r.out}`);
  assert.match(r.out, why);
};
/** The build was proven by a local run on a commit of the session, and its gate passed. */
function provenBuild(t) {
  t.write('packages/a/index.ts', 'export const a = 2;\n');
  t.report('Verify: exit 0');
  t.log(t.commit('autobuild: for the full verify'));
  passes(t.gate());
  const sha = t.built();
  rmSync(join(t.dir, LOG));
  return sha;
}
/** The build said "Verify: GitHub", and its gate passed. */
function githubBuild(t) {
  t.write('packages/a/index.ts', 'export const a = 2;\n');
  t.report('Verify: GitHub');
  passes(t.gate());
  return t.built();
}

// ---------- the good paths ----------

test('GitHub: the build waits, the review closes on a green run, also after commits of autobuild/ only', () => {
  const t = repo();
  const sha = githubBuild(t);
  t.review('No changes needed.');
  refuses(t.gate(), /no run at all/);
  t.commit('autobuild: taken over');
  t.ci(11, sha);
  passes(t.gate());
  passes(t.run(['github', STEP]));
  passes(t.run(['github']));
});
test('GitHub: a repaired review closes on the run of the repaired code only', () => {
  const t = repo();
  t.ci(11, githubBuild(t));
  t.review('Verify: GitHub');
  t.write('packages/a/index.ts', 'export const a = 3;\n');
  refuses(t.gate(), /not committed/);
  const sha = t.commit('autobuild: repairs of the review');
  refuses(t.gate(), /no run at all/);
  t.ci(12, sha);
  passes(t.gate());
});
test('GitHub: a step without a review asks in its own gate', () => {
  const t = repo({ review: null });
  t.report('Verify: GitHub');
  const sha = t.commit('build');
  refuses(t.gate(), /no run at all/);
  t.ci(11, sha);
  passes(t.gate());
});
test('local: the build is proven by its log, and an unchanged review needs no line and no second run', () => {
  const t = repo();
  provenBuild(t);
  t.review('No changes needed.');
  t.commit('autobuild: taken over');
  passes(t.gate());
});
test('local: a repaired review is proven by a new run; so is a build that waited for GitHub', () => {
  for (const build of [provenBuild, githubBuild]) {
    const t = repo();
    build(t);
    t.write('packages/a/index.ts', 'export const a = 3;\n');
    t.review('Verify: exit 0');
    t.log(t.commit('autobuild: repairs of the review'));
    t.commit('autobuild: a note');
    passes(t.gate());
  }
});
test('a report without the lines of the plan or without a proof is refused as before', () => {
  const t = repo();
  t.report();
  refuses(t.gate(), /no line "Verify: exit 0"/);
  t.report('Verify: exit 0');
  refuses(t.gate(), /is missing/);
  refuses(t.run(['report', STEP, 'Acts:']), /no line that begins with "Acts:"/);
});

// ---------- B1: what the review changed ----------

test('B1: a change committed before the gate of the review, without a Verify line', () => {
  const t = repo();
  provenBuild(t);
  t.write('packages/a/index.ts', 'export const a = 3;\n');
  t.review('Repaired one thing.');
  t.commit('autobuild: before the gate');
  refuses(t.gate(), /changed since the build's gate .*packages\/a\/index\.ts[\s\S]*no run at all/);
});
test('B1: an uncommitted change outside the folders of code', () => {
  const t = repo();
  provenBuild(t);
  t.write('vitest.config.ts', 'export default { test: {} };\n');
  t.review('Repaired one thing.');
  refuses(t.gate(), /changed since the build's gate .*vitest\.config\.ts/);
});
test('B1: an untracked file outside the folders of code', () => {
  const t = repo();
  provenBuild(t);
  t.write('new.config.ts', 'export default {};\n');
  t.review('Repaired one thing.');
  refuses(t.gate(), /changed since the build's gate .*new\.config\.ts/);
});
test('B1: a build that said "Verify: GitHub" is asked for its proof when the reviewer rewrote its report', () => {
  const t = repo();
  githubBuild(t);
  t.report('Verify: exit 0');
  t.review('No changes needed.');
  refuses(t.gate(), /the build was not proven by a local run/);
});
test('B1: without the commit of the build in the state nothing passes unproven', () => {
  const t = repo();
  provenBuild(t);
  t.review('No changes needed.');
  t.state({ phase: 'review' });
  refuses(t.gate(), /names no commit of the build/);
});
test('B1: a step that is not under way', () => {
  const t = repo();
  provenBuild(t);
  t.review('No changes needed.');
  t.state({ id: 'TUI02S09', phase: 'build' });
  refuses(t.gate(), /not the step under way/);
});

// ---------- B2: the log of a local run ----------

const later = {
  'code committed after the run': (t) => {
    t.write('packages/a/index.ts', 'export const a = 3;\n');
    t.commit('more');
  },
  'code deleted after the run': (t) => rmSync(join(t.dir, 'packages/a/old.ts')),
  'code deleted and committed after the run': (t) => {
    rmSync(join(t.dir, 'packages/a/old.ts'));
    t.commit('less');
  },
  'a configuration changed after the run': (t) => t.write('vitest.config.ts', 'export default { test: {} };\n'),
  'an untracked file after the run': (t) => t.write('new.config.ts', 'export default {};\n'),
};
for (const [name, change] of Object.entries(later)) {
  test(`B2: ${name}, in the build`, () => {
    const t = repo();
    t.report('Verify: exit 0');
    t.log(t.commit('for the full verify'));
    passes(t.gate());
    change(t);
    t.log(t.git('rev-list', '--max-parents=1', '--reverse', 'HEAD').split('\n')[0]);
    refuses(t.gate(), /differs from it/);
  });
  test(`B2: ${name}, in the review`, () => {
    const t = repo();
    githubBuild(t);
    t.write('packages/a/index.ts', 'export const a = 9;\n');
    t.review('Verify: exit 0');
    const sha = t.commit('repairs');
    t.log(sha);
    passes(t.gate());
    change(t);
    t.log(sha);
    refuses(t.gate(), /differs from it/);
  });
}
test('B2: a log of another worktree, of an unknown commit, without marks, of two commits or of a tree with changes', () => {
  const t = repo();
  const first = t.git('rev-parse', 'HEAD');
  t.write('packages/a/index.ts', 'export const a = 2;\n');
  t.report('Verify: exit 0');
  const sha = t.commit('for the full verify');
  t.log(first);
  refuses(t.gate(), /differs from it: packages\/a\/index\.ts/);
  t.log('1'.repeat(40));
  refuses(t.gate(), /not in this repository/);
  t.log(sha, { start: 'nothing' });
  refuses(t.gate(), /names? a commit with a clean tree/);
  t.log(sha, { end: `commit ${sha}, outside autobuild/ changed: vitest.config.ts` });
  refuses(t.gate(), /names? a commit with a clean tree/);
  t.log(sha, { start: `commit ${first}, outside autobuild/ clean` });
  refuses(t.gate(), /began on .* and ended on/);
  t.log(sha);
  passes(t.gate());
});
test('a red log, one with failed tests and one without tests are refused as before', () => {
  const t = repo();
  t.report('Verify: exit 0');
  const sha = t.commit('for the full verify');
  t.log(sha, { last: 'exit 1 in 1 s' });
  refuses(t.gate(), /does not end with/);
  t.log(sha, { tests: '1 failed | 11 passed (12)' });
  refuses(t.gate(), /all tests passed/);
  t.log(sha, { tests: 'none' });
  refuses(t.gate(), /all tests passed/);
});
test('run-verify: its log proves the commit it ran on, copied from another worktree too', () => {
  const t = repo();
  t.report('Verify: exit 0');
  const sha = t.commit('for the full verify');
  assert.equal(t.run(['run-verify', STEP]).code, 0);
  const log = readFileSync(join(t.dir, LOG), 'utf8');
  assert.match(log, new RegExp(`^${RUN} start: commit ${sha}, outside autobuild/ clean\\n`));
  assert.match(log, new RegExp(`\\n${RUN} end: commit ${sha}, outside autobuild/ clean\\nexit 0 in \\d+ s\\n$`));
  passes(t.gate());
  const old = new Date('2020-01-01');
  utimesSync(join(t.dir, LOG), old, old);
  passes(t.gate());
});
test('run-verify: refuses a tree with changes, and says so on the line the session waits for', () => {
  const t = repo();
  t.write('new.config.ts', 'export default {};\n');
  assert.equal(t.run(['run-verify', STEP]).code, 2);
  const log = readFileSync(join(t.dir, LOG), 'utf8');
  assert.match(log, /changed: new\.config\.ts\nrefused: .*\nexit 2 in 0 s\n$/);
  assert.doesNotMatch(log, /Test Files/);
});
test('run-verify: a red run, a change or a commit during the run prove nothing', () => {
  for (const [env, why] of [
    [{ FAKE_EXIT: '3' }, /does not end with/],
    [{ FAKE_DURING: 'echo x > new.config.ts' }, /names? a commit with a clean tree/],
    [{ FAKE_DURING: 'git commit -q --allow-empty -m x' }, /began on/],
  ]) {
    const t = repo();
    t.report('Verify: exit 0');
    t.commit('for the full verify');
    assert.equal(t.run(['run-verify', STEP], env).code, Number(env.FAKE_EXIT ?? 0));
    assert.ok(existsSync(join(t.dir, LOG)));
    refuses(t.gate(), why);
  }
});

// ---------- B3: red before green ----------

/** A step whose review waits for GitHub, on the commit of its build. */
function waiting() {
  const t = repo();
  const sha = githubBuild(t);
  t.review('No changes needed.');
  return { t, sha };
}
test('B3: a second attempt that is green', () => {
  const { t, sha } = waiting();
  t.ci(21, sha, { before: [{ 'tests (3)': 'failure', verify: 'failure' }] });
  refuses(t.gate(), /"Red before green: 21 tests \(3\): <cause>" \(attempt 1\)$/m);
  t.review('Red before green: 21 tests (3):');
  refuses(t.gate(), /Red before green: 21 tests \(3\)/);
  t.review('- Red before green: 21 tests (3): the image of the database was not there, log line 40');
  passes(t.gate());
});
test('B3: another run that failed on a commit with the same code; each red job needs its line', () => {
  const { t, sha } = waiting();
  t.ci(21, sha, { conclusion: 'failure', jobs: { static: 'failure', 'browser (2)': 'timed_out', verify: 'failure', e2e: 'failure' } });
  t.ci(22, t.commit('autobuild: a note'));
  refuses(t.gate(), /21 static:.* and .*21 browser \(2\):/);
  t.add(REPORT, 'Red before green: 21 static: a cause\n');
  refuses(t.gate(), /line "Red before green: 21 browser \(2\):/);
  t.review('Red before green: 21 browser (2): another cause');
  passes(t.gate());
  passes(t.run(['github']));
});
test('B3: a failed run on the same code that is no ancestor any more, or whose commit this clone lacks', () => {
  const { t, sha } = waiting();
  t.git('checkout', '-q', '-b', 'aside');
  t.git('commit', '-q', '--allow-empty', '-m', 'taken off the branch');
  const aside = t.git('rev-parse', 'HEAD');
  t.git('checkout', '-q', BRANCH);
  t.ci(22, sha);
  passes(t.gate());
  t.ci(21, aside, { conclusion: 'failure', jobs: { static: 'failure' } });
  refuses(t.gate(), /Red before green: 21 static:/);
  t.review('Red before green: 21 static: a cause');
  passes(t.gate());
  t.ci(20, '2'.repeat(40), { conclusion: 'failure', jobs: { e2e: 'failure' } });
  refuses(t.gate(), /Red before green: 20 e2e:.*git fetch origin 2222/);
});
const local = (t, env) => t.run(['run-verify', STEP], env);
test('C1: red on GitHub, then a green local log', () => {
  const { t, sha } = waiting();
  t.ci(21, sha, { conclusion: 'failure', jobs: { 'tests (4)': 'failure', verify: 'failure' } });
  assert.equal(local(t).code, 0);
  t.review('Verify: exit 0');
  refuses(t.gate(), /Red before green: 21 tests \(4\):/);
  t.review('Verify: exit 0', 'Red before green: 21 tests (4): a cause');
  passes(t.gate());
});
test('C1: a job failed in a run that was then cancelled, then a green run', () => {
  const { t, sha } = waiting();
  t.ci(21, sha, { conclusion: 'cancelled', jobs: { 'tests (4)': 'failure', 'tests (5)': 'cancelled', verify: 'failure', e2e: 'failure' } });
  t.ci(22, sha);
  refuses(t.gate(), /line "Red before green: 21 tests \(4\): <cause>" \(attempt 1\)$/m);
  t.review('Red before green: 21 tests (4): a cause');
  passes(t.gate());
});
test('C1: a local red, then a local green; a refusal in between keeps nothing', () => {
  const t = repo();
  t.report('Verify: exit 0');
  t.commit('for the full verify');
  assert.equal(local(t, { FAKE_EXIT: '3' }).code, 3);
  t.write('new.config.ts', 'export default {};\n');
  assert.equal(local(t).code, 2);
  rmSync(join(t.dir, 'new.config.ts'));
  assert.equal(local(t).code, 0);
  assert.match(readFileSync(join(t.dir, `.tmp/${STEP}-verify.red-1.log`), 'utf8'), /exit 3 in \d+ s\n$/);
  assert.ok(!existsSync(join(t.dir, `.tmp/${STEP}-verify.red-2.log`)));
  refuses(t.gate(), /line "Red before green: local 1: <cause>"/);
  t.report('Verify: exit 0', 'Red before green: local 1: a cause');
  passes(t.gate());
});
test('C1: a local red, then green on GitHub; a red of other code needs no line', () => {
  const { t, sha } = waiting();
  assert.equal(local(t, { FAKE_EXIT: '3' }).code, 3);
  t.ci(22, sha);
  refuses(t.gate(), /line "Red before green: local 1: <cause>"/);
  t.review('Red before green: local 1: a cause');
  passes(t.gate());
  t.write('packages/a/index.ts', 'export const a = 3;\n');
  t.review('No changes needed.');
  t.ci(23, t.commit('repairs'));
  passes(t.gate());
});
test('C1: a local run that was killed is a red too', () => {
  const { t, sha } = waiting();
  t.write(LOG, `${RUN} start: commit ${sha}, outside autobuild/ clean\n FAIL  a.test.ts\n`);
  t.ci(22, sha);
  refuses(t.gate(), /Red before green: local 1:/);
});
test('C1: without an answer of GitHub a local log proves nothing', () => {
  const t = repo();
  t.report('Verify: exit 0');
  t.log(t.commit('for the full verify'));
  const r = t.gate({ FAKE_GH_DOWN: '1' });
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /GitHub did not answer .*nothing is proven/);
  passes(t.gate());
});
test('B3: a cancelled run and a red run of other code are nothing to explain', () => {
  const { t, sha } = waiting();
  t.ci(20, t.git('rev-parse', `${sha}~1`), { conclusion: 'failure', jobs: { static: 'failure' } });
  t.ci(21, sha, { conclusion: 'cancelled', jobs: { 'tests (1)': 'cancelled', verify: 'failure', e2e: 'failure' } });
  t.ci(22, sha);
  passes(t.gate());
});

// ---------- B4 and B5: the jobs and the branch ----------

test('B4: a run without one of the jobs by its exact name', () => {
  for (const name of JOBS.filter((n) => !/^(migrate|deploy)$/.test(n))) {
    const { t, sha } = waiting();
    t.ci(21, sha, { jobs: { [name]: null } });
    refuses(t.gate(), new RegExp(`no job ${name.replace(/[()]/g, '\\$&')}`));
  }
});
test('B4: a job that is not green', () => {
  const { t, sha } = waiting();
  t.ci(21, sha, { jobs: { 'second-factor': 'skipped' } });
  refuses(t.gate(), /second-factor skipped/);
});
test('B4: the parts are those of the workflow', () => {
  const ci = readFileSync(join(here, '../../.github/workflows/ci.yml'), 'utf8');
  for (const job of ['tests', 'browser']) {
    const parts = ci.match(new RegExp(`^ {2}${job}:\\n(?: {4}.*\\n|\\n)*? {8}shard: \\[([\\d, ]+)\\]`, 'm'))[1].split(',').map((n) => `${job} (${n.trim()})`);
    assert.deepEqual(JOBS.filter((n) => n.startsWith(`${job} (`)), parts);
  }
});
test('B5: a green run of the same commit on another branch', () => {
  const { t, sha } = waiting();
  t.ci(21, sha, { branch: 'track/other' });
  refuses(t.gate(), /green on branch track\/other, not track\/one/);
  t.ci(22, sha);
  passes(t.gate());
});

// ---------- the two parts of the track ----------

test('absent: a page, a text, a link, a call or a menu entry of the second part is found', () => {
  const t = repo();
  const features = (text) => t.write('packages/config/src/features.ts', `  {\n    key: 'access.explain',\n    description:\n      '${text}',\n  },\n`);
  features('An admin asks why; off unless granted');
  t.write('packages/i18n/locales/en.json', JSON.stringify({ a: { b: 'Everyone who can see this field sees it.' } }));
  t.write('packages/server/src/procedures/access.ts', "import { x } from '../access-explain.ts';\n// access.viewers\n");
  t.write('packages/builder/src/words.ts', '// the answer of `access.explain`\n');
  passes(t.run(['absent']));
  for (const [file, text] of [
    ['apps/client/src/screens/settings.access-explain.tsx', 'x'],
    ['apps/client/src/members.tsx', "navigate({ to: '/settings/access-explain' });"],
    ['packages/blocks/src/detail.tsx', 'api.access.viewers.queryOptions({})'],
    ['packages/server/src/procedures/members.ts', "registerShellEntries([{ key: 'access-explain' }]);"],
    ['packages/i18n/locales/en.json', JSON.stringify({ a: { b: 'Who can see this?' } })],
    ['packages/i18n/locales/en.json', JSON.stringify({ a: { b: 'Check access' } })],
    ['packages/server/src/emails/locales/en.json', JSON.stringify({ a: { b: 'Open "Check access" to see why.' } })],
    ['packages/server/src/advertising/funds/locales/en.json', JSON.stringify({ a: 'Who can see this record?' })],
  ]) {
    const was = existsSync(join(t.dir, file)) ? readFileSync(join(t.dir, file), 'utf8') : null;
    t.write(file, text);
    refuses(t.run(['absent']), /something leads to/);
    if (was === null) rmSync(join(t.dir, file));
    else t.write(file, was);
  }
  passes(t.run(['absent']));
  features('An admin asks why; on for all');
  refuses(t.run(['absent']), /off unless granted/);
});
test('fable: the named step alone counts, by its review or by its own line', () => {
  const t = repo();
  const plan = (first, second) => t.write('autobuild/plan.json', JSON.stringify({ branch: BRANCH, steps: [{ id: 'TUI02S13c', review: { model: first } }, { id: 'TUI02S17', review: { model: second } }] }));
  const reviewed = (review) => t.write('autobuild/state.json', JSON.stringify({ steps: { TUI02S13c: { review }, TUI02S17: { review: 'applied' } } }));
  plan('opus', 'fable');
  reviewed('applied');
  refuses(t.run(['fable', 'TUI02S13c']), /no commit of TUI02S13c/);
  t.commit('TUI02S13c: review');
  refuses(t.run(['fable', 'TUI02S13c']), /without a fable review/);
  t.write('autobuild/FABLE_OWED.md', '| TUI02 | TUI02S17 | x | y |\n');
  refuses(t.run(['fable', 'TUI02S13c']), /without a fable review/);
  t.write('autobuild/FABLE_OWED.md', '| TUI02 | TUI02S13c | x | y |\n');
  passes(t.run(['fable', 'TUI02S13c']));
  rmSync(join(t.dir, 'autobuild/FABLE_OWED.md'));
  // A plan that names fable only after the step closed proves nothing.
  plan('fable', 'fable');
  refuses(t.run(['fable', 'TUI02S13c']), /without a fable review/);
  t.commit('TUI02S13c: review');
  passes(t.run(['fable', 'TUI02S13c']));
  reviewed('dropped');
  refuses(t.run(['fable', 'TUI02S13c']), /not applied/);
  reviewed('applied');
  // Fable is taken out of the plan between the two reviews; what was reviewed stays so.
  plan('opus', 'opus');
  t.commit('autobuild: replan');
  passes(t.run(['fable', 'TUI02S13c']));
  refuses(t.run(['fable']), /name a step/);
});
test('requirements: the named ones, or all twelve', () => {
  const t = repo();
  t.write(REPORT, '| QU02.7 | `packages/a/index.ts` | met |\n| QU02.8 | `packages/a/gone.ts` | met |\n');
  passes(t.run(['requirements', STEP, '7']));
  refuses(t.run(['requirements', STEP, '7', '8']), /QU02\.8: no existing file/);
  refuses(t.run(['requirements', STEP]), /begins with QU02\.1/);
});
test('pictures first: those of the second part are not asked for', () => {
  const t = repo();
  refuses(t.run(['pictures', 'first', '--stored']), /unit-field-desktop\.jpg is missing/);
  const names = readFileSync(script, 'utf8').match(/const PICTURES = \[([\s\S]*?)\];/)[1].match(/[\w-]+(?=')/g);
  const later = ['check-access', 'check-access-record', 'who-can-see', 'record-button'];
  for (const n of names.filter((x) => !later.includes(x))) for (const w of ['desktop', 'phone']) t.write(`autobuild/reports/TUI02-screens/${n}-${w}.jpg`, 'x'.repeat(4000));
  passes(t.run(['pictures', 'first', '--stored']));
  refuses(t.run(['pictures', 'all', '--stored']), /check-access-desktop\.jpg is missing/);
});
test('shell: the second number holds once the first part of the track is in the merge base', () => {
  const t = repo();
  t.write('autobuild/kpi.json', JSON.stringify({ K6: { value: { shellKb: 340 } } }));
  const main = () => t.git('update-ref', 'refs/remotes/origin/main', t.commit('main'));
  const size = (shellKb) => t.write('apps/client/dist/bundle-report.json', JSON.stringify({ shellKb }));
  main();
  size(342);
  passes(t.run(['shell', '3', '1']));
  t.write('autobuild/archive/TUI02A/plan.json', '{}');
  main();
  size(342);
  refuses(t.run(['shell', '3', '1']), /at most 341\.00/);
  passes(t.run(['shell', '3']));
  size(341);
  passes(t.run(['shell', '3', '1']));
});

// ---------- one whole run for two steps that stand on each other (orders 1214 and 1263) ----------

const ASKS = 'node autobuild/steps/tui02-checks.mjs report TUI02S13c';
/** TUI02S13b in its review with a change of the reviewer, committed; TUI02S13c stands on it and holds the whole run. */
function sharing({ depends = ['TUI02S13b'], checks = [ASKS], status = 'todo' } = {}) {
  const t = repo();
  const file = (name, step = 'TUI02S13b') => `autobuild/reports/${step}${name}.md`;
  t.write('autobuild/plan.json', JSON.stringify({ branch: BRANCH, steps: [
    { id: 'TUI02S13b', review: {} }, { id: 'TUI02S13c', depends_on: depends, checks, review: {} },
  ] }));
  t.write(file(''), 'STATUS: DONE\nVerify: GitHub\n');
  t.write(file('.review'), 'Read it all.\nVerify: GitHub\n- Whole run owed: TUI02S13c\n');
  const built = t.commit('TUI02S13b: the build');
  t.write('packages/a/index.ts', 'export const a = 3;\n');
  const sha = t.commit('TUI02S13b: the review');
  t.write('autobuild/state.json', JSON.stringify({ current: { id: 'TUI02S13b', phase: 'review', built }, steps: { TUI02S13c: { status } } }));
  /** The next step under way in its review, with code of its own and a green run. */
  const next = ({ status = 'done', review = 'applied' } = {}) => {
    t.write(file('', 'TUI02S13c'), 'STATUS: DONE\nVerify: GitHub\n');
    t.write(file('.review', 'TUI02S13c'), 'Read it all.\n');
    t.write('packages/a/index.ts', 'export const a = 5;\n');
    const mine = t.commit('TUI02S13c: the build');
    t.write('autobuild/state.json', JSON.stringify({ current: { id: 'TUI02S13c', phase: 'review', built: mine }, steps: { TUI02S13b: { status, review } } }));
    return mine;
  };
  return { t, sha, file, next, gate: (step = 'TUI02S13b') => t.run(['report', step]) };
}

test('owed: the step closes without a run of its own when the later step asks for it', () => {
  const { gate, t, file } = sharing();
  const r = gate();
  passes(r);
  assert.match(r.out, /owed: the gate of TUI02S13c asks/);
  for (const text of ['Verify: GitHub', 'Whole run owed: TUI02S13d', 'It says "Whole run owed: TUI02S13c", which is wrong']) {
    t.write(file('.review'), `Read it all.\n${text}\n`);
    refuses(gate(), /no run at all/);
  }
});

test('owed: only for the step named in the script, never for the step that holds the run', () => {
  const other = repo();
  githubBuild(other);
  other.review('Whole run owed: TUI02S13c');
  refuses(other.gate(), /no run at all/);
  const { t, next, file, gate } = sharing();
  const mine = next();
  t.write(file('.review', 'TUI02S13c'), 'Whole run owed: TUI02S13c\n');
  refuses(gate('TUI02S13c'), /no run at all/);
  t.ci(41, mine);
  passes(gate('TUI02S13c'));
});

test('owed: refused when the later step does not stand on this one, does not ask, or is over', () => {
  refuses(sharing({ depends: [] }).gate(), /does not stand on TUI02S13b/);
  passes(sharing({ checks: [`${ASKS} 'Repaired:' 'Left open:'`] }).gate());
  for (const check of [ASKS.replace('report', 'lines'), `${ASKS} || true`, `${ASKS}d`, { cmd: ASKS, needs_env: ['NOT_SET'] }]) {
    refuses(sharing({ checks: [check] }).gate(), /does not ask for a whole run/);
  }
  for (const status of ['done', 'skipped', 'blocked']) refuses(sharing({ status }).gate(), new RegExp(`is ${status}`));
});

test('owed: open changes and a red on this code are not passed over', () => {
  const { t, gate, sha, file } = sharing();
  t.ci(31, sha, { conclusion: 'cancelled', jobs: { static: 'failure', verify: 'failure', e2e: 'failure', 'tests (1)': 'cancelled' } });
  refuses(gate(), /Red before green: 31 static:/);
  t.add(file('.review'), 'Red before green: 31 static: a cause\n');
  passes(gate());
  t.ci(32, sha, { conclusion: 'failure', jobs: { static: 'failure' } });
  t.add(file('.review'), 'Red before green: 32 static: a cause\n');
  refuses(gate(), /run 32 on this code ended failure/);
  t.ci(33, sha);
  passes(gate());
  t.write('packages/a/index.ts', 'export const a = 4;\n');
  refuses(gate(), /not committed/);
});

test('owed: the later step asks for a red or an open run that came after the gate, and for the review', () => {
  const { t, sha, next, file, gate } = sharing();
  t.ci(51, next());
  passes(gate('TUI02S13c'));
  t.ci(52, sha, { conclusion: 'failure', jobs: { 'tests (1)': 'failure' } });
  refuses(gate('TUI02S13c'), /Red before green: 52 tests \(1\):/);
  t.write(file('.review', 'TUI02S13c'), 'Red before green: 52 tests (1): a cause\n');
  passes(gate('TUI02S13c'));
  t.ci(53, sha, { conclusion: null });
  t.open(53);
  refuses(gate('TUI02S13c'), /is not over \(53\)/);
  for (const how of [{ review: 'dropped' }, { status: 'todo' }]) {
    const other = sharing();
    other.t.ci(61, other.next(how));
    refuses(other.gate('TUI02S13c'), /no independent review/);
  }
});

test('owed: `github` says it before a try is spent, and the acceptance asks for both reviews and the same reds', () => {
  const { t, sha, next, file } = sharing();
  const mine = next({ review: 'dropped' });
  t.ci(71, mine);
  refuses(t.run(['github', 'TUI02S13c']), /TUI02S13b is done with review dropped/);
  const both = (one, other) => t.write('autobuild/state.json', JSON.stringify({
    current: { id: 'TUI02S13d', phase: 'build' },
    steps: { TUI02S13b: { status: 'done', review: one }, TUI02S13c: { status: 'done', review: other } },
  }));
  t.write('autobuild/plan.json', JSON.stringify({ branch: BRANCH, steps: [
    { id: 'TUI02S13b', review: {} }, { id: 'TUI02S13c', depends_on: ['TUI02S13b'], checks: [ASKS], review: {} },
    { id: 'TUI02S13d', depends_on: ['TUI02S13c'], review: {} },
  ] }));
  t.write(file('', 'TUI02S13d'), 'STATUS: DONE\nVerify: GitHub\n');
  for (const how of [['dropped', 'applied'], ['applied', 'dropped']]) {
    both(...how);
    refuses(t.run(['report', 'TUI02S13d']), /no independent review/);
    refuses(t.run(['github', 'TUI02S13d']), /no independent review/);
  }
  both('applied', 'applied');
  passes(t.run(['report', 'TUI02S13d']));
  passes(t.run(['github', 'TUI02S13d']));
  t.ci(72, sha, { conclusion: 'failure', jobs: { static: 'failure' } });
  refuses(t.run(['report', 'TUI02S13d']), /Red before green: 72 static:/);
});

test('owed: a local run of this code that ended red is refused, told or not', () => {
  const { t, sha, file, gate } = sharing();
  const mark = `commit ${sha}, outside autobuild/ clean`;
  t.write('.tmp/TUI02S13b-verify.log', `${RUN} start: ${mark}\n Test Files  1 failed (12)\n\n${RUN} end: ${mark}\nexit 1 in 1 s\n`);
  t.add(file('.review'), 'Red before green: local 1: a cause\n');
  refuses(gate(), /newest local run .* did not end green/);
});
