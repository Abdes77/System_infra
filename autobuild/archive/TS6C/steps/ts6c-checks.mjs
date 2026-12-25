// Gate checks of track TS6C (written by the plan; builders and reviewers run it, never edit it).
// `node autobuild/steps/ts6c-checks.mjs <check> [step]`, exit 0 when it holds:
//   merged            TS6A, from main or from its pull request in the lane, is merged into HEAD (steps from TS6CS05 on)
//   base              prints the commit this track's changes are compared with
//   report <step>     the builder's report has the line `Verify: exit 0` once and the labels of the step, and shared documents
//                     only got new lines
//   contract <step>   docs/DECISIONS.md has the `- CONTRACT` line of the step for tenancy.md
//   migrations <step> the step's platform files exist, none of a later step does, none of an earlier one was edited
//   names [dir]       prints what the later briefs rely on and does not find; fails nothing
//   cases <step>      the step's paths pass, hold a passed test for each tag, and its new files keep their time budget
//   suites            the three new suites fit the caps, no suite is gone, no minPassed was lowered, every new or changed
//                     timeout and K1's are at least 1.5 times the recorded time
//   split             .tmp/ts6c-split.json is a full split run newer than the last commit; only main's nine tests failed
//   accepted          the recorded runs of TS6CS14b pass, and the report compares every KPI with main's
//   fullrun <step>    .tmp/verify/vitest.json is a complete green run newer than the last commit
//   docs              the added lines of Q30.46 are there and the shared documents lost no line
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
process.chdir(root);
const bad = [];
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const json0 = (text) => { try { return JSON.parse(text); } catch { return null; } };
const json = (f) => json0(read(f));
const run = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 28 });
const git = (...a) => run('git', a);
const [cmd, arg] = process.argv.slice(2);
const V = 'Verify:';
const BASIC = [V, 'Rule 14:', 'Decided:'];

const LABELS = {
  TS6CS03: [...BASIC, 'Schedules that wait:'],
  TS6CS05: [...BASIC, 'Names compared:', 'Plan changes needed:'],
  TS6CS06: [...BASIC, 'K1 run:'],
  TS6CS07: [...BASIC, 'K1 run:'],
  TS6CS08: [...BASIC, 'Load:'],
  TS6CS09a: [...BASIC, 'KDB9:'],
  TS6CS13: [...BASIC, 'Findings:', 'K1 run:'],
  TS6CS14b: [V, 'K1 run:', 'Split run:', 'Whole suite:', 'Readings:', 'Before (main):', 'Worse than main:', 'Not verified:', 'Deploy:'],
  TS6CS15: ['Shared documents:', 'For the chain session:'],
};

