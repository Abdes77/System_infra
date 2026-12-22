// Gate checks of track TS9B. Owned by the plan: agents run it, never edit it.
//   report <step id>          the report has the line "Verify: exit 0" (where asked) and the step's lines
//   cases <group> [legacy] [slow]  runs the group's test files; every passed-test tag must be there
//   scope <step id>           (documents, acceptance) nothing outside the step's files changed
//   fullrun <step id>         the record of the full `pnpm verify` the builder ran last
//   readings <step id> <kpi>...  each KPI has a reading in autobuild/kpi.json and a row in docs/KPI_LOG.md
//   suites <suite id>...      docs/acceptance/suites.json has a pass newer than the last commit
//   docs                      the documents name what is built and lost no line
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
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
  s02: { files: [`${R}/maintain.test.ts`], tags: ['apply-twice:', 'apply-version:', 'apply-delete:', 'apply-restore:', 'apply-long-text:', 'apply-typed-table:', 'build-stop:', 'build-no-saving:', 'bad-data:', 'purge:', 'other-tenant:'] },
  s03: { files: [`${R}/sync.test.ts`, `${R}/match.test.ts`, `${R}/plan.test.ts`, 'packages/server/test/totals/shapes.test.ts'], tags: ['computed-refused:', 'sync-writers:', 'sync-above-horizon:', 'sync-every-write:', 'sync-idle:', 'rebuild-epoch:', 'rebuild-old:', 'rebuild-config:', 'field-gone:', 'check-row:', 'check-member:'] },
  s04: { files: [`${R}/answer.test.ts`], tags: ['answer-keys:', 'answer-order:', 'answer-period:', 'answer-money:', 'answer-no-date:', 'answer-empty:', 'answer-limit:', 'answer-two-keys:', 'answer-switched-off:'] },
  s05: { files: [`${R}/store-answer.test.ts`], tags: ['role-change:', 'field-hidden:', 'hidden-scope:', 'link-rule-live:', 'stale-live:', 'epoch-live:', 'building-live:', 'memory-separate:', 'no-option:', 'advice:', 'refusals:'] },
  s06: { files: [`${R}/store-rollups.test.ts`, `${R}/oracle.test.ts`, `${R}/isolation.test.ts`], slowFiles: [`${R}/oracle.slow.test.ts`], tags: ['every-case:', 'oracle:', 'QT12D-TK3.1:', 'QT12D-TK3.2:'], slowTags: ['oracle-5000:'] },
  s07: { files: [`${B}/totals-sync.test.ts`, `${B}/totals-check.test.ts`], tags: ['sync-end-to-end:', 'sync-with-event:', 'sync-drain:', 'sync-overlap:', 'sync-schedule:', 'check-rebuild:', 'check-log:', 'key-off-purge:'] },
  s08: { files: [`${B}/totals-plan.test.ts`], tags: ['plan-figure:', 'plan-own-records:', 'plan-role-variable:', 'plan-again:', 'plan-unused:', 'plan-small-type:', 'plan-key-back-on:', 'plan-publish:'] },
  s09: { files: ['packages/server/test/totals/request.test.ts', 'packages/runtime/test/data/totals-stored.test.tsx'], tags: ['key-off:', 'preview-advice:', 'no-advice:', 'role-published:', 'field-hidden-published:', 'convert-passes:', 'jobs-live:', 'hook:'] },
  s10: { files: ['packages/server-admin/test/totals.test.ts'], tags: ['staff-list:', 'staff-create:', 'staff-create-refused:', 'staff-rebuild:', 'staff-switch:', 'staff-other-tenant:', 'staff-support-refused:', 'staff-audit:', 'staff-no-values:'] },
  s11: { files: ['packages/server-admin/test/totals-lifecycle.test.ts'], tags: ['restore-rebuilds:', 'restore-never-stale:', 'restore-loop-race:', 'tenant-deleted:', 'export-without:', 'record-deleted:', 'record-erased:', 'type-removed:'] },
  s12: { files: ['packages/permissions/test/matrix/part-32.test.ts', 'packages/server/test/isolation/part-32.test.ts'], tags: ['part-32 matrix', 'two-tenants-one-template:', 'sync-reads-own-log:', 'staff-ids:', 'advice-holds-nothing:'] },
};
const V = 'Verify:';
const BUILD = [V, 'Reused:', 'Deviations:'];
const LINES = {
  TS9BS01: BUILD, TS9BS02: BUILD, TS9BS03: BUILD, TS9BS04: BUILD, TS9BS05: [...BUILD, 'Frozen files:'], TS9BS06: BUILD,
  TS9BS07: BUILD, TS9BS08: BUILD, TS9BS09: BUILD, TS9BS10: BUILD, TS9BS11: BUILD, TS9BS12: BUILD,
  TS9BS13: [...BUILD, 'TS9B-KT1:', 'TS9B-KT3:', 'TS9B-KT4:', 'K3:', 'Room:', 'Disk:'],
  TS9BS14: [V, 'Findings:', 'Duplicates:', 'Not checked:'],
  TS9BS15: [V, 'Whole suite:', 'TS9B-KT1:', 'TS9B-KT2:', 'TS9B-KT3:', 'TS9B-KT4:', 'K1:', 'K2:', 'K3:', 'K4:', 'K5:', 'K6:', 'K7:', 'Before (main):', 'Not verified:', 'Deploy:'],
  TS9BS16: ['Shared documents:', 'For the chain session:'],
};
const READING_FILES = ['autobuild/kpi.json', 'docs/KPI_LOG.md', 'docs/acceptance/suites.json', 'docs/acceptance/k3-scoped.json'];
const SCOPE = {
  TS9BS15: READING_FILES,
  TS9BS16: ['docs/ARCHITECTURE.md', 'docs/RUNBOOK.md', 'docs/HOWTO.md', 'docs/BUILD_REPORT.md', 'docs/HUMAN_TODO.md', 'docs/THREAT_MODEL.md', 'CLAUDE.md'],
};

