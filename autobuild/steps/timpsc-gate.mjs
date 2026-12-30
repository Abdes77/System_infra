// Checks of track TIMPSC, written by the planning agent after the tool of track TIMPS. Nobody edits this file
// during the build (autobuild/RULES.md, builder rule 11); every step of the plan protects it.
// `node autobuild/steps/timpsc-gate.mjs <command>`: exits 1 with one line per problem, else 0.
//
// Long runs. They write their lines into autobuild/reports/<id>.md themselves, from the real exit code:
//   run-verify <id> [--detach]      prunes the test tenants, vacuums, counts them, runs `pnpm verify`, keeps the
//                                   record autobuild/reports/<id>.verify.json (commit, code, tests, exit code)
//   run <id> <what>... [--detach]   the same for any of verify, E2E, K6, one after another
//   wait <id>                       ends when the detached run of <id> has ended, and says how; first check of a step with a run
// Checks:
//   verify <id> [--final]   the record of <id> is a whole, green run of the code as it is now. In a review the code may
//                           differ when <id>.review.md names each file ("Changed after the full verify:"); --final never
//   ran <id> E2E|K6         the record of that run is green and of the code as it is now
//   owns <id>               the step changed only files of its own (OWNS) or named ones, and none of a step it shares its
//                           full run with (board order 159); the holder of a shared run may repair that step's files
//   owner <file>...         whether you may change this file now
//   groups                  the lists of OWNS against each other and against the briefs
//   red                     with TIMPSC_CASES=all every case of `suggest` is there and fails for the missing procedure
//   cases                   isolation/intake.test.ts passes, with every case of `suggest` in it, and the switch is gone
//   load <id>               the K6 row of <id> against the limits; its first load also against the base (SPEC section 6)
//   chunks <part>...        after `pnpm bundle:report`: the first load, and the size of page, files, match, read
//   room before|after|walk  runs the two old browser specs, or the walk, once and keeps the seconds of their tests
//   room                    the old specs became at least as much shorter as the walk is long; the walk is one test
//   report <id> <label>...  the report holds a line starting with each label
//   owed | undo | untouched | deleted
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = resolve(new URL('../..', import.meta.url).pathname);
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const [cmd, ...rest] = args.filter((a) => !a.startsWith('--'));
const bad = [];
const at = (rel) => join(root, rel);
const read = (rel) => (existsSync(at(rel)) ? readFileSync(at(rel), 'utf8') : '');
const json = (rel) => {
  try {
    return JSON.parse(read(rel));
  } catch {
    return null;
  }
};
const run = (file, argv, opts = {}) =>
  spawnSync(file, argv, { cwd: root, encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024, ...opts });
const lines = (text) => text.split('\n').filter(Boolean);
/** The lines git prints; a git that fails is a problem, never an empty answer. */
const git = (...argv) => {
  const done = run('git', ['-c', 'core.quotePath=false', ...argv]);
  if (done.status !== 0) bad.push(`git ${argv.join(' ')}: ${(done.stderr ?? '').trim()}`);
  return lines(done.stdout ?? '');
};
const finish = () => {
  if (bad.length) {
    console.error(bad.join('\n'));
    process.exit(1);
  }
  console.log(`timpsc-gate ${cmd}: ok`);
  process.exit(0);
};

// ---------- which step owns which file ----------