const ISO = 'packages/server/test/isolation/registry-worker.test.ts';
const JOBS = 'packages/jobs';
// Per step: the paths `cases` runs, the tags that must stand in names of passed tests, the step's own new
// test files, and the seconds these may take together.
const CASES = {
  TS6CS01: [['packages/db/test/database-tenants.test.ts', 'packages/jobs/test/schedules.test.ts', ISO, 'packages/server/test/isolation/client-functions.test.ts', 'packages/db/test/security', 'packages/db/test/jobs-roles.test.ts', 'tools/kpi/test/fleet.test.ts'],
    ['tenants-pages:', 'tenants-limit:', 'tenants-index:', 'schedule-own-database:', 'schedule-before-migration:', 's6c-1:'],
    ['packages/db/test/database-tenants.test.ts', ISO], 10],
  TS6CS02: [[JOBS, 'packages/server/test/request-path/one-reporter.test.ts'],
    ['lane-opens:', 'lane-closes:', 'lane-others-go-on:', 'lane-back:', 'lane-list-fails:', 'lane-open-fails:', 'lane-stop:', 'lane-fixed:', 'lane-interval:'],
    ['packages/jobs/test/worker-lanes.test.ts'], 15],
  TS6CS03: [[JOBS, 'packages/db/test/queue-next-work.test.ts', 'packages/db/test/queue.test.ts'],
    ['idle-ten-minutes:', 'next-near:', 'next-far:', 'next-none:', 'wake-due:', 'wake-check:', 'wake-touched:', 'ask-again:', 'next-pointer:', 'next-waiting-job:', 'next-running-job:', 'next-schedule:', 'next-own-queues:', 'next-empty:', 'may-wait:', 'may-wait-once:', 'schedule-feature:'],
    ['packages/jobs/test/sleep-rule.test.ts', 'packages/db/test/queue-next-work.test.ts'], 6],
  TS6CS04: [['tools/backup'],
    ['sources-list:', 'sources-malformed:', 'sources-unset:', 'sources-one-place:', 'sources-one-fails:', 'fresh-young:', 'fresh-old:', 'fresh-none:', 'fresh-half:'],
    ['tools/backup/test/databases.test.ts', 'tools/backup/test/fresh.test.ts'], 10],
  TS6CS05: [['packages/jobs/test/lanes-multi.test.ts'], [], ['packages/jobs/test/lanes-multi.test.ts'], 8],
  TS6CS06: [['packages/db/test/registry', 'packages/db/test/hosting', 'packages/db/test/write-path', ISO, 'packages/server/test/isolation/client-functions.test.ts', 'packages/server/test/auth/signin-reset-timing.test.ts', 'packages/server/test/portal/signin.test.ts', 'packages/server/test/portal/tenant-moving.test.ts'],
    ['touch-shared:', 'touch-once:', 'touch-after-60:', 'touch-read:', 'touch-failed:', 'touch-hangs:', 'touch-rollback:', 'touch-not-waited:', 'touch-wait-until:', 'touch-without:', 's6c-2:'],
    ['packages/db/test/registry/touch.test.ts'], 8],
  TS6CS07: [['packages/db/test/registry', 'packages/db/test/queue.test.ts', 'packages/db/test/jobs-roles.test.ts', 'packages/db/test/write-path', 'packages/server/test/isolation/client-functions.test.ts', ISO],
    ['dispatch-restore:', 'dispatch-sealed:', 'dispatch-env-wins:', 'dispatch-bad-one:', 'dispatch-platform-down:', 'dispatch-no-key:', 'dispatch-rotated:', 'dispatch-states:', 'dispatch-one-tenant:', 'dispatch-no-leak:', 'database-size:', 'pool-evicted:', 's6c-3:'],
    ['packages/db/test/registry/dispatch.test.ts'], 12],
  TS6CS08: [[JOBS, 'packages/db/test/registry', 'packages/server/test/background/cron-drain.test.ts', 'packages/server/test/background/records-index-fill.test.ts', 'packages/server-admin/test/cron'],
    ['registry-added:', 'registry-retired:', 'registry-restore:', 'registry-unlisted:', 'registry-down:', 'registry-drain:', 'drain-live-worker:', 'registry-interval:'],
    ['packages/jobs/test/registry-databases.test.ts'], 15],
  TS6CS09a: [[JOBS],
    ['kdb9-zero:', 'sleep-product-schedules:', 'kdb9-due:', 'kdb9-touch:', 'kdb9-none-lost:', 'sleep-late-write:', 'sleep-shared:', 'sleep-log:', 'sleep-off-all:', 'sleep-off-one:', 'sleep-note-bad:', 'sleep-list-fails:'],
    ['packages/jobs/test/sleep.test.ts'], 15],
  TS6CS09b: [[JOBS, 'tools/db', 'packages/server/test/feed/expire-job.test.ts'],
    ['sleep-drain:', 'sleep-drain-due:', 'sleep-start:', 'sleep-staff:', 'sleep-staff-writes:', 'sleep-staff-dead:', 'sleep-late-write-staff:', 'sleep-command:', 'feed-expire-asleep:'],
    ['packages/jobs/test/sleep-others.test.ts'], 12],
  TS6CS10: [['packages/server-admin/test/fleet', 'packages/server-admin/test/jobs.test.ts', 'packages/server-admin/test/rollouts'],
    ['asleep-not-down:', 'asleep-no-query:', 'asleep-overview:', 'asleep-failures:', 'asleep-touched-down:', 'alert-no-credential:', 'alert-one-unreachable:', 'staff-registry:', 'staff-paging:', 'staff-queue-closes:'],
    ['packages/server-admin/test/fleet/asleep.test.ts'], 8],
  TS6CS11: [['packages/server-admin/test/databases', 'packages/server-admin/test/cron', 'packages/server-admin/test/fleet'],
    ['capacity-writes:', 'capacity-hourly:', 'capacity-cut-off:', 'capacity-reserve:', 'capacity-asleep:', 'capacity-full-tenants:', 'capacity-full-bytes:', 'capacity-last-open:', 'alert-last-open:', 'capacity-never-opens:', 'capacity-dedicated:', 'capacity-one-fails:', 'capacity-no-credential:', 's6c-4:'],
    ['packages/server-admin/test/databases/capacity.test.ts'], 10],
  TS6CS12: [['tools/backup'],
    ['registry-copies:', 'registry-kinds:', 'registry-env-wins:', 'registry-one-fails:', 'registry-verify:', 'registry-missing-url:', 'registry-list-form:', 'registry-restore-down:', 'registry-template:', 'registry-no-leak:'],
    ['tools/backup/test/registry.test.ts'], 15],
  TS6CS13: [[ISO, 'packages/server-admin/test/databases/capacity.test.ts'],
    ['s6c-1:', 's6c-2:', 's6c-3:', 's6c-4:', 's6c-5:', 's6c-6:'], [ISO], 20],
};
// Which step made which migration, and the shared documents that only ever get new lines.
const MADE = { TS6CS01: ['3021', '3022'], TS6CS06: ['3020'], TS6CS07: ['3023'] };
const DOCS = ['docs/ARCHITECTURE.md', 'docs/RUNBOOK.md', 'docs/HOWTO.md', 'docs/HUMAN_TODO.md', 'docs/THREAT_MODEL.md', 'docs/DECISIONS.md', 'docs/KPI_LOG.md', '.env.example'];
const STRICT = ['sleep', 'worker-registry', 'backup-registry', 'kpi:k1', 'kpi:k2', 'kpi:k4', 'kpi:jobs', 'frozen:reviewed', 'e2e-gate:reviewed'];
const SUITES = { sleep: 'TS6CS09a', 'worker-registry': 'TS6CS08', 'backup-registry': 'TS6CS12' };
// Tests of other tracks that a finding of autobuild/FINDINGS.md already calls unsteady.
const SPLIT_UNSTEADY = {
  'packages/server-admin/test/plans/billing-policies.test.ts': 'TS6C-09b-1',
  'packages/runtime/test/feed.test.ts': 'TS6A-F7',
  'tools/db/prune-test-tenants.test.ts': 'TS6A-F8',
};
// The tests that fail in `pnpm test:split` on main itself (finding TS6A-F5).
const SPLIT_KNOWN = {
  'packages/db/test/contract/sql-isolation.test.ts': ['no tenant set, on a fresh connection', 'no tenant set, on a connection that just served a tenant', 'tenant A set', 'a tenant without rows set'].map((c) => `with ${c}, only rows of that tenant are reached (§2.4, R29)`),
  'packages/server/test/health/ready-route.test.ts': [
    'a queue whose reads never answer is closed at its deadline',
    'lag is the oldest wait of the client queues and the due pointers; dead jobs are the last hour outside staff',
    'a rejected queue read gives null for both, logged once and scrubbed, and the queue is closed',
  ],
  'packages/server/test/online/1415_money_default_entity.test.ts': ['a run stopped on B resumes after A, finishes B and writes nothing twice'],
  'tools/money/test/default-entities.test.ts': ['runs as a command against the test target for one tenant'],
};

