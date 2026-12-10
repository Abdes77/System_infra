// The proof and guard commands of track TFX2 (autobuild/plan.json). Run from the repository root.
// Builders and reviewers run them as they are and never edit this file (every step protects it).
// Adapted from autobuild/archive/TFX1/steps/tfx1-proof.mjs.
//
//   proof <name> [--runs N] [--load] [--skipped N] [--exclude <file>]... -- <command...>
//       Runs <command> again and again and stops at the first failure. Each run's vitest summary
//       must show 0 failed and at most N skipped or todo cases (default 0); a run that takes over
//       300 s is a failure. Without --load: N runs (default 20). With --load, the whole vitest
//       suite (every project) runs in the background the whole time, restarted whenever it ends,
//       its exit code ignored: the condition the flakes were seen in. The load leaves out the test
//       files named in <command> (and --exclude): the CLI --exclude of vitest does not reach its
//       projects, so the load is started as `vitest run <every other test file>`. Under load the
//       runs go on until at least N have passed AND the load has finished one whole round (its
//       first minute is the lightest; the flakes were seen late in full runs), every one of them
//       passing. Only one --load proof runs at a time (.tmp/tfx2-load.lock; a load left behind by
//       a killed proof is killed first). A failure, or the proof being killed, leaves a marker keyed
//       to the state of the working tree, so a second run of the same proof on the same tree fails
//       at once: a pass on a rerun is not 20 in a row. Summary lines go to .tmp/tfx2-<name>.log,
//       the last run's output to .tmp/tfx2-<name>.out, the load's output to .tmp/tfx2-load.out.
//   e2e-accept             `pnpm test:e2e` once: exit 0, at least the suite's minPassed floor of
//       tools/accept/suites.json, 0 failed, flaky, skipped or not run; tree-keyed marker as above;
//       summary in .tmp/tfx2-accept-e2e.log.
//   accept-markers         Refuses when a marker .tmp/tfx2-accept-*.failed exists.
//   loosen <step>|--track  Refuses added lines that wait a fixed time, wait longer, set a limit,
//       retry or skip (string literals and comments are left out of the test; `.retry` property
//       access is allowed).
//   kept <step>|--track    Refuses a kept test file with fewer cases, titles or expect calls than
//       before, more weak matchers (toBeGreaterThan..., toContain, toMatchObject, .not, ...) than
//       before, or without a fact that must stay (limits, sentinel, shape assertions); and any
//       other test file the step changed with fewer cases or expect calls than before.
//   owned <step>           Refuses a changed file outside the paths the step owns.
//   report <step>          Refuses a step report without the per-test lines (Reproduced, Cause,
//       Product bug, Proof; Not reproduced with its 100-run command; Aid lines for a forced
//       reproduction), a test file changed although its test was not reproduced, and any change
//       at all when no test of the step was reproduced. For TFX2S04: its five headings and the
//       seven keys under "Per test".
//       For TFX2S06 (QFX2.4, added 10 December 2026): the k3-ready lines of its brief.
//   flaky [--report]       Refuses when autobuild/state.json lists, for a TFX2 step, a proof or
//       browser-suite check that passed only on its rerun (or, for TFX2S04, pnpm verify); lists the
//       other rerun passes as reported. With --report: refuses when the TFX2 section of
//       docs/BUILD_REPORT.md does not name each such rerun pass (and KFX2.2 missed for TFX2S04).
//   sensitive [--owed]     Lists the TFX2 steps whose commits changed tenant-isolation, sign-in or
//       permissions code; with --owed, refuses when autobuild/FABLE_OWED.md has no row
//       `| TFX2 | <step> |` for one of them.
//   k3-accept              K3 measured on a ready record index (QFX2.4, TFX2S07): prepares the K3
//       data set (pnpm perf:seed, pnpm db:migrate --target perf, pnpm db:online --target perf),
//       requires `node tools/kpi/k3-ready.mjs` (TFX2S06) to exit 0 before and after `pnpm kpi:k3`,
//       and the reading of this run recorded (autobuild/kpi.json K3 a number with this run's detail,
//       a K3 row added to docs/KPI_LOG.md). Anything else is "K3 not measured" and fails. A missed
//       target is reported, not refused. Summary in .tmp/tfx2-accept-k3.log, outputs in
//       .tmp/tfx2-accept-k3.out.
//   k3-report              Refuses when the TFX2 section of docs/BUILD_REPORT.md does not name
//       QFX2.4, TFX2S06, tools/kpi/k3-ready.mjs and the K3 reading ("list p95 A ms, grouped total
//       B ms") of one successful k3-accept summary line, or, with none in the log, "K3 not measured".
//   Added for TFX2S07a (the rescue of TFX2S07, 10 December 2026):
//   idle                   Refuses while another load runs on the machine: a vitest, playwright,
//       pnpm verify/test/kpi/perf/dev:stack process, a tfx2-proof proof, e2e-accept or k3-accept,
//       or .tmp/tfx2-load.lock present. Its own process and its ancestors are left out. Prints the
//       load average. Summary in .tmp/tfx2-idle.log.
//   k3-once                Refuses unless .tmp/tfx2-accept-k3.log has exactly one k3-accept line since
//       the last `autobuild: replan` commit, that line is successful and the last line of the log,
//       an `idle: ok` line since that commit comes before it, its reading ("list p95 A ms, grouped
//       total B ms") starts the detail of autobuild/kpi.json K3 with the same met/missed, and the
//       TFX2 section of docs/BUILD_REPORT.md names that reading.
//   k3-cell                Refuses a removed line in docs/BUILD_REPORT.md, docs/ARCHITECTURE.md,
//       docs/DECISIONS.md, docs/HOWTO.md or docs/KPI_LOG.md (against HEAD), except the first table
//       row of docs/BUILD_REPORT.md whose first cell is K3 (the row tools/checks/report.mjs
//       compares), and that row only in its Verdict cell, which must then say the verdict of
//       autobuild/kpi.json K3 (verdictOf of tools/checks/report.mjs).
//   report TFX2S07a        The report lines of TFX2S07a's brief.
// <step> mode reads the step's own work: the working tree (untracked files included) against the
// parent of the step's first commit (`<step>: ...`), or against HEAD before that commit exists.
// --track reads the track's own non-merge commits since the plan commit plus the working tree.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';

const TMP = '.tmp';
fs.mkdirSync(TMP, { recursive: true });

// What any step may change: its report and the build's own files (written by the orchestrator),
// the KPI readings, and lines at the end of docs/DECISIONS.md.
const ALWAYS = ['autobuild/reports/**', 'autobuild/kpi.json', 'autobuild/state.json', 'autobuild/logs/**',
  'autobuild/failed/**', 'autobuild/FABLE_OWED.md', 'docs/KPI_LOG.md', 'docs/DECISIONS.md'];
