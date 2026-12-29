// Checks of track T09F (data sources and scheduled imports), written by the planning agent.
// Builders do not edit files under autobuild/ (autobuild/RULES.md, builder rule 11), so these
// checks are fixed for the whole run. Each subcommand exits 1 with one line per problem, or 0
// with one short line.
//
//   node autobuild/steps/t09f-checks.mjs cases <step>      runs the step's test files once and asks for every
//                                                          case id of its brief: found, passed, none skipped
//   node autobuild/steps/t09f-checks.mjs contract <step>   the record line of docs/contracts/configuration.md
//   node autobuild/steps/t09f-checks.mjs verify <step>     the line `Verify: exit 0 in <s> s` of the builder's report
//                                                          and, after a review that changed code, of the review's
//   node autobuild/steps/t09f-checks.mjs k1 <step>         K1's recorded reading (0 leaks, everything covered) and
//                                                          the line `K1 time: <s> s` of the step's report
//   node autobuild/steps/t09f-checks.mjs k4                K4's recorded reading, both migrations applied under load
//   node autobuild/steps/t09f-checks.mjs migrations        the two migration files of T09FS05
//   node autobuild/steps/t09f-checks.mjs attacks           the list `## Attacks` and the findings of T09FS09
//   node autobuild/steps/t09f-checks.mjs suites            the acceptance list of T09FS10 against HEAD
//   node autobuild/steps/t09f-checks.mjs accepted          the recorded results of the acceptance run
//   node autobuild/steps/t09f-checks.mjs reviews           a review report of every reviewed step
//   node autobuild/steps/t09f-checks.mjs docs              the added sections and lines of T09FS11
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, arg] = process.argv.slice(2);
const bad = [];
const file = (rel) => join(root, rel);
const read = (rel) => (existsSync(file(rel)) ? readFileSync(file(rel), 'utf8') : '');
const git = (...a) =>
  spawnSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

function finish(okLine) {
  if (bad.length) {
    for (const b of bad) console.error(`t09f ${cmd}: ${b}`);
    process.exit(1);
  }
  console.log(`t09f ${cmd}: ${okLine}`);
}

const D = 'packages/server/test/datasources';
const I = 'packages/server/test/import-schedules';
/** Per step: the test files of its brief, and how many case ids `F<n>-01` to `F<n>-<count>`. */
const CASES = {
  T09FS01: {
    n: 1,
    count: 15,
    files: [
      'packages/config/test/data-source-kind.test.ts',
      'packages/server/test/procedures/builder-data-sources.test.ts',
    ],
  },
  T09FS02: {
    n: 2,
    count: 15,
    files: [
      'packages/server/test/connectors/body-option.test.ts',
      `${D}/rows.test.ts`,
      `${D}/substitute.test.ts`,
    ],
  },
  T09FS03: {
    n: 3,
    count: 17,
    files: [
      `${D}/procedure.test.ts`,
      `${D}/cache.test.ts`,
      `${D}/preview.test.ts`,
      `${D}/leak.test.ts`,
    ],
  },
  T09FS04: { n: 4, count: 7, files: ['packages/runtime/test/data/data-sources.test.tsx'] },
  T09FS05: { n: 5, count: 6, files: ['packages/db/test/import-schedules-tables.test.ts'] },
  T09FS06: { n: 6, count: 12, files: [`${I}/match.test.ts`] },
  T09FS07a: {
    n: '7a',
    count: 8,
    files: [`${I}/definition.test.ts`, 'packages/server/test/procedures/import-schedules-preview.test.ts'],
  },
  T09FS07b: {
    n: '7b',
    count: 13,
    files: ['packages/server/test/procedures/import-schedules.test.ts', `${I}/arm.test.ts`],
  },
  T09FS08: {
    n: 8,
    count: 19,
    // The line `once.test.ts` prints from its own counters (KC8).
    output: { line: /KC8: (\d+) crashes, (\d+) rows written twice/, ok: (m) => Number(m[1]) >= 24 && m[2] === '0' },
    files: [`${I}/fire.test.ts`, `${I}/owner.test.ts`, `${I}/once.test.ts`],
  },
  T09FS09: {
    n: 9,
    count: 7,
    files: [
      'packages/server/test/isolation/data-sources.test.ts',
      `${I}/leak.test.ts`,
      `${I}/end-to-end.test.ts`,
    ],
  },
};

