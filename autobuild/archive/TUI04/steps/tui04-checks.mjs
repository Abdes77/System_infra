#!/usr/bin/env node
// Checks of the gates of track TUI04 (autobuild/plan.json). Plain Node, no dependency. No builder edits it.
//
// Long runs (start them detached; the log holds a hash of every product file at the start and at the end):
//   run <step> verify|e2e-1|e2e-2  the full `pnpm verify`, or one half of the browser suite (only when S18 needs them).
//                                  Writes .tmp/<step>-<kind>.log, its last line is "exit <code> in <n> s".
//   wait <step> <kind>             waits at most four minutes for it and prints that last line, or "still running".
// Checks (exit 1 with the reason, or one line):
//   verified <step> [--plain]      that verify is of the code as it is now. Exit 0, or (never with --plain) red only in tests
//                                  that may be set aside: neither the test nor anything it imports was changed by the track,
//                                  it passes alone now, and it stands in autobuild/FINDINGS.md and in the step's report.
//                                  Or (order 1031) the report has "Verify: GitHub <sha>": that commit holds exactly the code as
//                                  it is now and every job of its pull request's run is green, verify and e2e among them.
//   github <sha>                   the same question for a commit, without a report.
//   tests <path>... -- <file>=<min>...  runs the paths; each named file exists and has at least <min> passed tests.
//   journeys <step> <max s> <spec>...   runs the browser specs, one worker; their wall time is at most <max>.
//   editor                         one formula input: TUI05's editor used, or the stand-in and nothing beside it.
//   keys                           the track adds no workflows.* key to a plan, seed, template or migration.
//   fresh <suite>...               the recorded readings are of the code as it is now and passed, or are said to be not met.
//   floor                          tools/accept/run.mjs --floor; test:e2e is left out only while it is said to be not met.
//   shell                          K6's first load: at most 4 kB over main's reading and under 350 kB.
//   shots                          every picture of SHOTS at both widths, small, all different.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, relative, resolve } from 'node:path';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, ...args] = process.argv.slice(2);
const at = (rel) => join(root, rel);
const read = (rel) => (existsSync(at(rel)) ? readFileSync(at(rel), 'utf8') : '');
const stop = (m) => {
  console.error(`tui04-checks ${cmd ?? ''}: ${m}`);
  process.exit(1);
};
const git = (a, input) => {
  const r = spawnSync('git', a, { cwd: root, encoding: 'utf8', input, maxBuffer: 512 << 20 });
  if (r.status !== 0) stop(`git ${a.slice(0, 3).join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const stepId = (id) => (/^TUI04S\d\d[a-z]?$/.test(id ?? '') ? id : stop('name the step, for example TUI04S05'));
const reportOf = (id) => `autobuild/reports/${id}.md`;

/** What a test run depends on. The acceptance records and the scripts of the pictures are left out. */
const PRODUCT = ['packages', 'apps', 'tools', 'templates', 'e2e', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml',
  'turbo.json', 'tsconfig.base.json', 'vitest.config.ts', 'playwright.config.ts', '.dependency-cruiser.cjs',
  ':(exclude)tools/accept/suites.json', ':(exclude)e2e/pictures'];
/** Fewer tests than this is no full run (main has more than 70,000). */
const MIN_TESTS = 60_000;

const SHOTS = [
  'workflows-list', 'workflows-empty', 'workflow-new', 'workflow-editor', 'workflow-tree-lanes', 'workflow-schedule',
  'workflow-rights', 'step-condition-error', 'step-create-record', 'step-email', 'step-approval', 'step-connected-system',
  'step-ai', 'publish-refused', 'button-runs-workflow', 'approvals-open', 'approvals-empty', 'approval', 'approval-reject',
  'approval-decided', 'settings-workflows', 'settings-workflows-addresses', 'address-secret-masked', 'runs', 'run-done',
  'run-failed',
];

// ---------- the code a run was made with

/** Path to content hash of every product file as it lies in the tree. */
function filesNow() {
  const names = git(['ls-files', '-z', '-co', '--exclude-standard', '--', ...PRODUCT]).split('\0');
  const here = [...new Set(names)].filter((f) => f && existsSync(at(f)) && statSync(at(f)).isFile()).sort();
  const ids = git(['hash-object', '--stdin-paths'], `${here.join('\n')}\n`).trimEnd().split('\n');
  return Object.fromEntries(here.map((f, i) => [f, ids[i]]));
}
const hashOf = (files) => createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 16);

const KINDS = { verify: ['pnpm', 'verify'], 'e2e-1': ['pnpm', 'test:e2e', '--shard=1/2'], 'e2e-2': ['pnpm', 'test:e2e', '--shard=2/2'] };

function run() {
  const [id, kind] = args;
  if (!KINDS[kind]) stop(`kinds: ${Object.keys(KINDS).join(', ')}`);
  mkdirSync(at('.tmp'), { recursive: true });
  const base = `.tmp/${stepId(id)}-${kind}`;
  for (const f of ['log', 'files.json', 'vitest.json']) rmSync(at(`${base}.${f}`), { force: true });
  spawnSync('pg_ctlcluster', ['16', 'main', 'start'], { stdio: 'ignore' });
  const before = filesNow();
  writeFileSync(at(`${base}.files.json`), JSON.stringify(before));
  writeFileSync(at(`${base}.log`), `tree ${hashOf(before)}\n`);
  const out = openSync(at(`${base}.log`), 'a');
  const t0 = Date.now();
  const [c, ...rest] = KINDS[kind];
  const r = spawnSync(c, rest, { cwd: root, stdio: ['ignore', out, out] });
  if (kind === 'verify' && existsSync(at('.tmp/verify/vitest.json'))) copyFileSync(at('.tmp/verify/vitest.json'), at(`${base}.vitest.json`));
  const last = `exit ${r.status ?? 1} in ${Math.round((Date.now() - t0) / 1000)} s`;
  appendFileSync(at(`${base}.log`), `\ntree ${hashOf(filesNow())}\n${last}\n`);
  return last;
}

const END = /^exit (\d+) in (\d+) s$/;
/** The finished log of a run, or null. */
function logOf(id, kind) {
  const file = `.tmp/${id}-${kind}.log`;
  const lines = read(file).replace(/\u001b\[[0-9;]*m/g, '').trimEnd().split('\n');
  const end = END.exec(lines.at(-1) ?? '');
  if (!end) return null;
  const [first, last] = [lines[0], lines.at(-2)].map((l) => /^tree ([0-9a-f]{16})$/.exec(l ?? '')?.[1]);
  return { file, first, last, code: Number(end[1]), seconds: Number(end[2]), text: lines.slice(1, -2).join('\n') };
}
function wait() {
  const [id, kind] = args;
  for (let i = 0; i < 16; i += 1) {
    const log = logOf(stepId(id), kind);
    if (log) return `${log.file}: exit ${log.code} in ${log.seconds} s`;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15_000);
  }
  return 'still running: call wait again';
}
/** The log, when the run is over and is of the code as it is now; stops otherwise. */
function current(id, kind) {
  const log = logOf(stepId(id), kind) ?? stop(`.tmp/${id}-${kind}.log is missing or not over: run it as section 6 of the spec says`);
  const now = filesNow();
  if (log.first !== log.last || log.last !== hashOf(now)) {
    const then = JSON.parse(read(`.tmp/${id}-${kind}.files.json`) || '{}');
    const other = [...new Set([...Object.keys(then), ...Object.keys(now)])].filter((f) => then[f] !== now[f]);
    stop(`the code changed during or after that run, run it again: ${other.slice(0, 8).join(', ') || 'and was changed back'}`);
  }
  return log;
}

// ---------- a red run

/** The product files the track changed, committed or not. */
function trackFiles() {
  const base = git(['merge-base', 'HEAD', 'origin/main']).trim();
  return new Set([
    ...git(['diff', '--name-only', '--no-renames', '-z', base, '--', ...PRODUCT]).split('\0'),
    ...git(['ls-files', '-o', '--exclude-standard', '-z', '--', ...PRODUCT]).split('\0'),
  ].filter(Boolean));
}
const exportsOf = new Map();
for (const dir of ['packages', 'apps']) {
  for (const name of readdirSync(at(dir))) {
    const text = read(`${dir}/${name}/package.json`);
    if (text) exportsOf.set(JSON.parse(text).name, { dir: `${dir}/${name}`, exports: JSON.parse(text).exports ?? {} });
  }
}
const onDisk = (rel) => ['', '.ts', '.tsx', '.mjs', '.js', '/index.ts', '/index.tsx'].map((e) => rel + e)
  .find((f) => existsSync(at(f)) && statSync(at(f)).isFile());
function resolved(from, spec) {
  if (spec.startsWith('.')) return onDisk(normalize(join(dirname(from), spec)));
  const pkg = exportsOf.get(spec.split('/').slice(0, 2).join('/'));
  if (!pkg) return undefined;
  const sub = `.${spec.split('/').slice(2).map((s) => `/${s}`).join('')}`;
  const target = pkg.exports[sub];
  return onDisk(join(pkg.dir, typeof target === 'string' ? target : join('src', sub)));
}
/** The first file changed by the track that `test` is or imports, at any depth; undefined for none. */
function reaches(test, changed) {
  const seen = new Set([test]);
  const queue = [test];
  while (queue.length) {
    const file = queue.shift();
    if (changed.has(file)) return file;
    if (!/\.(ts|tsx|mjs|js)$/.test(file)) continue;
    for (const m of read(file).matchAll(/(?:from\s*|import\s*\(\s*|import\s+|require\(\s*)['"]([^'"]+)['"]/g)) {
      const next = resolved(file, m[1]);
      if (next && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return undefined;
}
/** Stops unless every red of the run may be set aside; gives their files. */
function setAside(id, log) {
  const phases = [...log.text.matchAll(/^verify: FAILED at "([^"]+)"/gm)].map((m) => m[1]);
  if (phases.length !== 1 || phases[0] !== 'pnpm test') stop(`failed at ${phases.join(', ') || 'an unnamed phase'}: only a test can be set aside`);
  if (/verify: .+ stopped after/.test(log.text)) stop('a phase was stopped before its end: the run proves nothing, run it again');
  if (/Unhandled (Error|Rejection)/i.test(log.text)) stop('the run has an unhandled error');
  const report = JSON.parse(read(`.tmp/${id}-verify.vitest.json`) || stop('the run left no JSON report'));
  if (!(report.numTotalTests >= MIN_TESTS)) stop(`only ${report.numTotalTests} tests ran, at least ${MIN_TESTS} are a full run`);
  const changed = trackFiles();
  const red = report.testResults.filter((r) => r.status !== 'passed' || r.assertionResults.some((a) => a.status === 'failed'));
  if (!red.length) stop('exit 1 without a failed test');
  return red.map((r) => {
    const file = relative(root, r.name);
    if (!r.assertionResults.some((a) => a.status === 'failed')) stop(`${file} did not load: that is never set aside`);
    const why = reaches(file, changed);
    if (why) stop(`${file} is red and reaches ${why}, which this track changed: repair it`);
    for (const book of ['autobuild/FINDINGS.md', reportOf(id)]) {
      if (!read(book).split('\n').some((l) => l.includes(file) && (book !== 'autobuild/FINDINGS.md' || l.includes(id)))) {
        stop(`${book} has no line that names ${file}${book === reportOf(id) ? '' : ` and ${id}`}`);
      }
    }
    const alone = spawnSync('pnpm', ['test', file], { cwd: root, encoding: 'utf8', maxBuffer: 256 << 20 });
    if (alone.status !== 0) stop(`${file} is red alone too:\n${`${alone.stdout}${alone.stderr}`.slice(-3000)}`);
    return file;
  });
}
/** Stops unless `sha` holds the code as it is now and every job that ran on it is green. */
function onGithub(sha) {
  if (!/^[0-9a-f]{40}$/.test(sha ?? '')) stop('name the whole commit id');
  const theirs = Object.fromEntries(git(['ls-tree', '-r', '-z', sha, '--', ...PRODUCT.filter((p) => !p.startsWith(':('))]).split('\0')
    .filter(Boolean).map((l) => /^\d+ blob ([0-9a-f]+)\t(.+)$/s.exec(l)).filter(Boolean).map((m) => [m[2], m[1]])
    .filter(([f]) => f !== 'tools/accept/suites.json' && !f.startsWith('e2e/pictures/') && f !== 'e2e/pictures'));
  const now = filesNow();
  const other = [...new Set([...Object.keys(theirs), ...Object.keys(now)])].filter((f) => theirs[f] !== now[f]);
  if (other.length) stop(`${sha.slice(0, 10)} is not the code as it is now: ${other.slice(0, 8).join(', ')}`);
  const repo = /github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?$/.exec(git(['remote', 'get-url', 'origin']).trim())?.[1] ?? 'Abdes77/System_infra';
  const r = spawnSync('gh', ['api', `repos/${repo}/commits/${sha}/check-runs?per_page=100&filter=latest`], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status !== 0) stop(`GitHub gives no answer: ${`${r.stdout}${r.stderr}`.slice(-400)}`);
  const { total_count: total, check_runs: runs } = JSON.parse(r.stdout);
  if (total > runs.length) stop('more than one page of jobs');
  const mine = runs.filter((c) => c.app?.slug === 'github-actions');
  // `migrate` and `deploy` run on main only.
  const bad = mine.filter((c) => c.status !== 'completed' || !(c.conclusion === 'success' || (c.conclusion === 'skipped' && ['migrate', 'deploy'].includes(c.name))));
  if (bad.length) stop(`not green on ${sha.slice(0, 10)}: ${bad.map((c) => `${c.name} ${c.conclusion ?? c.status}`).join(', ')}`);
  const has = (name) => mine.some((c) => c.name === name && c.conclusion === 'success');
  const parts = mine.filter((c) => /^tests\b/.test(c.name)).length;
  for (const name of ['static', 'verify', 'e2e']) if (!has(name)) stop(`${sha.slice(0, 10)} has no green job ${name}`);
  if (parts < 8) stop(`only ${parts} parts of the tests ran`);
  return `GitHub: ${mine.filter((c) => c.conclusion === 'success').length} jobs green on ${sha.slice(0, 10)}, of the code as it is now`;
}
function verified() {
  const [id, plain] = args;
  const named = [`autobuild/reports/${stepId(id)}.review.md`, reportOf(id)]
    .flatMap((f) => [...read(f).matchAll(/^Verify: GitHub ([0-9a-f]{40})$/gm)].map((m) => m[1]));
  // The review's own line goes before the builder's.
  if (named.length) return onGithub(named[0]);
  const log = current(id, 'verify');
  const lines = read(reportOf(id)).split('\n').concat(read(`autobuild/reports/${id}.review.md`).split('\n')).map((l) => l.trim());
  if (log.code === 0) {
    if (!/^verify: ok in [\d.]+ s$/m.test(log.text)) stop(`${log.file} lacks verify's own "verify: ok in <n> s"`);
    if (!lines.includes('Verify: exit 0')) stop(`${reportOf(id)} has no line "Verify: exit 0"`);
    return `exit 0 in ${log.seconds} s, of the code as it is now`;
  }
  if (plain) stop(`exit ${log.code}: this step needs a plain exit 0`);
  const files = setAside(id, log);
  if (!lines.some((l) => l.startsWith('Verify: exit 1, set aside: ') && files.every((f) => l.includes(f)))) {
    stop(`no report has the line "Verify: exit 1, set aside: ${files.join(', ')}"`);
  }
  return `exit 1, set aside and green alone: ${files.join(', ')}`;
}

