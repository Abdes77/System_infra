// Gate probes of track TS6A (written by the planner; builders and reviewers never edit it).
// `node autobuild/steps/ts6a-checks.mjs <probe> [arg]`, exit 0 when the probe holds:
//   contract <step>  docs/DECISIONS.md has a `- CONTRACT` line for docs/contracts/tenancy.md whose
//                    review is autobuild/reports/<step>.review.md
//   cases [report]   each of the ten attack cases of docs/design/part-30.md 5.1 has a test whose
//                    title starts `hosting: <n>.` that PASSED in the vitest JSON report (default
//                    .tmp/verify/vitest.json, written by the gate's `pnpm verify`); no such title is
//                    skipped, todo or conditional in the source
//   testtime [report] the track's new test files take at most BUDGET_S seconds together (sum of each
//                    file's wall time in the vitest JSON report), so `pnpm verify` stays under 1000 s
//   suites           tools/accept/suites.json has the suites `hosting` and `registry`, the sums are
//                    within the caps of tools/accept/run.mjs, and no `minPassed` was lowered
//   docs             the added lines of Q30.13 are there and the shared documents lost no line
//   nosecret         no added line holds a database URL with a password other than the local
//                    ones, nor a value for DATABASE_SECRET_KEYS
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('../..', import.meta.url).pathname;
const read = (p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : '');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });
const problems = [];
const fail = (m) => problems.push(m);

const tryGit = (...args) => {
  try {
    return git(...args).trim();
  } catch {
    return '';
  }
};
let baseCache;
/**
 * What the track's lines are compared with: the parent of the plan commit, or the merge base
 * with main when that is newer (main was merged into the branch: its lines are not the track's).
 */
function base() {
  if (baseCache) return baseCache;
  // The oldest plan commit: a later replan commit must not move the base past the track's work.
  const hit = tryGit('log', '--reverse', '--format=%H', '--grep', '^autobuild: plan for erp-final-TS6A').split('\n')[0];
  const plan = hit ? tryGit('rev-parse', `${hit}~1`) : '';
  const mb = tryGit('merge-base', 'HEAD', 'origin/main');
  let chosen = plan || mb || 'HEAD';
  if (plan && mb) {
    try {
      execFileSync('git', ['merge-base', '--is-ancestor', plan, mb], { cwd: root });
      chosen = mb;
    } catch {
      chosen = plan;
    }
  }
  baseCache = chosen;
  return chosen;
}

/** The vitest JSON report: `arg`, else the one the gate's `pnpm verify` wrote. */
function report(path) {
  const file = path ?? '.tmp/verify/vitest.json';
  const full = file.startsWith('/') ? file : join(root, file);
  const text = existsSync(full) ? readFileSync(full, 'utf8') : '';
  if (!text) {
    fail(`no vitest JSON report at ${file} (run pnpm verify first, or pass a report)`);
    return { testResults: [] };
  }
  return JSON.parse(text);
}

/** The track's new test files (paths from the repository root). */
const TRACK_TESTS = [
  /^packages\/db\/test\/registry\//,
  /^packages\/db\/test\/hosting\//,
  /^packages\/db\/test\/migrate\/identity\.test\.ts$/,
  /^tools\/db\/databases\.test\.ts$/,
  /^packages\/server\/test\/request-path\/tenant-moving\.test\.ts$/,
  /^packages\/server\/test\/isolation\/hosting\.test\.ts$/,
  /^packages\/server\/test\/portal\/tenant-moving\.test\.ts$/,
  /^packages\/server-admin\/test\/hosting-refusal\.test\.ts$/,
];
const BUDGET_S = 90;
const relPath = (name) => relative(root, name.startsWith('/') ? name : join(root, name));

/** Lines added (`+`) and removed (`-`) since the base, working tree included, for `paths`. */
function diffLines(paths) {
  const text = git('diff', '-U0', base(), '--', ...paths);
  const added = [];
  const removed = [];
  for (const line of text.split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---')) continue;
    if (line.startsWith('+')) added.push(line.slice(1));
    else if (line.startsWith('-')) removed.push(line.slice(1));
  }
  return { added, removed };
}

