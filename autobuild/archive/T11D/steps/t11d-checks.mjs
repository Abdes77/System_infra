// Checks of track T11D (health, alerts, hourly isolation check), written by the planning agent.
// Builders do not edit files under autobuild/ (autobuild/RULES.md, builder rule 11), so these
// checks are fixed for the whole run. Each subcommand exits 1 with one line per problem, or 0
// with one short line. "Since the plan" means against the first commit
// `autobuild: plan for erp-final-T11D`, including uncommitted and untracked files.
//
//   node autobuild/steps/t11d-checks.mjs scope            docs lines only added (docs/acceptance, which
//                                                         the tools rewrite, aside); migrations 1110 and
//                                                         1205 only; no screen, browser test or
//                                                         guarded tool changed; no skipped test
//   node autobuild/steps/t11d-checks.mjs decision <id>    docs/DECISIONS.md has a line "- <id>:"
//   node autobuild/steps/t11d-checks.mjs report <id> <label>...
//                                                         autobuild/reports/<id>.md has each label
//                                                         at the start of a line
//   node autobuild/steps/t11d-checks.mjs kept <id> <path>...
//                                                         the paths are as the newest commit of
//                                                         step <id> left them
//   node autobuild/steps/t11d-checks.mjs files <path>...  each path exists
//   node autobuild/steps/t11d-checks.mjs words <file> <word>...
//                                                         the file holds each word (fixed text)
//   node autobuild/steps/t11d-checks.mjs durations        the track's new test files in the gate's
//                                                         .tmp/verify/vitest.json: each under 20 s,
//                                                         all under 90 s together
//   node autobuild/steps/t11d-checks.mjs accept           the acceptance suites are recorded "pass"
//                                                         in docs/acceptance/suites.json after the
//                                                         newest code commit, and K3 is "not worse"
//                                                         than the plan commit (T11DS07)
//   node autobuild/steps/t11d-checks.mjs kpi <id>...      autobuild/kpi.json: each id has a number
//                                                         and passes (tools/kpi/validate.mjs knows
//                                                         only K1 to K8)
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, ...rest] = process.argv.slice(2);
const bad = [];
const git = (...args) => {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) bad.push(`git ${args.join(' ')} failed: ${(r.stderr || '').trim()}`);
  return r.stdout || '';
};
const read = (rel) => readFileSync(join(root, rel), 'utf8');
const lines = (text) => text.split('\n').filter((l) => l.trim() !== '');

