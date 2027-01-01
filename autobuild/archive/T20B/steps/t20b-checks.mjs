// Gate checks of track T20B (plan file: builders and reviewers read and run it, never edit it). The readings
// against the start come from T20C's script (its branch, autobuild/archive/T20C/steps/t20c-checks.mjs).
//   verify <step id>             one full `pnpm verify` to its end (start it detached, see T20B-gate.md), added to
//                                autobuild/reports/T20B-verify.json with a hash of the code; its log and vitest's JSON
//                                report are kept under .tmp/t20b/ and their hashes are in the entry
//   wait <step id> | runs        waits up to 9 minutes for the step's last run | prints every run
//   alone <run>                  runs each failed test file of a red run alone and records it in that run's entry
//   verified <step id> [--always] the gate: see `verified` below
//   files | decisions <step id>  uncommitted changes stay inside the step's paths | the step has a decision line
//   report <step id> <label> ... the report has a line that starts with each label
//   titles <file> <text> ...     the file holds each text
//   attacks <file> <start> ...   runs the test file; per title start at least one case passed and none skipped or failed
//   contract <step id> <file> <text> ...  the texts are in the frozen file and its record line has the file's hash
//   untouched                    what the track leaves alone is as it was, and no file is gone
//   golden                       the golden file of T20BS01 is what the code of the START gives
//   within <suite> [--if-code]   runs kpi:k1 or kpi:k2 with --gate; red when it takes longer than the suite's own limit in
//                                tools/accept/suites.json (--if-code: only when uncommitted changes touch code)
//   k1cases                      the K1 reading has at least as many cases as at the start
//   suites                       tools/accept/suites.json against the start: only portal:matrix new, only the two named
//                                limits lower, nothing else changed, each limit 1.5 times a time measured now
//   k3seed                       seeds, migrates and brings the K3 data set of erp_perf up to date
//   kp7 <step id> [--run]        docs/KPI_LOG.md has the KP7 row (report only); --run measures first
//   k3 | k5 | k6 | k7            the reading against the start (the parent of the plan commit)
//   browser                      the suite test:e2e, and the accessibility files read from its own JSON report
//   fable [--repairs]            autobuild/reports/T20B-fable.md is there and of this code, and every finding is answered
//                                in T20BS09b's report; --repairs: the same reviewer approved the repairs
//   docs                         the documents of Q20.34, the deferred screens, the owed reviews and the findings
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
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const git = (...a) => spawnSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout;

// ---------- paths ----------

const CONFIG = 'packages/config/';
const SERVER = 'packages/server/';
const ISO = `${SERVER}test/isolation/`;
const RECORD = ['tools/contract-frozen.json'];
const COPY = ['packages/builder/src/roles-editor/copy.ts', 'packages/builder/test/roles-editor/'];
const PRODUCT = [CONFIG, 'packages/permissions/', 'packages/blocks/', 'packages/api-contract/', SERVER, ...COPY, 'apps/client/src/views/settings/members.tsx', 'docs/contracts/', ...RECORD, 'docs/THREAT_MODEL.md'];
const ALLOWED = {
  T20BS01: [`${CONFIG}src/`, `${CONFIG}test/`, 'packages/api-contract/src/schemas/config.ts', 'packages/api-contract/test/', 'docs/contracts/configuration.md', ...RECORD],
  T20BS02: ['packages/permissions/src/', 'packages/permissions/test/', `${CONFIG}test/access-rules.test.ts`, 'packages/api-contract/test/access-rules.test.ts', 'docs/contracts/permissions.md', ...RECORD],
  T20BS03a: [`${ISO}world.ts`],
  T20BS03: [
    `${CONFIG}src/delegation-check.ts`,
    `${CONFIG}test/`,
    `${SERVER}src/delegation.ts`,
    `${SERVER}src/config-edit-rules.ts`,
    `${SERVER}src/procedures/members.ts`,
    `${SERVER}src/procedures/builder.ts`,
    `${SERVER}src/procedures/workflows.ts`,
    `${SERVER}src/workflows/publish-check.ts`,
    'packages/api-contract/src/contract/members.ts',
    'packages/api-contract/src/contract/builder.ts',
    ...COPY,
    'apps/client/src/views/settings/members.tsx',
    'apps/client/test/',
    `${SERVER}test/procedures/`,
    `${SERVER}test/workflows/`,
    `${ISO}portal-data.test.ts`,
  ],
  T20BS04: [
    `${CONFIG}src/server/`,
    `${CONFIG}src/resolve.ts`,
    `${CONFIG}src/portal.ts`,
    `${CONFIG}test/`,
    `${SERVER}src/portal/`,
    `${SERVER}src/context.ts`,
    `${SERVER}src/testing.ts`,
    `${SERVER}test/portal/`,
    `${SERVER}test/permissions/`,
    'docs/contracts/configuration.md',
    'docs/contracts/tenancy.md',
    ...RECORD,
  ],
  T20BS05a: [`${SERVER}src/store-errors.ts`, `${SERVER}src/files/`, `${SERVER}src/procedures/records.ts`, `${SERVER}src/procedures/files.ts`, `${SERVER}test/files/`],
  T20BS05b: [
    'packages/api-contract/src/portal/',
    'packages/api-contract/src/contract/records.ts',
    'packages/api-contract/src/contract/files.ts',
    'packages/api-contract/src/schemas/',
    'packages/api-contract/src/index.ts',
    'packages/api-contract/test/',
    `${CONFIG}src/portal.ts`,
    `${SERVER}src/portal/`,
    `${SERVER}test/portal/`,
    ISO,
    `${SERVER}test/isolation-inputs/`,
  ],
  T20BS05c: [
    'packages/api-contract/src/portal/',
    'packages/api-contract/src/contract/records.ts',
    'packages/api-contract/src/contract/files.ts',
    'packages/api-contract/src/schemas/',
    'packages/api-contract/src/index.ts',
    'packages/api-contract/test/',
    `${SERVER}src/portal/`,
    `${SERVER}test/portal/`,
    ISO,
    `${SERVER}test/isolation-inputs/`,
    'contracts/',
    '.env.example',
  ],
  T20BS06: [
    'packages/permissions/test/matrix/delegation.test.ts',
    'packages/permissions/test/matrix/delegation-oracle.ts',
    'packages/permissions/src/delegation.ts',
    'packages/permissions/test/delegation.test.ts',
    'docs/contracts/permissions.md',
    ...RECORD,
    'packages/api-contract/src/contract/portal-users.ts',
    `${CONFIG}src/portal.ts`,
    `${CONFIG}src/index.ts`,
    `${CONFIG}test/`,
    `${SERVER}src/delegation.ts`,
    `${SERVER}src/procedures/portal-users.ts`,
    `${SERVER}test/procedures/`,
    `${ISO}portal-data.test.ts`,
    `${SERVER}test/isolation-inputs/portal-users.ts`,
  ],
  T20BS07: ['packages/permissions/test/matrix/'],
  T20BS08: ['packages/blocks/src/', 'packages/blocks/test/', 'tools/perf/'],
  T20BS09: [...PRODUCT, 'tools/perf/', 'tools/accept/suites.json', 'docs/security/', 'docs/BUILD_REPORT.md'],
  T20BS09b: [...PRODUCT, 'apps/client/test/', 'tools/perf/', 'docs/security/', 'docs/BUILD_REPORT.md'],
  T20BS10: ['docs/acceptance/'],
  T20BS11: ['docs/ARCHITECTURE.md', 'docs/BLOCKS.md', 'docs/HOWTO.md', 'docs/BUILD_REPORT.md', 'docs/HUMAN_TODO.md', 'docs/THREAT_MODEL.md', 'autobuild/UI_DEFERRED.md', 'autobuild/FINDINGS.md', 'autobuild/FABLE_OWED.md'],
};
const ALWAYS = ['docs/DECISIONS.md', 'docs/KPI_LOG.md', 'autobuild/reports/T20B', 'autobuild/state.json', 'autobuild/kpi.json', 'autobuild/failed/'];
// A rescue step (one letter more than the step it replaces) follows that step's paths.
const stepOf = (id = '') => {
  const s = ALLOWED[id] ? id : id.replace(/[a-z]$/, '');
  if (!ALLOWED[s]) { console.error(`t20b-checks: no step "${id}"`); process.exit(2); }
  return s;
};