function walk(dir, out = []) {
  const full = join(root, dir);
  if (!existsSync(full)) return out;
  if (statSync(full).isFile()) return [...out, dir];
  for (const e of readdirSync(full, { withFileTypes: true })) {
    if (e.name === 'node_modules') continue;
    const rel = join(dir, e.name);
    if (e.isDirectory()) walk(rel, out);
    else if (/\.(test\.)?(ts|tsx|mjs)$/.test(e.name)) out.push(rel);
  }
  return out;
}

/** When the newest commit that changed code was made, in ms. */
const codeAt = () =>
  Date.parse(git('log', '-1', '--format=%cI', 'HEAD', '--', 'packages', 'apps', 'templates', 'e2e', 'tools/db', 'tools/kpi').trim());

const [probe, arg] = process.argv.slice(2);

if (probe === 'contract') {
  if (!arg) fail('usage: contract <step id>');
  const lines = read('docs/DECISIONS.md').split('\n').filter((l) => l.startsWith('- CONTRACT'));
  const ok = lines.some(
    (l) =>
      l.includes('docs/contracts/tenancy.md') &&
      l.includes(`autobuild/reports/${arg}.review.md`) &&
      /clause: /.test(l) &&
      /reason: /.test(l),
  );
  if (!ok) {
    fail(
      `docs/DECISIONS.md has no "- CONTRACT" line for docs/contracts/tenancy.md with a clause, a reason and review: autobuild/reports/${arg}.review.md`,
    );
  }
} else if (probe === 'cases') {
  const rep = report(arg);
  const found = new Map();
  let api = false;
  for (const file of rep.testResults ?? []) {
    const rel = relPath(file.name ?? '');
    for (const a of file.assertionResults ?? []) {
      const title = `${a.fullName ?? ''} ${a.title ?? ''}`;
      const m = /hosting: (\d+)\./.exec(title);
      if (!m || a.status !== 'passed') continue;
      const n = Number(m[1]);
      if (!found.has(n)) found.set(n, new Set());
      found.get(n).add(rel);
      if (rel === 'packages/server/test/isolation/hosting.test.ts') api = true;
    }
  }
  for (let n = 1; n <= 10; n++) {
    if (!found.has(n)) fail(`no passed test titled "hosting: ${n}." (design part 30, 5.1 case ${n})`);
  }
  if (!api) fail('packages/server/test/isolation/hosting.test.ts has no passed test titled "hosting: <n>."');
  const sources = [
    'packages/server/test/isolation/hosting.test.ts',
    'packages/db/test/hosting',
    'packages/db/test/registry',
    'packages/db/test/migrate/identity.test.ts',
  ].flatMap((p) => walk(p));
  for (const f of sources) {
    read(f)
      .split('\n')
      .forEach((line, i) => {
        if (/hosting: \d+\./.test(line) && /\.(skip|todo|skipIf|runIf|fails|only)\b|\bxit\(|\bxdescribe\(/.test(line)) {
          fail(`${f}:${i + 1}: a hosting case is skipped, todo or conditional`);
        }
      });
  }
  if (problems.length === 0) {
    for (const [n, where] of [...found].sort((a, b) => a[0] - b[0])) {
      console.log(`case ${n}: ${[...where].join(', ')}`);
    }
  }
} else if (probe === 'testtime') {
  const rep = report(arg);
  let total = 0;
  const lines = [];
  for (const file of rep.testResults ?? []) {
    const rel = relPath(file.name ?? '');
    if (!TRACK_TESTS.some((re) => re.test(rel))) continue;
    const ms =
      Number.isFinite(file.endTime) && Number.isFinite(file.startTime)
        ? file.endTime - file.startTime
        : (file.assertionResults ?? []).reduce((t, a) => t + (a.duration ?? 0), 0);
    total += ms;
    lines.push(`${(ms / 1000).toFixed(1).padStart(6)} s  ${rel}`);
  }
  for (const l of lines.sort().reverse()) console.log(l);
  console.log(`total ${(total / 1000).toFixed(1)} s of ${BUDGET_S} s`);
  if (total / 1000 > BUDGET_S) {
    fail(`the track's new test files take ${(total / 1000).toFixed(1)} s together, over ${BUDGET_S} s: make them faster (docs/HOWTO.md "Keep pnpm verify under its limit")`);
  }
} else if (probe === 'suites') {
  const now = JSON.parse(read('tools/accept/suites.json') || '{"suites":[]}');
  let before = { suites: [] };
  try {
    before = JSON.parse(git('show', `${base()}:tools/accept/suites.json`));
  } catch {}
  const ids = new Set(now.suites.map((s) => s.id));
  for (const id of ['hosting', 'registry', 'test:split']) {
    if (!ids.has(id)) fail(`tools/accept/suites.json has no suite "${id}"`);
  }
  const sum = (list, extras) =>
    list.suites.filter((s) => extras || !s.extras).reduce((t, s) => t + s.timeout, 0);
  const run = read('tools/accept/run.mjs');
  const cap = Number(/MAX_TOTAL_SECONDS = (\d+)/.exec(run)?.[1]);
  const capX = Number(/MAX_EXTRAS_TOTAL_SECONDS = (\d+)/.exec(run)?.[1]);
  if (cap !== 12600 || capX !== 16200) fail('a cap of tools/accept/run.mjs changed (12,600 s and 16,200 s)');
  if (sum(now, false) > cap) fail(`core sum ${sum(now, false)} s is over ${cap} s`);
  if (sum(now, true) > capX) fail(`sum with extras ${sum(now, true)} s is over ${capX} s`);
  for (const s of before.suites) {
    const after = now.suites.find((x) => x.id === s.id);
    if (!after) fail(`suite "${s.id}" was removed`);
    else if ((after.minPassed ?? 0) < (s.minPassed ?? 0)) fail(`minPassed of "${s.id}" was lowered`);
  }
} else if (probe === 'docs') {
  const need = [
    ['docs/ARCHITECTURE.md', ['platform.database_credentials', 'hosting.enter', 'tenants_place', 'DATABASE_SECRET_KEYS', 'TENANT_POOL_MAX', 'TenantMovedError', 'tenant_database']],
    ['docs/HOWTO.md', ['## Register a database and its credentials', 'pnpm db:databases']],
    ['docs/RUNBOOK.md', ['DATABASE_SECRET_KEYS', 'reseal', 'TENANT_MOVING', 'db.mismatch']],
    ['docs/THREAT_MODEL.md', ['database_endpoint', 'hosting.enter', 'session_user']],
    ['docs/HUMAN_TODO.md', ['DATABASE_SECRET_KEYS=k1:', 'pnpm db:databases set --id main --host neon']],
    ['.env.example', ['DATABASE_SECRET_KEYS=', 'TENANT_POOL_MAX=']],
  ];
  for (const [file, words] of need) {
    const text = read(file);
    for (const w of words) if (!text.includes(w)) fail(`${file} does not mention "${w}"`);
  }
  const shared = [
    'docs/ARCHITECTURE.md',
    'docs/HOWTO.md',
    'docs/RUNBOOK.md',
    'docs/THREAT_MODEL.md',
    'docs/HUMAN_TODO.md',
    'docs/DECISIONS.md',
    'docs/KPI_LOG.md',
  ];
  for (const file of shared) {
    const { removed } = diffLines([file]);
    const real = removed.filter((l) => l.trim() !== '');
    if (real.length > 0) fail(`${file} lost or changed ${real.length} line(s): shared documents get added lines only`);
  }
  for (const p of ['docs/plan', 'docs/design', 'docs/REQUIREMENTS.md', 'docs/OPEN_QUESTIONS.md']) {
    if (git('diff', '--name-only', base(), '--', p).trim()) fail(`${p} changed; it is never edited by a step`);
  }
} else if (probe === 'nosecret') {
  const tracked = diffLines(['.']).added;
  let untracked = [];
  try {
    untracked = git('ls-files', '--others', '--exclude-standard')
      .split('\n')
      .filter((f) => f && !f.startsWith('autobuild/') && !f.startsWith('.tmp/'))
      .flatMap((f) => {
        try {
          return readFileSync(join(root, f), 'utf8').split('\n');
        } catch {
          return [];
        }
      });
  } catch {}
  // `made-up-word`: the invented password expire-job.test.ts had; TS6AS13's report and state.json quote it.
  const local = /^(erp_(client|admin|migrator|dispatch)_local|local_superuser_pw|\*+|<[^>]*>|\$\{[^}]*\}|password|pass|secret|pw|x+|marker[\w-]*|made-up-word)$/i;
  for (const line of [...tracked, ...untracked]) {
    for (const m of line.matchAll(/postgres(?:ql)?:\/\/[^:/\s'"`@]+:([^@\s'"`]+)@/gi)) {
      if (!local.test(m[1])) fail(`a database URL with a password: ${line.trim().slice(0, 120)}`);
    }
    if (/DATABASE_SECRET_KEYS\s*=\s*[a-z0-9]{1,16}:[A-Za-z0-9+/]{40,}/.test(line)) {
      fail(`a value of DATABASE_SECRET_KEYS: ${line.trim().slice(0, 80)}`);
    }
  }
} else if (probe === 'fullrun') {
  // One full `pnpm verify` ran to its end after the newest code commit with no failed test, and
  // the report says so (autobuild/COORDINATION.md section 7).
  const rep = report('.tmp/verify/vitest.json');
  if (rep.success !== true || rep.numFailedTests !== 0) fail(`the verify run has ${rep.numFailedTests} failed test(s)`);
  if (!((rep.numPassedTests ?? 0) > 50000)) fail(`only ${rep.numPassedTests} tests passed: not a full run`);
  if (!(rep.startTime > codeAt())) fail('the verify run is older than the newest code commit');
  if (!/^Verify: exit 0\b/m.test(read(`autobuild/reports/${arg}.md`))) fail(`autobuild/reports/${arg}.md has no line "Verify: exit 0"`);
} else if (probe === 'split') {
  // The full split run ran after the newest code commit; the only failures are the nine that main
  // 6befe96f has without this track (autobuild/reports/TS6AmergeMain.md).
  const rep = report('.tmp/split.json');
  const known = {
    'packages/db/test/contract/sql-isolation.test.ts': 4,
    'packages/server/test/health/ready-route.test.ts': 3,
    'packages/server/test/online/1415_money_default_entity.test.ts': 1,
    'tools/money/test/default-entities.test.ts': 1,
  };
  if (!((rep.numPassedTests ?? 0) > 50000)) fail(`only ${rep.numPassedTests} tests passed: not a full run`);
  if (!(rep.startTime > codeAt())) fail('the split run is older than the newest code commit');
  for (const f of rep.testResults ?? []) {
    const rel = relPath(f.name ?? '');
    const bad = (f.assertionResults ?? []).filter((a) => a.status === 'failed');
    if (f.status === 'failed' && bad.length === 0) fail(`${rel} failed to run`);
    if (bad.length > (known[rel] ?? 0)) fail(`${rel}: ${bad.length} failed (${bad.map((a) => a.title).join('; ')}), main has ${known[rel] ?? 0}`);
  }
} else if (probe === 'accepted') {
  // Every suite this track must pass is recorded as passed after the newest code commit.
  const list = JSON.parse(read('docs/acceptance/suites.json') || '[]');
  const ids = ['hosting', 'registry', 'kpi:k1', 'kpi:k2', 'kpi:k3', 'kpi:k4', 'kpi:k5', 'kpi:k6', 'kpi:k7', 'frozen:reviewed', 'e2e-gate:reviewed', 'test:e2e'];
  for (const id of ids) {
    const e = list.find((x) => x.id === id);
    if (e?.result !== 'pass') fail(`${id} is not recorded as passed (${e?.result ?? 'no entry'})`);
    else if (!(Date.parse(e.at) > codeAt())) fail(`${id} was recorded before the newest code commit`);
  }
} else {
  fail('usage: node autobuild/steps/ts6a-checks.mjs contract <step> | cases [report] | testtime [report] | suites | docs | nosecret | fullrun <step> | split | accepted');
}

if (problems.length > 0) {
  for (const p of problems) console.error(`ts6a-checks ${probe}: ${p}`);
  process.exit(1);
}
console.log(`ts6a-checks ${probe}: ok`);
