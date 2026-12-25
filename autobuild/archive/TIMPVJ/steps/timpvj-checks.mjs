// The gate commands of track TIMPVJ that no package script covers. Builders and reviewers run them as the gate does.
//   node autobuild/steps/timpvj-checks.mjs facts            the report of TIMPVJS01: headings, rows F1 to F34, decision lines, K6
//   node autobuild/steps/timpvj-checks.mjs tests <step>     runs the Jobber test files that exist by that step: none failed, skipped
//                                                           or todo, a passing test in every describe, looked for in its own file
//   node autobuild/steps/timpvj-checks.mjs types <step>     type check of every test file the track wrote or changed by that step
//   node autobuild/steps/timpvj-checks.mjs graphql          the development dependency, its pin and that no source file imports it
//   node autobuild/steps/timpvj-checks.mjs lists            the added lines of the connector in the shared lists
//   node autobuild/steps/timpvj-checks.mjs figures          KIMP20 to KIMP22 out of .tmp/intake-sources/jobber.json
//   node autobuild/steps/timpvj-checks.mjs full <step> [--red-on-main <test file>] ...
//       the copy .tmp/jobber-verify-<step>.json is a whole green run that began after the last change of the track's code. A file
//       changed later passes only when the step's .review.md names it (a later step's run covers it), or when it holds what the build
//       commit of the step holds (put back after a review was taken out). `--red-on-main` is for the
//       orchestrator only (plan.json): a file outside the track, proved red on main and recorded as a finding.
//   node autobuild/steps/timpvj-checks.mjs harden | readings | documents | outside
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
process.chdir(root);
mkdirSync('.tmp', { recursive: true });

const S = 'packages/server/';
const T = `${S}test/intake/sources/`;
const ID = (n) => `TIMPVJS${String(n).padStart(2, '0')}`;
const J = Array.from({ length: 16 }, (_, i) => `J${i + 1}`);
const CONTRACT = 'packages/api-contract/test/contract.test.ts';
const CONNECTORS = `${S}test/connectors/registry.test.ts`;
const SOURCES = `${T}registry.test.ts`;

/** Test file -> the step that brings it and the describes it must hold by which step. */
const TESTS = [
  { file: `${T}jobber-schema.test.ts`, from: 2, want: { 2: ['the schema', 'documents', 'cost'] } },
  { file: `${T}jobber-fake.test.ts`, from: 3, want: { 3: ['answers', 'refusals', 'limits', 'data', 'world', 'edit', 'asked'] } },
  { file: `${T}jobber-fields.test.ts`, from: 4, want: { 4: ['columns', 'cells', 'choices', 'lists', 'custom fields', 'notices', 'hostile values'], 5.5: ['whole rows', 'types and options', 'two definitions', 'wrong shapes'] } },
  {
    file: `${T}jobber-connector.test.ts`,
    from: 5,
    want: { 5: ['registered', 'fixed documents', 'import_account', 'import_page', 'import_rest', 'import_fields', 'current_account', 'refuses', 'errors in a good answer', 'limits', 'sign-in', 'secrets', 'who can call'] },
  },
  { file: CONNECTORS, from: 5, want: {} },
  { file: CONTRACT, from: 5, want: {} },
  {
    file: `${T}jobber.test.ts`,
    from: 6,
    want: { 6: ['plain lists', 'users', 'fields', 'failures', 'waits'], 7: ['long lists', 'rows lost'], 7.5: ['reading', 'what changed'] },
    cases: 7.5,
  },
  { file: SOURCES, from: 6, want: {} },
  { file: `${T}jobber-harden.test.ts`, from: 8, want: {} },
];
const LIVE = `${S}test/live/intake-jobber.live.test.ts`;
const FAKES = [`${T}fakes/jobber-schema.ts`, `${T}fakes/jobber.ts`];
/** Every code file of the track; the full run must have begun after the last change of each. */
const CODE = [
  ...TESTS.map(({ file }) => file),
  ...FAKES,
  LIVE,
  `${S}src/connectors/types/jobber.ts`,
  `${S}src/connectors/types/index.ts`,
  `${S}src/intake/sources/jobber-fields.ts`,
  `${S}src/intake/sources/jobber.ts`,
  `${S}src/intake/sources/index.ts`,
  `${S}package.json`,
  'packages/config/src/features.ts',
  'packages/i18n/locales/en.json',
  'packages/i18n/locales/ar-XB.json',
  'pnpm-workspace.yaml',
  'pnpm-lock.yaml',
  'tools/checks/pins.mjs',
];
/** What may differ from main when the track closes, besides `CODE` and the folder autobuild. */
const DOCS = ['ARCHITECTURE', 'BUILD_REPORT', 'DECISIONS', 'HOWTO', 'HUMAN_TODO', 'KPI_LOG', 'THREAT_MODEL'].map((n) => `docs/${n}.md`);
const FINDINGS = 'autobuild/FINDINGS.md';
const OTHER = ['.env.example', 'docs/acceptance/suites.json'];

