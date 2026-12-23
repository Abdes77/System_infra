// Checks of track TS7C, written by the planning agent after autobuild/steps/ts6b-checks.mjs of track
// TS6B. Builders never edit files under autobuild/ (autobuild/RULES.md, builder rule 11), so these
// checks are fixed for the whole run. Each subcommand exits 1 with one line per problem, or 0 with
// one short line.
//
//   node autobuild/steps/ts7c-checks.mjs early            step TS7CS01 touched its own files only
//   node autobuild/steps/ts7c-checks.mjs ready early      tracks TS6A and TS7A are merged here
//   node autobuild/steps/ts7c-checks.mjs ready main       those and main with TS9A and TS10A are merged here
//   node autobuild/steps/ts7c-checks.mjs ready all        those and TS6B are merged here
//   node autobuild/steps/ts7c-checks.mjs merge <name>     the review of a merge judged every file it must
//   node autobuild/steps/ts7c-checks.mjs briefs           the corrected copies of TS7CS02b are valid
//   node autobuild/steps/ts7c-checks.mjs static           typecheck, lint and check, side by side
//   node autobuild/steps/ts7c-checks.mjs report <step>    the report line of a full `pnpm verify`
//   node autobuild/steps/ts7c-checks.mjs tests <file>[:<min>] | <folder> ...
//                                                         they exist, ran, passed, skipped nothing
//   node autobuild/steps/ts7c-checks.mjs ci               the job migrate and the hourly generated migrations
//   node autobuild/steps/ts7c-checks.mjs frozen [<step>]  tools/checks/frozen.mjs --reviewed, full history;
//                                                         with a step whose review is not written yet, without it
//   node autobuild/steps/ts7c-checks.mjs findings <step> [relook]  every finding of the (second) review is answered
//   node autobuild/steps/ts7c-checks.mjs relook           repairs of the isolation path were looked at again
//   node autobuild/steps/ts7c-checks.mjs fullrun <step>   the record of the builder's full pnpm verify
//   node autobuild/steps/ts7c-checks.mjs suites           the acceptance suites, their records, the caps
//   node autobuild/steps/ts7c-checks.mjs docs             the added lines of Q31.37
//
// `tests` runs with ERP_SLOW_TESTS=1, so that a named *.slow.test.ts file really runs.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, ...rest] = process.argv.slice(2);
const at = (file) => join(root, file);
const text = (file) => (existsSync(at(file)) ? readFileSync(at(file), 'utf8') : null);
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
/** The changed and the new files of the working tree. */
const pending = () => [
  ...git('diff', '--name-only', 'HEAD').split('\n'),
  ...git('ls-files', '--others', '--exclude-standard').split('\n'),
].filter(Boolean);
const isCode = (f) => !f.startsWith('autobuild/') && !f.startsWith('docs/');
/** The time of the last commit that changed anything outside autobuild/: a commit of state.json voids no record. */
const lastChange = () => Number(git('log', '-1', '--format=%ct', '--', '.', ':!autobuild')) * 1000;

/**
 * The tree this track's own work is compared with: the last merge on this branch (main, or a track it
 * needs, whose head comes in before it is in main), else the point where the branch left main.
 */
const lastMerge = () =>
  git('log', '--first-parent', '--merges', '-1', '--format=%H', `${git('merge-base', 'origin/main', 'HEAD').trim()}..HEAD`).trim() ||
  git('merge-base', 'origin/main', 'HEAD').trim();

function finish(bad, ok) {
  if (bad.length > 0) {
    for (const line of bad) console.error(`ts7c ${cmd}: ${line}`);
    process.exit(1);
  }
  console.log(`ts7c ${cmd}: ok, ${ok}`);
}

// ---------- the needs ----------

/** What the three needs bring. TS6B's names come from its briefs: see ORCHESTRATOR_NOTES.md, stop 2. */
const NEEDS = {
  TS6A: [
    'autobuild/archive/TS6A',
    'packages/db/src/registry.ts',
    'packages/db/src/seal.ts',
    'packages/db/migrations/platform/3000_database_registry.sql',
    'packages/db/migrations/tenant/3001_hosting.sql',
    'tools/db/databases.mjs',
  ],
  TS6B: [
    'autobuild/archive/TS6B',
    'packages/db/migrations/platform/3010_database_versions.sql',
    'packages/db/src/migrate-targets.ts',
    'packages/db/src/versions.ts',
    'packages/db/src/create.ts',
    'packages/db/src/registry-write.ts',
    'packages/db/src/hosts/roles.ts',
    'packages/db/src/hosts/neon.ts',
    'tools/db/create.mjs',
    'tools/db/versions.mjs',
    'tools/neon-mock/server.mjs',
  ],
  TS7A: [
    'autobuild/archive/TS7A',
    'packages/db/migrations/platform/3100_standby.sql',
    'packages/db/migrations/tenant/3101_standby.sql',
    'tools/standby/config.mjs',
    'tools/standby/migrate.mjs',
    'tools/standby/switch.mjs',
    'tools/standby/targets.json',
    'tools/rehearse/standby.mjs',
  ],
  TS9A: ['autobuild/archive/TS9A', 'packages/db/src/reporting.ts', 'tools/db/reporting.mjs'],
  TS10A: [
    'autobuild/archive/TS10A',
    'packages/db/src/generated/apply.ts',
    'packages/db/src/generated/replay.ts',
    '.github/workflows/generated-migrations.yml',
  ],
};

