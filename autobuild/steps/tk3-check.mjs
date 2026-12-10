// Checks of track TK3 (autobuild/SPEC.md). Plain Node, no dependencies. Run from the repository root.
//
//   node autobuild/steps/tk3-check.mjs owned <step>        only the step's own paths changed (TK3S01, TK3S03)
//   node autobuild/steps/tk3-check.mjs guard               the K3 data set, target and timed queries untouched
//   node autobuild/steps/tk3-check.mjs bisect              autobuild/reports/TK3S01-k3.json is complete
//   node autobuild/steps/tk3-check.mjs series <step> <n>   n official K3 runs in a row (builder runs it)
//   node autobuild/steps/tk3-check.mjs proof <step> <n>    the series file holds n met runs of this tree
//   node autobuild/steps/tk3-check.mjs confirm <step>      one more official K3 run, must meet the target
//   node autobuild/steps/tk3-check.mjs k4-if-migration     db:migrate and kpi:k4 --gate when a migration
//                                                          or online step was added since the plan
//   node autobuild/steps/tk3-check.mjs docs                BUILD_REPORT: TK3 section, K3 row, nothing else
//
// Every official K3 run is `node tools/kpi/k3.mjs` (= `pnpm kpi:k3`) between two
// `node tools/kpi/k3-ready.mjs` calls that must exit 0; it leaves its own row in docs/KPI_LOG.md
// and its reading in autobuild/kpi.json, as the tool always does. Nothing here edits a reading.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';

