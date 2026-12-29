// The commands of track TAB4 that no package script covers (after tab2-checks.mjs and tab3-checks.mjs).
//   node autobuild/steps/tab4-checks.mjs <command> …
// For the track session (TAB4-session.md):
//   condition TAB2|TAB3 [<commit>]  may that head be merged? Yes when it is in origin/main, or when every step of its plan but
//       acceptance and documents is done, each planned review was made (a dropped one by a later step whose review names it),
//       and what a later review asked for is repaired and reviewed (`repaired` below). Default: the head of its branch.
//   opus <step>                     a sonnet step that failed: its next attempt runs on opus at high
//   fable on|skip|off [<usage %>|unreadable]   the model of the required review (plan.json, notes.review_f)
//   one-merge                       TAB3 holds TAB2: takes TAB4M2 out of the plan and puts TAB4M3 in its place
//   digest                          the id of the code the required review read, as it lies here now
// For a builder:
//   measure <step> <name> …         runs the measures one after the other and records how each ended (MEASURES below)
//   verify-run <step>               by tab4-verify.sh only
// For the gates:
//   needs TAB2|TAB3 …               the track is merged here: its files, its head in docs/DECISIONS.md, the condition
//   report <step> '<Line:>' …       the report of the step has a line that starts with each text
//   tests [--told <home>,…] [--attacks <n>,<n>t,…] [--count <min>:<file>] <test> …   ONE run of all these tests: every one
//       passed, none of TAB4's own is skipped or todo; each story `<home> PS<nn>: …` that home has, each `TAB4 attack <n>: …`
//       (`<n>t`: `TAB4 attack <n> (tenant): …`) has a passed case, and the file has at least <min>
//   browser <most seconds> <spec>   the browser tests of one spec file: all passed, none skipped, together within the seconds
//   names <file> <text> …           the file holds each text
//   verified <step>                 one full `pnpm verify` (tab4-verify.sh) ended with exit 0, the report has its line, and in
//                                   the build phase the code is the code that run saw
//   readings <step> <name> …        `measure` ended with exit 0 for each, on exactly this code
//   review-f                        the required review was made as planned
//   same-as-reviewed                the code it read is unchanged since, or the difference was read too
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
process.chdir(root);

const STORIES = Array.from({ length: 22 }, (_, i) => `PS${String(i + 1).padStart(2, '0')}`);
/** The stories a home does not have (stories/home.ts, `not`): a tenant's proposal never waits and is asked once a week. */
const NOT_IN = {
  platform: ['PS21', 'PS22'],
  tenant: ['PS04', 'PS12', 'PS19', 'PS20'],
};
NOT_IN['memory platform'] = NOT_IN.platform;
NOT_IN['memory tenant'] = NOT_IN.tenant;
/** The test files of this track: here nothing may be skipped. Others have skips of their own. */
const OURS =
  /\/experiments\/propose\/|\/experiment-proposals|\/experiments-propose|\/experiments\/(result-text|results)\.test/;
