// The plan's checks of track TADP. Run from the repository root by the step gates and by builders:
//   node autobuild/steps/tadp-checks.mjs <command> [arguments]
// req <id>...           prints these requirements from autobuild/SPEC.md (reading aid)
// free                  the track changed only its own pure files and the lines for @erp/ads-signals, and none of
//                       them names @erp/ads or a file of TADS (free steps only)
// needs                 TADS (and so TADK and TADH) is in origin/main and in this checkout (waiting steps)
// list                  the brief of TADPS11c says that the chain session's list for Q41.1320 came
// scope                 only files the track may touch were changed since the plan
// tests <path>...       vitest on these files or folders: each exists and ran, nothing failed or skipped
// attacks --complete | --step <id> | --all   attack cases: the set itself; those of a step or all run as attackCase('<id>')
// save <step>           (builder) the full `pnpm verify` to its end, recorded with a hash of the changed code
// verified <step>       that record says exit 0, is of the code as it is now, and the report has its line
// reviewed <step>       (after a review) the report says which model reviewed; not Fable: a line in FABLE_OWED.md
// report <step> <l>...  the step report has a line that starts with each text
// proof <name>          a long measure: a recorded run on exactly this code counts, else it runs now
// clean                 no file outside autobuild/archive was deleted since origin/main
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SELF = 'node autobuild/steps/tadp-checks.mjs';
const TESTS = 'packages/server/test/advertising/policies';
const PLAN_COMMIT = '^autobuild: plan for erp-final-TADP';
const bad = [];
const need = (ok, text) => { if (!ok) bad.push(text); };
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const json = (f) => { try { return JSON.parse(read(f)); } catch { return null; } };
const lines = (t) => t.split('\n').filter(Boolean);
const hash = (x) => createHash('sha256').update(x).digest('hex');
const git = (...a) => {
  const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const inMain = (f) => spawnSync('git', ['cat-file', '-e', `origin/main:${f}`]).status === 0;
const walk = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : [])
  .flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const current = () => json('autobuild/state.json')?.current ?? null;
const steps = () => json('autobuild/plan.json')?.steps ?? [];
const stepId = (id) => { if (!steps().some((s) => s.id === id)) throw new Error(`"${id}" is no step of the plan`); return id; };