export const BASE = 'fb7c1e3d7ba87f608d97a3fcf9dd1fd5be41eac2'; // the commit the plan was made on
export const COMMITS = ['22d72d2', '8f3c6e6', 'c7b9931']; // main after TFX2, after T03, before T03
export const CAUSES = ['regression', 'environment', 'noise'];
export const LIST_MAX = 300;
export const TOTAL_MAX = 1000;
const K3_TARGET = 'list p95 <= 300 ms, grouped total <= 1000 ms';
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
// Paths any step may change: the run's own files and what the K3 tool writes.
const ALWAYS = [
  /^autobuild\/(state\.json|plan\.json|PLAN_REVIEW\.md|FABLE_OWED\.md|UI_DEFERRED\.md|kpi\.json)$/,
  /^autobuild\/steps\//,
  /^autobuild\/(reports|failed)\//,
  /^docs\/(KPI_LOG|DECISIONS)\.md$/,
  /^\.tmp\//,
];
const OWNED = {
  TK3S01: [],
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

function between(text, start) {
  const i = text.indexOf(start);
  if (i < 0) return null;
  const end = text.indexOf('\n}\n', i);
  return text.slice(i, end < 0 ? undefined : end + 3);
}

function guard() {
  const k3 = readFileSync('tools/kpi/k3.mjs', 'utf8');
  if (!/export const LIST_P95_MAX_MS = 300;/.test(k3)) fail('tools/kpi/k3.mjs: LIST_P95_MAX_MS is not 300');
  if (!/export const TOTAL_MAX_MS = 1000;/.test(k3)) fail('tools/kpi/k3.mjs: TOTAL_MAX_MS is not 1000');
  const lib = readFileSync('tools/kpi/lib.mjs', 'utf8');
  if (!lib.includes(`K3: '${K3_TARGET}'`)) fail('tools/kpi/lib.mjs: the K3 target text changed');
  const model = readFileSync('tools/perf/model.ts', 'utf8');
  for (const line of [
    'export const SMALL_TENANTS = 1000;',
    'export const RECORDS_PER_SMALL_TENANT = 200;',
    'export const BIG_TENANT_RECORDS = 2_000_000;',
    "export const INDEXED_KEYS = ['status', 'amount', 'day'] as const;",
  ]) {
    if (!model.includes(line)) fail(`tools/perf/model.ts no longer holds \`${line}\``);
  }
  const was = between(textAt(BASE, 'tools/perf/model.ts') ?? '', 'export function schemaOf');
  const now = between(model, 'export function schemaOf');
  if (!was || was !== now) fail('tools/perf/model.ts: schemaOf (the shape of the K3 type) changed');
  for (const p of ['tools/perf/k3-run.ts', 'tools/kpi/k3-ready.mjs']) {
    if (textAt(BASE, p) !== (existsSync(p) ? readFileSync(p, 'utf8') : null)) fail(`${p} changed`);
  }
  const removed = git('diff', '--no-color', '-U0', BASE, '--', 'docs/KPI_LOG.md')
    .split('\n')
    .filter((l) => l.startsWith('-') && !l.startsWith('---'));
  if (removed.length) fail(`docs/KPI_LOG.md lost or changed lines: ${removed.slice(0, 3).join(' / ')}`);
  const added = git('diff', '--no-color', '-U0', BASE, '--', 'docs/KPI_LOG.md')
    .split('\n')
    .filter((l) => l.startsWith('+') && !l.startsWith('+++') && /\|\s*K3\s*\|/.test(l));
  const nm = added.find((l) => /not measured/i.test(l));
  if (nm) fail(`a new K3 row says "not measured": ${nm}`);
  if (existsSync('autobuild/kpi.json')) {
    const k = readJson('autobuild/kpi.json').K3;
    if (k && k.target !== K3_TARGET) fail(`autobuild/kpi.json K3 target is "${k.target}"`);
  }
  ok('K3 targets, data set constants, type shape, harness and readiness check unchanged; KPI_LOG only appended');
}

function bisect() {
  const file = 'autobuild/reports/TK3S01-k3.json';
  if (!existsSync(file)) fail(`${file} is missing`);
  const j = readJson(file);
  const states = Array.isArray(j.states) ? j.states : fail('states must be an array');
  const runs = Array.isArray(j.runs) ? j.runs : fail('runs must be an array');
  const names = new Set();
  for (const s of states) {
    if (typeof s?.name !== 'string' || !s.name) fail('every state needs a name');
    if (typeof s.closedTestTenants !== 'number') fail(`state ${s.name}: closedTestTenants must be a number`);
    if (typeof s.description !== 'string' || s.description.length < 20) fail(`state ${s.name}: describe it`);
    names.add(s.name);
  }
  const clean = states.filter((s) => s.closedTestTenants === 0).map((s) => s.name);
  const heavy = states.filter((s) => s.closedTestTenants >= 20000).map((s) => s.name);
  if (!clean.length) fail('no state without closed test tenants (closedTestTenants 0)');
  if (!heavy.length) fail('no state with accumulated closed test tenants (closedTestTenants >= 20000)');
  for (const r of runs) {
    const at = `run ${JSON.stringify(r).slice(0, 80)}`;
    if (!COMMITS.some((c) => String(r.commit ?? '').startsWith(c)) && r.commit !== 'HEAD') fail(`${at}: commit`);
    if (!names.has(r.state)) fail(`${at}: unknown state`);
    if (![r.listP95Ms, r.totalMs].every(finite)) fail(`${at}: listP95Ms and totalMs must be numbers`);
    if (r.conditionApplied !== true) fail(`${at}: taken without the read condition`);
    if (r.readyBefore !== true || r.readyAfter !== true) fail(`${at}: index not ready before and after`);
  }
  const count = (commit, state) =>
    runs.filter((r) => String(r.commit).startsWith(commit) && r.state === state).length;
  for (const c of COMMITS) {
    for (const s of [clean[0], heavy[0]]) {
      if (count(c, s) < 3) fail(`fewer than 3 runs of ${c} in state ${s}`);
    }
  }
  const cause = Array.isArray(j.cause) ? j.cause : [j.cause];
  if (!cause.length || !cause.every((c) => CAUSES.includes(c))) fail(`cause must be among ${CAUSES.join(', ')}`);
  if (cause.includes('regression') && !(j.regression?.commit && j.regression?.query)) {
    fail('a regression names regression.commit and regression.query');
  }
  if (typeof j.repair !== 'string' || j.repair.length < 40) fail('repair: say what TK3S02 should change');
  const wt = git('worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree '));
  if (wt.length !== 1) fail(`git worktrees left behind: ${wt.slice(1).join(', ')}`);
  ok(`${runs.length} runs, ${states.length} states, cause ${cause.join(' + ')}; no worktree left`);
}