const bad = [];
const want = (ok, why) => {
  if (ok !== true) bad.push(why);
};
const text = (file) => {
  if (!existsSync(file)) {
    want(false, `${file} is missing`);
    return '';
  }
  return readFileSync(file, 'utf8');
};
const json = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new Error(`${file} is missing or is no JSON`);
  }
};
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const lines = (value) => value.split('\n').filter((line) => line !== '');
const report = (step) => text(`autobuild/reports/${step}.md`);
/** TIMPVJS07a is 7, TIMPVJS07b 7.5 and TIMPVJS05b 5.5: split or added after the others had their numbers. */
const numberOf = (step) => {
  const [, digits, half] = /^TIMPVJS(\d\d)([ab]?)$/.exec(step ?? '') ?? [];
  const known = digits === '07' ? ['a', 'b'] : digits === '05' ? ['', 'b'] : [''];
  if (!known.includes(half)) throw new Error(`no step ${step}`);
  const n = Number(digits) + (half === 'b' ? 0.5 : 0);
  if (!(n >= 1 && n <= 10)) throw new Error(`no step ${step}`);
  return n;
};
/** The lines from a heading to the next one of the same level. */
const section = (value, heading) => {
  const all = value.split('\n');
  const from = all.indexOf(heading);
  if (from < 0) return [];
  const to = all.findIndex((line, i) => i > from && line.startsWith('## '));
  return all.slice(from + 1, to < 0 ? undefined : to);
};
const cellsOf = (row) => row.split('|').slice(1, -1).map((cell) => cell.trim());

function facts() {
  want(existsSync('autobuild/JOBBER_FACTS.md') && statSync('autobuild/JOBBER_FACTS.md').size > 0, 'autobuild/JOBBER_FACTS.md is missing');
  const r = report('TIMPVJS01');
  for (const h of ['## What exists', '## Jobber facts', '## Fields built', '## Not confirmed', '## Plan changes needed']) {
    want(section(r, h).some((line) => line.trim() !== ''), `no text under ${h}`);
  }
  const origins = /^(vendor page|note|third party|memory|not confirmed)\b/;
  const rows = section(r, '## Jobber facts').map(cellsOf);
  for (let i = 1; i <= 34; i += 1) {
    const row = rows.find((cells) => cells[0] === `F${i}`);
    want(row !== undefined && row.some((cell) => origins.test(cell)), `no row F${i} with an origin`);
  }
  want(section(r, '## Fields built').map(cellsOf).filter((cells) => cells.some((cell) => origins.test(cell))).length >= 10, 'fewer than 10 rows with an origin under ## Fields built');
  want(/^K6 at the start: shell [0-9.]+ kB, navigation p95 [0-9.]+ ms/m.test(r), 'no line K6 at the start: shell <x> kB, navigation p95 <y> ms');
  const own = section(text('docs/DECISIONS.md'), '## Final build, track TIMPVJ').filter((line) => line.startsWith('- TIMPVJ plan'));
  want(own.length >= 12, `${own.length} lines "- TIMPVJ plan" in docs/DECISIONS.md, not 12`);
}

