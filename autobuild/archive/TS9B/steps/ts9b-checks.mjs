// Gate checks of track TS9B. Owned by the plan: agents run it, never edit it.
//   report <step>                    the line "Verify: exit 0" (where asked) and the step's other lines
//   cases <group> [legacy] [slow]    runs the group's test files; every tag must stand in a passed test
//   scope <step>                     (acceptance, documents) nothing outside the step's files changed
//   fullrun <step>                   the record and the exit code of the full `pnpm verify` the builder ran last
//   readings <step> <kpi>...         readings of this step, newer than the code, written by the tools
//   suites <step> <suite>...         passes of docs/acceptance/suites.json newer than the code
//   suites-in-full <step> <suite>... as suites; one that ended on its own limit is run here to its end
//   room                             tools/accept/suites.json: nothing raised or removed, sums kept, limits measured
//   perf-clean                       erp_perf, where it exists, holds no rollup and has a ready index
//   docs                             the documents name what is built and lost no line
// "Newer than the code": than the last commit of another step that changed code. A step's own commit does
// not count: its review's gate runs after it, and reads the same records.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
process.chdir(root);
const R = 'packages/records/test/rollup';
const B = 'packages/server/test/background';
// A tag stands in the name of a passed test ("apply-twice: ..."), and that test proves the sentence
// beside the tag in the step's brief.
const GROUPS = {
  s01: { files: ['packages/db/test/totals-tables.test.ts'], tags: ['totals-key:', 'totals-add:', 'totals-sum:', 'no-table-read:', 'grants:'] },
  s02: { files: [`${R}/match.test.ts`, `${R}/plan.test.ts`, 'packages/server/test/totals/shapes.test.ts', `${R}/switch-off.test.ts`], tags: ['computed-refused:', 'plan-failed:', 'computed-toggle:', 'computed-other:'] },
  s03: { files: [`${R}/maintain.test.ts`], tags: ['apply-twice:', 'apply-version:', 'apply-delete:', 'apply-restore:', 'apply-long-text:', 'apply-typed-table:', 'build-stop:', 'build-no-saving:', 'bad-data:', 'purge:', 'switched-off-while-built:', 'other-tenant:'] },
  s04: { files: [`${R}/sync.test.ts`], tags: ['sync-writers:', 'sync-above-horizon:', 'sync-every-write:', 'sync-idle:', 'rebuild-epoch:', 'rebuild-old:', 'rebuild-config:', 'field-gone:', 'cursor-ahead:', 'check-row:', 'check-member:', 'check-slices:'] },
  s05: { files: [`${R}/answer.test.ts`], tags: ['answer-keys:', 'answer-order:', 'answer-period:', 'answer-money:', 'answer-no-date:', 'answer-empty:', 'answer-limit:', 'answer-two-keys:', 'directory-guards:', 'answer-switched-off:'] },
  s06: { files: [`${R}/store-answer.test.ts`], tags: ['role-change:', 'field-hidden:', 'hidden-scope:', 'link-rule-live:', 'stale-live:', 'epoch-live:', 'cursor-ahead-live:', 'expired-log-live:', 'building-live:', 'memory-separate:', 'fresh-pending-live:', 'system-read-live:', 'computed-live:', 'no-option:', 'advice:', 'refusals:'] },
  s07: { files: [`${R}/store-rollups.test.ts`, `${R}/oracle.test.ts`, `${R}/isolation.test.ts`], slowFiles: [`${R}/oracle.slow.test.ts`], tags: ['every-case:', 'oracle:', 'QT12D-TK3.1:', 'QT12D-TK3.2:'], slowTags: ['oracle-5000:'] },
  s08: { files: [`${B}/totals-sync.test.ts`, `${B}/totals-check.test.ts`, 'packages/jobs/test/run.test.ts'], tags: ['sync-end-to-end:', 'sync-with-event:', 'sync-drain:', 'sync-overlap:', 'sync-schedule:', 'sync-burst:', 'loop-merges:', 'check-resumes:', 'check-rebuild:', 'check-log:', 'key-off-purge:'] },
  s09: { files: [`${B}/totals-plan.test.ts`], tags: ['plan-figure:', 'plan-own-records:', 'plan-role-variable:', 'plan-again:', 'plan-unused:', 'plan-config:', 'plan-small-type:', 'plan-key-back-on:', 'plan-publish:'] },
  s10: { files: ['packages/server/test/totals/request.test.ts', 'packages/runtime/test/data/totals-stored.test.tsx'], tags: ['key-off:', 'preview-advice:', 'no-advice:', 'role-published:', 'field-hidden-published:', 'convert-passes:', 'jobs-live:', 'stale-total-followed:', 'live-total-unpolled:', 'hook:'] },
  s11: { files: ['packages/server-admin/test/totals.test.ts'], tags: ['staff-list:', 'staff-create:', 'staff-create-refused:', 'staff-rebuild:', 'staff-switch:', 'staff-other-tenant:', 'staff-support-refused:', 'staff-audit:', 'staff-no-values:'] },
  s12: { files: ['packages/server-admin/test/totals-lifecycle.test.ts'], tags: ['restore-rebuilds:', 'restore-never-stale:', 'restore-loop-race:', 'tenant-deleted:', 'export-without:', 'record-deleted:', 'record-erased:', 'type-removed:'] },
  s13: { files: ['packages/permissions/test/matrix/part-32.test.ts', 'packages/server/test/isolation/part-32.test.ts'], tags: ['part-32 matrix', 'two-tenants-one-template:', 'sync-reads-own-log:', 'staff-ids:', 'advice-holds-nothing:'] },
};
const V = 'Verify:';
const BUILD = [V, 'Reused:', 'Deviations:'];
const LINES = {
  ...Object.fromEntries(['01', '02', '03', '04', '05', '07', '08', '09', '10', '11', '12'].map((n) => [`TS9BS${n}`, BUILD])),
  TS9BS06: [...BUILD, 'Frozen files:'],
  TS9BS13: [...BUILD, 'Suite times:'],
  TS9BS14: [...BUILD, 'Room:'],
  TS9BS15: [...BUILD, 'TS9B-KT1:', 'TS9B-KT3:', 'TS9B-KT4:', 'Daily check:', 'K3:', 'K3 against the start:', 'Disk:'],
  TS9BS16: [V, 'Findings:', 'Duplicates:', 'Not checked:'],
  TS9BS17: ['TS9B-KT1:', 'TS9B-KT2:', 'TS9B-KT3:', 'TS9B-KT4:', 'K3:', 'K5:', 'K6:', 'K7:', 'Before (main):', 'Not measured:'],
  TS9BS18: [V, 'Whole suite:', 'K1:', 'K2:', 'K4:', 'Over its limit:', 'Before (main):', 'Not verified:', 'Deploy:'],
  TS9BS19: ['Shared documents:', 'For the chain session:'],
};
const READING_FILES = ['autobuild/kpi.json', 'docs/KPI_LOG.md', 'docs/acceptance/suites.json', 'docs/acceptance/k3-vs-base.json'];
const SCOPE = {
  TS9BS17: READING_FILES,
  TS9BS18: READING_FILES,
  TS9BS19: ['docs/ARCHITECTURE.md', 'docs/RUNBOOK.md', 'docs/HOWTO.md', 'docs/BUILD_REPORT.md', 'docs/HUMAN_TODO.md', 'docs/THREAT_MODEL.md'],
};
// What a reading of the full size says of its sample.
const SAMPLE = { 'TS9B-KT1': '200 calls', 'TS9B-KT2': 'comparisons', 'TS9B-KT3': '300 saves', 'TS9B-KT4': '2,000,000 records' };
const CODE = ['packages', 'apps', 'tools', 'templates', 'package.json', 'pnpm-lock.yaml'];
const CAPS = { core: 12600, all: 16200 };

