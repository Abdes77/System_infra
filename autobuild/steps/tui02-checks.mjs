#!/usr/bin/env node
// Checks of the gates of track TUI02 (autobuild/plan.json). Plain Node, no dependency; no builder edits it.
//   lines <step> 'Line:' ...       the builder's report has a line that begins with each
//   report <step> ['Line:' ...]    the same, and one full pnpm verify is proven: the report says "Verify: exit 0" and
//                                  .tmp/<step>-verify.log ends "exit 0 in <n> s", shows the tests passed and is newer than
//                                  every changed file of code; a reviewer who changed code proves it again. Order 1031: the
//                                  report may say "Verify: GitHub" instead; the step then closes (its review's gate, or its
//                                  own where it has no review) only on what `github` below asks for
//   github                         every job of a ci run of a pull request is green on a commit that differs from the working
//                                  tree in nothing outside autobuild/
//   pictures <name> ... | all [--stored]  each picture at desktop and phone width: stored for the owner's page, and made by
//                                  this gate's own browser run (.tmp/gate-pictures, not older than three hours) unless --stored
//   budget <json> <max s> <spec> ...  Playwright's JSON report: the seconds of these spec files together
//   moved                          the org-units specs hold the titles and at least the assertions they had before the track
//   shell <kB>                     bundle-report.json: the first load at most that much over main's reading (K6), or over what
//                                  was measured at the merge base where that reading is older than the merge base (MEASURED)
//   seconds <suite> <max>          docs/acceptance/suites.json: passed after the newest change of code, in that time, with at
//                                  least the passed tests of main's reading plus those of the specs this track added
//   kpi <step> <id> ...            docs/KPI_LOG.md: a row of that step for each id that says "target met" or "target missed";
//                                  a missed one is named under "Not met:" in the step's report
//   requirements <step>            the report's table names for QU02.1 to QU02.12 an existing file as proof
//   changed-since <step>           exit 0 when code changed after that step's last commit, 1 when not, 2 when unknown
//   fable                          TUI02S17 was reviewed on fable, or autobuild/FABLE_OWED.md has its line
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';