/** Runs the files and gives vitest's own report. */
function vitest(step, files) {
  const out = `.tmp/jobber-${step}.json`;
  rmSync(out, { force: true });
  spawnSync('pnpm', ['exec', 'vitest', 'run', ...files, '--reporter=json', `--outputFile=${out}`], { stdio: ['ignore', 'ignore', 'inherit'] });
  return json(out);
}
const inFile = (j, file) => j.testResults.filter((f) => String(f.name).endsWith(`/${file}`)).flatMap((f) => f.assertionResults);

async function tests(step) {
  const n = numberOf(step);
  const due = TESTS.filter(({ from }) => from <= n);
  const j = vitest(step, due.map(({ file }) => file));
  want(j.success === true && j.numFailedTests === 0, `${j.numFailedTests} tests failed or a file did not load`);
  want(j.numPendingTests === 0 && j.numTodoTests === 0, `${j.numPendingTests} skipped, ${j.numTodoTests} todo`);
  for (const { file, want: groups, cases } of due) {
    const passed = inFile(j, file).filter((a) => a.status === 'passed');
    want(passed.length > 0, `no passing test in ${file}`);
    for (const [from, names] of Object.entries(groups)) {
      if (Number(from) > n) continue;
      for (const name of names) want(passed.some((a) => a.ancestorTitles.includes(name)), `no passing test in describe "${name}" of ${file}`);
    }
    if (cases !== undefined && cases <= n) {
      const load = (name) => import(pathToFileURL(join(root, T, name)).href);
      const ids = [...(await load('cases.ts')).SOURCE_CASES, ...(await load('cases-extra.ts')).EXTRA_CASES].map(({ id }) => id);
      want(ids.length >= 40, `only ${ids.length} cases of the kit found`);
      for (const id of ids) want(passed.some((a) => a.fullName.includes(`source cases: jobber [${id}]`)), `the kit's case ${id} did not pass`);
    }
  }
}

function types(step) {
  const n = numberOf(step);
  const due = [...TESTS.filter(({ from }) => from <= n).map(({ file }) => file), ...FAKES.slice(0, n >= 3 ? 2 : 1), ...(n >= 9 ? [LIVE] : [])];
  for (const file of due) want(existsSync(file), `${file} is missing`);
  if (bad.length > 0) return;
  const config = `.tmp/jobber-ts-${step}.json`;
  writeFileSync(config, JSON.stringify({ extends: '../tsconfig.base.json', compilerOptions: { types: ['node'] }, files: due.map((file) => `../${file}`) }));
  const { status } = spawnSync('pnpm', ['exec', 'tsc', '--noEmit', '-p', config], { stdio: 'inherit' });
  want(status === 0, 'the type check of the test files failed');
}