// What the later briefs rely on: file, then the texts it must hold (`names`).
const NAMES = [
  ['packages/db/src/registry.ts', ['export async function listDatabases(', 'export async function tenantDatabaseIds(', 'export async function databaseUrl(', 'export function cachedDatabaseUrl(', 'export function forgetCredential(', 'export function knownDatabaseKind(', 'export function environmentUrl(', 'export function setRegistryClock(', 'export function resetRegistryCaches(', 'REGISTRY_LIST_TTL_MS', "role === 'dispatch'"]],
  ['packages/db/src/tenant-db.ts', ['export async function openTenantPool(', 'export async function tenantStatement(', 'async function inTenantTransaction<', 'async function routedTransaction<', 'async function onDatabase<', 'function endPool(', 'export async function runWriteTransaction<', 'export async function endTenantPools(', 'function storageScopes(', 'TENANT_POOL_MAX']],
  ['packages/db/src/seal.ts', ['export function loadSecretKeys(', 'export function openSecret(', 'export function sealSecret(', 'credentialAad']],
  ['packages/db/src/url-scrub.ts', ['scrubUrlError']],
  ['packages/db/src/platform-api.ts', ['databases_list()', 'database_endpoint(', 'job_cursor_get(', 'job_cursor_set(', 'sweep_tenants(', 'tenant_runtime(']],
  ['packages/db/src/contract.ts', ['DatabaseEntry', 'touchedAt', 'DatabaseKind', 'DatabaseState']],
  ['packages/db/src/change-feed.ts', ['export function configuredDatabaseIds(']],
  ['packages/db/src/queue.ts', ['export function dispatchDatabaseIds(', 'export function dispatchConfigured(', 'export async function openQueue(', 'export function workOptionsFor(', 'QUEUE_SETTINGS', 'openCounts(', 'nextWork(']],
  ['packages/jobs/src/lane.ts', ['export function startLane(', 'await openQueue({', 'runSchedules(']],
  ['packages/jobs/src/schedules.ts', ['export async function runSchedules(', 'queue.claimSchedules(']],
  ['packages/server/src/feed/expire-job.ts', ['export interface FeedExpireOptions', "'feed-expire'", 'tenantDatabaseIds(']],
  ['packages/db/src/testing.ts', ['export function createFromScratchTemplate(', 'export async function scratchQueue(']],
  ['packages/db/migrations/platform/3000_database_registry.sql', ['kind text', 'state text', 'accepts_new', 'max_tenants', 'max_bytes', 'size_bytes', 'size_measured_at', 'touched_at', 'platform.database_credentials']],
  ['packages/db/migrations/platform/3002_database_placement.sql', ['NO_DATABASE']],
  ['packages/db/migrations/tenant/3001_hosting.sql', ['hosting.enter', 'hosting.settings', 'hosting.tenants']],
  ['packages/db/test/multi.ts', ['export async function multiEnv(', 'export async function createMultiTenant(']],
  ['packages/db/test/registry/sealed-path.test.ts', ['the only one that writes `b`']],
  ['packages/db/test/registry/no-leak.test.ts', []],
  ['packages/db/test/registry/grants.test.ts', ['erp_dispatch']],
  ['packages/db/test/hosting/round-trips.test.ts', ['PINNED']],
  ['packages/server/test/isolation/hosting.test.ts', ['hosting: 1.']],
  ['packages/server/src/auth/after-answer.ts', ['waitUntil', '@vercel/request-context']],
  ['tools/db/databases.mjs', ['export async function setCredential(', 'const COMMANDS', "'accepts-new'", 'export function parseDatabasesArgs(']],
  ['packages/server-admin/src/app.ts', ['partsTick(', 'DRAIN_BUDGET_MS', 'dispatchConfigured()']],
  ['packages/server-admin/src/lifecycle/parts-tick.ts', ['export async function partsTick(', 'job_cursor_get']],
  ['packages/server-admin/src/procedures/jobs.ts', ['async function allQueues(', 'export function jobsQueueOf(', 'function decodePositions(', 'async function findFailure(']],
  ['packages/server-admin/src/fleet/alert-rules.ts', ['async function databasesOf(', 'WORKER_DOWN_SECONDS', 'JOBS_FAILING_RULE']],
  ['tools/backup/aws/backup.yml', ['ExecutionRole', 'MonthlyVerifySchedule']],
  ['docs/contracts/tenancy.md', ['- **1.7** `erp_admin`', '- **1.8** `erp_dispatch`', '| `database_endpoint(database_id text)`']],
];

