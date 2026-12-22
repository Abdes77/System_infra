// Checks of track T11E (rollouts in waves and change sets), written by the planning agent
// (adapted from autobuild/archive/T11D/steps/t11d-checks.mjs).
// Builders do not edit files under autobuild/ (autobuild/RULES.md, builder rule 11), so these
// checks are fixed for the whole run. Each subcommand exits 1 with one line per problem, or 0
// with one short line. "Since the plan" means against the first commit
// `autobuild: plan for erp-final-T11E`, including uncommitted and untracked files.
//
//   node autobuild/steps/t11e-checks.mjs scope            docs lines only added (docs/acceptance, which
//                                                         the tools rewrite, aside); migration 1115
//                                                         only; no screen, browser test or
//                                                         guarded tool changed; no skipped test
//   node autobuild/steps/t11e-checks.mjs decision <id>    docs/DECISIONS.md has a line "- <id>:"
//   node autobuild/steps/t11e-checks.mjs report <id> <label>...
//                                                         autobuild/reports/<id>.md has each label
//                                                         at the start of a line
//   node autobuild/steps/t11e-checks.mjs kept <id>[,<id>...] <path>...
//                                                         the paths are as the newest commit of
//                                                         those steps left them (main merged since
//                                                         that commit does not count)
//   node autobuild/steps/t11e-checks.mjs files <path>...  each path exists
//   node autobuild/steps/t11e-checks.mjs words <file> <word>...
//                                                         the file holds each word (fixed text)
//   node autobuild/steps/t11e-checks.mjs durations        runs the track's new non-slow test files
//                                                         and times them: together under 45 s of
//                                                         wall time, each alone under 20 s of its
//                                                         own (less a baseline run)
//   node autobuild/steps/t11e-checks.mjs accept           the acceptance suites are recorded "pass"
//                                                         in docs/acceptance/suites.json after the
//                                                         newest code commit, and K3 is "not worse"
//                                                         than the plan commit (T11ES07)
//   node autobuild/steps/t11e-checks.mjs kpi <id>...      autobuild/kpi.json: each id has a number
//                                                         and passes (tools/kpi/validate.mjs knows
//                                                         only K1 to K8)
//   node autobuild/steps/t11e-checks.mjs suites           tools/accept/suites.json: no suite dropped,
//                                                         no minPassed changed, no timeout raised,
//                                                         caps kept, kpi:rollout listed (T11ES05b)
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
  const first = lines(git('log', '--reverse', '--format=%H', '--grep=^autobuild: plan for erp-final-T11E'))[0];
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
  return withMain(plan);
}

/**
 * `commit` with the `main` this branch has merged since it laid into it: a tree written by `git
 * merge-tree` (a conflicting hunk keeps the commit's side), or `commit` itself when no newer `main`
 * was merged after it. Comparing against this tree counts only the track's own changes, so a
 * mid-run merge of `main` never looks like a change the track made.
 */
function withMain(commit) {
  const ref = spawnSync('git', ['rev-parse', '--verify', '-q', 'origin/main'], { cwd: root, encoding: 'utf8' });
  if (ref.status !== 0) return commit;
  const mb = spawnSync('git', ['merge-base', 'HEAD', 'origin/main'], { cwd: root, encoding: 'utf8' });
  const main = (mb.stdout || '').trim();
  if (mb.status !== 0 || !main) return commit;
  const inCommit = spawnSync('git', ['merge-base', '--is-ancestor', main, commit], { cwd: root });
  if (inCommit.status === 0) return commit;
  const tree = lines(git('merge-tree', '--write-tree', '-X', 'ours', commit, main))[0];
  return tree || commit;
}

/** Every path changed since the plan, committed or not, plus the untracked ones. */
function changedSince(base, paths) {
  const tracked = lines(git('diff', '--name-only', base, '--', ...paths));
  const untracked = lines(git('ls-files', '-o', '--exclude-standard', '--', ...paths));
  return [...new Set([...tracked, ...untracked])].sort();
}