const FROZEN = [
  'packages/*/test/contract/**',
  'docs/contracts/**',
  'tools/contract-baseline.json',
  'tools/contract-frozen.json',
  'tools/contract-pending.json',
  'packages/db/migrations/**',
  'vitest.config.ts',
  'playwright*.config.ts',
  'package.json',
  'pnpm-lock.yaml',
  '.env*',
  'autobuild/steps/**',
];
// Tenant isolation, sign-in and permissions code (docs/REQUIREMENTS.md section 12): a change here
// needs the independent review, and its row in autobuild/FABLE_OWED.md.
const SENSITIVE = [
  'packages/db/src/**',
  'packages/permissions/src/**',
  'packages/records/src/**',
  'packages/server/src/auth/**',
  'packages/server/src/middleware/**',
  'packages/server/src/context.ts',
  'packages/server/src/staff-access.ts',
  'packages/server/src/routes/handoff.ts',
  'packages/server/src/routes/files.ts',
  'packages/server/src/provision.ts',
  'packages/server/src/procedures/**',
  'packages/server/src/app.ts',
  'packages/server/src/adapters/email.ts',
  'packages/server/src/adapters/email-provider.ts',
  'packages/server-admin/src/auth/**',
  'packages/server-admin/src/gate.ts',
  'packages/server-admin/src/audit.ts',
  'packages/server-admin/src/staff-roles.ts',
  'packages/server-admin/src/staff-rules.ts',
  'packages/server-admin/src/procedures/base.ts',
  'packages/server-admin/src/procedures/support.ts',
  'packages/server-admin/src/procedures/tenants.ts',
  'packages/server-admin/src/procedures/delete.ts',
  'packages/server-admin/src/procedures/export.ts',
  'packages/server-admin/src/app.ts',
];

const NRD = 'packages/server-admin/test/overrides/no-record-data.test.ts';
const QT = 'packages/db/test/queue-tables.test.ts';
const JOBS = 'packages/server-admin/test/jobs.test.ts';
const SEARCH = 'packages/server/test/search/search.test.ts';
const F14 = 'packages/server/test/security/F-14-logo-only.test.ts';
const SUPPORT = 'packages/server/test/support/support-signin.test.ts';
const CORPUS_B = 'packages/formula/test/corpus-browser.test.ts';
const CORPUS = 'packages/formula/test/corpus.test.ts';
const CORPUS_RUN = 'packages/formula/test/corpus-run.ts';
const CORPUS_FORMAT = 'packages/formula/test/corpus-format.ts';
const FORMULA_TYPES = 'packages/formula/src/types.ts';
const SPEED = 'packages/formula/test/speed.test.ts';
const CORPUS_DATA = ['packages/formula/test/corpus/**', 'packages/formula/test/corpus-corrections.json',
  'packages/formula/test/envs.json'];

// QFX2.4: the readiness command of the K3 record index and its test (TFX2S06).
const K3_READY = 'tools/kpi/k3-ready.mjs';
const K3_READY_TEST = 'tools/kpi/test/k3-ready.test.ts';

// The tests of each repair step: the report key and the file of each.
const TESTS = {
  TFX2S01: { 'no-record-data': NRD, 'queue-stats': QT, 'jobs-overview': JOBS },
  TFX2S02: { search: SEARCH, f14: F14, 'support-audit': SUPPORT },
  TFX2S03: { 'corpus-browser': CORPUS_B },
};

const STEPS = {
  TFX2S01: {
    allow: ['packages/server-admin/test/**', 'packages/server-admin/src/**', QT, 'packages/db/test/queue*.test.ts',
      'packages/db/src/queue.ts', 'packages/db/src/queue/**', 'packages/db/src/testing.ts', 'packages/jobs/src/**',
      'packages/jobs/test/**', 'tools/db/global-setup.mjs', 'tools/db/*.test.ts', 'tools/db/test/**'],
    deny: [SEARCH, F14, SUPPORT, CORPUS_B, 'packages/server/**'],
    kept: [NRD, QT, JOBS],
  },
  TFX2S02: {
    allow: ['packages/server/test/**', 'packages/server/src/**', 'packages/db/src/testing.ts', 'packages/db/test/**',
      'packages/records/src/**', 'packages/records/test/**', 'packages/permissions/src/**', 'packages/permissions/test/**',
      'tools/seed/templates.mjs', 'tools/seed/test/**', 'tools/seed/*.test.ts', 'tools/db/global-setup.mjs',
      'tools/db/*.test.ts', 'tools/db/test/**', 'tools/search/**'],
    deny: [NRD, QT, JOBS, CORPUS_B, 'packages/server/test/contract/**'],
    kept: [SEARCH, F14, SUPPORT],
  },
  TFX2S03: {
    allow: ['packages/formula/test/*.ts', 'packages/formula/src/**'],
    deny: [...CORPUS_DATA, NRD, QT, JOBS, SEARCH, F14, SUPPORT],
    kept: [CORPUS_B, CORPUS, CORPUS_RUN, CORPUS_FORMAT, SPEED, 'packages/formula/test/limits.test.ts'],
  },
  TFX2S04: { allow: [], deny: [], kept: [] },
  TFX2S05: {
    allow: ['docs/BUILD_REPORT.md', 'docs/ARCHITECTURE.md', 'docs/HOWTO.md', 'docs/FORMULAS.md', 'autobuild/FABLE_OWED.md'],
    deny: [],
    kept: [],
  },
  // Added 10 December 2026 (QFX2.4).
  TFX2S06: {
    allow: [K3_READY, K3_READY_TEST],
    deny: [],
    kept: ['tools/kpi/test/k3.test.ts'],
  },
  TFX2S07: {
    allow: ['docs/BUILD_REPORT.md', 'docs/ARCHITECTURE.md', 'docs/HOWTO.md'],
    deny: [],
    kept: [],
  },
  // Added 10 December 2026: the rescue of TFX2S07 (same paths).
  TFX2S07a: {
    allow: ['docs/BUILD_REPORT.md', 'docs/ARCHITECTURE.md', 'docs/HOWTO.md'],
    deny: [],
    kept: [],
  },
};

// Texts that must stay in a file as they are (QFX2.1: never a weaker assertion or a longer limit).
const FACTS = {
  [NRD]: [
    "const SENTINEL = 'zq9sentinel7x4k';",
    'expect(Object.keys(inputs).sort()).toEqual([...paths].sort());',
    'expect(JSON.stringify(res.data).toLowerCase(), name).not.toContain(SENTINEL);',
    'expect(archive).toContain(SENTINEL);',
    'expect(actions.has(name), name).toBe(changesSomething(name));',
  ],
  [QT]: [
    "expect(Object.keys(after).sort()).toEqual(['due', 'openFailures', 'queues', 'workers']);",
    'await queue.stats()',
    'expect(after.due.count)',
    'expect(after.due.oldestSeconds)',
    'expect(after.openFailures)',
  ],
  [JOBS]: ["expect(pdf).toEqual({ name: 'pdf', queued: 1, active: 0, oldestQueuedSeconds: 0 });"],
  [SUPPORT]: ['[admin.userId, staffId],', '[admin.userId, null],'],
  [F14]: ['expect(withCookie.status).toBe(404);'],
  [CORPUS_B]: [
    'expect(corpus.length).toBeGreaterThanOrEqual(300);',
    'expect(failed).toEqual([]);',
    'expect(passed).toBe(corpus.length);',
  ],
  [CORPUS_RUN]: ['if (!sameResult(result, again)) {', 'the JSON copy of the plan gave'],
  [CORPUS_FORMAT]: ['deadlineMs: 50,'],
  [SPEED]: ["const LIMIT_MS = process.env.FORMULA_KPI === '1' ? 250 : 2500;"],
  [FORMULA_TYPES]: ['stepsMax: 10000,', 'deadlineServerMs: 50,', 'deadlineBrowserMs: 20,', 'checkEvery: 256,'],
};
const FACT_ONLY = [FORMULA_TYPES];

const die = (msg) => {
  console.error(`tfx2-proof: ${msg}`);
  process.exit(1);
};
const git = (...args) => {
  const r = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  return r.status === 0 ? r.stdout : '';
};
const exists = (f) => fs.existsSync(f);
const read = (f) => (exists(f) ? fs.readFileSync(f, 'utf8') : null);
const head = () => git('rev-parse', 'HEAD').trim();
const planCommit = () =>
  git('log', '--reverse', '--format=%H', '--grep=^autobuild: plan for erp-final-TFX2').split('\n')[0] || head();