function done(label) {
  if (bad.length) {
    console.error(`${label}: ${bad.length} problem(s)\n${bad.map((b) => `  - ${b}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`${label}: ok`);
  process.exit(0);
}

/** The plan commit: what the track started from (HEAD before the plan is committed). */
function planCommit() {
  const first = lines(git('log', '--reverse', '--format=%H', '--grep=^autobuild: plan for erp-final-T11D'))[0];
  return first || 'HEAD';
}

/**
 * What the track's own changes are measured against: the plan commit, or, once `main` was merged
 * into the track after the plan, the plan commit with that `main` merged into it (a tree written
 * by `git merge-tree`; a conflicting hunk keeps the plan's side). Without this, every file `main`
 * brought in would count as changed by the track.
 */
function trackBase() {
  const plan = planCommit();
  if (plan === 'HEAD') return plan;
  const ref = spawnSync('git', ['rev-parse', '--verify', '-q', 'origin/main'], { cwd: root, encoding: 'utf8' });
  if (ref.status !== 0) return plan;
  const mb = spawnSync('git', ['merge-base', 'HEAD', 'origin/main'], { cwd: root, encoding: 'utf8' });
  const main = (mb.stdout || '').trim();
  if (mb.status !== 0 || !main) return plan;
  const inPlan = spawnSync('git', ['merge-base', '--is-ancestor', main, plan], { cwd: root });
  if (inPlan.status === 0) return plan;
  const tree = lines(git('merge-tree', '--write-tree', '-X', 'ours', plan, main))[0];
  return tree || plan;
}

/** Every path changed since the plan, committed or not, plus the untracked ones. */
function changedSince(base, paths) {
  const tracked = lines(git('diff', '--name-only', base, '--', ...paths));
  const untracked = lines(git('ls-files', '-o', '--exclude-standard', '--', ...paths));
  return [...new Set([...tracked, ...untracked])].sort();
}

const ALLOWED_MIGRATIONS = new Set([
  'packages/db/migrations/platform/1110_fleet_health.sql',
  'packages/db/migrations/platform/1205_fleet_staff_permissions.sql',
]);
// Screens, visual block parts and browser tests (builder rule 16, autobuild/CHAIN.md "Browser
// suite at its limit"): the track adds and changes none of them.
const NO_UI = [
  'apps/admin/src',
  'apps/client/src',
  'packages/blocks-staff',
  'packages/blocks/src',
  'packages/ui/src',
  'packages/runtime/src',
  'packages/builder/src',
  'e2e',
  'playwright.config.ts',
  'playwright.pwa.config.ts',
  'playwright.perf.config.ts',
];
// The tools every step is judged by: never changed by this track.
const GUARDED = [
  'vitest.config.ts',
  'tools/verify.mjs',
  'tools/verify-run.mjs',
  'tools/checks',
  'tools/kpi/lib.mjs',
  'tools/kpi/k1.mjs',
  'tools/kpi/k2.mjs',
  'tools/accept/run.mjs',
  '.dependency-cruiser.cjs',
  'biome.json',
  'turbo.json',
  '.github',
  'CLAUDE.md',
  'docs/REQUIREMENTS.md',
  'docs/OPEN_QUESTIONS.md',
  'docs/plan',
  'docs/design',
];
const SKIPPED = /\b(?:it|test|describe)\s*\.\s*(?:only|skip|todo|fails|skipIf|runIf)\b|\bxit\s*\(|\bxdescribe\s*\(/g;
const skips = (text) => (text.match(SKIPPED) ?? []).length;
/** The text of a file at the plan commit, or '' when it did not exist there. */
function atBase(base, file) {
  const r = spawnSync('git', ['show', `${base}:${file}`], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : '';
}

if (cmd === 'scope') {
  const base = trackBase();
  const numstat = lines(
    git('diff', '--numstat', base, '--', 'docs', ':(exclude)docs/acceptance'),
  );
  for (const row of numstat) {
    const [, removed, file] = row.split('\t');
    if (removed !== '0') bad.push(`${file}: ${removed} line(s) from before the track changed or removed (add lines only)`);
  }
  for (const file of changedSince(base, ['packages/db/migrations', 'packages/db/online'])) {
    if (!ALLOWED_MIGRATIONS.has(file)) bad.push(`${file}: only 1110_fleet_health.sql and 1205_fleet_staff_permissions.sql may be added`);
  }
  for (const file of changedSince(base, NO_UI)) {
    bad.push(`${file}: no screen, block part or browser test is added or changed in this track (builder rule 16)`);
  }
  for (const file of changedSince(base, GUARDED)) {
    bad.push(`${file}: a guarded file of the build is changed`);
  }
  for (const file of changedSince(base, ['packages', 'apps', 'tools'])) {
    if (!/\.test\.tsx?$/.test(file) || !existsSync(join(root, file))) continue;
    if (skips(read(file)) > skips(atBase(base, file))) {
      bad.push(`${file}: a skipped, focused or expected-to-fail test was added`);
    }
  }
  done('t11d scope');
} else if (cmd === 'decision') {
  const [id] = rest;
  if (!id) bad.push('usage: decision <step id>');
  else if (!read('docs/DECISIONS.md').split('\n').some((l) => l.startsWith(`- ${id}:`))) {
    bad.push(`docs/DECISIONS.md has no line starting "- ${id}:"`);
  }
  done(`t11d decision ${id ?? ''}`);
} else if (cmd === 'report') {
  const [id, ...labels] = rest;
  const file = `autobuild/reports/${id}.md`;
  if (!existsSync(join(root, file))) bad.push(`${file} is missing`);
  else {
    const text = read(file).split('\n');
    for (const label of labels) {
      if (!text.some((l) => l.startsWith(label))) bad.push(`${file} has no line starting "${label}"`);
    }
  }
  done(`t11d report ${id ?? ''}`);
} else if (cmd === 'kept') {
  const [id, ...paths] = rest;
  const commit = lines(git('log', '-1', '--format=%H', `--grep=^${id}: `))[0];
  if (!commit) bad.push(`no commit of step ${id}`);
  else {
    const changed = lines(git('diff', '--name-only', commit, '--', ...paths));
    for (const file of changed) bad.push(`${file}: changed after step ${id} (${commit.slice(0, 8)}) left it`);
  }
  done(`t11d kept ${id ?? ''}`);
} else if (cmd === 'files') {
  for (const p of rest) if (!existsSync(join(root, p))) bad.push(`${p} is missing`);
  done('t11d files');
} else if (cmd === 'words') {
  const [file, ...words] = rest;
  if (!file || !existsSync(join(root, file))) bad.push(`${file} is missing`);
  else {
    const text = read(file);
    for (const w of words) if (!text.includes(w)) bad.push(`${file} does not mention ${w}`);
  }
  done(`t11d words ${file ?? ''}`);
} else if (cmd === 'durations') {
  const base = trackBase();
  const REPORT = '.tmp/verify/vitest.json';
  const FILE_MAX_MS = 20_000;
  const TOTAL_MAX_MS = 90_000;
  const added = changedSince(base, ['packages', 'apps', 'tools']).filter(
    (f) => /\.test\.tsx?$/.test(f) && !/\.slow\.test\./.test(f) && atBase(base, f) === '' && existsSync(join(root, f)),
  );
  let report = null;
  try {
    report = JSON.parse(read(REPORT));
  } catch {
    bad.push(`${REPORT} cannot be read: run pnpm verify first (the gate runs it before this check)`);
  }
  if (report) {
    const ms = new Map();
    for (const r of report.testResults ?? []) {
      const rel = String(r.name ?? '').startsWith(root) ? String(r.name).slice(root.length + 1) : String(r.name ?? '');
      ms.set(rel, Math.max(0, (r.endTime ?? 0) - (r.startTime ?? 0)));
    }
    let total = 0;
    for (const f of added) {
      if (!ms.has(f)) {
        bad.push(`${f}: not in ${REPORT} (did pnpm verify run it?)`);
        continue;
      }
      const t = ms.get(f);
      total += t;
      if (t > FILE_MAX_MS) bad.push(`${f}: ${(t / 1000).toFixed(1)} s, over ${FILE_MAX_MS / 1000} s`);
    }
    if (total > TOTAL_MAX_MS) bad.push(`the track's new test files take ${(total / 1000).toFixed(1)} s together, over ${TOTAL_MAX_MS / 1000} s`);
    console.log(`t11d durations: ${added.length} new test file(s), ${(total / 1000).toFixed(1)} s together`);
  }
  done('t11d durations');
} else if (cmd === 'accept') {
  const base = planCommit();
  const SUITES = ['verify', 'test:e2e', 'check:selftest', 'frozen:reviewed', 'e2e-gate:reviewed', 'kpi:k1', 'kpi:k2', 'kpi:k4', 'kpi:fleet', 'kpi:k3', 'kpi:k5', 'kpi:k6', 'kpi:k7'];
  const code = lines(git('log', '-1', '--format=%cI', 'HEAD', '--', 'apps', 'packages', 'templates', 'tools', 'e2e', 'package.json', 'pnpm-lock.yaml', '.env.e2e', '.env.example'))[0];
  const since = Date.parse(code ?? '');
  if (!Number.isFinite(since)) bad.push('no code commit found');
  let recorded = [];
  try {
    recorded = JSON.parse(read('docs/acceptance/suites.json'));
  } catch {
    bad.push('docs/acceptance/suites.json cannot be read');
  }
  for (const id of SUITES) {
    const e = Array.isArray(recorded) ? recorded.find((x) => x.id === id) : null;
    if (!e) bad.push(`${id}: not recorded`);
    else if (e.result !== 'pass' && !(id === 'kpi:k3' && e.result === 'missed')) bad.push(`${id}: recorded ${e.result}`);
    else if (!(Date.parse(e.at) > since)) bad.push(`${id}: recorded at ${e.at}, before the newest code commit (${code})`);
  }
  let k3 = null;
  try {
    k3 = JSON.parse(read('docs/acceptance/k3-vs-base.json'));
  } catch {
    bad.push('docs/acceptance/k3-vs-base.json cannot be read');
  }
  if (k3) {
    if (base === 'HEAD' || !String(k3.base?.commit ?? '').startsWith(base)) bad.push(`k3-vs-base.json compares with ${k3.base?.commit}, not the plan commit ${base}`);
    if (k3.verdict !== 'not worse') bad.push(`K3 against the plan commit: ${k3.verdict}`);
    if (!(Date.parse(k3.date) >= Date.parse(String(code).slice(0, 10)))) bad.push(`k3-vs-base.json is dated ${k3.date}, before the newest code commit`);
  }
  done('t11d accept');
} else if (cmd === 'kpi') {
  let kpi = {};
  try {
    kpi = JSON.parse(read('autobuild/kpi.json'));
  } catch {
    bad.push('autobuild/kpi.json cannot be read');
  }
  for (const id of rest) {
    const e = kpi[id];
    if (!e || typeof e.value !== 'number' || !Number.isFinite(e.value)) bad.push(`${id} has no reading`);
    else if (e.pass !== true) bad.push(`${id} does not pass (${e.value}, target ${e.target})`);
  }
  done(`t11d kpi ${rest.join(' ')}`);
} else {
  console.error('usage: node autobuild/steps/t11d-checks.mjs scope|decision|report|kept|files|words|kpi|durations|accept ...');
  process.exit(2);
}
