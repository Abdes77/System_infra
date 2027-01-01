// Gate checks of track T20C (plan file: builders and reviewers read and run it, never edit it).
//   verify <step id>             runs the full `pnpm verify` to its end (start it detached, see T20C-gate.md) and
//                                appends the run to autobuild/reports/T20C-verify.json: exit code, seconds, what
//                                failed, hash of the code. No entry is ever removed
//   wait <step id>               waits up to 9 minutes for the step's last run and prints how it ended, or that it died
//   runs                         prints every run
//   verified <step id> [--run]   a green full run of any step of the track holds for the code as it is now, and every
//                                red run of this step is named in a `Finding: T20C-F...` line; --run: makes the run
//                                when there is none (the gate of T20CS04a)
//   files <step id>              uncommitted changes stay inside the step's paths
//   report <step id> <label> ... the report has a line that starts with each label
//   titles <file> <text> ...     the file holds each text
//   decisions <step id>          docs/DECISIONS.md, section of the track, has a line of the step
//   kl3 <step id>                KL3 again when uncommitted changes touch portal/ or limits/
//   k1 <step id>                 the suite kpi:k1 through accept:run; a stop on time alone needs a full green
//                                `pnpm kpi:k1 --gate`, a report line and a decision line
//   untouched                    no migration, screen, catalogue text, browser test or frozen file of the track, and
//                                no deleted file
//   foreseen <step id>           what an earlier attempt already recorded as missed (K3) or stopped (kpi:k1) has its
//                                report line and its decision line, so that this shows before the long runs
//   k3 <step id>                 the absolute reading, then this tree against the start of the track (parent of the
//                                plan commit) in turn on this machine. A grouped total over the target passes only
//                                when it is "not worse" and the start's own median, read in the same run, is over the
//                                target too; it then needs its report line and its decision line, and stays recorded
//                                as missed
//   k5 | k6 | k7                 the reading against the start. K5 is a time: when it fails against the value the
//                                start committed (another machine's), start and tree are measured in turn here
//                                (autobuild/reports/T20C-pairs.json) and the same tolerance judges the medians
//   docs                         the documents of Q20.39, the owed reviews and the findings
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { median, runOrder } from '../../tools/kpi/k3-compare.mjs';
import { LIST_P95_MAX_MS, logRow, TOTAL_MAX_MS } from '../../tools/kpi/k3.mjs';

process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const [cmd, ...args] = process.argv.slice(2);
const bad = [];
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const git = (...a) => spawnSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout;

// ---------- paths ----------

const PORTAL = 'packages/server/src/portal/';
const ALLOWED = {
  T20CS01: [
    PORTAL,
    'packages/server/test/portal/rate.test.ts',
    'packages/server/test/portal/limits-support.ts',
    'packages/server/test/isolation/portal.test.ts',
    'tools/kpi/limits.mjs',
    'tools/kpi/limits-child.ts',
    'tools/kpi/test/limits.test.ts',
  ],
  T20CS02: [
    'packages/config/src/fair-use.ts',
    'packages/config/test/fair-use.test.ts',
    'packages/server/src/limits/quota.ts',
    'packages/server/src/procedures/portal-users.ts',
    'packages/server/src/procedures/limits.ts',
    'packages/api-contract/src/contract/portal-users.ts',
    'packages/api-contract/src/contract/limits.ts',
    'packages/server/test/portal/quota.test.ts',
    'packages/server/test/portal/limits-support.ts',
    'packages/server/test/limits/status.test.ts',
    'packages/server/test/limits/quota.test.ts',
    'packages/server/test/isolation/portal.test.ts',
  ],
  T20CS03: [
    PORTAL,
    'packages/server/src/limits/',
    'packages/server/src/procedures/portal-users.ts',
    'packages/server/src/procedures/limits.ts',
    'packages/config/src/fair-use.ts',
    'packages/config/test/fair-use.test.ts',
    'packages/server/test/portal/',
    'packages/server/test/limits/',
    'packages/server/test/isolation/portal.test.ts',
    'packages/server/test/procedures/portal-users.test.ts',
    'docs/THREAT_MODEL.md',
    'docs/BUILD_REPORT.md',
    'docs/security/',
  ],
  // PLAN_REVIEW.md: its row on the replan comes back with the parked patch when it was not committed before.
  T20CS04: ['tools/accept/suites.json', 'docs/acceptance/', 'autobuild/PLAN_REVIEW.md'],
  T20CS05: ['docs/ARCHITECTURE.md', 'docs/RUNBOOK.md', 'docs/BUILD_REPORT.md', 'docs/HUMAN_TODO.md', '.env.example', 'autobuild/FABLE_OWED_T20C.md', 'autobuild/FINDINGS.md', 'docs/THREAT_MODEL.md'],
};
const ALWAYS = ['docs/DECISIONS.md', 'docs/KPI_LOG.md', 'autobuild/reports/T20C', 'autobuild/state.json', 'autobuild/kpi.json', 'autobuild/failed/'];
// A rescue step (T20CS01a) follows the paths of the step it replaces.
const stepOf = (id = '') => {
  const s = ALLOWED[id] ? id : id.replace(/[a-z]$/, '');
  if (!ALLOWED[s]) { console.error(`t20c-checks: no step "${id}"`); process.exit(2); }
  return s;
};