/**
 * The moments of the track: its first steps build on TS6A and TS7A; TS7CS09c and TS7CS09b on main of
 * 23 December 2026 too (TS9A's reporting copy, TS10A's generated tables); the rest on TS6B as well.
 */
const MOMENTS = {
  early: ['TS6A', 'TS7A'],
  main: ['TS6A', 'TS7A', 'TS9A', 'TS10A'],
  all: ['TS6A', 'TS7A', 'TS9A', 'TS10A', 'TS6B'],
};

function ready(moment) {
  if (!Object.hasOwn(MOMENTS, moment ?? '')) {
    console.error('usage: node autobuild/steps/ts7c-checks.mjs ready early | main | all');
    process.exit(2);
  }
  const bad = [];
  for (const track of MOMENTS[moment]) {
    const missing = NEEDS[track].filter((f) => !existsSync(at(f)));
    if (missing.length > 0) {
      bad.push(
        `track ${track} is not merged into this branch (missing: ${missing.join(', ')}); do not build this step`,
      );
    }
  }
  finish(bad, `tracks ${MOMENTS[moment].join(', ')} are in this branch`);
}

/** The files the review of a merge gives a verdict on, besides whatever it finds itself. */
const MERGED = {
  'TS7C-merge-1': [
    'packages/server/src/middleware/rpc.ts',
    'packages/server/src/app.ts',
    'packages/server/src/index.ts',
    'packages/server-admin/src/app.ts',
    'packages/server/src/portal/app.ts',
    'packages/server/src/portal/rpc.ts',
    'packages/server/src/portal/signin.ts',
    'packages/api-contract/src/errors.ts',
    'packages/api-contract/openapi/v1.json',
    'packages/api-contract/test/contract.test.ts',
    'packages/db/src/tenant-db.ts',
    'packages/db/src/platform-api.ts',
    'packages/db/src/migrate.ts',
    'packages/db/src/index.ts',
    'packages/db/src/testing.ts',
    'packages/db/src/dated-parts.ts',
    'packages/db/test/write-path/exports.test.ts',
    'tools/checks/ci-workflow.mjs',
    '.github/workflows/ci.yml',
    'docs/contracts/tenancy.md',
    'tools/accept/suites.json',
    'package.json',
  ],
  'TS7C-merge-2': [
    'packages/db/src/migrate.ts',
    'packages/db/src/schema/platform.ts',
    'packages/db/src/index.ts',
    'packages/db/src/tenant-db.ts',
    'packages/db/test/write-path/exports.test.ts',
    'tools/checks/ci-workflow.mjs',
    '.github/workflows/ci.yml',
    'tools/standby/migrate.mjs',
    'docs/contracts/tenancy.md',
    'tools/accept/suites.json',
    'package.json',
  ],
};

function merge(name) {
  if (!Object.hasOwn(MERGED, name ?? '')) {
    console.error(`usage: node autobuild/steps/ts7c-checks.mjs merge ${Object.keys(MERGED).join(' | ')}`);
    process.exit(2);
  }
  const file = `autobuild/reports/${name}.md`;
  const body = text(file);
  if (body === null) finish([`${file} is missing: the merge has no independent review`], '');
  const bad = [];
  for (const head of ['Merges reviewed:', 'Files:', 'Findings:', 'Not checked:']) {
    if (!new RegExp(`^#*\\s*${head}`, 'm').test(body)) bad.push(`${file} has no part "${head}"`);
  }
  const escaped = (f) => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const f of MERGED[name]) {
    if (!new RegExp(`^[-*] \`?${escaped(f)}\`?: (right|repaired)\\b`, 'm').test(body)) bad.push(`${file} has no line "- ${f}: right" or "- ${f}: repaired: ..."`);
  }
  const found = body.split('\n').filter((l) => /^[-*]?\s*M\d+ \|/.test(l));
  for (const line of found) {
    const cells = line.split('|').map((x) => x.trim());
    if (!/^(critical|high|medium|low)$/i.test(cells[1] ?? '')) bad.push(`${file}: ${cells[0]} has no severity`);
    else if (/^(critical|high)$/i.test(cells[1]) && !/^repaired in \S+/.test(cells.at(-1))) bad.push(`${file}: ${cells[0]} is ${cells[1]} and not repaired`);
  }
  if (found.length === 0 && !/Findings:\s*\n*\s*none\b/i.test(body)) bad.push(`${file} has neither a finding nor "none" under "Findings:"`);
  finish(bad, `${MERGED[name].length} merged files judged, ${found.length} finding(s)`);
}

/** The files of step TS7CS01; nothing of the three needs may be touched before the merge. */
const EARLY = [
  /^packages\/db\/migrations\/platform\/3105_database_standbys\.sql$/,
  /^packages\/db\/test\/platform\/database-standbys\.test\.ts$/,
  /^docs\/(DECISIONS|KPI_LOG)\.md$/,
  /^autobuild\//,
];

function early() {
  const base = git('merge-base', 'origin/main', 'HEAD').trim();
  const changed = [
    ...git('diff', '--name-only', base).split('\n'),
    ...git('ls-files', '--others', '--exclude-standard').split('\n'),
  ].filter(Boolean);
  const bad = changed
    .filter((f) => !EARLY.some((r) => r.test(f)))
    .map((f) => `${f} was changed; TS7CS01 owns its migration and its test only`);
  finish(bad, `${changed.length} changed file(s), none outside TS7CS01`);
}

// ---------- the corrected briefs of TS7CS02b ----------

