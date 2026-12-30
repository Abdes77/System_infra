// Checks of track TIMPS, written by the planning agent. Nobody edits this file during the build
// (autobuild/RULES.md, builder rule 11); every step of the plan protects it.
// `node autobuild/steps/timps-gate.mjs <command>`: exits 1 with one line per problem, else 0.
//
// Long runs. They write their lines into autobuild/reports/<id>.md themselves, from the real exit code:
//   run-verify <id> [--detach]      prunes the test tenants, vacuums, counts them, runs `pnpm verify`, keeps the
//                                   record autobuild/reports/<id>.verify.json (commit, code, tests, exit code)
//   run <id> <what>... [--detach]   the same for any of verify, KIMP4, KIMP5, E2E, one after another
//   wait <id>                       ends when the detached run of <id> has ended, and says how
// Checks:
//   verify <id> [--final]   the record of <id> is a whole, green run of the code as it is now. In a review the code may
//                           differ when <id>.review.md names each file ("Changed after the full verify:"); --final never
//   owns <id>               the step changed only files of its own (OWNS), and none that another step changed since
//                           the last full run: steps that share a file do not share a run (board order 159)
//   owner <file>...         whether you may change this file now
//   groups                  the lists of OWNS against each other and against the briefs
//   measured <id> KIMP4 [KIMP5]  the last measurement is of the load's code as it is now, and passed (or `KIMP5 missed:`)
//   e2e <id>                the record of the browser suite is green and of the code as it is now
//   red                     with TIMPS_CASES=all every case and matrix test is there and fails for the missing procedure
//   cases <file>:<n>...     isolation/intake.test.ts passes, with a passing "TIMPS case <n>:" in that file of cases
//   matrix <part>...        at least 100 passing tests "TIMPS matrix <part>:" for each of preview, load
//   report <id> <label>...  the report holds a line starting with each label
//   owed | undo | untouched | deleted
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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
  console.log(`timps-gate ${cmd}: ok`);
  process.exit(0);
};

// ---------- which step owns which file ----------