const ALLOWED_MIGRATIONS = new Set([
  'packages/db/migrations/platform/1115_rollouts.sql',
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
    if (!ALLOWED_MIGRATIONS.has(file)) bad.push(`${file}: only 1115_rollouts.sql may be added`);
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
  done('t11e scope');
} else if (cmd === 'decision') {
  const [id] = rest;
  if (!id) bad.push('usage: decision <step id>');
  else if (!read('docs/DECISIONS.md').split('\n').some((l) => l.startsWith(`- ${id}:`))) {
    bad.push(`docs/DECISIONS.md has no line starting "- ${id}:"`);
  }
  done(`t11e decision ${id ?? ''}`);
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
  done(`t11e report ${id ?? ''}`);
} else if (cmd === 'kept') {
  // `kept <id>[,<id>...] <path>...`: the newest commit of any of the named steps (a step that was
  // blocked has none, so name the earlier ones after it), with `main` merged since, against the
  // working tree.
  const [ids, ...paths] = rest;
  const greps = String(ids ?? '').split(',').filter(Boolean).map((id) => `--grep=^${id}: `);
  const commit = greps.length ? lines(git('log', '-1', '--format=%H', ...greps))[0] : undefined;
  if (!commit) bad.push(`no commit of step ${ids}`);
  else {
    const base = withMain(commit);
    const changed = lines(git('diff', '--name-only', base, '--', ...paths));
    const untracked = lines(git('ls-files', '-o', '--exclude-standard', '--', ...paths)).filter(
      (f) => paths.some((p) => f === p),
    );
    for (const file of [...new Set([...changed, ...untracked])]) {
      bad.push(`${file}: changed after step ${ids} (${commit.slice(0, 8)}) left it`);
    }
  }
  done(`t11e kept ${ids ?? ''}`);
} else if (cmd === 'files') {
  for (const p of rest) if (!existsSync(join(root, p))) bad.push(`${p} is missing`);
  done('t11e files');
} else if (cmd === 'words') {
  const [file, ...words] = rest;
  if (!file || !existsSync(join(root, file))) bad.push(`${file} is missing`);
  else {
    const text = read(file);
    for (const w of words) if (!text.includes(w)) bad.push(`${file} does not mention ${w}`);
  }
  done(`t11e words ${file ?? ''}`);
} else if (cmd === 'durations') {
  // Runs the track's new non-slow test files for real and times them with the wall clock (vitest's
  // per-file times leave out imports and hooks): all of them together in one `pnpm test` within
  // TOTAL_WALL_MAX_MS, then each alone, whose own cost (its wall time minus that of a baseline run
  // of one small existing file) stays within FILE_MAX_MS. A failing run is a problem too.
  const base = trackBase();
  const FILE_MAX_MS = 20_000;
  const TOTAL_WALL_MAX_MS = 45_000;
  const BASELINE = 'packages/server-admin/test/fleet/rules.test.ts';
  const added = changedSince(base, ['packages', 'apps', 'tools']).filter(
    (f) => /\.test\.tsx?$/.test(f) && !/\.(slow|live)\.test\./.test(f) && atBase(base, f) === '' && existsSync(join(root, f)),
  );
  const run = (files) => {
    const t0 = Date.now();
    const r = spawnSync('pnpm', ['test', ...files], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      env: { ...process.env, FORCE_COLOR: '0' },
    });
    const tail = `${r.stdout || ''}${r.stderr || ''}`.trim().split('\n').slice(-12).join('\n    ');
    return { ms: Date.now() - t0, ok: r.status === 0, tail };
  };
  const s = (ms) => `${(ms / 1000).toFixed(1)} s`;
  if (added.length === 0) {
    console.log('t11e durations: no new non-slow test file');
  } else {
    const baseline = run([BASELINE]);
    if (!baseline.ok) bad.push(`the baseline run of ${BASELINE} failed:\n    ${baseline.tail}`);
    const all = run(added);
    if (!all.ok) bad.push(`pnpm test of the track's new files failed:\n    ${all.tail}`);
    if (all.ms > TOTAL_WALL_MAX_MS) bad.push(`the track's ${added.length} new test file(s) take ${s(all.ms)} of wall time together, over ${s(TOTAL_WALL_MAX_MS)}`);
    const rows = [];
    for (const f of added) {
      const one = run([f]);
      const own = Math.max(0, one.ms - baseline.ms);
      rows.push(`${f} ${s(own)}`);
      if (!one.ok) bad.push(`${f}: failed when run alone:\n    ${one.tail}`);
      if (own > FILE_MAX_MS) bad.push(`${f}: ${s(own)} of its own (wall ${s(one.ms)} less the baseline ${s(baseline.ms)}), over ${s(FILE_MAX_MS)}`);
    }
    console.log(`t11e durations: baseline ${s(baseline.ms)}; together ${s(all.ms)}; ${rows.join('; ')}`);
  }
  done('t11e durations');
} else if (cmd === 'accept') {
  const base = planCommit();
  const SUITES = ['verify', 'test:e2e', 'check:selftest', 'frozen:reviewed', 'e2e-gate:reviewed', 'kpi:k1', 'kpi:k2', 'kpi:k4', 'kpi:k7', 'kpi:rollout', 'kpi:k3', 'kpi:k5', 'kpi:k6', 'kpi:k7'];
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
  done('t11e accept');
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
  done(`t11e kpi ${rest.join(' ')}`);
} else if (cmd === 'suites') {
  // tools/accept/suites.json against the track's base: no suite dropped, no `minPassed` changed,
  // the caps of tools/accept/run.mjs kept, `kpi:rollout` listed for KF3 and step T11ES05b, and
  // every lowered timeout named in a "- T11ES05b:" line of docs/DECISIONS.md with its measured
  // wall time (autobuild/CHAIN.md, "Room in the acceptance time budget").
  const base = trackBase();
  let now = null;
  let before = null;
  try {
    now = JSON.parse(read('tools/accept/suites.json'));
  } catch {
    bad.push('tools/accept/suites.json cannot be read');
  }
  try {
    before = JSON.parse(atBase(base, 'tools/accept/suites.json') || 'null');
  } catch {
    bad.push('tools/accept/suites.json of the track base cannot be read');
  }
  if (now && before) {
    const byId = new Map(now.suites.map((x) => [x.id, x]));
    const decisions = read('docs/DECISIONS.md').split('\n').filter((l) => l.startsWith('- T11ES05b:')).join('\n');
    for (const old of before.suites) {
      const cur = byId.get(old.id);
      if (!cur) {
        bad.push(`${old.id}: suite dropped`);
        continue;
      }
      if (cur.minPassed !== old.minPassed) bad.push(`${old.id}: minPassed changed from ${old.minPassed} to ${cur.minPassed}`);
      if (cur.timeout > old.timeout) bad.push(`${old.id}: timeout raised from ${old.timeout} to ${cur.timeout}`);
      if (cur.timeout < old.timeout && !decisions.includes(old.id)) bad.push(`${old.id}: timeout lowered without a "- T11ES05b:" line naming it and its measured wall time`);
    }
    const kf3 = byId.get('kpi:rollout');
    if (!kf3) bad.push('kpi:rollout is not listed');
    else {
      if (kf3.kpi !== 'KF3') bad.push(`kpi:rollout names KPI ${kf3.kpi}, not KF3`);
      if (kf3.step !== 'T11ES05b') bad.push(`kpi:rollout names step ${kf3.step}, not T11ES05b`);
      if (!/kpi:rollout --gate/.test(kf3.command)) bad.push(`kpi:rollout runs "${kf3.command}", not pnpm kpi:rollout --gate`);
    }
    const sum = (extras) => now.suites.filter((x) => extras || !x.extras).reduce((t, x) => t + x.timeout, 0);
    if (sum(false) > 12600) bad.push(`core suites add up to ${sum(false)} s, over 12,600 s`);
    if (sum(true) > 16200) bad.push(`all suites add up to ${sum(true)} s, over 16,200 s`);
  }
  done('t11e suites');
} else {
  console.error('usage: node autobuild/steps/t11e-checks.mjs scope|decision|report|kept|files|words|kpi|durations|accept|suites ...');
  process.exit(2);
}