const COPIES = 'autobuild/reports/TS7CS02b-briefs';
/** The step that corrects the briefs; those after it are looked at. */
const JOIN = 'TS7CS02b';

/** The part of a brief under `## <head>`. */
const part = (body, head) => (body.split(new RegExp(`^## ${head}\\b.*$`, 'm'))[1] ?? '').split(/^## /m)[0];
/** `a/{b,c}.ts` as `a/b.ts` and `a/c.ts`. */
function expand(word) {
  const m = /^(.*?)\{([^{}]*)\}(.*)$/.exec(word);
  return m ? m[2].split(',').flatMap((x) => expand(m[1] + x.trim() + m[3])) : [word];
}
/** Every path from the repository's root that a text names, `*` cut to the folder before it. */
function pathsOf(body) {
  const found = body.match(/(?<![\w/.-])(?:packages|tools|docs|apps|e2e|autobuild|\.github)\/(?:\{[^{}\n]*\}|[\w./*-])+/g) ?? [];
  return [...new Set(found.flatMap(expand).map((f) => f.replace(/\*.*$/, '').replace(/[^/]*$/, (last) => (f.includes('*') ? '' : last)).replace(/[.\/]+$/, '')))];
}

/**
 * Every path a later step stands on (its "Read", its test files, its `protect` list) exists now, or an
 * earlier or the same step of this track owns it. Every script its checks run is in package.json.
 */
function unknownPaths(dir, plan) {
  const bad = [];
  const owned = [];
  const scripts = JSON.parse(text('package.json')).scripts;
  const join2 = plan.steps.findIndex((s) => s.id === JOIN);
  for (const [i, step] of plan.steps.entries()) {
    const body = readFileSync(join(dir, `autobuild/steps/${step.id}.md`), 'utf8');
    owned.push(...pathsOf(part(body, 'Owns')).filter((f) => !existsSync(at(f))));
    if (i <= join2) continue;
    const commands = step.checks.map((c) => (typeof c === 'string' ? c : c.cmd));
    const wanted = {
      Read: pathsOf(part(body, 'Read')),
      checks: commands.flatMap((c) => pathsOf(c.replaceAll(/:\d+/g, ''))),
      protect: step.protect ?? [],
    };
    for (const [where, list] of Object.entries(wanted)) {
      for (const f of list) {
        // What a step of this run or its orchestrator writes: reports, and the folder that holds them.
        if (/^autobuild\/reports(\/|$)/.test(f)) continue;
        const known = existsSync(at(f)) || existsSync(join(dir, f)) || owned.some((o) => o === f || f.startsWith(`${o}/`) || o.startsWith(`${f}/`));
        if (!known) bad.push(`${step.id}, ${where}: ${f} does not exist, and no earlier step of this track makes it`);
      }
    }
    for (const c of commands) {
      for (const [, name] of c.matchAll(/\bpnpm ([a-z][\w:-]*)/g)) {
        if (!scripts[name] && !['install', 'exec'].includes(name)) bad.push(`${step.id}, checks: package.json has no script ${name}`);
      }
    }
  }
  return bad;
}

function briefs() {
  const bad = [];
  const plan = JSON.parse(text('autobuild/plan.json'));
  const later = plan.steps.map((s) => s.id).slice(plan.steps.findIndex((s) => s.id === JOIN) + 1);
  const own = text(`autobuild/reports/${JOIN}.md`) ?? '';
  for (const head of ['Compared:', 'Plan changes needed:', 'Open:']) {
    if (!new RegExp(`^#*\\s*${head}`, 'm').test(own)) bad.push(`the report has no part "${head}"`);
  }
  for (const id of [...later, 'ts7c-checks.mjs']) {
    if (!new RegExp(`^- ${id}: (corrected|no change)\\b`, 'm').test(own)) {
      bad.push(`the report has no line "- ${id}: corrected: ..." or "- ${id}: no change"`);
    }
  }
  let done = '';
  const dir = mkdtempSync(join(tmpdir(), 'ts7c-briefs-'));
  try {
    mkdirSync(join(dir, 'autobuild'));
    for (const f of ['ab.mjs', 'plan.json']) cpSync(at(`autobuild/${f}`), join(dir, 'autobuild', f));
    cpSync(at('autobuild/steps'), join(dir, 'autobuild/steps'), { recursive: true });
    const copies = existsSync(at(COPIES)) ? readdirSync(at(COPIES)) : [];
    for (const f of copies) {
      if (f === 'plan.json') cpSync(at(`${COPIES}/${f}`), join(dir, 'autobuild', f));
      else if (existsSync(at(`autobuild/steps/${f}`))) {
        cpSync(at(`${COPIES}/${f}`), join(dir, 'autobuild/steps', f));
      } else bad.push(`${COPIES}/${f} is the copy of no file in autobuild/steps`);
    }
    const parses = spawnSync('node', ['--check', join(dir, 'autobuild/steps/ts7c-checks.mjs')], { encoding: 'utf8' });
    if (parses.status !== 0) bad.push(`the copy of ts7c-checks.mjs does not parse: ${parses.stderr}`);
    const run = spawnSync('node', ['autobuild/ab.mjs', 'validate'], { cwd: dir, encoding: 'utf8' });
    if (run.status !== 0) bad.push(`the plan with the copies is not valid: ${run.stdout}${run.stderr}`);
    const now = JSON.parse(readFileSync(join(dir, 'autobuild/plan.json'), 'utf8'));
    for (const key of ['requirements', 'kpis', 'models']) {
      if (JSON.stringify(now[key]) !== JSON.stringify(plan[key])) bad.push(`the copy of plan.json changes "${key}"`);
    }
    for (const step of plan.steps) {
      const copy = now.steps.find((s) => s.id === step.id);
      if (!copy) bad.push(`the copy of plan.json leaves out ${step.id}`);
      else if (JSON.stringify([copy.model, copy.effort, copy.review, copy.covers]) !== JSON.stringify([step.model, step.effort, step.review, step.covers])) {
        bad.push(`the copy of plan.json changes the model, the review or the requirements of ${step.id}`);
      }
    }
    bad.push(...unknownPaths(dir, now));
    done = `${copies.length} corrected copies, the plan with them is valid, every path is known`;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  finish(bad, done);
}

// ---------- the gate of every build step ----------

/** The three phases of the gate at once: 100 s instead of 166 s on the 4 processors of this machine. */
async function statics() {
  const one = (phase) =>
    new Promise((done) => {
      const started = Date.now();
      const child = spawn('node', ['tools/verify.mjs', '--only', phase], { cwd: root });
      let out = '';
      for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { out += d; });
      child.on('error', (e) => done({ phase, code: 1, out: String(e), s: 0 }));
      child.on('close', (code) => done({ phase, code, out, s: Math.round((Date.now() - started) / 1000) }));
    });
  const runs = await Promise.all(['typecheck', 'lint', 'check'].map(one));
  const bad = runs
    .filter((r) => r.code !== 0)
    .map((r) => `${r.phase} exited ${r.code}:\n${r.out.split('\n').slice(-60).join('\n')}`);
  finish(bad, runs.map((r) => `${r.phase} ${r.s} s`).join(', '));
}

/** The files a step changed so far: from the parent of its build commit (or HEAD) to the working tree. */
function changedBy(step) {
  const range = `${git('merge-base', 'origin/main', 'HEAD').trim()}..HEAD`;
  const built = git('log', '--reverse', '--format=%H', '-E', `--grep=^${step}: `, range).split('\n')[0];
  const from = built ? `${built}^` : 'HEAD';
  return [
    ...git('diff', '--name-only', from).split('\n'),
    ...git('ls-files', '--others', '--exclude-standard').split('\n'),
  ].filter(Boolean);
}

/** Whether every changed line of a code file is a comment or empty. */
function commentsOnly(file) {
  if (git('ls-files', '--others', '--exclude-standard', '--', file).trim()) return false;
  const lines = git('diff', '-U0', 'HEAD', '--', file).split('\n').filter((l) => /^[+-](?![+-]{2} )/.test(l));
  return lines.every((l) => /^[+-]\s*(\/\/|\/\*|\*|--|#|$)/.test(l));
}

function report(step) {
  const bad = [];
  const line = /^Verify: exit 0\b/m;
  const own = text(`autobuild/reports/${step}.md`);
  const code = changedBy(step).filter(isCode);
  if (own === null) bad.push(`autobuild/reports/${step}.md is missing`);
  else if (/^Verify: not needed, no code changed\b/m.test(own)) {
    if (code.length > 0) bad.push(`autobuild/reports/${step}.md says that no code changed, but these did: ${code.slice(0, 5).join(', ')}`);
  } else if (!line.test(own)) bad.push(`autobuild/reports/${step}.md has no line that starts "Verify: exit 0" from one full pnpm verify run to its end`);
  const review = text(`autobuild/reports/${step}.review.md`);
  if (review !== null) {
    // The build is committed when the review starts, so what is pending is the reviewer's.
    const edited = pending().filter(isCode);
    const real = edited.filter((f) => !commentsOnly(f));
    const first = review.split('\n').find((l) => l.trim()) ?? '';
    const none = /^#*\s*No changes needed\./i.test(first);
    const texts = /^Verify: only texts changed\b/m.test(review);
    if (!line.test(review)) {
      if (!none && !texts) bad.push(`autobuild/reports/${step}.review.md neither starts with "No changes needed." nor has a line that starts "Verify: exit 0" (or "Verify: only texts changed")`);
      else if (real.length > 0) bad.push(`the reviewer changed code (${real.slice(0, 5).join(', ')}): autobuild/reports/${step}.review.md needs the line "Verify: exit 0" of a full run`);
      else if (none && edited.length > 0) bad.push(`autobuild/reports/${step}.review.md says that nothing changed, but these did: ${edited.slice(0, 5).join(', ')}`);
    }
  }
  finish(bad, `${step} is proven by a full pnpm verify, or changed no code`);
}

function tests(specs) {
  const bad = [];
  const wanted = specs.map((s) => {
    const [file, min] = s.split(':');
    return { file, min: Number(min ?? 1) };
  });
  if (wanted.length === 0) bad.push('no test file was named');
  for (const { file } of wanted) if (!existsSync(at(file))) bad.push(`${file} does not exist`);
  if (bad.length > 0) finish(bad, '');
  mkdirSync(at('.tmp'), { recursive: true });
  const out = `.tmp/ts7c-tests-${process.pid}.json`;
  const env = { ...process.env, ERP_SLOW_TESTS: '1' };
  // Nothing is created at a real host, whatever the environment holds.
  for (const name of ['NEON_API_KEY', 'ERP_LIVE', 'VERCEL_TOKEN']) delete env[name];
  const run = spawnSync(
    'pnpm',
    ['exec', 'vitest', 'run', ...wanted.map((w) => w.file), '--reporter=default', '--reporter=json', `--outputFile.json=${out}`],
    { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, env },
  );
  const json = text(out);
  rmSync(at(out), { force: true });
  if (json === null) finish([`vitest wrote no report (exit ${run.status}): ${String(run.stderr).split('\n').slice(-5).join(' / ')}`], '');
  if (run.status !== 0) bad.push(`vitest exited ${run.status}`);
  const results = JSON.parse(json).testResults ?? [];
  let passed = 0;
  const folders = wanted.filter((w) => !/\.test\.tsx?$/.test(w.file)).map((w) => w.file);
  for (const folder of folders) {
    const inside = results.filter((r) => String(r.name).includes(`/${folder}/`));
    if (inside.length === 0) bad.push(`no test file of ${folder} ran`);
    for (const r of inside) {
      const name = String(r.name).replace(`${root}/`, '');
      const cases = r.assertionResults ?? [];
      if (r.status !== 'passed') bad.push(`${name} did not pass`);
      if (cases.length === 0) bad.push(`${name} has no test`);
      for (const c of cases) if (c.status !== 'passed') bad.push(`${name}: ${c.status}: ${c.fullName}`);
      passed += cases.filter((c) => c.status === 'passed').length;
    }
  }
  for (const { file, min } of wanted.filter((w) => !folders.includes(w.file))) {
    const mine = results.find((r) => String(r.name).endsWith(`/${file}`));
    if (!mine) {
      bad.push(`${file} did not run`);
      continue;
    }
    const cases = mine.assertionResults ?? [];
    const good = cases.filter((c) => c.status === 'passed').length;
    if (!folders.some((f) => file.startsWith(`${f}/`))) passed += good;
    if (mine.status !== 'passed') bad.push(`${file} did not pass`);
    for (const c of cases) if (c.status !== 'passed') bad.push(`${file}: ${c.status}: ${c.fullName}`);
    if (good < min) bad.push(`${file}: ${good} passed, at least ${min} expected`);
  }
  finish(bad, `${passed} test(s) of ${results.length} file(s) passed, none skipped`);
}

function ci() {
  const bad = [];
  const flow = text('.github/workflows/ci.yml') ?? '';
  const job = /\n {2}migrate:\n([\s\S]*?)(?=\n {2}[a-z0-9_-]+:\n|$)/.exec(flow)?.[1] ?? '';
  const all = job.search(/run: pnpm db:migrate --all\s*$/m);
  const gate = job.search(/run: pnpm db:versions --gate\s*$/m);
  if (all < 0) bad.push('job migrate does not run "pnpm db:migrate --all"');
  if (gate < 0) bad.push('job migrate does not run "pnpm db:versions --gate"');
  if (/run: pnpm standby:migrate/.test(job)) bad.push('job migrate still runs "pnpm standby:migrate" (the interim)');
  if (all >= 0 && gate >= 0 && gate < all) bad.push('job migrate runs the gate before the migration');
  for (const s of ['STANDBY_URLS', 'STANDBY_REPLICATOR_URLS', 'STANDBY_SOURCE_URLS', 'DATABASE_SECRET_KEYS']) {
    if (!job.includes(`${s}: \${{ secrets.${s} }}`)) bad.push(`job migrate has no ${s} from the secrets`);
  }
  // The hourly workflow makes tables: it must see the standbys too, in the step that runs the phase only.
  const hourly = text('.github/workflows/generated-migrations.yml') ?? '';
  const lines = hourly.split('\n').filter((l) => !l.trim().startsWith('#'));
  const phaseAt = lines.findIndex((l) => /^ {6}- name: Run the generated migrations\s*$/.test(l));
  const phase = phaseAt < 0 ? '' : lines.slice(phaseAt).join('\n');
  const before = lines.slice(0, Math.max(phaseAt, 0)).join('\n');
  if (!/run: pnpm db:migrate --generated\s*$/m.test(phase)) bad.push('generated-migrations.yml: the step "Run the generated migrations" does not run "pnpm db:migrate --generated"');
  for (const s of ['STANDBY_URLS', 'STANDBY_REPLICATOR_URLS', 'STANDBY_SOURCE_URLS', 'DATABASE_SECRET_KEYS']) {
    if (!phase.includes(`${s}: \${{ secrets.${s} }}`)) bad.push(`generated-migrations.yml: the step that runs the phase has no ${s} from the secrets`);
    if (before.includes(s)) bad.push(`generated-migrations.yml names ${s} outside the step that runs the phase`);
  }
  const folder = 'tools/checks/fixtures/ci-workflow';
  const known = git('ls-tree', '--name-only', lastMerge(), `${folder}/`).split('\n').filter((f) => f.includes('/generated-'));
  for (const f of [...known, ...['generated-without-standby-secret', 'generated-without-secret-keys', 'generated-standby-secret-in-gate', 'generated-standby-secret-outside'].map((n) => `${folder}/${n}`)]) {
    if (!existsSync(at(`${f}/expect.txt`))) bad.push(`${f} is missing: each rule on the hourly workflow keeps its fixture`);
  }
  const run = spawnSync('node', ['tools/checks/ci-workflow.mjs'], { cwd: root, encoding: 'utf8' });
  if (run.status !== 0) bad.push(`ci-workflow.mjs: ${run.stdout}${run.stderr}`);
  finish(bad, 'the release migrates every standby and every database, then waits for the gate; the hourly workflow sees the standbys');
}

function frozen(step) {
  if (git('rev-parse', '--is-shallow-repository').trim() === 'true') git('fetch', '--unshallow', '-q', 'origin');
  // `next` deletes a step's review when it issues one, so a missing file means: the build is judged.
  const reviewed = !step || text(`autobuild/reports/${step}.review.md`) !== null;
  const run = spawnSync('node', ['tools/checks/frozen.mjs', ...(reviewed ? ['--reviewed'] : [])], { cwd: root, encoding: 'utf8' });
  finish(run.status === 0 ? [] : [`${run.stdout}${run.stderr}`.trim() || `frozen.mjs exited ${run.status}`], reviewed ? 'every frozen contract file is recorded and reviewed' : 'every frozen contract file is recorded');
}

// ---------- the security review ----------

const SECURITY = 'autobuild/reports/TS7C-security-review.md';
const RELOOK = 'autobuild/reports/TS7C-security-relook.md';
const REVIEWED = [
  'packages/db/migrations/platform/3105_database_standbys.sql',
  'packages/db/src/seal.ts',
  'packages/db/src/standby-registry.ts',
  'packages/db/src/registry-write.ts',
  'packages/db/src/tenant-db.ts',
  'packages/db/src/reporting.ts',
  'packages/db/src/hosts/roles.ts',
  'tools/standby/registry.mjs',
  'tools/standby/switch.mjs',
];

/** The model line of a review; on another model than Fable the owed reading stands in FABLE_OWED.md. */
function modelProblems(file, body) {
  const model = /^\W*Model:\W*(.+)$/m.exec(body)?.[1];
  if (!model) return [`${file} has no line "Model:"`];
  if (/fable/i.test(model)) return [];
  const owed = (text('autobuild/FABLE_OWED.md') ?? '').split('\n').some((l) => /\bTS7C\b/.test(l) && /review/i.test(l));
  return owed ? [] : [`${file} was not written on Fable (${model.trim().slice(0, 60)}), and autobuild/FABLE_OWED.md has no line for the review of TS7C`];
}

function findings(step, which) {
  const bad = [];
  const second = which === 'relook';
  const file = second ? RELOOK : SECURITY;
  const letter = second ? 'G' : 'F';
  const review = text(file);
  if (review === null) finish([`${file} is missing: the orchestrator starts that review before this step (autobuild/steps/ORCHESTRATOR_NOTES.md, stops 4 and 5)`], '');
  const own = text(`autobuild/reports/${step}.md`);
  if (own === null) finish([`autobuild/reports/${step}.md is missing`], '');
  for (const head of second ? ['Findings:'] : ['Read:', 'Findings:', 'Answers:', 'Not checked:']) {
    if (!new RegExp(`^#*\\s*${head}`, 'm').test(review)) bad.push(`${file} has no part "${head}"`);
  }
  if (!second) for (const f of REVIEWED) if (!review.includes(f)) bad.push(`${file} does not say that ${f} was read`);
  bad.push(...modelProblems(file, review));
  const found = [...review.matchAll(new RegExp(`^[-*]?\\s*(${letter}\\d+) \\| *(critical|high|medium|low)\\b`, 'gim'))].map((m) => ({ id: m[1], severity: m[2].toLowerCase() }));
  const named = new Set([...review.matchAll(new RegExp(`^[-*]?\\s*(${letter}\\d+) \\|`, 'gm'))].map((m) => m[1]));
  if (named.size !== found.length) bad.push(`${file}: a finding has no severity, or an id stands twice`);
  if (found.length === 0 && !/Findings:\s*\n*\s*none\b/i.test(review)) bad.push(`${file} has neither a finding nor "none" under "Findings:"`);
  for (const { id, severity } of found) {
    const answer = new RegExp(`^[-*]?\\s*${id}: (repaired|wrong|left)\\b`, 'm').exec(own)?.[1];
    if (!answer) bad.push(`autobuild/reports/${step}.md does not answer ${id}`);
    else if (answer === 'left' && ['critical', 'high'].includes(severity)) bad.push(`${id} is ${severity} and may not be left`);
  }
  finish(bad, `${found.length} finding(s), each answered`);
}

/** Every change of the isolation path since the last independent look has had one. */
function relook() {
  const core = [...REVIEWED, 'tools/standby/swap.mjs', 'tools/standby/cleanup.mjs', 'packages/db/src/registry.ts', 'packages/db/src/create-standby.ts', 'packages/db/migrations/platform'];
  const headOf = (body) => /Head reviewed:\W*([0-9a-f]{7,40})/.exec(body ?? '')?.[1];
  const first = text(SECURITY);
  if (first === null) finish([`${SECURITY} is missing`], '');
  const second = text(RELOOK);
  const from = headOf(second) ?? headOf(first);
  if (!from) finish([`neither review has a line "Head reviewed: <commit>"`], '');
  const bad = second === null ? [] : modelProblems(RELOOK, second);
  const changed = git('diff', '--name-only', from, 'HEAD', '--', ...core).split('\n').filter(Boolean);
  if (changed.length > 0) bad.push(`changed since the last independent look (${from}, now ${git('rev-parse', 'HEAD').trim()}): ${changed.join(', ')}; see autobuild/steps/ORCHESTRATOR_NOTES.md, stop 5`);
  finish(bad, `no file of the isolation path changed since ${from.slice(0, 9)}`);
}

// ---------- acceptance ----------

const RECORD = '.tmp/verify/vitest.json';
const KEPT = '.tmp/ts7c/vitest.json';

/** The record of the full pnpm verify the builder ran, newer than the last commit; kept for a retry. */
function fullrun(step) {
  const bad = [];
  const since = lastChange();
  const read = (file) => {
    const body = text(file);
    const run = body === null ? null : JSON.parse(body);
    return run && run.startTime >= since ? { body, run } : null;
  };
  // Any --only command empties .tmp/verify, so a passed record is copied beside it.
  const hit = read(RECORD) ?? read(KEPT);
  if (!hit) finish([`${RECORD} is missing or older than the last change of code: run the full pnpm verify again, as the last verify command`], '');
  const { run } = hit;
  for (const f of run.testResults) if (f.status !== 'passed') bad.push(`failed in the full run: ${String(f.name).replace(`${root}/`, '')}`);
  if (run.testResults.length < 1300) bad.push(`only ${run.testResults.length} test files ran; main has over 1,300`);
  if (!/^Verify: exit 0\b/m.test(text(`autobuild/reports/${step}.md`) ?? '')) bad.push(`autobuild/reports/${step}.md has no line that starts "Verify: exit 0"`);
  if (bad.length === 0) {
    mkdirSync(at('.tmp/ts7c'), { recursive: true });
    writeFileSync(at(KEPT), hit.body);
  }
  finish(bad, `${run.testResults.length} test files passed in the full run`);
}

function suites() {
  const bad = [];
  const list = JSON.parse(text('tools/accept/suites.json')).suites;
  const entries = JSON.parse(text('docs/acceptance/suites.json') ?? '[]');
  const since = lastChange();
  const base = lastMerge();
  for (const old of JSON.parse(git('show', `${base}:tools/accept/suites.json`)).suites) {
    const now = list.find((s) => s.id === old.id);
    if (!now) {
      bad.push(`suite ${old.id}, there before this step, is gone`);
      continue;
    }
    for (const key of ['command', 'minPassed', 'extras']) {
      if (JSON.stringify(now[key]) !== JSON.stringify(old[key])) bad.push(`suite ${old.id}: "${key}" differs from before`);
    }
    if (now.timeout < old.timeout) {
      const entry = entries.find((e) => e.id === old.id);
      if (entry?.result !== 'pass' || Date.parse(entry.at) < since) bad.push(`suite ${old.id}: its timeout was lowered without a passing run in this step`);
      else if (now.timeout < entry.seconds * 1.5) bad.push(`suite ${old.id}: its timeout ${now.timeout} s is under 1.5 times the measured ${entry.seconds} s`);
    }
  }
  const log = text('docs/KPI_LOG.md') ?? '';
  for (const id of ['KSB1', 'KSB2', 'KSB3', 'KSB4', 'KSB5', 'KSB6', 'K1', 'K2', 'K4']) {
    const row = log.split('\n').some((l) => {
      const c = l.split('|').map((x) => x.trim());
      return /^TS7CS13[a-z]?$/.test(c[2] ?? '') && c[3] === id;
    });
    if (!row) bad.push(`docs/KPI_LOG.md has no row ${id} of step TS7CS13`);
  }
  const want = {
    'standby-registry': [
      'packages/db/test/platform/database-standbys.test.ts',
      'packages/db/test/registry/fenced.slow.test.ts',
      'packages/db/test/migrate/standby-order.slow.test.ts',
      'packages/db/test/migrate/standby-lost.slow.test.ts',
      'packages/db/test/migrate/standby-versions.slow.test.ts',
      'packages/db/test/migrate/standby-generated.slow.test.ts',
      'packages/db/test/registry/reporting-switched.slow.test.ts',
      'packages/db/test/hosts/standby-roles.slow.test.ts',
      'packages/db/test/hosts/standby-hosts.slow.test.ts',
      'packages/db/test/hosts/standby.slow.test.ts',
    ],
  };
  for (const [id, parts] of Object.entries(want)) {
    const suite = list.find((s) => s.id === id);
    if (!suite) {
      bad.push(`tools/accept/suites.json has no suite "${id}"`);
      continue;
    }
    // Without the variable vitest leaves every *.slow.test.ts file out and still exits 0.
    if (!suite.command.startsWith('ERP_SLOW_TESTS=1 pnpm test ')) bad.push(`suite ${id}: its command must start with "ERP_SLOW_TESTS=1 pnpm test"`);
    const words = suite.command.split(/\s+/);
    for (const p of parts) if (!words.includes(p)) bad.push(`suite ${id} does not run ${p}`);
    for (const p of words.slice(3)) if (!existsSync(at(p))) bad.push(`suite ${id}: ${p} does not exist, and vitest would leave it out without a word`);
  }
  const rehearsal = list.find((s) => s.id === 'rehearse:standby-registry');
  if (rehearsal?.command !== 'pnpm rehearse:standby --registry --gate') bad.push('tools/accept/suites.json has no suite "rehearse:standby-registry" that runs "pnpm rehearse:standby --registry --gate"');
  for (const id of ['standby', 'rehearse:standby', 'standby-registry', 'rehearse:standby-registry', 'migrate-all', 'hosts', 'kpi:k1', 'kpi:k2', 'kpi:k4', 'frozen:reviewed', 'e2e-gate:reviewed', 'test:e2e']) {
    const entry = entries.find((e) => e.id === id);
    const suite = list.find((s) => s.id === id);
    if (entry?.result !== 'pass') bad.push(`docs/acceptance/suites.json has no "pass" for ${id}`);
    else if (Date.parse(entry.at) < since) bad.push(`${id} was last run before the last change of code`);
    else if (/standby/.test(id) && suite && suite.timeout < entry.seconds * 1.5) bad.push(`suite ${id}: its timeout ${suite.timeout} s is under 1.5 times the measured ${entry.seconds} s`);
  }
  for (const id of ['kpi:k3', 'kpi:k5', 'kpi:k6', 'kpi:k7']) {
    const entry = entries.find((e) => e.id === id);
    if (!entry || Date.parse(entry.at) < since) bad.push(`${id} was not run in this step`);
  }
  const core = list.filter((s) => !s.extras).reduce((n, s) => n + s.timeout, 0);
  const all = list.reduce((n, s) => n + s.timeout, 0);
  if (core > 12600) bad.push(`the core suites add up to ${core} s, over 12,600`);
  if (all > 16200) bad.push(`all suites add up to ${all} s, over 16,200`);
  finish(bad, `every suite of the step is recorded as passed; ${core} s core, ${all} s with the extras`);
}

// ---------- documents ----------

function docs() {
  const want = {
    'docs/ARCHITECTURE.md': ['platform.database_standbys', 'platform.standby_credentials', 'erp-standby-credential:v1', 'tools/standby/registry.mjs', '--with-standby'],
    'docs/HOWTO.md': ['## Create a database with its standby', '--with-standby', '--allow-restart', 'pnpm standby:init --registry'],
    'docs/RUNBOOK.md': ['pnpm standby:switch --region', 'pnpm standby:watch --registry', 'SWITCH_WORKER_', 'SWITCH_CLIENT_FILES_S3_BUCKET', 'pnpm db:migrate --all', '--retire', '--no-workers', 'BACKUP_DATABASES', 'SWITCH_CLIENT_DISPATCH_TENANT_DATABASE_URL', 'SWITCH_ADMIN_DISPATCH_TENANT_DATABASE_URL', 'SWITCH_CLIENT_REPORTING_TENANT_DATABASE_URL', 'estart the watcher'],
    'docs/HUMAN_TODO.md': ['9.TS7C-', 'SWITCH_ADMIN_FILES_S3_BUCKET', '--with-standby --standby-region', 'second place for the job worker'],
    'docs/THREAT_MODEL.md': ['TS7C', 'platform.standby_credentials'],
    'docs/BUILD_REPORT.md': ['TS7C', 'KSB6'],
    '.env.example': ['--registry'],
  };
  const bad = [];
  for (const [file, parts] of Object.entries(want)) {
    const body = text(file) ?? '';
    for (const p of parts) if (!body.includes(p)) bad.push(`${file} does not say "${p}"`);
  }
  // Lines of main that became wrong with this track; TS7CS14 corrects these and no other in place.
  const outdated = {
    'docs/RUNBOOK.md': [
      /^\s*- The reporting copy: unset `REPORTING_TENANT_DATABASE_URL`/,
      /^\s*A refusal for the role, user, database name or cluster is kept until the process restarts/,
      /^\s*correcting the server under the same URL, restart or redeploy\./,
      /standby:switch --planned --driver vercel/,
    ],
    'docs/HUMAN_TODO.md': [/standby:switch --planned( --dry-run)? --driver vercel/],
  };
  for (const [file, wrong] of Object.entries(outdated)) {
    for (const l of (text(file) ?? '').split('\n')) {
      if (wrong.some((w) => w.test(l))) bad.push(`${file} still gives advice that is wrong now: ${l.trim().slice(0, 90)}`);
    }
  }
  // Every other line of main or of a track that was merged must still be there; this track's own lines may be corrected.
  const from = lastMerge();
  const sources = [
    git('merge-base', 'origin/main', 'HEAD').trim(),
    ...git('log', '--first-parent', '--merges', '--format=%P', `${git('merge-base', 'origin/main', 'HEAD').trim()}..HEAD`).split('\n').filter(Boolean).flatMap((l) => l.split(' ').slice(1)),
  ];
  const fileAt = (ref, file) => {
    const r = spawnSync('git', ['show', `${ref}:${file}`], { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    return r.status === 0 ? r.stdout.split('\n') : [];
  };
  for (const file of ['docs/ARCHITECTURE.md', 'docs/HOWTO.md', 'docs/RUNBOOK.md', 'docs/THREAT_MODEL.md', 'docs/HUMAN_TODO.md', 'docs/DECISIONS.md']) {
    const theirs = new Set(sources.flatMap((ref) => fileAt(ref, file)).filter((l) => l.trim()));
    const removed = git('diff', '-U0', from, '--', file).split('\n').filter((l) => /^-(?!-- )/.test(l)).map((l) => l.slice(1)).filter((l) => theirs.has(l) && !(outdated[file] ?? []).some((w) => w.test(l)));
    if (removed.length > 0) bad.push(`${file} lost or changed ${removed.length} line(s) of main or another track; this track only adds lines (first: ${removed[0].slice(0, 80)})`);
  }
  finish(bad, 'the lines of Q31.37 are there, no other line was changed');
}

const commands = {
  early,
  ready: () => ready(rest[0]),
  merge: () => merge(rest[0]),
  briefs,
  static: statics,
  report: () => report(rest[0]),
  tests: () => tests(rest),
  ci,
  frozen: () => frozen(rest[0]),
  findings: () => findings(rest[0], rest[1]),
  relook,
  fullrun: () => fullrun(rest[0]),
  suites,
  docs,
};
if (!Object.hasOwn(commands, cmd ?? '')) {
  console.error(`usage: node autobuild/steps/ts7c-checks.mjs ${Object.keys(commands).join(' | ')}`);
  process.exit(2);
}
await commands[cmd]();
