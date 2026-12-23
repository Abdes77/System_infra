// Checks of track TS6B, written by the planning agent. Builders never edit files under autobuild/
// (autobuild/RULES.md, builder rule 11), so these checks are fixed for the whole run. Each
// subcommand exits 1 with one line per problem, or 0 with one short line.
//
//   node autobuild/steps/ts6b-checks.mjs ready            track TS6A is merged into this branch
//   node autobuild/steps/ts6b-checks.mjs ready-t11f       track T11F is merged into this branch
//   node autobuild/steps/ts6b-checks.mjs early            no file that track TS6A changes was touched
//   node autobuild/steps/ts6b-checks.mjs report <step>    the report line of a full `pnpm verify`
//   node autobuild/steps/ts6b-checks.mjs tests <file>[:<min>]...
//                                                         the files exist, ran, passed, skipped nothing
//   node autobuild/steps/ts6b-checks.mjs ci               the CI job runs both commands; its fixtures exist
//   node autobuild/steps/ts6b-checks.mjs frozen           tools/checks/frozen.mjs --reviewed on a full history
//   node autobuild/steps/ts6b-checks.mjs findings <step>  every finding of the security review is answered
//   node autobuild/steps/ts6b-checks.mjs fullrun <step>   the record of the builder's full pnpm verify
//   node autobuild/steps/ts6b-checks.mjs suites           the acceptance suites, their records, the time caps
//   node autobuild/steps/ts6b-checks.mjs docs             the added lines of Q30.32
// `tests` runs with ERP_SLOW_TESTS=1, so that a named *.slow.test.ts file really runs.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, ...rest] = process.argv.slice(2);
const at = (file) => join(root, file);
const text = (file) => (existsSync(at(file)) ? readFileSync(at(file), 'utf8') : null);
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });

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

/** `git diff --name-only origin/main...origin/claude/final-build-ts6a` of 22 and 23 December 2026 together, without docs and autobuild. */
const TS6A_FILES = new Set([
  '.env.example',
  'package.json',
  'packages/api-contract/openapi/v1.json',
  'packages/api-contract/src/errors.ts',
  'packages/api-contract/test/contract.test.ts',
  'packages/blocks/src/blocks/chat/conversation.ts',
  'packages/blocks/test/chat/chat.test.tsx',
  'packages/db/migrations/platform/3000_database_registry.sql',
  'packages/db/migrations/platform/3002_database_placement.sql',
  'packages/db/migrations/tenant/3001_hosting.sql',
  'packages/db/src/change-feed.ts',
  'packages/db/src/contract.ts',
  'packages/db/src/dated-parts.ts',
  'packages/db/src/env.ts',
  'packages/db/src/index.ts',
  'packages/db/src/isolation-probe.ts',
  'packages/db/src/logs-switch.ts',
  'packages/db/src/migrate.ts',
  'packages/db/src/platform-api.ts',
  'packages/db/src/registry.ts',
  'packages/db/src/schema/platform.ts',
  'packages/db/src/seal.ts',
  'packages/db/src/snapshot-fake.ts',
  'packages/db/src/snapshot.ts',
  'packages/db/src/storage.ts',
  'packages/db/src/tenant-db.ts',
  'packages/db/src/testing.ts',
  'packages/db/src/url-scrub.ts',
  'packages/db/test/change-feed-read.test.ts',
  'packages/db/test/client-role.extras.json',
  'packages/db/test/hosting/attempts.test.ts',
  'packages/db/test/hosting/catalog.test.ts',
  'packages/db/test/hosting/enter.test.ts',
  'packages/db/test/hosting/retry.test.ts',
  'packages/db/test/hosting/round-trips.test.ts',
  'packages/db/test/hosting/transaction.test.ts',
  'packages/db/test/isolation-probe.test.ts',
  'packages/db/test/migrate/env.test.ts',
  'packages/db/test/migrate/identity.test.ts',
  'packages/db/test/migrate/multi.test.ts',
  'packages/db/test/multi.ts',
  'packages/db/test/registry/functions.test.ts',
  'packages/db/test/registry/grants.test.ts',
  'packages/db/test/registry/hardening.test.ts',
  'packages/db/test/registry/no-leak.test.ts',
  'packages/db/test/registry/placement.test.ts',
  'packages/db/test/registry/pools.test.ts',
  'packages/db/test/registry/registry.test.ts',
  'packages/db/test/registry/scratch.ts',
  'packages/db/test/registry/seal.test.ts',
  'packages/db/test/registry/sealed-path.test.ts',
  'packages/db/test/write-path/exports.test.ts',
  'packages/i18n/locales/ar-XB.json',
  'packages/i18n/locales/en.json',
  'packages/runtime/src/render/OpenPageProvider.tsx',
  'packages/runtime/test/render/start-error-key.test.ts',
  'packages/server-admin/src/app.ts',
  'packages/server-admin/src/lifecycle/parts-tick.ts',
  'packages/server-admin/src/restore/outside.ts',
  'packages/server-admin/test/cron/parts.test.ts',
  'packages/server-admin/test/hosting-refusal.test.ts',
  'packages/server/src/adapters/scrub.ts',
  'packages/server/src/app.ts',
  'packages/server/src/connectors/secret-box.ts',
  'packages/server/src/feed/expire-job.ts',
  'packages/server/src/index.ts',
  'packages/server/src/middleware/hosting.ts',
  'packages/server/src/middleware/rpc.ts',
  'packages/server/src/portal/app.ts',
  'packages/server/src/portal/rpc.ts',
  'packages/server/test/feed/expire-job.test.ts',
  'packages/server/test/isolation-inputs/definer-functions.ts',
  'packages/server/test/isolation-inputs/platform-api.ts',
  'packages/server/test/isolation/client-functions.test.ts',
  'packages/server/test/isolation/hosting.test.ts',
  'packages/server/test/isolation/platform-api.test.ts',
  'packages/server/test/portal/tenant-moving.test.ts',
  'packages/server/test/request-path/tenant-moving.test.ts',
  'tools/accept/suites.json',
  'tools/contract-frozen.json',
  'tools/db/databases.mjs',
  'tools/db/databases.test.ts',
  'tools/db/global-setup.mjs',
  'tools/db/lib.mjs',
  'tools/db/local-env.test.ts',
  'tools/db/prune-test-tenants.mjs',
  'tools/db/prune-test-tenants.test.ts',
  'tools/isolation/probe.mjs',
]);