const FABLE_CEILING = 70;
// Against a run that hangs, not a target: full runs on these containers took 2,200 to 3,350 s on 25 December 2026,
// and 5,148 to 5,265 s on 29 December with the tests of main; a run of TAB4M2 that was still passing was cut off at 5,400 s.
const VERIFY_LIMIT_S = 10_800;
/** The process and everything it started, also what sits in a process group of its own (pnpm test does). */
const familyOf = (root) => {
  const rows = (spawnSync('ps', ['-eo', 'pid=,ppid='], { encoding: 'utf8' }).stdout ?? '')
    .split('\n').map((line) => line.trim().split(/\s+/).map(Number));
  const family = [root];
  for (const parent of family) for (const [pid, ppid] of rows) if (ppid === parent) family.push(pid);
  return family;
};
const kpiRun = (...args) => ['node', 'tools/kpi/experiments.mjs', '--only', 'KTB11', ...args, '--gate'];
const MEASURES = {
  KTB11: kpiRun(),
  'KTB11-kills': kpiRun('--part', 'kills'),
  faults: ['node', 'tools/kpi/experiment-proposals.mjs', '--fault', 'all'],
  K1: ['pnpm', 'kpi:k1', '--gate'],
  K2: ['pnpm', 'kpi:k2', '--gate'],
  eval: ['pnpm', 'ai:eval', '--task', 'experiments.propose'],
};
const TRACKS = {
  TAB2: {
    branch: 'origin/claude/final-build-tab2-e',
    files: [
      ['packages/server-admin/src/experiments/report.ts', 'export async function reportOf'],
      ['packages/server-admin/src/experiments/baseline.ts', 'export async function baselineOf'],
      ['packages/server/src/experiments/start-forecast.ts', 'export async function draftForecast'],
      ['packages/server/src/experiments/tenant-report.ts', 'tenantReportOf'],
      ['packages/server/src/experiments/tenant-baseline.ts', 'tenantBaselineOf'],
      ['packages/db/migrations/platform/4310_experiment_totals.sql', ''],
    ],
    // The review of c043bd9f1 (autobuild/reports/TAB2-merge-main.review.md there) ended "Changes needed": the baseline of
    // revenue loses everybody who never paid. A head without a later change of these files holds that fault.
    repaired: { since: 'c043bd9f1', files: ['packages/server-admin/src/experiments/baseline.ts'] },
  },
  TAB3: {
    branch: 'origin/claude/final-build-tab3-e-f-a',
    files: [
      ['packages/server/src/experiments/policy.ts', 'export async function policyOf'],
      ['packages/server/src/experiments/gates.ts', 'export async function useRefusal'],
      ['packages/server-admin/src/experiments/store.ts', 'export async function forecastAhead'],
      ['packages/server-admin/src/experiments/policy.ts', 'export async function saveLimits'],
      ['packages/server-admin/src/experiments/alerts.ts', 'experiment_waits'],
      ['packages/server-admin/src/procedures/experiments.ts', 'amounts'],
    ],
    gone: [['packages/server/src/experiments/gates.ts', 'passGatesForTests']],
  },
};

function fail(message) {
  console.error(`tab4-checks: ${message}`);
  process.exit(1);
}
const run = (args, env) =>
  spawnSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, ...env } });
const git = (args, env) => {
  const r = run(args, env);
  if (r.status !== 0) fail(`git ${args.join(' ')}: ${r.stderr.trim()}`);
  return r.stdout.trim();
};
const isAncestor = (a, b) => run(['merge-base', '--is-ancestor', a, b]).status === 0;
const oid = (ref) => {
  const r = run(['rev-parse', '-q', '--verify', `${ref}^{commit}`]);
  return r.status === 0 ? r.stdout.trim() : null;
};
const text = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
const json = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);
const jsonAt = (commit, file) => {
  const r = run(['show', `${commit}:${file}`]);
  return r.status === 0 ? JSON.parse(r.stdout) : null;
};
const trackOf = (id) => (Object.hasOwn(TRACKS, id) ? TRACKS[id] : fail(`no such track: ${id}`));

const at = (commit, file) => run(['show', `${commit}:${file}`]).stdout ?? '';
/** The review reports of a track at a commit, also after its run was archived: [file, text]. */
const reviewsAt = (id, commit) =>
  git(['ls-tree', '-r', '--name-only', commit, '--', 'autobuild/reports', `autobuild/archive/${id}`])
    .split('\n')
    .filter((f) => new RegExp(`/${id}[^/]*\\.review\\.md$`).test(f))
    .map((f) => [f, at(commit, f)]);
