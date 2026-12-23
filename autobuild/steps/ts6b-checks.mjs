// Checks of track TS6B, written by the planning agent. Builders never edit files under autobuild/
// (autobuild/RULES.md, builder rule 11), so these checks are fixed for the whole run. Each
// subcommand exits 1 with one line per problem, or 0 with one short line.
//
//   node autobuild/steps/ts6b-checks.mjs ready            track TS6A is merged into this branch
//   node autobuild/steps/ts6b-checks.mjs gate <step> <file>[:<min>]...
//                                                         `report`, then `tests` beside `static`
//   node autobuild/steps/ts6b-checks.mjs report <step>    the report line of a full `pnpm verify`
//   node autobuild/steps/ts6b-checks.mjs tests <file>[:<min>]...
//                                                         the files exist, ran, passed, skipped nothing
//   node autobuild/steps/ts6b-checks.mjs static           typecheck, lint and check, in turn
//   node autobuild/steps/ts6b-checks.mjs split <path>...  the test files of these folders on three databases
//   node autobuild/steps/ts6b-checks.mjs ci               the CI job runs both commands; its fixtures exist
//   node autobuild/steps/ts6b-checks.mjs hourly           the hourly job of the generated tables opens sealed databases
//   node autobuild/steps/ts6b-checks.mjs frozen           tools/checks/frozen.mjs --reviewed on a full history (T11F's one review that is not here is read in its commit)
//   node autobuild/steps/ts6b-checks.mjs findings <step>  every finding of the security review is answered
//   node autobuild/steps/ts6b-checks.mjs fullrun <step>   the record of the builder's full pnpm verify
//   node autobuild/steps/ts6b-checks.mjs suites           the acceptance suites, their records, the time caps
//   node autobuild/steps/ts6b-checks.mjs docs             the added lines of Q30.32
//   node autobuild/steps/ts6b-checks.mjs early            answers ok (named only by the two finished steps)
// `tests` runs with ERP_SLOW_TESTS=1, so that a named *.slow.test.ts file really runs.
//
// What belongs to this track. Another track's branch can be merged here before it is in main (T11F
// today; TS6A was, until main b97228fce brought it), so "changed since main" is not "changed by
// this track", and it changes its meaning the day such a track lands. Therefore:
//   - the files of a step are those of its own commits, never those of a merge (`changedBy`);
//   - the lines other tracks wrote are read from the heads that were merged in, wherever they are
//     now (`foreignHeads`): the answer is the same before and after they land in main.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { lanesFor, stopTree } from '../../tools/verify-run.mjs';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, ...rest] = process.argv.slice(2);
const at = (file) => join(root, file);
const text = (file) => (existsSync(at(file)) ? readFileSync(at(file), 'utf8') : null);
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const linesOf = (out) => out.split('\n').filter(Boolean);

/** Merges are read from the history, and a new container may hold a shallow one. */
function fullHistory() {
  if (git('rev-parse', '--is-shallow-repository').trim() === 'true') git('fetch', '--unshallow', '-q', 'origin');
}

/** The environment of a command: nothing is created at a real host, whatever this one holds. */
function safeEnv(more = {}) {
  const env = { ...process.env, ...more };
  delete env.NEON_API_KEY;
  delete env.ERP_LIVE;
  return env;
}

/** The time limits, in seconds, these commands had as checks of their own; running them side by side raises none. */
const LIMITS = { tests: 1500, typecheck: 600, lint: 600, check: 900 };

/** Runs a command to its end or its limit without blocking the other lane: `{ status, output }`. */
function run(command, args, { env = safeEnv(), limit = LIMITS.tests } = {}) {
  return new Promise((done) => {
    const chunks = [];
    const child = spawn(command, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (c) => chunks.push(c));
    child.stderr.on('data', (c) => chunks.push(c));
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      chunks.push(Buffer.from(`\nstopped at its limit of ${limit} s\n`));
      stopTree(child.pid);
    }, limit * 1000);
    const end = (status) => {
      clearTimeout(timer);
      done({ status: late ? 124 : status, output: Buffer.concat(chunks).toString('utf8') });
    };
    child.on('error', (e) => {
      chunks.push(Buffer.from(e.message));
      end(127);
    });
    child.on('close', (code) => end(code ?? 1));
  });
}