const stepCommits = (step) => git('log', '--format=%H', `--grep=^${step}: `).split('\n').filter(Boolean);
// The parent of the step's first commit, or HEAD while the step has no commit yet.
const stepBase = (step) => {
  const all = stepCommits(step);
  const first = all[all.length - 1];
  return first ? git('rev-parse', `${first}^`).trim() || head() : head();
};
const baseOf = (mode) => (mode === '--track' ? planCommit() : stepBase(mode));
const untracked = () => git('ls-files', '-o', '--exclude-standard').split('\n').filter(Boolean);
const globRe = (g) =>
  new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*')}$`);
const matches = (file, globs) => globs.some((g) => globRe(g).test(file));
const stamp = () => new Date().toISOString();
const stripAnsi = (t) => t.replace(/\u001b\[[0-9;]*m/g, '');

function treeKey() {
  const h = createHash('sha1');
  h.update(head());
  h.update(git('diff', 'HEAD', '--binary', '--', '.', ':(exclude)autobuild'));
  for (const f of untracked().filter((x) => !x.startsWith(`${TMP}/`) && !x.startsWith('autobuild/')).sort()) {
    h.update(f);
    try {
      h.update(fs.readFileSync(f));
    } catch {}
  }
  return h.digest('hex').slice(0, 16);
}

function summary(name, line) {
  fs.appendFileSync(`${TMP}/tfx2-${name}.log`, `${stamp()} ${line}\n`);
  console.log(line);
}

function markerGuard(name) {
  const marker = `${TMP}/tfx2-${name}-${treeKey()}.failed`;
  if (exists(marker)) {
    summary(name, `${name}: this proof already failed on this exact working tree (${read(marker).trim()}); a pass on a rerun is not 20 runs in a row`);
    process.exit(1);
  }
  return (why) => {
    fs.writeFileSync(marker, `${stamp()} ${why}\n`);
    summary(name, `${name}: FAILED: ${why}`);
    process.exit(1);
  };
}

// ---------- the background load: the whole suite but the files under proof ----------

const LOCK = `${TMP}/tfx2-load.lock`;
const RUN_CAP_MS = 300_000;
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const killGroup = (pgid, sig) => {
  try {
    process.kill(-pgid, sig);
  } catch {}
};

// One --load proof at a time; a load left behind by a killed proof is killed first.
function takeLoadLock() {
  let held = null;
  try {
    held = JSON.parse(read(LOCK));
  } catch {}
  if (held && held.proof !== process.pid && alive(held.proof)) {
    die(`another --load proof is running (pid ${held.proof}, ${held.name}); run one --load command at a time`);
  }
  if (held && held.pgid) killGroup(held.pgid, 'SIGKILL');
}

function suiteFiles() {
  const json = `${TMP}/tfx2-suite-files.json`;
  fs.rmSync(json, { force: true });
  const r = spawnSync('pnpm', ['exec', 'vitest', 'list', '--filesOnly', `--json=${json}`], {
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });
  let list;
  try {
    list = JSON.parse(read(json));
  } catch {
    die(`vitest list gave no file list (exit ${r.status}): ${(r.stderr || '').slice(-500)}`);
  }
  const root = `${process.cwd()}/`;
  return [...new Set(list.map((x) => (x.file.startsWith(root) ? x.file.slice(root.length) : x.file)))].sort();
}

function startLoad(name, exclude) {
  takeLoadLock();
  const all = suiteFiles();
  const files = all.filter((f) => !exclude.some((e) => f === e || f.endsWith(`/${e}`)));
  const left = all.length - files.length;
  if (left < exclude.length) die(`the load could not leave out ${exclude.join(', ')} (only ${left} of them are test files of the suite)`);
  const state = { child: null, stopping: false, started: 0, finished: 0 };
  const log = fs.openSync(`${TMP}/tfx2-load.out`, 'w');
  const run = () => {
    if (state.stopping) return;
    state.started += 1;
    const child = spawn('pnpm', ['exec', 'vitest', 'run', ...files], { detached: true, stdio: ['ignore', log, log] });
    state.child = child;
    fs.writeFileSync(LOCK, JSON.stringify({ proof: process.pid, name, pgid: child.pid }));
    child.on('exit', () => {
      state.child = null;
      if (state.stopping) return;
      state.finished += 1;
      run();
    });
  };
  run();
  // Stops the load and resolves once its process group is gone (SIGKILL after 5 s).
  const stop = () =>
    new Promise((resolve) => {
      state.stopping = true;
      const child = state.child;
      const done = () => {
        fs.rmSync(LOCK, { force: true });
        resolve();
      };
      if (!child) return done();
      const timer = setTimeout(() => killGroup(child.pid, 'SIGKILL'), 5000);
      child.once('exit', () => {
        clearTimeout(timer);
        killGroup(child.pid, 'SIGKILL');
        done();
      });
      killGroup(child.pid, 'SIGTERM');
    });
  return { stop, state, files: files.length, left };
}

let current = null;
function runOnce(cmd, out) {
  return new Promise((resolve) => {
    const fd = fs.openSync(out, 'w');
    const child = spawn(cmd[0], cmd.slice(1), { stdio: ['ignore', fd, fd], detached: true });
    current = child;
    let capped = false;
    const timer = setTimeout(() => {
      capped = true;
      killGroup(child.pid, 'SIGKILL');
    }, RUN_CAP_MS);
    child.on('exit', (code) => {
      clearTimeout(timer);
      current = null;
      fs.closeSync(fd);
      resolve(capped ? 'capped' : (code ?? 1));
    });
    child.on('error', () => resolve(127));
  });
}

const tail = (file, n = 40) => (read(file) || '').trimEnd().split('\n').slice(-n).join('\n');
const testsLine = (out) => [...stripAnsi(read(out) || '').matchAll(/^\s*Tests\s+(.+)$/gm)].at(-1);

// The vitest summary of a run: 0 failed, at most `skipped` skipped or todo, at least one passed.
function assertVitest(out, skipped) {
  const line = testsLine(out);
  if (!line) return 'no vitest "Tests" summary line in the output';
  const n = (word) => Number((line[1].match(new RegExp(`(\\d+) ${word}`)) || [0, 0])[1]);
  if (n('failed') > 0) return `vitest reported "${line[1].trim()}"`;
  if (n('skipped') + n('todo') > skipped) return `vitest reported "${line[1].trim()}" (at most ${skipped} skipped allowed)`;
  if (n('passed') < 1) return `vitest reported "${line[1].trim()}" (no case passed)`;
  return null;
}

async function cmdProof(argv) {
  const sep = argv.indexOf('--');
  if (sep < 0) die('proof needs "-- <command>"');
  const opts = argv.slice(0, sep);
  const cmd = argv.slice(sep + 1);
  const name = opts[0];
  if (!name || name.startsWith('--')) die('proof needs a name');
  const opt = (k) => {
    const i = opts.indexOf(k);
    return i >= 0 ? opts[i + 1] : undefined;
  };
  const runs = Number(opt('--runs') ?? 20);
  const skipped = Number(opt('--skipped') ?? 0);
  const load = opts.includes('--load');
  const exclude = [
    ...cmd.filter((a) => /\.test\.tsx?$/.test(a)),
    ...opts.flatMap((o, i) => (o === '--exclude' ? [opts[i + 1]] : [])),
  ];
  const failed = markerGuard(name);
  const out = `${TMP}/tfx2-${name}.out`;
  const loadInfo = load ? startLoad(name, exclude) : null;
  // Killed (the gate's time limit, a signal): the load goes, and the marker is written.
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(sig, async () => {
      if (current) killGroup(current.pid, 'SIGKILL');
      if (loadInfo) await loadInfo.stop();
      failed(`${cmd.join(' ')}: the proof was stopped by ${sig} before it finished`);
    });
  }
  const t0 = Date.now();
  let why = null;
  let last = '';
  let passed = 0;
  const enough = () => passed >= runs && (!loadInfo || loadInfo.state.finished >= 1);
  while (!why && !enough()) {
    const code = await runOnce(cmd, out);
    const problem =
      code === 'capped' ? `the run took over ${RUN_CAP_MS / 1000} s` : code === 0 ? assertVitest(out, skipped) : `exit code ${code}`;
    if (problem) why = `run ${passed + 1}: ${problem}`;
    else {
      passed += 1;
      last = (testsLine(out) || ['', ''])[1].trim();
    }
  }
  if (loadInfo) await loadInfo.stop();
  const where = loadInfo
    ? ` under load (${passed} runs in all, every one passed; ${loadInfo.state.finished} whole background runs of the vitest suite finished, ${loadInfo.files} files, the ${loadInfo.left} under proof left out)`
    : '';
  if (why) {
    console.error(tail(out));
    failed(`${cmd.join(' ')}${where.replace('every one passed', 'the last failed')}: ${why}`);
  }
  summary(name, `${name}: ${runs} runs in a row passed${where}: ${cmd.join(' ')} (${Math.round((Date.now() - t0) / 1000)} s; last run: Tests ${last})`);
  process.exit(0);
}

