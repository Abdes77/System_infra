// Gate checks of track TIMPL1. Run from anywhere: node autobuild/steps/timpl1-checks.mjs <check> ...
//   report <step> [line start ...]            the step's report is DONE and holds these lines
//   verify <step> [red test file ...]         the kept log and JSON of the full run: it is of this step, no
//                                             code changed after it began, only the named files failed
//   static                                    typecheck, lint and check side by side (they share no output)
//   cases <passed|failed> <file> <label ...>  runs one test file; `label#n` = at least n such titles
//   kept <step> <file ...>                    the cases as that step committed them were not thinned out
//   accepted <step>                           the acceptance run of `verify`, or its time-only case
//   docs                                      the documents of the acceptance step
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
process.chdir(root);
const TRACK_START = '305157db';
const MIN_FILES = 1200;
const bad = [];
const [check, ...args] = process.argv.slice(2);
const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
const git = (...a) => spawnSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout ?? '';
const short = (name) => name.replace(`${root}/`, '');

function report(step, ...starts) {
  const lines = read(`autobuild/reports/${step}.md`).split('\n');
  if (lines[0] !== 'STATUS: DONE') bad.push(`autobuild/reports/${step}.md does not start with "STATUS: DONE"`);
  for (const start of starts) {
    if (!lines.some((l) => l.startsWith(start) && l.trim().length > start.length)) {
      bad.push(`autobuild/reports/${step}.md has no line that starts with "${start}" and says something`);
    }
  }
}

/** The second of the last commit that is not of this step: the evidence must be newer. */
const stepBegan = (step) =>
  Number(git('log', '-1', '--format=%ct', '--invert-grep', `--grep=^${step}: `)) * 1000;

const KEPT = '.tmp/timpl1';
const lastLine = (file) => read(file).trimEnd().split('\n').at(-1);