function finish(bad, ok) {
  if (bad.length > 0) {
    for (const line of bad) console.error(`ts6b ${cmd}: ${line}`);
    process.exit(1);
  }
  console.log(`ts6b ${cmd}: ok, ${ok}`);
}

/** What track TS6A brings; without any of these the late steps have nothing to stand on. */
const TS6A_BRINGS = [
  'packages/db/src/registry.ts',
  'packages/db/src/seal.ts',
  'packages/db/src/url-scrub.ts',
  'packages/db/migrations/platform/3000_database_registry.sql',
  'packages/db/migrations/tenant/3001_hosting.sql',
  'tools/db/databases.mjs',
  'packages/db/test/multi.ts',
];

function ready() {
  const bad = TS6A_BRINGS.filter((f) => !existsSync(at(f))).map((f) => `${f} is missing: track TS6A is not merged into this branch yet; do not build this step`);
  finish(bad, 'track TS6A is in this branch');
}

/** Kept for the checks of TS6BS01 and TS6BS02, which ran while TS6A was not merged. */
function early() {
  finish(TS6A_BRINGS.every((f) => existsSync(at(f))) ? [] : ['track TS6A is not merged'], 'track TS6A is merged, the early rule no longer applies');
}

/**
 * The newest commits of other tracks and of main in this branch: main's own (the merge base) and
 * every head that a merge of this branch brought in, without those another one contains.
 */
function foreignHeads() {
  fullHistory();
  const heads = new Set(linesOf(git('merge-base', '--all', 'origin/main', 'HEAD')));
  for (const line of linesOf(git('rev-list', '--first-parent', '--merges', '--parents', 'HEAD', '^origin/main'))) {
    for (const parent of line.split(' ').slice(2)) heads.add(parent);
  }
  return heads.size > 1 ? linesOf(git('merge-base', '--independent', ...heads)) : [...heads];
}