/** Whether the last word of a review is "Changes needed". */
function asksForChanges(review) {
  const last = (re) => Math.max(-1, ...[...review.matchAll(re)].map((m) => m.index));
  const no = last(/(?<!no )(?<!no further )\bchanges needed\b/gi);
  return no >= 0 && no > last(/\b(approved?|accepted|repaired and right|no (further )?changes (are )?needed|may be merged)\b/gi);
}
/** Why the repair that a review asked for does not stand at `commit`, or null. */
function notRepaired(id, commit) {
  const { repaired } = trackOf(id);
  if (!repaired) return null;
  const since = oid(repaired.since);
  if (!since) return `${repaired.since} is not in this checkout: git fetch origin (a shallow clone: --unshallow)`;
  const repair = git(['rev-list', '--no-merges', '-1', `${since}..${commit}`, '--', ...repaired.files]);
  if (!repair) return `what the review of ${repaired.since} asked for is not repaired: no later change of ${repaired.files.join(', ')}`;
  const naming = reviewsAt(id, commit).filter(([, t]) => t.includes(repair.slice(0, 7)));
  if (naming.length === 0) return `the repair ${repair.slice(0, 9)} has no review: no ${id}*.review.md names that commit`;
  const open = naming.find(([, t]) => asksForChanges(t));
  return open ? `${open[0]}, the review of the repair ${repair.slice(0, 9)}, ends with "Changes needed"` : null;
}
/** Why the head `commit` of a track may not be merged yet, or null. */
function notYet(id, commit) {
  const fault = notRepaired(id, commit);
  if (fault) return fault;
  if (oid('origin/main') && isAncestor(commit, 'origin/main')) return null;
  const plan = jsonAt(commit, 'autobuild/plan.json');
  const state = jsonAt(commit, 'autobuild/state.json');
  if (!plan?.steps?.[0]?.id?.startsWith(id) || !state) return `the head ${commit} holds no run of ${id}`;
  for (const { id: step, kind, review } of plan.steps) {
    if (kind === 'accept' || kind === 'docs') continue;
    const x = state.steps?.[step];
    if (x?.status !== 'done') return `${step} is ${x?.status ?? 'todo'}`;
    if (!review || x.review === 'applied') continue;
    // A review whose three tries failed is made up for by a later step whose own review names this one.
    const by = plan.steps
      .slice(plan.steps.findIndex((p) => p.id === step) + 1)
      .find((p) => state.steps?.[p.id]?.review === 'applied' && at(commit, `autobuild/reports/${p.id}.review.md`).includes(step));
    if (x.review !== 'dropped' || !by) return `the review of ${step} was not made (${x.review})`;
    console.log(`tab4-checks: the dropped review of ${step} was made by ${by.id}: name it under "Condition:"`);
  }
  return null;
}

/** Why track `id` is not merged here, or null. */
function notHere(id) {
  const { files, gone = [] } = trackOf(id);
  for (const [file, has] of files) {
    if (!existsSync(file) || !text(file).includes(has)) return `no ${file}${has && ` with "${has}"`}`;
  }
  for (const [file, has] of gone) if (text(file).includes(has)) return `${file} still has "${has}"`;
  const line = `- TAB4 merge: ${id} at `;
  const head = [...text('docs/DECISIONS.md').matchAll(new RegExp(`^${line}([0-9a-f]{40})\\b`, 'gm'))].at(-1)?.[1];
  if (!head) return `docs/DECISIONS.md has no line "${line}<40 digits> …" (TAB4-session.md, merge point)`;
  if (!isAncestor(head, 'HEAD')) return `${head} is not merged here`;
  return notYet(id, head);
}