const LINES_ONLY = 'packages/db/test/write-path/exports.test.ts';

function ready() {
  const bad = TS6A_BRINGS.filter((f) => !existsSync(at(f))).map((f) => `${f} is missing: track TS6A is not merged into this branch yet; do not build this step`);
  finish(bad, 'track TS6A is in this branch');
}

/** What track T11F brings that TS6BS03 to TS6BS05 build on. */
function readyT11f() {
  const bad = [];
  for (const [file, part] of [
    ['tools/neon-mock/server.mjs', '/_mock/branches'],
    ['packages/server-admin/src/restore/source.ts', 'RestoreSourceNotReadyError'],
    ['packages/server-admin/src/lifecycle/branch.ts', 'neonSource'],
    ['packages/server-admin/test/lifecycle/branch.test.ts', 'startNeonMock'],
  ]) {
    if (!(text(file) ?? '').includes(part)) bad.push(`${file} is missing or has no "${part}": track T11F is not merged into this branch yet; do not build this step`);
  }
  finish(bad, 'track T11F is in this branch');
}

function early() {
  // With TS6A merged there is nothing left to keep apart: its files are main's files.
  if (TS6A_BRINGS.every((f) => existsSync(at(f)))) {
    finish([], 'track TS6A is merged, the early rule no longer applies');
    return;
  }
  const base = git('merge-base', 'origin/main', 'HEAD').trim();
  const changed = new Set([
    ...git('diff', '--name-only', base).split('\n'),
    ...git('ls-files', '--others', '--exclude-standard').split('\n'),
  ].filter(Boolean));
  // The one shared file an early step may add lines to: a list of the package's files and entry
  // points. Added lines there merge without a conflict (tried on 22 December 2026).
  const removed = Number(git('diff', '--numstat', base, '--', LINES_ONLY).split('\t')[1] ?? 0);
  if (removed === 0) changed.delete(LINES_ONLY);
  const bad = [...changed].filter((f) => TS6A_FILES.has(f)).map((f) => `${f} is changed by track TS6A, which is not merged yet; an early step leaves it alone`);
  finish(bad, `${changed.size} changed file(s), none of them a file of track TS6A`);
}

/** The files a step changed so far: from the parent of its build commit (or HEAD) to the working tree. */
function changedBy(step) {
  const built = git('log', '--reverse', '--format=%H', '-E', `--grep=^${step}: `, `${git('merge-base', 'origin/main', 'HEAD').trim()}..HEAD`).split('\n')[0];
  const from = built ? `${built}^` : 'HEAD';
  return [
    ...git('diff', '--name-only', from).split('\n'),
    ...git('ls-files', '--others', '--exclude-standard').split('\n'),
  ].filter(Boolean);
}