function cases(step) {
  const spec = CASES[step];
  if (!spec) {
    bad.push(`unknown step ${step}; use one of ${Object.keys(CASES).join(', ')}`);
    return finish('');
  }
  for (const f of spec.files) if (!existsSync(file(f))) bad.push(`${f} does not exist`);
  if (bad.length) return finish('');
  mkdirSync(file('.tmp'), { recursive: true });
  const out = file(`.tmp/t09f-${step}.json`);
  rmSync(out, { force: true });
  const run = spawnSync(
    'pnpm',
    ['exec', 'vitest', 'run', ...spec.files, '--reporter=dot', '--reporter=json', `--outputFile.json=${out}`],
    { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  );
  if (run.status !== 0) {
    console.error(`${run.stdout ?? ''}\n${run.stderr ?? ''}`.trimEnd().split('\n').slice(-60).join('\n'));
    bad.push(`vitest exited ${run.status}`);
  }
  if (!existsSync(out)) {
    bad.push('vitest wrote no report');
    return finish('');
  }
  const report = JSON.parse(readFileSync(out, 'utf8'));
  const all = (report.testResults ?? []).flatMap((f) =>
    (f.assertionResults ?? []).map((a) => ({ ...a, file: f.name })),
  );
  for (const f of spec.files) {
    if (!all.some((a) => a.file.endsWith(f))) bad.push(`${f} ran no test`);
  }
  for (const a of all) if (a.status !== 'passed') bad.push(`"${a.title}" is ${a.status}`);
  for (let i = 1; i <= spec.count; i += 1) {
    const id = `F${spec.n}-${String(i).padStart(2, '0')}`;
    // The id starts the title of the test itself: `it('F1-01 a valid body …')`.
    if (!all.some((a) => a.title.startsWith(`${id} `))) bad.push(`no case has the id ${id}`);
  }
  if (spec.output) {
    const m = spec.output.line.exec(`${run.stdout ?? ''}`);
    if (!m) bad.push(`the tests did not print a line like ${spec.output.line}`);
    else if (!spec.output.ok(m)) bad.push(`the tests printed "${m[0]}"`);
  }
  // A test that asserts nothing passes; a file without any `expect` cannot prove a case.
  for (const f of spec.files) {
    const text = read(f);
    if (!/\bexpect\(/.test(text)) bad.push(`${f} asserts nothing`);
    if (/\b(it|test|describe)\.(skip|only|todo|fails|skipIf|runIf)\b/.test(text)) {
      bad.push(`${f} holds a skipped, only, todo or fails case`);
    }
  }
  finish(`${all.length} cases passed, ids F${spec.n}-01 to F${spec.n}-${String(spec.count).padStart(2, '0')} found`);
}

function contract(step) {
  const rel = 'docs/contracts/configuration.md';
  const text = read(rel);
  const hash = createHash('sha256').update(readFileSync(file(rel))).digest('hex');
  const line = read('docs/DECISIONS.md')
    .split('\n')
    .find((l) => l.startsWith('- CONTRACT ') && l.includes(`file: \`${rel}\``) && l.includes(hash));
  if (!line) bad.push(`docs/DECISIONS.md has no record line of ${rel} with sha256 ${hash}`);
  else if (!line.includes(`review: autobuild/reports/${step}.review.md`)) {
    bad.push(`the record line of ${rel} does not name autobuild/reports/${step}.review.md`);
  }
  // The clauses, each in its own numbered line (the next free number when main took one).
  const lines = text.split('\n');
  const clause = (part, words) =>
    lines.some((l) => new RegExp(`^- \\*\\*${part}\\*\\*`).test(l) && words.every((w) => l.includes(w)));
  if (!clause('1\\.2', ['data_source'])) bad.push('§1.2 does not name data_source');
  if (!clause('2\\.(1[2-9]|[2-9]\\d)', ['`data_source`', 'connectionKey', 'cacheSeconds'])) bad.push('no clause §2.12 (or later) with the body of `data_source`');
  if (!clause('5\\.(1[2-9]|[2-9]\\d)', ['`dataSources`', 'datasources.core'])) bad.push('no clause §5.12 (or later) with `dataSources`');
  if (!clause('7\\.3', ['data_source', 'config.edit.workflows', 'datasources.core'])) bad.push('§7.3 does not name data_source, its grant and datasources.core');
  if (!lines.some((l) => ['invalid_data_source', 'param_unknown', 'pointer_invalid', 'duplicate_column'].every((w) => l.includes(w)))) {
    bad.push('§4.2 has no line with invalid_data_source and its three messages');
  }
  // No frozen test changed, nor any other contract document.
  const changed = git('diff', '--name-only', 'HEAD', '--', 'docs/contracts', ':(glob)packages/*/test/contract/**').stdout;
  const others = changed.split('\n').filter((l) => l !== '' && l !== rel);
  if (others.length) bad.push(`other frozen files changed: ${others.join(', ')}`);
  finish('the record line and the clauses are there');
}

function migrations() {
  const dir = 'packages/db/migrations/tenant';
  const names = readdirSync(file(dir)).filter((n) => /^09[5-6]\d_/.test(n));
  for (const n of ['0950_import_schedules.sql', '0952_imports_schedule_idx.sql']) {
    if (!names.includes(n)) bad.push(`${dir}/${n} is missing`);
  }
  if (names.some((n) => n.startsWith('0951_'))) {
    bad.push('0951 is not needed: 3723 holds the eight call sources already (docs/DECISIONS.md, T09F plan)');
  }
  const table = read(`${dir}/0950_import_schedules.sql`).replace(/--.*$/gm, '');
  if (!/primary key\s*\(\s*tenant_id\s*,\s*id\s*\)/i.test(table)) bad.push('0950: the primary key is not (tenant_id, id)');
  if (!/tenant_fn\.protect\('tenant\.import_schedules'\)/.test(table)) bad.push('0950: tenant_fn.protect is missing');
  if (/\bdrop\b/i.test(table)) bad.push('0950: drops something');
  const index = read(`${dir}/0952_imports_schedule_idx.sql`);
  if (index.split('\n')[0]?.trim() !== '-- erp:no-transaction') bad.push('0952: the first line is not -- erp:no-transaction');
  if (!/create index concurrently if not exists imports_schedule_idx/i.test(index)) bad.push('0952: no concurrent index imports_schedule_idx');
  if (!/^ {2}import_schedules: \{ restore: 'restore' \},/m.test(read('packages/db/src/tenant-tables.ts'))) {
    bad.push("TENANT_TABLES lacks import_schedules: { restore: 'restore' }");
  }
  finish('0950 and 0952 as planned, the table classified');
}

/** What is wrong with K1's reading in autobuild/kpi.json. */
function k1Problems() {
  const k = JSON.parse(read('autobuild/kpi.json')).K1;
  const detail = String(k?.detail ?? '');
  const out = [];
  if (k?.pass !== true || k?.value !== 0) out.push(`K1 is ${JSON.stringify(k?.value)}, pass ${k?.pass}`);
  for (const what of ['tables', 'procedures', 'jobs']) {
    const m = new RegExp(`tenant ${what} covered (\\d+) of (\\d+)`).exec(detail);
    if (!m || m[1] !== m[2]) out.push(`tenant ${what} not all covered: ${detail}`);
  }
  return { out, detail };
}

function k1(step) {
  const { out, detail } = k1Problems();
  bad.push(...out);
  if (step !== undefined) {
    const rel = `autobuild/reports/${step}.md`;
    if (!/^K1 time: [0-9.]+ s\b/m.test(read(rel))) bad.push(`${rel} lacks the line "K1 time: <seconds> s"`);
  }
  finish(detail);
}

function k4() {
  const k = JSON.parse(read('autobuild/kpi.json')).K4;
  const detail = String(k?.detail ?? '');
  if (k?.pass !== true || k?.value !== 0) bad.push(`K4 is ${JSON.stringify(k?.value)}, pass ${k?.pass}`);
  const held = /applied under load: ([^;(]*)/.exec(detail)?.[1] ?? '';
  for (const f of ['0950_import_schedules', '0952_imports_schedule_idx']) {
    if (!held.includes(f)) bad.push(`K4 did not apply ${f} under load (fetch origin/main and measure again): ${detail}`);
  }
  finish(detail);
}

const VERIFY = /^Verify: exit 0 in [0-9.]+ s\b/m;

function verify(step) {
  const rel = `autobuild/reports/${step}.md`;
  if (!VERIFY.test(read(rel))) bad.push(`${rel} lacks the line "Verify: exit 0 in <s> s" of a full pnpm verify`);
  // In the review's gate the tree holds what the reviewer changed on top of the builder's commit.
  const review = `autobuild/reports/${step}.review.md`;
  if (existsSync(file(review))) {
    const code = git('status', '--porcelain', '--', 'packages', 'apps', 'tools', 'templates', 'e2e', ':(exclude)tools/contract-frozen.json').stdout.trim();
    if (code !== '' && !VERIFY.test(read(review))) {
      bad.push(`the review changed code (${code.split('\n')[0].trim()} …), but ${review} lacks its own line "Verify: exit 0 in <s> s"`);
    }
  }
  finish('the verify line is there');
}

const ATTACKS = 13;

function attacks() {
  const rel = 'autobuild/reports/T09FS09.md';
  const lines = read(rel).split('\n');
  const from = lines.indexOf('## Attacks');
  if (from < 0) bad.push(`${rel} has no "## Attacks"`);
  const rest = from < 0 ? [] : lines.slice(from + 1);
  const end = rest.findIndex((l) => /^#{1,2} /.test(l));
  const list = end < 0 ? rest : rest.slice(0, end);
  for (let i = 1; i <= ATTACKS; i += 1) {
    const line = list.find((l) => l.startsWith(`- A${i}: `));
    if (!line) {
      bad.push(`no line "- A${i}: …"`);
      continue;
    }
    const paths = [...line.matchAll(/`([^`]+\.test\.tsx?)`/g)].map((m) => m[1]);
    if (paths.length === 0) bad.push(`A${i} names no test file in backticks`);
    for (const p of paths) if (!existsSync(file(p))) bad.push(`A${i}: ${p} does not exist`);
  }
  const findings = lines.filter((l) => l.startsWith('Findings:'));
  if (findings.length === 0) bad.push('no line "Findings: …"');
  for (const l of findings) {
    if (/^Findings: none\.?$/.test(l)) continue;
    const m = /^Findings: \[(high|medium|low) (open|fixed)\] \S/.exec(l);
    if (!m) bad.push(`not in the form "Findings: [severity open|fixed] text": ${l.slice(0, 80)}`);
    else if (m[1] === 'high' && m[2] === 'open') bad.push(`an open high finding: ${l.slice(0, 120)}`);
  }
  if (!lines.some((l) => l.startsWith('Plan changes needed:') || /^#+ Plan changes needed:?$/.test(l))) bad.push('no "Plan changes needed:"');
  finish(`${ATTACKS} attacks with their proof, ${findings.length} finding line(s)`);
}

const SUITE = {
  id: 'data-sources:safety',
  command: `pnpm test ${I}/once.test.ts ${D}/leak.test.ts ${I}/leak.test.ts`,
  step: 'T09FS10',
};

/** Suites whose limit this step may never lower. */
const FIXED = ['verify', 'test:e2e', 'test:a11y', 'kpi:k1', 'kpi:k1:selftest', 'kpi:k3'];

function suites() {
  const now = JSON.parse(read('tools/accept/suites.json'));
  const was = JSON.parse(git('show', 'HEAD:tools/accept/suites.json').stdout);
  const mine = now.suites.find((s) => s.id === SUITE.id);
  if (!mine) bad.push(`no suite ${SUITE.id}`);
  else {
    for (const [k, v] of Object.entries(SUITE)) if (mine[k] !== v) bad.push(`${SUITE.id}: ${k} is ${JSON.stringify(mine[k])}, not ${JSON.stringify(v)}`);
    if (mine.extras) bad.push(`${SUITE.id} is a core suite, not an extra`);
  }
  const report = read('autobuild/reports/T09FS10.md');
  for (const old of was.suites) {
    const s = now.suites.find((x) => x.id === old.id);
    if (!s) {
      bad.push(`suite ${old.id} is gone`);
      continue;
    }
    if (old.id === SUITE.id) continue;
    const { timeout: t1, minPassed: m1, ...a } = old;
    const { timeout: t2, minPassed: m2, ...b } = s;
    if (!isDeepStrictEqual(a, b)) bad.push(`suite ${old.id} changed beyond its time limit`);
    if ((m1 ?? 0) > (m2 ?? 0) || (m1 === undefined) !== (m2 === undefined)) bad.push(`suite ${old.id}: minPassed went from ${m1} to ${m2}`);
    if (t2 > t1) bad.push(`suite ${old.id}: the time limit was raised from ${t1} to ${t2}`);
    if (t2 < t1) {
      if (FIXED.includes(old.id)) bad.push(`suite ${old.id}: its limit is not lowered here`);
      // The measurement of this step; a run that failed early would be falsely fast.
      const esc = old.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = new RegExp(`^Timeout ${esc}: exit 0 in ([0-9.]+) s, ${t1} -> ${t2}$`, 'm').exec(report);
      if (!m) bad.push(`the report lacks the line "Timeout ${old.id}: exit 0 in <measured> s, ${t1} -> ${t2}"`);
      else if (Number(m[1]) * 1.5 > t2) bad.push(`suite ${old.id}: ${t2} s is less than 1.5 times ${m[1]} s`);
    }
  }
  const added = now.suites.filter((s) => !was.suites.some((x) => x.id === s.id)).map((s) => s.id);
  if (added.some((id) => id !== SUITE.id)) bad.push(`unplanned suites: ${added.join(', ')}`);
  const sum = (l) => l.reduce((n, s) => n + s.timeout, 0);
  const core = sum(now.suites.filter((s) => !s.extras));
  const all = sum(now.suites);
  if (core > 12600) bad.push(`the core time limits add up to ${core} s, over 12600`);
  if (all > 16200) bad.push(`all time limits add up to ${all} s, over 16200`);
  finish(`core ${core} s of 12600, with extras ${all} s of 16200`);
}

/**
 * The one documented exception (owner's rule of 18 December 2026; docs/DECISIONS.md, "T09F plan:
 * K1's limit"): the suite `kpi:k1` ended by its limit alone. The report and DECISIONS say so, and
 * K1 is run here once more without the limit: only a run that exits 0 with everything covered
 * lets the step through, so a failing case never does.
 */
function k1PastLimit(entry, code) {
  if (!(Date.parse(entry.at) > Date.parse(code))) bad.push(`kpi:k1: recorded ${entry.at}, before the newest code commit ${code}`);
  if (!/^K1 past its limit: exit 0 in [0-9.]+ s of 240 s$/m.test(read('autobuild/reports/T09FS10.md'))) {
    bad.push('kpi:k1 timed out and the report lacks "K1 past its limit: exit 0 in <s> s of 240 s"');
  }
  if (!/^- T09FS10: kpi:k1 .*\d+(\.\d+)? s/m.test(read('docs/DECISIONS.md'))) bad.push('kpi:k1 timed out and docs/DECISIONS.md has no line "- T09FS10: kpi:k1 …" with its time');
  if (bad.length) return;
  const run = spawnSync('pnpm', ['kpi:k1', '--gate'], { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] });
  if (run.status !== 0) bad.push(`pnpm kpi:k1 --gate without the limit exited ${run.status}`);
  bad.push(...k1Problems().out);
}

function accepted() {
  const results = JSON.parse(read('docs/acceptance/suites.json'));
  const code = git('log', '-1', '--format=%cI', 'HEAD', '--', 'apps', 'packages', 'templates', 'e2e', 'package.json', 'pnpm-lock.yaml').stdout.trim();
  const want = {
    'test:e2e': ['pass'],
    'test:a11y': ['pass'],
    'frozen:reviewed': ['pass'],
    'e2e-gate:reviewed': ['pass'],
    'kpi:k1': ['pass'],
    'kpi:k2': ['pass'],
    'kpi:k4': ['pass'],
    'kpi:k7': ['pass'],
    // Read and reported; a miss is not hidden and does not stop the track (PLANNING section 11).
    'kpi:k5': ['pass', 'missed'],
    'kpi:k6': ['pass', 'missed'],
    [SUITE.id]: ['pass'],
  };
  for (const [id, ok] of Object.entries(want)) {
    const e = results.find((r) => r.id === id);
    if (!e) bad.push(`${id}: no result`);
    else if (id === 'kpi:k1' && e.result !== 'pass' && e.timedOut === true) k1PastLimit(e, code);
    else if (!ok.includes(e.result)) bad.push(`${id}: ${e.result}`);
    else if (!(Date.parse(e.at) > Date.parse(code))) bad.push(`${id}: recorded ${e.at}, before the newest code commit ${code}`);
  }
  finish(`every suite recorded after ${code}`);
}

function reviews() {
  for (const id of ['01', '02', '03', '04', '05', '06', '07a', '07b', '08', '09']) {
    const rel = `autobuild/reports/T09FS${id}.review.md`;
    if (!existsSync(file(rel)) || statSync(file(rel)).size === 0) bad.push(`${rel} is missing`);
  }
  if (!read('autobuild/reports/T09FS01.review.md').includes('docs/contracts/configuration.md')) {
    bad.push('autobuild/reports/T09FS01.review.md does not list docs/contracts/configuration.md');
  }
  const owed = read('autobuild/FABLE_OWED.md').split('\n## T09F')[1] ?? '';
  for (const id of ['T09FS01', 'T09FS03', 'T09FS06', 'T09FS08', 'T09FS09']) {
    if (!owed.includes(id)) bad.push(`autobuild/FABLE_OWED.md, section T09F, lacks ${id}`);
  }
  finish('ten review reports, the owed Fable lines');
}

/** The text of a section: from its heading line to the next heading of its level or above. */
function section(rel, heading) {
  const lines = read(rel).split('\n');
  const at = lines.indexOf(heading);
  if (at < 0 || lines.indexOf(heading, at + 1) >= 0) {
    bad.push(`${rel} does not have "${heading}" exactly once`);
    return '';
  }
  const level = /^#+/.exec(heading)[0].length;
  const end = lines.findIndex((l, i) => i > at && /^#+ /.test(l) && /^#+/.exec(l)[0].length <= level);
  return lines.slice(at + 1, end < 0 ? undefined : end).join('\n');
}

function docs() {
  const need = (rel, heading, words) => {
    const text = section(rel, heading);
    if (text === '') return;
    for (const w of words) if (!text.includes(w)) bad.push(`${rel}, "${heading}" does not name ${w}`);
  };
  need('docs/ARCHITECTURE.md', '## Data sources and scheduled imports (track T09F)', [
    'data_source', 'datasources.core', 'imports.scheduled', 'defineDataSourceKind', 'connectorRows',
    'substituteParams', 'dataSources.rows', 'datasources.calls_month', 'useDataSourceRows',
    'import_schedules', 'import_schedules.fire', 'import_schedules.arm', 'connection_pin',
    'match_field_id', 'timeout', 'prepareImport', 'imports.schedules', 'nextRunAt',
  ]);
  need('docs/HOWTO.md', '## Add a data source kind', ['defineDataSourceKind', 'packages/server/src/datasources/', 'source']);
  need('docs/BLOCKS.md', '## Outside rows', ['useDataSourceRows', 'datasource.table', 'UI_DEFERRED']);
  need('docs/RUNBOOK.md', '## Scheduled imports: a paused or silent schedule', [
    'owner_gone', 'owner_no_grant', 'connection_changed', 'still_running', 'last_code', 'too_many_rows',
  ]);
  need('docs/BUILD_REPORT.md', '## Final build, track T09F', ['K1', 'K2', 'K4', 'K7', 'KC8', 'not verified']);
  const threats = read('docs/THREAT_MODEL.md').split('\n').filter((l) => l.startsWith('|') && l.includes('(track T09F)'));
  for (const title of [
    'Outside data shown to the wrong people (track T09F)',
    'A scheduled import as a way to write records (track T09F)',
    'A connector call as a way to act (track T09F)',
  ]) {
    if (threats.filter((l) => l.includes(title)).length !== 1) bad.push(`docs/THREAT_MODEL.md does not have the row "${title}" exactly once`);
  }
  for (const l of threats) {
    const proof = l.split('|').at(-2) ?? '';
    const paths = [...proof.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    if (paths.length === 0) bad.push('a threat row of T09F names no proof');
    for (const p of paths) if (!existsSync(file(p))) bad.push(`threat row: ${p} does not exist`);
  }
  const deferred = read('autobuild/UI_DEFERRED.md').split('\n').filter((l) => l.startsWith('| T09F |'));
  if (deferred.length < 6) bad.push('autobuild/UI_DEFERRED.md has fewer than six T09F rows');
  if (!read('docs/DECISIONS.md').includes('\n- T09FS11:')) bad.push('docs/DECISIONS.md has no line of T09FS11');
  const removed = git('diff', '-U0', 'HEAD', '--', 'docs', 'autobuild/UI_DEFERRED.md').stdout.split('\n');
  let rel = '';
  for (const l of removed) {
    if (l.startsWith('--- a/')) rel = l.slice(6);
    else if (l.startsWith('-') && !l.startsWith('--- ')) {
      // The result cell of a suite's or KPI's first row may follow the recorded run.
      if (rel === 'docs/BUILD_REPORT.md' && l.startsWith('-|')) continue;
      bad.push(`a line removed from ${rel}: ${l.slice(0, 80)}`);
    }
  }
  finish('the added sections and lines are there, nothing removed');
}

const commands = { cases: () => cases(arg), contract: () => contract(arg), verify: () => verify(arg), k1: () => k1(arg), k4, migrations, attacks, suites, accepted, reviews, docs };
if (!Object.hasOwn(commands, cmd ?? '')) {
  console.error(`usage: t09f-checks.mjs ${Object.keys(commands).join('|')} [step]`);
  process.exit(2);
}
commands[cmd]();
