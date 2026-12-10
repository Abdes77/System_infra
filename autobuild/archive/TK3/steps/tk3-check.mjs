// Checks of track TK3 (autobuild/SPEC.md). Plain Node, no dependencies. Run from the repository root.
//
//   owned <step>          only the step's own paths changed (TK3S01, TK3S02, TK3S03)
//   guard                 the K3 definition untouched: targets, data set, seed generators, harness,
//                         readiness check, the measuring part of k3.mjs; KPI_LOG only appended
//   bisect                autobuild/reports/TK3S01-k3.json complete (commits x states, prototype)
//   restored              (database) TK3S01 left the machine as its report says
//   cluster               (database) no change to the local PostgreSQL configuration
//   series <step> <n>     n official K3 runs in a row (the builder runs it, never the gate)
//   proof <step> <n>      the series file holds n met runs of this tree, matching docs/KPI_LOG.md
//   confirm <step>        (database) one more official K3 run that must meet the target
//   k4-if-migration       db:migrate and kpi:k4 --gate when migration or online code changed
//   docs                  docs/BUILD_REPORT.md: TK3 section and K3 row only, readings as measured
//
// An official run is `node tools/kpi/k3.mjs` (= `pnpm kpi:k3`) between two
// `node tools/kpi/k3-ready.mjs` calls that must exit 0, on an idle machine. It leaves its own row
// in docs/KPI_LOG.md and its reading in autobuild/kpi.json, as the tool always does.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { psql } from '../../tools/db/lib.mjs';

export const BASE = 'fb7c1e3d7ba87f608d97a3fcf9dd1fd5be41eac2'; // the K3 definition is pinned here
export const COMMITS = ['22d72d2', '8f3c6e6', 'c7b9931']; // main after TFX2, after T03, before T03
export const CAUSES = ['regression', 'environment', 'noise'];
export const LIST_MAX = 300;
export const TOTAL_MAX = 1000;
const K3_TARGET = 'list p95 <= 300 ms, grouped total <= 1000 ms';
// The local cluster as found at plan time (10 Dec 2026, fresh machine).
const CLUSTER = {
  roleSettings: 0,
  confSha256: '3ab07ae81c8b026ac74d0b41203e421dae5757337e9972da42ae79fceed4a4e2',
  confFile: '/etc/postgresql/16/main/postgresql.conf',
};
// Files whose content decides a K3 reading; a series is valid only for the tree it ran on.
const K3_PATHS = [
  'packages/records/src',
  'packages/db/src',
  'packages/db/migrations',
  'packages/db/online',
  'packages/permissions/src',
  'tools/perf',
  'tools/kpi',
  'tools/db',
  'package.json',
  'pnpm-lock.yaml',
];
const MIGRATION_PATHS = [
  'packages/db/migrations',
  'packages/db/online',
  'packages/db/src/online.ts',
  'packages/db/src/migrate.ts',
];
// Paths any step may change: the run's own files and what the KPI tools write.
const ALWAYS = [
  /^autobuild\/(state\.json|plan\.json|PLAN_REVIEW\.md|FABLE_OWED\.md|UI_DEFERRED\.md|kpi\.json)$/,
  /^autobuild\/steps\//,
  /^autobuild\/(reports|failed)\//,
  /^docs\/(KPI_LOG|DECISIONS)\.md$/,
  /^\.tmp\//,
];
const OWNED = {
  TK3S01: [],
  TK3S02: [
    /^packages\/records\/src\//,
    /^packages\/records\/test\/(?!contract\/)/,
    /^packages\/db\/(src|migrations|online)\//,
    /^packages\/db\/test\/(?!contract\/)/,
    /^tools\/db\//, // prune-test-tenants.mjs, global-setup.mjs and their tests
    /^tools\/kpi\/k3\.mjs$/, // guard pins its measuring part
    /^tools\/kpi\/test\/k3\.test\.ts$/,
    /^tools\/perf\/seed\.ts$/, // guard pins everything but `main`
    /^tools\/perf\/test\/(perf|seed-entries)\.test\.ts$/,
    /^docs\/(ARCHITECTURE|HOWTO)\.md$/,
  ],
  TK3S03: [/^docs\/BUILD_REPORT\.md$/],
};

const fail = (msg) => {
  console.error(`tk3-check: FAIL: ${msg}`);
  process.exit(1);
};
const ok = (msg) => console.log(`tk3-check: ok: ${msg}`);
const sh = (cmd, args, opts = {}) =>
  spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...opts });