function runTests(files) {
  mkdirSync('.tmp/tab4', { recursive: true });
  const out = `.tmp/tab4/tests-${process.pid}.json`;
  const r = spawnSync(
    'pnpm',
    ['test', ...files, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`],
    { encoding: 'utf8', maxBuffer: 1 << 28 },
  );
  if (!existsSync(out)) fail(`the tests wrote no report:\n${(r.stdout + r.stderr).slice(-3000)}`);
  const cases = JSON.parse(readFileSync(out, 'utf8')).testResults.flatMap((f) =>
    f.assertionResults.map((c) => ({ ...c, file: f.name })),
  );
  rmSync(out, { force: true });
  if (r.status !== 0) {
    const bad = cases.filter((c) => c.status === 'failed').map((c) => `  ${c.fullName}`);
    fail(`the tests failed:\n${bad.join('\n') || (r.stdout + r.stderr).slice(-3000)}`);
  }
  const left = cases.filter((c) => c.status !== 'passed' && OURS.test(c.file)).map((c) => `  ${c.fullName}`);
  if (left.length > 0) fail(`tests of this track that did not run:\n${left.join('\n')}`);
  return cases.filter((c) => c.status === 'passed');
}

/** The id of the code as it lies in the working tree, new and deleted files included; no documents, no build files. */
function codeTree() {
  mkdirSync('.tmp/tab4', { recursive: true });
  const index = join(root, '.tmp', 'tab4', `index-${process.pid}`);
  const env = { GIT_INDEX_FILE: index };
  git(['read-tree', 'HEAD'], env);
  git(['add', '-A', '--', ':(top)', ':(top,exclude)autobuild', ':(top,exclude)docs'], env);
  git(['rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', 'autobuild', 'docs'], env);
  const tree = git(['write-tree'], env);
  rmSync(index, { force: true });
  return tree;
}

const planOf = () => json('autobuild/plan.json') ?? fail('no autobuild/plan.json');
const current = () => json('autobuild/state.json')?.current ?? null;
const reviewF = () => planOf().notes.review_f;
/** The id of the files the required review read, in the working tree or at a commit. */
const digestOf = (tree) =>
  createHash('sha256').update(git(['ls-tree', '-r', tree, '--', ...reviewF().paths])).digest('hex');

const GUARD = 'autobuild/logs/guard.json';
/** The working tree as ab.mjs hashes it (treeHash), to tell whether an agent did anything. */
function workTree() {
  const index = join(root, 'autobuild', 'logs', 'tab4.index');
  rmSync(index, { force: true });
  const env = { GIT_INDEX_FILE: index };
  git(['read-tree', 'HEAD'], env);
  git(['add', '-A', '--', ':(top)', ':(top,exclude)autobuild/state.json'], env);
  const tree = git(['write-tree'], env);
  rmSync(index, { force: true });
  return tree;
}
/**
 * Changes autobuild/plan.json between two actions of a paused run. `idle`: also while an action is issued whose
 * agent never did anything (a call refused for usage); then ab.mjs is told that the new plan is no agent's work.
 */
function editPlan(allowed, change, idle = false) {
  const s = json('autobuild/state.json');
  const c = s?.current;
  if (s?.status !== 'paused') fail('only while the run is paused: node autobuild/ab.mjs pause "<why>"');
  const guard = c?.issued ? json(GUARD) : null;
  if (c?.issued && !(idle && guard?.tree === workTree())) {
    fail(`an action of ${c.id} is issued and its agent may have worked: let it finish and run its gate first`);
  }
  const why = allowed(c, s);
  if (why) fail(why);
  const plan = planOf();
  change(plan);
  writeFileSync('autobuild/plan.json', `${JSON.stringify(plan, null, 1)}\n`);
  const r = spawnSync('node', ['autobuild/ab.mjs', 'validate'], { encoding: 'utf8' });
  if (JSON.parse(r.stdout).result !== 'valid') fail(`the plan is not valid now:\n${r.stdout}`);
  if (guard) {
    guard.files['autobuild/plan.json'] = createHash('sha256').update(text('autobuild/plan.json')).digest('hex');
    guard.tree = workTree();
    writeFileSync(GUARD, `${JSON.stringify(guard, null, 2)}\n`);
  }
  console.log('autobuild/plan.json changed. Now commit it, then node autobuild/ab.mjs resume');
}

const [command, ...args] = process.argv.slice(2);
if (
  ['report', 'verify-run', 'verified', 'measure', 'readings', 'opus'].includes(command) &&
  !/^TAB4[SM][0-9]{1,2}[a-z]?$/.test(args[0] ?? '')
) {
  fail(`${command} is asked for a step of TAB4, not for "${args[0] ?? ''}"`);
}
if (command === 'condition') {
  const [id, ref] = args;
  const commit = oid(ref ?? trackOf(id).branch) ?? fail(`no commit ${ref ?? trackOf(id).branch}`);
  const why = notYet(id, commit);
  if (why) fail(`${id} at ${commit} may not be merged yet: ${why}`);
  console.log(`tab4-checks: ${id} may be merged at ${commit}`);
} else if (command === 'needs') {
  for (const id of args) {
    const why = notHere(id);
    if (why) fail(`${id} is not merged: ${why}`);
  }
  if (args.length === 0) fail('usage: needs TAB2|TAB3 …');
  console.log(`tab4-checks: ${args.join(' and ')} merged`);
} else if (command === 'report') {
  const [step, ...lines] = args;
  const have = text(`autobuild/reports/${step}.md`).split('\n');
  const missing = lines.filter((l) => !have.some((t) => t.startsWith(l)));
  if (missing.length > 0) fail(`autobuild/reports/${step}.md lacks: ${missing.join(' | ')}`);
  console.log(`tab4-checks: ${lines.length} report lines found`);
} else if (command === 'tests') {
  const files = [];
  const want = { told: [], attacks: [], count: [] };
  while (args.length > 0) {
    const a = args.shift();
    if (!a.startsWith('--')) files.push(a);
    else if (!Object.hasOwn(want, a.slice(2))) fail(`tests: unknown option ${a}`);
    else want[a.slice(2)].push(...(args.shift() ?? '').split(',').filter(Boolean));
  }
  if (files.length === 0) fail('usage: tests [--told …] [--attacks …] [--count …] <test> …');
  const badHome = want.told.find((h) => !Object.hasOwn(NOT_IN, h));
  if (badHome) fail(`no such home: ${badHome}`);
  const badAttack = want.attacks.find((a) => !/^([1-9]|1[0-9]|20)t?$/.test(a));
  if (badAttack) fail(`no such attack: ${badAttack}`);
  const cases = runTests(files);
  const missing = [
    ...want.told.flatMap((home) =>
      STORIES.filter((id) => !NOT_IN[home].includes(id))
        // The title begins with the home, so `platform` does not take a case of `memory platform`.
        .filter((id) => !cases.some((c) => c.title.startsWith(`${home} ${id}: `)))
        .map((id) => `story "${home} ${id}: …"`),
    ),
    ...want.attacks
      .map((a) => (a.endsWith('t') ? `TAB4 attack ${a.slice(0, -1)} (tenant): ` : `TAB4 attack ${a}: `))
      .filter((begin) => !cases.some((c) => c.title.startsWith(begin)))
      .map((begin) => `case "${begin}…"`),
    ...want.count.flatMap((entry) => {
      const [min, file] = entry.split(':');
      const n = cases.filter((c) => c.file.endsWith(file)).length;
      return Number(min) > 0 && file && n >= Number(min) ? [] : [`${min} tests in ${file}: ${n} passed`];
    }),
  ];
  if (missing.length > 0) fail(`missing among ${cases.length} passed tests:\n  ${missing.join('\n  ')}`);
  console.log(`tab4-checks: ${cases.length} tests passed, with every story, attack and count asked for`);
} else if (command === 'browser') {
  const [most, spec] = args;
  if (!(Number(most) > 0) || !existsSync(spec ?? '')) fail('usage: browser <most seconds> <spec file>');
  mkdirSync('.tmp/tab4', { recursive: true });
  const out = join(root, '.tmp', 'tab4', 'browser.json');
  rmSync(out, { force: true });
  const env = { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: out };
  const r = spawnSync('pnpm', ['test:e2e', spec, '--reporter=line,json'], { encoding: 'utf8', maxBuffer: 1 << 28, env });
  const stats = json(out)?.stats;
  if (r.status !== 0 || !stats) fail(`the browser tests failed:\n${(r.stdout + r.stderr).slice(-3000)}`);
  if (!(stats.expected > 0) || stats.skipped + stats.unexpected + stats.flaky > 0) fail(`not every test passed: ${JSON.stringify(stats)}`);
  const all = (suite) => [...(suite.specs ?? []).flatMap((x) => x.tests), ...(suite.suites ?? []).flatMap(all)];
  const ms = json(out).suites.flatMap(all).flatMap((t) => t.results).reduce((sum, x) => sum + x.duration, 0);
  if (ms / 1000 > Number(most)) fail(`the browser tests of ${spec} take ${Math.round(ms / 1000)} s, at most ${most}`);
  console.log(`tab4-checks: ${stats.expected} browser tests passed in ${Math.round(ms / 1000)} s`);
} else if (command === 'names') {
  const [file, ...words] = args;
  const have = text(file);
  const missing = words.filter((w) => !have.includes(w));
  if (words.length === 0 || missing.length > 0) fail(`${file} lacks: ${missing.join(' | ') || 'nothing asked'}`);
  console.log(`tab4-checks: ${file} has ${words.length} texts`);
} else if (command === 'verify-run') {
  const [step] = args;
  const log = `.tmp/tab4/verify-${step}.log`;
  const record = `autobuild/reports/${step}.verify.json`;
  mkdirSync('.tmp/tab4', { recursive: true });
  rmSync(record, { force: true });
  rmSync('.tmp/verify/vitest.json', { force: true });
  spawnSync('pg_ctlcluster', ['16', 'main', 'start']);
  // A bloated test database makes a verify slow: one over 1 GB is compacted first.
  const sql = "select datname from pg_database where datname like 'erp_test%' and pg_database_size(datname) > 1e9";
  const big = spawnSync('runuser', ['-u', 'postgres', '--', 'psql', '-X', '-Atc', sql], { encoding: 'utf8' });
  for (const db of (big.stdout ?? '').split('\n').filter(Boolean)) {
    spawnSync('runuser', ['-u', 'postgres', '--', 'vacuumdb', '--full', '--analyze', '-d', db]);
  }
  const tree = codeTree();
  const started = new Date();
    const child = spawn('sh', ['-c', `pnpm verify > ${log} 2>&1`], { detached: true, stdio: 'ignore' });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    for (const pid of familyOf(child.pid)) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // It ended in this moment.
      }
    }
  }, VERIFY_LIMIT_S * 1000);
  const code = await new Promise((done) => {
    child.on('error', () => done(127));
    child.on('close', (c) => done(c ?? 1));
  });
  clearTimeout(timer);
  const exit = timedOut ? 124 : code;
  const seconds = Math.round((Date.now() - started.getTime()) / 1000);
  const testFiles = json('.tmp/verify/vitest.json')?.testResults?.length ?? 0;
  const entry = { step, started: started.toISOString(), seconds, exit, testFiles, tree, treeAfter: codeTree() };
  mkdirSync('autobuild/reports', { recursive: true });
  writeFileSync(record, `${JSON.stringify(entry, null, 1)}\n`);
  writeFileSync(log, `${text(log).trimEnd()}\nVERIFY-END exit ${exit} in ${seconds} s\n`);
} else if (command === 'verified') {
  const [step] = args;
  const file = `autobuild/reports/${step}.verify.json`;
  const r = json(file) ?? fail(`${file} is missing: bash autobuild/steps/tab4-verify.sh start ${step}`);
  if (r.step !== step || r.exit !== 0) fail(`${file}: exit ${r.exit}`);
  if (!(r.testFiles > 1000)) fail(`${file}: ${r.testFiles} test files, so it was no full run`);
  if (r.treeAfter !== r.tree) fail('code changed while the full verify ran: run it again');
  const line = /^Verify: exit 0 in ([0-9]+) s/m.exec(text(`autobuild/reports/${step}.md`));
  if (Number(line?.[1]) !== r.seconds) fail(`the report lacks "Verify: exit 0 in ${r.seconds} s"`);
  const now = codeTree();
  if (now === r.tree) console.log('tab4-checks: the full verify saw exactly this code');
  else {
    const changed = git(['diff-tree', '-r', '--name-only', r.tree, now]);
    const c = json('autobuild/state.json')?.current;
    if (!(c?.id === step && c.phase === 'review')) fail(`code changed after the full verify, run it again:\n${changed}`);
    console.log(`tab4-checks: changed by the review, covered by the next full run:\n${changed}`);
  }
} else if (command === 'measure') {
  const [step, ...ids] = args;
  const unknown = ids.find((id) => !Object.hasOwn(MEASURES, id));
  if (ids.length === 0 || unknown) fail(`usage: measure <step> ${Object.keys(MEASURES).join('|')} …`);
  const file = `autobuild/reports/${step}.readings.json`;
  mkdirSync('autobuild/reports', { recursive: true });
  spawnSync('pg_ctlcluster', ['16', 'main', 'start']);
  let red = 0;
  for (const id of ids) {
    const [program, ...rest] = MEASURES[id];
    const tree = codeTree();
    const started = Date.now();
    const env = { ...process.env, KTB_STEP: step };
    const r = spawnSync(program, rest, { stdio: 'inherit', env, timeout: 900_000 });
    const entry = {
      command: MEASURES[id].join(' '),
      exit: r.status ?? 124,
      seconds: Math.round((Date.now() - started) / 1000),
      at: new Date().toISOString(),
      tree,
      reading: json('autobuild/kpi.json')?.[id] ?? null,
    };
    writeFileSync(file, `${JSON.stringify({ ...json(file), [id]: entry }, null, 1)}\n`);
    console.log(`tab4-checks: ${id} exit ${entry.exit} in ${entry.seconds} s`);
    if (entry.exit !== 0) red += 1;
  }
  process.exit(red > 0 ? 1 : 0);
} else if (command === 'readings') {
  const [step, ...ids] = args;
  const found = json(`autobuild/reports/${step}.readings.json`) ?? {};
  const report = text(`autobuild/reports/${step}.md`).split('\n');
  const now = codeTree();
  for (const id of ids) {
    const r = found[id];
    if (!r) fail(`no reading of ${id}: tab4-checks.mjs measure ${step} ${id}`);
    if (r.exit !== 0) fail(`${id} ended with exit ${r.exit}`);
    if (r.command !== MEASURES[id]?.join(' ')) fail(`${id} was read with another command: ${r.command}`);
    if (r.tree !== now) fail(`the code changed after ${id} was read: measure it again`);
    if (r.reading && r.reading.pass !== true) fail(`${id} was recorded as missed in autobuild/kpi.json`);
    if (id.startsWith('K') && !r.reading) fail(`${id} left no reading in autobuild/kpi.json`);
    if (!report.some((l) => l.startsWith(`${id}: `))) fail(`the report lacks the line "${id}: <value>, <seconds> s"`);
  }
  if (ids.length === 0) fail('usage: readings <step> <name> …');
  console.log(`tab4-checks: ${ids.join(', ')} were read on exactly this code and passed`);
} else if (command === 'review-f') {
  const { step, usage } = reviewF();
  const x = json('autobuild/state.json')?.steps?.[step];
  const c = current();
  if (c?.id === step ? c.phase !== 'review' : x?.status !== 'done') {
    if (c?.id !== step) fail(`${step} is not done, so its required review was not made`);
    console.log(`tab4-checks: the review of ${step} is not due yet`);
  } else {
    if (c?.id !== step && x.review !== 'applied') fail(`the required review of ${step} was not made (${x.review})`);
    const report = text(`autobuild/reports/${step}.review.md`);
    const model = /^Model: (fable|opus)\b/m.exec(report)?.[1] ?? fail(`the review report of ${step} lacks "Model: fable" or "Model: opus"`);
    for (const line of ['Own fault:', 'Tenant words:', 'Price or offer:', 'Gate:', 'Merged by hand:']) {
      if (!new RegExp(`^${line} .{20,}`, 'm').test(report)) fail(`the review report lacks "${line} <answer>"`);
    }
    const planned = planOf().steps.find((p) => p.id === step).review.model;
    if (c?.id === step && model !== planned) fail(`the report says ${model}, the plan ran the review on ${planned}`);
    if (model === 'opus') {
      if (usage !== 'unreadable' && !(Number(usage) >= FABLE_CEILING)) {
        fail(`the review ran on opus without a recorded reading of ${FABLE_CEILING} % or more: fable skip <usage %>|unreadable`);
      }
      if (!text('autobuild/FABLE_OWED.md').includes(step)) fail(`autobuild/FABLE_OWED.md has no line for ${step}`);
    }
    console.log(`tab4-checks: the review of ${step} ran on ${model}`);
  }
} else if (command === 'digest') {
  console.log(digestOf(codeTree()));
} else if (command === 'same-as-reviewed') {
  const { step } = reviewF();
  const commit = git(['log', '-1', '--format=%H', '-E', `--grep=^${step}: review$`]) || fail(`no commit "${step}: review"`);
  const now = codeTree();
  if (digestOf(now) === digestOf(commit)) console.log(`tab4-checks: the code is the code that the review of ${step} left`);
  else {
    const more = text(`autobuild/reports/${step}-since.review.md`);
    const isRead = more.includes(`Read up to: ${digestOf(now)}`) && /^Model: (fable|opus)\b/m.test(more);
    if (!isRead) {
      const changed = git(['diff-tree', '-r', '--name-only', `${commit}^{tree}`, now, '--', ...reviewF().paths]);
      fail(`code changed after the required review of ${step} (TAB4-session.md, point 6):\n${changed}`);
    }
    if (/^Model: opus\b/m.test(more) && !text('autobuild/FABLE_OWED.md').includes(`${step}-since`)) {
      fail(`autobuild/FABLE_OWED.md has no line for ${step}-since`);
    }
    console.log(`tab4-checks: what changed after the review of ${step} was read too`);
  }
} else if (command === 'opus') {
  const [id] = args;
  editPlan(
    (c) => (c?.id === id && c.phase === 'build' && c.attempt > 1 ? '' : `${id} has no failed attempt`),
    (plan) => Object.assign(plan.steps.find((x) => x.id === id), { model: 'opus', effort: 'high' }),
  );
} else if (command === 'one-merge') {
  editPlan(
    (c) => (c ? `${c.id} is in progress` : ''),
    (plan) => {
      const { steps } = plan;
      const find = (id) => steps.find((x) => x.id === id) ?? fail(`no step ${id}`);
      const m2 = find('TAB4M2');
      const m3 = find('TAB4M3');
      steps.splice(steps.indexOf(m3), 1);
      steps.splice(steps.indexOf(m2), 1, { ...m3, milestone: m2.milestone, depends_on: m2.depends_on, covers: [...new Set([...m2.covers, ...m3.covers])] });
      for (const x of steps) x.depends_on = [...new Set(x.depends_on.map((d) => (d === 'TAB4M2' ? 'TAB4M3' : d)))];
      find('TAB4S04a').depends_on = ['TAB4M3', 'TAB4S03c'];
    },
  );
} else if (command === 'fable') {
  const [way, usage] = args;
  const isReading = /^[0-9]{1,3}(\.[0-9]+)?$/.test(usage ?? '');
  if (!['on', 'skip', 'off'].includes(way)) fail('usage: fable on|skip|off [<usage %>|unreadable]');
  if (way === 'on' && !(isReading && Number(usage) < FABLE_CEILING)) fail(`fable on needs a reading under ${FABLE_CEILING}`);
  if (way === 'skip' && usage !== 'unreadable' && !(isReading && Number(usage) >= FABLE_CEILING)) {
    fail(`fable skip needs a reading of ${FABLE_CEILING} or more, or "unreadable"`);
  }
  const { step } = reviewF();
  editPlan(
    (c, s) =>
      (c?.id === step && c.phase === 'review') || (way === 'off' && s.steps?.[step]?.status === 'done' && !c)
        ? ''
        : `only when the review of ${step} is the next action${way === 'off' ? ', or is done and no other step has begun' : ''}`,
    (plan) => {
      plan.models = ['haiku', 'sonnet', 'opus', ...(way === 'on' ? ['fable'] : [])];
      plan.steps.find((x) => x.id === step).review.model = way === 'on' ? 'fable' : 'opus';
      if (way !== 'off') plan.notes.review_f.usage = usage === 'unreadable' ? usage : Number(usage);
    },
    way !== 'on',
  );
} else {
  fail('commands: condition, opus, fable, one-merge, digest, measure, needs, report, tests, browser, names, verified, readings, review-f, same-as-reviewed');
}