const bad = [];
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : null);
const json = (f) => { try { return JSON.parse(read(f)); } catch { return null; } };
const git = (...a) => spawnSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout;
const [cmd, arg, ...more] = process.argv.slice(2);
// A step that replaces another after a rescue carries a letter (TS9BS05b): same rules.
const base = (id) => String(id).replace(/[a-z]$/, '');
// The last commit before the measuring steps: their own build commit is not newer code for their review's gate.
const lastCommit = () => Number(git('log', '-1', '--format=%ct', '--invert-grep', '-E', '--grep=^TS9BS1[35]')) * 1000;

function under(text, label) {
  const out = [];
  let on = false;
  for (const l of text.split('\n')) {
    if (l.startsWith(label)) { on = true; out.push(l.slice(label.length)); continue; }
    if (on && /^(#|[A-Z][A-Za-z0-9 ()-]*:)/.test(l)) on = false;
    if (on) out.push(l);
  }
  return out.join('\n').trim();
}

const commands = {
  report() {
    const f = `autobuild/reports/${arg}.md`;
    const text = read(f) ?? '';
    const want = LINES[base(arg)];
    if (!want) return bad.push(`unknown step ${arg}`);
    for (const l of want) {
      if (l === V) {
        const lines = text.split('\n').filter((x) => x.startsWith(V));
        if (lines.length !== 1 || lines[0] !== 'Verify: exit 0') bad.push(`${f} needs the one line "Verify: exit 0" (found: ${lines.join(' / ') || 'none'})`);
      } else if (!text.split('\n').some((x) => x.startsWith(l))) bad.push(`${f} has no line "${l}"`);
      else if (!under(text, l)) bad.push(`nothing stands under "${l}" (write "none")`);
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
    spawnSync('pnpm', ['exec', 'vitest', 'run', ...files, '--reporter=json', `--outputFile=${out}`], { stdio: 'ignore', env });
    const j = json(out);
    if (!j) return bad.push('vitest wrote no report');
    if (!j.success) bad.push(`${j.numFailedTests} failed tests, ${j.numFailedTestSuites} failed files`);
    const t = j.testResults.flatMap((f) => f.assertionResults);
    for (const x of t.filter((y) => y.status !== 'passed').slice(0, 8)) bad.push(`${x.status}: ${x.fullName}`);
    for (const f of files) if (!j.testResults.some((r) => r.name.endsWith(f))) bad.push(`${f} did not run`);
    for (const tag of tags) if (!t.some((x) => x.status === 'passed' && x.fullName.includes(tag))) bad.push(`no passed test named "${tag} ..."`);
  },
  scope() {
    const mine = ['docs/DECISIONS.md', 'autobuild/FINDINGS.md', 'autobuild/state.json', ...(SCOPE[base(arg)] ?? [])];
    for (const l of git('status', '--porcelain', '-uall').split('\n').filter(Boolean)) {
      for (const f of l.slice(3).split(' -> ').map((x) => x.replace(/^"|"$/g, ''))) {
        if (!mine.includes(f) && !f.startsWith('autobuild/reports/') && !f.startsWith('autobuild/failed/')) bad.push(`changed outside the step: ${f}`);
      }
    }
  },
  // Newer than the last commit, and every test file passed. Any other verify command empties the record.
  fullrun() {
    const j = json('.tmp/verify/vitest.json');
    if (!j) return bad.push('.tmp/verify/vitest.json is missing: the full pnpm verify must be the last verify command');
    if (j.startTime < lastCommit()) bad.push('the full run is older than the last commit');
    for (const f of j.testResults) if (f.status !== 'passed') bad.push(`failed in the full run: ${f.name.replace(`${root}/`, '')}`);
    if (j.testResults.length < 1300) bad.push(`only ${j.testResults.length} test files ran; main has more than 1,300`);
    for (const g of Object.values(GROUPS)) for (const f of g.files) if (!j.testResults.some((r) => r.name.endsWith(f))) bad.push(`the full run holds no ${f}`);
  },
  readings() {
    const k = json('autobuild/kpi.json') ?? {};
    const log = (read('docs/KPI_LOG.md') ?? '').split('\n');
    for (const id of more) {
      if (!k[id] || k[id].value === undefined || (k[id].value === null && !/^not measured: /.test(k[id].detail ?? ''))) bad.push(`autobuild/kpi.json has no reading ${id} (value, or null with "not measured: <reason>")`);
      if (!log.some((l) => l.includes(`| ${arg} | ${id} |`))) bad.push(`docs/KPI_LOG.md has no row "| ${arg} | ${id} |"`);
    }
  },
  suites() {
    const list = json('docs/acceptance/suites.json') ?? [];
    for (const id of [arg, ...more]) {
      const x = list.find((e) => e.id === id);
      if (!x || x.result !== 'pass' || !(Date.parse(x.at) > lastCommit())) bad.push(`${id}: no pass newer than the last commit (${x?.result ?? 'no entry'}, ${x?.at ?? '-'})`);
    }
  },
  docs() {
    const need = {
      'docs/ARCHITECTURE.md': ['## Stored totals in the record store (track TS9B)', 'totals_rollup_members', 'totals.sync', 'totals.plan', 'totals.check', 'computedAt', 'answerFromRollup', 'rebuildRollups', 'rollup-maintenance', 'DATA_MODEL.md'],
      'docs/RUNBOOK.md': ['totals.rollups', 'totals.mismatch', 'totalsRollups.rebuild'],
      'docs/HOWTO.md': ['defineTotalsShapes', 'rebuildRollups', 'pnpm test:rollups', 'pnpm kpi:totals'],
      'docs/BUILD_REPORT.md': ['## Final build, track TS9B', 'TS9B-KT1', 'TS9B-KT2', 'TS9B-KT3', 'TS9B-KT4'],
      'docs/HUMAN_TODO.md': ['**TS9B-1**', '**TS9B-2**'],
      'docs/THREAT_MODEL.md': ['totals_rollup_members'],
    };
    for (const [f, parts] of Object.entries(need)) for (const p of parts) if (!read(f)?.includes(p)) bad.push(`${f} lacks ${p}`);
    for (const l of git('diff', '--numstat', 'HEAD', '--', ...Object.keys(need), 'docs/DECISIONS.md').split('\n').filter(Boolean)) {
      const [, removed, file] = l.split('\t');
      if (removed !== '0') bad.push(`${file}: ${removed} lines removed or changed; only add lines`);
    }
  },
};
if (!Object.hasOwn(commands, cmd ?? '')) { console.error('unknown command'); process.exit(2); }
commands[cmd]();
if (bad.length) { console.error(`ts9b-checks ${cmd} ${arg ?? ''} failed:\n${bad.map((b) => `  ${b}`).join('\n')}`); process.exit(1); }
console.log(`ts9b-checks ${cmd} ${arg ?? ''}: ok`);