const git = (...args) => {
  const r = sh('git', args);
  if (r.status !== 0) fail(`git ${args.join(' ')}: ${r.stderr.trim()}`);
  return r.stdout;
};
const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    return fail(`${file} cannot be read as JSON (${e.message})`);
  }
};
const finite = (n) => typeof n === 'number' && Number.isFinite(n);
const q = (sql, db) => {
  try {
    return psql(sql, db ? { db } : {});
  } catch (e) {
    return fail(`database: ${String(e.message).replaceAll('\n', ' ')}`);
  }
};

/** Paths changed against HEAD, untracked files included. */
function changedPaths() {
  return git('status', '--porcelain=v1', '-uall', '-z')
    .split('\0')
    .filter((l) => l.length > 3)
    .map((l) => l.slice(3));
}

function owned(step) {
  const own = OWNED[step];
  if (!own) fail(`owned: no path list for ${step}`);
  const bad = changedPaths().filter((p) => ![...ALWAYS, ...own].some((re) => re.test(p)));
  if (bad.length) fail(`${step} may not change: ${bad.join(', ')}`);
  ok(`${step} changed only its own paths`);
}

function textAt(rev, path) {
  const r = sh('git', ['show', `${rev}:${path}`]);
  return r.status === 0 ? r.stdout : null;
}
const current = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : null);

/** From the first occurrence of `start` to the end of `endStart`'s block ("\n}\n"). */
function region(text, start, endStart = start) {
  const i = text.indexOf(start);
  const j = text.indexOf(endStart, i < 0 ? 0 : i);
  if (i < 0 || j < 0) return null;
  const end = text.indexOf('\n}\n', j);
  return text.slice(i, end < 0 ? undefined : end + 3);
}

function guard() {
  const k3 = current('tools/kpi/k3.mjs') ?? '';
  if (!/export const LIST_P95_MAX_MS = 300;/.test(k3)) fail('tools/kpi/k3.mjs: LIST_P95_MAX_MS is not 300');
  if (!/export const TOTAL_MAX_MS = 1000;/.test(k3)) fail('tools/kpi/k3.mjs: TOTAL_MAX_MS is not 1000');
  const mark = "  const out = step('pnpm', ['exec', 'tsx', 'tools/perf/k3-run.ts'], true);";
  const was = textAt(BASE, 'tools/kpi/k3.mjs') ?? '';
  if (!k3.includes(mark) || k3.slice(k3.indexOf(mark)) !== was.slice(was.indexOf(mark))) {
    fail('tools/kpi/k3.mjs: the measuring part (from the k3-run.ts call to the end) changed');
  }
  const lib = current('tools/kpi/lib.mjs') ?? '';
  if (!lib.includes(`K3: '${K3_TARGET}'`)) fail('tools/kpi/lib.mjs: the K3 target text changed');
  for (const p of ['tools/perf/model.ts', 'tools/perf/k3-run.ts', 'tools/kpi/k3-ready.mjs']) {
    if (textAt(BASE, p) !== current(p)) fail(`${p} changed (it is part of the K3 definition)`);
  }
  const seedWas = region(textAt(BASE, 'tools/perf/seed.ts') ?? '', 'const arrayLiteral', 'export function stateRowsSql');
  const seedNow = region(current('tools/perf/seed.ts') ?? '', 'const arrayLiteral', 'export function stateRowsSql');
  if (!seedWas || seedWas !== seedNow) {
    fail('tools/perf/seed.ts: the generators (newState, insertSql, entrySql, stateRowsSql) changed');
  }
  const diff = git('diff', '--no-color', '-U0', BASE, '--', 'docs/KPI_LOG.md').split('\n');
  const removed = diff.filter((l) => l.startsWith('-') && !l.startsWith('---'));
  if (removed.length) fail(`docs/KPI_LOG.md lost or changed lines: ${removed.slice(0, 3).join(' / ')}`);
  const nm = diff.find((l) => l.startsWith('+') && /\|\s*K3[^|]*\|/.test(l) && /not measured/i.test(l));
  if (nm) fail(`a new K3 row says "not measured": ${nm}`);
  if (existsSync('autobuild/kpi.json')) {
    const k = readJson('autobuild/kpi.json').K3;
    if (k && k.target !== K3_TARGET) fail(`autobuild/kpi.json K3 target is "${k.target}"`);
  }
  ok('K3 targets, data set, seed generators, harness, readiness check and measuring code unchanged; KPI_LOG only appended');
}