function graphql() {
  const p = json(`${S}package.json`);
  want(p.devDependencies?.graphql === 'catalog:', 'graphql is no development dependency "catalog:" of packages/server');
  want(p.dependencies?.graphql === undefined, 'graphql is a dependency of the product');
  want(/^ {2}['"]?graphql['"]?: 16\.15\.0$/m.test(text('pnpm-workspace.yaml')), 'the catalog has no line graphql: 16.15.0');
  want(/^ {2}graphql: '16',$/m.test(text('tools/checks/pins.mjs')), "tools/checks/pins.mjs has no line graphql: '16'");
  try {
    createRequire(join(root, S, 'x.js')).resolve('graphql');
  } catch {
    want(false, 'graphql is not installed');
  }
  const found = spawnSync('git', ['grep', '--untracked', '-lE', "from ['\"]graphql", '--', 'packages/*/src/*', 'apps/*/src/*'], { encoding: 'utf8' });
  want(found.status === 1, `graphql is imported by the product (or the search failed): ${found.stdout}${found.stderr}`);
}

function lists() {
  const has = (file, line) => want(text(file).split('\n').some((l) => l.trim() === line), `${file} has no line ${line}`);
  has(`${S}src/connectors/types/index.ts`, "import './jobber.ts';");
  want(text('packages/config/src/features.ts').includes("key: 'intake.jobber'"), 'features.ts has no intake.jobber');
  has(CONTRACT, "'intake.jobber',");
  has('.env.example', '# OAUTH_JOBBER_CLIENT_ID=');
  has('.env.example', '# OAUTH_JOBBER_CLIENT_SECRET=');
  const connector = text(`${S}src/connectors/types/jobber.ts`);
  want(!connector.includes('revokeUrl:'), 'the connector names a revoke address: none is known');
  want(/^ {2}secrets: \[\],$/m.test(connector), 'the connector has no line secrets: []: no way in by a pasted token is built (board order 507)');
  want(connector.includes("'2026-09-25'"), 'the connector does not send the version 2026-09-25');
  want(/^Package run: \d+ files, \d+ red\b/m.test(report('TIMPVJS05')), 'the report of TIMPVJS05 has no line Package run: <n> files, <r> red');
}

function figures() {
  const k = json('.tmp/intake-sources/jobber.json');
  for (const x of ['rows', 'pages', 'requests', 'planted']) want(k[x] > 0, `${x} is ${k[x]}`);
  for (const x of ['missing', 'repeated', 'badRequests', 'badBuilds', 'found']) want(k[x] === 0, `${x} is ${k[x]}`);
  want(k.stops >= k.pages, `${k.stops} stops for ${k.pages} pages`);
}

/** The test files `pnpm test` runs today. */
function suite() {
  const { stdout } = spawnSync('pnpm', ['exec', 'vitest', 'list', '--filesOnly'], { encoding: 'utf8', maxBuffer: 1 << 26 });
  return lines(stdout ?? '').filter((line) => /\.test\.tsx?$/.test(line)).length;
}

/**
 * The commit of the step's build, or null. The gate judged that build by this same run, so a file that holds what the commit holds
 * is as it was tried, whatever its time says (a review taken out writes files anew). None while the step is being built, since a
 * commit found then is of an earlier build, and none older than the run, which then tried something else.
 */
function buildCommit(step, start) {
  const { current } = json('autobuild/state.json');
  if (current?.id === step && current.phase !== 'review') return null;
  const title = json('autobuild/plan.json').steps.find(({ id }) => id === step)?.title;
  const all = lines(git('log', '--format=%H %ct %s', '--fixed-strings', `--grep=${step}: `)).map((line) => /^(\S+) (\d+) (.*)$/.exec(line) ?? []);
  const [, sha, at] = all.find(([, , , subject]) => subject === `${step}: ${title}`) ?? [];
  return sha !== undefined && Number(at) * 1000 > start ? sha : null;
}
const sameAs = (sha, file) => {
  const { status, stdout } = spawnSync('git', ['rev-parse', '--verify', '--quiet', `${sha}:${file}`], { encoding: 'utf8' });
  return status === 0 && stdout.trim() === git('hash-object', '--', file);
};

function full(step, known) {
  const n = numberOf(step);
  const j = json(`.tmp/jobber-verify-${step}.json`);
  const nameOf = (f) => String(f.name).replace(`${root}/`, '');
  for (const file of known) want(!CODE.includes(file), `${file} is this track's: it must pass`);
  const red = j.testResults.filter((f) => f.status !== 'passed').map(nameOf);
  want(red.every((file) => known.includes(file)), `red: ${red.filter((file) => !known.includes(file)).join(', ')}`);
  if (known.length === 0) want(j.success === true && j.numFailedTests === 0, 'the run was not green');
  const files = suite();
  want(files >= 2300, `only ${files} test files are listed`);
  want(j.testResults.length >= files * 0.995, `${j.testResults.length} test files ran, the suite has ${files}: not a full run`);
  want(j.numTotalTests >= 70_000, `only ${j.numTotalTests} tests: not a full run`);
  for (const { file, from } of TESTS) {
    if (from <= n) want(j.testResults.some((f) => nameOf(f).endsWith(file) && f.status === 'passed'), `no passing entry for ${file}`);
  }
  const review = existsSync(`autobuild/reports/${step}.review.md`) ? readFileSync(`autobuild/reports/${step}.review.md`, 'utf8') : '';
  want(Number.isFinite(j.startTime), 'the copy says no start of the run');
  const built = buildCommit(step, j.startTime);
  for (const file of CODE) {
    if (!existsSync(file) || statSync(file).mtimeMs <= j.startTime) continue;
    want(review.includes(file) || (built !== null && sameAs(built, file)), `${file} was changed after the run began`);
  }
  const exit = known.length === 0 ? /^Verify: exit 0 in [0-9.,]+ s/m : /^Verify: exit \d+ in [0-9.,]+ s/m;
  want(exit.test(report(step)), `the report has no line Verify: exit ${known.length === 0 ? '0' : '<n>'} in <s> s`);
}

/** The third cell of a row under `## Shared code` whose fault exists and is grave. */
const HIGH = /^proved, high\b/;

function harden() {
  const r = report('TIMPVJS08');
  for (const w of ['## Looked at', '## Findings', 'Known limits:', 'Open at high: 0']) want(r.includes(w), `the report lacks ${w}`);
  const j = json('.tmp/jobber-TIMPVJS08.json');
  want(inFile(j, `${T}jobber-harden.test.ts`).some((a) => a.status === 'passed'), 'jobber-harden.test.ts has no passing test or does not exist');
  /** The full name of a test -> the first row that named it. */
  const namedBy = new Map();
  const rows = section(r, '## Looked at').map(cellsOf);
  for (const id of J) {
    const row = rows.find((cells) => cells[0] === id);
    if (row === undefined) {
      want(false, `no row ${id}`);
      continue;
    }
    const attacks = [...(row[1] ?? '').matchAll(/\(\d+\)/g)].map(([n]) => n);
    want(attacks.length > 0, `${id}: the second cell numbers no attack (1), (2)`);
    for (const n of attacks) want((row[2] ?? '').includes(n), `${id}: the third cell has nothing for attack ${n}`);
    const own = inFile(j, `${T}jobber-harden.test.ts`).some((a) => a.status === 'passed' && a.ancestorTitles.includes(id));
    const named = [...row.join(' ').matchAll(/`([\w-]+\.test\.ts) > ([^`]+)`/g)].map(([, file, name]) => [file, name.trim()]);
    const found = named.filter(([file, name]) => inFile(j, file).some((a) => a.status === 'passed' && a.fullName.includes(name)));
    want(found.length === named.length, `${id} points to a test that did not pass or does not exist`);
    for (const [file, name] of found) {
      for (const a of inFile(j, file).filter(({ status, fullName }) => status === 'passed' && fullName.includes(name))) {
        const key = `${file} > ${a.fullName}`;
        const first = namedBy.get(key) ?? id;
        namedBy.set(key, first);
        want(first === id || new RegExp(`as in ${first}: \\S`).test(row.join(' ')), `${id} names "${key}" as ${first} does and does not say "as in ${first}: <why>"`);
      }
    }
    want(own || found.length > 0, `${id} has no describe and points to no test (\`<file>.test.ts > <full name>\`)`);
  }
  const repairs = section(r, '## Repairs').map(cellsOf);
  for (const id of ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7']) {
    const row = repairs.find((cells) => cells[0] === id) ?? [];
    const [, name] = /`jobber-connector\.test\.ts > ([^`]+)`/.exec(row[2] ?? '') ?? [];
    const shown = name !== undefined && inFile(j, `${T}jobber-connector.test.ts`).some((a) => a.status === 'passed' && a.fullName.includes(name.trim()));
    want(shown, `${id} under ## Repairs names no passing test of jobber-connector.test.ts in its third cell`);
    want((row[3] ?? '') !== '', `${id} under ## Repairs does not say how its test was seen red`);
  }
  const shared = section(r, '## Shared code').map(cellsOf);
  const open = /^Open at high in shared code: (.+)$/m.exec(r)?.[1];
  want(open !== undefined, 'the report has no line Open at high in shared code: <rows, or none>');
  for (const id of ['P1', 'P3', 'P4', 'P5', 'P6', 'P8', 'P14', 'P15']) {
    const said = shared.find((cells) => cells[0] === id)?.[2] ?? '';
    const may = id === 'P3' || id === 'P8' ? /^(proved, (high|medium|low)|refuted|not tried: .+)/ : /^(proved, (high|medium|low)|refuted)\b/;
    want(may.test(said), `no row ${id} that begins with "proved, <high, medium or low>" or "refuted" in its third cell under ## Shared code`);
    const named = new RegExp(`\\b${id}\\b`).test(open ?? '');
    want(named === HIGH.test(said), `${id} is ${named ? '' : 'not '}named under "Open at high in shared code:", and its row says "${said.slice(0, 40)}"`);
  }
  want(!existsSync(`${S}test/connectors/jobber-throwaway.test.ts`), 'the throwaway test is still there');
  want(/^.*TIMPVJ.*review runs on Opus at high/m.test(text('autobuild/FABLE_OWED.md')), 'no line for TIMPVJ in autobuild/FABLE_OWED.md with "review runs on Opus at high"');
}

