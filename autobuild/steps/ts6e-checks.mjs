// Checks of track TS6E, written by the planning agent. Builders never edit files under autobuild/
// (autobuild/RULES.md, builder rule 11) and every step protects this file. Each subcommand exits 1
// with one line per problem, or 0 with one short line.
//
//   node autobuild/steps/ts6e-checks.mjs early             a group 1 step stayed inside packages/records
//   node autobuild/steps/ts6e-checks.mjs ready             main with TS6A, TS6B, TS6D and T11F is merged
//   node autobuild/steps/ts6e-checks.mjs tests <file>[:<min>]...
//                                                          the files exist, ran, passed, skipped nothing
//   node autobuild/steps/ts6e-checks.mjs frozen            tools/checks/frozen.mjs --reviewed, full history
//   node autobuild/steps/ts6e-checks.mjs leftovers         no database of a restored copy is left behind
//   node autobuild/steps/ts6e-checks.mjs room              the track's suite, its budget, both time caps
//   node autobuild/steps/ts6e-checks.mjs findings <step>   every finding of the security review is answered
//   node autobuild/steps/ts6e-checks.mjs suites            the acceptance suites and their records
//   node autobuild/steps/ts6e-checks.mjs docs              the added lines of Q30.88
// `tests` runs with ERP_SLOW_TESTS=1: vitest leaves *.slow.test.ts out without a word otherwise.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, ...rest] = process.argv.slice(2);
const at = (file) => join(root, file);
const text = (file) => (existsSync(at(file)) ? readFileSync(at(file), 'utf8') : null);
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
const base = () => git('merge-base', 'origin/main', 'HEAD').trim();

function finish(bad, ok) {
  if (bad.length > 0) {
    for (const line of bad) console.error(`ts6e ${cmd}: ${line}`);
    process.exit(1);
  }
  console.log(`ts6e ${cmd}: ok, ${ok}`);
}

/** Group 1 changes the record store only: none of the four unmerged tracks changes a file there. */
function early() {
  const changed = [
    ...git('diff', '--name-only', base()).split('\n'),
    ...git('ls-files', '--others', '--exclude-standard').split('\n'),
  ].filter(Boolean);
  const allowed = (f) =>
    f.startsWith('autobuild/') ||
    f.startsWith('packages/records/src/') ||
    (f.startsWith('packages/records/test/') && !f.startsWith('packages/records/test/contract/'));
  finish(
    changed.filter((f) => !allowed(f)).map((f) => `${f} is outside packages/records/src and packages/records/test: a step before the merge leaves it alone`),
    `${changed.length} changed file(s), all inside packages/records or autobuild`,
  );
}

/** One file per thing group 2 stands on; the numbers and names come from the tracks' own plans. */
const BRINGS = {
  TS6A: ['packages/db/src/registry.ts', 'packages/db/src/seal.ts', 'packages/db/migrations/platform/3000_database_registry.sql', 'packages/db/migrations/tenant/3001_hosting.sql', 'packages/db/test/multi.ts'],
  TS6B: ['packages/db/src/create.ts', 'packages/db/src/hosts/index.ts', 'packages/db/src/hosts/neon-api.ts', 'packages/db/src/migrate-targets.ts', 'packages/db/migrations/platform/3010_database_versions.sql', 'tools/db/create.mjs'],
  TS6D: ['packages/db/src/copy/bulk.ts', 'packages/db/src/copy/verify.ts', 'packages/db/src/copy/open.ts', 'packages/db/migrations/platform/3030_tenant_moves.sql', 'tools/db/move.mjs'],
  T11F: ['packages/server-admin/src/lifecycle/delete.ts', 'packages/server-admin/src/lifecycle/branch.ts', 'packages/db/migrations/platform/1130_lifecycle_ops.sql', 'packages/db/migrations/tenant/1135_purge_batch.sql'],
};

function ready() {
  const bad = [];
  for (const [track, files] of Object.entries(BRINGS)) {
    for (const f of files) if (!existsSync(at(f))) bad.push(`${f} is missing: track ${track} is not merged into this branch, or named it differently (autobuild/steps/after-merge-check.md)`);
  }
  finish(bad, 'TS6A, TS6B, TS6D and T11F are in this branch');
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
  const out = `.tmp/ts6e-tests-${process.pid}.json`;
  const env = { ...process.env, ERP_SLOW_TESTS: '1' };
  // Nothing is created at a real host, whatever the environment holds.
  delete env.NEON_API_KEY;
  delete env.ERP_LIVE;
  const run = spawnSync('pnpm', ['exec', 'vitest', 'run', ...wanted.map((w) => w.file), '--reporter=default', '--reporter=json', `--outputFile.json=${out}`], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    env,
  });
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
    if (good < min) bad.push(`${file}: ${good} passed, at least ${min} expected`);
  }
  finish(bad, `${passed} test(s) of ${wanted.length} file(s) passed, none skipped`);
}