// ---------- tests

function tests() {
  const cut = args.indexOf('--');
  const wanted = args.slice(cut + 1).map((a) => /^(.+)=(\d+)$/.exec(a) ?? stop(`"${a}" is not <file>=<min>`));
  if (cut < 1 || !wanted.length) stop('usage: tests <path>... -- <file>=<min>...');
  for (const [, file] of wanted) if (!existsSync(at(file))) stop(`${file} is missing`);
  mkdirSync(at('.tmp'), { recursive: true });
  const out = `.tmp/tui04-tests-${process.pid}.json`;
  const r = spawnSync('pnpm', ['test', ...args.slice(0, cut), ...wanted.map((w) => w[1]), '--reporter=default', '--reporter=json', `--outputFile.json=${out}`], {
    cwd: root, encoding: 'utf8', maxBuffer: 512 << 20,
  });
  if (r.status !== 0) stop(`exit ${r.status}\n${`${r.stdout}${r.stderr}`.slice(-6000)}`);
  const results = new Map(JSON.parse(read(out)).testResults.map((t) => [relative(root, t.name), t.assertionResults]));
  rmSync(at(out), { force: true });
  return wanted.map(([, file, min]) => {
    const all = results.get(file) ?? stop(`${file} was not run`);
    if (all.some((a) => a.status !== 'passed')) stop(`${file} has a test that did not run`);
    if (all.length < Number(min)) stop(`${file} has ${all.length} tests, at least ${min} are expected`);
    return `${file} ${all.length}`;
  }).join(', ');
}