const changedFiles = () => git('status', '--porcelain', '-uall', '--no-renames', '-z').split('\0').filter(Boolean).map((l) => l.slice(3));
const isDirOrPrefix = (p) => p.endsWith('/') || p === 'autobuild/reports/T20B';
function files() {
  const ok = [...ALWAYS, ...ALLOWED[stepOf(args[0])]];
  const changed = changedFiles();
  for (const f of changed) if (!ok.some((p) => (isDirOrPrefix(p) ? f.startsWith(p) : f === p))) bad.push(`${f} is outside this step's paths`);
  return `${changed.length} changed files`;
}

// ---------- the full verify ----------

/** Every file git knows or would add, but documents and build files: whatever a run of the code can depend on. */
const isCode = (f) => !f.startsWith('docs/') && !f.startsWith('autobuild/');
function codeHash() {
  const h = createHash('sha256');
  const list = git('ls-files', '-co', '--exclude-standard', '-z').split('\0').filter((f) => f && isCode(f) && existsSync(f));
  for (const f of [...new Set(list)].sort()) h.update(`${f}\0${sha(f)}\n`);
  return h.digest('hex');
}
const RUNS = 'autobuild/reports/T20B-verify.json';
const KEPT = '.tmp/t20b';
const kept = (n, ext) => `${KEPT}/run-${n}.${ext}`;
const loadRuns = () => JSON.parse(read(RUNS) || '[]');
const saveRuns = (list) => { mkdirSync('autobuild/reports', { recursive: true }); writeFileSync(RUNS, `${JSON.stringify(list, null, 2)}\n`); };
const saveRun = (entry) => saveRuns(loadRuns().map((x) => (x.run === entry.run ? entry : x)));
const alive = (r) => read(`/proc/${r.pid}/cmdline`).includes('t20b-checks.mjs');
/** `running`, `green`, `red`, or `died`: its process is gone and it wrote no end. */
const stateOf = (r) => (r.exit === null ? (alive(r) ? 'running' : 'died') : r.exit === 0 && !r.changedWhileRunning && r.testFiles >= 1000 ? 'green' : 'red');
const line = (r) => ({
  running: `still running (log: ${kept(r.run, 'log')})`,
  died: `run ${r.run} DIED: its process is gone and it wrote no end`,
  green: `Verify: exit 0 in ${r.seconds} s`,
  red: `Verify RED: run ${r.run}, exit ${r.exit} in ${r.seconds} s; failed: ${r.failed.join(', ')}`,
})[stateOf(r)];

/** Why a red (or died) run may be followed by one more on the same code; null: it may. */
function noRepeat(r) {
  if (stateOf(r) === 'died') return null;
  if (!r.alone) return `run ${r.run} was red: "t20b-checks.mjs alone ${r.run}" first`;
  return r.alone.qualifies ? null : `run ${r.run} was red and does not qualify for a repeat: ${r.alone.why}`;
}