function frozen() {
  if (git('rev-parse', '--is-shallow-repository').trim() === 'true') git('fetch', '--unshallow', '-q', 'origin');
  const run = spawnSync('node', ['tools/checks/frozen.mjs', '--reviewed'], { cwd: root, encoding: 'utf8' });
  finish(run.status === 0 ? [] : [`${run.stdout}${run.stderr}`.trim() || `frozen.mjs exited ${run.status}`], 'every frozen contract file is reviewed');
}

/** `erp_db_copy_<hex>` is what host `local` calls the database of a copy: gone once its test ended. */
async function leftovers() {
  const { psql } = await import(at('tools/db/lib.mjs'));
  const left = psql(`select datname from pg_database where datname like 'erp\\_db\\_copy\\_%' order by 1`, { db: 'postgres' }).split('\n').filter(Boolean);
  finish(left.map((name) => `the database ${name} was left on the local server`), 'no database of a restored copy is left');
}

const SUITE = 'restored-copies';
const MUST_RUN = [
  'packages/records/test/copy-back',
  'packages/db/test/restored-copy',
  'packages/server-admin/test/restored-copies',
  'packages/server-admin/test/restore/past.slow.test.ts',
  'packages/server/test/isolation/restored-copies.slow.test.ts',
  'tools/db/test/restored-copy',
];

/** The seconds the suite may take on the build machine (TS6ES11a); its timeout is 1.5 times that. */
const BUDGET_S = 400;

function suiteProblems() {
  const bad = [];
  const list = JSON.parse(text('tools/accept/suites.json')).suites;
  const entries = JSON.parse(text('docs/acceptance/suites.json') ?? '[]');
  const suite = list.find((s) => s.id === SUITE);
  if (!suite) bad.push(`tools/accept/suites.json has no suite "${SUITE}"`);
  else {
    if (!suite.command.startsWith('ERP_SLOW_TESTS=1 pnpm test ')) bad.push(`suite ${SUITE}: its command must start with "ERP_SLOW_TESTS=1 pnpm test"`);
    const words = suite.command.split(/\s+/).slice(3);
    for (const p of MUST_RUN) if (!words.includes(p)) bad.push(`suite ${SUITE} does not run ${p}`);
    for (const p of words) if (!existsSync(at(p))) bad.push(`suite ${SUITE}: ${p} does not exist, and vitest would leave it out without a word`);
    const entry = entries.find((e) => e.id === SUITE);
    if (entry?.result !== 'pass') bad.push(`docs/acceptance/suites.json has no "pass" for ${SUITE}`);
    else {
      if (entry.seconds > BUDGET_S) bad.push(`suite ${SUITE} took ${Math.round(entry.seconds)} s, over its budget of ${BUDGET_S} s`);
      if (suite.timeout < entry.seconds * 1.5) bad.push(`suite ${SUITE}: its timeout ${suite.timeout} s is under 1.5 times the measured ${entry.seconds} s`);
    }
  }
  // The caps of autobuild/CHAIN.md, "Room in the acceptance time budget": never raised.
  const core = list.filter((s) => !s.extras).reduce((n, s) => n + s.timeout, 0);
  const all = list.reduce((n, s) => n + s.timeout, 0);
  if (core > 12600) bad.push(`the core suites add up to ${core} s, over 12,600`);
  if (all > 16200) bad.push(`all suites add up to ${all} s, over 16,200`);
  // No suite of main is lost and no floor is changed.
  const main = JSON.parse(git('show', `${base()}:tools/accept/suites.json`)).suites;
  for (const old of main) {
    const now = list.find((s) => s.id === old.id);
    if (!now) bad.push(`suite ${old.id} of main is gone`);
    else if (now.minPassed !== old.minPassed || now.command !== old.command) bad.push(`suite ${old.id}: its command or minPassed changed`);
    else if (now.timeout > old.timeout) bad.push(`suite ${old.id}: its timeout was raised`);
  }
  return { bad, entries, core, all };
}