// --- official K3 runs ---------------------------------------------------------------------

const BUSY = /vitest|playwright|next-server|next (dev|start)|tools\/perf\/|tools\/kpi\/k[0-9]|rehearse|perf:seed|kpi:/;

/** Waits up to five minutes for no test, server or KPI process; refuses otherwise. */
function waitIdle() {
  const mine = new Set([String(process.pid), String(process.ppid)]);
  for (let i = 0; i < 31; i++) {
    const ps = sh('ps', ['-eo', 'pid=,ppid=,args=']).stdout.split('\n');
    const busy = ps
      .map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/))
      .filter((m) => m && !mine.has(m[1]) && !mine.has(m[2]) && BUSY.test(m[3]) && !m[3].includes('tk3-check'));
    if (!busy.length) return;
    if (i === 30) fail(`machine not idle: ${busy.map((m) => m[3].slice(0, 80)).join(' | ')}`);
    sh('sleep', ['10']);
  }
}

function ready() {
  const r = sh('node', ['tools/kpi/k3-ready.mjs']);
  process.stdout.write(r.stdout);
  process.stderr.write(r.stderr);
  return r.status === 0;
}

/** One official run: ready, `node tools/kpi/k3.mjs` with the step tag, ready. */
function officialRun(tag) {
  const before = ready();
  const started = new Date().toISOString();
  const r = sh('node', ['tools/kpi/k3.mjs'], {
    env: { ...process.env, K3_STEP: tag },
    stdio: ['inherit', 'pipe', 'inherit'],
  });
  process.stdout.write(r.stdout);
  const after = ready();
  const m = r.stdout.match(/^K3: list p95 ([\d.]+) ms, grouped total ([\d.]+) ms \((.*)\); target (met|missed)$/m);
  if (r.status !== 0 || !m) return { started, before, after, ok: false, why: `k3.mjs exit ${r.status}, no K3 line` };
  const listP95Ms = Number(m[1]);
  const totalMs = Number(m[2]);
  const conditionApplied = m[3].includes('with the read condition');
  const met = m[4] === 'met' && listP95Ms <= LIST_MAX && totalMs <= TOTAL_MAX;
  return {
    started,
    loadavg: loadavg().map((n) => Math.round(n * 100) / 100),
    before,
    after,
    listP95Ms,
    totalMs,
    conditionApplied,
    met,
    ok: before && after && conditionApplied && met,
  };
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

function series(step, n) {
  if (!/^TK3S\d+[a-z]?$/.test(step) || !(n >= 1)) fail('usage: series <step> <n>');
  waitIdle();
  prepare();
  const key = treeKey();
  const runs = [];
  for (let i = 0; i < n; i++) {
    const r = officialRun(step);
    runs.push(r);
    console.log(`tk3-check: run ${i + 1} of ${n}: ${r.ok ? 'met' : `NOT met (${r.why ?? JSON.stringify(r)})`}`);
    if (!r.ok) break;
  }
  const inARow = runs.findIndex((r) => !r.ok) < 0 ? runs.length : runs.findIndex((r) => !r.ok);
  const out = `autobuild/reports/${step}-k3.json`;
  writeFileSync(out, `${JSON.stringify({ step, n, treeKey: key, inARow, runs }, null, 1)}\n`);
  if (treeKey() !== key) fail('the K3 paths changed while the series ran');
  if (inARow < n) fail(`${inARow} of ${n} runs in a row met the target (${out})`);
  ok(`${n} runs in a row met the target: totals ${runs.map((r) => r.totalMs).join(', ')} ms (${out})`);
}

function k3Rows(tag) {
  const text = existsSync('docs/KPI_LOG.md') ? readFileSync('docs/KPI_LOG.md', 'utf8') : '';
  return text
    .split('\n')
    .map((l) => l.split('|').map((c) => c.trim()))
    .filter((c) => c.length >= 6 && c[2] === tag && c[3] === 'K3');
}

function proof(step, n) {
  const file = `autobuild/reports/${step}-k3.json`;
  if (!existsSync(file)) fail(`${file} is missing: run \`node autobuild/steps/tk3-check.mjs series ${step} ${n}\``);
  const j = readJson(file);
  if (j.treeKey !== treeKey()) fail(`${file} was measured on other K3 code than this tree: run the series again`);
  const runs = Array.isArray(j.runs) ? j.runs : [];
  if (j.inARow < n || runs.length < n || !runs.slice(0, n).every((r) => r.ok === true && r.met === true)) {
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
  ok(`${n} met runs in a row on this tree, matching docs/KPI_LOG.md`);
}

function confirm(step) {
  waitIdle();
  prepare();
  const r = officialRun(`${step}-gate`);
  if (!r.ok) fail(`the confirmation run did not meet the target on a ready index: ${JSON.stringify(r)}`);
  ok(`confirmation run: list p95 ${r.listP95Ms} ms, grouped total ${r.totalMs} ms, ready before and after`);
}

function k4IfMigration() {
  const dirs = ['packages/db/migrations', 'packages/db/online'];
  const added = [
    ...git('diff', '--name-only', '--diff-filter=A', BASE, '--', ...dirs).split('\n'),
    ...git('ls-files', '-o', '--exclude-standard', '--', ...dirs).split('\n'),
  ].filter(Boolean);
  if (!added.length) return ok('no migration or online step added since the plan; K4 is not required');
  console.log(`tk3-check: added: ${added.join(', ')}; running db:migrate and kpi:k4 --gate`);
  sh('pg_ctlcluster', ['16', 'main', 'start']);
  for (const args of [['db:migrate'], ['kpi:k4', '--gate']]) {
    const r = sh('pnpm', args, { stdio: 'inherit' });
    if (r.status !== 0) fail(`pnpm ${args.join(' ')} exited ${r.status}`);
  }
  ok('db:migrate and kpi:k4 --gate passed');
}

function docs() {
  const file = 'docs/BUILD_REPORT.md';
  const text = readFileSync(file, 'utf8');
  if (!/^## Final build, track TK3\b/m.test(text)) fail(`${file} has no "## Final build, track TK3" section`);
  const row = text.split('\n').find((l) => l.startsWith('| K3 | Speed at volume |'));
  if (!row) fail(`${file}: the K3 row of the KPI table is missing`);
  if (!row.includes('TK3S03')) fail(`${file}: the K3 row does not name the TK3S03 reading`);
  const removed = git('diff', '--no-color', '-U0', BASE, '--', file)
    .split('\n')
    .filter((l) => l.startsWith('-') && !l.startsWith('---'));
  const other = removed.filter((l) => !l.startsWith('-| K3 | Speed at volume |'));
  if (other.length) fail(`${file}: lines of other tracks changed: ${other.slice(0, 2).join(' / ')}`);
  ok(`${file}: TK3 section present, only the K3 row of the KPI table rewritten`);
}

const [mode, a, b] = process.argv.slice(2);
const modes = {
  owned: () => owned(a),
  guard,
  bisect,
  series: () => series(a, Number(b)),
  proof: () => proof(a, Number(b)),
  confirm: () => confirm(a),
  'k4-if-migration': k4IfMigration,
  docs,
};
if (!modes[mode]) fail(`unknown mode ${mode}; one of ${Object.keys(modes).join(', ')}`);
modes[mode]();