async function cmdE2eAccept() {
  const name = 'accept-e2e';
  const failed = markerGuard(name);
  const out = `${TMP}/tfx2-accept-e2e.out`;
  const code = await new Promise((resolve) => {
    const fd = fs.openSync(out, 'w');
    const child = spawn('pnpm', ['test:e2e'], { stdio: ['ignore', fd, fd] });
    child.on('exit', (c) => {
      fs.closeSync(fd);
      resolve(c ?? 1);
    });
    child.on('error', () => resolve(127));
  });
  const text = stripAnsi(read(out) || '');
  let min;
  try {
    min = JSON.parse(read('tools/accept/suites.json')).suites.find((x) => x.id === 'test:e2e').minPassed;
  } catch {
    failed('tools/accept/suites.json has no minPassed for test:e2e');
  }
  const passedLine = [...text.matchAll(/^ *(\d+) passed.*$/gm)].at(-1);
  const bad = text.match(/^ *\d+ (failed|flaky|skipped|did not run)/m);
  console.log(tail(out, 15));
  if (code !== 0) failed(`pnpm test:e2e exit ${code}`);
  if (bad) failed(`pnpm test:e2e reported "${bad[0].trim()}"`);
  if (!passedLine || Number(passedLine[1]) < min) failed(`pnpm test:e2e passed ${passedLine ? passedLine[1] : 'no'} tests, below the floor ${min}`);
  summary(name, `${name}: pnpm test:e2e exit 0, ${passedLine[0].trim()} (floor ${min})`);
}

function cmdAcceptMarkers() {
  const found = fs.readdirSync(TMP).filter((f) => /^tfx2-accept-.*\.failed$/.test(f));
  if (found.length) {
    for (const f of found) console.error(`${TMP}/${f}: ${read(`${TMP}/${f}`).trim()}`);
    die('an acceptance check already failed (markers above): run nothing more, report BLOCKED with that check and the last lines of its log');
  }
  console.log('accept-markers: no acceptance check has failed before');
}

// ---------- the step's own work ----------

function changedFiles(mode) {
  const base = baseOf(mode);
  const files = new Set(git('diff', base, '--name-only').split('\n').filter(Boolean));
  if (mode === '--track') {
    for (const f of git('log', '--no-merges', '--format=', '--name-only', `${base}..HEAD`).split('\n')) if (f) files.add(f);
  }
  for (const f of untracked()) files.add(f);
  return [...files].filter((f) => !f.startsWith(`${TMP}/`));
}

function addedLines(mode) {
  const diffs = [];
  if (mode === '--track') {
    diffs.push(git('log', '-p', '-U0', '--no-color', '--no-merges', '--format=', `${planCommit()}..HEAD`));
    diffs.push(git('diff', 'HEAD', '-U0', '--no-color'));
  } else {
    diffs.push(git('diff', stepBase(mode), '-U0', '--no-color'));
  }
  const lines = [];
  let file = null;
  for (const d of diffs) {
    for (const l of d.split('\n')) {
      if (l.startsWith('+++ ')) file = l.startsWith('+++ b/') ? l.slice(6) : null;
      else if (file && l.startsWith('+') && !l.startsWith('+++')) lines.push({ file, text: l.slice(1) });
    }
  }
  for (const f of untracked()) {
    if (f.startsWith(`${TMP}/`) || f.startsWith('autobuild/')) continue;
    for (const text of (read(f) || '').split('\n')) lines.push({ file: f, text });
  }
  return lines;
}

const TEST_RULE =
  /\.(skip|only|todo|fails|skipIf|runIf)\b|(?<!\.)\bretry\b|\bretries\b|\brepeats\b|testTimeout|hookTimeout|teardownTimeout|setConfig|setDefaultTimeout|(^|[^\w])timeout\s*:|[{,]\s*timeout\s*[,}]|setTimeout\(|setInterval\(|(^|[^\w])sleep\(|pg_sleep\(|\}\)?\s*,\s*\d[\d_]{3,}\s*\)\s*;?\s*$|(waitFor|waitUntil)\(.*,\s*(\d[\d_]*|\{[^}]*\})\s*\)\s*;?\s*$|deadlineMs\s*:\s*(?!0\b)(\d|Infinity|Number\.MAX)/;