const S = 'packages/server/src';
const T = 'packages/server/test';
const C = 'packages/api-contract/src/contract/intake';
const A = 'apps/client/src';
const D = `${A}/views/settings/data-imports`;
const L = 'packages/i18n/locales/';
const SHOTS = 'e2e/pictures/timpsc.shots.ts';
/** The steps in their order, by the full run that covers them: the last step of each group holds it. */
const GROUPS = [
  ['TIMPSCS01'], ['TIMPSCS02'], ['TIMPSCS03'], ['TIMPSCS04'], ['TIMPSCS05'], ['TIMPSCS06a'], ['TIMPSCS06b'], ['TIMPSCS07'], ['TIMPSCS08'],
  ['TIMPSCS09', 'TIMPSCS10'],
];
/** A path that ends in `/` is the folder with all that is in it. */
const OWNS = {
  TIMPSCS01: [
    `${C}/codes.ts`, `${C}/plan.ts`, 'packages/api-contract/package.json', `${S}/procedures/intake/plan.ts`, `${S}/intake/store.ts`,
    `${T}/intake/codes.test.ts`, `${T}/intake/settled.test.ts`, `${T}/intake/open.test.ts`,
    `${T}/isolation/intake.test.ts`, `${T}/isolation/intake-cases/suggest.ts`,
  ],
  TIMPSCS02: [
    'packages/intake/src/propose.ts', 'packages/intake/src/index.ts', 'packages/intake/test/surface.test.ts',
    'packages/intake/test/propose-field.test.ts', `${C}/plan.ts`, `${S}/intake/suggest.ts`, `${S}/intake/store.ts`,
    `${S}/procedures/intake/plan.ts`, `${S}/assistant/rules/intake.ts`, `${T}/isolation-inputs/intake.ts`, `${T}/billing-stage/matrix.test.ts`,
    `${T}/intake/suggest.test.ts`, `${T}/intake/suggest-refusals.test.ts`, `${T}/intake/suggest.slow.test.ts`,
    `${T}/isolation/intake.test.ts`, `${T}/isolation/intake-cases/suggest.ts`, `${C}/codes.ts`, `${T}/intake/codes.test.ts`,
    `${T}/intake/open.test.ts`,
  ],
  TIMPSCS03: [
    'packages/ui/src/components/file-drop.tsx', 'packages/ui/src/components/step-nav.tsx', 'packages/ui/src/index.ts',
    'packages/ui/test/file-drop.test.tsx', 'packages/ui/test/step-nav.test.tsx', 'packages/runtime/src/files/send.ts',
    'packages/runtime/src/assistant/files.ts', 'packages/runtime/src/index.ts', 'packages/runtime/test/files/send.test.ts',
  ],
  TIMPSCS04: [
    `${A}/screens/settings.data-imports.tsx`, `${A}/views/settings/data-imports.tsx`, `${D}/access.ts`, `${D}/queries.ts`, `${D}/List.tsx`,
    `${D}/Options.tsx`, `${D}/Frame.tsx`, `${D}/steps.ts`, `${D}/refusals.ts`, `${D}/Runs.tsx`, `${D}/active-run.ts`, L, 'packages/i18n/src/init.ts',
    `${S}/procedures/intake/index.ts`, `${S}/assistant/rules/intake.ts`, `${T}/shell/entries.test.ts`, 'apps/client/test/shell-of.ts',
    'apps/client/test/data-imports.test.tsx', 'apps/client/test/data-imports-words.test.ts', 'apps/client/test/data-imports-fakes.ts',
    'apps/client/test/data-imports-run.test.tsx', SHOTS, 'tools/e2e/reset.mjs',
  ],
  TIMPSCS05: [
    `${A}/views/settings/parts/LeaveGuard.tsx`, `${A}/views/settings/scheduling/leave.tsx`, `${A}/views/settings/scheduling.tsx`, `${D}/Frame.tsx`, SHOTS,
    `${D}/Files.tsx`, `${D}/files/`, `${D}/steps.ts`, `${D}/refusals.ts`, L, 'apps/client/test/data-imports-files.test.tsx',
    'apps/client/test/data-imports-fakes.ts',
  ],
  TIMPSCS06a: [
    'apps/client/package.json', 'pnpm-lock.yaml', `${D}/match/changes.ts`, `${D}/match/sureness.ts`, 'apps/client/test/data-imports-changes.test.ts',
    'apps/client/test/data-imports-sureness.test.ts',
  ],
  TIMPSCS06b: [
    `${D}/Match.tsx`, `${D}/match/`, `${D}/steps.ts`, `${D}/refusals.ts`, L,
    'apps/client/test/data-imports-match.test.tsx', 'apps/client/test/data-imports-fakes.ts', SHOTS,
  ],
  TIMPSCS07: [
    `${D}/ReadDrawer.tsx`, `${D}/Match.tsx`, `${D}/match/`, `${D}/refusals.ts`, L, 'apps/client/test/data-imports-read.test.tsx',
    'apps/client/test/data-imports-ai.test.tsx', 'apps/client/test/data-imports-fakes.ts', SHOTS,
  ],
  TIMPSCS08: [
    `${D}/`, `${A}/router.tsx`, L, `${T}/intake/settings.test.ts`, 'e2e/extras/data-imports-start.spec.ts', 'e2e/data-from-outside.spec.ts',
    'e2e/a11y/data-in.spec.ts', 'e2e/README.md', 'e2e/extras/data-imports-helper.ts', SHOTS,
    'apps/client/test/data-imports-other-user.test.tsx', 'apps/client/test/data-imports-ai-link.test.tsx',
  ],
  TIMPSCS09: [
    `${D}/Runs.tsx`, `${D}/undo/`, `${D}/refusals.ts`, L, 'apps/client/test/data-imports-undo.test.tsx', `${C}/codes.ts`, `${T}/intake/codes.test.ts`,
  ],
  TIMPSCS10: ['tools/test/count-baseline.json'],
};
const covers = (own, file) => (own.endsWith('/') ? file.startsWith(own) : file === own);
const ownersOf = (file) => Object.keys(OWNS).filter((id) => OWNS[id].some((own) => covers(own, file)));

// ---------- the code as it is, and the last full run ----------

const CODE = ['packages', 'apps', 'tools', 'templates', 'e2e', 'package.json', 'pnpm-lock.yaml'];
const isCode = (file) => CODE.some((c) => file === c || file.startsWith(`${c}/`));
/** Every code file that is not as in commit `from`: its hash now, null for one that is gone. */
function codeSince(from) {
  const present = CODE.filter((c) => existsSync(at(c)));
  const names = new Set([
    ...git('diff', '--name-only', '--no-renames', from, '--', ...present),
    ...git('ls-files', '--others', '--exclude-standard', '--', ...present),
  ]);
  const here = [...names].filter((f) => existsSync(at(f)));
  const hashed = here.length ? run('git', ['hash-object', '--stdin-paths'], { input: `${here.join('\n')}\n` }) : { status: 0, stdout: '' };
  if (hashed.status !== 0) bad.push(`git hash-object: ${hashed.stderr}`);
  const hashes = lines(hashed.stdout);
  const out = {};
  for (const f of [...names].sort()) out[f] = here.includes(f) ? hashes[here.indexOf(f)] : null;
  return out;
}
const differing = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => a[f] !== b[f]).sort();
const recordOf = (id, what = 'verify') => json(`autobuild/reports/${id}.${what}.json`);
/** The files whose content is not what the run of `record` saw. */
const changedAfter = (record) => differing(record.files, codeSince(record.head));
const current = () => json('autobuild/state.json')?.current ?? {};
const ID = /^TIMPSCS\d+[a-z]?$/;
const head = () => git('rev-parse', 'HEAD')[0];