function report(step) {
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
  finish(bad, `${step} is proven by a full pnpm verify, or changed no code`);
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

function frozen() {
  if (git('rev-parse', '--is-shallow-repository').trim() === 'true') git('fetch', '--unshallow', '-q', 'origin');
  const run = spawnSync('node', ['tools/checks/frozen.mjs', '--reviewed'], { cwd: root, encoding: 'utf8' });
  finish(run.status === 0 ? [] : [`${run.stdout}${run.stderr}`.trim() || `frozen.mjs exited ${run.status}`], 'every frozen contract file is reviewed');
}

function tests(specs) {
  const bad = [];
  const wanted = specs.map((s) => {
    const [file, min] = s.split(':');
    return { file, min: Number(min ?? 1) };
  });
  if (wanted.length === 0) bad.push('no test file was named');
  for (const { file } of wanted) if (!existsSync(at(file))) bad.push(`${file} does not exist`);
  if (bad.length > 0) finish(bad, '');
  mkdirSync(at('.tmp'), { recursive: true });
  const out = `.tmp/ts6b-tests-${process.pid}.json`;
  const env = { ...process.env, ERP_SLOW_TESTS: '1' };
  // Nothing is created at a real host, whatever the environment holds.
  delete env.NEON_API_KEY;
  delete env.ERP_LIVE;
  const run = spawnSync(
    'pnpm',
    ['exec', 'vitest', 'run', ...wanted.map((w) => w.file), '--reporter=default', '--reporter=json', `--outputFile.json=${out}`],
    { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, env },
  );
  const json = text(out);
  rmSync(at(out), { force: true });
  if (json === null) finish([`vitest wrote no report (exit ${run.status}): ${String(run.stderr).split('\n').slice(-5).join(' / ')}`], '');
  if (run.status !== 0) bad.push(`vitest exited ${run.status}`);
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
    if (mine.status !== 'passed') bad.push(`${file} did not pass`);
    for (const c of cases) if (c.status !== 'passed') bad.push(`${file}: ${c.status}: ${c.fullName}`);
    // New ordinary tests stay small: they are part of pnpm verify, which is at its limit.
    const spent = cases.reduce((n, c) => n + (c.duration ?? 0), 0) / 1000;
    if (/^(packages\/db\/test\/hosts\/|tools\/db\/create|packages\/server-admin\/test\/databases)/.test(file) && !file.includes('.slow.') && spent > 20) bad.push(`${file}: ${spent.toFixed(0)} s in an ordinary test file, at most 20 s`);
    if (good < min) bad.push(`${file}: ${good} passed, at least ${min} expected`);
  }
  finish(bad, `${passed} test(s) of ${wanted.length} file(s) passed, none skipped`);
}

const SECURITY = 'autobuild/reports/TS6B-security-review.md';