function journeys() {
  const [id, max, ...specs] = args;
  if (!/^Browser seconds: \d+(\.\d+)?\s*$/m.test(read(reportOf(stepId(id))))) stop('the report lacks the line "Browser seconds: <n>"');
  mkdirSync(at('.tmp'), { recursive: true });
  const out = at(`.tmp/${id}-journeys.json`);
  const r = spawnSync('pnpm', ['test:e2e', ...specs, '--reporter=list,json'], {
    cwd: root, encoding: 'utf8', maxBuffer: 256 << 20, env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: out },
  });
  if (r.status !== 0) stop(`${specs.join(', ')}: exit ${r.status}\n${`${r.stdout}${r.stderr}`.slice(-4000)}`);
  if (/whsec_[A-Za-z0-9_-]{8}/.test(`${r.stdout}${r.stderr}`)) stop('the output of the run holds a secret of an address');
  const { suites, stats, config } = JSON.parse(readFileSync(out, 'utf8'));
  const all = (s) => [...(s.specs ?? []), ...(s.suites ?? []).flatMap(all)];
  const runs = suites.flatMap(all).flatMap((s) => s.tests).flatMap((t) => t.results);
  if (!runs.length || stats.skipped || stats.flaky || config.workers !== 1) stop('not a full run with one worker');
  const from = Math.min(...runs.map((x) => Date.parse(x.startTime)));
  const wall = (Math.max(...runs.map((x) => Date.parse(x.startTime) + x.duration)) - from) / 1000;
  if (wall > Number(max)) stop(`${wall.toFixed(1)} s, at most ${max}: shorten the journey, raise nothing`);
  return `${runs.length} tests in ${wall.toFixed(1)} s of ${max}`;
}

