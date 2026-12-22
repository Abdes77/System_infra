// The plan's checks of track TADS. Run from the repository root by the step gates and by builders:
//   node autobuild/steps/tads-checks.mjs <command> [arguments]
// req <id>...           prints the paragraphs of these requirements from autobuild/SPEC.md (reading aid)
// free                  no file of the track imports @erp/ads or advertising/transport (free steps only)
// needs <tadk|tadh>...  the named tracks are in origin/main and in this checkout (steps that need them)
// scope                 only files the track may touch were changed since the plan commit
// contract              advertising/wire.ts is autobuild/specs/part-41/wire.ts.txt byte for byte
// tests <path>...       `pnpm test` of these files or folders: each ran, all green, none of ours skipped
// attacks [<id>...|--all]  the named attack cases (or all) are run by a test, as `attackCase('<id>')`
// report <step> <l>...  the step report has a line that starts with each given text
// save <step>           (builder) runs the full `pnpm verify` to its end and records exit, time, counts and a hash of
//                       the changed code in autobuild/reports/<step>.verify.json
// verified <step>       that record says exit 0 and is of the code as it is now (or as the reviewer left it)
// owed <step>           after the review, autobuild/FABLE_OWED.md has the step's line
// clean                 no file outside autobuild/archive was deleted since origin/main
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SUM = 'c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3';
const SERVER = 'packages/server/src/advertising';
const TESTS = 'packages/server/test/advertising';
const STEP = /^TADSS\d\d[a-z]?$/;