function fullRun(id, by) {
  const code = codeHash();
  const list = loadRuns();
  if (list.some((r) => stateOf(r) === 'running')) { bad.push('a full run is going on already'); return null; }
  const before = list.filter((r) => r.code === code && ['red', 'died'].includes(stateOf(r)));
  if (before.length > 1) { bad.push(`the one repeat on this code is used (runs ${before.map((r) => r.run).join(', ')}): change what is wrong, or STATUS: BLOCKED (T20B-gate.md)`); return null; }
  const why = before.length ? noRepeat(before[0]) : null;
  if (why) { bad.push(why); return null; }
  const t0 = Date.now();
  const n = Math.max(0, ...list.map((r) => r.run)) + 1;
  const entry = { run: n, step: id, by, at: new Date(t0).toISOString(), pid: process.pid, seconds: null, exit: null, testFiles: 0, passed: 0, failed: [], changedWhileRunning: false, code };
  saveRuns([...list, entry]);
  mkdirSync(KEPT, { recursive: true });
  rmSync('.tmp/verify/vitest.json', { force: true });
  const fd = openSync(kept(n, 'log'), 'w');
  const r = spawnSync('pnpm', ['verify'], { stdio: ['ignore', fd, fd] });
  closeSync(fd);
  const report = read('.tmp/verify/vitest.json');
  writeFileSync(kept(n, 'json'), report);
  Object.assign(entry, { seconds: Math.round((Date.now() - t0) / 1000), exit: r.status ?? 1, ...facts(report), changedWhileRunning: codeHash() !== code, log: sha(kept(n, 'log')), json: sha(kept(n, 'json')) });
  if (entry.changedWhileRunning) entry.failed.push('files changed while it ran');
  if (entry.exit === 0 && entry.testFiles < 1000) entry.failed.push('not a full run');
  if (entry.exit !== 0 && !entry.failed.length) entry.failed.push(read(kept(n, 'log')).match(/verify: FAILED at "([^"]+)"/)?.[1] ?? 'unknown phase');
  saveRun(entry);
  return entry;
}
/** What vitest's JSON report says: files, passed tests, failed files. */
function facts(text) {
  const j = JSON.parse(text || 'null');
  return { testFiles: j?.testResults?.length ?? 0, passed: j?.numPassedTests ?? 0, failed: (j?.testResults ?? []).filter((f) => f.status !== 'passed').map((f) => f.name.replace(`${process.cwd()}/`, '')) };
}
function verify() {
  stepOf(args[0]);
  const r = fullRun(args[0], 'agent');
  if (r && stateOf(r) !== 'green') bad.push(line(r));
  return r ? line(r) : '';
}

/** Runs the failed files of a red run alone. It qualifies for one repeat only when every failure is a test file
 *  the track did not change and every one passes alone. */