function room() {
  const { bad, core, all } = suiteProblems();
  finish(bad, `${SUITE} is inside its budget; ${core} s core, ${all} s with the extras`);
}

function suites() {
  const { bad, entries } = suiteProblems();
  const since = Number(git('log', '-1', '--format=%ct')) * 1000;
  for (const id of [SUITE, 'copy', 'hosts', 'test:legacy', 'kpi:k1', 'kpi:k2', 'kpi:k4', 'check:selftest', 'frozen:reviewed', 'e2e-gate:reviewed', 'test:e2e', 'test:a11y']) {
    const entry = entries.find((e) => e.id === id);
    if (entry?.result !== 'pass') bad.push(`docs/acceptance/suites.json has no "pass" for ${id}`);
    else if (!(Date.parse(entry.at) >= since)) bad.push(`${id} was last run before the last commit`);
  }
  for (const id of ['kpi:k3', 'kpi:k5', 'kpi:k6', 'kpi:k7']) {
    const entry = entries.find((e) => e.id === id);
    if (!entry || !(Date.parse(entry.at) >= since)) bad.push(`${id} was not run in this step`);
  }
  finish(bad, 'every suite of the step is recorded as passed, every reading was taken');
}

const SECURITY = 'autobuild/reports/TS6E-security-review.md';
const MUST_READ = [
  'packages/api-contract-admin/src/roles.ts',
  'packages/server-admin/src/procedures/restored-copies.ts',
  'packages/db/src/restored-copy.ts',
  'packages/db/src/create.ts',
  'packages/server-admin/src/restore/neon.ts',
  'packages/server-admin/src/lifecycle/delete.ts',
  'packages/server-admin/src/fleet/alert-rules.ts',
  'packages/records/src/store/write-back.ts',
  'tools/db/restored-copy/copy-back.ts',
  'tools/db/restored-copy/expire.ts',
];

function findings(step) {
  const bad = [];
  const review = text(SECURITY);
  if (review === null) finish([`${SECURITY} is missing: the orchestrator starts that review before this step (notes of autobuild/plan.json, "The security review")`], '');
  const own = text(`autobuild/reports/${step}.md`);
  if (own === null) finish([`autobuild/reports/${step}.md is missing`], '');
  for (const head of ['Read:', 'Findings:', 'Answers:', 'Not checked:']) {
    if (!new RegExp(`^#*\\s*${head}`, 'm').test(review)) bad.push(`${SECURITY} has no part "${head}"`);
  }
  for (const file of MUST_READ) if (!review.includes(file)) bad.push(`${SECURITY} does not say that ${file} was read`);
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

function docs() {
  const want = {
    'docs/ARCHITECTURE.md': ['track TS6E', 'platform.restored_copies', 'platform.restored_copy_backs', '3040', 'writeBackRecord', 'databases.restored_copies'],
    'docs/RUNBOOK.md': ['Make a restored copy of one tenant', 'Copy records back', 'Expire restored copies', 'pnpm db:restored-copy create', 'pnpm db:restored-copy copy-back', 'pnpm db:restored-copy expire'],
    'docs/HOWTO.md': ['pnpm db:restored-copy'],
    'docs/THREAT_MODEL.md': ['TS6E'],
    'docs/HUMAN_TODO.md': ['TS6E-1', 'pnpm db:restored-copy expire'],
    'docs/BUILD_REPORT.md': ['## Final build, track TS6E', 'KDB8'],
  };
  const bad = [];
  for (const [file, parts] of Object.entries(want)) {
    const body = text(file) ?? '';
    for (const p of parts) if (!body.includes(p)) bad.push(`${file} does not say "${p}"`);
    const removed = Number(git('diff', '--numstat', base(), '--', file).split('\t')[1] ?? 0);
    if (removed > 0) bad.push(`${file} lost or changed ${removed} line(s) of main; this track only adds lines`);
  }
  finish(bad, 'the lines of Q30.88 are there, no line of main was changed');
}

const commands = { early, ready, tests: () => tests(rest), frozen, leftovers, room, findings: () => findings(rest[0]), suites, docs };
if (!Object.hasOwn(commands, cmd ?? '')) {
  console.error(`usage: node autobuild/steps/ts6e-checks.mjs ${Object.keys(commands).join(' | ')}`);
  process.exit(2);
}
await commands[cmd]();
