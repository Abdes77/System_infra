// Checks of track TIMPDW, written by the planning agent. Builders do not edit files under
// autobuild/ (autobuild/RULES.md, builder rule 11), so these checks are fixed for the whole run.
// Each subcommand exits 1 with one line per problem, or 0 with one short line.
//
//   node autobuild/steps/timpdw-checks.mjs version red    the two version files before S02a: every IV/II case fails by
//                                                         its own assertion and is listed in S01's report, every
//                                                         IVC/IIC case passes, nothing is skipped
//   node autobuild/steps/timpdw-checks.mjs version green  the same files from S02a on: every case passes, the KPI
//                                                         line says 500 cases, no line of S01's commit removed
//   node autobuild/steps/timpdw-checks.mjs uses           the two files of S03: every case passes
//   node autobuild/steps/timpdw-checks.mjs uses kept      the same from S04 on, no line of S03's commit removed
//   node autobuild/steps/timpdw-checks.mjs untouched      no forbidden file changed, no file deleted
//   node autobuild/steps/timpdw-checks.mjs small          the change of the two import files is small, and no
//                                                         other source file of packages/server is changed
//   node autobuild/steps/timpdw-checks.mjs report <step>  the fixed lines of the step's report
//   node autobuild/steps/timpdw-checks.mjs accepted       the acceptance results of S05
//   node autobuild/steps/timpdw-checks.mjs docs           the documents of S05
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, arg] = process.argv.slice(2);
const bad = [];
const file = (rel) => join(root, rel);
const read = (rel) => (existsSync(file(rel)) ? readFileSync(file(rel), 'utf8') : '');
const git = (...a) => {
  const r = spawnSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) bad.push(`git ${a[0]} failed: ${String(r.stderr).trim()}`);
  return r.stdout ?? '';
};
const lines = (text) => text.split('\n').filter((l) => l !== '');
const range = (prefix, n) =>
  Array.from({ length: n }, (_, i) => `${prefix}-${String(i + 1).padStart(2, '0')}`);

const T = 'packages/server/test';
const VERSION_FILES = [`${T}/csv/import-version.test.ts`, `${T}/isolation/import-version.test.ts`];
const USES_FILES = [`${T}/connectors/uses.test.ts`, `${T}/isolation/connection-uses.test.ts`];
const RED = [...range('IV', 13), ...range('II', 2)];
const CONTROL = [...range('IVC', 7), ...range('IIC', 2)];
const USES = [...range('U', 21), ...range('UI', 2)];
/** How vitest 5 words a failed assertion; `.rejects` and `.resolves` do not say AssertionError. */
const ASSERTION = /AssertionError|^Error: (promise (resolved|rejected) |expected )/m;
let output = '';