// --- TK3S01 -------------------------------------------------------------------------------

const FACT_KEYS = ['recordsRelpages', 'recordsRelallvisible', 'recordsDeadTuples', 'perfTenants'];

function bisect() {
  const file = 'autobuild/reports/TK3S01-k3.json';
  if (!existsSync(file)) fail(`${file} is missing`);
  const j = readJson(file);
  const states = Array.isArray(j.states) ? j.states : fail('states must be an array');
  const runs = Array.isArray(j.runs) ? j.runs : fail('runs must be an array');
  const byName = new Map();
  for (const s of states) {
    const at = `state ${s?.name}`;
    if (typeof s?.name !== 'string' || !s.name || byName.has(s.name)) fail('every state needs a unique name');
    if (typeof s.kind !== 'string') fail(`${at}: kind`);
    if (typeof s.builtBy !== 'string' || !COMMITS.some((c) => s.builtBy.startsWith(c))) fail(`${at}: builtBy`);
    if (typeof s.closedTestTenants !== 'number') fail(`${at}: closedTestTenants must be a number`);
    if (typeof s.description !== 'string' || s.description.length < 20) fail(`${at}: describe it`);
    if (!FACT_KEYS.every((k) => finite(s.facts?.[k]))) fail(`${at}: facts needs ${FACT_KEYS.join(', ')}`);
    byName.set(s.name, s);
  }
  for (const r of runs) {
    const at = `run ${JSON.stringify(r).slice(0, 90)}`;
    if (!COMMITS.some((c) => String(r?.commit ?? '').startsWith(c))) fail(`${at}: commit (label this checkout 22d72d2)`);
    if (!byName.has(r.state)) fail(`${at}: unknown state`);
    if (![r.listP95Ms, r.totalMs, r.loadavg, r.autovacuum].every(finite)) {
      fail(`${at}: listP95Ms, totalMs, loadavg and autovacuum must be numbers`);
    }
    if (Number.isNaN(Date.parse(r.at))) fail(`${at}: at must be a time`);
    if (r.conditionApplied !== true) fail(`${at}: taken without the read condition`);
    if (r.readyBefore !== true || r.readyAfter !== true) fail(`${at}: index not ready before and after`);
  }
  const of = (commit, pred) =>
    runs.filter((r) => r.commit.startsWith(commit) && pred(byName.get(r.state)));
  const need = (commit, label, pred) => {
    if (of(commit, pred).length < 3) fail(`fewer than 3 runs of ${commit} in a state ${label}`);
  };
  const kind = (k) => (s) => s.kind === k;
  const clean = (s) => s.kind === 'clean' && s.closedTestTenants === 0;
  const heavy = (s) => s.kind === 'accumulated' && s.closedTestTenants >= 20000;
  for (const c of COMMITS) {
    need(c, 'of kind clean with 0 closed test tenants', clean);
    need(c, 'of kind accumulated with at least 20,000 closed test tenants', heavy);
  }
  const head = COMMITS[0];
  need(head, 'of kind clean-again with 0 closed test tenants', (s) => s.kind === 'clean-again' && s.closedTestTenants === 0);
  for (const k of ['as-found', 'post-gate', 'after-fleet']) need(head, `of kind ${k}`, kind(k));
  for (const c of [COMMITS[2], head]) {
    need(c, `rebuilt by ${c}'s own tree (builtBy ${c}, rebuilt true)`, (s) => s.rebuilt === true && s.builtBy.startsWith(c));
  }
  for (const s of states.filter((x) => x.kind === 'after-fleet')) {
    if (!FACT_KEYS.every((k) => finite(s.factsBefore?.[k]))) fail(`state ${s.name}: factsBefore (before kpi:fleet)`);
  }
  const first = (pred) =>
    Math.min(...runs.filter((r) => pred(byName.get(r.state))).map((r) => Date.parse(r.at)));
  const asFound = first(kind('as-found'));
  if (asFound > Math.min(...runs.map((r) => Date.parse(r.at)))) fail('the as-found runs must come first');
  if (!(first(clean) < first(heavy) && first(heavy) < first(kind('clean-again')))) {
    fail('states must be timed clean, then accumulated, then clean-again');
  }
  const cause = Array.isArray(j.cause) ? j.cause : [j.cause];
  if (!cause.length || !cause.every((c) => CAUSES.includes(c))) fail(`cause must be among ${CAUSES.join(', ')}`);
  if (cause.includes('regression') && !(j.regression?.commit && j.regression?.query)) {
    fail('a regression names regression.commit and regression.query');
  }
  if (typeof j.repair !== 'string' || j.repair.length < 40) fail('repair: say what TK3S02 should change');
  const p = j.prototype;
  if (typeof p?.description !== 'string' || p.description.length < 20) fail('prototype.description');
  for (const k of ['currentMs', 'prototypeMs']) {
    if (!Array.isArray(p[k]) || p[k].length < 3 || !p[k].every(finite)) fail(`prototype.${k}: at least 3 timings`);
  }
  if (!finite(p.expectedSlowestOf5Ms)) fail('prototype.expectedSlowestOf5Ms');
  if (!finite(j.restored?.closedTestTenants)) fail('restored.closedTestTenants: what erp_test holds at the end');
  const left = git('worktree', 'list', '--porcelain')
    .split('\n\n')
    .filter((b) => b.trim())
    .map((b) => ({
      path: (b.match(/^worktree (.*)$/m) ?? [])[1] ?? '',
      head: (b.match(/^HEAD (\w+)$/m) ?? [])[1] ?? '',
    }))
    .filter((w) => /tk3-|k3-base-/.test(w.path) || COMMITS.some((c) => w.head.startsWith(c)))
    .filter((w) => w.path !== process.cwd());
  if (left.length) fail(`git worktrees left behind: ${left.map((w) => w.path).join(', ')}`);
  ok(`${runs.length} runs, ${states.length} states, cause ${cause.join(' + ')}; prototype measured; no worktree left`);
}