const bad = [];
const need = (ok, text) => { if (!ok) bad.push(text); };
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const json = (f) => { try { return JSON.parse(read(f)); } catch { bad.push(`${f} is not JSON`); return null; } };
const git = (...a) => {
  const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const lines = (t) => t.split('\n').filter(Boolean);
const sum = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
/** Every file below a folder. */
const walk = (dir) => (existsSync(dir)
  ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
  : []);

/** The commit `ab.mjs init` made for this plan. */
const base = () => {
  const all = lines(git('log', '--format=%H', '--grep=^autobuild: plan for erp-final-TADS'));
  if (all.length === 0) throw new Error('no commit "autobuild: plan for erp-final-TADS" found (a shallow clone? git fetch --unshallow origin)');
  return all[all.length - 1];
};
/** Files the track itself changed since the plan: its own commits and the working tree, no merges. */
const changedFiles = () => {
  const files = new Set(lines(git('log', '--first-parent', '--no-merges', '--format=', '--name-only', `${base()}..HEAD`)));
  for (const l of lines(git('status', '--porcelain', '--untracked-files=all', '--no-renames'))) files.add(l.slice(3));
  return [...files].sort();
};
/** SHA-256 per changed code file; documents and the run's own files do not count. */
const codeFiles = () => {
  const out = {};
  for (const f of changedFiles()) {
    if (/^(docs|autobuild)\//.test(f) || f.endsWith('.md')) continue;
    out[f] = existsSync(f) && statSync(f).isFile() ? sum(f) : null;
  }
  return out;
};
const hashOf = (files) => createHash('sha256').update(JSON.stringify(files)).digest('hex');

// What the track may touch (autobuild/SPEC.md, "Existing files the track edits", and the plan's additions).
const ALLOWED = [
  /^packages\/server\/src\/advertising\/(?!transport\/|funds\/)/,
  /^packages\/server\/src\/advertising\/transport\/wire-types\.ts$/,
  /^packages\/server\/test\/advertising\/(?!transport\/|funds\/)/,
  /^packages\/server\/test\/advertising\/transport\/wire-types\.test\.ts$/,
  /^packages\/server\/src\/procedures\/(advertising\/|index\.ts$)/,
  /^packages\/server\/src\/(index|testing)\.ts$/, /^packages\/server\/src\/jobs\/index\.ts$/,
  /^packages\/server\/src\/notifications\/locales\/en\.json$/,
  /^packages\/server\/test\/(isolation|isolation-inputs|isolation-jobs|permissions|billing-stage|notifications|jobs)\//,
  /^packages\/server\/package\.json$/, /^\.dependency-cruiser\.cjs$/, /^pnpm-lock\.yaml$/, /^\.env\.example$/,
  /^packages\/api-contract\/src\/(contract\/(advertising\/|index\.ts$)|schemas\/(advertising|index)\.ts$|index\.ts$)/,
  /^packages\/api-contract\/test\//, /^contracts\//,
  /^packages\/api-contract-admin\/(src\/(advertising\/|contract\.ts$|roles\.ts$|index\.ts$)|test\/)/,
  /^packages\/server-admin\/src\/(procedures\/(advertising\/|index\.ts$|tenants\.ts$|delete\.ts$)|audit\.ts$|fleet\/|restore\/outside\.ts$)/,
  /^packages\/server-admin\/test\//,
  /^packages\/jobs\/(src\/(registry|schedules|index)\.ts$|test\/)/,
  /^packages\/db\/migrations\/(tenant|platform)\/411\d_[a-z_]+\.sql$/,
  /^packages\/db\/src\/(tenant-tables|platform-api|contract)\.ts$/, /^packages\/db\/src\/schema\/(tenant|platform)\.ts$/,
  /^packages\/db\/test\//, /^packages\/permissions\/test\/matrix\//, /^packages\/i18n\/locales\/(en|ar-XB)\.json$/,
  /^tools\/(ads|kpi|seed|accept)\//, /^tools\/test\//, /^vitest\.config\.ts$/, /^package\.json$/,
  /^tools\/contract-(frozen|pending)\.json$/, /^THIRD_PARTY\.md$/,
  /^docs\/(ARCHITECTURE|HOWTO|RUNBOOK|THREAT_MODEL|DECISIONS|BUILD_REPORT|HUMAN_TODO|KPI_LOG)\.md$/, /^docs\/acceptance\/suites\.json$/,
  /^autobuild\/(plan\.json|state\.json|kpi\.json|SPEC\.md|PLAN_REVIEW\.md|FABLE_OWED\.md|FINDINGS\.md|UI_DEFERRED\.md|steps\/|reports\/|failed\/)/,
];

const commands = {
  req(...ids) {
    const text = read('autobuild/SPEC.md');
    for (const id of ids) {
      const at = text.indexOf(`**${id} `);
      if (at < 0) { bad.push(`${id} is not in autobuild/SPEC.md`); continue; }
      const rest = text.slice(at + 4);
      const end = rest.search(/\n\*\*Q41\.\d{4} |\n#{2,3} /);
      console.log(`${text.slice(at, end < 0 ? undefined : at + 4 + end).trim()}\n`);
    }
  },

  free() {
    const mine = [...walk(SERVER), ...walk(TESTS), ...walk('tools/ads'), ...walk('packages/api-contract/src/schemas'), ...walk('packages/api-contract-admin/src')]
      .filter((f) => /\.(ts|tsx|mjs)$/.test(f) && !/\/(transport|funds)\//.test(f));
    for (const f of mine) {
      need(!/from\s+['"]@erp\/ads(\/simulate)?['"]|import\(\s*['"]@erp\/ads(\/simulate)?['"]|from\s+['"][./]*[^'"]*advertising\/transport|from\s+['"]\.{1,2}\/(\.\.\/)*transport\//.test(read(f)),
        `${f} imports @erp/ads or advertising/transport: a free step may not`);
    }
    if (!existsSync('packages/ads')) need(!read('packages/server/package.json').includes('"@erp/ads"'), 'packages/server/package.json names @erp/ads');
  },

  needs(...tracks) {
    const files = {
      tadk: ['packages/ads/src/index.ts', 'packages/ads/src/budget.ts', 'packages/ads/src/simulate/index.ts', 'packages/ads/test/kad1/pipeline.ts'],
      tadh: ['packages/server/src/advertising/transport/index.ts', 'packages/server/src/advertising/transport/fake.ts', 'packages/db/migrations/platform/4101_ads_managers.sql'],
    };
    need(tracks.length > 0 && tracks.every((t) => Object.hasOwn(files, t)), 'needs tadk|tadh');
    for (const t of tracks) for (const f of files[t] ?? []) {
      need(spawnSync('git', ['cat-file', '-e', `origin/main:${f}`]).status === 0, `${f} is not in origin/main: ${t.toUpperCase()} is not merged, so this step may not start`);
      need(existsSync(f), `${f} is not in this checkout: merge origin/main first`);
    }
  },

  scope() {
    for (const f of changedFiles()) need(ALLOWED.some((re) => re.test(f)), `${f} is not a file of this track`);
  },

  contract() {
    need(sum('autobuild/specs/part-41/wire.ts.txt') === SUM, 'the contract file changed: stop and report');
    need(existsSync(`${SERVER}/wire.ts`) && sum(`${SERVER}/wire.ts`) === SUM, `${SERVER}/wire.ts is not the contract file`);
  },

  tests(...paths) {
    const out = `.tmp/tads-tests-${process.pid}.json`;
    mkdirSync('.tmp', { recursive: true });
    const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...paths, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`], { stdio: 'inherit' });
    const j = existsSync(out) ? json(out) : null;
    rmSync(out, { force: true });
    need(r.status === 0, `the tests ended with ${r.status}`);
    const ran = (j?.testResults ?? []).map((x) => ({ ...x, file: relative(process.cwd(), x.name) }));
    for (const p of paths) need(ran.some((x) => x.file === p || x.file.startsWith(`${p.replace(/\/$/, '')}/`)), `${p}: no test file ran`);
    for (const x of ran) {
      if (!/advertising|ads-|\/ads/.test(x.file)) continue;
      need(x.assertionResults.length > 0, `${x.file} has no test`);
      for (const a of x.assertionResults) need(a.status === 'passed', `${x.file}: "${a.fullName}" is ${a.status}`);
    }
  },

  attacks(...ids) {
    const dir = `${TESTS}/attacks`;
    const cases = walk(dir).filter((f) => f.endsWith('.json')).flatMap((f) => json(f)?.cases ?? []);
    need(cases.length > 0, `${dir} holds no case`);
    const known = new Set(cases.map((c) => c.id));
    const roots = [TESTS, 'packages/server/test/isolation', 'packages/server/test/isolation-jobs', 'packages/server/test/billing-stage', 'packages/permissions/test/matrix', 'packages/server-admin/test', 'packages/db/test', 'tools/ads', 'tools/test'];
    const text = roots.flatMap(walk).filter((f) => /\.tsx?$/.test(f) && !f.startsWith(`${dir}/`)).map(read).join('\n');
    const run = new Set([...text.matchAll(/attackCase\(\s*'([^']+)'/g)].map((m) => m[1]));
    for (const id of run) need(known.has(id), `attackCase('${id}') names no case`);
    const wanted = ids[0] === '--all' ? [...known] : ids;
    for (const id of wanted) { need(known.has(id), `no attack case ${id}`); need(run.has(id), `attack case ${id} is run by no test`); }
    console.log(`attack cases: ${cases.length}, run ${[...known].filter((id) => run.has(id)).length}, not yet: ${[...known].filter((id) => !run.has(id)).join(' ') || 'none'}`);
  },

  report(step, ...starts) {
    const t = read(`autobuild/reports/${step}.md`).split('\n').map((l) => l.replace(/^[\s>*_`-]+/, ''));
    for (const s of starts) need(t.some((l) => l.startsWith(s) && l.slice(s.length).replace(/[*_`\s]/g, '') !== ''), `autobuild/reports/${step}.md has no line "${s} ..." with an answer`);
  },

  save(step) {
    if (!STEP.test(step ?? '')) throw new Error('save <step id>');
    const out = `autobuild/reports/${step}.verify.json`;
    const vitest = '.tmp/verify/vitest.json';
    rmSync(out, { force: true });
    rmSync(vitest, { force: true });
    mkdirSync('.tmp', { recursive: true });
    mkdirSync('autobuild/reports', { recursive: true });
    const before = codeFiles();
    const at = Date.now();
    const r = spawnSync('sh', ['-c', `pnpm verify > .tmp/tads-verify-${step}.log 2>&1`]);
    const seconds = Math.round((Date.now() - at) / 1000);
    const j = existsSync(vitest) ? json(vitest) : null;
    const failed = (j?.testResults ?? []).filter((x) => x.status !== 'passed').map((x) => relative(process.cwd(), x.name));
    const same = hashOf(before) === hashOf(codeFiles());
    need(r.status === 0, `pnpm verify ended with ${r.status} after ${seconds} s; failed: ${failed.join(', ') || 'see the log'} (.tmp/tads-verify-${step}.log)`);
    need(same, 'code changed while it ran: run it again');
    const record = { step, at: new Date(at).toISOString(), exit: r.status, seconds, files: j?.testResults?.length ?? 0, tests: j?.numTotalTests ?? 0, failedTests: j?.numFailedTests ?? null, failedFiles: failed, hash: hashOf(before), code: before };
    if (same) writeFileSync(out, `${JSON.stringify(record, null, 1)}\n`);
    if (!bad.length) console.log(`Verify: exit 0 in ${seconds} s (${record.files} test files, ${record.tests} tests)`);
  },

  verified(step) {
    const f = `autobuild/reports/${step}.verify.json`;
    const x = existsSync(f) ? json(f) : null;
    if (!x) { bad.push(`${f} is missing: the builder runs "node autobuild/steps/tads-checks.mjs save ${step}"`); return; }
    need(x.step === step && x.exit === 0 && x.failedTests === 0, `${f}: exit ${x.exit}, failed tests ${x.failedTests}`);
    need(x.files > 1000, `${f}: only ${x.files} test files, so it is not a full run`);
    need(hashOf(x.code) === x.hash, `${f} was edited`);
    const line = /^[\s>*_`-]*Verify:[\s*_`]*exit 0 in ([0-9]+) s/m.exec(read(`autobuild/reports/${step}.md`));
    need(line && Number(line[1]) === x.seconds, `the report of ${step} lacks the line "Verify: exit 0 in ${x.seconds} s"`);
    const now = codeFiles();
    if (hashOf(now) === x.hash) return;
    const changed = [...new Set([...Object.keys(now), ...Object.keys(x.code)])].filter((k) => now[k] !== x.code[k]).sort();
    const current = existsSync('autobuild/state.json') ? json('autobuild/state.json')?.current : null;
    if (current?.id !== step || current?.phase !== 'review') {
      bad.push(`the code changed after the full run (${changed.join(', ')}): run save again`);
      return;
    }
    const review = read(`autobuild/reports/${step}.review.md`);
    need(/^Changed after the full run:/m.test(review), `the review report of ${step} lacks "Changed after the full run:"`);
    for (const k of changed) need(review.includes(k), `the review report of ${step} does not name ${k}`);
    console.log(`changed by the review after the full run (the next step's full run covers it): ${changed.join(', ')}`);
  },

  owed(step) {
    const current = existsSync('autobuild/state.json') ? json('autobuild/state.json')?.current : null;
    const has = lines(read('autobuild/FABLE_OWED.md')).some((l) => l.startsWith(`| TADS | ${step} |`));
    if (current?.id === step && current?.phase === 'review') need(has, `autobuild/FABLE_OWED.md has no line "| TADS | ${step} | ..." (the reviewer adds it)`);
    else console.log(`owed ${step}: ${has ? 'line present' : 'asked for after the review'}`);
  },

  clean() {
    const gone = git('diff', '--name-status', '--diff-filter=D', 'origin/main...HEAD', '--', '.', ':!autobuild/archive').trim();
    need(gone === '', `files deleted since origin/main:\n${gone}`);
  },
};

const [name, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, name ?? '')) {
  console.error(`usage: node autobuild/steps/tads-checks.mjs ${Object.keys(commands).join('|')} [arguments]`);
  process.exit(2);
}
try { commands[name](...args); } catch (e) { bad.push(e.message); }
if (bad.length) {
  console.error(`tads-checks ${name}: FAILED\n- ${bad.join('\n- ')}`);
  process.exit(1);
}
if (name !== 'req') console.log(`tads-checks ${name}: ok`);