const changedFiles = () => git('status', '--porcelain', '-uall', '--no-renames', '-z').split('\0').filter(Boolean).map((l) => l.slice(3));
const isDirOrPrefix = (p) => p.endsWith('/') || p === 'autobuild/reports/T20C';
function files() {
  const ok = [...ALWAYS, ...ALLOWED[stepOf(args[0])]];
  const changed = changedFiles();
  for (const f of changed) if (!ok.some((p) => (isDirOrPrefix(p) ? f.startsWith(p) : f === p))) bad.push(`${f} is outside this step's paths`);
  return `${changed.length} changed files`;
}

// ---------- the full verify ----------

const CODE = ['packages', 'apps', 'tools', 'templates', 'e2e', 'contracts', '.github', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'vitest.config.ts', 'biome.json', '.dependency-cruiser.cjs', '.env.test', '.env.example'];
function codeHash() {
  const h = createHash('sha256');
  const list = git('ls-files', '-co', '--exclude-standard', '-z', '--', ...CODE).split('\0').filter((f) => f && existsSync(f));
  for (const f of [...new Set(list)].sort()) h.update(`${f}\0${createHash('sha256').update(readFileSync(f)).digest('hex')}\n`);
  return h.digest('hex');
}
const RUNS = 'autobuild/reports/T20C-verify.json';
const MAX_RED = 3;
const logFile = (id) => `.tmp/${id}-verify.log`;
const loadRuns = () => JSON.parse(read(RUNS) || '[]');
const saveRuns = (list) => { mkdirSync('autobuild/reports', { recursive: true }); writeFileSync(RUNS, `${JSON.stringify(list, null, 2)}\n`); };
const alive = (r) => read(`/proc/${r.pid}/cmdline`).includes('t20c-checks.mjs');
/** `running`, `green`, `red`, or `died`: its process is gone and it wrote no end. */
const stateOf = (r) => (r.exit === null ? (alive(r) ? 'running' : 'died') : r.exit === 0 && !r.changedWhileRunning && r.testFiles >= 1000 ? 'green' : 'red');
const line = (r) => {
  const how = { running: `still running (log: ${logFile(r.step)})`, died: `run ${r.run} DIED: its process is gone and it wrote no end`, green: `Verify: exit 0 in ${r.seconds} s`, red: `Verify RED: exit ${r.exit} in ${r.seconds} s; failed: ${r.failed.join(', ')}` };
  return how[stateOf(r)];
};
const redOn = (list, code) => list.filter((r) => ['red', 'died'].includes(stateOf(r)) && r.code === code);

function fullRun(id) {
  const code = codeHash();
  const list = loadRuns();
  if (list.some((r) => stateOf(r) === 'running')) { bad.push('a full run is going on already'); return null; }
  if (redOn(list, code).length >= MAX_RED) { bad.push(`${MAX_RED} runs on this same code were red: no further run without a change (T20C-gate.md)`); return null; }
  const t0 = Date.now();
  const entry = { run: list.length + 1, step: id, at: new Date(t0).toISOString(), pid: process.pid, seconds: null, exit: null, testFiles: 0, passed: 0, failed: [], changedWhileRunning: false, code };
  saveRuns([...list, entry]);
  mkdirSync('.tmp', { recursive: true });
  const fd = openSync(logFile(id), 'w');
  const r = spawnSync('pnpm', ['verify'], { stdio: ['ignore', fd, fd] });
  closeSync(fd);
  const j = JSON.parse(read('.tmp/verify/vitest.json') || 'null');
  const failed = (j?.testResults ?? []).filter((f) => f.status !== 'passed').map((f) => f.name.replace(`${process.cwd()}/`, ''));
  Object.assign(entry, { seconds: Math.round((Date.now() - t0) / 1000), exit: r.status ?? 1, testFiles: j?.testResults?.length ?? 0, passed: j?.numPassedTests ?? 0, changedWhileRunning: codeHash() !== code });
  if (entry.changedWhileRunning) failed.push('files changed while it ran');
  if (entry.exit === 0 && entry.testFiles < 1000) failed.push('not a full run');
  if (entry.exit !== 0 && !failed.length) failed.push(read(logFile(id)).match(/verify: FAILED at "([^"]+)"/)?.[1] ?? 'unknown phase');
  entry.failed = failed;
  saveRuns(loadRuns().map((x) => (x.run === entry.run ? entry : x)));
  if (stateOf(entry) !== 'green') bad.push(line(entry));
  return entry;
}
function verify() {
  stepOf(args[0]);
  const r = fullRun(args[0]);
  return r ? line(r) : '';
}