const BUSY =
  /vitest|playwright|next-server|next (dev|start)|tools\/perf\/|tools\/kpi\/k[0-9]|rehearse|perf:seed|kpi:|tools\/verify\.mjs|\btsc\b|biome/;

/** Test, browser, server, KPI or build processes other than this one and its parents. */
function busyProcesses() {
  const mine = new Set([String(process.pid), String(process.ppid)]);
  return sh('ps', ['-eo', 'pid=,ppid=,args='])
    .stdout.split('\n')
    .map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/))
    .filter((m) => m && !mine.has(m[1]) && !mine.has(m[2]) && BUSY.test(m[3]) && !m[3].includes('tk3-check'))
    .map((m) => m[3].slice(0, 80));
}

/** Other work on the cluster: active client or parallel backends, autovacuum, vacuum progress. */
function busyBackends() {
  const n = q(`select count(*) from pg_stat_activity
                where pid <> pg_backend_pid()
                  and (backend_type = 'autovacuum worker'
                       or (backend_type in ('client backend', 'parallel worker') and state = 'active'))`);
  const v = q('select count(*) from pg_stat_progress_vacuum');
  return Number(n) + Number(v);
}

/** Waits up to five minutes for an idle machine and cluster; returns what is still busy. */
function waitIdle() {
  const maxLoad = cpus().length / 2;
  let why = [];
  for (let i = 0; i < 31; i++) {
    const procs = busyProcesses();
    const backends = busyBackends();
    const load = loadavg()[0];
    why = [
      ...procs,
      ...(backends ? [`${backends} active backends or vacuum`] : []),
      ...(load >= maxLoad ? [`load ${load.toFixed(2)} >= ${maxLoad}`] : []),
    ];
    if (!why.length) return [];
    if (i < 30) sh('sleep', ['10']);
  }
  return why;
}

function ready() {
  const r = sh('node', ['tools/kpi/k3-ready.mjs']);
  process.stdout.write(r.stdout);
  process.stderr.write(r.stderr);
  return r.status === 0;
}

