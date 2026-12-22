// The plan's checks of track TADP. Run from the repository root by the step gates and by builders:
//   node autobuild/steps/tadp-checks.mjs <command> [arguments]
// req <id>...           prints these requirements from autobuild/SPEC.md (reading aid)
// free                  the track changed only its own pure files and the lines for @erp/ads-signals, and none of
//                       them names @erp/ads or a file of TADS (free steps only)
// needs [main|files]     TADS, TADK and TADH are in origin/main and in this checkout; main: only in origin/main (the
//                       orchestrator, before the first waiting step); files: and every file of TADS the briefs name
// scope                 only files the track may touch were changed since the plan
// tests <path>...       vitest on these files or folders: each exists and ran, nothing failed or skipped
// frozen                every case and case helper of the commit before the step is unchanged, but for ids a new line of
//                       docs/DECISIONS.md names; and this file is the one of the last plan or replan commit
// attacks --complete | --step <id> | --all   attack cases: the set itself; those of a step, run as attackCase('<id>') in a
//                       test file its gate names; all of them, anywhere
// save <step>           (builder) the full `pnpm verify` to its end, recorded with a hash of the changed code
// verified <step>       that record says exit 0, is of the code as it is now, and the report has its line
// reviewed <step>|--all (after a review) it ran on Fable, or FABLE_OWED.md has its line with a reason; --all: so did every
//                       step of the plan with fable_review, and none of those reviews was dropped
// touched <step>|--list the step changed a file a Fable review had read: FABLE_OWED.md has its line; --list: all such changes
// report <step> <l>...  the step report has a line that starts with each text
// proof <name>          a long measure: a recorded run on this code counts, else it runs now
// clean                 no file outside autobuild/archive was deleted since origin/main
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SCRIPT = 'autobuild/steps/tadp-checks.mjs';
const SELF = `node ${SCRIPT}`;
const TESTS = 'packages/server/test/advertising/policies';
const PLAN_COMMIT = '^autobuild: plan for erp-final-TADP';
const bad = [];
const need = (ok, text) => { if (!ok) bad.push(text); };
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const json = (f) => { try { return JSON.parse(read(f)); } catch { return null; } };
const lines = (t) => t.split('\n').filter(Boolean);
/** The text without comments; `//` after a colon is an address. */
const bare = (t) => t.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
const sorted = (x) => (Array.isArray(x) ? x.map(sorted) : x && typeof x === 'object'
  ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x);