const [what, ...args] = process.argv.slice(2);
const stop = (message, code = 1) => {
  console.error(`tui02-checks ${what ?? ''}: ${message}`);
  process.exit(code);
};
const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : stop(`${file} is missing`));
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 }).trim();
const plain = (text) => text.replace(/\u001b\[[0-9;]*m/g, '');
/** Where the track left main; still right after main was merged into it. */
const base = () => git('merge-base', 'HEAD', 'origin/main');
const CODE = ['apps', 'packages', 'e2e', 'templates', 'tools', 'package.json', 'pnpm-lock.yaml'];
/** Paths of code that differ from the last commit; deleted ones too. */
const dirty = () =>
  git('status', '--porcelain', '-uall', '--', ...CODE, ':!tools/accept')
    .split('\n')
    .filter(Boolean)
    .map((l) => l.replace(/^..?\s+/, '').split(' -> ').pop().replace(/^"|"$/g, ''));
const VERIFIED = /^Verify: exit 0\s*$/m;
const ON_GITHUB = /^Verify: GitHub\s*$/m;
const REPO = 'abdes77/system_infra';
const NOT_AUTOBUILD = ['--', '.', ':!autobuild'];
const reportOf = (step) => `autobuild/reports/${step}.md`;

const PICTURES = [
  'unit-field', 'unit-filter', 'field-editor-unit', 'field-editor-tags',
  'role-reach', 'role-condition', 'role-condition-kept', 'role-tags', 'role-export', 'role-refusal', 'member-roles-refusal',
  'check-access', 'check-access-record', 'who-can-see', 'record-button',
  'network', 'network-warning', 'network-refused', 'audit-log', 'audit-log-export', 'audit-log-empty', 'plan-roles-per-user',
];
const STORED = 'autobuild/reports/TUI02-screens';
const MADE = '.tmp/gate-pictures';

function lines(step, wanted) {
  const have = read(reportOf(step)).split('\n').map((x) => x.replace(/^[-*]\s+/, ''));
  for (const l of wanted) if (!have.some((x) => x.startsWith(l))) stop(`${reportOf(step)} has no line that begins with "${l}"`);
}

/** The step's log proves a full green verify of the code as it is. */
function proven(step, file) {
  if (!VERIFIED.test(read(file))) stop(`${file} has no line "Verify: exit 0"`);
  const log = `.tmp/${step}-verify.log`;
  const text = plain(read(log)).trimEnd();
  if (!/^exit 0 in \d+ s$/.test(text.split('\n').pop())) stop(`${log} does not end with "exit 0 in <n> s"`);
  const tests = text.split('\n').filter((l) => /^\s*Test Files\s/.test(l)).pop() ?? '';
  if (!/\d+ passed/.test(tests) || /failed/.test(tests)) stop(`${log} does not show that all tests passed (not a full pnpm verify)`);
  const at = statSync(log).mtimeMs;
  const later = dirty().filter((f) => existsSync(f) && statSync(f).isFile() && statSync(f).mtimeMs > at);
  if (later.length) stop(`changed after the verify run ended: ${later.slice(0, 5).join(', ')}`);
}

const api = (path) => {
  try {
    return JSON.parse(execFileSync('gh', ['api', `repos/${REPO}/${path}`], { encoding: 'utf8', maxBuffer: 1 << 28 }));
  } catch {
    return stop(`GitHub did not answer: ${path}`, 2);
  }
};

/** Order 1031: a green run of ci on the head of the track's pull request is the full verify of exactly this code. */
function onGithub() {
  const open = git('status', '--porcelain', '-uall', ...NOT_AUTOBUILD);
  if (open) stop(`not committed, so no run on GitHub can hold it: ${open.split('\n').slice(0, 5).join(', ')}`);
  const seen = [];
  for (const sha of git('rev-list', '--first-parent', '-n', '30', 'HEAD').split('\n')) {
    if (git('diff', '--name-only', sha, 'HEAD', ...NOT_AUTOBUILD)) break;
    for (const run of api(`actions/workflows/ci.yml/runs?head_sha=${sha}&event=pull_request&per_page=20`).workflow_runs) {
      seen.push(`${run.id} on ${sha.slice(0, 9)}: ${run.conclusion ?? run.status}`);
      if (run.conclusion !== 'success') continue;
      const { jobs, total_count: total } = api(`actions/runs/${run.id}/jobs?per_page=100`);
      // migrate and deploy run on main only; everything else must be there and green.
      const mine = jobs.filter((j) => !/^(migrate|deploy)\b/.test(j.name));
      const red = mine.filter((j) => j.conclusion !== 'success').map((j) => `${j.name} ${j.conclusion}`);
      const missing = ['static', 'tests', 'verify', 'browser', 'second-factor', 'e2e'].filter((n) => !mine.some((j) => j.name === n || j.name.startsWith(`${n} `)));
      if (total > jobs.length || red.length || missing.length) stop(`run ${run.id}: ${[...red, ...missing.map((n) => `no job ${n}`)].join(', ') || 'too many jobs to read'}`);
      console.log(`GitHub run ${run.id} is green on ${sha} (${mine.length} jobs), the same code as here`);
      return;
    }
  }
  stop(`no green run of ci holds this code (${seen.join('; ') || 'no run at all'})`);
}

/** A local full run in place of the one on GitHub: it began after the last commit of code, so it held all of it. */
function begunAfterCode(step) {
  const log = `.tmp/${step}-verify.log`;
  const seconds = Number(plain(read(log)).trimEnd().match(/exit 0 in (\d+) s$/)?.[1]);
  const code = Number(git('log', '-1', '--format=%ct', ...NOT_AUTOBUILD));
  if (!(statSync(log).mtimeMs / 1000 - seconds >= code)) stop(`${log}: the run began before the last commit of code`);
}

/** The seconds and the number of tests per spec file of Playwright's JSON report. */
function specs(file) {
  const per = new Map();
  const walk = (suite, name) => {
    for (const s of suite.specs ?? [])
      for (const t of s.tests ?? []) {
        const e = per.get(name) ?? { ms: 0, tests: 0 };
        e.tests += 1;
        e.ms += (t.results ?? []).reduce((n, r) => n + r.duration, 0);
        per.set(name, e);
      }
    for (const s of suite.suites ?? []) walk(s, name);
  };
  for (const s of JSON.parse(read(file)).suites ?? []) walk(s, s.file);
  return per;
}

/**
 * The first load of a merge base whose own K6 reading in autobuild/kpi.json is of older code; by the full commit id, so any
 * other merge base is read from its kpi.json. A line here is measured, never estimated: `pnpm bundle:report` in a clean
 * worktree of exactly that commit.
 * 84d043c3e: its kpi.json says 319.73 kB, measured at 491485be2; code of the first load came after that. Measured on
 * 24 December 2026 in five builds: 321.26 to 321.27 kB (median 321.27); 491485be2 gives 319.73 again (docs/DECISIONS.md).
 */
const MEASURED = {
  '84d043c3e2791e683ac052c0235149cf3962673e': 321.27,
  // Its kpi.json says 319.4 kB; five builds on 24 December 2026: 319.80 to 319.81 kB (docs/DECISIONS.md).
  b069e2035d6d9f1ce5a3ecde15fcf144e3bffd26: 319.8,
  // Its kpi.json says 325.57 kB; five builds on 29 December 2026: 344.23 to 344.25 kB (docs/DECISIONS.md).
  '5067f0a710cb587fff01f65027bb8b93a98498b7': 344.24,
  // Its kpi.json says 344.85 kB, read before its last code; five builds on 30 December 2026: 344.83 to 344.85 kB (docs/DECISIONS.md).
  '13d894911dba99b19496a64bc8a69fadeb7e6287': 344.85,
};

const testCount = (text) => (text.match(/^\s*test\(/gm) ?? []).length;

const commands = {
  lines: ([step, ...wanted]) => lines(step, wanted),
  github: () => onGithub(),
  report: ([step, ...wanted]) => {
    lines(step, wanted);
    const review = `autobuild/reports/${step}.review.md`;
    // A review report exists only while the review is judged: the build is committed then, so what differs is the reviewer's.
    const reviewed = existsSync(review);
    if (ON_GITHUB.test(read(reportOf(step))) || (reviewed && ON_GITHUB.test(read(review)))) {
      const planned = JSON.parse(read('autobuild/plan.json')).steps.find((s) => s.id === step);
      if (!planned) stop(`${step} is not in autobuild/plan.json`);
      if (!reviewed && planned.review) console.log('the full verify runs on GitHub; the gate of the review asks for it');
      else if (reviewed && VERIFIED.test(read(review))) {
        proven(step, review);
        if (dirty().length === 0) begunAfterCode(step);
      } else onGithub();
    } else if (!reviewed) proven(step, reportOf(step));
    else if (dirty().length > 0) proven(step, review);
  },
  pictures: (given) => {
    const stored = given.includes('--stored');
    const wanted = given.filter((n) => n !== '--stored');
    const names = wanted[0] === 'all' ? PICTURES : wanted;
    if (names.length === 0) stop('name at least one picture');
    let sum = 0;
    for (const name of names) {
      if (!PICTURES.includes(name)) stop(`"${name}" is not a picture of this track`);
      for (const width of ['desktop', 'phone']) {
        const file = `${STORED}/${name}-${width}.jpg`;
        if (!existsSync(file)) stop(`${file} is missing`);
        const { size } = statSync(file);
        if (size < 3000 || size > 300_000) stop(`${file} has ${size} bytes (3,000 to 300,000 expected)`);
        sum += size;
        const made = `${MADE}/${name}-${width}.jpg`;
        if (!stored && !(existsSync(made) && Date.now() - statSync(made).mtimeMs < 3 * 3_600_000)) stop(`${made}: this gate's browser run did not make it`);
      }
    }
    if (sum > 8_000_000) stop('the pictures are over 8 MB together');
    console.log(`${names.length * 2} pictures, ${Math.round(sum / 1000)} kB`);
  },
  budget: ([file, max, ...files]) => {
    const per = specs(file);
    let ms = 0;
    for (const f of files) {
      const e = per.get(f.replace(/^e2e\//, ''));
      if (!e) stop(`${file} has no run of ${f}`);
      ms += e.ms;
      console.log(`${f}: ${Math.round(e.ms / 1000)} s, ${e.tests} tests`);
    }
    const s = Math.round(ms / 1000);
    console.log(`together ${s} s, at most ${max} s`);
    if (!(s <= Number(max))) stop(`${s} s together, at most ${max} s`);
  },
  moved: () => {
    for (const f of ['e2e/org-units.spec.ts', 'e2e/a11y/org-units.spec.ts']) {
      const [was, is] = [git('show', `${base()}:${f}`), read(f)];
      const titles = (t) => [...t.matchAll(/\btest\(\s*(['"`])([\s\S]*?)\1\s*,/g)].map((m) => m[2]).sort().join('\n');
      if (titles(was) !== titles(is)) stop(`${f}: the test titles differ from before the track`);
      for (const call of ['expect', 'scan', 'scanBoth']) {
        const n = (t) => (t.match(new RegExp(`\\b${call}(?:\\.soft|\\.poll)?\\(|\\b${call}\\s*\\n\\s*\\.(?:soft|poll)\\(`, 'g')) ?? []).length;
        if (n(is) < n(was)) stop(`${f}: ${n(is)} calls of ${call}, ${n(was)} before the track`);
      }
      if (is.includes('withPlan')) stop(`${f} still uses withPlan`);
    }
  },
  shell: ([delta]) => {
    const { shellKb } = JSON.parse(read('apps/client/dist/bundle-report.json'));
    const start = MEASURED[base()] ?? JSON.parse(git('show', `${base()}:autobuild/kpi.json`)).K6.value.shellKb;
    const max = Math.min(350, start + Number(delta));
    console.log(`shell ${shellKb} kB, at most ${max.toFixed(2)} (main ${start} + ${delta})`);
    if (!(shellKb <= max)) stop('the first load is too large');
  },
  seconds: ([id, max]) => {
    const suite = JSON.parse(read('docs/acceptance/suites.json')).find((s) => s.id === id);
    if (suite?.result !== 'pass') stop(`${id} has no passing reading`);
    if (!(suite.seconds <= Number(max))) stop(`${id} took ${suite.seconds} s, at most ${max}`);
    const newest = Date.parse(git('log', '-1', '--format=%cI', '--', ...CODE, ':!tools/accept'));
    const touched = dirty().filter((f) => existsSync(f)).map((f) => statSync(f).mtimeMs);
    if (!(Date.parse(suite.at) > Math.max(newest, ...touched))) stop(`the reading of ${id} (${suite.at}) is older than the code`);
    const before = JSON.parse(git('show', `${base()}:docs/acceptance/suites.json`)).find((s) => s.id === id)?.counts?.passed ?? 0;
    const dir = id === 'test:a11y' ? 'e2e/a11y' : 'e2e';
    const added = git('diff', '--name-only', '--diff-filter=A', base(), 'HEAD', '--', dir).split('\n').filter((f) => f.endsWith('.spec.ts') && existsSync(f));
    const least = before + added.reduce((n, f) => n + testCount(read(f)), 0);
    if (!((suite.counts?.passed ?? 0) >= least)) stop(`${id}: ${suite.counts?.passed} passed, at least ${least} expected`);
    console.log(`${id} ${suite.seconds} s, ${suite.counts.passed} passed (at least ${least})`);
  },
  kpi: ([step, ...ids]) => {
    const rows = read('docs/KPI_LOG.md').split('\n').filter((l) => l.startsWith('|')).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
    const report = existsSync(reportOf(step)) ? readFileSync(reportOf(step), 'utf8') : '';
    const notMet = report.split('\n').map((l) => l.replace(/^[-*]\s+/, '')).filter((l) => l.startsWith('Not met:')).join(' ');
    for (const id of ids) {
      const row = rows.filter((r) => r[1] === step && r[2] === id).pop();
      if (!row) stop(`docs/KPI_LOG.md has no row "${step} | ${id}"`);
      const text = row.slice(3).join(' ');
      if (/target missed/.test(text)) {
        if (!new RegExp(`\\b${id}\\b`).test(notMet)) stop(`${id} missed its target and is not named under "Not met:"`);
      } else if (!/target met/.test(text)) stop(`the row of ${id} says neither "target met" nor "target missed"`);
    }
  },
  requirements: ([step]) => {
    const rows = read(reportOf(step)).split('\n').filter((l) => l.startsWith('|'));
    for (let n = 1; n <= 12; n += 1) {
      const row = rows.find((l) => l.split('|')[1].trim() === `QU02.${n}`);
      if (!row) stop(`${reportOf(step)} has no table row that begins with QU02.${n}`);
      if (![...row.matchAll(/`([^`\s]+)`/g)].some((m) => m[1].includes('/') && existsSync(m[1]))) stop(`QU02.${n}: no existing file is named in backticks`);
    }
  },
  'changed-since': ([step]) => {
    const at = git('log', '-1', '--format=%H', `--grep=^${step}: `);
    if (!at) stop(`no commit of ${step}`, 2);
    const paths = [...CODE, ':!tools/accept'];
    const changed = git('diff', '--name-only', at, '--', ...paths) !== '' || dirty().length > 0;
    console.log(changed ? `code changed after ${step}` : `no change of code after ${step}`);
    process.exit(changed ? 0 : 1);
  },
  fable: () => {
    const step = JSON.parse(read('autobuild/plan.json')).steps.find((s) => s.id === 'TUI02S17');
    const state = JSON.parse(read('autobuild/state.json')).steps?.TUI02S17;
    const owed = existsSync('autobuild/FABLE_OWED.md') && /TUI02[^\n]*TUI02S17/.test(readFileSync('autobuild/FABLE_OWED.md', 'utf8'));
    if (owed) return console.log('the review on fable is written down as owed');
    if (step?.review?.model !== 'fable') stop('TUI02S17 was planned without a fable review and autobuild/FABLE_OWED.md has no line "| TUI02 | TUI02S17 | …"');
    if (state?.review !== 'applied') stop(`the review of TUI02S17 is "${state?.review}", not applied`);
    console.log('TUI02S17 was reviewed on fable');
  },
};
if (!commands[what]) stop('unknown command; the head of this file lists them');
try {
  commands[what](args);
} catch (e) {
  stop(e instanceof Error ? e.message : String(e), 2);
}