/** Files that differ from the last commit, outside `autobuild/` and `docs/`: the code of this phase. */
const changedCode = () =>
  [git('diff', '--name-only', 'HEAD'), git('ls-files', '--others', '--exclude-standard')]
    .join('\n').split('\n').filter((f) => f && !/^(?:autobuild|docs)\//.test(f));
/** When a file changed; a deleted one counts by the nearest folder that is left. */
function changedAt(file) {
  let at = file;
  while (!existsSync(at)) at = dirname(at);
  return statSync(at).mtimeMs;
}

function fullRun(step, logFile, red = []) {
  const file = `${KEPT}/${step}-verify.json`;
  if (!existsSync(file)) return bad.push(`${file} is missing: copy .tmp/verify/vitest.json there right after the full pnpm verify`);
  let run;
  try {
    run = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return bad.push(`${file} is no JSON`);
  }
  if (!(run.startTime > stepBegan(step))) bad.push(`${file} is older than this step`);
  for (const f of changedCode()) {
    if (changedAt(f) > run.startTime) bad.push(`${f} changed after the full run began: run the full verify again`);
  }
  if (!existsSync(logFile)) bad.push(`${logFile} is missing: the log of the full run`);
  else {
    const end = lastLine(logFile);
    if (!/^exit \d+$/.test(end)) bad.push(`${logFile} does not end with "exit <n>": the run did not end`);
    else if ((end === 'exit 0') !== (red.length === 0)) bad.push(`${logFile} ends with "${end}"`);
    if (statSync(logFile).mtimeMs < run.startTime) bad.push(`${logFile} is older than ${file}`);
  }
  const failed = run.testResults.filter((f) => f.status !== 'passed').map((f) => short(f.name));
  for (const f of failed) if (!red.includes(f)) bad.push(`failed in the full run: ${f}`);
  for (const f of red) if (!failed.includes(f)) bad.push(`must still fail in the full run, and does not: ${f}`);
  if (run.testResults.length < MIN_FILES) bad.push(`only ${run.testResults.length} test files ran`);
  const want = red.length > 0 ? 'Verify: red only in the attack cases' : 'Verify: exit 0';
  if (!read(`autobuild/reports/${step}.md`).split('\n').includes(want)) bad.push(`autobuild/reports/${step}.md lacks the line "${want}"`);
}
const verify = (step, ...red) => fullRun(step, `${KEPT}/${step}.log`, red);

/** The three phases of tools/verify.mjs beside the tests, with its commands; ensure runs first. */
async function staticChecks() {
  const ensure = spawnSync('node', ['tools/db/ensure.mjs'], { encoding: 'utf8' });
  if (ensure.status !== 0) return bad.push(`node tools/db/ensure.mjs: ${ensure.stdout}${ensure.stderr}`);
  const one = (name) => new Promise((resolve) => {
    const began = Date.now();
    const child = spawn('pnpm', [name], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('error', (e) => resolve(bad.push(`pnpm ${name}: ${e.message}`)));
    child.on('close', (code) => {
      if (code === 0) console.log(`pnpm ${name} ok in ${Math.round((Date.now() - began) / 1000)} s`);
      else bad.push(`pnpm ${name} exit ${code}:\n${out.slice(-6000)}`);
      resolve();
    });
  });
  await Promise.all(['typecheck', 'lint', 'check'].map(one));
}

function cases(status, file, ...labels) {
  mkdirSync(KEPT, { recursive: true });
  const out = `${KEPT}/cases-${process.pid}.json`;
  const ran = spawnSync('pnpm', ['exec', 'vitest', 'run', file, '--reporter=json', `--outputFile=${out}`], { stdio: 'ignore' });
  if (!existsSync(out)) return bad.push(`${file} did not run`);
  const run = JSON.parse(readFileSync(out, 'utf8'));
  rmSync(out);
  // A hook, an unhandled error or a file that does not load fails outside every case.
  if (status === 'passed') {
    if (ran.status !== 0) bad.push(`${file}: vitest exit ${ran.status}`);
    for (const f of run.testResults) if (f.status !== 'passed') bad.push(`${short(f.name)} is ${f.status} ${f.message ?? ''}`);
  }
  const all = run.testResults.flatMap((f) => f.assertionResults);
  if (all.length === 0) return bad.push(`${file}: no case ran (${run.testResults[0]?.message ?? 'no such file'})`);
  for (const c of all) {
    if (c.status !== status) bad.push(`"${c.title}" is ${c.status}, must be ${status}`);
    // A red case fails because the thing is not built, not because the test is wrong.
    else if (status === 'failed' && !/intake_profile|intakeProfiles|\b404\b/.test((c.failureMessages ?? []).join(' '))) {
      bad.push(`"${c.title}" fails for another reason than the missing tables, functions or procedures`);
    }
  }
  for (const entry of labels) {
    const [label, n = '1'] = entry.split('#');
    const found = all.filter((c) => c.title.startsWith(label)).length;
    if (found < Number(n)) bad.push(`${file}: want ${n} case(s) titled "${label}...", found ${found}`);
  }
  if (bad.length === 0) console.log(`${file}: ${all.length} cases ${status}`);
}

/** Titles and `expect(` of a test file: a later step may repair an attack case, never thin it out. */
function kept(step, ...files) {
  const commit = git('log', '-1', '--format=%H', `--grep=^${step}: `).trim();
  if (!commit) return bad.push(`no commit of ${step}`);
  for (const file of files) {
    // Lines that are comments say nothing.
    const code = (text) => text.split('\n').filter((l) => !/^\s*(?:\/\/|\/\*|\*)/.test(l)).join('\n');
    const [before, now] = [code(git('show', `${commit}:${file}`)), code(read(file))];
    if (before === '') bad.push(`${file} is not in the commit of ${step}`);
    // The first argument of a call of it(...) or test(...), also of it.each(...)(...).
    const call = /(?:\b(?:it|test)|\))\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/gs;
    const titles = (text) => [...text.matchAll(call)].map((m) => m[2]).filter((t) => /^(?:case \d+|race): /.test(t));
    for (const t of titles(before)) if (!titles(now).includes(t)) bad.push(`${file}: the case "${t}" is gone`);
    const count = (text) => text.split('expect(').length;
    if (count(now) < count(before)) bad.push(`${file}: fewer expectations than ${step} committed`);
    if (/\b(?:it|describe|test)\.(?:skip|only|todo|fails)/.test(now)) bad.push(`${file}: a case is switched off`);
  }
}

function accepted(step) {
  const suites = JSON.parse(read('docs/acceptance/suites.json') || '[]');
  const entry = (id) => {
    const s = suites.find((x) => x.id === id);
    if (s && Date.parse(s.at) > stepBegan(step)) return s;
    bad.push(`docs/acceptance/suites.json: ${id} was not run in this step`);
  };
  const [full, self] = [entry('verify'), entry('check:selftest')];
  if (self && self.result !== 'pass') bad.push(`docs/acceptance/suites.json: check:selftest is ${self.result}`);
  if (!full) return;
  const logs = [1, 2].map((n) => `${KEPT}/accept-${n}.log`).filter((f) => existsSync(f));
  if (logs.length === 0) return bad.push(`${KEPT}/accept-1.log is missing: the log of the acceptance run`);
  if (full.result === 'pass') return fullRun(step, logs.at(-1));
  if (full.timedOut !== true) return bad.push(`docs/acceptance/suites.json: verify is ${full.result}`);
  // Time only (autobuild/CHAIN_C.md, difference 5): two tries, then a plain run to its end is the proof.
  if (logs.length < 2) bad.push(`${KEPT}/accept-2.log is missing: rebuild the test database and run it once more`);
  report(step, 'Verify over the limit:');
  if (!git('diff', TRACK_START, '--', 'docs/DECISIONS.md').split('\n').some((l) => l.startsWith(`+- ${step}: `) && l.includes('difference 5'))) {
    bad.push('docs/DECISIONS.md has no line of this step that names "difference 5"');
  }
  verify(step);
}

function section(file, heading) {
  const lines = read(file).split('\n');
  const from = lines.indexOf(heading);
  if (from < 0) {
    bad.push(`${file} has no heading "${heading}"`);
    return '';
  }
  const to = lines.findIndex((l, i) => i > from && l.startsWith('## '));
  return lines.slice(from, to < 0 ? undefined : to).join('\n');
}

function docs() {
  const need = (where, text, ...words) => {
    for (const w of words) if (text && !text.includes(w)) bad.push(`${where} does not name ${w}`);
  };
  need('ARCHITECTURE', read('docs/ARCHITECTURE.md'), 'platform.intake_profiles', 'platform.intake_profile_offers', 'platform_api.intake_profile_offer', 'platform_api.intake_profile_offers_of', 'platform_api.intake_profile_withdraw', 'platform_api.intake_profiles_by_signature');
  need('ARCHITECTURE, learned profiles', section('docs/ARCHITECTURE.md', '## The shelf of learned import profiles (track TIMPL1)'), 'learnedBodySchema', 'readLearnedBody', 'intake.profiles', 'staff.intakeProfiles');
  need('RUNBOOK', section('docs/RUNBOOK.md', '## Review an offered profile (track TIMPL1)'), 'confirmHeaders', 'never a customer', 'replace', 'staff.intakeProfiles.publish', 'staff.intakeProfiles.reject', 'staff.intakeProfiles.retire');
  need('BUILD_REPORT', section('docs/BUILD_REPORT.md', '## Final build, track TIMPL1'), 'KIMP54', 'K1', 'K2', 'K4', 'Deploy: three additive platform migrations (4030, 4031, 4032), no variable', 'Not verified');
  // Board order 79 (23 December 2026): the owed screen stands in the build report, not in UI_DEFERRED.md.
  if (!/^Screens owed:.*staff\.intakeProfiles/m.test(section('docs/BUILD_REPORT.md', '## Final build, track TIMPL1'))) bad.push('docs/BUILD_REPORT.md, track TIMPL1, has no line "Screens owed:" that names staff.intakeProfiles');
  if (/^\| TIMPL1 \|/m.test(read('autobuild/UI_DEFERRED.md'))) bad.push('autobuild/UI_DEFERRED.md has a TIMPL1 row; order 79 wants none');
  if (!/^\| TIMPL1 \| TIMPL1S06/m.test(read('autobuild/FABLE_OWED.md'))) bad.push('autobuild/FABLE_OWED.md has no TIMPL1S06 line');
  for (const k of ['KIMP54', 'K4']) if (!new RegExp(`^\\|[^|]*\\| TIMPL1S07 \\| ${k} \\|`, 'm').test(read('docs/KPI_LOG.md'))) bad.push(`docs/KPI_LOG.md has no TIMPL1S07 row of ${k}`);
  // Shared documents only gain lines (BUILD_REPORT may change one verdict cell of `verify`).
  for (const f of ['docs/DECISIONS.md', 'docs/ARCHITECTURE.md', 'docs/RUNBOOK.md', 'docs/THREAT_MODEL.md', 'docs/KPI_LOG.md', 'autobuild/UI_DEFERRED.md', 'autobuild/FABLE_OWED.md']) {
    // The track's own commits and the working tree; what a merge of main brought is not the track's.
    const own = git('log', '--first-parent', '--no-merges', '-p', '--format=', `${TRACK_START}..HEAD`, '--', f);
    const removed = `${own}\n${git('diff', 'HEAD', '--', f)}`
      .split('\n')
      .filter((l) => l.startsWith('-') && !l.startsWith('--- a/'))
      // Its own lines a track may correct: "- TIMPL1S01: ...", "| TIMPL1 | ...", "| CF-8 (TIMPL1S06) | ...".
      .filter((l) => !/^-(- TIMPL1S\d\d: |\| (?:[^|]*\| )?TIMPL1(S\d\d)? \||\| CF-8 \(TIMPL1S\d\d\) \|)/.test(l)).length;
    if (removed > 0) bad.push(`${f}: ${removed} line(s) of others changed or removed`);
  }
}

const CHECKS = { report, verify, static: staticChecks, cases, kept, accepted, docs };
if (!CHECKS[check]) bad.push(`unknown check ${check}`);
else await CHECKS[check](...args);
if (bad.length > 0) {
  console.error(`timpl1 ${check}: failed\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log(`timpl1 ${check} ok`);