function readings() {
  want(/^INTAKE_JOBBER_ACCESS_TOKEN=$/m.test(text('.env.example')), 'no INTAKE_JOBBER_ACCESS_TOKEN= in .env.example');
  const log = lines(text('docs/KPI_LOG.md')).filter((line) => line.includes('| TIMPVJS09 |'));
  for (const k of ['KIMP20', 'KIMP21', 'KIMP22', 'K6']) want(log.some((line) => line.includes(`| TIMPVJS09 | ${k} |`)), `no row ${k} in docs/KPI_LOG.md`);
  want(log.some((line) => line.includes('| KIMP22 |') && line.includes('TIMPVGS10a')), 'the row KIMP22 does not name the gap that TIMPVGS10a closes');
  const answers = section(report('TIMPVJS09'), '## Terms').filter((line) => line.startsWith('- ') && line.includes('not read at the source'));
  want(answers.length >= 4, `${answers.length} answers "not read at the source" under ## Terms, not 4 (board order 507)`);
  const start = Number(/^K6 at the start: shell ([0-9.]+) kB/m.exec(report('TIMPVJS01'))?.[1]);
  const now = Number(/shell ([0-9.]+) kB/.exec(log.filter((line) => line.includes('| K6 |')).at(-1) ?? '')?.[1]);
  const said = /^K6 shell: ([0-9.]+) kB at the start, ([0-9.]+) kB now/m.exec(report('TIMPVJS09'));
  want(said !== null && Number(said[1]) === start && Math.abs(Number(said[2]) - now) <= 0.2, `the report has no line K6 shell: ${start} kB at the start, ${now} kB now`);
  want(/^K6 shell at the merge base: [0-9.]+ kB/m.test(report('TIMPVJS09')), 'the report has no line K6 shell at the merge base: <c> kB');
  want(now <= start + 1, `the shell is ${now} kB, ${start} kB at the start: more than 1 kB larger`);
}