/** The lines of a file at a commit with their counts; none when the file is not there. */
function lineCounts(body) {
  const counts = new Map();
  for (const line of (body ?? '').split('\n')) counts.set(line, (counts.get(line) ?? 0) + 1);
  return counts;
}
function fileAt(commit, file) {
  const shown = spawnSync('git', ['show', `${commit}:${file}`], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return shown.status === 0 ? shown.stdout : null;
}

/**
 * The lines of `file` that another track or main wrote and that a step of this track took away:
 * in a commit of a step (`TS6BS…: …`) or in the working tree. What a merge and the commits that
 * repair it changed (`TS6B: …`) was decided and reviewed there. Git answers the same whether those
 * tracks are in main or not.
 */
function lostLines(file, heads) {
  const here = lineCounts(text(file));
  const foreign = heads.map((h) => lineCounts(fileAt(h, file)));
  const lost = new Set();
  const compare = (before, after) => {
    for (const [line, count] of before) {
      if (count > (after.get(line) ?? 0) && count > (here.get(line) ?? 0) && foreign.some((f) => f.has(line))) lost.add(line);
    }
  };
  const steps = linesOf(git('log', '--first-parent', '--no-merges', '--format=%H', '-E', '--grep=^TS6BS[0-9]+[a-z]?: ', 'HEAD', '^origin/main', '--', file));
  for (const commit of steps) compare(lineCounts(fileAt(`${commit}^`, file)), lineCounts(fileAt(commit, file)));
  compare(lineCounts(fileAt('HEAD', file)), here);
  return [...lost];
}

/** The files a step changed so far: those of its own commits (no merge) and of the working tree. */
function changedBy(step) {
  fullHistory();
  const own = linesOf(git('log', '--first-parent', '--no-merges', '--format=%H', '-E', `--grep=^${step}: `, 'HEAD', '^origin/main'));
  return [...new Set([
    ...own.flatMap((c) => linesOf(git('diff-tree', '-r', '--no-commit-id', '--name-only', c))),
    ...linesOf(git('diff', '--name-only', 'HEAD')),
    ...linesOf(git('ls-files', '--others', '--exclude-standard')),
  ])];
}

function reportProblems(step) {
  const bad = [];
  const line = /^Verify: exit 0\b/m;
  const own = text(`autobuild/reports/${step}.md`);
  const code = changedBy(step).filter((f) => !f.startsWith('autobuild/') && !f.startsWith('docs/'));
  if (own === null) bad.push(`autobuild/reports/${step}.md is missing`);
  else if (/^Verify: not needed, no code changed\b/m.test(own)) {
    if (code.length > 0) bad.push(`autobuild/reports/${step}.md says that no code changed, but these did: ${code.slice(0, 5).join(', ')}`);
  } else if (!line.test(own)) bad.push(`autobuild/reports/${step}.md has no line that starts "Verify: exit 0" from one full pnpm verify run to its end`);
  const review = text(`autobuild/reports/${step}.review.md`);
  if (review !== null) {
    const first = review.split('\n').find((l) => l.trim()) ?? '';
    if (!/^#*\s*No changes needed\./i.test(first) && !line.test(review)) {
      bad.push(`autobuild/reports/${step}.review.md neither starts with "No changes needed." nor has a line that starts "Verify: exit 0"`);
    }
  }
  return bad;
}

function report(step) {
  finish(reportProblems(step), `${step} is proven by a full pnpm verify, or changed no code`);
}

function ci() {
  const bad = [];
  const flow = text('.github/workflows/ci.yml') ?? '';
  const job = /\n {2}migrate:\n([\s\S]*?)(?=\n {2}[a-z0-9_-]+:\n|$)/.exec(flow)?.[1] ?? '';
  // Since track TS7A the job migrates a standby before its primary (`standby:migrate`); without
  // that track it is `db:migrate`. One of the two, exactly, and never both.
  const command = existsSync(at('tools/standby/migrate.mjs')) ? 'standby:migrate' : 'db:migrate';
  const all = job.search(new RegExp(`run: pnpm ${command} --all\\s*$`, 'm'));
  const gate = job.search(/run: pnpm db:versions --gate\s*$/m);
  if (all < 0) bad.push(`job migrate does not run "pnpm ${command} --all"`);
  if (command === 'standby:migrate') {
    if (/pnpm[^\n]*\bdb:migrate(?![\w:-])/.test(job.replace(/^\s*#.*$/gm, ''))) bad.push('job migrate runs "pnpm db:migrate" beside standby:migrate');
    for (const s of ['STANDBY_URLS', 'STANDBY_REPLICATOR_URLS', 'STANDBY_SOURCE_URLS']) {
      if (!job.includes(`${s}: \${{ secrets.${s} }}`)) bad.push(`job migrate lost ${s}`);
    }
    if (!(text('tools/standby/migrate.mjs') ?? '').includes('migrateFlagsFromArgs')) bad.push('tools/standby/migrate.mjs does not read --all (migrateFlagsFromArgs)');
  }
  if (gate < 0) bad.push('job migrate does not run "pnpm db:versions --gate"');
  if (all >= 0 && gate >= 0 && gate < all) bad.push('job migrate runs the gate before the migration');
  if (!job.includes('DATABASE_SECRET_KEYS: ${{ secrets.DATABASE_SECRET_KEYS }}')) bad.push('job migrate has no DATABASE_SECRET_KEYS from the secrets');
  for (const f of ['migrate-without-all', 'migrate-without-gate', 'migrate-gate-first']) {
    if (!existsSync(at(`tools/checks/fixtures/ci-workflow/${f}/expect.txt`))) bad.push(`tools/checks/fixtures/ci-workflow/${f} is missing`);
  }
  finish(bad, 'the release waits for every database, and the check has its three fixtures');
}

/** The hourly workflow of the generated tables holds the key of the sealed credentials where the phase runs, and only there. */
function hourly() {
  const bad = [];
  const flow = (text('.github/workflows/generated-migrations.yml') ?? '').replace(/^\s*#.*$/gm, '');
  const steps = flow.split(/\n(?= {6}- )/).slice(1);
  const key = 'DATABASE_SECRET_KEYS: ${{ secrets.DATABASE_SECRET_KEYS }}';
  const phase = steps.filter((s) => /run: pnpm db:migrate --generated\s*$/m.test(s));
  if (phase.length !== 1) bad.push(`${phase.length} steps run "pnpm db:migrate --generated"; one is expected`);
  else if (!phase[0].includes(key)) bad.push('the step that runs "pnpm db:migrate --generated" has no DATABASE_SECRET_KEYS from the secrets');
  if (flow.split('DATABASE_SECRET_KEYS: ').length !== 2) bad.push('DATABASE_SECRET_KEYS does not stand exactly once in the workflow');
  for (const f of ['generated-without-keys', 'generated-keys-in-install']) {
    if (!existsSync(at(`tools/checks/fixtures/ci-workflow/${f}/expect.txt`))) bad.push(`tools/checks/fixtures/ci-workflow/${f} is missing`);
  }
  finish(bad, 'the hourly job opens sealed databases, and the check has its two fixtures');
}

/**
 * One review report is not in this tree although docs/DECISIONS.md names it: T11FS01's. T11F was
 * merged at its reviewed commit, before its archive exists; the archive comes with main. The report
 * is read in that commit, and must do there what the check asks of it here: name the frozen file.
 */
const ELSEWHERE = { commit: 'b230194b2', report: 'autobuild/reports/T11FS01.review.md' };

/** Whether the report a line of docs/DECISIONS.md names stands in T11F's commit, for that very file. */
function reviewedElsewhere(report, lineNumber) {
  if (report !== ELSEWHERE.report) return false;
  const held = spawnSync('git', ['merge-base', '--is-ancestor', ELSEWHERE.commit, 'HEAD'], { cwd: root }).status === 0;
  const body = held ? fileAt(ELSEWHERE.commit, report) : null;
  const file = /file: `([^`]+)`/.exec((text('docs/DECISIONS.md') ?? '').split('\n')[lineNumber - 1] ?? '')?.[1];
  return body !== null && file !== undefined && body.includes(file);
}

function frozen() {
  // It compares nothing with main: every record line of docs/DECISIONS.md needs its review report in
  // the tree and, for a merge line, its merge in the history of HEAD. True before and after a landing.
  fullHistory();
  const ran = spawnSync('node', ['tools/checks/frozen.mjs', '--reviewed'], { cwd: root, encoding: 'utf8' });
  if (ran.status === 0) finish([], 'every frozen contract file is reviewed');
  const lines = linesOf(`${ran.stdout}${ran.stderr}`).map((l) => l.trim());
  let elsewhere = 0;
  // Every line that is not the head or the hint is a fault, also one of a kind not known here.
  const bad = lines.filter((line) => {
    if (line === 'frozen check failed:' || line.startsWith('how to record a change: ')) return false;
    const missing = /^(\S+) \(docs\/DECISIONS\.md line (\d+)\) does not exist$/.exec(line);
    if (!missing || !reviewedElsewhere(missing[1], Number(missing[2]))) return true;
    elsewhere += 1;
    return false;
  });
  if (bad.length === 0 && elsewhere === 0) bad.push(`frozen.mjs exited ${ran.status} and named no fault`);
  finish(bad, `every frozen contract file is reviewed; ${elsewhere} record line(s) by ${ELSEWHERE.report} of ${ELSEWHERE.commit}, which comes with T11F's archive`);
}

/** Runs the named test files in one vitest run: `{ bad, passed, files }`. */
async function testProblems(specs) {
  const bad = [];
  const wanted = specs.map((s) => {
    const [file, min] = s.split(':');
    return { file, min: Number(min ?? 1) };
  });
  if (wanted.length === 0) bad.push('no test file was named');
  for (const { file } of wanted) if (!existsSync(at(file))) bad.push(`${file} does not exist`);
  if (bad.length > 0) return { bad, passed: 0, files: wanted.length };
  mkdirSync(at('.tmp'), { recursive: true });
  const out = `.tmp/ts6b-tests-${process.pid}.json`;
  const ran = await run(
    'pnpm',
    ['exec', 'vitest', 'run', ...wanted.map((w) => w.file), '--reporter=default', '--reporter=json', `--outputFile.json=${out}`],
    { env: safeEnv({ ERP_SLOW_TESTS: '1' }) },
  );
  const json = text(out);
  rmSync(at(out), { force: true });
  if (json === null) return { bad: [`vitest wrote no report (exit ${ran.status}): ${ran.output.trim().split('\n').slice(-5).join(' / ')}`], passed: 0, files: wanted.length };
  if (ran.status !== 0) bad.push(`vitest exited ${ran.status}`);
  const results = JSON.parse(json).testResults ?? [];
  let passed = 0;
  for (const { file, min } of wanted) {
    const mine = results.find((r) => String(r.name).endsWith(`/${file}`));
    if (!mine) {
      bad.push(`${file} did not run`);
      continue;
    }
    const cases = mine.assertionResults ?? [];
    const good = cases.filter((c) => c.status === 'passed').length;
    passed += good;
    if (mine.status !== 'passed') bad.push(`${file} did not pass: ${String(mine.message ?? '').split('\n')[0]}`);
    for (const c of cases) if (c.status !== 'passed') bad.push(`${file}: ${c.status}: ${c.fullName}${c.failureMessages?.[0] ? `: ${c.failureMessages[0].split('\n')[0]}` : ''}`);
    // New ordinary tests stay small: they are part of pnpm verify, which is at its limit.
    const spent = cases.reduce((n, c) => n + (c.duration ?? 0), 0) / 1000;
    if (/^(packages\/db\/test\/hosts\/|tools\/db\/create|packages\/server-admin\/test\/databases)/.test(file) && !file.includes('.slow.') && spent > 20) bad.push(`${file}: ${spent.toFixed(0)} s in an ordinary test file, at most 20 s`);
    if (good < min) bad.push(`${file}: ${good} passed, at least ${min} expected`);
  }
  return { bad, passed, files: wanted.length };
}

async function tests(specs) {
  const { bad, passed, files } = await testProblems(specs);
  finish(bad, `${passed} test(s) of ${files} file(s) passed, none skipped`);
}

/**
 * The three phases of `pnpm verify` that are not its tests, in turn as there. The commands are
 * run without tools/verify.mjs, because that empties .tmp/verify, which `fullrun` reads.
 */
async function staticProblems() {
  const bad = [];
  for (const phase of ['typecheck', 'lint', 'check']) {
    const ran = await run('pnpm', [phase], { limit: LIMITS[phase] });
    if (ran.status !== 0) bad.push(`pnpm ${phase} exited ${ran.status}: ${ran.output.trim().split('\n').slice(-25).join('\n    ')}`);
  }
  return bad;
}

/** The local database is there and has its roles, before anything else runs (as in pnpm verify). */
async function databaseProblems() {
  const ran = await run('node', ['tools/db/ensure.mjs']);
  return ran.status === 0 ? [] : [`tools/db/ensure.mjs exited ${ran.status}: ${ran.output.trim().split('\n').slice(-3).join(' / ')}`];
}

async function staticChecks() {
  const down = await databaseProblems();
  if (down.length > 0) finish(down, '');
  finish(await staticProblems(), 'typecheck, lint and check passed');
}

/** `pnpm test:split` over the named folders and files, with the limits of the tests as they are: every failure counts. */
async function split(paths) {
  const bad = await databaseProblems();
  if (paths.length === 0) bad.push('no folder was named');
  for (const p of paths) if (!existsSync(at(p))) bad.push(`${p} does not exist`);
  if (bad.length > 0) finish(bad, '');
  mkdirSync(at('.tmp'), { recursive: true });
  const out = `.tmp/ts6b-split-${process.pid}.json`;
  const ran = await run('pnpm', ['test:split', ...paths, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`]);
  const json = text(out);
  rmSync(at(out), { force: true });
  if (json === null) finish([`vitest wrote no report (exit ${ran.status}): ${ran.output.trim().split('\n').slice(-5).join(' / ')}`], '');
  const results = JSON.parse(json).testResults ?? [];
  for (const r of results.filter((x) => x.status !== 'passed')) {
    const cases = (r.assertionResults ?? []).filter((c) => c.status === 'failed').map((c) => c.fullName);
    bad.push(`${String(r.name).replace(`${root}/`, '')} failed: ${cases.join('; ') || String(r.message ?? '').split('\n')[0]}`);
  }
  if (ran.status !== 0) bad.push(`vitest exited ${ran.status}`);
  // vitest leaves a path without a test file out without a word.
  for (const p of paths) if (!results.some((r) => String(r.name).startsWith(at(p)))) bad.push(`${p}: no test file ran`);
  finish(bad, `${results.length} test files pass on three databases`);
}

/**
 * The gate of a build step. The quick look at the report first; then two lanes side by side: the
 * named tests, and typecheck, lint and check. These are the lanes of `pnpm verify` on this machine
 * (tools/verify-run.mjs, `lanesFor`), measured there and safe for the shared test database: one
 * vitest run at a time uses it. On two CPUs or fewer the lanes run in turn, as verify does.
 */
async function gate([step, ...specs]) {
  const early = [...reportProblems(step), ...(await databaseProblems())];
  if (early.length > 0) finish(early, '');
  let tested;
  let still;
  if (lanesFor(availableParallelism()).length > 1) [tested, still] = await Promise.all([testProblems(specs), staticProblems()]);
  else {
    still = await staticProblems();
    tested = await testProblems(specs);
  }
  finish([...tested.bad, ...still], `${step} has its full verify; ${tested.passed} test(s) of ${tested.files} file(s) passed, none skipped; typecheck, lint and check passed`);
}

const SECURITY = 'autobuild/reports/TS6B-security-review.md';

function findings(step) {
  const bad = [];
  const review = text(SECURITY);
  if (review === null) finish([`${SECURITY} is missing: the orchestrator starts that review before this step (autobuild/steps/ORCHESTRATOR_NOTES.md, stop B)`], '');
  const own = text(`autobuild/reports/${step}.md`);
  if (own === null) finish([`autobuild/reports/${step}.md is missing`], '');
  for (const head of ['Read:', 'Findings:', 'Answers:', 'Not checked:']) {
    if (!new RegExp(`^#*\\s*${head}`, 'm').test(review)) bad.push(`${SECURITY} has no part "${head}"`);
  }
  for (const file of ['packages/db/src/hosts/roles.ts', 'packages/db/src/hosts/neon.ts', 'packages/db/src/create.ts', 'packages/db/src/registry-write.ts', 'packages/db/src/archive-drop.ts', 'packages/server-admin/src/procedures/databases.ts', 'packages/server-admin/src/fleet/databases.ts', 'packages/server-admin/src/fleet/alert-rules.ts', 'packages/server-admin/src/fleet/isolation.ts', 'packages/server-admin/src/lifecycle/branch.ts', 'packages/db/src/generated/apply.ts', 'packages/server-admin/src/tenant-access.ts', 'packages/server-admin/src/procedures/export.ts', 'packages/server-admin/src/procedures/lifecycle.ts', 'autobuild/reports/TS6BmergeMain.review.md']) {
    if (!review.includes(file)) bad.push(`${SECURITY} does not say that ${file} was read`);
  }
  const found = [...review.matchAll(/^[-*]?\s*(F\d+) \| *(critical|high|medium|low)\b/gim)].map((m) => ({ id: m[1], severity: m[2].toLowerCase() }));
  const named = new Set([...review.matchAll(/^[-*]?\s*(F\d+) \|/gm)].map((m) => m[1]));
  if (named.size !== found.length) bad.push(`${SECURITY}: a finding has no severity, or an id stands twice`);
  if (found.length === 0 && !/Findings:\s*\n*\s*none\b/i.test(review)) bad.push(`${SECURITY} has neither a finding nor "none" under "Findings:"`);
  for (const { id, severity } of found) {
    const answer = new RegExp(`^[-*]?\\s*${id}: (repaired|wrong|left)\\b`, 'm').exec(own)?.[1];
    if (!answer) bad.push(`autobuild/reports/${step}.md does not answer ${id}`);
    else if (answer === 'left' && ['critical', 'high'].includes(severity)) bad.push(`${id} is ${severity} and may not be left`);
  }
  finish(bad, `${found.length} finding(s), each answered`);
}

/** The record of the full pnpm verify the builder ran as its last command, newer than the last commit. */
function fullrun(step) {
  const bad = [];
  const body = text('.tmp/verify/vitest.json');
  if (body === null) finish(['.tmp/verify/vitest.json is missing: the full pnpm verify must be the last verify command'], '');
  const record = JSON.parse(body);
  if (record.startTime < Number(git('log', '-1', '--format=%ct')) * 1000) bad.push('the full run is older than the last commit');
  for (const f of record.testResults) if (f.status !== 'passed') bad.push(`failed in the full run: ${String(f.name).replace(`${root}/`, '')}`);
  if (record.testResults.length < 1300) bad.push(`only ${record.testResults.length} test files ran; main has over 1,300`);
  if (!/^Verify: exit 0\b/m.test(text(`autobuild/reports/${step}.md`) ?? '')) bad.push(`autobuild/reports/${step}.md has no line that starts "Verify: exit 0"`);
  finish(bad, `${record.testResults.length} test files passed in the full run`);
}

function suites() {
  const bad = [];
  const list = JSON.parse(text('tools/accept/suites.json')).suites;
  const entries = JSON.parse(text('docs/acceptance/suites.json') ?? '[]');
  const since = Number(git('log', '-1', '--format=%ct')) * 1000;
  const T = 'packages/db/test/';
  const want = {
    'migrate-all': [...['targets', 'all', 'versions', 'owner-lists'].map((n) => `${T}migrate/${n}.slow.test.ts`), `${T}generated/registry.slow.test.ts`],
    hosts: [`${T}hosts`, 'tools/neon-mock', 'tools/db/create.test.ts', 'tools/db/create.slow.test.ts', `${T}registry/no-leak.test.ts`, `${T}registry/no-leak-commands.slow.test.ts`],
  };
  for (const [id, parts] of Object.entries(want)) {
    const suite = list.find((s) => s.id === id);
    if (!suite) {
      bad.push(`tools/accept/suites.json has no suite "${id}"`);
      continue;
    }
    // Without the variable vitest leaves every *.slow.test.ts file out and still exits 0.
    if (!suite.command.startsWith('ERP_SLOW_TESTS=1 pnpm test ')) bad.push(`suite ${id}: its command must start with "ERP_SLOW_TESTS=1 pnpm test"`);
    const words = suite.command.split(/\s+/);
    for (const p of parts) if (!words.includes(p)) bad.push(`suite ${id} does not run ${p}`);
    for (const p of words.slice(3)) if (!existsSync(at(p))) bad.push(`suite ${id}: ${p} does not exist, and vitest would leave it out without a word`);
    const entry = entries.find((e) => e.id === id);
    if (entry && suite.timeout < entry.seconds * 1.5) bad.push(`suite ${id}: its timeout ${suite.timeout} s is under 1.5 times the measured ${entry.seconds} s`);
  }
  for (const id of ['migrate-all', 'hosts', 'kpi:k1', 'kpi:k2', 'kpi:k4', 'e2e-gate:reviewed', 'test:e2e']) {
    const entry = entries.find((e) => e.id === id);
    if (entry?.result !== 'pass') bad.push(`docs/acceptance/suites.json has no "pass" for ${id}`);
    else if (Date.parse(entry.at) < since) bad.push(`${id} was last run before the last commit`);
  }
  for (const id of ['kpi:k3', 'kpi:k5', 'kpi:k6', 'kpi:k7']) {
    const entry = entries.find((e) => e.id === id);
    // A missed target is reported and does not stop the track; a command that failed measured nothing.
    if (!entry || Date.parse(entry.at) < since) bad.push(`${id} was not run in this step`);
    else if (!['pass', 'missed'].includes(entry.result)) bad.push(`${id} is recorded as "${entry.result}"`);
  }
  const core = list.filter((s) => !s.extras).reduce((n, s) => n + s.timeout, 0);
  const all = list.reduce((n, s) => n + s.timeout, 0);
  if (core > 12600) bad.push(`the core suites add up to ${core} s, over 12,600`);
  if (all > 16200) bad.push(`all suites add up to ${all} s, over 16,200`);
  finish(bad, `every suite of the step is recorded as passed; ${core} s core, ${all} s with the extras`);
}

function docs() {
  const want = {
    'docs/ARCHITECTURE.md': ['migrationTargets', 'platform.database_versions', 'pnpm db:migrate --all', 'pnpm db:versions', 'pnpm db:create', 'DATABASE_ROLES', 'databases.manage', 'servedDatabaseIds', 'standby:migrate --all', 'databases.list'],
    'docs/HOWTO.md': ['## Create a dedicated database', '## Add a login role', 'DATABASE_ROLES', 'pnpm db:create', 'pnpm db:versions', 'pnpm db:migrate --all'],
    'docs/THREAT_MODEL.md': ['TS6B'],
    'docs/RUNBOOK.md': ['Create a dedicated database', 'Put no tenant on a database that only the registry knows', 'Create no database while a standby is configured', 'database_not_reached', 'verify-full', 'A database holds a release back', 'Retire and remove a database'],
    'docs/HUMAN_TODO.md': ['pnpm db:create --host neon', 'pnpm db:create --host postgres --region ca', 'pnpm test:live neon', 'DATABASE_SECRET_KEYS'],
    'docs/BUILD_REPORT.md': ['## Final build, track TS6B', 'KDB3', 'KDB4'],
    '.env.example': ['NEON_API_KEY', 'NEON_API_URL', 'db:create'],
  };
  const bad = [];
  for (const [file, parts] of Object.entries(want)) {
    const body = text(file) ?? '';
    for (const p of parts) if (!body.includes(p)) bad.push(`${file} does not say "${p}"`);
  }
  // Against what other tracks and main wrote, not against the last commit: a reviewer may correct
  // this step's own lines, and TS6A's lines count as theirs before and after TS6A is in main.
  const heads = foreignHeads();
  for (const file of ['docs/ARCHITECTURE.md', 'docs/HOWTO.md', 'docs/RUNBOOK.md', 'docs/THREAT_MODEL.md', 'docs/HUMAN_TODO.md', 'docs/DECISIONS.md']) {
    const lost = lostLines(file, heads);
    if (lost.length > 0) bad.push(`${file} lost or changed ${lost.length} line(s) another track or main wrote; this track only adds lines. The first: "${lost[0].slice(0, 120)}"`);
  }
  finish(bad, 'the lines of Q30.32 are there, no line was changed');
}

const commands = { ready, early, gate: () => gate(rest), report: () => report(rest[0]), tests: () => tests(rest), static: staticChecks, split: () => split(rest), findings: () => findings(rest[0]), fullrun: () => fullrun(rest[0]), ci, hourly, frozen, suites, docs };
if (!Object.hasOwn(commands, cmd ?? '')) {
  console.error(`usage: node autobuild/steps/ts6b-checks.mjs ${Object.keys(commands).join(' | ')}`);
  process.exit(2);
}
await commands[cmd]();