/** One official run: wait for idle, ready, `node tools/kpi/k3.mjs` with the step tag, ready. */
function officialRun(tag) {
  const busy = waitIdle();
  const started = new Date().toISOString();
  const load = Math.round(loadavg()[0] * 100) / 100;
  if (busy.length) return { started, loadavg: load, ok: false, why: `busy: ${busy.join(' | ')}` };
  const autovacuum = Number(q("select count(*) from pg_stat_activity where backend_type = 'autovacuum worker'"));
  const before = ready();
  const r = sh('node', ['tools/kpi/k3.mjs'], {
    env: { ...process.env, K3_STEP: tag },
    stdio: ['inherit', 'pipe', 'inherit'],
  });
  process.stdout.write(r.stdout);
  const after = ready();
  const late = busyProcesses();
  const m = r.stdout.match(/^K3: list p95 ([\d.]+) ms, grouped total ([\d.]+) ms \((.*)\); target (met|missed)$/m);
  if (r.status !== 0 || !m) {
    return { started, loadavg: load, before, after, ok: false, why: `k3.mjs exit ${r.status}, no K3 line` };
  }
  const listP95Ms = Number(m[1]);
  const totalMs = Number(m[2]);
  const conditionApplied = m[3].includes('with the read condition');
  const met = m[4] === 'met' && listP95Ms <= LIST_MAX && totalMs <= TOTAL_MAX;
  const out = { started, loadavg: load, autovacuum, before, after, listP95Ms, totalMs, conditionApplied, met };
  if (late.length) return { ...out, ok: false, why: `busy: ${late.join(' | ')}` };
  return { ...out, ok: before && after && conditionApplied && met };
}

export function treeKey() {
  const files = git('ls-files', '-co', '--exclude-standard', '-z', '--', ...K3_PATHS)
    .split('\0')
    .filter(Boolean)
    .sort();
  const h = createHash('sha256');
  for (const f of files) {
    if (!existsSync(f)) continue;
    h.update(`${f}\0`);
    h.update(readFileSync(f));
    h.update('\0');
  }
  return h.digest('hex');
}

function prepare() {
  sh('pg_ctlcluster', ['16', 'main', 'start']);
  for (const args of [['perf:seed'], ['db:migrate', '--target', 'perf'], ['db:online', '--target', 'perf']]) {
    const r = sh('pnpm', args, { stdio: 'inherit' });
    if (r.status !== 0) fail(`pnpm ${args.join(' ')} failed (${r.status})`);
  }
}

/** Moves an earlier series file of another tree aside; refuses one of this tree. */
function setAside(out, key) {
  if (!existsSync(out)) return;
  const old = readJson(out);
  if (old.treeKey === key) {
    fail(`${out} already holds a series of this tree; rename it ${out.replace('.json', '.attempt<n>.json')} to run again`);
  }
  let n = 1;
  while (existsSync(out.replace('.json', `.attempt${n}.json`))) n++;
  renameSync(out, out.replace('.json', `.attempt${n}.json`));
  console.log(`tk3-check: moved the series of another tree to ${out.replace('.json', `.attempt${n}.json`)}`);
}

function series(step, n) {
  if (!/^TK3S\d+[a-z]?$/.test(step) || !(n >= 1)) fail('usage: series <step> <n>');
  const out = `autobuild/reports/${step}-k3.json`;
  setAside(out, treeKey());
  sh('pg_ctlcluster', ['16', 'main', 'start']);
  const busy = waitIdle();
  if (busy.length) fail(`machine not idle: ${busy.join(' | ')}`);
  prepare();
  const key = treeKey();
  const runs = [];
  for (let i = 0; i < n; i++) {
    const r = officialRun(step);
    runs.push(r);
    console.log(`tk3-check: run ${i + 1} of ${n}: ${r.ok ? 'met' : `NOT ok (${r.why ?? JSON.stringify(r)})`}`);
    if (!r.ok) break;
  }
  const bad = runs.findIndex((r) => !r.ok);
  const inARow = bad < 0 ? runs.length : bad;
  writeFileSync(out, `${JSON.stringify({ step, n, treeKey: key, inARow, runs }, null, 1)}\n`);
  if (treeKey() !== key) fail('the K3 paths changed while the series ran');
  if (inARow < n) fail(`${inARow} of ${n} runs in a row met the target (${out})`);
  ok(`${n} runs in a row met the target: totals ${runs.map((r) => r.totalMs).join(', ')} ms (${out})`);
}

function k3Rows(tag) {
  return (current('docs/KPI_LOG.md') ?? '')
    .split('\n')
    .map((l) => l.split('|').map((c) => c.trim()))
    .filter((c) => c.length >= 6 && c[2] === tag && c[3] === 'K3');
}