const working = () => lines(git('status', '--porcelain', '--untracked-files=all', '--no-renames')).map((l) => l.slice(3));
/** What the track changed itself since `ab.mjs init`: its own commits and the working tree, no merges. */
function changed() {
  const first = lines(git('log', '--format=%H', `--grep=${PLAN_COMMIT}`)).at(-1);
  if (!first) throw new Error('the plan commit of `ab.mjs init` is not in the history (shallow clone? git fetch --unshallow origin)');
  const mine = lines(git('log', '--first-parent', '--no-merges', '--format=', '--name-only', `${first}..HEAD`));
  return [...new Set([...mine, ...working()])].sort();
}
/** Hash per changed code file; documents and the run's own files do not count. */
const code = () => Object.fromEntries(changed()
  .filter((f) => !/^(docs|autobuild)\//.test(f) && !f.endsWith('.md'))
  .map((f) => [f, existsSync(f) && statSync(f).isFile() ? hash(readFileSync(f)) : null]));
/** One hash of all code of the checkout, whoever wrote it. */
function tree() {
  const where = ['packages', 'tools', 'templates', 'apps', 'package.json', 'pnpm-lock.yaml', 'vitest.config.ts'];
  const all = new Map(lines(git('ls-files', '-s', '--', ...where)).map((l) => { const [m, f] = l.split('\t'); return [f, m.split(' ')[1]]; }));
  for (const f of working()) if (where.some((w) => f === w || f.startsWith(`${w}/`))) {
    if (existsSync(f) && statSync(f).isFile()) all.set(f, git('hash-object', '--', f).trim()); else all.delete(f);
  }
  return hash(JSON.stringify([...all].filter(([f]) => !f.endsWith('.md')).sort(([a], [b]) => (a < b ? -1 : 1))));
}

const OWN = [
  /^packages\/server\/(src|test)\/advertising\/policies\//,
  /^packages\/server\/src\/advertising\/(pace|refresh-port)\.ts$/,
  /^packages\/server\/test\/advertising\/(pace|refresh-port)\.test\.ts$/,
];
const DEPENDENCY = [/^\.dependency-cruiser\.cjs$/, /^packages\/server\/package\.json$/, /^pnpm-lock\.yaml$/];
const PAPERS = [
  /^docs\/(ARCHITECTURE|DECISIONS)\.md$/,
  /^autobuild\/(plan\.json|state\.json|kpi\.json|SPEC\.md|PLAN_NOTES\.md|PLAN_REVIEW\.md|FABLE_OWED\.md|FINDINGS\.md|UI_DEFERRED\.md)$/,
  /^autobuild\/(steps|reports|failed)\//,
];
const FREE = [...OWN, ...DEPENDENCY, ...PAPERS];
// The waiting steps: autobuild/SPEC.md, "Existing files the track edits", and what the shared lists ask.
const LATER = [
  /^packages\/server\/src\/advertising\/changes\//, /^packages\/server\/src\/advertising\/sync\/(structure|figures)\.ts$/,
  /^packages\/server\/src\/advertising\/plans\//, /^packages\/server\/src\/advertising\/(jobs|index)\.ts$/,
  /^packages\/server\/src\/advertising\/locales\//, /^packages\/server\/src\/(index|testing)\.ts$/, /^packages\/server\/src\/jobs\/index\.ts$/,
  /^packages\/server\/test\/(advertising|isolation|isolation-inputs|isolation-jobs|jobs|permissions)\//,
  /^packages\/config\/(src\/features\.ts$|test\/)/,
  /^packages\/db\/migrations\/(tenant|platform)\/413\d_[a-z_]+\.sql$/,
  /^packages\/db\/src\/(tenant-tables|platform-api|contract|index|ads-lists)\.ts$/, /^packages\/db\/src\/schema\/(tenant|platform)\.ts$/,
  /^packages\/db\/test\//, /^packages\/permissions\/test\//,
  /^packages\/api-contract-admin\/(src|test)\//, /^packages\/server-admin\/src\/(procedures\/(advertising\/|index\.ts$|delete\.ts$)|audit\.ts$|restore\/outside\.ts$)/,
  /^packages\/server-admin\/test\//, /^contracts\//, /^tools\/(ads|kpi|accept|test)\//, /^tools\/contract-(frozen|pending)\.json$/, /^package\.json$/,
  /^docs\/(HOWTO|RUNBOOK|THREAT_MODEL|BUILD_REPORT|HUMAN_TODO|KPI_LOG)\.md$/, /^docs\/acceptance\/suites\.json$/, /^THIRD_PARTY\.md$/,
];
const NEVER = /^packages\/server\/(src|test)\/advertising\/(transport|funds|planner|limits)\//;

const commands = {
  req(...ids) {
    const text = read('autobuild/SPEC.md');
    for (const id of ids) {
      const at = text.indexOf(`**${id} `);
      if (at < 0) { bad.push(`${id} is not in autobuild/SPEC.md`); continue; }
      const end = text.slice(at + 4).search(/\n\*\*Q41\.\d{4} |\n#{2,3} /);
      console.log(`${text.slice(at, end < 0 ? undefined : at + 4 + end).trim()}\n`);
    }
  },

  free() {
    const files = changed();
    for (const f of files) need(FREE.some((re) => re.test(f)), `${f}: a free step changes only the track's own pure files`);
    const mine = files.filter((f) => OWN.some((re) => re.test(f)) && /\.ts$/.test(f) && existsSync(f));
    for (const f of mine) {
      for (const [, name] of read(f).matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g)) {
        need(!/^@erp\/ads(\/|$)/.test(name), `${f} imports ${name}, which is not in main`);
        if (!name.startsWith('.')) continue;
        const to = join(f, '..', name);
        need(!/advertising\//.test(to) || OWN.some((re) => re.test(to)), `${f} imports ${to}, a file of TADS`);
      }
      if (f.startsWith('packages/server/src/')) need(!/\bDate\.now\b|\bnew Date\(\s*\)|\bMath\.random\b/.test(read(f)), `${f} reads the clock or chance`);
    }
    if (files.includes('packages/server/package.json')) need(!read('packages/server/package.json').includes('"@erp/ads"'), 'packages/server/package.json names @erp/ads');
  },

  needs() {
    const files = ['packages/ads/src/index.ts', ...['index', 'jobs', 'changes/claim', 'changes/journal', 'changes/record', 'sync/structure', 'sync/figures', 'plans/launch', 'transport/index']
      .map((f) => `packages/server/src/advertising/${f}.ts`)];
    for (const f of files) {
      need(inMain(f), `${f} is not in origin/main: TADS is not merged, so this step may not start (or a name changed: see TADPS01)`);
      need(existsSync(f), `${f} is not in this checkout: merge origin/main first`);
    }
  },

  list() {
    need(/^List: received /m.test(read('autobuild/steps/TADPS11c.md')),
      'the chain session has not sent the list for Q41.1320: this step may not start (the orchestrator enters it in the brief, line "List:")');
  },

  scope() {
    for (const f of changed()) need(!NEVER.test(f) && [...FREE, ...LATER].some((re) => re.test(f)), `${f} is not a file of this track`);
  },

  tests(...paths) {
    const out = `.tmp/tadp-tests-${process.pid}.json`;
    mkdirSync('.tmp', { recursive: true });
    const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...paths, '--reporter=default', '--reporter=json', `--outputFile.json=${out}`], { stdio: 'inherit' });
    const ran = (json(out)?.testResults ?? []).map((x) => ({ ...x, file: relative(process.cwd(), x.name) }));
    rmSync(out, { force: true });
    need(paths.length > 0, 'tests <path>...');
    need(r.status === 0, `vitest ended with ${r.status}`);
    for (const p of paths) need(existsSync(p) && ran.some((x) => x.file === p || x.file.startsWith(`${p.replace(/\/$/, '')}/`)), `${p}: ${existsSync(p) ? 'no test ran' : 'does not exist'}`);
    for (const x of ran.filter((y) => /advertising|ads-/.test(y.file) || paths.includes(y.file))) {
      need(x.assertionResults.length > 0, `${x.file} has no test`);
      for (const a of x.assertionResults) need(a.status === 'passed', `${x.file}: "${a.fullName}" is ${a.status}`);
    }
  },

  attacks(mode, id) {
    const cases = json(`${TESTS}/cases/attacks.json`)?.cases ?? [];
    const plan = steps();
    if (mode === '--complete') {
      need(cases.length >= 25, `${cases.length} attack cases, at least 25 expected`);
      need(new Set(cases.map((c) => c.id)).size === cases.length, 'an id stands twice');
      for (const c of cases) {
        const s = plan.find((x) => x.id === c.step);
        need(s?.checks.some((k) => (k.cmd ?? k).includes(`attacks --step ${c.step}`)), `${c.id}: step "${c.step}" is no step whose checks run attacks --step`);
      }
      return;
    }
    if (mode !== '--all' && mode !== '--step') throw new Error('attacks --complete | --step <id> | --all');
    const roots = ['packages/server/test', 'packages/server-admin/test', 'packages/db/test', 'packages/permissions/test', 'tools/test', 'tools/kpi'];
    const text = roots.flatMap(walk).filter((f) => /\.tsx?$/.test(f)).map(read).join('\n');
    const run = new Set([...text.matchAll(/attackCase\(\s*'([^']+)'/g)].map((m) => m[1]));
    const wanted = cases.filter((c) => mode === '--all' || c.step === stepId(id));
    need(cases.length > 0, 'no attack cases');
    for (const c of wanted) need(run.has(c.id), `attack case ${c.id} is run by no test`);
    console.log(`attack cases: ${cases.length}, asked for ${wanted.length}`);
  },

  save(id) {
    stepId(id);
    const out = `autobuild/reports/${id}.verify.json`;
    const vitest = '.tmp/verify/vitest.json';
    for (const f of [out, vitest]) rmSync(f, { force: true });
    for (const d of ['.tmp', 'autobuild/reports']) mkdirSync(d, { recursive: true });
    const before = code();
    const at = Date.now();
    const r = spawnSync('sh', ['-c', `pnpm verify > .tmp/tadp-verify-${id}.log 2>&1`]);
    const seconds = Math.round((Date.now() - at) / 1000);
    const j = json(vitest);
    const failed = (j?.testResults ?? []).filter((x) => x.status !== 'passed').map((x) => relative(process.cwd(), x.name));
    need(r.status === 0, `pnpm verify ended with ${r.status} after ${seconds} s; failed: ${failed.join(', ') || 'see the log'} (.tmp/tadp-verify-${id}.log)`);
    need(JSON.stringify(before) === JSON.stringify(code()), 'code changed while it ran: run it again');
    if (bad.length) return;
    writeFileSync(out, `${JSON.stringify({ step: id, at: new Date(at).toISOString(), exit: 0, seconds, files: j?.testResults?.length ?? 0, tests: j?.numTotalTests ?? 0, code: before }, null, 1)}\n`);
    console.log(`Verify: exit 0 in ${seconds} s (${j?.testResults?.length ?? 0} test files)`);
  },

  verified(id) {
    stepId(id);
    const x = json(`autobuild/reports/${id}.verify.json`);
    if (!x) { bad.push(`no record of a full run: the builder runs "${SELF} save ${id}"`); return; }
    need(x.step === id && x.exit === 0 && x.files > 1000, `the record is not a full green run: ${x.step}, exit ${x.exit}, ${x.files} test files`);
    need(new RegExp(`^[\\s>*_\`-]*Verify: exit 0 in ${x.seconds} s`, 'm').test(read(`autobuild/reports/${id}.md`)), `the report lacks the line "Verify: exit 0 in ${x.seconds} s"`);
    const now = code();
    const differs = [...new Set([...Object.keys(now), ...Object.keys(x.code)])].filter((f) => now[f] !== x.code[f]);
    if (!differs.length) return;
    if (current()?.id !== id || current()?.phase !== 'review') { bad.push(`the code changed after the full run (${differs.join(', ')}): run save again`); return; }
    const review = read(`autobuild/reports/${id}.review.md`);
    need(/^Changed after the full run:/m.test(review) && differs.every((f) => review.includes(f)), `the review report lacks "Changed after the full run:" with ${differs.join(', ')}`);
  },

  reviewed(id) {
    need(steps().find((s) => s.id === stepId(id)).fable_review === true, `${id} has no fable_review in the plan`);
    if (current()?.id !== id || current()?.phase !== 'review') { console.log('asked for after the review'); return; }
    const by = /^Reviewed on:\s*(\S.*)$/m.exec(read(`autobuild/reports/${id}.review.md`))?.[1];
    need(by, 'the review report lacks the line "Reviewed on: <the model you run on>"');
    if (by && !/fable/i.test(by)) need(lines(read('autobuild/FABLE_OWED.md')).some((l) => l.startsWith(`| TADP | ${id} |`)), `reviewed on ${by}: autobuild/FABLE_OWED.md lacks the line "| TADP | ${id} | ..."`);
  },

  report(id, ...starts) {
    const t = read(`autobuild/reports/${stepId(id)}.md`).split('\n').map((l) => l.replace(/^[\s>*_`#-]+/, ''));
    for (const s of starts) need(t.some((l) => l.startsWith(s)), `the report of ${id} has no line "${s}"`);
  },

  proof(name) {
    const tool = 'node tools/kpi/ads-policies.mjs --only';
    const runs = {
      KAD1: 'node tools/kpi/ads-kernel.mjs --gate', KAD2: 'node tools/kpi/ads-server.mjs --only KAD2 --gate',
      KAD6: `${tool} KAD6 --gate`, KAD6a: `${tool} KAD6a --gate`, 'KAD6a-planted': `${tool} KAD6a --plant all --gate`,
      KAD6b: `${tool} KAD6b --gate`, KAD6c: `${tool} KAD6c --gate`, KAD6d: `${tool} KAD6d --gate`, KAD6e: `${tool} KAD6e --gate`,
    };
    if (!Object.hasOwn(runs, name ?? '')) throw new Error(`proof ${Object.keys(runs).join('|')}`);
    const file = `autobuild/reports/proof/${name}.json`;
    const now = tree();
    const old = json(file);
    if (old?.exit === 0 && old.tree === now) { console.log(`${name}: exit 0 in ${old.seconds} s, recorded ${old.at} on exactly this code`); return; }
    const at = Date.now();
    const r = spawnSync('sh', ['-c', runs[name]], { stdio: 'inherit' });
    const seconds = Math.round((Date.now() - at) / 1000);
    rmSync(file, { force: true });
    need(r.status === 0, `${runs[name]} ended with ${r.status} after ${seconds} s`);
    need(tree() === now, 'code changed while it ran: run it again');
    if (bad.length) return;
    mkdirSync('autobuild/reports/proof', { recursive: true });
    writeFileSync(file, `${JSON.stringify({ name, at: new Date(at).toISOString(), exit: 0, seconds, tree: now }, null, 1)}\n`);
  },

  clean() {
    const gone = git('diff', '--name-status', '--diff-filter=D', 'origin/main...HEAD', '--', '.', ':!autobuild/archive').trim();
    need(gone === '', `files deleted since origin/main:\n${gone}`);
  },
};

const [name, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, name ?? '')) {
  console.error(`usage: ${SELF} ${Object.keys(commands).join('|')} [arguments]`);
  process.exit(2);
}
try { commands[name](...args); } catch (e) { bad.push(e.message); }
if (bad.length) { console.error(`tadp-checks ${name}: FAILED\n- ${bad.join('\n- ')}`); process.exit(1); }
if (name !== 'req') console.log(`tadp-checks ${name}: ok`);