const bad = [];
const notes = [];
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : null);
const json = (f) => { try { return JSON.parse(read(f)); } catch { return null; } };
const git = (...a) => spawnSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout;
const [cmd, arg, ...more] = process.argv.slice(2);
// A step that replaces another after a rescue carries a letter (TS9BS06b): same rules.
const base = (id) => String(id).replace(/[a-z]$/, '');
const notOf = (step) => ['--invert-grep', '-E', `--grep=^${base(step)}[a-z]?: `];
/** The time of the last commit of another step that changed code, in milliseconds. */
const codeTime = (step) => Number(git('log', '-1', '--format=%ct', ...notOf(step), '--', ...CODE)) * 1000;
/** The last commit of another step (what a diff of this step and its review is taken against). */
const before = (step) => git('log', '-1', '--format=%H', ...notOf(step)).trim() || 'HEAD';
const knownStep = (id) => (Object.hasOwn(LINES, base(id ?? '')) ? true : (bad.push(`unknown step ${id}`), false));
const suiteList = () => json('tools/accept/suites.json')?.suites ?? [];
const results = () => json('docs/acceptance/suites.json') ?? [];

/** What stands beside and under a label, up to the next label of this step, whatever its form. */
function under(text, label, labels) {
  const plain = (l) => l.replace(/^[\s#>*_-]+/, '').replace(/^(.*?:)\**/, '$1');
  const out = [];
  let on = false;
  let found = false;
  for (const raw of text.split('\n')) {
    const l = plain(raw);
    if (l.startsWith(label)) { on = true; found = true; out.push(l.slice(label.length)); continue; }
    if (on && labels.some((x) => x !== label && l.startsWith(x))) on = false;
    if (on) out.push(raw);
  }
  return found ? out.join('\n').replace(/[*#\s]+$/, '').trim() : null;
}

function fresh(step, id) {
  const x = results().find((e) => e.id === id);
  return { x, isNew: !!x && Date.parse(x.at) > codeTime(step) };
}

const commands = {
  report() {
    if (!knownStep(arg)) return;
    const f = `autobuild/reports/${arg}.md`;
    const text = read(f);
    if (text === null) return bad.push(`${f} is missing`);
    const want = LINES[base(arg)];
    for (const l of want) {
      if (l === V) {
        const lines = text.split('\n').filter((x) => /^[\s#>*_-]*Verify:/.test(x));
        if (lines.length !== 1 || lines[0] !== 'Verify: exit 0') bad.push(`${f} needs the one line "Verify: exit 0" (found: ${lines.join(' / ') || 'none'})`);
        continue;
      }
      const got = under(text, l, want);
      if (got === null) bad.push(`${f} has no line "${l}"`);
      else if (!got) bad.push(`nothing stands under "${l}" (write "none")`);
    }
  },
  cases() {
    const g = GROUPS[arg];
    if (!g) return bad.push(`unknown group ${arg}`);
    const slow = more.includes('slow');
    const files = [...g.files, ...(slow ? (g.slowFiles ?? []) : [])];
    const tags = [...g.tags, ...(slow ? (g.slowTags ?? []) : [])];
    for (const f of files) if (!existsSync(f)) bad.push(`${f} is missing`);
    if (bad.length) return;
    mkdirSync('.tmp', { recursive: true });
    const out = `.tmp/ts9b-cases-${arg}.json`;
    rmSync(out, { force: true });
    const env = { ...process.env, ...(more.includes('legacy') ? { RECORDS_TEST_LAYOUT: 'legacy' } : {}), ...(slow ? { ERP_SLOW_TESTS: '1' } : {}) };
    const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...files, '--reporter=json', `--outputFile=${out}`], { stdio: 'ignore', env });
    const j = json(out);
    if (!j) return bad.push('vitest wrote no report');
    if (r.status !== 0) bad.push(`vitest ended with ${r.status} (an unhandled error counts, too)`);
    if (!j.success) bad.push(`${j.numFailedTests} failed tests, ${j.numFailedTestSuites} failed files`);
    const t = j.testResults.flatMap((f) => f.assertionResults);
    for (const x of t.filter((y) => y.status !== 'passed').slice(0, 8)) bad.push(`${x.status}: ${x.fullName}`);
    for (const f of files) if (!j.testResults.some((x) => x.name.endsWith(f))) bad.push(`${f} did not run`);
    for (const tag of tags) if (!t.some((x) => x.status === 'passed' && x.fullName.includes(tag))) bad.push(`no passed test named "${tag} ..."`);
    if (arg === 's13') {
      const n = t.filter((x) => x.status === 'passed' && x.fullName.includes('part-32 matrix')).length;
      if (n < 300) bad.push(`${n} passed cases named "part-32 matrix", want at least 300`);
    }
  },
  scope() {
    if (!Object.hasOwn(SCOPE, base(arg ?? ''))) return bad.push(`no scope for ${arg}`);
    const mine = ['docs/DECISIONS.md', 'autobuild/FINDINGS.md', 'autobuild/state.json', ...SCOPE[base(arg)]];
    for (const l of git('status', '--porcelain', '-uall').split('\n').filter(Boolean)) {
      for (const f of l.slice(3).split(' -> ').map((x) => x.replace(/^"|"$/g, ''))) {
        if (!mine.includes(f) && !f.startsWith('autobuild/reports/') && !f.startsWith('autobuild/failed/')) bad.push(`changed outside the step: ${f}`);
      }
    }
  },
  fullrun() {
    if (!knownStep(arg)) return;
    const since = codeTime(arg);
    const log = '.tmp/ts9b-verify.log';
    const text = read(log);
    const end = text?.trimEnd().split('\n').pop();
    if (end !== 'TS9B-EXIT 0') bad.push(`${log} does not end with "TS9B-EXIT 0" (${end ?? 'missing'})`);
    else if (statSync(log).mtimeMs < since) bad.push(`${log} is older than the code`);
    const j = json('.tmp/verify/vitest.json');
    if (!j) return bad.push('.tmp/verify/vitest.json is missing: the full pnpm verify must be the last verify command');
    if (j.startTime < since) bad.push('the full run is older than the code');
    if (j.success !== true) bad.push('vitest does not say success');
    for (const f of j.testResults) if (f.status !== 'passed') bad.push(`failed in the full run: ${f.name.replace(`${root}/`, '')}`);
    if (j.testResults.length < 1300) bad.push(`only ${j.testResults.length} test files ran; main has more than 1,300`);
    for (const g of Object.values(GROUPS)) for (const f of g.files) if (!j.testResults.some((r) => r.name.endsWith(f))) bad.push(`the full run holds no ${f}`);
  },
  readings() {
    if (!knownStep(arg)) return;
    if (!more.length) return bad.push('no KPI named');
    const k = json('autobuild/kpi.json') ?? {};
    const log = (read('docs/KPI_LOG.md') ?? '').split('\n');
    for (const id of more) {
      const e = k[id];
      const row = log.filter((l) => l.includes(`| ${arg} | ${id} |`)).pop();
      if (!row) { bad.push(`${id}: docs/KPI_LOG.md has no row "| ${arg} | ${id} |"`); continue; }
      const said = row.split('|')[4]?.trim() ?? '';
      if (/^no reading/.test(said)) { bad.push(`${id}: the last row of ${arg} says "${said.slice(0, 80)}"`); continue; }
      if (!e) { bad.push(`${id}: no entry in autobuild/kpi.json`); continue; }
      const detail = String(e.detail ?? '');
      if (e.value === null || e.value === undefined) {
        if (!/^not measured: (?!started\b)\S/.test(detail)) bad.push(`${id}: no value and no reason ("${detail.slice(0, 80)}")`);
        else if (!/not measured/.test(said)) bad.push(`${id}: autobuild/kpi.json says not measured, the row says "${said.slice(0, 80)}"`);
        else notes.push(`${id}: ${detail}`);
        continue;
      }
      if (id.startsWith('TS9B-')) {
        const m = /^(TS9BS\d\d[a-z]?) (\d{4}-\d\d-\d\dT[\d:.]+Z): /.exec(detail);
        if (!m || m[1] !== arg) bad.push(`${id}: the entry is not of ${arg} ("${detail.slice(0, 60)}")`);
        else if (Date.parse(m[2]) < codeTime(arg)) bad.push(`${id}: the reading is older than the code`);
        if (!detail.includes(SAMPLE[id])) bad.push(`${id}: the entry does not name its sample "${SAMPLE[id]}"`);
        if (id === 'TS9B-KT2' && !(e.value === 0 && e.pass === true)) bad.push('TS9B-KT2 is not at 0 differences');
      } else {
        // The first number of the row stands in the entry: the entry is the one this row was written with.
        const first = said.split(';')[0].trim();
        if (!detail.includes(first)) bad.push(`${id}: the row says "${first}", autobuild/kpi.json another reading ("${detail.slice(0, 80)}")`);
      }
      notes.push(`${id}: ${e.pass ? 'met' : 'MISSED'}: ${said}`);
    }
  },
  suites() {
    if (!knownStep(arg)) return;
    if (!more.length) return bad.push('no suite named');
    for (const id of more) {
      const { x, isNew } = fresh(arg, id);
      if (!isNew || x.result !== 'pass') bad.push(`${id}: no pass newer than the code (${x?.result ?? 'no entry'}, ${x?.at ?? '-'})`);
    }
  },
  'suites-in-full'() {
    if (!knownStep(arg)) return;
    if (!more.length) return bad.push('no suite named');
    for (const id of more) {
      const s = suiteList().find((e) => e.id === id);
      const { x, isNew } = fresh(arg, id);
      if (!s) bad.push(`${id} is no suite`);
      else if (!isNew) bad.push(`${id}: not run through accept:run since the code changed (${x?.at ?? 'no entry'})`);
      else if (x.result === 'pass') notes.push(`${id}: ${x.seconds} of ${s.timeout} s`);
      else if (x.timedOut !== true) bad.push(`${id}: ${x.result}, and not because of its limit`);
      else if (!(read('autobuild/FINDINGS.md') ?? '').split('\n').some((l) => /TS9B-\d+-\d+/.test(l) && l.includes(id))) bad.push(`${id} ended on its limit of ${s.timeout} s and autobuild/FINDINGS.md has no TS9B finding that names it`);
      else {
        const line = /^pnpm kpi:/.test(s.command) && !s.command.includes('--gate') ? `${s.command} --gate` : s.command;
        const from = Date.now();
        const r = spawnSync('sh', ['-c', line], { stdio: 'ignore' });
        const took = Math.round((Date.now() - from) / 1000);
        if (r.status !== 0) bad.push(`${id}: \`${line}\` run to its end exits ${r.status} after ${took} s`);
        else notes.push(`${id}: OVER ITS LIMIT of ${s.timeout} s, not accepted by accept:run; run to its end here: exit 0 in ${took} s`);
      }
    }
  },
  room() {
    const now = suiteList();
    let old = [];
    try { old = JSON.parse(git('show', `${before('TS9BS14')}:tools/accept/suites.json`)).suites; } catch { bad.push('the former tools/accept/suites.json cannot be read'); }
    for (const o of old) {
      const s = now.find((x) => x.id === o.id);
      if (!s) { bad.push(`${o.id} was removed`); continue; }
      if (s.timeout > o.timeout) bad.push(`${o.id}: limit raised from ${o.timeout} to ${s.timeout}`);
      for (const m of ['command', 'minPassed', 'step', 'extras', 'kpi']) if (JSON.stringify(s[m]) !== JSON.stringify(o[m])) bad.push(`${o.id}: ${m} changed`);
    }
    for (const s of now) {
      const o = old.find((x) => x.id === s.id);
      if (o && o.timeout === s.timeout) continue;
      if (!o && s.id !== 'test:rollups') bad.push(`${s.id} is a new suite nobody asked for`);
      const { x, isNew } = fresh('TS9BS14', s.id);
      if (!isNew || x.result !== 'pass') bad.push(`${s.id}: its limit is new and it has no fresh pass`);
      else if (s.timeout < 1.5 * x.seconds) bad.push(`${s.id}: limit ${s.timeout} s is under 1.5 times its ${x.seconds} s`);
    }
    if (!now.some((s) => s.id === 'test:rollups')) bad.push('test:rollups is not in the list');
    const sum = (l) => l.reduce((n, s) => n + s.timeout, 0);
    const core = sum(now.filter((s) => !s.extras));
    if (core > CAPS.core) bad.push(`the core limits sum to ${core} s, over ${CAPS.core}`);
    if (sum(now) > CAPS.all) bad.push(`all limits sum to ${sum(now)} s, over ${CAPS.all}`);
    notes.push(`core ${core} of ${CAPS.core} s, all ${sum(now)} of ${CAPS.all} s`);
  },
  async 'perf-clean'() {
    const { psql } = await import(join(root, 'tools/db/lib.mjs'));
    if (!psql('select datname from pg_database').split('\n').includes('erp_perf')) return notes.push('no erp_perf on this machine: nothing to clean');
    const n = psql('select count(*) from tenant.totals_rollups', { db: 'erp_perf' }).trim();
    if (n !== '0') bad.push(`erp_perf still holds ${n} rollups (pnpm kpi:totals --clean)`);
    if (spawnSync('node', ['tools/kpi/k3-ready.mjs'], { stdio: 'ignore' }).status !== 0) bad.push('node tools/kpi/k3-ready.mjs is not 0');
  },
  docs() {
    const need = {
      'docs/ARCHITECTURE.md': ['## Stored totals in the record store (track TS9B)', 'totals_rollup_members', 'totals.sync', 'totals.plan', 'totals.check', 'computedAt', 'answerFromRollup', 'rebuildRollups', 'rollup-maintenance', 'DATA_MODEL.md'],
      'docs/RUNBOOK.md': ['totals.rollups', 'totals.mismatch', 'totalsRollups.rebuild'],
      'docs/HOWTO.md': ['defineTotalsShapes', 'rebuildRollups', 'pnpm test:rollups', 'pnpm kpi:totals'],
      'docs/BUILD_REPORT.md': ['## Final build, track TS9B', 'TS9B-KT1', 'TS9B-KT2', 'TS9B-KT3', 'TS9B-KT4', '| test:rollups |'],
      'docs/HUMAN_TODO.md': ['**TS9B-1**', '**TS9B-2**', '**TS9B-3**'],
      'docs/THREAT_MODEL.md': ['totals_rollup_members'],
    };
    for (const [f, parts] of Object.entries(need)) for (const p of parts) if (!read(f)?.includes(p)) bad.push(`${f} lacks ${p}`);
    // Against the last commit before this step, so the review may correct what the step itself wrote.
    for (const l of git('diff', '--numstat', before('TS9BS19'), '--', ...Object.keys(need), 'docs/DECISIONS.md').split('\n').filter(Boolean)) {
      const [, removed, file] = l.split('\t');
      if (removed !== '0') bad.push(`${file}: ${removed} lines of others removed or changed; only add lines`);
    }
  },
};
if (!Object.hasOwn(commands, cmd ?? '')) { console.error('unknown command'); process.exit(2); }
await commands[cmd]();
for (const n of notes) console.log(`  ${n}`);
if (bad.length) { console.error(`ts9b-checks ${cmd} ${arg ?? ''} failed:\n${bad.map((b) => `  ${b}`).join('\n')}`); process.exit(1); }
console.log(`ts9b-checks ${cmd} ${arg ?? ''}: ok`);