/** The newest green full run whose commit is in this branch. */
function lastRun() {
  const dir = 'autobuild/reports';
  const all = (existsSync(at(dir)) ? readdirSync(at(dir)) : [])
    .filter((f) => /^TIMPSCS\w+\.verify\.json$/.test(f))
    .map((f) => json(`${dir}/${f}`))
    .filter((r) => r && r.exit === 0 && r.changedDuring.length === 0)
    .filter((r) => run('git', ['merge-base', '--is-ancestor', r.head, 'HEAD']).status === 0);
  return all.sort((a, b) => a.startedAt - b.startedAt).at(-1) ?? null;
}
const since = (record) => (record ? `${record.head}..HEAD` : 'HEAD');
/** The step of a commit's subject when no full run has seen that commit: the run's own build was seen, its review not. */
const openStep = (subject, record) => {
  const [, id, what] = /^(TIMPSCS\d+[a-z]?): (.*)$/.exec(subject) ?? [];
  return !id || (record?.id === id && what !== 'review') ? null : id;
};
const openStepsOf = (file, record) => [
  ...new Set(git('log', '--no-merges', '--format=%s', since(record), '--', file).map((s) => openStep(s, record)).filter(Boolean)),
];
/** Steps a full run has covered whole, their own code included. */
function closedSteps(record) {
  if (!record) return new Set();
  const seen = git('log', '--no-merges', '--format=%s', record.head).map((s) => /^(TIMPSCS\d+[a-z]?): /.exec(s)?.[1]);
  return new Set([...seen.filter(Boolean), record.id]);
}
/**
 * Why step `id` may not change `file` now, or null. Only steps that share a run stand in each other's way: what a review
 * of an earlier group changed is covered by this group's own run. The holder of a shared run is the last
 * of its group and has to be able to repair what is red, so it may change files of the steps it closes, and no others.
 */
function refusal(id, file, record) {
  const group = GROUPS.find((g) => g.includes(id)) ?? [];
  if (group.length > 1 && group.at(-1) === id)
    return group.some((g) => OWNS[g].some((own) => covers(own, file))) || openStepsOf(file, record).some((o) => o !== id && group.includes(o)) ? null : `${file}: ${id} repairs files of ${group.slice(0, -1).join(', ')} only`;
  const others = openStepsOf(file, record).filter((o) => o !== id && group.includes(o));
  if (others.length) return `${file}: ${others.join(', ')} changed it since the last full run`;
  if (OWNS[id].some((own) => covers(own, file))) return null;
  const closed = closedSteps(record);
  const theirs = ownersOf(file).filter((o) => o !== id && group.includes(o) && !closed.has(o));
  return theirs.length ? `${file}: belongs to ${theirs.join(', ')} of the same full run` : null;
}
const FIRST = 'STATUS: BLOCKED, "Not mine: <file>" with the exact change (steps/_common.md, "A file that is not yours")';

// ---------- the reports ----------

const reportPath = (id) => `autobuild/reports/${id}.md`;
/** Puts `text` in place of the line of `label`, or at the end. */
function setLine(id, label, text) {
  const kept = read(reportPath(id)).split('\n').filter((l) => !l.startsWith(`${label}:`));
  while (kept.length && kept.at(-1) === '') kept.pop();
  writeFileSync(at(reportPath(id)), `${[...kept, ...(text === null ? [] : [`${label}: ${text}`])].join('\n')}\n`);
}

// ---------- the long runs ----------

const DBS = ['erp_test', 'erp_test_platform', 'erp_test_tenant', 'erp_test_tenant_b'];
async function tenants(vacuum) {
  const { psql } = await import(new URL('../../tools/db/lib.mjs', import.meta.url));
  const there = new Set(psql('select datname from pg_database').split('\n'));
  let n = 0;
  for (const db of DBS.filter((d) => there.has(d))) {
    if (vacuum) psql('vacuum analyze', { db });
    if (psql("select to_regclass('platform.tenants') is not null", { db }) === 't')
      n += Number(psql('select count(*) from platform.tenants', { db }));
  }
  return n;
}
const KINDS = {
  verify: { argv: ['verify'], label: 'Verify' },
  E2E: { argv: ['test:e2e'], label: 'E2E' },
  K6: { argv: ['kpi:k6', '--gate'], label: 'K6' },
};
const jobPath = (id) => `.tmp/timpsc-job-${id}.json`;
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** What of vitest's report counts: is it of this run, whole and green. */
function suiteOf(startedAt) {
  const file = '.tmp/verify/vitest.json';
  const suite = existsSync(at(file)) && statSync(at(file)).mtimeMs >= startedAt ? json(file) : null;
  if (!suite || Number(suite.startTime) < startedAt - 1000) return { tests: null, success: false, failed: [] };
  const failed = (suite.testResults ?? []).flatMap((f) => {
    const names = (f.assertionResults ?? []).filter((t) => t.status === 'failed').map((t) => `${f.name.replace(`${root}/`, '')} > ${t.fullName}`);
    return names.length === 0 && f.status === 'failed' ? [`${f.name.replace(`${root}/`, '')} (the file itself)`] : names;
  });
  return { tests: Number(suite.numTotalTests ?? 0), success: suite.success === true, failed };
}