// ---------- the rest

const LAZY = 'packages/builder/src/formulas/LazyFormulaEditor.tsx';
const INPUT = 'packages/builder/src/workflow-editor/inputs/FormulaInput.tsx';
function editor() {
  const input = read(INPUT) || stop(`${INPUT} is missing`);
  const theirs = ['origin/main', 'origin/claude/final-build-tui05'];
  const show = (ref, f) => spawnSync('git', ['show', `${ref}:${f}`], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20 });
  const files = [...git(['ls-files', '-co', '--exclude-standard', '--', 'packages/ui/src/formula-editor']).split('\n'), LAZY]
    .filter((f) => f && existsSync(at(f)));
  if (!existsSync(at(LAZY))) {
    // The half that main may already hold (TUI05's S04) is no copy of ours.
    if (files.some((f) => show('origin/main', f).status !== 0)) stop(`${files[0]} stands without ${LAZY}: take both or neither`);
    if (!/^QU04\.4: not met/m.test(read(reportOf('TUI04S18'))) && existsSync(at(reportOf('TUI04S18')))) {
      stop('the editor of TUI05 is not used: the report of TUI04S18 needs the line "QU04.4: not met, ..."');
    }
    return 'TUI05 has not landed: the stand-in draws the formula, QU04.4 is not met';
  }
  if (!input.includes('LazyFormulaEditor') || /\bTextarea\b/.test(input)) stop(`${INPUT} must draw ${LAZY} and no Textarea of its own`);
  const main = files.every((f) => show('origin/main', f).status === 0);
  if (!main) {
    for (const f of files) {
      const history = spawnSync('git', ['log', '--format=%H', theirs[1], '--', f], { cwd: root, encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
      if (![...theirs, ...history].some((ref) => show(ref, f).stdout === read(f))) stop(`${f} is no version of TUI05's file`);
    }
  }
  return main ? "TUI05's editor of main is used" : `${files.length} files, identical to TUI05's branch`;
}

function keys() {
  const base = git(['merge-base', 'HEAD', 'origin/main']).trim();
  const diff = git(['diff', '--unified=0', base, '--', 'tools/seed', 'templates', 'packages/db', 'packages/config/src/features.ts']);
  const added = diff.split('\n').filter((l) => /^\+(?!\+\+)/.test(l) && /['"`]workflows\.(core|schedule|incoming|approvals|connectors|ai)\b/.test(l));
  if (added.length) stop(`a workflows.* key was added:\n${added.join('\n')}`);
  return 'no workflows.* key in a plan, seed, template or migration';
}

const REPORT = reportOf('TUI04S18');
/** Whether the report says plainly that the browser suite went over its limit, with both halves green. */
function overTime(e) {
  if (e.id !== 'test:e2e' || !e.timedOut || !(e.counts?.failed === undefined || e.counts.failed === 0)) return false;
  if (!/^Not met: test:e2e .*2,400 s/m.test(read(REPORT))) return false;
  return ['e2e-1', 'e2e-2'].every((k) => current('TUI04S18', k).code === 0);
}
function fresh() {
  const dirty = git(['status', '--porcelain', '--', ...PRODUCT]).trim();
  if (dirty) stop(`code changed and is not in a reading:\n${dirty}`);
  const last = Number(git(['log', '-1', '--format=%ct', '--', ...PRODUCT]).trim()) * 1000;
  const entries = JSON.parse(read('docs/acceptance/suites.json'));
  return args.map((id) => {
    const e = entries.find((x) => x.id === id) ?? stop(`${id} has no reading`);
    if (!(Date.parse(e.at) > last)) stop(`${id} was read at ${e.at}, before the last change of code`);
    if (e.result === 'pass') return `${id} ${e.seconds} s`;
    if (overTime(e)) return `${id} NOT MET: over its 2,400 s, both halves green`;
    const k1 = JSON.parse(read('autobuild/kpi.json')).K1;
    if (id === 'kpi:k1' && e.timedOut && k1?.value === 0 && k1.pass === true && /^K1: over 240 s, 0 leaks/m.test(read(REPORT))) {
      return `${id} over its time, 0 leaks`;
    }
    return stop(`${id}: ${e.result}`);
  }).join(', ');
}
function floor() {
  const r = spawnSync('node', ['tools/accept/run.mjs', '--floor'], { cwd: root, encoding: 'utf8' });
  if (r.status === 0) return 'the floors hold';
  const e = JSON.parse(read('docs/acceptance/suites.json')).find((x) => x.id === 'test:e2e');
  const lines = `${r.stdout}${r.stderr}`.split('\n').filter((l) => /test:\w+/.test(l));
  if (lines.length && lines.every((l) => l.includes('test:e2e')) && overTime(e)) return 'test:e2e NOT MET (said in the report), the others hold';
  return stop(`${r.stdout}${r.stderr}`);
}

function shell() {
  const now = JSON.parse(read('autobuild/kpi.json')).K6.value.shellKb;
  const main = JSON.parse(git(['show', 'origin/main:autobuild/kpi.json'])).K6.value.shellKb;
  if (!(now < 350) || !(now <= main + 4)) stop(`first load ${now} kB; main ${main} kB, at most 4 kB more and under 350`);
  return `first load ${now} kB, main ${main} kB`;
}

function shots() {
  const dir = 'autobuild/reports/TUI04-screens';
  if (!existsSync(at(dir))) stop(`${dir} is missing`);
  const files = readdirSync(at(dir)).filter((f) => f.endsWith('.jpg'));
  const missing = SHOTS.flatMap((n) => [`${n}-desktop.jpg`, `${n}-phone.jpg`]).filter((f) => !files.includes(f));
  if (missing.length) stop(`missing: ${missing.join(', ')}`);
  let sum = 0;
  const seen = new Map();
  for (const f of files) {
    const bytes = readFileSync(at(`${dir}/${f}`));
    if (bytes.length < 3000 || bytes.length > 200_000) stop(`${f}: ${bytes.length} bytes, expected 3,000 to 200,000`);
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (seen.has(hash)) stop(`${f} is the same picture as ${seen.get(hash)}`);
    seen.set(hash, f);
    sum += bytes.length;
  }
  if (sum > 6_000_000) stop('the pictures are over 6 MB together');
  return `${files.length} pictures, ${Math.round(sum / 1000)} kB`;
}

const commands = { run, wait, verified, github: () => onGithub(args[0]), tests, journeys, editor, keys, fresh, floor, shell, shots };
if (!Object.hasOwn(commands, cmd ?? '')) stop(`usage: ${Object.keys(commands).join(' | ')}`);
console.log(`tui04-checks ${cmd}: ${commands[cmd]()}`);