const hash = (x) => createHash('sha256').update(x).digest('hex');
const git = (...a) => {
  const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const at = (commit, f) => { const r = spawnSync('git', ['show', `${commit}:${f}`], { encoding: 'utf8', maxBuffer: 1 << 26 }); return r.status === 0 ? r.stdout : null; };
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
/**
 * One hash of all code of the checkout, whoever wrote it. Unit tests and the attack list change no measure of ours; for K1,
 * K2, K4 and K6 the tests are the measure, so there they count (`strict`).
 */
function tree(strict) {
  const where = ['packages', 'tools', 'templates', 'apps', 'package.json', 'pnpm-lock.yaml', 'vitest.config.ts'];
  const all = new Map(lines(git('ls-files', '-s', '--', ...where)).map((l) => { const [m, f] = l.split('\t'); return [f, m.split(' ')[1]]; }));
  for (const f of working()) if (where.some((w) => f === w || f.startsWith(`${w}/`))) {
    if (existsSync(f) && statSync(f).isFile()) all.set(f, git('hash-object', '--', f).trim()); else all.delete(f);
  }
  return hash(JSON.stringify([...all].filter(([f]) => !f.endsWith('.md') && (strict || !/\.test\.tsx?$|\/attacks\.json$/.test(f))).sort(([a], [b]) => (a < b ? -1 : 1))));
}

const OWN = [
  /^packages\/server\/(src|test)\/advertising\/policies\//,
  /^packages\/server\/src\/advertising\/(pace|refresh-port)\.ts$/,
  /^packages\/server\/test\/advertising\/(pace|refresh-port)\.test\.ts$/,
];
const DEPENDENCY = [/^\.dependency-cruiser\.cjs$/, /^packages\/server\/package\.json$/, /^pnpm-lock\.yaml$/];
const PAPERS = [
  /^docs\/(ARCHITECTURE|DECISIONS|HUMAN_TODO)\.md$/,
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
  /^docs\/(HOWTO|RUNBOOK|THREAT_MODEL|BUILD_REPORT|KPI_LOG)\.md$/, /^docs\/acceptance\/suites\.json$/, /^THIRD_PARTY\.md$/,
];
const NEVER = /^packages\/server\/(src|test)\/advertising\/(transport|funds|planner|limits)\//;

// What the briefs use of TADS; corrected by the orchestrator from TADPS01's report.
const TADS_FILES = ['jobs', 'share-port', 'core/clock', 'changes/claim', 'changes/journal', 'changes/record', 'sync/structure', 'sync/figures', 'plans/launch']
  .map((f) => `packages/server/src/advertising/${f}.ts`);

const owedLine = (id) => lines(read('autobuild/FABLE_OWED.md')).find((l) => l.startsWith(`| TADP | ${id} |`));
const onFable = (f) => /^(claude-)?fable\b/i.test(/^[\s>*_`#-]*Reviewed on:[\s*_`]*(\S.*)$/m.exec(read(f))?.[1] ?? '');
/** Files a Fable review has read: the product files the commits of the step touched. */
const PRODUCT = /advertising\/.*\.ts$|migrations\/.*\.sql$/;
const product = (f) => PRODUCT.test(f) && !/\/test\//.test(f);
const commitsOf = (id) => lines(git('log', '--format=%H', `--grep=^${id}: `));
const filesOf = (commits) => new Set(commits.flatMap((c) => lines(git('show', '--format=', '--name-only', c))).filter(product));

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
      for (const [, name] of bare(read(f)).matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g)) {
        need(!/^@erp\/ads(\/|$)/.test(name), `${f} imports ${name}, which is not in main`);
        if (!name.startsWith('.')) continue;
        const to = join(f, '..', name);
        need(!/advertising\//.test(to) || OWN.some((re) => re.test(to)), `${f} imports ${to}, a file of TADS`);
      }
      if (f.startsWith('packages/server/src/')) need(!/\bDate\.now\b|\bnew Date\(\s*\)|\bMath\.random\b/.test(bare(read(f))), `${f} reads the clock or chance`);
    }
    if (files.includes('packages/server/package.json')) need(!read('packages/server/package.json').includes('"@erp/ads"'), 'packages/server/package.json names @erp/ads');
  },

  needs(mode = '') {
    if (!['', 'main', 'files'].includes(mode)) throw new Error('needs [main|files]');
    const has = (f) => inMain(f) && (mode === 'main' || existsSync(f));
    const where = mode === 'main' ? 'origin/main (git fetch origin first)' : 'origin/main and this checkout';
    need(has('packages/ads/src/index.ts'), `TADK (packages/ads) is not in ${where}`);
    need(has('packages/server/src/advertising/transport/index.ts'), `TADH (advertising/transport) is not in ${where}`);
    need(has('packages/server/src/advertising/index.ts'), `TADS (advertising/index.ts) is not in ${where}`);
    if (mode === 'files' && !bad.length) for (const f of TADS_FILES) need(has(f), `${f} is not in ${where}: see "TADP: names that differ from the spec"`);
  },

  frozen() {
    const dir = `${TESTS}/cases`;
    const base = current()?.base ?? 'HEAD';
    const was = new Set((at(base, 'docs/DECISIONS.md') ?? '').split('\n'));
    const news = read('docs/DECISIONS.md').split('\n').filter((l) => l.startsWith('- ') && !was.has(l));
    const named = (id) => news.some((l) => new RegExp(`(^|[^\\w-])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w-])`).test(l));
    let n = 0;
    for (const f of lines(git('ls-tree', '-r', '--name-only', base, '--', dir))) {
      const name = f.slice(dir.length + 1);
      const old = at(base, f);
      if (!f.endsWith('.json')) { need(read(f) === old || named(name), `${f} was changed without a line in docs/DECISIONS.md that names ${name}`); continue; }
      const now = new Map((json(f)?.cases ?? []).map((c) => [c.id, JSON.stringify(sorted(c))]));
      for (const c of JSON.parse(old).cases) { n += 1; need(now.get(c.id) === JSON.stringify(sorted(c)) || named(c.id), `${name}: case ${c.id} was ${now.has(c.id) ? 'changed' : 'removed'} without a line in docs/DECISIONS.md that names it`); }
    }
    const planned = lines(git('log', '-1', '--format=%H', `--grep=${PLAN_COMMIT}`, '--grep=^autobuild: replan$'))[0];
    need(planned && at(planned, SCRIPT) === read(SCRIPT), `${SCRIPT} is not the one of the last plan or replan commit`);
    console.log(`${n} cases compared with ${base.slice(0, 9)}`);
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
    const cmds = (x) => (x?.checks ?? []).map((k) => k.cmd ?? k);
    const asks = plan.filter((x) => cmds(x).some((k) => k.includes(`attacks --step ${x.id}`))).map((x) => x.id);
    const tests = (files) => files.filter((f) => /\.test\.tsx?$/.test(f)).map((f) => bare(read(f))).join('\n');
    need(cases.length > 0, 'no attack cases');
    if (mode === '--complete') {
      need(cases.length >= 30, `${cases.length} attack cases, at least 30 expected`);
      need(new Set(cases.map((c) => c.id)).size === cases.length, 'an id stands twice');
      for (const c of cases) need(asks.includes(c.step), `${c.id}: step "${c.step}" is no step whose checks run attacks --step`);
      for (const x of asks) need(cases.some((c) => c.step === x), `${x} runs attacks --step and has no case`);
      return;
    }
    let text = '';
    if (mode === '--all') text = tests(['packages/server/test', 'packages/server-admin/test', 'packages/db/test', 'packages/permissions/test', 'tools/kpi/test'].flatMap(walk));
    else if (mode === '--step') {
      const run = cmds(plan.find((x) => x.id === stepId(id))).find((k) => k.includes('tadp-checks.mjs tests '))?.split(' tests ')[1].split(' ') ?? [];
      text = tests(run.flatMap((f) => (existsSync(f) && statSync(f).isDirectory() ? walk(f) : [f])));
    } else throw new Error('attacks --complete | --step <id> | --all');
    const run = new Set([...text.matchAll(/attackCase\(\s*'([^']+)'/g)].map((m) => m[1]));
    const wanted = cases.filter((c) => mode === '--all' || c.step === id);
    for (const c of wanted) need(run.has(c.id), `attack case ${c.id} is run by no test${mode === '--step' ? ' the gate of this step names' : ''}`);
    for (const x of run) need(cases.some((c) => c.id === x), `attackCase('${x}') names no case`);
    console.log(`attack cases: ${cases.length}, asked for ${wanted.length}`);
  },

  save(id) {
    stepId(id);
    const out = `autobuild/reports/${id}.verify.json`;
    const vitest = '.tmp/verify/vitest.json';
    for (const f of [out, vitest]) rmSync(f, { force: true });
    for (const d of ['.tmp', 'autobuild/reports']) mkdirSync(d, { recursive: true });
    const before = code();
    const start = Date.now();
    const r = spawnSync('sh', ['-c', `pnpm verify > .tmp/tadp-verify-${id}.log 2>&1`]);
    const seconds = Math.round((Date.now() - start) / 1000);
    const j = json(vitest);
    const failed = (j?.testResults ?? []).filter((x) => x.status !== 'passed').map((x) => relative(process.cwd(), x.name));
    need(r.status === 0, `pnpm verify ended with ${r.status} after ${seconds} s; failed: ${failed.join(', ') || 'see the log'} (.tmp/tadp-verify-${id}.log)`);
    need(JSON.stringify(before) === JSON.stringify(code()), 'code changed while it ran: run it again');
    if (bad.length) return;
    writeFileSync(out, `${JSON.stringify({ step: id, at: new Date(start).toISOString(), exit: 0, seconds, files: j?.testResults?.length ?? 0, tests: j?.numTotalTests ?? 0, code: before }, null, 1)}\n`);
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
    const now = current();
    const reason = (l) => /\d{1,3}\s?%|\breset\b/i.test(l ?? '');
    const check = (x, own) => {
      if ((!own && onFable(`autobuild/reports/${x}.fable.md`)) || onFable(`autobuild/reports/${x}.review.md`)) return;
      need(reason(owedLine(x)), `${x}: no review on Fable; autobuild/FABLE_OWED.md needs a line "| TADP | ${x} | ..." with a usage reading (74 %) or a reset time`);
    };
    if (id === '--all') {
      const done = json('autobuild/state.json')?.steps ?? {};
      for (const s of steps().filter((x) => x.fable_review && x.id !== now?.id)) {
        if (done[s.id]?.status !== 'done') continue;
        need(done[s.id].review !== 'dropped', `${s.id}: its review was dropped, so nobody has reviewed it`);
        check(s.id, false);
      }
      return;
    }
    need(steps().find((s) => s.id === stepId(id)).fable_review === true, `${id} has no fable_review in the plan`);
    if (now?.id !== id || now?.phase !== 'review') { console.log('asked for after the review'); return; }
    need(/^[\s>*_`#-]*Reviewed on:/m.test(read(`autobuild/reports/${id}.review.md`)), 'the review report lacks the line "Reviewed on: <the model you run on>"');
    // The third review starts from scratch: what an earlier one on Fable changed was taken out.
    check(id, now.review_try === 3);
  },

  touched(id) {
    const done = json('autobuild/state.json')?.steps ?? {};
    const seen = steps().filter((s) => s.fable_review && s.id !== id && done[s.id]?.status === 'done');
    if (id === '--list') {
      for (const s of seen) {
        const own = commitsOf(s.id);
        for (const f of filesOf(own)) for (const l of lines(git('log', '--first-parent', '--no-merges', '--format=%h %s', `${own[0]}..HEAD`, '--', f))) console.log(`${s.id} ${f}: ${l}`);
      }
      return;
    }
    const base = current()?.id === stepId(id) ? current().base : 'HEAD';
    const mine = new Set([...lines(git('diff', '--name-only', base)), ...working()].filter(product));
    const hit = seen.flatMap((s) => [...filesOf(commitsOf(s.id))].filter((f) => mine.has(f)).map((f) => `${f} (${s.id})`));
    if (!hit.length) return;
    console.log(`changed after a Fable review: ${hit.join(', ')}`);
    if (steps().find((s) => s.id === id).fable_review || current()?.phase !== 'review') return;
    need(/changed after its Fable review/i.test(owedLine(id) ?? ''), `autobuild/FABLE_OWED.md needs a line "| TADP | ${id} | ... changed after its Fable review: <file> ..."`);
  },

  report(id, ...starts) {
    const t = read(`autobuild/reports/${stepId(id)}.md`).split('\n').map((l) => l.replace(/^[\s>*_`#-]+/, ''));
    for (const s of starts) need(t.some((l) => l.startsWith(s)), `the report of ${id} has no line "${s}"`);
  },

  proof(name) {
    const tool = 'node tools/kpi/ads-policies.mjs --only';
    const runs = {
      KAD1: 'node tools/kpi/ads-kernel.mjs --gate', KAD2: 'node tools/kpi/ads-server.mjs --only KAD2 --gate',
      'KAD2-planted': 'node tools/kpi/ads-server.mjs --only KAD2 --plant all --histories 100 --gate',
      K1: 'pnpm kpi:k1 --gate', K2: 'pnpm kpi:k2 --gate', K4: 'pnpm kpi:k4 --gate', K6: 'pnpm kpi:k6 --gate',
      KAD6: `${tool} KAD6 --gate`, KAD6a: `${tool} KAD6a --gate`, 'KAD6a-planted': `${tool} KAD6a --plant all --gate`,
      KAD6b: `${tool} KAD6b --gate`, KAD6c: `${tool} KAD6c --gate`, KAD6d: `${tool} KAD6d --gate`, KAD6e: `${tool} KAD6e --gate`,
    };
    if (!Object.hasOwn(runs, name ?? '')) throw new Error(`proof ${Object.keys(runs).join('|')}`);
    const file = `autobuild/reports/proof/${name}.json`;
    const strict = /^K\d$/.test(name);
    const now = tree(strict);
    const old = json(file);
    if (old?.exit === 0 && old.tree === now) { console.log(`${name}: exit 0 in ${old.seconds} s, recorded ${old.at} on this code`); return; }
    const start = Date.now();
    const r = spawnSync('sh', ['-c', runs[name]], { stdio: 'inherit' });
    const seconds = Math.round((Date.now() - start) / 1000);
    rmSync(file, { force: true });
    need(r.status === 0, `${runs[name]} ended with ${r.status} after ${seconds} s`);
    need(tree(strict) === now, 'code changed while it ran: run it again');
    if (bad.length) return;
    mkdirSync('autobuild/reports/proof', { recursive: true });
    writeFileSync(file, `${JSON.stringify({ name, at: new Date(start).toISOString(), exit: 0, seconds, tree: now }, null, 1)}\n`);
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