const SRC_RULE =
  /(^|[^\w])sleep\(|pg_sleep|(?<!\.)\bretry\b|\bretries\b|\bdelay(Ms)?\b|new Promise\(\s*\(?\s*\w*\s*\)?\s*=>\s*setTimeout|statement_timeout|lock_timeout/;
const CODE = /\.(ts|tsx|mjs|js|cjs)$/;
// A line without its string literals and comments: 'retry' as a job state, a test title or a
// procedure name ('jobs.retry') is no retry.
const bare = (text) =>
  text
    .replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, "''")
    .replace(/\/\*.*?\*\//g, '')
    .replace(/\/\/.*$/, '');

function cmdLoosen(mode) {
  const bad = [];
  for (const { file, text } of addedLines(mode)) {
    if (!CODE.test(file) || file.startsWith('autobuild/')) continue;
    let rule;
    if (/(^|\/)test\//.test(file) || /\.test\.tsx?$/.test(file)) rule = TEST_RULE;
    else if (/^(packages|apps)\/[^/]+\/src\//.test(file) || file.startsWith('tools/')) rule = SRC_RULE;
    else continue;
    if (!rule.test(bare(text))) continue;
    if (/\.end\(\{\s*timeout/.test(text)) continue;
    bad.push(`${file}: ${text.trim()}`);
  }
  if (bad.length) {
    console.error(bad.join('\n'));
    die('the added lines above wait a fixed time, wait longer, set a limit, retry or skip (QFX2.1); remove the race instead');
  }
  console.log(`loosen: no added line waits a fixed time, waits longer, sets a limit, retries or skips (${mode})`);
}

const WEAK =
  /\.(toBeGreaterThan|toBeGreaterThanOrEqual|toBeLessThan|toBeLessThanOrEqual|toContain|toContainEqual|toMatchObject|toBeDefined|toBeTruthy|toBeFalsy|toHaveProperty|toBeCloseTo)\s*\(|expect\.(arrayContaining|objectContaining|any|anything|stringContaining|stringMatching)\s*\(|\.not\./g;

function counts(text) {
  const titles = [...text.matchAll(/(?<![.\w$])(?:it|test|describe)(?:\.each\([\s\S]*?\))?\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((m) => m[2]);
  const cases = (text.match(/(?<![.\w$])(?:it|test)(?:\.each\([\s\S]*?\))?\s*\(/g) || []).length;
  const expects = (text.match(/\bexpect(?:\.poll|\.soft)?\s*\(/g) || []).length;
  const weak = (text.match(WEAK) || []).length;
  return { titles, cases, expects, weak };
}

function cmdKept(mode) {
  const ref = baseOf(mode);
  const steps = mode === '--track' ? Object.values(STEPS) : [STEPS[mode]];
  if (!steps[0]) die(`unknown step ${mode}`);
  const files = [...new Set(steps.flatMap((s) => s.kept))];
  const factFiles = [...new Set([...files, ...FACT_ONLY.filter(() => mode === '--track' || mode === 'TFX2S03')])];
  const bad = [];
  for (const f of factFiles) {
    const now = read(f);
    if (now === null) {
      bad.push(`${f} is gone`);
      continue;
    }
    for (const fact of FACTS[f] || []) if (!now.includes(fact)) bad.push(`${f} no longer holds ${JSON.stringify(fact)}`);
    if (FACT_ONLY.includes(f)) continue;
    const was = git('show', `${ref}:${f}`);
    if (!was) continue;
    const a = counts(was);
    const b = counts(now);
    if (b.cases < a.cases) bad.push(`${f}: ${b.cases} cases, ${a.cases} before`);
    if (b.expects < a.expects) bad.push(`${f}: ${b.expects} expect calls, ${a.expects} before`);
    if (b.weak > a.weak) bad.push(`${f}: ${b.weak} weak matchers (toBeGreaterThan..., toContain, toMatchObject, .not, ...), ${a.weak} before; put a new case in a new file if it needs one`);
    for (const t of a.titles) if (!b.titles.includes(t)) bad.push(`${f}: the case or block "${t}" is gone or renamed`);
  }
  // Every other test file the step (or track) changed: no case and no expect call fewer.
  const others = changedFiles(mode).filter((f) => /\.test\.tsx?$/.test(f) && !factFiles.includes(f));
  for (const f of others) {
    const was = git('show', `${ref}:${f}`);
    if (!was) continue;
    const now = read(f);
    if (now === null) {
      bad.push(`${f} is gone`);
      continue;
    }
    const a = counts(was);
    const b = counts(now);
    if (b.cases < a.cases) bad.push(`${f}: ${b.cases} cases, ${a.cases} before`);
    if (b.expects < a.expects) bad.push(`${f}: ${b.expects} expect calls, ${a.expects} before`);
  }
  if (bad.length) {
    console.error(bad.join('\n'));
    die('a test lost a case, an assertion or a fact it must keep, or gained a weaker matcher (QFX2.1)');
  }
  console.log(`kept: every case, title, expect call and fact of ${factFiles.join(', ') || 'no file'} is still there, no weak matcher added; ${others.length} other changed test files keep their cases and expect calls`);
}

function cmdOwned(step) {
  const s = STEPS[step];
  if (!s) die(`unknown step ${step}`);
  const changed = changedFiles(step);
  const bad = changed.filter(
    (f) => !matches(f, ALWAYS) && (!matches(f, s.allow) || matches(f, s.deny) || matches(f, FROZEN)),
  );
  if (bad.length) {
    console.error(bad.join('\n'));
    die(`${step} changed the files above, which are outside the paths it owns (see its brief, "Owns")`);
  }
  console.log(`owned: every changed file of ${step} is within its paths (${changed.length} files)`);
}

// Report lines may start with a list bullet ("- " or "* ") and go on after the value.
const B = '^(?:[-*]\\s+)?';
const ACCEPT_HEADINGS = ['Readings', 'Per test', 'Independent reviews', 'Not verified', 'For the chain session'];

function cmdReportAccept(file, text) {
  const bad = [];
  const heading = (h) => new RegExp(`^#+\\s*${h}\\s*$`, 'm');
  for (const h of ACCEPT_HEADINGS) if (!heading(h).test(text)) bad.push(`the heading "## ${h}" is missing`);
  const m = text.match(/^#+\s*Per test\s*$([\s\S]*?)(?=^#+\s|(?![\s\S]))/m);
  const section = m ? m[1] : '';
  for (const key of Object.values(TESTS).flatMap((t) => Object.keys(t))) {
    if (!section.includes(key)) bad.push(`the section "Per test" does not name the key ${key}`);
  }
  if (bad.length) {
    console.error(bad.map((x) => `${file}: ${x}`).join('\n'));
    die('the acceptance report lacks what its brief asks for ("Interfaces")');
  }
  console.log(`report: ${file} has its five headings and the seven keys under "Per test"`);
}

// TFX2S06 (QFX2.4): the old readiness command reproduced, the new test failing on it, the cause,
// the new test passing and the new command on the real K3 data set.
function cmdReportK3Ready(file, text) {
  const lines = text.split('\n').map((l) => l.trim());
  const has = (re) => lines.some((l) => re.test(l));
  const want = [
    [new RegExp(`${B}Reproduced k3-ready: (natural|forced)\\b`), '"Reproduced k3-ready: natural" (or forced)'],
    [new RegExp(`${B}Old command k3-ready: .*su postgres -c.{20,}`), '"Old command k3-ready: <the T08C command as you ran it> printed <its output>, on <a ready index>"'],
    [new RegExp(`${B}Old code under the new test k3-ready: .*\\bfailed\\b`), '"Old code under the new test k3-ready: <the shell case of the test with the old command in place of the new one>: failed <how>"'],
    [new RegExp(`${B}Cause k3-ready: .{20,}`), '"Cause k3-ready: <why the old command reads a ready index as not ready, in one sentence>"'],
    [new RegExp(`${B}Test k3-ready: .*\\bpassed\\b`), '"Test k3-ready: <the vitest command and its Tests line>, passed"'],
    [new RegExp(`${B}Live k3-ready: .*\\bready\\b.*RECORD_INDEX=off.*\\bexit 1\\b`), '"Live k3-ready: <node tools/kpi/k3-ready.mjs on the seeded erp_perf: its line, ready>; RECORD_INDEX=off: exit 1"'],
  ];
  const bad = want.filter(([re]) => !has(re)).map(([, what]) => `the line ${what} is missing`);
  if (bad.length) {
    console.error(bad.map((b) => `${file}: ${b}`).join('\n'));
    die('the step report lacks the k3-ready lines of its brief ("Done when")');
  }
  console.log(`report: ${file} has the k3-ready lines (reproduced, old command, old code under the new test, cause, test, live)`);
}

function cmdReport(step) {
  const file = `autobuild/reports/${step}.md`;
  const text = read(file);
  if (text === null) die(`${file} is missing`);
  if (step === 'TFX2S04') return cmdReportAccept(file, text);
  if (step === 'TFX2S06') return cmdReportK3Ready(file, text);
  if (step === 'TFX2S07a') return cmdReportK3Once(file, text);
  const tests = TESTS[step];
  if (!tests) die(`report: ${step} has no tests`);
  const lines = text.split('\n').map((l) => l.trim());
  const line = (re) => lines.find((l) => re.test(l));
  const esc = (k) => k.replace(/[-]/g, '\\-');
  const base = stepBase(step);
  const bad = [];
  let reproduced = 0;
  let answered = 0;
  for (const [key, testFile] of Object.entries(tests)) {
    const k = esc(key);
    const rep = line(new RegExp(`${B}Reproduced ${k}: (natural|forced|no)\\b`));
    const how = rep ? rep.match(/: (natural|forced|no)\b/)[1] : null;
    if (!rep) bad.push(`the line "Reproduced ${key}: natural", "... forced" or "... no" is missing`);
    else answered += 1;
    if (!line(new RegExp(`${B}Product bug ${k}: (yes|no)\\b`))) bad.push(`the line "Product bug ${key}: yes" or "... no" is missing`);
    if (!line(new RegExp(`${B}Proof ${k}: .*20 runs in a row passed under load`))) {
      bad.push(`the line "Proof ${key}: <the proof's summary line, with '20 runs in a row passed under load'>" is missing`);
    }
    if (how === 'no') {
      const nr = line(new RegExp(`${B}Not reproduced ${k}: `));
      if (!nr || !/--runs 100\b/.test(nr) || !/--load\b/.test(nr)) {
        bad.push(`"Reproduced ${key}: no" needs the line "Not reproduced ${key}: <the command, with --runs 100 and --load>, <what it printed>"`);
      }
      const touched = git('diff', base, '--name-only', '--', testFile).trim() || untracked().includes(testFile);
      if (touched) bad.push(`"Reproduced ${key}: no", so ${testFile} stays as it was: leave a test that cannot be made to fail (remove every temporary aid)`);
    } else if (how) {
      reproduced += 1;
      if (!line(new RegExp(`${B}Cause ${k}: .{20,}`))) {
        bad.push(`the line "Cause ${key}: <what the test raced against, in one sentence>" is missing`);
      }
    }
    if (how === 'forced') {
      if (!line(new RegExp(`${B}Aid ${k}: .{20,}`))) {
        bad.push(`"Reproduced ${key}: forced" needs the line "Aid ${key}: <the exact commands that set the aid up and remove it, and the run at which the old code failed>"`);
      }
      if (!line(new RegExp(`${B}Aid on repaired ${k}: .*\\bpassed\\b`))) {
        bad.push(`"Reproduced ${key}: forced" needs the line "Aid on repaired ${key}: <the same aid on the repaired code: command and result, which passed>"`);
      }
    }
  }
  if (answered === Object.keys(tests).length && reproduced === 0) {
    // No test of the step was reproduced: nothing may change but the report and the build's files.
    const changed = changedFiles(step).filter((f) => !matches(f, ALWAYS));
    if (changed.length) bad.push(`no test was reproduced, so nothing may change but the report and docs/DECISIONS.md; changed: ${changed.join(', ')}`);
  }
  if (bad.length) {
    console.error(bad.map((b) => `${file}: ${b}`).join('\n'));
    die('the step report lacks the per-test lines of its brief ("Done when")');
  }
  console.log(`report: ${file} has the per-test lines of ${Object.keys(tests).join(', ')}`);
}

// A rerun pass that is refused: a proof, the browser suite, and for TFX2S04 also pnpm verify.
const strictRerun = (id, c) =>
  /tfx2-proof\.mjs (proof|e2e-accept)\b/.test(c) || (id === 'TFX2S04' && /^pnpm verify\b|test:e2e\b/.test(c));

function rerunPasses() {
  let s;
  try {
    s = JSON.parse(read('autobuild/state.json'));
  } catch {
    die('autobuild/state.json cannot be read');
  }
  return Object.entries(s.steps || {})
    .filter(([id]) => id.startsWith('TFX2'))
    .flatMap(([id, x]) => (x.flaky_checks || []).map((c) => ({ id, c, strict: strictRerun(id, c) })));
}

function cmdFlaky(report) {
  const all = rerunPasses();
  if (report) {
    // docs/BUILD_REPORT.md, section of TFX2: one line per rerun pass, naming its step.
    const text = read('docs/BUILD_REPORT.md') || '';
    const i = text.indexOf('## Final build, track TFX2');
    const section = i < 0 ? '' : text.slice(i);
    const sLines = section.split('\n');
    const bad = [];
    for (const id of [...new Set(all.map((x) => x.id))]) {
      const n = all.filter((x) => x.id === id).length;
      if (sLines.filter((l) => l.includes(id) && /passed only on its rerun/.test(l)).length < n) {
        bad.push(`${id} has ${n} checks that passed only on their rerun: one line each naming ${id}, the check and "passed only on its rerun"`);
      }
    }
    if (all.some((x) => x.id === 'TFX2S04') && !sLines.some((l) => l.includes('KFX2.2') && /\bmissed\b/.test(l))) {
      bad.push('TFX2S04 has a check that passed only on its rerun, so a line must say KFX2.2 is missed');
    }
    if (bad.length) {
      console.error(bad.map((b) => `docs/BUILD_REPORT.md: ${b}`).join('\n'));
      die('the build report does not show every rerun pass of the track');
    }
    console.log(`flaky --report: the TFX2 section names all ${all.length} rerun passes (state.json)`);
    return;
  }
  for (const { id, c, strict } of all) if (!strict) console.log(`flaky (reported, not refused): ${id}: ${c.slice(0, 160)} passed on its rerun`);
  const bad = all.filter((x) => x.strict);
  if (bad.length) {
    for (const { id, c } of bad) console.error(`${id}: ${c.slice(0, 200)}`);
    die('a proof, the browser suite or the acceptance verify of TFX2 passed only on its rerun: that is a flaky result, not a repair');
  }
  console.log('flaky: no TFX2 proof, browser-suite check or acceptance verify passed only on its rerun');
}

function cmdSensitive(owed) {
  const found = [];
  for (const step of Object.keys(STEPS)) {
    const files = new Set();
    for (const c of stepCommits(step)) for (const f of git('show', '--name-only', '--format=', c).split('\n')) if (f) files.add(f);
    const hit = [...files].filter((f) => matches(f, SENSITIVE));
    if (hit.length) found.push([step, hit]);
  }
  for (const [step, hit] of found) console.log(`sensitive: ${step} changed ${hit.join(', ')}`);
  if (!found.length) console.log('sensitive: no TFX2 commit changed tenant-isolation, sign-in or permissions code');
  if (!owed) return;
  const table = read('autobuild/FABLE_OWED.md') || '';
  const missing = found.filter(([step]) => !table.includes(`| TFX2 | ${step} |`));
  if (missing.length) die(`autobuild/FABLE_OWED.md has no row "| TFX2 | <step> |" for ${missing.map(([s]) => s).join(', ')}`);
  if (found.length) console.log(`sensitive: autobuild/FABLE_OWED.md has a row for ${found.map(([s]) => s).join(', ')}`);
}

// ---------- K3 on a ready record index (QFX2.4, TFX2S06 and TFX2S07) ----------

const K3_SUMMARY = /list p95 [\d.]+ ms, grouped total [\d.]+ ms/;
const K3_LOG = `${TMP}/tfx2-accept-k3.log`;

function cmdK3Accept() {
  const name = 'accept-k3';
  const out = `${TMP}/tfx2-${name}.out`;
  fs.writeFileSync(out, '');
  const run = (c, args) => {
    const r = spawnSync(c, args, { encoding: 'utf8', maxBuffer: 1 << 28 });
    fs.appendFileSync(out, `$ ${[c, ...args].join(' ')} (exit ${r.status ?? r.error?.message})\n${r.stdout || ''}${r.stderr || ''}\n`);
    return r;
  };
  const notMeasured = (why) => {
    console.error(tail(out, 30));
    summary(name, `${name}: K3 not measured: ${why}`);
    process.exit(1);
  };
  if (!exists(K3_READY)) notMeasured(`${K3_READY} is missing (TFX2S06)`);
  for (const args of [['perf:seed'], ['db:migrate', '--target', 'perf'], ['db:online', '--target', 'perf']]) {
    const r = run('pnpm', args);
    if (r.status !== 0) notMeasured(`pnpm ${args.join(' ')} exit ${r.status ?? r.error?.message}`);
  }
  const ready = (when) => {
    const r = run('node', [K3_READY]);
    const last = (t) => (t || '').trim().split('\n').at(-1) || '';
    const line = last(r.stdout) || last(r.stderr);
    if (r.status !== 0) notMeasured(`the record index is not ready ${when} the run (node ${K3_READY} exit ${r.status}: ${line})`);
    return line;
  };
  const before = ready('before');
  const logLines = (read('docs/KPI_LOG.md') || '').split('\n').length;
  const r = run('pnpm', ['kpi:k3']);
  const k3Line = ((r.stdout || '').match(/^K3: .*$/m) || [])[0];
  if (r.status !== 0 || !k3Line) notMeasured(`pnpm kpi:k3 exit ${r.status}${k3Line ? '' : ', no "K3:" line'}`);
  const after = ready('after');
  let k3 = null;
  try {
    k3 = JSON.parse(read('autobuild/kpi.json')).K3;
  } catch {}
  if (!k3 || !Number.isFinite(k3.value) || !k3Line.startsWith(`K3: ${k3.detail}; target`)) {
    notMeasured('autobuild/kpi.json K3 is not the reading this run printed');
  }
  const rows = (read('docs/KPI_LOG.md') || '').split('\n').slice(logLines - 1)
    .filter((l) => /^\| [^|]+ \| [^|]+ \| K3 \| list p95 [\d.]+ ms; total [\d.]+ ms \|/.test(l));
  if (!rows.length) notMeasured('docs/KPI_LOG.md has no K3 row of this run');
  let start = 'no start reading';
  try {
    const s = JSON.parse(git('show', `${planCommit()}:autobuild/kpi.json`)).K3;
    start = `start reading at the plan commit: ${(s.detail || '').match(K3_SUMMARY)?.[0] ?? s.value}`;
  } catch {}
  summary(name, `${name}: pnpm kpi:k3 exit 0, ${k3Line} (${k3.pass ? 'target met' : 'target missed'}; ${start}; index before the run: ${before}; after: ${after})`);
}

// The builder of TFX2S07 copies the reading of its own k3-accept run and the gate measures again,
// so the section may name the reading of any successful k3-accept line in the log. (TFX2S07a
// measures once and its gate does not measure: k3-once ties the section to that one line.)
function cmdK3Report() {
  const text = read('docs/BUILD_REPORT.md') || '';
  const i = text.indexOf('## Final build, track TFX2');
  const section = (i < 0 ? '' : text.slice(i)).replace(/\s+/g, ' ');
  const readings = (read(K3_LOG) || '').split('\n')
    .filter((l) => /accept-k3: pnpm kpi:k3 exit 0/.test(l))
    .map((l) => l.match(K3_SUMMARY)?.[0])
    .filter(Boolean);
  const bad = ['QFX2.4', 'TFX2S06'].filter((w) => !section.includes(w));
  if (readings.length) {
    if (!section.includes(K3_READY)) bad.push(JSON.stringify(K3_READY));
    if (!readings.some((r) => section.includes(r))) bad.push(`the K3 reading of a successful k3-accept line of ${K3_LOG} (one of ${[...new Set(readings)].map((r) => JSON.stringify(r)).join(', ')})`);
  } else if (!section.includes('K3 not measured')) bad.push('"K3 not measured" (no successful k3-accept line in the log)');
  if (bad.length) die(`docs/BUILD_REPORT.md: the TFX2 section does not name ${bad.join(', ')}`);
  console.log(`k3-report: the TFX2 section names QFX2.4, TFX2S06${readings.length ? `, ${K3_READY} and a K3 reading of ${K3_LOG}` : ' and "K3 not measured"'}`);
}

// ---------- TFX2S07a: one K3 reading on a quiet machine, and the K3 verdict cell ----------

// A process that loads the machine: a test or browser run, a KPI or perf command, a proof.
const LOAD_RE =
  /vitest|playwright|tfx2-proof\.mjs (proof|e2e-accept|k3-accept)\b|pnpm(\.c?js)? (verify|test|kpi|perf:|dev:stack|accept:|rehearse)|tools\/kpi\/k\d|tools\/perf\/|tools\/accept\/run/;

function loadProcesses() {
  const ppidOf = (pid) => {
    try {
      const s = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      return Number(s.slice(s.lastIndexOf(')') + 2).split(' ')[1]) || 0;
    } catch {
      return 0;
    }
  };
  const mine = new Set();
  for (let pid = process.pid; pid > 1 && !mine.has(pid); pid = ppidOf(pid)) mine.add(pid);
  const found = [];
  for (const d of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(d) || mine.has(Number(d))) continue;
    let args = '';
    try {
      args = fs.readFileSync(`/proc/${d}/cmdline`, 'utf8').split('\0').filter(Boolean).join(' ');
    } catch {
      continue;
    }
    if (args && LOAD_RE.test(args)) found.push(`${d} ${args.slice(0, 160)}`);
  }
  return found;
}

function cmdIdle() {
  const load = (read('/proc/loadavg') || '').split(' ').slice(0, 3).join(' ');
  const busy = loadProcesses();
  if (exists(LOCK)) {
    let held = null;
    try {
      held = JSON.parse(read(LOCK));
    } catch {}
    const live = held && held.proof && alive(held.proof);
    busy.push(`${LOCK} present (${live ? `proof pid ${held.proof} alive` : 'stale: its proof is not running'}${held && held.pgid ? `, load group ${held.pgid}` : ''})`);
  }
  if (busy.length) {
    console.error(busy.join('\n'));
    summary('idle', `idle: busy: ${busy.length} (${busy.map((b) => b.slice(0, 60)).join('; ')}); load average ${load}`);
    process.exit(1);
  }
  summary('idle', `idle: ok (no test, browser, KPI or proof process, no ${LOCK}); load average ${load}`);
}

const replanTime = () => {
  const t = git('log', '-1', '--format=%cI', '--grep=^autobuild: replan').trim();
  return t ? Date.parse(t) : 0;
};
const stampOf = (l) => Date.parse(l.split(' ')[0]) || 0;
const k3Section = () => {
  const text = read('docs/BUILD_REPORT.md') || '';
  const i = text.indexOf('## Final build, track TFX2');
  return (i < 0 ? '' : text.slice(i)).replace(/\s+/g, ' ');
};

// The one k3-accept line of TFX2S07a, or a refusal.
function k3OnceLine() {
  const since = replanTime();
  const log = (read(K3_LOG) || '').split('\n').filter(Boolean);
  const runs = log.filter((l) => / accept-k3: /.test(l) && stampOf(l) >= since);
  if (runs.length !== 1) {
    die(`${K3_LOG} has ${runs.length} k3-accept lines since the last "autobuild: replan" commit; TFX2S07a measures exactly once (never again for a better number)`);
  }
  const line = runs[0];
  if (!/ accept-k3: pnpm kpi:k3 exit 0\b/.test(line)) die(`the k3-accept line since the replan is not a reading: ${line.slice(0, 300)}`);
  if (log.at(-1) !== line) die(`the k3-accept line of TFX2S07a is not the last line of ${K3_LOG}`);
  const idle = (read(`${TMP}/tfx2-idle.log`) || '').split('\n')
    .filter((l) => / idle: ok\b/.test(l) && stampOf(l) >= since && stampOf(l) <= stampOf(line));
  if (!idle.length) die(`no "idle: ok" line in ${TMP}/tfx2-idle.log between the replan commit and the k3-accept run (run "tfx2-proof.mjs idle" first)`);
  return line;
}

function cmdK3Once() {
  const line = k3OnceLine();
  const reading = line.match(K3_SUMMARY)?.[0];
  if (!reading) die(`no reading in the k3-accept line: ${line.slice(0, 300)}`);
  let k3 = null;
  try {
    k3 = JSON.parse(read('autobuild/kpi.json')).K3;
  } catch {}
  const bad = [];
  if (!k3 || !String(k3.detail || '').startsWith(reading)) bad.push(`autobuild/kpi.json K3 is not the reading "${reading}" (${k3 ? k3.detail : 'no K3'})`);
  const met = /\btarget met\b/.test(line);
  if (k3 && Boolean(k3.pass) !== met) bad.push(`autobuild/kpi.json K3 pass is ${k3.pass}, the k3-accept line says target ${met ? 'met' : 'missed'}`);
  if (!k3Section().includes(reading)) bad.push(`the TFX2 section of docs/BUILD_REPORT.md does not name "${reading}"`);
  if (bad.length) die(bad.join('; '));
  console.log(`k3-once: one k3-accept run since the replan, after "idle: ok"; "${reading}" (target ${met ? 'met' : 'missed'}) is in autobuild/kpi.json and the TFX2 section`);
}

const rawCells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
const normCell = (c) => c.replace(/^`|`$/g, '').replace(/\*\*/g, '');
const isRow = (l) => l.trim().startsWith('|');

async function cmdK3Cell() {
  const { verdictOf } = await import(new URL('../../tools/checks/report.mjs', import.meta.url));
  const bad = [];
  for (const f of ['docs/ARCHITECTURE.md', 'docs/DECISIONS.md', 'docs/HOWTO.md', 'docs/KPI_LOG.md']) {
    const removed = git('diff', '--numstat', 'HEAD', '--', f).trim().split(/\s+/)[1];
    if (removed && removed !== '0') bad.push(`${f}: ${removed} removed lines`);
  }
  const was = git('show', 'HEAD:docs/BUILD_REPORT.md').split('\n');
  const now = (read('docs/BUILD_REPORT.md') || '').split('\n');
  const isK3 = (l) => isRow(l) && normCell(rawCells(l)[0]) === 'K3';
  const wi = was.findIndex(isK3);
  const ni = now.findIndex(isK3);
  if (wi < 0 || ni < 0) die('docs/BUILD_REPORT.md: no table row whose first cell is K3');
  let top = wi;
  while (top > 0 && isRow(was[top - 1])) top -= 1;
  const col = rawCells(was[top]).map(normCell).indexOf('Verdict');
  if (col < 0) die(`docs/BUILD_REPORT.md: the table of the K3 row (line ${wi + 1}) has no Verdict column`);
  const a = rawCells(was[wi]);
  const b = rawCells(now[ni]);
  let k3 = null;
  try {
    k3 = JSON.parse(read('autobuild/kpi.json')).K3;
  } catch {}
  const verdict = verdictOf(k3);
  if (a.length !== b.length || a.some((c, i) => i !== col && c !== b[i])) {
    bad.push(`docs/BUILD_REPORT.md: the K3 row changed outside its Verdict cell (only the Verdict cell may change)`);
  }
  if (normCell(b[col] ?? '') !== verdict) bad.push(`docs/BUILD_REPORT.md: the Verdict cell of the K3 row says "${b[col]}", autobuild/kpi.json says "${verdict}"`);
  // Every other line of HEAD's build report is still there, in order (only lines added).
  const want = was.map((l, i) => (i === wi ? now[ni] : l));
  let j = 0;
  for (const l of now) if (j < want.length && l === want[j]) j += 1;
  if (j < want.length) bad.push(`docs/BUILD_REPORT.md: line ${j + 1} of HEAD is gone or changed (${JSON.stringify(want[j].slice(0, 80))}); only the K3 Verdict cell may change`);
  if (bad.length) {
    console.error(bad.join('\n'));
    die('the shared documents changed beyond the K3 Verdict cell, or that cell does not say the verdict of autobuild/kpi.json');
  }
  console.log(`k3-cell: no removed line except the K3 row of docs/BUILD_REPORT.md (line ${ni + 1}), whose Verdict cell ${a[col] === b[col] ? 'is unchanged' : `changed from "${a[col]}" to "${b[col]}"`}; it says "${verdict}" as autobuild/kpi.json`);
}

function cmdReportK3Once(file, text) {
  const lines = text.split('\n').map((l) => l.trim());
  const has = (re) => lines.some((l) => re.test(l));
  const line = k3OnceLine();
  const reading = line.match(K3_SUMMARY)?.[0] || '';
  const missed = !/\btarget met\b/.test(line);
  const want = [
    [/^#+\s*For the chain session\s*$/, 'the heading "## For the chain session"'],
    [new RegExp(`${B}Idle: .*idle: ok\\b`), '"Idle: <the idle: ok line of .tmp/tfx2-idle.log>"'],
    [new RegExp(`${B}K3 run: .*accept-k3: pnpm kpi:k3 exit 0.*${reading.replace(/[.]/g, '\\.')}`), `"K3 run: <the k3-accept line of .tmp/tfx2-accept-k3.log, as it is>" (with "${reading}")`],
    [new RegExp(`${B}K3 verdict cell: .{10,}`), '"K3 verdict cell: <docs/BUILD_REPORT.md line N, from <old> to <new>, or unchanged and why>"'],
    [new RegExp(`${B}TFX2 product files: .{20,}`), '"TFX2 product files: <every file under packages/, apps/, tools/, templates/, e2e/ that TFX2S01 to TFX2S06 changed>"'],
    [new RegExp(`${B}K3 path changed by TFX2: (no|yes)\\b.{10,}`), '"K3 path changed by TFX2: no|yes, <which of those files touch the record list or grouping path, or none>"'],
  ];
  if (missed) want.push([new RegExp(`${B}Repair track: .*autobuild/FINDINGS\\.md`), '"Repair track: <K3 missed on a ready index; autobuild/FINDINGS.md asks for a repair track>"']);
  const bad = want.filter(([re]) => !has(re)).map(([, what]) => `the line ${what} is missing`);
  if (bad.length) {
    console.error(bad.map((x) => `${file}: ${x}`).join('\n'));
    die('the step report lacks the lines of its brief ("Done when")');
  }
  console.log(`report: ${file} has the idle, K3 run, verdict cell, product files and K3 path lines${missed ? ' and the repair-track line' : ''}`);
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'proof') await cmdProof(rest);
else if (cmd === 'loosen') cmdLoosen(rest[0] || die('loosen <step>|--track'));
else if (cmd === 'kept') cmdKept(rest[0] || die('kept <step>|--track'));
else if (cmd === 'owned') cmdOwned(rest[0] || die('owned <step>'));
else if (cmd === 'report') cmdReport(rest[0] || die('report <step>'));
else if (cmd === 'flaky') cmdFlaky(rest.includes('--report'));
else if (cmd === 'e2e-accept') await cmdE2eAccept();
else if (cmd === 'accept-markers') cmdAcceptMarkers();
else if (cmd === 'sensitive') cmdSensitive(rest.includes('--owed'));
else if (cmd === 'k3-accept') cmdK3Accept();
else if (cmd === 'k3-report') cmdK3Report();
else if (cmd === 'idle') cmdIdle();
else if (cmd === 'k3-once') cmdK3Once();
else if (cmd === 'k3-cell') await cmdK3Cell();
else die('commands: proof, e2e-accept, accept-markers, loosen, kept, owned, report, flaky, sensitive, k3-accept, k3-report, idle, k3-once, k3-cell');