function oneRun(id, what, counted) {
  const { argv, label } = KINDS[what];
  const log = `.tmp/timpsc-${id}-${what}.log`;
  if (what === 'verify') rmSync(at('.tmp/verify/vitest.json'), { force: true });
  const before = { head: head(), files: codeSince('HEAD') };
  const startedAt = Date.now();
  const fd = openSync(at(log), 'w');
  const done = spawnSync('pnpm', argv, {
    cwd: root, stdio: ['ignore', fd, fd], env: { ...process.env, K6_STEP: id },
  });
  closeSync(fd);
  const seconds = Math.round((Date.now() - startedAt) / 1000);
  const exit = done.status ?? 1;
  const record = {
    id, what, ...before, startedAt, seconds, exit, tenants: counted, log,
    changedDuring: head() === before.head ? differing(before.files, codeSince('HEAD')) : ['HEAD'],
  };
  let text = `exit ${exit} in ${seconds} s`;
  if (what === 'verify') {
    Object.assign(record, suiteOf(startedAt));
    if (existsSync(at('.tmp/verify/vitest.json'))) writeFileSync(at(`.tmp/timpsc-verify-${id}.json`), read('.tmp/verify/vitest.json'));
    const red = record.failed.slice(0, 20).join('; ') || `no failing test in the report; the end of ${log} says why`;
    setLine(id, 'Verify failed', exit === 0 ? null : red);
    if (record.tests !== null) text += `, ${record.tests} tests`;
  }
  if (what === 'K6') {
    record.reading = rowsOfK6().filter((r) => r.step === id).at(-1) ?? null;
    text += record.reading ? `, navigation p95 ${record.reading.nav} ms, first load ${record.reading.shell} kB` : ', no reading';
  }
  writeFileSync(at(`autobuild/reports/${id}.${what}.json`), `${JSON.stringify(record, null, 1)}\n`);
  setLine(id, label, text);
  console.log(`${label}: ${text}`);
  return exit;
}

async function runAll(id, whats) {
  const wrong = whats.filter((w) => !KINDS[w]);
  if (!ID.test(id ?? '') || !OWNS[id]) bad.push(`"${id}" is no step of this track`);
  if (!whats.length || wrong.length) bad.push(`nothing to run, or unknown: ${wrong.join(', ')}`);
  if (bad.length) finish();
  if (!/^STATUS: DONE\b/.test(read(reportPath(id)))) bad.push(`${reportPath(id)}: write the report first (STATUS: DONE)`);
  mkdirSync(at('.tmp'), { recursive: true });
  for (const f of readdirSync(at('.tmp')).filter((n) => /^timpsc-job-.*\.json$/.test(n))) {
    const job = json(`.tmp/${f}`);
    if (job && !job.done && job.pid !== process.pid && alive(job.pid)) bad.push(`the run of ${job.id} is still at work (pid ${job.pid}); nothing runs beside it`);
  }
  // A run in the name of a step that is not the current one closes what is committed, so nothing else may lie in the tree.
  if (current().id !== id) for (const f of Object.keys(codeSince('HEAD'))) bad.push(`${f} is not committed, and ${id} is not the current step`);
  if (bad.length) finish();
  const job = { id, whats, pid: process.pid, started: new Date().toISOString(), done: false };
  if (flags.has('--detach')) {
    const fd = openSync(at(`.tmp/timpsc-${id}.log`), 'w');
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'run', id, ...whats], { cwd: root, detached: true, stdio: ['ignore', fd, fd] });
    writeFileSync(at(jobPath(id)), JSON.stringify({ ...job, pid: child.pid }));
    child.unref();
    console.log(`${whats.join(', ')} of ${id} is at work (pid ${child.pid}). Now end. The session waits with: node autobuild/steps/timpsc-gate.mjs wait ${id}`);
    process.exit(0);
  }
  writeFileSync(at(jobPath(id)), JSON.stringify(job));
  const results = {};
  let error = null;
  try {
    for (const w of whats) {
      setLine(id, KINDS[w].label, null);
      rmSync(at(`autobuild/reports/${id}.${w}.json`), { force: true });
    }
    for (const [file, ...argv] of [
      ['node', 'tools/db/ensure.mjs'],
      ['pnpm', 'exec', 'tsx', 'tools/db/prune-test-tenants.mjs', '--all'],
    ]) {
      if (argv[1] === 'tsx') results.before = await tenants(false);
      const done = run(file, argv);
      if (done.status !== 0) throw new Error(`${argv.join(' ')}: ${`${done.stdout ?? ''}${done.stderr ?? ''}`.trim().slice(-600)}`);
    }
    results.after = await tenants(true);
    setLine(id, 'Tenants', `${results.before} -> ${results.after}`);
    for (const w of whats) results[w] = oneRun(id, w, { before: results.before, after: results.after });
  } catch (e) {
    error = String(e.message ?? e);
    bad.push(`the run did not begin or was cut off: ${error}`);
  }
  writeFileSync(at(jobPath(id)), JSON.stringify({ ...job, done: true, results, error }));
  for (const w of whats) if (results[w]) bad.push(`${w}: exit ${results[w]}, see .tmp/timpsc-${id}-${w}.log`);
  finish();
}