function aloneRun(r) {
  const mine = trackChanged();
  const files = Object.fromEntries(r.failed.filter((f) => /\.test\.tsx?$/.test(f) && existsSync(f)).map((f) => [f, { changedByTrack: mine.has(f), passesAlone: run('pnpm', ['test', f]) }]));
  const not = r.failed.filter((f) => !files[f]);
  const why = [...not.map((f) => `"${f}" is no test file`), ...Object.entries(files).flatMap(([f, x]) => (x.changedByTrack ? [`${f} was changed by this track`] : x.passesAlone ? [] : [`${f} fails alone`]))];
  r.alone = { at: new Date().toISOString(), files, qualifies: why.length === 0, why: why.join('; ') };
  saveRun(r);
  return r.alone;
}
function alone() {
  const r = loadRuns().find((x) => x.run === Number(args[0]));
  if (!r || stateOf(r) !== 'red') { bad.push(`run ${args[0]} is no red run`); return ''; }
  const a = r.alone ?? aloneRun(r);
  return a.qualifies ? `run ${r.run}: every failed file passes alone and none is the track's; one repeat is allowed` : `run ${r.run} does not qualify for a repeat: ${a.why}`;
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
const runs = () => loadRuns().map((r) => `${r.run} ${r.step} by ${r.by} ${r.at} ${r.code.slice(0, 12)} ${line(r)}`).join('\n') || 'no run yet';

const stepText = (id) => `${read(`autobuild/reports/${id}.md`)}\n${read(`autobuild/reports/${id}.review.md`)}`;
/** The `Finding: T20B-F<n>: ...` lines of a text (a finding is one unwrapped line). */
const findingLines = (text) => text.split('\n').filter((l) => /^[-* ]*Finding: T20B-F\d+[a-z]?\b/.test(l));

/** The record is honest: what HEAD holds stands unchanged and in order. */
function recordStands() {
  const old = JSON.parse(git('show', `HEAD:${RUNS}`) || '[]');
  const now = loadRuns();
  // An entry committed while it ran, or red without its runs alone, may still get its end.
  const same = (a, b) => b && Object.entries(a).every(([k, v]) => JSON.stringify(b[k]) === JSON.stringify(v) || (a.exit === null && k !== 'run' && k !== 'code'));
  old.forEach((r, i) => { if (!same(r, now[i])) bad.push(`${RUNS}: entry ${i + 1} (run ${r.run}) is not the one that was committed`); });
}
/** A green entry with its kept log and vitest report, both as they were written and saying the same. */
function proven(r) {
  if (stateOf(r) !== 'green' || !existsSync(kept(r.run, 'log')) || !existsSync(kept(r.run, 'json'))) return false;
  const f = facts(read(kept(r.run, 'json')));
  return sha(kept(r.run, 'log')) === r.log && sha(kept(r.run, 'json')) === r.json && f.failed.length === 0 && f.testFiles === r.testFiles && f.passed === r.passed;
}
/**
 * The gate. The record stands; every red run an agent made is named in a finding line of the step; a proven green run
 * holds for the code as it is. After a build that run is the builder's. After a review that changed code, and always with
 * --always (T20BS10), the gate makes it here; a red one of its own gets its files run alone and, when it qualifies, one repeat.
 */
function verified() {
  const [id, flag] = args;
  stepOf(id);
  recordStands();
  const named = findingLines(stepText(id)).join('\n');
  for (const r of loadRuns().filter((x) => x.step === id && x.by === 'agent' && ['red', 'died'].includes(stateOf(x)))) {
    for (const f of stateOf(r) === 'died' ? [`run ${r.run} died`] : r.failed) if (!named.includes(f)) bad.push(`run ${r.run} of ${id} failed on "${f}": no line "Finding: T20B-F<n>: ..." of the build or review report names it (T20B-gate.md)`);
  }
  if (bad.length) return '';
  const code = codeHash();
  const always = flag === '--always';
  const holds = () => loadRuns().find((r) => r.code === code && proven(r) && (!always || (r.step === id && r.by === 'gate')));
  if (!holds() && (always || existsSync(`autobuild/reports/${id}.review.md`))) {
    const first = fullRun(id, 'gate');
    if (first && stateOf(first) === 'red' && aloneRun(first).qualifies) fullRun(id, 'gate');
    if (first && !holds()) bad.push(`the gate's full run is red: ${loadRuns().filter((r) => r.code === code && stateOf(r) === 'red').map(line).join('; ')}`);
    if (bad.length) return '';
  }
  const green = holds();
  if (!green) { bad.push('no green full pnpm verify, with its kept log and report, holds for the code, tests and tools as they are now: run it (T20B-gate.md)'); return ''; }
  if (!always && !/^Verify: exit 0 in [0-9]+ s\b/m.test(read(`autobuild/reports/${id}.md`))) bad.push(`autobuild/reports/${id}.md: no line "Verify: exit 0 in <s> s"`);
  return `run ${green.run} of ${green.step} by ${green.by}: exit 0 in ${green.seconds} s, ${green.passed} tests in ${green.testFiles} files, code ${green.code.slice(0, 12)}`;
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

/** Vitest's JSON report of the file, not its text, says that a case per title start ran and passed. */
function attacks() {
  const [file, ...starts] = args;
  if (!existsSync(file)) { bad.push(`${file} is missing`); return ''; }
  mkdirSync(KEPT, { recursive: true });
  const out = `${KEPT}/attacks.json`;
  rmSync(out, { force: true });
  if (!run('pnpm', ['test', file, '--reporter=json', `--outputFile=${out}`])) bad.push(`${file} fails`);
  const cases = (JSON.parse(read(out) || 'null')?.testResults ?? []).flatMap((f) => f.assertionResults);
  for (const s of starts) {
    const mine = cases.filter((c) => c.title.startsWith(s));
    const not = mine.filter((c) => c.status !== 'passed');
    if (!mine.length) bad.push(`${file}: no case whose title starts "${s}"`);
    for (const c of not) bad.push(`${file}: "${c.title}" is ${c.status}`);
  }
  return `${cases.length} cases, ${starts.length} title starts`;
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
  if (!section('docs/DECISIONS.md', '## Final build, track T20B').includes(`\n- ${id}:`)) bad.push(`docs/DECISIONS.md, section "Final build, track T20B": no line "- ${id}: ..."`);
  return 'decisions';
}

function run(command, argv, opts = {}) {
  const t0 = Date.now();
  const r = spawnSync(command, argv, { encoding: 'utf8', maxBuffer: 1 << 28, ...opts });
  console.log(`$ ${command} ${argv.join(' ')} -> ${r.status} in ${Math.round((Date.now() - t0) / 1000)} s\n${`${r.stdout ?? ''}${r.stderr ?? ''}`.split('\n').slice(-25).join('\n')}`);
  // What failed is kept: the last lines alone do not name the test.
  if (r.status !== 0) {
    const log = `.tmp/t20b/failed-${argv.join('-').replace(/[^\w-]+/g, '_').slice(0, 60)}-${t0}.log`;
    mkdirSync('.tmp/t20b', { recursive: true });
    writeFileSync(log, `${r.stdout ?? ''}${r.stderr ?? ''}`);
    console.log(`the whole output: ${log}`);
  }
  return r.status === 0;
}

const suiteOf = (id, text = read('tools/accept/suites.json')) => JSON.parse(text).suites.find((s) => s.id === id);

/**
 * K1 passed (no leak, no failed case) but took longer than its suite has. Since the merge of main b97228fce
 * main alone does too, and the keeper repairs that on a branch of its own (chain session, 23 December 2026):
 * one more run on a compacted database with nothing beside it; when that is over too, both readings are
 * kept in `autobuild/reports/T20B-k1-time.json` as over the limit and reported as missed. The limit stays,
 * and a leak or a failed case is red in either run.
 */
function k1Over(first, limit) {
  const psql = run('su', ['postgres', '-c', 'vacuumdb --all --analyze --quiet']);
  const t0 = Date.now();
  if (!run('pnpm', ['kpi:k1', '--gate'])) { bad.push('pnpm kpi:k1 --gate failed in its second run'); return ''; }
  const second = Math.round((Date.now() - t0) / 1000);
  if (second <= limit) return `kpi:k1: ${first} s, then ${second} s alone on a compacted database, of ${limit} s`;
  const file = 'autobuild/reports/T20B-k1-time.json';
  const list = existsSync(file) ? JSON.parse(read(file)) : [];
  list.push({ at: new Date().toISOString(), limit, seconds: [first, second], compacted: psql, met: false });
  writeFileSync(file, `${JSON.stringify(list, null, 2)}\n`);
  return `kpi:k1 is OVER ITS LIMIT: ${first} s and ${second} s of ${limit} s, 0 leaks; recorded in ${file}`;
}

/** K1 or K2 under the limit the acceptance gives its suite: a run that takes longer is red. */
function within() {
  const [suite, flag] = args;
  if (!['kpi:k1', 'kpi:k2'].includes(suite)) { console.error('within kpi:k1|kpi:k2'); process.exit(2); }
  if (flag === '--if-code' && !changedFiles().some(isCode)) return 'no uncommitted change to code: not measured again';
  const limit = suiteOf(suite).timeout;
  const t0 = Date.now();
  if (!run('pnpm', [suite, '--gate'])) bad.push(`pnpm ${suite} --gate failed`);
  const seconds = Math.round((Date.now() - t0) / 1000);
  if (seconds > limit && suite === 'kpi:k1' && !bad.length) return k1Over(seconds, limit);
  if (seconds > limit) bad.push(`pnpm ${suite} took ${seconds} s; its suite has ${limit} s, and no limit is raised`);
  return `${suite}: ${seconds} s of ${limit} s`;
}
const casesIn = (kpi) => Number(/^(\d+) cases/.exec(kpi.K1?.detail ?? '')?.[1] ?? 0);
function k1cases() {
  const s = start();
  if (!s) return '';
  const now = casesIn(JSON.parse(read('autobuild/kpi.json')));
  if (!(now >= casesIn(s.kpi))) bad.push(`K1 ran ${now} cases, ${casesIn(s.kpi)} at the start`);
  return `K1: ${casesIn(s.kpi)} cases at the start, ${now} now`;
}

/** The limits of the acceptance: nothing but what T20BS09 is told to change. */
const LOWERED = ['S098:test-packages/blocks/test/print', 'findings:schema'];
function suites() {
  const from = trackBase();
  if (!from) return '';
  const old = JSON.parse(git('show', `${from}:tools/accept/suites.json`)).suites;
  const now = JSON.parse(read('tools/accept/suites.json')).suites;
  const measure = [];
  for (const o of old) {
    const n = now.find((s) => s.id === o.id);
    if (!n) { bad.push(`the suite ${o.id} is gone`); continue; }
    const { timeout: was, ...a } = o;
    const { timeout: is, ...b } = n;
    if (JSON.stringify(a) !== JSON.stringify(b)) bad.push(`${o.id}: something besides its limit changed`);
    if (is > was) bad.push(`${o.id}: its limit went up from ${was} to ${is} s`);
    if (is < was && !LOWERED.includes(o.id)) bad.push(`${o.id}: its limit is not one of the two to lower`);
    if (is < was) measure.push(n);
  }
  const added = now.filter((s) => !old.some((o) => o.id === s.id));
  if (added.length !== 1 || added[0].id !== 'portal:matrix') bad.push(`new suites: ${added.map((s) => s.id).join(', ') || 'none'}; only portal:matrix is`);
  const times = [];
  for (const s of [...added, ...measure]) {
    const t0 = Date.now();
    if (!run('bash', ['-c', s.command])) bad.push(`${s.id}: ${s.command} failed`);
    const seconds = (Date.now() - t0) / 1000;
    times.push(`${s.id} ${Math.round(seconds * 10) / 10} s of ${s.timeout} s`);
    if (s.timeout < 1.5 * seconds) bad.push(`${s.id}: limit ${s.timeout} s is under 1.5 times the ${Math.round(seconds)} s it takes`);
  }
  return times.join('; ');
}

/** The golden file of T20BS01 and its test, run against the code of the start: it was written before the change. */
function golden() {
  const s = start();
  const files = ['packages/config/test/resolve-golden.test.ts', 'packages/config/test/golden/resolve-before-audience.json'];
  for (const f of files) if (!existsSync(f)) bad.push(`${f} is missing`);
  if (!s || bad.length) return '';
  const ok = withStart(s.base, (dir) => {
    for (const f of files) { mkdirSync(join(dir, dirname(f)), { recursive: true }); writeFileSync(join(dir, f), readFileSync(f)); }
    return run('pnpm', ['exec', 'vitest', 'run', files[0]], { cwd: dir });
  });
  if (!ok) bad.push('the golden file is not what the code of the start gives');
  return 'the golden file is what the code of the start gives';
}

/** The browser suite as it is, with Playwright's JSON report beside its list: the accessibility files are read from it. */
function browser() {
  mkdirSync(KEPT, { recursive: true });
  const out = join(process.cwd(), KEPT, 'e2e.json');
  rmSync(out, { force: true });
  if (!run('pnpm', ['accept:run', '--only', 'test:e2e', '--strict'], { env: { ...process.env, PW_TEST_REPORTER: 'json', PLAYWRIGHT_JSON_OUTPUT_NAME: out } })) bad.push('the suite test:e2e failed');
  const specs = (x) => [...(x.specs ?? []), ...(x.suites ?? []).flatMap(specs)];
  const mine = (JSON.parse(read(out) || '{}').suites ?? []).filter((s) => s.file.startsWith('a11y/')).flatMap(specs);
  const passed = mine.filter((x) => x.ok && x.tests.length > 0 && x.tests.every((y) => y.status === 'expected' && y.results.length > 0)).length;
  const floor = suiteOf('test:a11y').minPassed;
  if (!mine.length) bad.push('no result of e2e/a11y could be read from the browser run: run the suite test:a11y');
  if (passed !== mine.length || passed < floor) bad.push(`accessibility: ${passed} of ${mine.length} cases of e2e/a11y passed, at least ${floor} required`);
  return `test:e2e passed; e2e/a11y in the same run: ${passed} of ${mine.length} passed`;
}

/** The code the Fable review must have read: the state before the first commit of T20BS09b, whose repairs answer it. */
const beforeRepairs = () => {
  const first = git('log', '--reverse', '--format=%H', '--grep=^T20BS09b: ', `${trackBase()}..HEAD`).split('\n').filter(Boolean)[0];
  return first ? `${first}~1` : 'HEAD';
};

/** The one review on Fable: of this code, and every finding answered. The track session starts it (T20B-fable.md). */
const FABLE = 'autobuild/reports/T20B-fable.md';
function fable() {
  const text = read(FABLE);
  if (!text) { bad.push(`${FABLE} is missing: the track session starts the reviewer with autobuild/steps/T20B-fable.md after T20BS09`); return ''; }
  const verdict = text.match(/^VERDICT: (approved|repairs needed)$/m)?.[1];
  const commit = text.match(/^Reviewed: ([0-9a-f]{40})$/m)?.[1];
  if (!verdict || !commit) { bad.push(`${FABLE}: no line "VERDICT: approved|repairs needed" or no line "Reviewed: <commit>"`); return ''; }
  const ids = [...new Set([...text.matchAll(/^((?:MUST|SHOULD)-\d+):/gm)].map((m) => m[1]))];
  if (args[0] === '--repairs') {
    if (ids.length && !/^REPAIRS: approved$/m.test(text)) bad.push(`${FABLE}: no line "REPAIRS: approved" of the same reviewer`);
    return `${ids.length} findings, repairs approved`;
  }
  if (spawnSync('git', ['merge-base', '--is-ancestor', commit, 'HEAD']).status !== 0) bad.push(`${FABLE}: ${commit} is not in this branch`);
  else for (const f of git('diff', '--name-only', commit, beforeRepairs()).split('\n').filter((x) => x && isCode(x))) bad.push(`${f} changed after the reviewed commit`);
  if (verdict === 'repairs needed' && !ids.length) bad.push(`${FABLE}: "repairs needed" without a finding "MUST-<n>:" or "SHOULD-<n>:"`);
  const answers = read('autobuild/reports/T20BS09b.md').split('\n');
  for (const id of ids) if (!answers.some((l) => new RegExp(`^[-* ]*${id}: (repaired|not repaired)\\b`).test(l))) bad.push(`autobuild/reports/T20BS09b.md: no line "${id}: repaired ..." or "${id}: not repaired ..."`);
  for (const id of ids.filter((x) => x.startsWith('MUST'))) if (answers.some((l) => new RegExp(`^[-* ]*${id}: not repaired\\b`).test(l))) bad.push(`${id} is a MUST: it is repaired, or the step is BLOCKED`);
  if (!ids.length && !answers.some((l) => /^[-* ]*No findings\b/.test(l))) bad.push('autobuild/reports/T20BS09b.md: no line "No findings ..."');
  return `${verdict}; ${ids.length} findings answered`;
}

function k3seed() {
  for (const a of [['perf:seed'], ['db:migrate', '--target', 'perf'], ['db:online', '--target', 'perf']]) if (!run('pnpm', a)) { bad.push(`pnpm ${a.join(' ')} failed`); return ''; }
  return 'the K3 data set is there';
}

/** The commit the track's own changes count from: the start, or a later state of `main` merged into the track. */
function trackBase() {
  const s = start();
  if (!s) return '';
  const merged = git('merge-base', 'HEAD', 'origin/main').trim();
  // After a merge of `main` the merge base is newer than the start; before one, the start holds T12D's own work.
  return merged && spawnSync('git', ['merge-base', '--is-ancestor', s.base, merged]).status === 0 ? merged : s.base;
}
const trackChanged = () => new Set(`${git('diff', '--name-only', trackBase() || 'HEAD')}${git('ls-files', '-o', '--exclude-standard')}`.split('\n').filter(Boolean));

function untouched() {
  const from = trackBase();
  if (!from) return '';
  const paths = ['apps', 'e2e', 'packages/db', 'packages/records', 'packages/runtime', 'packages/builder', 'packages/i18n/locales', 'packages/server/src/auth', 'templates', 'docs/contracts/records.md', ':(glob)packages/*/test/contract/**'];
  const changed = `${git('diff', '--name-only', from, '--', ...paths)}${git('ls-files', '-o', '--exclude-standard', '--', ...paths)}`;
  const own = (f) => f === 'apps/client/src/views/settings/members.tsx' || ['apps/client/test/', ...COPY].some((p) => f.startsWith(p));
  for (const f of changed.split('\n').filter((x) => x && !own(x))) bad.push(`${f} differs from the start: this track changes none of it`);
  const gone = git('diff', '--name-only', '--diff-filter=D', '--no-renames', from, '--', '.', ':(exclude)autobuild');
  for (const f of gone.split('\n').filter(Boolean)) bad.push(`${f} was there at the start and is deleted here`);
  return `no deleted file; apps, e2e, packages/db, records, catalogues, sign-in and frozen tests as on ${from.slice(0, 8)}`;
}

/** Each clause text is in the frozen file and its record line names this version of the file and the review. */
function contract() {
  const [id, file, ...texts] = args;
  stepOf(id);
  const text = read(file);
  if (!text) { bad.push(`${file} is missing`); return ''; }
  for (const w of texts) if (!text.includes(w)) bad.push(`${file} lacks "${w}"`);
  const hash = sha(file);
  const l = read('docs/DECISIONS.md').split('\n').find((x) => x.startsWith('- CONTRACT ') && x.includes(`\`${file}\``) && x.includes(hash));
  if (!l) bad.push(`docs/DECISIONS.md: no "- CONTRACT" line for ${file} with sha256 ${hash} (pnpm contract:record prints it)`);
  else if (!new RegExp(`review: autobuild/reports/${id}[a-z]?\\.review\\.md`).test(l) || /clause: *(<|\||$)|reason: *(<|\||$)/.test(l)) bad.push(`docs/DECISIONS.md: the "- CONTRACT" line of ${file} needs clause, reason and review: autobuild/reports/${id}.review.md`);
  return file;
}

/** KP7 is report only: the row is there with a number, whatever the number. */
function kp7() {
  const [id, flag] = args;
  stepOf(id);
  if (flag === '--run' && !run('node', ['tools/perf/portal-list.mjs'])) { bad.push('node tools/perf/portal-list.mjs gave no reading'); return ''; }
  const row = read('docs/KPI_LOG.md').split('\n').filter((l) => /\| KP7 \|/.test(l)).at(-1);
  if (!row || !/p95 [\d.]+ ms/.test(row)) bad.push('docs/KPI_LOG.md: no row "| KP7 |" with "p95 <n> ms"');
  if (row && !/target 300 ms (met|missed)/.test(row)) bad.push('docs/KPI_LOG.md: the KP7 row does not say "target 300 ms met" or "target 300 ms missed"');
  return row ?? '';
}

// ---------- readings against the start ----------

/** The plan commit and its parent, the start of the track; null (and a problem) when there is none. */
function start() {
  const plan = git('log', '--reverse', '--format=%H', '--grep=^autobuild: plan for erp-final-T20B').split('\n')[0];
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
function k3() {
  const s = start();
  if (!s) return '';
  const from = trackBase(); // not worse than on `main` (CHAIN.md): after a merge the merged `main`, not the older start
  // Without --gate the command fails only when it has no reading; the target is judged right below.
  if (!run('pnpm', ['kpi:k3'])) { bad.push('pnpm kpi:k3 gave no reading'); return ''; }
  const now = k3Reading();
  if (!now) { bad.push('autobuild/kpi.json: the K3 reading has no list p95 and grouped total'); return ''; }
  if (!(now.list <= LIST_P95_MAX_MS)) { bad.push(`K3: list p95 ${now.list} ms misses its ${LIST_P95_MAX_MS} ms`); return ''; }
  const missed = now.total > TOTAL_MAX_MS;
  if (now.pass === missed) { bad.push(`K3: recorded as ${now.pass ? 'met' : 'missed'} with list p95 ${now.list} ms and grouped total ${now.total} ms`); return ''; }
  if (!run('node', ['tools/kpi/k3-compare.mjs', '--base', from, '--rounds', '21'])) { bad.push('K3 is worse than at the start, or could not be compared (tools/kpi/k3-compare.mjs)'); return ''; }
  const r = JSON.parse(read(K3_FILE));
  const medians = `grouped total, medians of 21 in turn on this machine: start ${r.base.medianTotalMs} ms, branch ${r.branch.medianTotalMs} ms, ${r.verdict}`;
  if (!missed) return `K3 at target: list p95 ${now.list} ms, grouped total ${now.total} ms; ${medians}`;
  if (r.base.commit !== from || r.verdict !== 'not worse') bad.push(`${K3_FILE} is not this comparison`);
  if (!(r.branch.medianListP95Ms <= LIST_P95_MAX_MS)) bad.push(`K3: median list p95 ${r.branch.medianListP95Ms} ms misses its ${LIST_P95_MAX_MS} ms`);
  if (!(r.base.medianTotalMs > TOTAL_MAX_MS)) bad.push(`K3 missed: grouped total ${now.total} ms, while the start meets the ${TOTAL_MAX_MS} ms in the same run (median ${r.base.medianTotalMs} ms): the machine does not explain it`);
  return `K3 MISSED its absolute target on this machine and stays recorded so: grouped total ${now.total} ms against ${TOTAL_MAX_MS} ms (list p95 ${now.list} ms, met); the start misses it too; ${medians}`;
}

/** Runs `fn(dir)` in an installed checkout of the start outside the repository; undefined when there is none. */
function withStart(base, fn) {
  const dir = join(process.env.TMPDIR || tmpdir(), `t20b-base-${base.slice(0, 8)}`);
  const drop = () => { git('worktree', 'remove', '--force', dir); rmSync(dir, { recursive: true, force: true }); git('worktree', 'prune'); };
  drop();
  try {
    if (run('git', ['worktree', 'add', '--detach', dir, base]) && (run('pnpm', ['install', '--frozen-lockfile', '--offline'], { cwd: dir }) || run('pnpm', ['install', '--frozen-lockfile'], { cwd: dir }))) return fn(dir);
  } finally {
    drop();
  }
  return undefined;
}

const PAIRS = 'autobuild/reports/T20B-pairs.json';
const ROUNDS = 3;
/**
 * A time of the start and of this tree, measured in turn on this machine (start, tree, tree, start, ...), each
 * with its own code: the medians, or null (and a problem). The tree's runs must meet the absolute target.
 * Every pair stays in T20B-pairs.json and has a row in docs/KPI_LOG.md.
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
  logRow(process.cwd(), `| ${entry.at.slice(0, 10)} | T20B | ${id} vs base | branch median ${m.branch} ${unit}, base ${m.base} ${unit} | ${entry.verdict} than ${base.slice(0, 8)} (allowed ${Math.round(allowed * 100) / 100} ${unit}); ${ROUNDS} rounds each, in turn on one machine |`);
  return entry;
}

function k5() {
  const s = start();
  if (!s) return '';
  const from = trackBase(); // not worse than on `main` (CHAIN.md): after a merge the merged `main`, not the older start
  if (!run('pnpm', ['kpi:k5', '--gate'])) { bad.push('pnpm kpi:k5 --gate failed'); return ''; }
  const limit = (atStart) => atStart * 1.5 + 1;
  const first = `K5 ${s.kpi.K5?.value} (committed by the start) -> ${reading('K5')} s`;
  if (reading('K5') <= limit(s.kpi.K5?.value)) return first;
  console.log(`${first}: over the allowed x1.5 + 1 s; that value may come from another machine, so both are measured here`);
  const p = pairs('K5', from, limit, 's');
  if (!p) return '';
  const both = `medians of ${ROUNDS} in turn on this machine: start ${p.medianfrom} s, branch ${p.medians.branch} s`;
  if (p.verdict !== 'not worse') bad.push(`K5 is worse than at the start (allowed: x1.5 + 1 s of timing noise); ${both}`);
  return `${first}; ${both}`;
}

// The shell is a size and measured here on both sides. The navigation time has its absolute target only: no
// value of the start is compared with it, so there is no reading of another machine to replace.
function k6() {
  const s = start();
  if (!s) return '';
  const from = trackBase(); // not worse than on `main` (CHAIN.md): after a merge the merged `main`, not the older start
  const shell = (root) => JSON.parse(read(join(root, 'apps/client/dist/bundle-report.json')) || '{}').shellKb;
  const before = withStart(from, (dir) => (run('node', ['tools/bundle/report.mjs'], { cwd: dir }) ? shell(dir) : undefined));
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

const reportsText = () => readdirSync('autobuild/reports').filter((f) => /^T20B.*\.md$/.test(f)).map((f) => read(`autobuild/reports/${f}`)).join('\n');

/** What stands for the suite `verify`, which accept:run did not run, is said in the open. */
function verifyLine() {
  const green = loadRuns().filter((r) => stateOf(r) === 'green').at(-1);
  if (!green) { bad.push(`${RUNS}: no green full run`); return; }
  const want = ['accept:run', 'did not run', `${green.seconds} s`, `${green.testFiles} test files`, green.code.slice(0, 12)];
  for (const [name, text] of [['docs/BUILD_REPORT.md', section('docs/BUILD_REPORT.md', '## Final build, track T20B')], ['autobuild/reports/T20BS11.md', stepText('T20BS11')]]) {
    if (!text.split('\n').some((l) => want.every((w) => l.includes(w)))) bad.push(`${name}: no one line on the suite verify with ${want.map((w) => `"${w}"`).join(', ')}`);
  }
}
/** Every finding, every red full run (the gate's own too) and every review still owed to Fable is handed on. */
function handedOn() {
  const known = read('autobuild/FINDINGS.md');
  for (const id of new Set(findingLines(reportsText()).map((l) => l.match(/T20B-F\d+[a-z]?/)[0]))) if (!new RegExp(`${id}(?![0-9a-z])`).test(known)) bad.push(`autobuild/FINDINGS.md lacks ${id}`);
  for (const r of loadRuns().filter((x) => stateOf(x) === 'red')) for (const f of r.failed) if (!known.includes(f)) bad.push(`autobuild/FINDINGS.md does not name "${f}", red in run ${r.run}`);
  if (/^Model: (?!fable)/m.test(read(FABLE)) && !read('autobuild/FABLE_OWED.md').includes('| T20B |')) bad.push('autobuild/FABLE_OWED.md: the review of T20B did not run on Fable and has no row "| T20B |"');
}

function docs() {
  const need = (file, head, words) => {
    const s = section(file, head);
    if (s) for (const w of words) if (!s.includes(w)) bad.push(`${file}, "${head}": lacks "${w}"`);
  };
  need('docs/ARCHITECTURE.md', '## Portal roles and data (track T20B)', ['audience', 'rolesOf', 'resolveConfig', 'loadPortalAccess', 'withPortalAccess', 'user.portalRecord', 'portal_role', 'not_portal_role', 'portal.rolesPerUser', 'portal.records.', 'portal.files.', 'PORTAL_BLOCK_FEATURES', 'heldRolesOf', 'files.attachments', 'records.count', 'role_gone']);
  need('docs/BLOCKS.md', '## Blocks in the portal (track T20B)', ['audiences', 'PORTAL_BLOCK_FEATURES', 'members']);
  need('docs/HOWTO.md', '## Make a block available in the portal', ['audiences', 'PORTAL_BLOCK_FEATURES', 'audiences.test.ts']);
  need('docs/BUILD_REPORT.md', '## Final build, track T20B', ['KP3', 'KP7', 'KP5', 'K1', 'K2', 'K3', 'K5', 'K6', 'K7', 'portal:matrix', 'pnpm verify', 'UI_DEFERRED', 'Deploy: nothing', 'Not verified']);
  verifyLine();
  handedOn();
  if (k3Reading()?.pass === false) {
    const lines = section('docs/BUILD_REPORT.md', '## Final build, track T20B').split('\n').filter((l) => /^\| *K3\b/.test(l));
    const c = JSON.parse(read(K3_FILE));
    if (!lines.length || lines.some((l) => !l.includes('missed') || ![c.base.medianTotalMs, c.branch.medianTotalMs].every((n) => l.includes(String(n))))) bad.push(`docs/BUILD_REPORT.md, "Final build, track T20B": K3 is recorded as missed; its row says "missed" with both medians of ${K3_FILE} (${c.base.medianTotalMs} and ${c.branch.medianTotalMs})`);
  }
  if (!read('docs/BUILD_REPORT.md').split('\n').some((l) => l.startsWith('| portal:matrix |'))) bad.push('docs/BUILD_REPORT.md: no row of the suite portal:matrix');
  const deferred = read('autobuild/UI_DEFERRED.md').split('\n').filter((l) => l.startsWith('| T20B |')).join('\n');
  for (const w of ['portalUsers.invite', 'portal.config', 'Audience', 'data.spec.ts', 'audience_changed', 'portal_role', 'KP5', 'formulas.plans', 'views']) if (!deferred.includes(w)) bad.push(`autobuild/UI_DEFERRED.md: no "| T20B |" row names "${w}"`);
  const arch = read('docs/ARCHITECTURE.md').replace(/\s+/g, ' ');
  if (arch.includes('T20B: portal roles, permissions and the hash of design 2.13 in')) bad.push('docs/ARCHITECTURE.md, "What T20B to T20E add" still announces T20B');
  if (arch.includes('`ROLE_VARIABLES` lists the five variables')) bad.push('docs/ARCHITECTURE.md still counts five role variables');
  if (read('docs/HOWTO.md').includes('The list of five names is pinned')) bad.push('docs/HOWTO.md still counts five role variables');
  if (!section('docs/THREAT_MODEL.md', '## ').length || !read('docs/THREAT_MODEL.md').split('\n').slice(25, 45).join(' ').includes('user.portalRecord')) bad.push('docs/THREAT_MODEL.md, input 9 (org attributes): no word on user.portalRecord');
  for (const l of git('diff', '--numstat', 'HEAD', '--', 'docs').split('\n').filter(Boolean)) {
    const [, removed, f] = l.split('\t');
    if (Number(removed) > 8) bad.push(`${f}: ${removed} lines removed; only the lines the brief names may change`);
  }
  return 'documents';
}

const commands = { verify, wait, runs, alone, verified, files, report, titles, attacks, decisions, contract, untouched, golden, within, k1cases, suites, k3seed, kp7, k3, k5, k6, k7, browser, fable, docs };
if (!commands[cmd]) { console.error(`usage: node autobuild/steps/t20b-checks.mjs ${Object.keys(commands).join('|')}`); process.exit(2); }
const done = commands[cmd]();
if (bad.length) { console.error(`t20b-checks ${cmd}: ${bad.length} problem(s)\n${bad.slice(0, 40).map((b) => `  ${b}`).join('\n')}`); process.exit(1); }
console.log(['verify', 'wait', 'runs', 'alone'].includes(cmd) ? done : `t20b-checks ${cmd}: ok, ${done}`);