const median = (xs) => {
  const s = [...xs].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

function proof(step, n) {
  const file = `autobuild/reports/${step}-k3.json`;
  if (!existsSync(file)) fail(`${file} is missing: run \`node autobuild/steps/tk3-check.mjs series ${step} ${n}\``);
  const j = readJson(file);
  if (j.treeKey !== treeKey()) fail(`${file} was measured on other K3 code than this tree: run the series again`);
  const runs = Array.isArray(j.runs) ? j.runs : [];
  if (j.inARow < n || runs.length < n || !runs.every((r) => r.ok === true && r.met === true)) {
    fail(`${file} does not hold ${n} met runs in a row`);
  }
  for (const r of runs) {
    if (!(r.before && r.after && r.conditionApplied && r.totalMs <= TOTAL_MAX && r.listP95Ms <= LIST_MAX)) {
      fail(`${file}: a run is not ready, lacks the read condition or misses the target`);
    }
  }
  const rows = k3Rows(step).slice(-runs.length);
  const want = runs.map((r) => `list p95 ${r.listP95Ms} ms; total ${r.totalMs} ms`);
  if (rows.length !== runs.length || rows.some((c, i) => c[4] !== want[i])) {
    fail(`the last ${runs.length} K3 rows of docs/KPI_LOG.md tagged ${step} do not match ${file}`);
  }
  const totals = runs.map((r) => r.totalMs);
  ok(`${n} met runs in a row on this tree, matching docs/KPI_LOG.md; grouped total median ${median(totals)} ms, max ${Math.max(...totals)} ms, margin ${Math.round(TOTAL_MAX - Math.max(...totals))} ms`);
}

/** In the review phase, a gate measurement is repeated only when the reviewer changed `paths`. */
function unchangedInReview(paths) {
  if (!existsSync('autobuild/state.json')) return false;
  let c;
  try {
    c = JSON.parse(readFileSync('autobuild/state.json', 'utf8')).current;
  } catch {
    return false;
  }
  if (c?.phase !== 'review' || typeof c.built !== 'string' || !c.built) return false;
  const same = sh('git', ['diff', '--quiet', c.built, '--', ...paths]).status === 0;
  const untracked = git('ls-files', '-o', '--exclude-standard', '--', ...paths).trim();
  return same && untracked === '';
}

function confirm(step) {
  if (unchangedInReview(K3_PATHS)) return ok('review phase and no K3 path changed since the build: no second confirmation run');
  sh('pg_ctlcluster', ['16', 'main', 'start']);
  prepare();
  const r = officialRun(`${step}-gate`);
  if (!r.ok) fail(`the confirmation run did not meet the target on an idle machine and a ready index: ${JSON.stringify(r)}`);
  ok(`confirmation run: list p95 ${r.listP95Ms} ms, grouped total ${r.totalMs} ms, ready before and after`);
}

function k4IfMigration() {
  const changed = [
    ...git('diff', '--name-only', BASE, '--', ...MIGRATION_PATHS).split('\n'),
    ...git('ls-files', '-o', '--exclude-standard', '--', ...MIGRATION_PATHS).split('\n'),
  ].filter(Boolean);
  if (!changed.length) return ok('no migration or online code changed since the plan; K4 is not required');
  if (unchangedInReview(MIGRATION_PATHS)) return ok('review phase and no migration path changed since the build: K4 not repeated');
  console.log(`tk3-check: changed: ${changed.join(', ')}; running db:migrate and kpi:k4 --gate`);
  sh('pg_ctlcluster', ['16', 'main', 'start']);
  for (const args of [['db:migrate'], ['kpi:k4', '--gate']]) {
    const r = sh('pnpm', args, { stdio: 'inherit' });
    if (r.status !== 0) fail(`pnpm ${args.join(' ')} exited ${r.status}`);
  }
  ok('db:migrate and kpi:k4 --gate passed');
}

function cluster() {
  sh('pg_ctlcluster', ['16', 'main', 'start']);
  const roles = Number(q('select count(*) from pg_db_role_setting'));
  if (roles !== CLUSTER.roleSettings) fail(`pg_db_role_setting has ${roles} rows, ${CLUSTER.roleSettings} at plan time (ALTER ROLE/DATABASE ... SET)`);
  const auto = Number(q("select count(*) from pg_file_settings where sourcefile like '%postgresql.auto.conf'"));
  if (auto !== 0) fail(`postgresql.auto.conf holds ${auto} settings (ALTER SYSTEM)`);
  const lmds = q('show log_min_duration_statement');
  if (lmds !== '-1') fail(`log_min_duration_statement is ${lmds}, not -1`);
  const sha = createHash('sha256').update(readFileSync(CLUSTER.confFile)).digest('hex');
  if (sha !== CLUSTER.confSha256) fail(`${CLUSTER.confFile} changed`);
  ok('local PostgreSQL configuration as at plan time');
}

function restored() {
  const file = 'autobuild/reports/TK3S01-k3.json';
  const want = readJson(file).restored?.closedTestTenants;
  sh('pg_ctlcluster', ['16', 'main', 'start']);
  const have = Number(q("select count(*) from platform.tenants where status = 'closed'", 'erp_test'));
  if (have !== want) fail(`erp_test holds ${have} closed tenants, the report says ${want}`);
  if (!ready()) fail('the K3 record index of erp_perf is not ready');
  const procs = busyProcesses();
  if (procs.length) fail(`processes left running: ${procs.join(' | ')}`);
  cluster();
  ok('machine left as the report says');
}

function docs() {
  const file = 'docs/BUILD_REPORT.md';
  const text = readFileSync(file, 'utf8');
  const lines = text.split('\n');
  const head = lines.findIndex((l) => /^## Final build, track TK3\b/.test(l));
  if (head < 0) fail(`${file} has no "## Final build, track TK3" section`);
  const next = lines.findIndex((l, i) => i > head && /^## /.test(l));
  const section = lines.slice(head + 1, next < 0 ? undefined : next);
  const opening = section.find((l) => l.trim()) ?? '';
  if (!/^Supersedes/.test(opening) || !['In short', 'K3: what was tried and what is left', 'R8'].every((s) => opening.includes(s))) {
    fail('the TK3 section must open with a "Supersedes" line naming "In short", "K3: what was tried and what is left" and the R8 row');
  }
  const body = section.join('\n');
  if (!body.includes('FINDINGS.md')) fail('the TK3 section names no autobuild/FINDINGS.md line for the chain session');
  const pruned = git('diff', '--name-only', BASE, '--', 'tools/db/prune-test-tenants.mjs', 'tools/db/global-setup.mjs').trim();
  if (pruned && !/T02B/.test(body)) fail('TK3S02 changed the pruning of test tenants: name the T02B line of FINDINGS.md');
  const row = lines.find((l) => l.startsWith('| K3 | Speed at volume |'));
  if (!row) fail(`${file}: the K3 row of the KPI table is missing`);
  if (!row.includes('TK3S03')) fail(`${file}: the K3 row does not name the TK3S03 reading`);
  const s = readJson('autobuild/reports/TK3S03-k3.json');
  const runs = Array.isArray(s.runs) ? s.runs : [];
  const need = [
    Math.max(...runs.map((r) => r.listP95Ms)),
    Math.max(...runs.map((r) => r.totalMs)),
    ...runs.map((r) => r.totalMs),
  ].map(String);
  const miss = need.filter((v) => !row.includes(v));
  if (!runs.length || miss.length) fail(`${file}: the K3 row lacks the readings ${miss.join(', ')}`);
  const baseLines = (textAt(BASE, file) ?? '').split('\n').length - 1;
  const diff = git('diff', '--no-color', '-U0', BASE, '--', file).split('\n');
  let oldStart = 0;
  for (const l of diff) {
    const h = l.match(/^@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@/);
    if (h) oldStart = Number(h[1]);
    else if (l.startsWith('-') && !l.startsWith('---') && !l.startsWith('-| K3 | Speed at volume |')) {
      fail(`${file}: a line of another track changed: ${l.slice(0, 100)}`);
    } else if (l.startsWith('+') && !l.startsWith('+++') && !l.startsWith('+| K3 | Speed at volume |') && oldStart < baseLines) {
      fail(`${file}: a line was added inside other tracks' text: ${l.slice(0, 100)}`);
    }
  }
  ok(`${file}: TK3 section present, only the K3 row rewritten, readings as measured`);
}

const [mode, a, b] = process.argv.slice(2);
const modes = {
  owned: () => owned(a),
  guard,
  bisect,
  restored,
  cluster,
  series: () => series(a, Number(b)),
  proof: () => proof(a, Number(b)),
  confirm: () => confirm(a),
  'k4-if-migration': k4IfMigration,
  docs,
};
if (!modes[mode]) fail(`unknown mode ${mode}; one of ${Object.keys(modes).join(', ')}`);
modes[mode]();