const S = 'packages/server/src';
const T = 'packages/server/test';
const C = 'packages/api-contract/src/contract/intake';
const M = 'packages/permissions/test/matrix';
/** The steps in their order, by the full run that covers them: the last step of each group holds it. */
const GROUPS = [
  ['TIMPSS02', 'TIMPSS03', 'TIMPSS07a', 'TIMPSS06', 'TIMPSS07', 'TIMPSS04', 'TIMPSS05'],
  ['TIMPSS08b', 'TIMPSS08a', 'TIMPSS09', 'TIMPSS08', 'TIMPSS09b'],
  ['TIMPSS10b', 'TIMPSS10', 'TIMPSS12a', 'TIMPSS13a', 'TIMPSS11', 'TIMPSS13'],
];
/** A path that ends in `/` is the folder with all that is in it. */
const OWNS = {
  TIMPSS02: [
    `${T}/isolation/intake.test.ts`, `${T}/isolation/intake-cases/preview.ts`, `${T}/isolation/intake-cases/load.ts`,
    `${T}/isolation/intake-cases/report.ts`, `${T}/isolation/intake-cases/ready.ts`,
    `${M}/part-40-load.test.ts`, `${M}/part-40-load-oracle.ts`,
  ],
  TIMPSS03: [`${S}/intake/rows.ts`, `${T}/intake/rows.test.ts`],
  TIMPSS07a: [`${S}/intake/mark.ts`, `${S}/jobs/webhooks-fanout.ts`, `${T}/intake/mark.test.ts`, `${T}/webhooks/fanout.test.ts`],
  TIMPSS06: [`${S}/intake/hand-over.ts`, `${T}/intake/hand-over.test.ts`],
  TIMPSS07: [`${S}/intake/settle.ts`, `${S}/intake/known.ts`, `${T}/intake/settle-load.test.ts`],
  TIMPSS04: [
    `${S}/intake/preview.ts`, `${S}/intake/unused.ts`, `${S}/jobs/intake-preview.ts`, `${S}/intake/jobs.ts`, `${S}/intake/store.ts`,
    `${C}/projects.ts`, `${T}/intake/preview.test.ts`, `${T}/isolation-jobs/intake.ts`, `${T}/jobs/accounts.test.ts`,
  ],
  TIMPSS05: [
    `${S}/intake/preview-read.ts`, `${C}/preview.ts`, `${C}/index.ts`, `${S}/procedures/intake/preview.ts`, `${S}/procedures/intake/index.ts`,
    `${S}/assistant/rules/intake.ts`, `${T}/isolation-inputs/intake.ts`, `${T}/billing-stage/matrix.test.ts`,
    `${T}/intake/preview-procedures.test.ts`, `${T}/isolation/intake-cases/ready/preview.json`, `${M}/part-40-load-ready/preview.json`,
  ],
  TIMPSS08b: [
    `${S}/intake/load-end.ts`, `${S}/jobs/intake-run.ts`, `${S}/jobs/intake-sweep.ts`, `${S}/intake/store.ts`,
    `${T}/intake/load-end.test.ts`, `${T}/intake/sweep.test.ts`, `${T}/intake/closed-account.test.ts`,
  ],
  TIMPSS08a: [`${S}/intake/load-start.ts`, `${T}/intake/load-start.test.ts`],
  TIMPSS09: [
    `${S}/intake/report.ts`, `${S}/notifications/kinds.ts`, `${S}/notifications/locales/en.json`, `${T}/intake/report-parts.test.ts`,
    `${T}/notifications/`,
    `${S}/procedures/intake/projects.ts`, `${S}/intake/preview-read.ts`, `${T}/intake/run-hidden.test.ts`,
  ],
  TIMPSS08: [
    `${S}/jobs/intake-load.ts`, `${S}/intake/load.ts`, `${S}/intake/jobs.ts`, `${T}/intake/load.test.ts`,
    `${T}/isolation-jobs/intake.ts`, `${T}/jobs/accounts.test.ts`,
  ],
  TIMPSS09b: [
    `${C}/load.ts`, `${C}/report.ts`, `${C}/index.ts`, `${S}/procedures/intake/load.ts`, `${S}/procedures/intake/report.ts`,
    `${S}/procedures/intake/index.ts`, `${S}/assistant/rules/intake.ts`, `${T}/isolation-inputs/intake.ts`, `${T}/billing-stage/matrix.test.ts`,
    `${T}/intake/load-procedures.test.ts`, `${T}/intake/report.test.ts`, `${T}/isolation/intake-cases/ready/load.json`,
    `${T}/isolation/intake-cases/ready/report.json`, `${M}/part-40-load-ready/load.json`, 'docs/ARCHITECTURE.md',
  ],
  TIMPSS10b: [`${T}/intake/load-path.test.ts`, `${T}/intake/path-support.ts`],
  TIMPSS10: [`${T}/intake/load-once.slow.test.ts`, 'tools/kpi/intake-load.mjs', 'package.json'],
  TIMPSS12a: [
    `${T}/isolation/intake.test.ts`, `${T}/isolation/intake-cases/`, `${M}/part-40-load.test.ts`, `${M}/part-40-load-oracle.ts`,
    '.env.example', `${M}/part-40-load-ready/`, `${T}/intake/review-load.test.ts`,
  ],
  TIMPSS13a: ['tools/test/count-baseline.json'],
  TIMPSS11: [`${T}/intake/load-undo-path.test.ts`],
  TIMPSS13: [],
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
const ID = /^TIMPSS\d+[a-z]?$/;
const head = () => git('rev-parse', 'HEAD')[0];

/** The newest green full run whose commit is in this branch. */
function lastRun() {
  const dir = 'autobuild/reports';
  const all = (existsSync(at(dir)) ? readdirSync(at(dir)) : [])
    .filter((f) => /^TIMPSS\w+\.verify\.json$/.test(f))
    .map((f) => json(`${dir}/${f}`))
    .filter((r) => r && r.exit === 0 && r.changedDuring.length === 0)
    .filter((r) => run('git', ['merge-base', '--is-ancestor', r.head, 'HEAD']).status === 0);
  return all.sort((a, b) => a.startedAt - b.startedAt).at(-1) ?? null;
}
const since = (record) => (record ? `${record.head}..HEAD` : 'HEAD');
/** The step of a commit's subject when no full run has seen that commit: the run's own build was seen, its review not. */
const openStep = (subject, record) => {
  const [, id, what] = /^(TIMPSS\d+[a-z]?): (.*)$/.exec(subject) ?? [];
  return !id || (record?.id === id && what !== 'review') ? null : id;
};
const openStepsOf = (file, record) => [
  ...new Set(git('log', '--no-merges', '--format=%s', since(record), '--', file).map((s) => openStep(s, record)).filter(Boolean)),
];
/** Steps a full run has covered whole, their own code included. */
function closedSteps(record) {
  if (!record) return new Set();
  const seen = git('log', '--no-merges', '--format=%s', record.head).map((s) => /^(TIMPSS\d+[a-z]?): /.exec(s)?.[1]);
  return new Set([...seen.filter(Boolean), record.id]);
}
/** Why step `id` may not change `file` now, or null. */
function refusal(id, file, record) {
  const others = openStepsOf(file, record).filter((o) => o !== id);
  if (others.length) return `${file}: ${others.join(', ')} changed it since the last full run`;
  if (OWNS[id].some((own) => covers(own, file))) return null;
  const closed = closedSteps(record);
  const group = GROUPS.find((g) => g.includes(id)) ?? [];
  const theirs = ownersOf(file).filter((o) => o !== id && group.includes(o) && !closed.has(o));
  return theirs.length ? `${file}: belongs to ${theirs.join(', ')} of the same full run` : null;
}
const FIRST = 'STATUS: BLOCKED, "Needs a run first: <file>" (steps/_common.md, "A file that is not yours")';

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
/** The load's own code, by content: undo's files are TIMPS2's and count for nothing here. */
function mark() {
  const files = git('ls-files', '--cached', '--others', '--exclude-standard', '--', `${S}/intake`, `${S}/jobs`)
    .filter((f) => f.startsWith(`${S}/intake/`) || f.startsWith(`${S}/jobs/intake-`))
    .filter((f) => !/\/(intake-)?undo\.ts$/.test(f) && existsSync(at(f)));
  const hash = createHash('sha256');
  for (const f of [...new Set(files)].sort()) hash.update(f).update('\0').update(readFileSync(at(f))).update('\0');
  return hash.digest('hex');
}
const KINDS = {
  verify: { argv: ['verify'], label: 'Verify' },
  KIMP4: { argv: ['test', `${T}/intake/load-once.slow.test.ts`], env: { ERP_SLOW_TESTS: '1' }, label: 'KIMP4' },
  KIMP5: { argv: ['kpi:intake'], label: 'KIMP5' },
  E2E: { argv: ['test:e2e'], label: 'E2E' },
};
const jobPath = (id) => `.tmp/timps-job-${id}.json`;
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
  const { argv, env, label } = KINDS[what];
  const log = `.tmp/timps-${id}-${what}.log`;
  if (what === 'verify') rmSync(at('.tmp/verify/vitest.json'), { force: true });
  const before = { head: head(), files: codeSince('HEAD'), mark: mark() };
  const startedAt = Date.now();
  const fd = openSync(at(log), 'w');
  const done = spawnSync('pnpm', what === 'KIMP5' ? [...argv, '--step', id] : argv, {
    cwd: root, stdio: ['ignore', fd, fd], env: { ...process.env, ...env },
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
    if (existsSync(at('.tmp/verify/vitest.json'))) writeFileSync(at(`.tmp/timps-verify-${id}.json`), read('.tmp/verify/vitest.json'));
    const red = record.failed.slice(0, 20).join('; ') || `no failing test in the report; the end of ${log} says why`;
    setLine(id, 'Verify failed', exit === 0 ? null : red);
    if (record.tests !== null) text += `, ${record.tests} tests`;
  }
  if (what === 'KIMP5') {
    const fresh = existsSync(at('autobuild/kpi.json')) && statSync(at('autobuild/kpi.json')).mtimeMs >= startedAt;
    record.reading = (fresh && json('autobuild/kpi.json')?.KIMP5) || null;
    text += `, ${record.reading ? `${record.reading.pass === true ? 'pass' : 'missed'}: ${record.reading.detail ?? JSON.stringify(record.reading.value)}` : 'no reading'}`;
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
  for (const f of readdirSync(at('.tmp')).filter((n) => /^timps-job-.*\.json$/.test(n))) {
    const job = json(`.tmp/${f}`);
    if (job && !job.done && job.pid !== process.pid && alive(job.pid)) bad.push(`the run of ${job.id} is still at work (pid ${job.pid}); nothing runs beside it`);
  }
  // A run in the name of a step that is not the current one closes what is committed, so nothing else may lie in the tree.
  if (current().id !== id) for (const f of Object.keys(codeSince('HEAD'))) bad.push(`${f} is not committed, and ${id} is not the current step`);
  if (bad.length) finish();
  const job = { id, whats, pid: process.pid, started: new Date().toISOString(), done: false };
  if (flags.has('--detach')) {
    const fd = openSync(at(`.tmp/timps-${id}.log`), 'w');
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'run', id, ...whats], { cwd: root, detached: true, stdio: ['ignore', fd, fd] });
    writeFileSync(at(jobPath(id)), JSON.stringify({ ...job, pid: child.pid }));
    child.unref();
    console.log(`${whats.join(', ')} of ${id} is at work (pid ${child.pid}). Now end. The session waits with: node autobuild/steps/timps-gate.mjs wait ${id}`);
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
  for (const w of whats) if (results[w]) bad.push(`${w}: exit ${results[w]}, see .tmp/timps-${id}-${w}.log`);
  finish();
}

async function waitFor(id) {
  for (;;) {
    const job = json(jobPath(id));
    if (!job) {
      bad.push(`no run of ${id} was started`);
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
  if (!record) return void bad.push(`autobuild/reports/${id}.${what}.json is missing: node autobuild/steps/timps-gate.mjs run ${id} ${what} --detach`);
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
const MATRIX = `${M}/part-40-load.test.ts`;
const PAIRS = ['preview:7', 'preview:13', 'preview:16', 'load:2', 'load:4', 'load:5', 'load:6', 'load:16', 'load:17', 'load:18', 'report:14'];
/** Runs test files and gives their tests, or null when there is no report. */
function testsOf(files, env = {}) {
  mkdirSync(at('.tmp'), { recursive: true });
  const file = `.tmp/timps-${cmd}.json`;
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
const ofCase = (tests, pair) => {
  const [file, n] = pair.split(':');
  return tests.filter((t) => String(t.title).startsWith(`TIMPS case ${n}:`) && (t.ancestorTitles ?? []).includes(`attack cases: ${file}`));
};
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
} else if (cmd === 'e2e') judge(rest[0], 'E2E', true);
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
      if (why) bad.push(`${why}. The two may not share a run: put it back, then ${FIRST}`);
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
} else if (cmd === 'measured') {
  const [id, ...whats] = rest;
  if (!whats.length || whats.some((w) => w !== 'KIMP4' && w !== 'KIMP5')) bad.push('measured <id> KIMP4 [KIMP5]');
  else for (const w of whats) {
    const all = (existsSync(at('autobuild/reports')) ? readdirSync(at('autobuild/reports')) : [])
      .filter((f) => new RegExp(`^TIMPSS\\w+\\.${w}\\.json$`).test(f))
      .map((f) => json(`autobuild/reports/${f}`))
      .filter(Boolean);
    const last = all.sort((a, b) => a.startedAt - b.startedAt).at(-1);
    if (!last) bad.push(`${w} was never measured`);
    else if (last.mark !== mark() || last.changedDuring.length) bad.push(`${w} was measured by ${last.id} on other code of the load: node autobuild/steps/timps-gate.mjs run ${id} ${w} --detach`);
    else if (w === 'KIMP4' && last.exit !== 0) bad.push(`KIMP4 is red: ${last.log}`);
    else if (w === 'KIMP5') {
      if (!last.reading) bad.push(`KIMP5 gave no reading: ${last.log}`);
      else if (last.reading.pass !== true && !/^KIMP5 missed: \S/m.test(read(reportPath(id)))) bad.push(`KIMP5 missed its target: ${reportPath(id)} needs a line "KIMP5 missed:" with the figure and what takes the time`);
    }
  }
} else if (cmd === 'report') {
  const [id, ...labels] = rest;
  const text = `\n${read(reportPath(id))}`;
  for (const label of labels) if (!text.includes(`\n${label}`)) bad.push(`${reportPath(id)} lacks a line starting "${label}"`);
} else if (cmd === 'red') {
  const seen = testsOf([SUITE, MATRIX], { TIMPS_CASES: 'all' });
  if (seen) {
    const { tests } = seen;
    for (const pair of PAIRS) if (!ofCase(tests, pair).length) bad.push(`no test "TIMPS case ${pair.split(':')[1]}:" in "attack cases: ${pair.split(':')[0]}" with TIMPS_CASES=all`);
    for (const part of ['preview', 'load']) {
      const n = tests.filter((t) => String(t.title).startsWith(`TIMPS matrix ${part}:`)).length;
      if (n < 100) bad.push(`${n} tests "TIMPS matrix ${part}:", not at least 100`);
    }
    for (const t of tests) {
      if (/^TIMPS (case \d+|matrix \w+):/.test(t.title)) {
        const why = (t.failureMessages ?? []).join('\n');
        if (t.status !== 'failed') bad.push(`${t.status}, not failed, before its step is built, so it proves nothing: ${t.title}`);
        else if (!/\b404\b/.test(why) || !/intake\.(preview|load|report)\./.test(why)) bad.push(`fails for another reason than the missing procedure: ${t.title}: ${why.split('\n')[0].slice(0, 200)}`);
      } else if (t.status !== 'passed') bad.push(`${t.status}, and it is no case of this track: ${t.fullName}`);
    }
    if (!tests.some((t) => /^TIMPS1 case /.test(t.title))) bad.push('no case of TIMPS1 ran');
  }
} else if (cmd === 'cases') {
  const wrong = rest.filter((p) => !PAIRS.includes(p));
  if (!rest.length || wrong.length) bad.push(`cases <file>:<n>...; unknown: ${wrong.join(' ')}`);
  const seen = bad.length ? null : testsOf([SUITE]);
  if (seen) {
    allGreen(seen, SUITE);
    for (const pair of rest) if (!ofCase(seen.tests, pair).some((t) => t.status === 'passed')) bad.push(`no passing "TIMPS case ${pair.split(':')[1]}:" in "attack cases: ${pair.split(':')[0]}"`);
  }
} else if (cmd === 'matrix') {
  if (!rest.length || rest.some((p) => p !== 'preview' && p !== 'load')) bad.push('matrix preview [load]');
  const seen = bad.length ? null : testsOf([MATRIX]);
  if (seen) {
    allGreen(seen, MATRIX);
    for (const part of rest) {
      const n = seen.tests.filter((t) => String(t.title).startsWith(`TIMPS matrix ${part}:`) && t.status === 'passed').length;
      if (n < 100) bad.push(`${n} passing tests "TIMPS matrix ${part}:", not at least 100`);
    }
  }
} else if (cmd === 'switched') {
  for (const f of [`${T}/isolation/intake-cases/ready.ts`, `${T}/isolation/intake-cases/ready`, `${M}/part-40-load-ready`]) if (existsSync(at(f))) bad.push(`${f} is still there: every case runs always now`);
  const found = run('grep', ['-rln', 'TIMPS_CASES', '--include=*.ts', T, 'packages/permissions/test']);
  for (const f of lines(found.stdout ?? '')) bad.push(`${f} still names TIMPS_CASES`);
  if (readFileSync(at('.env.example'), 'utf8').includes('TIMPS_CASES')) bad.push('.env.example still names TIMPS_CASES');
} else if (cmd === 'owed') {
  if (!lines(read('autobuild/FABLE_OWED.md')).some((l) => l.startsWith('| TIMPS | TIMPSS12a |'))) bad.push('autobuild/FABLE_OWED.md has no line "| TIMPS | TIMPSS12a | …"');
} else if (cmd === 'undo') {
  for (const f of [`${S}/intake/undo.ts`, `${S}/jobs/intake-undo.ts`, `${C}/undo.ts`]) if (!existsSync(at(f))) bad.push(`${f} is missing: merge main with TIMPS2 before this step`);
} else if (cmd === 'untouched') {
  const others = [
    `${S}/procedures/csv.ts`, `${S}/procedures/csv-import.ts`, `${S}/jobs/records-import.ts`, `${S}/jobs/records-import-sweep.ts`,
    `${S}/imports`, 'docs/contracts', ':(glob)packages/*/test/contract/**',
  ];
  // Undo's files are TIMPS2's; only S11, after its merge, may repair a fault there.
  const undo = [`${S}/intake/undo.ts`, `${S}/jobs/intake-undo.ts`, `${S}/procedures/intake/undo.ts`, `${C}/undo.ts`];
  for (const line of git('log', '--no-merges', '--extended-regexp', '--grep=^TIMPSS(0|10|12a|13)', '--format=%h %s', 'HEAD', '--', ...undo)) bad.push(`a commit of this track changed a file of TIMPS2: ${line}`);
  for (const line of git('status', '--porcelain', '--', ...others)) bad.push(`not this track's to change: ${line.trim()}`);
  for (const line of git('log', '--no-merges', '--extended-regexp', '--grep=^TIMPSS', '--format=%h %s', 'HEAD', '--', ...others)) bad.push(`a commit of this track changed what is not its own: ${line}`);
} else if (cmd === 'deleted') {
  for (const l of git('diff', '--name-status', '--diff-filter=D', 'origin/main...HEAD', '--', '.', ':!autobuild/archive', ':!autobuild/specs/TIMPS')) bad.push(l);
} else bad.push(`unknown command ${cmd}`);
finish();