function wait() {
  const id = args[0];
  stepOf(id);
  const until = Date.now() + 9 * 60_000;
  const last = () => loadRuns().filter((r) => r.step === id).at(-1);
  // A run just started detached needs a moment to write its entry.
  for (let i = 0; i < 30 && (!last() || stateOf(last()) !== 'running'); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  if (!last()) return `no run of ${id} was started (see .tmp/${id}-run.log)`;
  while (stateOf(last()) === 'running' && Date.now() < until) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
  return line(last());
}
const runs = () => loadRuns().map((r) => `${r.run} ${r.step} ${r.at} ${r.code.slice(0, 12)} ${line(r)}`).join('\n') || 'no run yet';

const stepText = (id) => `${read(`autobuild/reports/${id}.md`)}\n${read(`autobuild/reports/${id}.review.md`)}`;
/** The `Finding: T20C-F<n>: ...` lines of a text (a finding is one unwrapped line). */
const findingLines = (text) => text.split('\n').filter((l) => /^[-* ]*Finding: T20C-F\d+[a-z]?\b/.test(l));
function verified() {
  const [id, flag] = args;
  stepOf(id);
  const named = findingLines(stepText(id)).join('\n');
  for (const r of loadRuns().filter((x) => x.step === id && ['red', 'died'].includes(stateOf(x)))) {
    const items = stateOf(r) === 'died' ? [`run ${r.run} died`] : r.failed;
    for (const f of items) if (!named.includes(f)) bad.push(`run ${r.run} of ${id} failed on "${f}": no line "Finding: T20C-F<n>: ..." of the build or review report names it (autobuild/steps/T20C-gate.md)`);
  }
  if (bad.length) return '';
  const code = codeHash();
  let green = loadRuns().find((r) => stateOf(r) === 'green' && r.code === code);
  if (!green && flag === '--run') {
    const r = fullRun(id);
    if (!r || bad.length) return '';
    green = r;
  }
  if (!green) { bad.push('no green full pnpm verify of the track holds for the code, tests and tools as they are now: run it (autobuild/steps/T20C-gate.md)'); return ''; }
  if (flag !== '--run' && !/^Verify: exit 0 in [0-9]+ s\b/m.test(stepText(id))) bad.push(`autobuild/reports/${id}.md: no line "Verify: exit 0 in <s> s"`);
  return `run ${green.run} of ${green.step}: exit 0 in ${green.seconds} s, ${green.passed} tests in ${green.testFiles} files, code ${green.code.slice(0, 12)}`;
}

// ---------- report, titles, decisions ----------

function report() {
  const [id, ...labels] = args;
  stepOf(id);
  const file = `autobuild/reports/${id}.md`;
  const lines = read(file).split('\n');
  for (const l of labels) if (!lines.some((x) => x.replace(/^[-*] /, '').startsWith(l))) bad.push(`${file}: no line that starts with "${l}"`);
  return `${labels.length} labels`;
}

function titles() {
  const [file, ...wanted] = args;
  const text = read(file);
  if (!text) bad.push(`${file} is missing`);
  for (const w of wanted) if (!text.includes(w)) bad.push(`${file} lacks "${w}"`);
  return `${wanted.length} texts`;
}

/** The lines of a `## ` section whose heading starts with `head`; null without it. */
function section(file, head) {
  const lines = read(file).split('\n');
  const at = lines.findIndex((l) => l.startsWith(head));
  if (at < 0) { bad.push(`${file}: no heading "${head}"`); return ''; }
  const end = lines.findIndex((l, i) => i > at && l.startsWith('## '));
  return lines.slice(at, end < 0 ? undefined : end).join('\n');
}

function decisions() {
  const id = args[0];
  stepOf(id);
  if (!section('docs/DECISIONS.md', '## Final build, track T20C').includes(`\n- ${id}:`)) bad.push(`docs/DECISIONS.md, section "Final build, track T20C": no line "- ${id}: ..."`);
  return 'decisions';
}

function run(command, argv, opts = {}) {
  const t0 = Date.now();
  const r = spawnSync(command, argv, { encoding: 'utf8', maxBuffer: 1 << 28, ...opts });
  console.log(`$ ${command} ${argv.join(' ')} -> ${r.status} in ${Math.round((Date.now() - t0) / 1000)} s\n${`${r.stdout ?? ''}${r.stderr ?? ''}`.split('\n').slice(-25).join('\n')}`);
  return r.status === 0;
}

function kl3() {
  const id = args[0];
  stepOf(id);
  const touched = changedFiles().filter((f) => f.startsWith(PORTAL) || f.startsWith('packages/server/src/limits/'));
  if (!touched.length) return 'no uncommitted change under portal/ or limits/: KL3 not measured again';
  if (!run('pnpm', ['kpi:limits', '--only', 'KL3', '--gate'], { env: { ...process.env, KL_STEP: id } })) bad.push('pnpm kpi:limits --only KL3 --gate failed');
  return 'KL3 met';
}

const decisionLines = (id) => section('docs/DECISIONS.md', '## Final build, track T20C').split('\n').filter((l) => l.startsWith(`- ${id}:`));

function k1Note(id) {
  if (!/^[-* ]*Time only: kpi:k1\b/m.test(stepText(id))) bad.push(`the suite kpi:k1 stopped at its limit, every case passes without it: autobuild/reports/${id}.md needs a line "Time only: kpi:k1 ..." with both times`);
  if (!decisionLines(id).some((l) => l.includes('kpi:k1'))) bad.push(`docs/DECISIONS.md: no line "- ${id}: ..." on kpi:k1 stopping on time`);
}

function k1() {
  const id = args[0];
  stepOf(id);
  if (run('pnpm', ['accept:run', '--only', 'kpi:k1', '--strict'])) return 'suite kpi:k1 passed';
  const entry = JSON.parse(read('docs/acceptance/suites.json') || '[]').find((e) => e.id === 'kpi:k1');
  if (entry?.timedOut !== true) { bad.push('the suite kpi:k1 failed, and not on time'); return ''; }
  if (!run('pnpm', ['kpi:k1', '--gate'])) { bad.push('the suite kpi:k1 stopped at its limit and the full pnpm kpi:k1 --gate is red'); return ''; }
  k1Note(id);
  return 'kpi:k1 stopped at its limit (recorded so); the full run is green and the note is there';
}

/** What the track leaves alone, against `main` (a merge of `main` into the track counts for nothing). */
function untouched() {
  const from = git('merge-base', 'HEAD', 'origin/main').trim() || git('log', '--reverse', '--format=%H', '--grep=^autobuild: plan for erp-final-T20C').split('\n')[0];
  if (!from) { bad.push('neither a merge base with origin/main nor the plan commit was found'); return ''; }
  const paths = ['apps', 'e2e', 'packages/db', 'packages/i18n/locales', 'docs/contracts', 'tools/contract-frozen.json', ':(glob)packages/*/test/contract/**'];
  const changed = `${git('diff', '--name-only', from, '--', ...paths)}${git('ls-files', '-o', '--exclude-standard', '--', ...paths)}`;
  for (const f of changed.split('\n').filter(Boolean)) bad.push(`${f} differs from main: this track changes none of it`);
  const gone = git('diff', '--name-only', '--diff-filter=D', '--no-renames', from, '--', '.', ':(exclude)autobuild/archive');
  for (const f of gone.split('\n').filter(Boolean)) bad.push(`${f} is on main and deleted here`);
  return `no deleted file; apps, e2e, packages/db, catalogues and frozen files as on ${from.slice(0, 8)}`;
}

// ---------- readings against the start ----------

/** The plan commit and its parent, the start of the track; null (and a problem) when there is none. */
function start() {
  const plan = git('log', '--reverse', '--format=%H', '--grep=^autobuild: plan for erp-final-T20C').split('\n')[0];
  if (!plan) { bad.push('plan commit not found'); return null; }
  const base = git('rev-parse', '--verify', '-q', `${plan}~1`).trim();
  if (!base) { bad.push(`the parent of the plan commit ${plan} is not in this checkout (git fetch --unshallow origin)`); return null; }
  return { base, kpi: JSON.parse(git('show', `${base}:autobuild/kpi.json`)) };
}
const reading = (k) => JSON.parse(read('autobuild/kpi.json') || '{}')[k]?.value;

const K3_FILE = 'docs/acceptance/k3-vs-base.json';
/** The K3 reading of autobuild/kpi.json with its two numbers, or null. */
function k3Reading() {
  const k = JSON.parse(read('autobuild/kpi.json') || '{}').K3;
  const m = /^list p95 ([\d.]+) ms, grouped total ([\d.]+) ms\b/.exec(k?.detail ?? '');
  return m && k.value === Number(m[1]) ? { list: Number(m[1]), total: Number(m[2]), pass: k.pass === true } : null;
}
/** [branch, start] medians of every comparison with this start that ended "not worse": the file and the log. */
function k3Medians(base) {
  const r = JSON.parse(read(K3_FILE) || 'null');
  const out = r?.base?.commit === base && r.verdict === 'not worse' ? [[r.branch.medianTotalMs, r.base.medianTotalMs]] : [];
  for (const l of read('docs/KPI_LOG.md').split('\n')) {
    const m = /\| K3 vs base \| branch median total ([\d.]+) ms, base ([\d.]+) ms .*\| not worse than ([0-9a-f]{8});/.exec(l);
    if (m && base.startsWith(m[3])) out.push([Number(m[1]), Number(m[2])]);
  }
  return out;
}
/** A missed K3 is said in the open: the report line with two medians that were read, and the decision line. */
function k3Note(id, base) {
  const known = k3Medians(base);
  const lines = read(`autobuild/reports/${id}.md`).split('\n').filter((l) => /^[-* ]*Missed here: K3\b/.test(l));
  const numbers = (l) => (l.replace(/(\d),(?=\d{3}(?!\d))/g, '$1').match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  if (!lines.some((l) => known.some((pair) => pair.every((n) => numbers(l).includes(n))))) bad.push(`K3 misses its absolute target here: autobuild/reports/${id}.md needs a line "Missed here: K3 ..." with the medians of branch and start of one comparison (${K3_FILE} or a "K3 vs base" row of docs/KPI_LOG.md): ${[...new Set(known.map(([b, s]) => `${b} and ${s} ms`))].join('; ') || 'none read yet'}`);
  if (!decisionLines(id).some((l) => /\bK3\b/.test(l) && l.includes('missed'))) bad.push(`docs/DECISIONS.md: no line "- ${id}: ..." that says K3 is missed here`);
}

function k3() {
  const id = args[0];
  stepOf(id);
  const s = start();
  if (!s) return '';
  // Without --gate the command fails only when it has no reading; the target is judged right below.
  if (!run('pnpm', ['kpi:k3'])) { bad.push('pnpm kpi:k3 gave no reading'); return ''; }
  const now = k3Reading();
  if (!now) { bad.push('autobuild/kpi.json: the K3 reading has no list p95 and grouped total'); return ''; }
  if (!(now.list <= LIST_P95_MAX_MS)) { bad.push(`K3: list p95 ${now.list} ms misses its ${LIST_P95_MAX_MS} ms`); return ''; }
  const missed = now.total > TOTAL_MAX_MS;
  if (now.pass === missed) { bad.push(`K3: recorded as ${now.pass ? 'met' : 'missed'} with list p95 ${now.list} ms and grouped total ${now.total} ms`); return ''; }
  if (!run('node', ['tools/kpi/k3-compare.mjs', '--base', s.base, '--rounds', '3'])) { bad.push('K3 is worse than at the start, or could not be compared (tools/kpi/k3-compare.mjs)'); return ''; }
  const r = JSON.parse(read(K3_FILE));
  const medians = `grouped total, medians of 3 in turn on this machine: start ${r.base.medianTotalMs} ms, branch ${r.branch.medianTotalMs} ms, ${r.verdict}`;
  if (!missed) return `K3 at target: list p95 ${now.list} ms, grouped total ${now.total} ms; ${medians}`;
  if (r.base.commit !== s.base || r.verdict !== 'not worse') bad.push(`${K3_FILE} is not this comparison`);
  if (!(r.branch.medianListP95Ms <= LIST_P95_MAX_MS)) bad.push(`K3: median list p95 ${r.branch.medianListP95Ms} ms misses its ${LIST_P95_MAX_MS} ms`);
  if (!(r.base.medianTotalMs > TOTAL_MAX_MS)) bad.push(`K3 missed: grouped total ${now.total} ms, while the start meets the ${TOTAL_MAX_MS} ms in the same run (median ${r.base.medianTotalMs} ms): the machine does not explain it`);
  k3Note(id, s.base);
  return `K3 MISSED its absolute target on this machine and stays recorded so: grouped total ${now.total} ms against ${TOTAL_MAX_MS} ms (list p95 ${now.list} ms, met); the start misses it too; ${medians}`;
}

function foreseen() {
  const id = args[0];
  stepOf(id);
  const s = start();
  if (!s) return '';
  const said = [];
  if (k3Reading()?.pass === false) { k3Note(id, s.base); said.push('K3 missed'); }
  if (JSON.parse(read('docs/acceptance/suites.json') || '[]').find((e) => e.id === 'kpi:k1')?.timedOut === true) { k1Note(id); said.push('kpi:k1 stopped on time'); }
  return said.length ? `recorded and noted: ${said.join(', ')}` : 'nothing recorded as missed';
}

/** Runs `fn(dir)` in an installed checkout of the start outside the repository; undefined when there is none. */
function withStart(base, fn) {
  const dir = join(process.env.TMPDIR || tmpdir(), `t20c-base-${base.slice(0, 8)}`);
  const drop = () => { git('worktree', 'remove', '--force', dir); rmSync(dir, { recursive: true, force: true }); git('worktree', 'prune'); };
  drop();
  try {
    if (run('git', ['worktree', 'add', '--detach', dir, base]) && (run('pnpm', ['install', '--frozen-lockfile', '--offline'], { cwd: dir }) || run('pnpm', ['install', '--frozen-lockfile'], { cwd: dir }))) return fn(dir);
  } finally {
    drop();
  }
  return undefined;
}

const PAIRS = 'autobuild/reports/T20C-pairs.json';
const ROUNDS = 3;
/**
 * A time of the start and of this tree, measured in turn on this machine (start, tree, tree, start, ...), each
 * with its own code: the medians, or null (and a problem). The tree's runs must meet the absolute target.
 * Every pair stays in T20C-pairs.json and has a row in docs/KPI_LOG.md.
 */
function pairs(id, base, limit, unit) {
  const got = { base: [], branch: [] };
  const ok = withStart(base, (dir) => runOrder(ROUNDS).every((side) => {
    const [cwd, gate] = side === 'base' ? [dir, []] : [process.cwd(), ['--gate']];
    if (!run('pnpm', [`kpi:${id.toLowerCase()}`, ...gate], { cwd })) return false;
    const { value } = JSON.parse(read(join(cwd, 'autobuild/kpi.json')))[id];
    got[side].push(value);
    console.log(`${id} ${side} ${value} ${unit}`);
    return Number.isFinite(value);
  }));
  if (!ok) { bad.push(`${id} of the start and of this tree could not be measured in turn, or this tree misses its target (readings so far: ${JSON.stringify(got)})`); return null; }
  const m = { base: median(got.base), branch: median(got.branch) };
  const allowed = limit(m.base);
  const entry = { kpi: id, at: new Date().toISOString(), base, branch: git('rev-parse', 'HEAD').trim(), unit, readings: got, medians: m, allowed, verdict: m.branch <= allowed ? 'not worse' : 'worse' };
  writeFileSync(PAIRS, `${JSON.stringify([...JSON.parse(read(PAIRS) || '[]'), entry], null, 2)}\n`);
  logRow(process.cwd(), `| ${entry.at.slice(0, 10)} | T20C | ${id} vs base | branch median ${m.branch} ${unit}, base ${m.base} ${unit} | ${entry.verdict} than ${base.slice(0, 8)} (allowed ${Math.round(allowed * 100) / 100} ${unit}); ${ROUNDS} rounds each, in turn on one machine |`);
  return entry;
}

function k5() {
  const s = start();
  if (!s) return '';
  if (!run('pnpm', ['kpi:k5', '--gate'])) { bad.push('pnpm kpi:k5 --gate failed'); return ''; }
  const limit = (atStart) => atStart * 1.5 + 1;
  const first = `K5 ${s.kpi.K5?.value} (committed by the start) -> ${reading('K5')} s`;
  if (reading('K5') <= limit(s.kpi.K5?.value)) return first;
  console.log(`${first}: over the allowed x1.5 + 1 s; that value may come from another machine, so both are measured here`);
  const p = pairs('K5', s.base, limit, 's');
  if (!p) return '';
  const both = `medians of ${ROUNDS} in turn on this machine: start ${p.medians.base} s, branch ${p.medians.branch} s`;
  if (p.verdict !== 'not worse') bad.push(`K5 is worse than at the start (allowed: x1.5 + 1 s of timing noise); ${both}`);
  return `${first}; ${both}`;
}

// The shell is a size and measured here on both sides. The navigation time has its absolute target only: no
// value of the start is compared with it, so there is no reading of another machine to replace.
function k6() {
  const s = start();
  if (!s) return '';
  const shell = (root) => JSON.parse(read(join(root, 'apps/client/dist/bundle-report.json')) || '{}').shellKb;
  const before = withStart(s.base, (dir) => (run('node', ['tools/bundle/report.mjs'], { cwd: dir }) ? shell(dir) : undefined));
  if (before === undefined) { bad.push('the client shell at the start could not be measured'); return ''; }
  if (!run('pnpm', ['kpi:k6', '--gate'])) bad.push('pnpm kpi:k6 --gate failed');
  const now = reading('K6')?.shellKb;
  if (!(now <= before + 0.5)) bad.push(`K6: the client shell went from ${before} to ${now} kB (allowed: 0.5 kB more)`);
  return `K6 shell ${before} -> ${now} kB, navigation p95 ${reading('K6')?.navP95Ms} ms`;
}

function k7() {
  const s = start();
  if (!s) return '';
  if (!run('pnpm', ['kpi:k7', '--gate'])) bad.push('pnpm kpi:k7 --gate failed');
  if (!(reading('K7') >= s.kpi.K7?.value)) bad.push(`K7 ${s.kpi.K7?.value} -> ${reading('K7')}: worse than at the start`);
  return `K7 ${s.kpi.K7?.value} -> ${reading('K7')}`;
}

// ---------- documents ----------

/** What stands for the suite `verify`, which accept:run did not run, is said in the open. */
function verifyLine() {
  const green = loadRuns().filter((r) => stateOf(r) === 'green').at(-1);
  if (!green) { bad.push(`${RUNS}: no green full run`); return; }
  const want = ['accept:run', 'did not run', 'time-out', `${green.seconds} s`, `${green.testFiles} test files`, green.code.slice(0, 12)];
  for (const [name, text] of [['docs/BUILD_REPORT.md', section('docs/BUILD_REPORT.md', '## Final build, track T20C')], ['autobuild/reports/T20CS05.md', stepText('T20CS05')]]) {
    if (!text.split('\n').some((l) => want.every((w) => l.includes(w)))) bad.push(`${name}: no one line on the suite verify with ${want.map((w) => `"${w}"`).join(', ')}`);
  }
}
/** Every owed review has its row and every finding of the reports its line. */
function owed() {
  const rows = read('autobuild/FABLE_OWED_T20C.md');
  for (const id of ['T20CS01', 'T20CS02', 'T20CS03']) if (!rows.includes(`| T20C | ${id} |`)) bad.push(`autobuild/FABLE_OWED_T20C.md: no row of ${id}`);
  const known = read('autobuild/FINDINGS.md');
  const reports = readdirSync('autobuild/reports').filter((f) => /^T20C.*\.md$/.test(f)).map((f) => read(`autobuild/reports/${f}`)).join('\n');
  for (const id of new Set(findingLines(reports).map((l) => l.match(/T20C-F\d+[a-z]?/)[0]))) if (!new RegExp(`${id}(?![0-9a-z])`).test(known)) bad.push(`autobuild/FINDINGS.md lacks ${id}`);
}

/** A K3 that is recorded as missed is written as missed: the row of the track's section, the line of the report. */
function k3Said() {
  if (k3Reading()?.pass !== false) return;
  for (const [name, text, own] of [['docs/BUILD_REPORT.md, "Final build, track T20C"', section('docs/BUILD_REPORT.md', '## Final build, track T20C'), /^\| *K3\b/], ['autobuild/reports/T20CS05.md', read('autobuild/reports/T20CS05.md'), /^[-* ]*K3:/]]) {
    const lines = text.split('\n').filter((l) => own.test(l));
    if (!lines.length || lines.some((l) => !l.includes('missed'))) bad.push(`${name}: K3 is recorded as missed, and its line does not say "missed"`);
  }
}
/** The three findings of the independent review of the sign-in repair are handed on, not repaired here. */
function repairReview() {
  const known = read('autobuild/FINDINGS.md').split('\n');
  const reports = readdirSync('autobuild/reports').filter((f) => /^T20C.*\.md$/.test(f)).map((f) => read(`autobuild/reports/${f}`)).join('\n');
  const taken = new Set(findingLines(reports).map((l) => l.match(/T20C-F\d+[a-z]?/)[0]));
  const signIn = section('docs/THREAT_MODEL.md', '## Portal sign-in and sessions (track T20A)');
  for (const [n, words] of [[1, ['open']], [2, ['open']], [3, ['accepted residual', 'after-answer.ts']]]) {
    const l = known.find((x) => x.includes(`T20CS03.repair-review.md, finding ${n}`));
    const id = l?.match(/T20C-F\d+/)?.[0];
    if (!id || words.some((w) => !l.includes(w))) { bad.push(`autobuild/FINDINGS.md: no line with an id T20C-F<n>, "T20CS03.repair-review.md, finding ${n}" and ${words.map((w) => `"${w}"`).join(', ')}`); continue; }
    if (taken.has(id)) bad.push(`autobuild/FINDINGS.md: ${id} of repair-review finding ${n} is taken already`);
    taken.add(id);
    if (n < 3 && !new RegExp(`${id}(?!\\d)`).test(signIn)) bad.push(`docs/THREAT_MODEL.md, "Portal sign-in and sessions (track T20A)": ${id} is not among the residual risks`);
  }
  if (!read('autobuild/FABLE_OWED_T20C.md').split('\n').some((l) => l.startsWith('| T20C | T20CS03 |') && l.includes('d40810833'))) bad.push('autobuild/FABLE_OWED_T20C.md: the row of T20CS03 does not name the repair d40810833');
}

function docs() {
  const need = (file, head, words) => {
    const s = section(file, head);
    if (s) for (const w of words) if (!s.includes(w)) bad.push(`${file}, "${head}": lacks "${w}"`);
  };
  need('docs/ARCHITECTURE.md', '## Portal fair use (track T20C)', ['rate.portal', 'rate.tenant', 'portalRateStage', 'portalRateSubject', 'ceilingRefusal', 'portal.users', 'portal.links', 'QUOTA_EXCEEDED', 'per process', 'front door', 'rateStore', '/api/portal/bootstrap', 'db.concurrent']);
  need('docs/RUNBOOK.md', '## Portal fair use (track T20C)', ['overrides.setLimit', 'rate.portal', 'portal.users', 'portal.links', 'limits.enforce', 'over.portal.users', 'LIMITS_ENFORCE', 'limits.status']);
  need('docs/BUILD_REPORT.md', '## Final build, track T20C', ['KP6', 'KL3', 'K1', 'K2', 'K3', 'K5', 'K6', 'K7', 'portal:rate', 'pnpm verify', 'UI_DEFERRED', 'Deploy: nothing', 'Not verified']);
  verifyLine();
  owed();
  repairReview();
  k3Said();
  if (!read('docs/BUILD_REPORT.md').split('\n').some((l) => l.startsWith('| portal:rate |'))) bad.push('docs/BUILD_REPORT.md: no row of the suite portal:rate');
  if (!section('docs/HUMAN_TODO.md', '## Portals').includes('LIMITS_ENFORCE')) bad.push('docs/HUMAN_TODO.md, "Portals": no line on LIMITS_ENFORCE for the portal project');
  need('docs/RUNBOOK.md', '## Tenant limits', ['portal.users', 'portal.links', 'portal project']);
  const env = read('.env.example').split('\n');
  if (!env[env.findIndex((l) => l.startsWith('LIMITS_ENFORCE=')) - 1]?.includes('portal')) bad.push('.env.example: the comment of LIMITS_ENFORCE does not name the portal');
  if (!read('docs/HUMAN_TODO.md').split('\n').some((l, i, all) => l.startsWith('12.T06C-5') && `${l}\n${all[i + 1]}`.includes('portal'))) bad.push('docs/HUMAN_TODO.md, 12.T06C-5: no pointer to the portal project');
  const arch = read('docs/ARCHITECTURE.md').replace(/\s+/g, ' ');
  for (const stale of ['The portal has no request bucket', 'T20C: records and actions for portal users', 'Nothing charges the `key` and `portal` buckets yet']) if (arch.includes(stale)) bad.push(`docs/ARCHITECTURE.md still says "${stale}"`);
  for (const l of git('diff', '--numstat', 'HEAD', '--', 'docs').split('\n').filter(Boolean)) {
    const [, removed, f] = l.split('\t');
    if (Number(removed) > ({ 'docs/ARCHITECTURE.md': 10, 'docs/THREAT_MODEL.md': 0 }[f] ?? 6)) bad.push(`${f}: ${removed} lines removed; only the lines the brief names may change`);
  }
  return 'documents';
}

const commands = { verify, wait, runs, verified, files, report, titles, decisions, kl3, k1, untouched, foreseen, k3, k5, k6, k7, docs };
if (!commands[cmd]) { console.error(`usage: node autobuild/steps/t20c-checks.mjs ${Object.keys(commands).join('|')}`); process.exit(2); }
const done = commands[cmd]();
if (bad.length) { console.error(`t20c-checks ${cmd}: ${bad.length} problem(s)\n${bad.slice(0, 40).map((b) => `  ${b}`).join('\n')}`); process.exit(1); }
console.log(['verify', 'wait', 'runs'].includes(cmd) ? done : `t20c-checks ${cmd}: ok, ${done}`);