/** Runs the files once and gives every test with its id (the first word of its title). */
function run(files, name) {
  for (const f of files) {
    if (!existsSync(file(f))) bad.push(`${f} does not exist`);
    else if (/\.(skip|only|todo|fails|skipIf|runIf)\b/.test(read(f)))
      bad.push(`${f} holds .skip, .only, .todo, .fails, .skipIf or .runIf`);
    else {
      // An empty case passes and proves nothing: at least as many assertions as cases in a file.
      const cases = (read(f).match(/^\s*(it|test)(\.each)?\s*\(/gm) ?? []).length;
      const asserts = (read(f).match(/\bexpect(\.\w+)?\s*\(/g) ?? []).length;
      if (asserts < cases) bad.push(`${f} has ${cases} cases and only ${asserts} expect( calls`);
    }
  }
  if (bad.length) return [];
  mkdirSync(file('.tmp'), { recursive: true });
  const out = file(`.tmp/timpdw-${name}.json`);
  rmSync(out, { force: true });
  const r = spawnSync(
    'pnpm',
    ['exec', 'vitest', 'run', ...files, '--reporter=dot', '--reporter=json', `--outputFile.json=${out}`],
    { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  );
  output = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
  const tail = () => output.trimEnd().split('\n').slice(-60).join('\n');
  if (!existsSync(out)) {
    console.error(tail());
    bad.push('vitest wrote no report');
    return [];
  }
  const report = JSON.parse(readFileSync(out, 'utf8'));
  const tests = (report.testResults ?? []).flatMap((f) =>
    (f.assertionResults ?? []).map((a) => ({
      id: a.title.split(' ')[0],
      title: a.title,
      status: a.status,
      message: (a.failureMessages ?? []).join('\n'),
      file: f.name,
    })),
  );
  for (const f of files) if (!tests.some((t) => t.file.endsWith(f))) bad.push(`${f} ran no test`);
  for (const t of tests)
    if (t.status !== 'passed' && t.status !== 'failed') bad.push(`"${t.title}" is ${t.status}`);
  if (name !== 'red' && r.status !== 0) {
    console.error(tail());
    bad.push(`vitest exited ${r.status}`);
  }
  return tests;
}

/** The files hold every line of the step's last commit; only imports may be rewritten. */
function kept(step, files) {
  const sha = git('log', '-1', '--format=%H', '-E', `--grep=^${step}: `).trim();
  if (!sha) return bad.push(`no commit of ${step} found`);
  for (const l of lines(git('diff', '-U0', sha, '--', ...files)))
    if (/^-(?!--)/.test(l) && l.slice(1).trim() !== '' && !/^-(import |\} from )/.test(l))
      bad.push(`a line of ${step}'s tests was removed or changed: ${l.slice(1).trim()}`);
  return undefined;
}

function version(mode) {
  if (mode !== 'red' && mode !== 'green') return bad.push('use `version red` or `version green`');
  const tests = run(VERSION_FILES, mode);
  if (bad.length) return undefined;
  const report = read('autobuild/reports/TIMPDWS01.md');
  for (const id of [...RED, ...CONTROL]) {
    const own = tests.filter((t) => t.id === id);
    if (own.length === 0) bad.push(`no case has the id ${id}`);
    if (mode === 'green' || CONTROL.includes(id)) {
      for (const t of own) if (t.status !== 'passed') bad.push(`"${t.title}" is ${t.status}`);
      continue;
    }
    // Red: every case of the id fails by an assertion of its own, not by a broken set-up.
    for (const t of own) {
      if (t.status !== 'failed') bad.push(`"${t.title}" passes before the change: it proves nothing`);
      else if (!ASSERTION.test(t.message))
        bad.push(`"${t.title}" fails, but not by an assertion: ${t.message.split('\n')[0]}`);
    }
    if (!new RegExp(`^- ${id} fails: \\S`, 'm').test(report))
      bad.push(`autobuild/reports/TIMPDWS01.md has no line "- ${id} fails: <what it saw>"`);
  }
  for (const t of tests)
    if (![...RED, ...CONTROL].includes(t.id)) {
      if (mode === 'red' || t.status !== 'passed') bad.push(`"${t.title}": unknown id or not passed`);
    }
  if (mode === 'green') {
    const k = /KLOST: (\d+) cases, seed \S+, (\d+) edits lost, (\d+) records created/.exec(output);
    if (!k) bad.push('IV-10 printed no line "KLOST: 500 cases, seed <n>, 0 edits lost, 0 records created"');
    else if (k[1] !== '500' || k[2] !== '0' || k[3] !== '0') bad.push(`the KPI is missed: ${k[0]}`);
    kept('TIMPDWS01', VERSION_FILES);
  }
  return undefined;
}

function uses(mode) {
  if (mode !== undefined && mode !== 'kept') return bad.push('use `uses` or `uses kept`');
  const tests = run(USES_FILES, 'uses');
  if (bad.length) return undefined;
  for (const t of tests) if (t.status !== 'passed') bad.push(`"${t.title}" is ${t.status}`);
  for (const id of USES) if (!tests.some((t) => t.id === id)) bad.push(`no case has the id ${id}`);
  if (mode === 'kept') kept('TIMPDWS03', USES_FILES);
  return undefined;
}

/**
 * The commit of `main` this branch holds: what differs from it is the track's own change, and what
 * came in with a merge of `main` is not. `origin/main` of this checkout may be older than what was
 * merged, so the `main` side of the branch's merges counts too: the newest of them is taken.
 */
function base() {
  let from = git('merge-base', 'origin/main', 'HEAD').trim();
  const merges = lines(git('log', '--first-parent', '--merges', '--format=%P %s', `${from}..HEAD`));
  for (const l of merges.reverse()) {
    const main = /^\S+ (\S+) Merge (?:remote-tracking )?(?:branch )?'?(?:origin\/)?main'?(?: |$)/.exec(l)?.[1];
    if (!main) continue;
    const newer = spawnSync('git', ['merge-base', '--is-ancestor', from, main], { cwd: root });
    if (newer.status === 0) from = main;
  }
  return from;
}

/** Files no step of the track may change. A path ending in `/` is a whole folder. */
const FORBIDDEN = [
  // the five files pull request 103 repaired
  `${T}/limits/import-job.slow.test.ts`,
  `${T}/limits/import-job.test.ts`,
  `${T}/limits/import-start.test.ts`,
  `${T}/procedures/csv-audit.test.ts`,
  `${T}/procedures/reports.test.ts`,
  // T06C's other tests
  `${T}/csv/csv-attachments.test.ts`,
  `${T}/csv/csv-dry-numbered.test.ts`,
  `${T}/csv/csv-import-computed.test.ts`,
  `${T}/csv/csv-multi-reference.test.ts`,
  `${T}/csv/csv-org-unit.test.ts`,
  `${T}/csv/csv-record-index.test.ts`,
  `${T}/csv/csv.test.ts`,
  `${T}/isolation/limits.test.ts`,
  `${T}/isolation-jobs/limits.ts`,
  `${T}/isolation-inputs/csv.ts`,
  'packages/server-admin/test/restore/imports.test.ts',
  'packages/server-admin/test/restore/swap.test.ts',
  // the tests of connections.remove
  `${T}/procedures/connections.test.ts`,
  `${T}/isolation/connectors.test.ts`,
  // code the spec leaves alone
  'packages/server/src/procedures/csv.ts',
  'packages/server/src/procedures/connections.ts',
  'packages/api-contract/',
  'packages/records/src/',
  'packages/db/migrations/',
  'packages/config/src/',
  'packages/workflow/src/',
  'contracts/',
];

/** Every path that differs from `from`, new files too. */
const changedSince = (from) => [
  ...lines(git('diff', '--name-only', from)),
  ...lines(git('ls-files', '--others', '--exclude-standard')),
];

function untouched() {
  const from = base();
  if (bad.length) return;
  if (git('diff', '--name-only', 'HEAD', '--', 'autobuild/steps').trim() !== '')
    bad.push('a file of autobuild/steps/ is changed; the checks and briefs are fixed for the whole run');
  const changed = changedSince(from);
  for (const f of changed)
    if (FORBIDDEN.some((x) => (x.endsWith('/') ? f.startsWith(x) : f === x)))
      bad.push(`${f} is changed; the track may not change it`);
  const gone = git('diff', '--name-only', '--diff-filter=D', from, '--', '.', ':!autobuild');
  for (const f of lines(gone)) bad.push(`${f} is deleted`);
}

function small() {
  const from = base();
  const files = ['packages/server/src/jobs/records-import.ts', 'packages/server/src/procedures/csv-import.ts'];
  let added = 0;
  let removed = 0;
  for (const l of lines(git('diff', '-U0', from, '--', ...files))) {
    if (/^(\+\+\+|---)/.test(l) || !/^[+-]/.test(l)) continue;
    const code = l.slice(1).trim();
    if (code === '' || /^(\/\/|\/\*|\*)/.test(code)) continue;
    if (l[0] === '+') added += 1;
    else removed += 1;
  }
  const others = ['packages/server/src/connectors/uses.ts', 'packages/server/src/connectors/index.ts'];
  for (const f of changedSince(from))
    if (f.startsWith('packages/server/src/') && !files.includes(f) && !others.includes(f))
      bad.push(`${f} is changed; the track's code is in the two import files and connectors/uses.ts`);
  if (added === 0) bad.push('the two import files are unchanged');
  if (added > 30) bad.push(`${added} added lines of code in the two import files; at most 30`);
  if (removed > 8) bad.push(`${removed} removed or rewritten lines of code; at most 8`);
}

const SECTION = (text, heading) => {
  const at = text.split('\n').indexOf(heading);
  if (at < 0) return null;
  const rest = text.split('\n').slice(at + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
};

const T09F_TESTS = [
  'packages/config/test/data-source-kind.test.ts',
  `${T}/procedures/builder-data-sources.test.ts`,
  `${T}/connectors/body-option.test.ts`,
  `${T}/datasources`,
  'packages/runtime/test/data/data-sources.test.tsx',
  'packages/db/test/import-schedules-tables.test.ts',
  `${T}/import-schedules`,
  `${T}/procedures/import-schedules-preview.test.ts`,
  `${T}/procedures/import-schedules.test.ts`,
  `${T}/isolation/data-sources.test.ts`,
];

/** Whether the gate runs after a review that changed code or tests (ab.mjs keeps the phase). */
function reviewChangedCode(step) {
  const now = JSON.parse(read('autobuild/state.json') || '{}').current;
  if (!now || now.id !== step || now.phase !== 'review') return false;
  return changedSince('HEAD').some((f) => !/^(docs|autobuild)\//.test(f));
}

const VERIFY = /^(?:- )?Verify: exit 0 in [0-9.,]+ s/m;

function report(step) {
  const rel = `autobuild/reports/${step}.md`;
  const text = read(rel);
  if (text === '') return bad.push(`${rel} is missing`);
  const need = (re, what) => {
    if (!re.test(text)) bad.push(`${rel} has no line ${what}`);
  };
  if (['TIMPDWS01', 'TIMPDWS02a', 'TIMPDWS04'].includes(step))
    need(/^(?:- )?T09F: [0-9a-f]{8,40}, \S/m, '"T09F: <commit>, <what it changes in the two files, changes neither file, or in main>"');
  if (['TIMPDWS02a', 'TIMPDWS03', 'TIMPDWS04'].includes(step)) {
    need(VERIFY, '"Verify: exit 0 in <s> s" from a full pnpm verify of this tree');
    if (reviewChangedCode(step) && !VERIFY.test(read(`autobuild/reports/${step}.review.md`)))
      bad.push(`the review changed code or tests: autobuild/reports/${step}.review.md needs its own line "Verify: exit 0 in <s> s"`);
  }
  const decisions = read('docs/DECISIONS.md');
  if (step === 'TIMPDWS01') need(/^(?:- )?Unmerged: \S/m, '"Unmerged: <the branches looked at and the result>"');
  // TIMPDWS02a replaced TIMPDWS02 and keeps the line its first attempt wrote.
  if (step === 'TIMPDWS02a' && !/^- TIMPDWS02a?: \S/m.test(decisions))
    bad.push('docs/DECISIONS.md has no line "- TIMPDWS02: …" or "- TIMPDWS02a: …"');
  if (step === 'TIMPDWS03') {
    if (!/^- TIMPDWS03: .*open run/m.test(decisions))
      bad.push('docs/DECISIONS.md has no line "- TIMPDWS03: … open run …" (the default beyond "published and draft")');
    for (const w of ['open run', 'script_versions', 'data_source'])
      if (!text.includes(w)) bad.push(`${rel} does not name ${w}`);
  }
  if (step === 'TIMPDWS04') {
    need(/^(?:- )?\| TIMPDW \| TIMPDWS04 \| .+ \| .+ \|$/m, '"| TIMPDW | TIMPDWS04 | <what Fable was to do> | <where> |"');
    for (const h of ['## Attacks', '## Findings'])
      if (!(SECTION(text, h) ?? '').trim()) bad.push(`${rel} has no filled section "${h}"`);
    for (let i = 1; i <= 12; i += 1)
      need(new RegExp(`^- A${i}: \\S`, 'm'), `"- A${i}: <what was tried and what came out>"`);
  }
  if (step === 'TIMPDWS05') {
    need(/^(?:- )?Deploy: nothing but code/m, '"Deploy: nothing but code …"');
    need(/^(?:- )?Deleted files: none/m, '"Deleted files: none …"');
    const left = SECTION(text, '## Ready') ?? '';
    if (!/ready, (waits for T09F in main|T09F is in main)/.test(left))
      bad.push(`${rel}, section "## Ready", says neither "ready, waits for T09F in main" nor "ready, T09F is in main"`);
    for (const w of [
      'uses.ts', 'import_schedules', 'data_source', 'match_field_id', 'independent review', 'HOWTO', 'BUILD_REPORT',
      'pnpm install', 'pnpm verify', 'pnpm test:e2e', 'pnpm kpi:k1 --gate', 'pnpm kpi:k2 --gate', 'pnpm kpi:k3 --gate',
      'node tools/checks/frozen.mjs --reviewed', 'node tools/checks/e2e-gate.mjs --reviewed', '--diff-filter=D',
      ...T09F_TESTS,
    ])
      if (!left.includes(w)) bad.push(`${rel}, section "## Ready", does not name ${w}`);
  }
  return undefined;
}

/** `pnpm verify` may run out of the suite's 1,000 s here (autobuild/CHAIN_C.md, difference 5). */
function accepted() {
  const at = git('log', '-1', '--format=%ct', '-E', '--grep=^TIMPDWS04').trim();
  if (!at) return bad.push('no commit of TIMPDWS04 found');
  const suites = JSON.parse(read('docs/acceptance/suites.json') || '[]');
  const of = (id) => suites.find((s) => s.id === id);
  for (const id of ['verify', 'check:selftest']) {
    const s = of(id);
    if (!s) bad.push(`docs/acceptance/suites.json has no result of ${id}`);
    else if (!s.at || Date.parse(s.at) < Number(at) * 1000)
      bad.push(`the result of ${id} is older than the last commit of TIMPDWS04`);
  }
  if (bad.length) return undefined;
  if (of('check:selftest').result !== 'pass') bad.push('check:selftest did not pass');
  if (of('verify').result !== 'pass') {
    const text = read('autobuild/reports/TIMPDWS05.md');
    if (of('verify').timedOut !== true) bad.push('verify failed, and not by its time limit');
    if (!/^(?:- )?Time only: \S/m.test(text)) bad.push('the report has no line "Time only: <the acceptance run and its seconds>"');
    if (!VERIFY.test(text)) bad.push('the report has no line "Verify: exit 0 in <s> s"');
    if (!/^- TIMPDWS05: .*1,000 s/m.test(read('docs/DECISIONS.md')))
      bad.push('docs/DECISIONS.md has no line "- TIMPDWS05: … 1,000 s …" about the time');
  }
  return undefined;
}

function docs() {
  const from = base();
  if (bad.length) return;
  const NAMES = ['ARCHITECTURE', 'HOWTO', 'BUILD_REPORT', 'DECISIONS'].map((n) => `docs/${n}.md`);
  for (const l of lines(git('diff', '--numstat', from, '--', ...NAMES))) {
    const [, minus, name] = l.split('\t');
    // A sentence added to a paragraph of ARCHITECTURE rewrites that line; elsewhere only additions.
    if (Number(minus) > (name.endsWith('ARCHITECTURE.md') ? 4 : 0)) bad.push(`${name}: ${minus} lines removed`);
  }
  const added = (name) =>
    lines(git('diff', '-U0', from, '--', name)).filter((l) => /^\+(?!\+\+)/.test(l)).join('\n');
  const arch = added('docs/ARCHITECTURE.md');
  for (const w of ['version', 'connectionUses']) if (!arch.includes(w)) bad.push(`ARCHITECTURE.md: no added line names ${w}`);
  const how = SECTION(read('docs/HOWTO.md'), '## Say that your module uses a connection');
  if (how === null) bad.push('HOWTO.md has no section "## Say that your module uses a connection"');
  else
    for (const w of ['packages/server/src/connectors/uses.ts', 'connection_id', 'one line', 'uses.test.ts', 'by key'])
      if (!how.includes(w)) bad.push(`HOWTO.md: the new section does not name ${w}`);
  const built = SECTION(read('docs/BUILD_REPORT.md'), '## Final build, track TIMPDW');
  if (built === null) bad.push('BUILD_REPORT.md has no section "## Final build, track TIMPDW"');
  else
    for (const w of ['K1', 'K2', 'K3', 'No lost edit', 'connections.remove', 'open run', 'script_versions', 'T09F', 'Not verified'])
      if (!built.includes(w)) bad.push(`BUILD_REPORT.md: the new section does not name ${w}`);
}

const COMMANDS = { version, uses, untouched, small, report, accepted, docs };
if (!COMMANDS[cmd]) bad.push(`unknown command; use one of ${Object.keys(COMMANDS).join(', ')}`);
else COMMANDS[cmd](arg);
const name = [cmd, arg].filter(Boolean).join(' ');
if (bad.length) {
  for (const b of bad) console.error(`timpdw ${name}: ${b}`);
  process.exit(1);
}
console.log(`timpdw ${name}: ok`);