function verifyLine(id) {
  const lines = read(`autobuild/reports/${id}.md`).split('\n').filter((l) => l.startsWith(V));
  if (lines.length !== 1 || lines[0].trim() !== 'Verify: exit 0') bad.push(`autobuild/reports/${id}.md needs the one line "Verify: exit 0" (found: ${lines.join(' / ') || 'none'})`);
}
// The track's own changes: against main as it was last merged.
// Without a merge base (a shallow clone) there is nothing to compare with, and no check may pass for that.
// While TS6A waits in the lane its merged head is the later common point: its changes are not this track's.
// Once main holds TS6A and was merged here, the merge base with main is the later one again.
const TS6A_HEAD = '97c0c027dcaf269cd59636b351426141cf6204a6';
const isIn = (a, b) => git('merge-base', '--is-ancestor', a, b).status === 0;
const base = () => {
  const found = git('merge-base', 'HEAD', 'origin/main').stdout.trim();
  if (found) return isIn(TS6A_HEAD, 'HEAD') && !isIn(TS6A_HEAD, found) ? TS6A_HEAD : found;
  console.error('ts6c-checks: HEAD and origin/main have no common commit here; run `git fetch --unshallow origin` (or `git fetch origin main`) first');
  process.exit(1);
};
const state = () => json('autobuild/state.json') ?? {};
const notBuilt = (id) => ['blocked', 'skipped'].includes(state().steps?.[id]?.status);
// The commit the step in progress started from: what was there before it is not to be edited.
const before = (id) => (state().current?.id === id && state().current.base) || 'HEAD';
const lastCommit = () => Number(git('log', '-1', '--format=%ct').stdout) * 1000;