async function waitFor(id) {
  for (;;) {
    const job = json(jobPath(id));
    if (!job) {
      // Another container, for example in the review: the record in the tree says that the run ended, `verify` says how.
      const done = Object.keys(KINDS).filter((w) => recordOf(id, w));
      if (done.length) console.log(`no run of ${id} is at work here; recorded: ${done.join(', ')}`);
      else bad.push(`no run of ${id} was started`);
      return;
    }
    if (job.done) {
      if (job.error) bad.push(job.error);
      for (const w of job.whats) console.log(`${w}: ${job.results[w] === undefined ? 'not run' : `exit ${job.results[w]}`}`);
      return;
    }
    if (!alive(job.pid)) {
      // It may have ended between the two readings.
      if (json(jobPath(id))?.done) continue;
      bad.push(`the run of ${id} died without an end (pid ${job.pid}); nothing was recorded, start it again`);
      return;
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
}

/** The record of a run against its line in the report and against the code of now. */
function judge(id, what, final) {
  const record = recordOf(id, what);
  if (!record) return void bad.push(`autobuild/reports/${id}.${what}.json is missing: node autobuild/steps/timpsc-gate.mjs run ${id} ${what} --detach`);
  const label = KINDS[what].label;
  const said = read(reportPath(id)).split('\n').filter((l) => l.startsWith(`${label}:`));
  if (said.length !== 1 || !said[0].startsWith(`${label}: exit ${record.exit} in ${record.seconds} s`))
    bad.push(`${reportPath(id)}: the line "${label}:" is not the one the run wrote (exit ${record.exit} in ${record.seconds} s)`);
  if (record.exit !== 0) bad.push(`${what} is red: exit ${record.exit}. ${(record.failed ?? []).slice(0, 20).join('; ')} (log: ${record.log})`);
  if (record.changedDuring.length) bad.push(`changed while ${what} ran, so it proves nothing: ${record.changedDuring.join(', ')}`);
  const changed = changedAfter(record);
  if (!changed.length) return record;
  const now = current();
  if (final || now.id !== id || now.phase !== 'review') {
    bad.push(`changed after ${what} of ${id}, so run it once more: ${changed.join(', ')}`);
    return record;
  }
  const review = read(`autobuild/reports/${id}.review.md`).split('\n');
  const named = review.filter((l) => l.startsWith('Changed after the full verify:')).join('\n');
  for (const f of changed) if (!named.includes(f)) bad.push(`${id}.review.md: the line "Changed after the full verify:" does not name ${f}`);
  if (!review.some((l) => /^Rerun: \S/.test(l))) bad.push(`${id}.review.md lacks the line "Rerun:" with the commands run after the change`);
  return record;
}

const SUITE = `${T}/isolation/intake.test.ts`;
/** The cases of `intake-cases/suggest.ts`, as the brief of S01 numbers them. */
const CASES = [1, 2, 3, 4, 5, 6, 7];
/** The rows of docs/KPI_LOG.md that this track wrote for K6, in their order. */
function rowsOfK6() {
  return read('docs/KPI_LOG.md').split('\n').flatMap((l) => {
    const [, step, nav, shell] = /^\| [\d-]+ \| (TIMPSC[\w-]*) \| K6 \| navigation p95 ([\d.]+) ms; shell ([\d.]+) kB/.exec(l) ?? [];
    return step ? [{ step, nav: Number(nav), shell: Number(shell) }] : [];
  });
}
/** What may be sent for a part of the page beside the first load, in kB gzip (SPEC section 6). */
const PARTS = {
  page: ['src/screens/settings.data-imports.tsx', 15], files: ['src/views/settings/data-imports/Files.tsx', 15],
  match: ['src/views/settings/data-imports/Match.tsx', 35], read: ['src/views/settings/data-imports/ReadDrawer.tsx', 80],
};
/**
 * The first reading of the track; after a merge of main the row of that main, for other tracks' code comes with it.
 * Only its first load is a base: a size does not vary, a time does.
 */
const baseRow = () => rowsOfK6().filter((r) => r.step === 'TIMPSC-main').at(-1) ?? rowsOfK6().find((r) => r.step === 'TIMPSCS03');
/** Judges a first load against the base (SPEC section 6). */
function judgeShell(kB) {
  const base = baseRow();
  if (!base) return void bad.push('docs/KPI_LOG.md has no K6 row of TIMPSCS03, the first reading');
  console.log(`first load ${base.shell} -> ${kB} kB`);
  if (!(kB < 350) || kB > base.shell + 0.3 + 1e-9) bad.push(`first load ${kB} kB: at most ${(base.shell + 0.3).toFixed(2)} and under 350`);
}

// ---------- the room of the browser walk ----------

const ROOM = 'TIMPSCS08';
const OLD = ['e2e/data-from-outside.spec.ts', 'e2e/a11y/data-in.spec.ts'];
const WALK = ['e2e/extras/data-imports-start.spec.ts'];
const ROOMS = { before: OLD, after: OLD, walk: WALK };
const roomPath = (what) => `autobuild/reports/${ROOM}.room-${what}.json`;
const hashesOf = (files) => files.map((f) => (existsSync(at(f)) ? git('hash-object', f)[0] : null));
/** The old specs as they were before the first commit of the step. */
function hashesBefore() {
  const own = git('log', '--no-merges', '--extended-regexp', `--grep=^${ROOM}: `, '--format=%H');
  return OLD.map((f) => git('rev-parse', `${own.length ? `${own.at(-1)}~1` : 'HEAD'}:${f}`)[0]);
}
/** Runs the specs once and keeps what Playwright says: the seconds of the tests themselves, not of the start. */
function runRoom(what) {
  const files = ROOMS[what];
  const hashes = hashesOf(files);
  if (hashes.includes(null)) return void bad.push(`${files[hashes.indexOf(null)]} is missing`);
  if (what === 'before' && hashes.join() !== hashesBefore().join()) return void bad.push('the old specs are changed already: "before" is read on them as they were');
  mkdirSync(at('.tmp'), { recursive: true });
  const out = `.tmp/timpsc-room-${what}.json`;
  rmSync(at(out), { force: true });
  const done = run('pnpm', ['test:e2e', ...files, '--reporter=json'], { env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: at(out) } });
  const report = json(out);
  if (!report) return void bad.push(`room ${what}: no report of Playwright. ${`${done.stdout ?? ''}${done.stderr ?? ''}`.trim().slice(-600)}`);
  const specs = (suite) => [...(suite.specs ?? []), ...(suite.suites ?? []).flatMap(specs)];
  const tests = (report.suites ?? []).flatMap(specs).flatMap((s) => (s.tests ?? []).map((t) => ({ title: s.title, status: t.status, ms: (t.results ?? []).reduce((n, x) => n + x.duration, 0) })));
  const record = { what, files, hashes, exit: done.status ?? 1, seconds: Math.round(tests.reduce((n, t) => n + t.ms, 0) / 100) / 10, tests };
  writeFileSync(at(roomPath(what)), `${JSON.stringify(record, null, 1)}\n`);
  console.log(`room ${what}: ${record.seconds} s, ${tests.length} tests, exit ${record.exit}`);
  if (record.exit !== 0) bad.push(`room ${what}: exit ${record.exit}`);
}
function judgeRoom() {
  const got = Object.fromEntries(Object.keys(ROOMS).map((w) => [w, json(roomPath(w))]));
  for (const w of Object.keys(ROOMS)) {
    const seen = got[w];
    if (!seen) bad.push(`${roomPath(w)} is missing: node autobuild/steps/timpsc-gate.mjs room ${w}`);
    else {
      if (seen.exit !== 0 || !seen.tests.length || seen.tests.some((t) => t.status !== 'expected')) bad.push(`room ${w}: not every test ran and passed`);
      const now = w === 'before' ? hashesBefore() : hashesOf(ROOMS[w]);
      if (seen.hashes.join() !== now.join()) bad.push(`room ${w}: the specs are not those that ran, so run it once more`);
    }
  }
  if (bad.length) return;
  const { before, after, walk } = got;
  console.log(`room: ${before.seconds} s -> ${after.seconds} s, the walk ${walk.seconds} s`);
  if (walk.tests.length !== 1) bad.push(`the walk is ${walk.tests.length} tests, not one`);
  if (walk.seconds > 25) bad.push(`the walk takes ${walk.seconds} s, at most 25`);
  if (before.seconds - after.seconds < walk.seconds) bad.push(`the old specs are ${(before.seconds - after.seconds).toFixed(1)} s shorter, less than the ${walk.seconds} s of the walk`);
}
/** Runs test files and gives their tests, or null when there is no report. */
function testsOf(files, env = {}) {
  mkdirSync(at('.tmp'), { recursive: true });
  const file = `.tmp/timpsc-${cmd}.json`;
  rmSync(at(file), { force: true });
  run('pnpm', ['exec', 'vitest', 'run', ...files, '--reporter=json', `--outputFile=${file}`], { env: { ...process.env, ...env } });
  const report = json(file);
  if (!report) {
    bad.push(`${files.join(', ')} gave no report`);
    return null;
  }
  const results = report.testResults ?? [];
  for (const f of files) if (!results.some((r) => String(r.name).endsWith(f))) bad.push(`${f} did not run`);
  return { success: report.success === true, results, tests: results.flatMap((f) => f.assertionResults ?? []) };
}
const ofCase = (tests, n) =>
  tests.filter((t) => String(t.title).startsWith(`TIMPSC case ${n}:`) && (t.ancestorTitles ?? []).includes('attack cases: suggest'));
const allGreen = (seen, name) => {
  if (!seen.success) bad.push(`${name}: success is not true`);
  for (const f of seen.results) if (f.status === 'failed' && !(f.assertionResults ?? []).length) bad.push(`${f.name} did not load: ${String(f.message ?? '').slice(0, 300)}`);
  for (const t of seen.tests) if (t.status !== 'passed') bad.push(`${t.status}: ${t.fullName}`);
};

// ---------- the commands ----------

if (cmd === 'run-verify') await runAll(rest[0], ['verify']);
else if (cmd === 'run') await runAll(rest[0], rest.slice(1));
else if (cmd === 'wait') await waitFor(rest[0]);
else if (cmd === 'verify') {
  const record = judge(rest[0], 'verify', flags.has('--final'));
  if (record) {
    const known = run('git', ['show', 'HEAD:tools/test/count-baseline.json']);
    const floor = Math.floor(0.9 * Number(JSON.parse(known.stdout || '{}').tests ?? Number.NaN));
    if (!Number.isFinite(floor)) bad.push('tools/test/count-baseline.json gives no number of tests');
    else if (!(Number(record.tests) >= floor)) bad.push(`${record.tests} tests ran, fewer than ${floor}: not a whole run`);
    if (record.exit === 0 && record.success !== true) bad.push("vitest's report of that run is not a success, or is not of that run");
  }
} else if (cmd === 'ran') {
  if (!['E2E', 'K6'].includes(rest[1])) bad.push('ran <id> E2E|K6');
  else judge(rest[0], rest[1], true);
}
else if (cmd === 'owns') {
  const [id] = rest;
  if (!OWNS[id]) bad.push(`"${id}" is no step of this track`);
  else {
    const record = lastRun();
    const mine = new Set(current().id === id || !current().id ? Object.keys(codeSince('HEAD')) : []);
    for (const line of git('log', '--no-merges', '--format=%h %s', since(record))) {
      const [, hash, subject] = /^(\S+) (.*)$/.exec(line) ?? [];
      if (openStep(subject ?? '', record) === id) for (const f of git('show', '--no-renames', '--format=', '--name-only', hash)) if (isCode(f)) mine.add(f);
    }
    const named = ['', '.review'].flatMap((x) => read(`autobuild/reports/${id}${x}.md`).split('\n')).filter((l) => l.startsWith('Outside Owns:')).join('\n');
    for (const f of [...mine].sort()) {
      const why = refusal(id, f, record);
      if (why) bad.push(`${why}. Put it back, then ${FIRST}`);
      else if (!OWNS[id].some((own) => covers(own, f)) && !named.includes(f)) bad.push(`${f} is not in this step's list: name it with its reason on a line "Outside Owns:" of the report`);
    }
  }
} else if (cmd === 'owner') {
  const { id } = current();
  if (!OWNS[id]) bad.push('no step of this track is at work');
  else for (const f of rest) {
    const why = refusal(id, f, lastRun());
    if (why) bad.push(`no. ${why}. Change nothing there: ${FIRST}`);
    else console.log(`${f}: yes${OWNS[id].some((own) => covers(own, f)) ? '' : ', named with its reason on a line "Outside Owns:"'}`);
  }
} else if (cmd === 'groups') {
  for (const group of GROUPS)
    for (const [i, a] of group.entries())
      for (const b of group.slice(i + 1))
        for (const x of OWNS[a])
          for (const y of OWNS[b]) if (covers(x, y) || covers(y, x)) bad.push(`${a} and ${b} share a run and both own ${x}`);
  for (const id of Object.keys(OWNS)) {
    if (GROUPS.flat().filter((g) => g === id).length !== 1) bad.push(`${id} is not in exactly one group`);
    const brief = read(`autobuild/steps/${id}.md`);
    for (const own of OWNS[id]) if (!brief.includes(own.split('/').filter(Boolean).at(-1))) bad.push(`the brief of ${id} does not name ${own}`);
  }
} else if (cmd === 'load') {
  const [id] = rest;
  const mine = rowsOfK6().filter((r) => r.step === id);
  const now = mine.at(-1);
  if (!now) bad.push(`docs/KPI_LOG.md has no K6 row of ${id}: K6_STEP=${id} pnpm kpi:k6 --gate`);
  else {
    judgeShell(now.shell);
    // The difference is said, not judged: readings of one day on the same code lay 11.6 ms apart.
    console.log(`navigation p95 ${baseRow()?.nav} -> ${now.nav} ms (at most 150; the difference is reported only)`);
    if (!(now.nav <= 150)) bad.push(`navigation p95 ${now.nav} ms: at most 150. Look for the cause; do not measure until it is green`);
    if (mine.length > 1 && !read(reportPath(id)).split('\n').some((l) => /^K6 again: \S/.test(l)))
      bad.push(`${mine.length} readings of ${id} (${mine.map((r) => r.nav).join(', ')} ms): the report says why on a line "K6 again:"`);
  }
} else if (cmd === 'room') {
  if (!rest.length) judgeRoom();
  else if (ROOMS[rest[0]]) runRoom(rest[0]);
  else bad.push('room [before|after|walk]');
} else if (cmd === 'chunks') {
  const dist = 'apps/client/dist';
  const manifest = json(`${dist}/.vite/manifest.json`);
  if (!manifest || !rest.length || rest.some((p) => !PARTS[p])) bad.push(`chunks <${Object.keys(PARTS).join('|')}>..., after \`pnpm bundle:report\``);
  else {
    const shellKb = json(`${dist}/bundle-report.json`)?.shellKb;
    if (!Number.isFinite(shellKb)) bad.push(`${dist}/bundle-report.json gives no shellKb`);
    else judgeShell(shellKb);
    const reach = (keys, seen = new Set()) => {
      for (const k of keys) if (!seen.has(k)) reach(manifest[k]?.imports ?? [], seen.add(k));
      return seen;
    };
    const shell = reach(Object.keys(manifest).filter((k) => manifest[k].isEntry && !manifest[k].isDynamicEntry));
    const ours = (k) => k.includes('views/settings/data-imports') || k.includes('screens/settings.data-imports');
    // What another page asks for as well is not this page's: a table, a drawer, a dialog.
    const others = reach(Object.keys(manifest).filter((k) => manifest[k].isDynamicEntry && !ours(k)));
    for (const part of rest) {
      const [entry, most] = PARTS[part];
      if (!manifest[entry]?.isDynamicEntry) {
        bad.push(`${entry} is no chunk of its own`);
        continue;
      }
      const files = new Set([...reach([entry])].filter((k) => !shell.has(k) && !others.has(k)).flatMap((k) => [manifest[k].file, ...(manifest[k].css ?? [])]));
      const size = [...files].reduce((n, f) => n + gzipSync(readFileSync(at(`${dist}/${f}`)), { level: 9 }).length, 0) / 1000;
      console.log(`${part}: ${size.toFixed(2)} kB gzip of ${most} (${[...files].join(', ')})`);
      if (size > most) bad.push(`${part}: ${size.toFixed(2)} kB gzip, at most ${most}`);
    }
  }
} else if (cmd === 'report') {
  const [id, ...labels] = rest;
  const text = `\n${read(reportPath(id))}`;
  for (const label of labels) if (!text.includes(`\n${label}`)) bad.push(`${reportPath(id)} lacks a line starting "${label}"`);
} else if (cmd === 'red') {
  const seen = testsOf([SUITE], { TIMPSC_CASES: 'all' });
  if (seen) {
    for (const n of CASES) if (!ofCase(seen.tests, n).length) bad.push(`no test "TIMPSC case ${n}:" in "attack cases: suggest" with TIMPSC_CASES=all`);
    for (const t of seen.tests) {
      if (/^TIMPSC case \d+:/.test(t.title)) {
        const why = (t.failureMessages ?? []).join('\n');
        if (t.status !== 'failed') bad.push(`${t.status}, not failed, before the procedure is built, so it proves nothing: ${t.title}`);
        else if (!/\b404\b/.test(why) || !/intake\.plan\.suggest/.test(why)) bad.push(`fails for another reason than the missing procedure: ${t.title}: ${why.split('\n')[0].slice(0, 200)}`);
      } else if (t.status !== 'passed') bad.push(`${t.status}, and it is no case of this track: ${t.fullName}`);
    }
    if (!seen.tests.some((t) => /^TIMPS1 case /.test(t.title))) bad.push('no case of TIMPS1 ran');
  }
} else if (cmd === 'cases') {
  const seen = testsOf([SUITE]);
  if (seen) {
    allGreen(seen, SUITE);
    for (const n of CASES) if (!ofCase(seen.tests, n).some((t) => t.status === 'passed')) bad.push(`no passing "TIMPSC case ${n}:" in "attack cases: suggest"`);
  }
  for (const f of lines(run('grep', ['-rln', 'TIMPSC_CASES', T, '.env.example']).stdout ?? '')) bad.push(`${f} still names TIMPSC_CASES: every case runs always now`);
} else if (cmd === 'owed') {
  for (const id of ['TIMPSCS01', 'TIMPSCS02']) if (!lines(read('autobuild/FABLE_OWED.md')).some((l) => l.includes(`TIMPSC ${id}`))) bad.push(`autobuild/FABLE_OWED.md has no line "TIMPSC ${id}"`);
} else if (cmd === 'undo') {
  for (const f of [`${S}/intake/undo.ts`, `${S}/jobs/intake-undo.ts`, `${C}/undo.ts`]) if (!existsSync(at(f))) bad.push(`${f} is missing: merge main with TIMPS2 before this step`);
} else if (cmd === 'untouched') {
  const others = [
    'docs/contracts', ':(glob)packages/*/test/contract/**', `:(glob)${S}/intake/setup*.ts`, `${C}/setup.ts`, `${S}/procedures/intake/setup.ts`,
    `${S}/intake-setup`, `${S}/intake/undo.ts`, `${S}/jobs/intake-undo.ts`, `${S}/procedures/intake/undo.ts`, `${C}/undo.ts`,
    `${S}/intake/sources`, `${S}/intake/documents`, `${S}/intake/learned`, `${S}/intake/ai-map-answer.ts`, 'packages/intake/src/profile-plan.ts',
    'packages/intake-files', 'packages/db', 'packages/config/src/features.ts',
  ];
  for (const line of git('status', '--porcelain', '--', ...others)) bad.push(`not this track's to change: ${line.trim()}`);
  for (const line of git('log', '--no-merges', '--extended-regexp', '--grep=^TIMPSCS', '--format=%h %s', 'HEAD', '--', ...others)) bad.push(`a commit of this track changed what is not its own: ${line}`);
} else if (cmd === 'deleted') {
  for (const l of git('diff', '--name-status', '--diff-filter=D', 'origin/main...HEAD', '--', '.', ':!autobuild/archive', ':!autobuild/specs/TIMPSC')) bad.push(l);
} else bad.push(`unknown command ${cmd}`);
finish();