function findings(step) {
  const bad = [];
  const review = text(SECURITY);
  if (review === null) finish([`${SECURITY} is missing: the orchestrator starts that review before this step (autobuild/steps/ORCHESTRATOR_NOTES.md, stop 2)`], '');
  const own = text(`autobuild/reports/${step}.md`);
  if (own === null) finish([`autobuild/reports/${step}.md is missing`], '');
  for (const head of ['Read:', 'Findings:', 'Answers:', 'Not checked:']) {
    if (!new RegExp(`^#*\\s*${head}`, 'm').test(review)) bad.push(`${SECURITY} has no part "${head}"`);
  }
  for (const file of ['packages/db/src/hosts/roles.ts', 'packages/db/src/create.ts', 'packages/db/src/registry-write.ts', 'packages/server-admin/src/procedures/databases.ts', 'packages/server-admin/src/fleet/alert-rules.ts', 'packages/server-admin/src/fleet/isolation.ts']) {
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
  const run = JSON.parse(body);
  if (run.startTime < Number(git('log', '-1', '--format=%ct')) * 1000) bad.push('the full run is older than the last commit');
  for (const f of run.testResults) if (f.status !== 'passed') bad.push(`failed in the full run: ${String(f.name).replace(`${root}/`, '')}`);
  if (run.testResults.length < 1300) bad.push(`only ${run.testResults.length} test files ran; main has over 1,300`);
  if (!/^Verify: exit 0\b/m.test(text(`autobuild/reports/${step}.md`) ?? '')) bad.push(`autobuild/reports/${step}.md has no line that starts "Verify: exit 0"`);
  finish(bad, `${run.testResults.length} test files passed in the full run`);
}

function suites() {
  const bad = [];
  const list = JSON.parse(text('tools/accept/suites.json')).suites;
  const entries = JSON.parse(text('docs/acceptance/suites.json') ?? '[]');
  const since = Number(git('log', '-1', '--format=%ct')) * 1000;
  const T = 'packages/db/test/';
  const want = {
    'migrate-all': ['targets', 'all', 'versions', 'owner-lists'].map((n) => `${T}migrate/${n}.slow.test.ts`),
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
  for (const id of ['migrate-all', 'hosts', 'kpi:k1', 'kpi:k2', 'kpi:k4', 'frozen:reviewed', 'e2e-gate:reviewed', 'test:e2e']) {
    const entry = entries.find((e) => e.id === id);
    if (entry?.result !== 'pass') bad.push(`docs/acceptance/suites.json has no "pass" for ${id}`);
    else if (Date.parse(entry.at) < since) bad.push(`${id} was last run before the last commit`);
  }
  for (const id of ['kpi:k3', 'kpi:k5', 'kpi:k6', 'kpi:k7']) {
    const entry = entries.find((e) => e.id === id);
    if (!entry || Date.parse(entry.at) < since) bad.push(`${id} was not run in this step`);
  }
  const core = list.filter((s) => !s.extras).reduce((n, s) => n + s.timeout, 0);
  const all = list.reduce((n, s) => n + s.timeout, 0);
  if (core > 12600) bad.push(`the core suites add up to ${core} s, over 12,600`);
  if (all > 16200) bad.push(`all suites add up to ${all} s, over 16,200`);
  finish(bad, `every suite of the step is recorded as passed; ${core} s core, ${all} s with the extras`);
}

function docs() {
  const want = {
    'docs/ARCHITECTURE.md': ['migrationTargets', 'platform.database_versions', 'pnpm db:migrate --all', 'pnpm db:versions', 'pnpm db:create', 'DATABASE_ROLES', 'databases.manage', ...(existsSync(at('tools/standby/migrate.mjs')) ? ['standby:migrate --all'] : [])],
    'docs/HOWTO.md': ['## Create a dedicated database', '## Add a login role', 'DATABASE_ROLES', 'pnpm db:create', 'pnpm db:versions'],
    'docs/THREAT_MODEL.md': ['TS6B'],
    'docs/RUNBOOK.md': ['Create a dedicated database', 'Put no tenant on a database that only the registry knows', 'verify-full', 'A database holds a release back', 'Retire and remove a database'],
    'docs/HUMAN_TODO.md': ['pnpm db:create --host neon', 'pnpm db:create --host postgres --region ca', 'pnpm test:live neon', 'DATABASE_SECRET_KEYS'],
    'docs/BUILD_REPORT.md': ['TS6B', 'KDB3', 'KDB4'],
    '.env.example': ['NEON_API_KEY', 'NEON_API_URL', 'db:create'],
  };
  const bad = [];
  for (const [file, parts] of Object.entries(want)) {
    const body = text(file) ?? '';
    for (const p of parts) if (!body.includes(p)) bad.push(`${file} does not say "${p}"`);
  }
  // Against main, not against the last commit: a reviewer may correct this step's own lines.
  const base = git('merge-base', 'origin/main', 'HEAD').trim();
  for (const file of ['docs/ARCHITECTURE.md', 'docs/HOWTO.md', 'docs/RUNBOOK.md', 'docs/THREAT_MODEL.md', 'docs/HUMAN_TODO.md', 'docs/DECISIONS.md']) {
    const removed = Number(git('diff', '--numstat', base, '--', file).split('\t')[1] ?? 0);
    if (removed > 0) bad.push(`${file} lost or changed ${removed} line(s) of main; this track only adds lines`);
  }
  finish(bad, 'the lines of Q30.32 are there, no line was changed');
}

const commands = { ready, 'ready-t11f': readyT11f, early, report: () => report(rest[0]), tests: () => tests(rest), findings: () => findings(rest[0]), fullrun: () => fullrun(rest[0]), ci, frozen, suites, docs };
if (!Object.hasOwn(commands, cmd ?? '')) {
  console.error(`usage: node autobuild/steps/ts6b-checks.mjs ${Object.keys(commands).join(' | ')}`);
  process.exit(2);
}
commands[cmd]();