function onlyNewLines() {
  for (const l of git('diff', '--numstat', base(), '--', ...DOCS).stdout.split('\n').filter(Boolean)) {
    const [, removed, file] = l.split('\t');
    if (removed !== '0') bad.push(`${file}: ${removed} existing lines changed or removed; shared documents only get new lines`);
  }
}

const commands = {
  base() {
    console.log(base());
    process.exit(0);
  },
  merged() {
    if (!isIn(TS6A_HEAD, 'HEAD')) bad.push(`TS6A (${TS6A_HEAD.slice(0, 9)}) is not merged into this branch`);
    for (const f of ['packages/db/src/registry.ts', 'packages/db/src/seal.ts', 'packages/db/migrations/platform/3000_database_registry.sql', 'packages/db/migrations/tenant/3001_hosting.sql']) {
      if (git('cat-file', '-e', `HEAD:${f}`).status !== 0) bad.push(`TS6A is not merged into this branch: HEAD has no ${f}`);
    }
  },
  report() {
    const text = read(`autobuild/reports/${arg}.md`);
    if (!/^STATUS: DONE\s*$/m.test(text)) bad.push('no line "STATUS: DONE"');
    for (const l of LABELS[arg] ?? BASIC) {
      if (l === V) verifyLine(arg);
      else if (!text.split('\n').some((x, i, all) => x.startsWith(l) && (x.slice(l.length).trim() || (all[i + 1] ?? '').trim()))) bad.push(`autobuild/reports/${arg}.md has no filled line "${l}" (write "none")`);
    }
    onlyNewLines();
  },
  names() {
    // Read-only; a second argument names another checkout to read.
    const dir = arg ?? '.';
    const missed = [];
    for (const [f, texts] of NAMES) {
      const text = read(join(dir, f));
      if (!text) { missed.push(`${f}: no such file`); continue; }
      for (const t of texts) if (!text.includes(t)) missed.push(`${f}: no "${t}"`);
    }
    // Misses are the builder's to judge: they are printed, they fail nothing.
    console.log(missed.length ? missed.join('\n') : 'every name was found');
  },
  contract() {
    const ok = read('docs/DECISIONS.md').split('\n').some((l) => l.startsWith('- CONTRACT') && l.includes('docs/contracts/tenancy.md') && l.includes(`autobuild/reports/${arg}.review.md`) && /clause: \S/.test(l) && /reason: \S/.test(l));
    if (!ok) bad.push(`docs/DECISIONS.md has no "- CONTRACT" line for docs/contracts/tenancy.md with clause, reason and review: autobuild/reports/${arg}.review.md`);
  },
  migrations() {
    const dir = 'packages/db/migrations/platform';
    const have = run('ls', [dir]).stdout.split('\n').filter((f) => /^302\d_.*\.sql$/.test(f));
    for (const n of MADE[arg] ?? []) if (have.filter((f) => f.startsWith(n)).length !== 1) bad.push(`no single platform migration ${n}_*.sql`);
    // A number of a later step must not be taken; 3024 to 3029 are for repairs.
    const later = Object.entries(MADE).filter(([id]) => id > arg && state().steps?.[id]?.status !== 'done').flatMap(([, n]) => n);
    for (const f of have) if (later.includes(f.slice(0, 4))) bad.push(`${f} has the number of a later step`);
    for (const f of have) {
      const old = git('show', `${before(arg)}:${dir}/${f}`);
      if (old.status === 0 && old.stdout !== read(`${dir}/${f}`)) bad.push(`${f} belongs to an earlier step and was edited; repair it with a new file from 3024 on`);
    }
  },
  cases() {
    const [files, tags, own, limit] = CASES[arg] ?? [];
    if (!files) return bad.push(`no cases for ${arg}`);
    run('pg_ctlcluster', ['16', 'main', 'start']);
    mkdirSync('.tmp', { recursive: true });
    rmSync('.tmp/ts6c-cases.json', { force: true });
    for (const f of files) if (!existsSync(f)) bad.push(`${f} is missing`);
    const r = run('pnpm', ['exec', 'vitest', 'run', ...files, '--reporter=json', '--outputFile=.tmp/ts6c-cases.json']);
    const j = json('.tmp/ts6c-cases.json');
    if (!j) return bad.push(`vitest wrote no report: ${(r.stderr || r.stdout).slice(-800)}`);
    const t = j.testResults.flatMap((f) => f.assertionResults.map((a) => ({ ...a, file: f.name.replace(`${root}/`, '') })));
    for (const f of j.testResults) if (f.status !== 'passed') bad.push(`failed: ${f.name.replace(`${root}/`, '')} ${(f.message ?? '').slice(0, 300)}`);
    for (const x of t.filter((x) => x.status === 'failed')) bad.push(`failed: ${x.file}: ${x.fullName}`);
    for (const tag of tags) {
      const hit = t.filter((x) => x.fullName.includes(tag));
      if (!hit.some((x) => x.status === 'passed')) bad.push(`no passed test named "${tag} ..."`);
      if (hit.some((x) => x.status !== 'passed')) bad.push(`a test named "${tag} ..." did not run`);
    }
    const seconds = j.testResults.filter((f) => own.includes(f.name.replace(`${root}/`, ''))).reduce((sum, f) => sum + (f.endTime - f.startTime) / 1000, 0);
    console.log(`the step's new test files take ${seconds.toFixed(1)} s (limit ${limit} s)`);
    if (seconds > limit) bad.push(`the step's new test files take ${seconds.toFixed(1)} s, over ${limit} s`);
    for (const f of own) if (!existsSync(f)) bad.push(`${f} is missing`);
  },
  suites() {
    const now = json('tools/accept/suites.json')?.suites ?? [];
    const old = JSON.parse(git('show', `${base()}:tools/accept/suites.json`).stdout || '{"suites":[]}').suites;
    for (const [id, step] of Object.entries(SUITES)) {
      const s = now.find((x) => x.id === id);
      if (!s && notBuilt(step)) continue;
      if (!s) bad.push(`tools/accept/suites.json has no suite "${id}"`);
      else if (s.step !== step) bad.push(`suite "${id}" must name step ${step}`);
    }
    const sum = (extras) => now.filter((s) => extras || !s.extras).reduce((t, s) => t + s.timeout, 0);
    const code = read('tools/accept/run.mjs');
    if (!code.includes('MAX_TOTAL_SECONDS = 12600') || !code.includes('MAX_EXTRAS_TOTAL_SECONDS = 16200')) bad.push('a cap of tools/accept/run.mjs changed');
    if (sum(false) > 12600) bad.push(`core sum ${sum(false)} s is over 12600 s`);
    if (sum(true) > 16200) bad.push(`sum with extras ${sum(true)} s is over 16200 s`);
    for (const s of old) {
      const after = now.find((x) => x.id === s.id);
      if (!after) bad.push(`suite "${s.id}" was removed`);
      else if ((after.minPassed ?? 0) < (s.minPassed ?? 0)) bad.push(`minPassed of "${s.id}" was lowered`);
    }
    // A timeout main has too was set by another track; suites with one command share their measurement.
    const main = json0(git('show', 'origin/main:tools/accept/suites.json').stdout)?.suites ?? [];
    const records = (json('docs/acceptance/suites.json') ?? []).filter((x) => Date.parse(x.at) > lastCommit());
    for (const s of now) {
      const k1 = s.command === 'pnpm kpi:k1';
      if (s.id === 'test:split' && s.timeout !== old.find((x) => x.id === s.id)?.timeout) bad.push('the timeout of "test:split" changed');
      if (!k1 && [...old, ...main].some((x) => x.id === s.id && x.timeout === s.timeout)) continue;
      const took = records.filter((x) => x.command === s.command && x.result === 'pass').map((x) => x.seconds);
      if (!took.length) bad.push(`suite "${s.id}" has no passed run newer than the last commit to judge its timeout by`);
      else if (s.timeout < 1.5 * Math.max(...took)) bad.push(`suite "${s.id}": ${s.timeout} s is under 1.5 times its ${Math.max(...took)} s`);
    }
  },
  split() {
    const j = json('.tmp/ts6c-split.json');
    if (!j) return bad.push('.tmp/ts6c-split.json is missing: run pnpm test:split as the brief of TS6CS14b says');
    if (j.startTime < lastCommit()) bad.push('the split run is older than the last commit');
    if (j.testResults.length < 1200) bad.push(`only ${j.testResults.length} test files ran: not the whole suite`);
    for (const f of j.testResults) {
      const file = f.name.replace(`${root}/`, '');
      const failed = f.assertionResults.filter((a) => a.status === 'failed');
      if (f.status !== 'passed' && !failed.length) bad.push(`${file} failed to run`);
      for (const a of failed) {
        const known = SPLIT_KNOWN[file]?.includes(a.title);
        // Unsteady by a recorded finding, in a file this track leaves alone, and passed alone right after.
        const id = SPLIT_UNSTEADY[file];
        const excused = !known && id && read('autobuild/FINDINGS.md').includes(id)
          && !git('diff', '--name-only', base(), '--', file).stdout.trim()
          && read('autobuild/reports/TS6CS14b.md').split('\n').includes(`Known unsteady: ${file} | ${id} | alone: passed`);
        console.log(`${known ? 'fails on main too' : excused ? 'known unsteady' : 'NEW'}: ${file}: ${a.title}`);
        if (!known && !excused) bad.push(`split run: ${file}: ${a.title} fails, and does not on main`);
      }
    }
  },
  // The record of the runs of TS6CS14b: nothing is measured again here.
  accepted() {
    const list = json('docs/acceptance/suites.json') ?? [];
    const at = (id) => list.find((x) => x.id === id);
    const fresh = (x) => x && Date.parse(x.at) > lastCommit();
    for (const id of STRICT) {
      if (SUITES[id] && notBuilt(SUITES[id])) continue;
      const x = at(id);
      if (!fresh(x)) bad.push(`docs/acceptance/suites.json has no run of "${id}" newer than the last commit`);
      else if (x.result !== 'pass') bad.push(`suite "${id}": ${x.result}`);
    }
    for (const id of ['kpi:k3', 'kpi:k5', 'kpi:k6', 'kpi:k7']) if (!fresh(at(id))) bad.push(`docs/acceptance/suites.json has no run of "${id}" newer than the last commit`);
    const text = read('autobuild/reports/TS6CS14b.md').split('\n');
    const under = (label) => {
      const i = text.findIndex((l) => l.startsWith(label));
      if (i < 0) return '';
      const end = text.findIndex((l, k) => k > i && (l.startsWith('#') || LABELS.TS6CS14b.some((x) => l.startsWith(x))));
      return text.slice(i, end < 0 ? undefined : end).join('\n').slice(label.length);
    };
    const now = json('autobuild/kpi.json') ?? {};
    let main = {};
    try { main = JSON.parse(git('show', `${base()}:autobuild/kpi.json`).stdout); } catch { bad.push('main has no autobuild/kpi.json'); }
    const numbers = (v) => (typeof v === 'object' && v !== null ? Object.values(v) : [v]).map(Number);
    const higherIsBetter = ['K2', 'K7'];
    for (const k of ['K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7']) {
      const a = numbers(now[k]?.value), b = numbers(main[k]?.value);
      for (const [label, values] of [['Readings:', a], ['Before (main):', b]]) for (const v of values) {
        if (!under(label).split('\n').some((l) => l.includes(k) && l.includes(String(v)))) bad.push(`"${label}" has no line with ${k} and ${v}`);
      }
      const worse = a.some((v, i) => (higherIsBetter.includes(k) ? v < b[i] : v > b[i]));
      if (worse && !under('Worse than main:').includes(k)) bad.push(`${k} is worse than main (${a} against ${b}) and "Worse than main:" does not name it`);
      if (now[k]?.pass !== true) bad.push(`${k} misses its target`);
    }
    if (!under('Readings:').includes('KDB9')) bad.push('"Readings:" does not name KDB9');
  },
  fullrun() {
    const j = json('.tmp/verify/vitest.json');
    if (!j) return bad.push('.tmp/verify/vitest.json is missing: the full pnpm verify must be the last verify run');
    if (j.startTime < lastCommit()) bad.push('the full run is older than the last commit');
    verifyLine(arg);
    for (const f of j.testResults) if (f.status !== 'passed') bad.push(`failed in the full run: ${f.name.replace(`${root}/`, '')}`);
    if (j.testResults.length < 1200) bad.push(`only ${j.testResults.length} test files ran; main has about 1,300`);
    const mine = new Set(Object.values(CASES).flatMap(([, , own]) => own));
    const ms = j.testResults.filter((f) => mine.has(f.name.replace(`${root}/`, ''))).reduce((sum, f) => sum + f.endTime - f.startTime, 0);
    console.log(`the track's new test files take ${(ms / 1000).toFixed(1)} s together`);
  },
  docs() {
    // [file, text, the step that would have made it]
    const need = [
      ['docs/ARCHITECTURE.md', 'database_tenants', 'TS6CS01'], ['docs/ARCHITECTURE.md', 'mayWait', 'TS6CS03'], ['docs/HOWTO.md', 'mayWait', 'TS6CS03'],
      ['docs/ARCHITECTURE.md', 'database_touch', 'TS6CS06'], ['docs/ARCHITECTURE.md', 'dispatch_endpoint', 'TS6CS07'],
      ['docs/ARCHITECTURE.md', 'jobs.serves:', 'TS6CS08'], ['docs/ARCHITECTURE.md', 'jobs.sleep:', 'TS6CS09a'],
      ['docs/RUNBOOK.md', '## A dedicated database is asleep', 'TS6CS09a'], ['docs/RUNBOOK.md', '## Switch sleeping on or off', 'TS6CS09b'],
      ['docs/RUNBOOK.md', 'pnpm db:databases sleep', 'TS6CS09b'], ['docs/HUMAN_TODO.md', 'pnpm db:databases sleep on', 'TS6CS09b'],
      ['docs/ARCHITECTURE.md', 'databaseCapacityTick', 'TS6CS11'], ['docs/RUNBOOK.md', '## Open a closed shared database to new tenants again', 'TS6CS11'],
      ['docs/RUNBOOK.md', 'db.capacity_full', 'TS6CS11'], ['docs/RUNBOOK.md', 'lastOpen', 'TS6CS11'], ['docs/RUNBOOK.md', 'database_last_open', 'TS6CS11'],
      ['docs/ARCHITECTURE.md', 'BACKUP_DATABASES=registry', 'TS6CS12'], ['docs/RUNBOOK.md', 'BACKUP_DATABASES=registry', 'TS6CS12'],
      ['docs/RUNBOOK.md', 'pnpm backup:verify --registry', 'TS6CS12'], ['docs/HUMAN_TODO.md', 'BACKUP_DATABASES=registry', 'TS6CS12'],
      ['docs/HUMAN_TODO.md', 'BACKUP_PLATFORM_URL', 'TS6CS12'], ['.env.example', 'BACKUP_PLATFORM_URL=', 'TS6CS12'],
      ['docs/BUILD_REPORT.md', '## Final build, track TS6C', null],
    ];
    for (const [f, text, step] of need) if (!(step && notBuilt(step)) && !read(f).includes(text)) bad.push(`${f} lacks ${text}`);
    onlyNewLines();
    if (git('diff', '--name-only', base(), '--', 'docs/plan', 'docs/design', 'docs/REQUIREMENTS.md', 'docs/OPEN_QUESTIONS.md').stdout.trim()) bad.push('docs/plan, docs/design, REQUIREMENTS or OPEN_QUESTIONS changed');
  },
};
if (!Object.hasOwn(commands, cmd ?? '')) { console.error('unknown check'); process.exit(2); }
if (cmd !== 'names' && arg && !/^TS6CS\d\d[ab]?$/.test(arg)) bad.push(`unknown step ${arg}`);
else commands[cmd]();
if (bad.length) { console.error(`ts6c-checks ${cmd} ${arg ?? ''} failed:\n${bad.map((b) => `  ${b}`).join('\n')}`); process.exit(1); }
console.log(`ts6c-checks ${cmd} ${arg ?? ''}: ok`);