function documents() {
  const has = (file, words) => want(text(file).includes(words), `${file} lacks ${words}`);
  has('docs/ARCHITECTURE.md', '## Reading from Jobber (track TIMPVJ)');
  has('docs/BUILD_REPORT.md', '## Final build, track TIMPVJ');
  want(section(text('docs/BUILD_REPORT.md'), '## Final build, track TIMPVJ').join('\n').includes('Frozen clauses changed: none'), 'the build report lacks Frozen clauses changed: none');
  has('docs/HOWTO.md', '| `pnpm test:live intake-jobber` |');
  want(section(text('docs/THREAT_MODEL.md'), '## Data from a connected platform (track TIMPV1)').some((line) => line.startsWith('**Jobber (track TIMPVJ).**')), 'no paragraph **Jobber (track TIMPVJ).** in the section of TIMPV1 in docs/THREAT_MODEL.md');
  const todo = lines(text('docs/HUMAN_TODO.md')).filter((line) => line.startsWith('12.TIMPVJ-'));
  for (let i = 1; i <= 7; i += 1) want(todo.some((line) => line.startsWith(`12.TIMPVJ-${i} `)), `no 12.TIMPVJ-${i} in docs/HUMAN_TODO.md`);
  want(/^12\.TIMPVJ-1 .*terms/i.test(todo[0] ?? ''), 'the terms line is not the first of the track');
  const all = lines(text('docs/HUMAN_TODO.md'));
  const at = all.findIndex((line) => line.startsWith('12.TIMPVJ-1 '));
  const end = all.findIndex((line, i) => i > at && /^(12\.|#)/.test(line));
  const terms = at < 0 ? [] : all.slice(at, end < 0 ? undefined : end);
  for (const words of ['https://www.getjobber.com/terms-of-service/', '24 December 2026', 'browser', 'export file']) want(terms.join('\n').includes(words), `12.TIMPVJ-1 lacks ${words}`);
  const answers = terms.filter((line) => line.startsWith('   - ') && line.includes('not read at the source'));
  for (const [what, words] of [['a pasted token', /pasted/i], ['a competing product', /compet/i], ['an approval or consent', /approv|consent|permission/i], ['limits', /limit/i]]) {
    want(answers.some((line) => words.test(line)), `12.TIMPVJ-1 has no answer "not read at the source" on ${what} (board order 507)`);
  }
  want(answers.length >= 4, `12.TIMPVJ-1 has ${answers.length} answers "not read at the source", not 4`);
  const proved = section(report('TIMPVJS08'), '## Shared code').map(cellsOf).filter((cells) => /^proved\b/.test(cells[2] ?? ''));
  const before = ['TIMPVH', 'TIMPVGS10a', ...proved.filter((cells) => HIGH.test(cells[2])).map(([id]) => `TIMPVJ-${id}`)];
  const names = (line) => before.every((word) => new RegExp(`\\b${word}\\b`).test(line));
  for (const i of [2, 7]) want(todo.some((line) => line.startsWith(`12.TIMPVJ-${i} `) && names(line)), `the first line of 12.TIMPVJ-${i} does not name ${before.join(', ')}`);
  const threats = section(text('docs/THREAT_MODEL.md'), '## Data from a connected platform (track TIMPV1)').join('\n').split(/\n\s*\n/);
  want(threats.some((one) => one.startsWith('**Jobber (track TIMPVJ).**') && names(one)), `the paragraph on Jobber in docs/THREAT_MODEL.md does not name ${before.join(', ')}`);
  const findings = lines(text(FINDINGS)).filter((line) => line.startsWith('- ')).join('\n');
  for (const [id] of proved) want(new RegExp(`TIMPVJ-${id}\\b`).test(findings), `no line TIMPVJ-${id} in ${FINDINGS}, though TIMPVJS08 proved it`);
  const r = report('TIMPVJS10');
  const count = (heading) => section(r, heading).filter((line) => line.startsWith('- ')).length;
  want(count('## Screens owed') >= 3, 'fewer than 3 lines under ## Screens owed');
  want(count('## Notices') >= 10, 'fewer than 10 lines under ## Notices');
  want(count('## Left out') >= 8, 'fewer than 8 lines under ## Left out');
  const base = git('log', '-1', '--format=%H', '--grep=^TIMPVJS09: ');
  if (base === '') throw new Error('no commit of TIMPVJS09 found');
  for (const row of lines(git('diff', '--numstat', base, '--', ...DOCS, FINDINGS))) want(row.split('\t')[1] === '0', `lines removed: ${row}`);
}

function outside() {
  const base = git('merge-base', 'origin/main', 'HEAD');
  if (!/^[0-9a-f]{40}$/.test(base)) throw new Error('no merge base with origin/main');
  const changed = [...lines(git('diff', '--name-only', base)), ...lines(git('ls-files', '--others', '--exclude-standard'))];
  if (changed.length === 0) throw new Error('nothing differs from main: the comparison cannot be right');
  const mine = new Set([...CODE, ...DOCS, ...OTHER]);
  const stray = changed.filter((file) => !file.startsWith('autobuild/') && !mine.has(file));
  want(stray.length === 0, `files outside the track: ${stray.join(', ')}`);
}

const [command, step, ...rest] = process.argv.slice(2);
const known = rest.flatMap((arg, i) => (arg === '--red-on-main' ? [rest[i + 1] ?? ''] : []));
const COMMANDS = { facts, tests, types, graphql, lists, figures, full: (s) => full(s, known), harden, readings, documents, outside };
try {
  if (!Object.hasOwn(COMMANDS, command ?? '')) throw new Error(`no command ${command}`);
  await COMMANDS[command](step);
} catch (error) {
  bad.push(error.message);
}
if (bad.length > 0) {
  console.error(`timpvj-checks ${command}: ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log(`timpvj-checks ${command}: ok`);
