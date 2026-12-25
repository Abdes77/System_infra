// Checks of track TIMPR (`@erp/intake-files`), written by the planning agent. Builders do not edit
// files under autobuild/ (autobuild/RULES.md, builder rule 11), and every step of the plan protects
// this file. Run as `node autobuild/steps/timpr-checks.mjs <subcommand>`. Each exits 1 with one line per problem, or 0 with one short line.
//
//   report <id> [--if-outside]  the report's `Verify: exit 0` line and, in the build phase, that the copied
//                               vitest JSON is of a whole run made in this attempt and after the last change;
//                               --if-outside: only when the step changed code outside the package
//   shared            the shared lists only gained lines since the branch left main; packages/intake untouched
//   surface           entry, names, types word for word as design 14, default limits, the dependency fence, tests' form
//   bundle            every dependency loads by a static ESM import and survives an esbuild bundle that is run
//   red <groups...>   the cases exist in number and fail against the stub
//   frozen            the cases, fixtures, runner and this file are as TIMPRS02 and the plan left them (binds reviewers too)
//   tests <stage>     stage 1 to 7: the package's vitest run; every case of the groups built by then is a passing test; 7: also KIMP10
//   kimp10            `pnpm test packages/intake-files --reporter=default` prints the figures of KIMP10 at target
//   docs              the lines of Q40.31 and of the final report, and K6 against the branch's start (TIMPRS09)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(new URL('../..', import.meta.url).pathname);
const PKG = 'packages/intake-files';
const [cmd, ...rest] = process.argv.slice(2);
const bad = [];
const read = (rel) => (existsSync(join(root, rel)) ? readFileSync(join(root, rel), 'utf8') : '');
const run = (file, args) =>
  spawnSync(file, args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const git = (...args) => run('git', args);

/** A fresh checkout may hold only its own branch: fetch `origin/main` when it is missing. */
function needMain() {
  if (git('rev-parse', '--verify', '-q', 'origin/main').status === 0) return;
  git('fetch', '-q', '--no-tags', 'origin', 'main:refs/remotes/origin/main');
  if (git('rev-parse', '--verify', '-q', 'origin/main').status !== 0) bad.push('origin/main cannot be fetched');
}

/** Least number of cases of each group, `[fixed, hostile]`, and the stage that builds the group. */
const GROUPS = {
  kind: { stage: 3, min: [14, 4] },
  csv: { stage: 3, min: [12, 8] },
  xlsx: { stage: 4, min: [16, 12] },
  vcard: { stage: 5, min: [12, 4] },
  json: { stage: 5, min: [13, 7] },
  zip: { stage: 6, min: [12, 12] },
  limits: { stage: 7, min: [0, 16] },
  // Large inputs at the default limits: run only by the measuring worker of TIMPRS07, never as an `it`.
  heavy: { stage: 7, min: [0, 9], worker: true },
};
const FROZEN = ['fixtures', 'fixtures.test.ts', 'cases', 'make', 'make-fixtures.ts'].map((f) => `${PKG}/test/${f}`);
/** The test files a step adds: the builder's full run must hold them. */
const OWN = {
  TIMPRS01: ['imports.test.ts'],
  TIMPRS03a: ['budget.test.ts', 'archive.test.ts'],
  TIMPRS03ba: ['kind.test.ts', 'csv.test.ts'],
  TIMPRS04: ['xlsx.test.ts'],
  TIMPRS05: ['vcard.test.ts', 'json.test.ts'],
  TIMPRS06: ['zip.test.ts'],
  TIMPRS07: ['limits.test.ts', 'kimp10.test.ts'],
  TIMPRS08: ['kimp10.test.ts'],
  TIMPRS09: ['kimp10.test.ts'],
};
const LIMITS = {
  maxBytes: 52428800,
  maxUnpackedBytes: 524288000,
  maxEntries: 2000,
  maxTables: 200,
  maxRows: 250000,
  maxColumns: 500,
  maxCells: 5000000,
  maxCellChars: 100000,
};

/** The one JSON line of test/cases/status.ts for the named groups; `--count` runs no case. */
function status(groups, ...flags) {
  const r = run('node', [`${PKG}/test/cases/status.ts`, ...flags, ...groups]);
  if (r.status !== 0) {
    bad.push(`test/cases/status.ts exited ${r.status}: ${(r.stderr || '').trim().split('\n').slice(-3).join(' | ')}`);
    return {};
  }
  try {
    return JSON.parse(r.stdout.trim().split('\n').at(-1)).groups ?? {};
  } catch {
    bad.push('test/cases/status.ts did not print its JSON as the last line');
    return {};
  }
}

function counts(g, name, side, min) {
  const x = g?.[side];
  if (!x || !Number.isInteger(x.total) || !Array.isArray(x.passed) || !Array.isArray(x.failed)) {
    bad.push(`${name} ${side}: no { total, passed, failed } in the status`);
    return null;
  }
  if (x.total < min) bad.push(`${name} ${side}: ${x.total} cases, at least ${min} expected`);
  if (x.passed.length + x.failed.length !== x.total) bad.push(`${name} ${side}: passed and failed do not add up to ${x.total}`);
  return x;
}

const FIGURES = '.tmp/timpr-kimp10.json';
/** The figures the test of TIMPRS07 writes, against the targets; returns one line. */
function figures() {
  if (!existsSync(join(root, FIGURES))) {
    bad.push(`${FIGURES} was not written by the test run`);
    return '';
  }
  const { fixed: f = {}, hostile: h = {}, damaged: d = {} } = JSON.parse(read(FIGURES));
  const least = (i) => Object.values(GROUPS).reduce((n, g) => n + g.min[i], 0);
  if (!(f.total >= least(0)) || f.passed !== f.total) bad.push(`fixed: ${f.passed} of ${f.total}, at least ${least(0)} expected`);
  if (!(h.total >= least(1)) || h.passed !== h.total || h.overTime !== 0 || h.overMemory !== 0)
    bad.push(`hostile: ${h.passed} of ${h.total} (at least ${least(1)}), ${h.overTime} over their time, ${h.overMemory} over their memory`);
  if (!(d.files >= 2000) || d.exceptions !== 0 || d.overTime !== 0 || d.overMemory !== 0 || !(d.peakMb > 20) || !(d.slowestMs > 0))
    bad.push(`damaged: ${JSON.stringify(d)}`);
  return `fixed ${f.passed} of ${f.total}, hostile ${h.passed} of ${h.total}, damaged ${d.files}, slowest ${d.slowestMs} ms, peak ${d.peakMb} MB`;
}

/** Files that differ from `base` in the working tree, untracked ones included. */
function changedSince(base, ...paths) {
  const names = (r) => r.stdout.split('\n').filter(Boolean);
  return [
    ...names(git('diff', '--name-only', base, '--', ...paths)),
    ...names(git('ls-files', '--others', '--exclude-standard', '--', ...paths)),
  ];
}

/** The top-level `type` and `interface` declarations of a TypeScript text, without comments and white space. */
function declarations(source) {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const out = new Map();
  const re = /(?:^|\n)\s*(?:export\s+)?(type|interface)\s+(\w+)/g;
  for (const m of text.matchAll(re)) {
    let depth = 0;
    let i = m.index + m[0].length;
    for (; i < text.length; i++) {
      if (text[i] === '{') depth++;
      else if (text[i] === '}') {
        depth--;
        if (!depth && m[1] === 'interface') break;
      } else if (!depth && m[1] === 'type' && (text[i] === ';' || /^\n\s*(export|type|interface|import|const)\b/.test(text.slice(i, i + 80)))) break;
    }
    out.set(m[2], normal(`${m[1]} ${text.slice(m.index + m[0].length, i + 1)}`));
  }
  return out;
}
const normal = (t) => t.replace(/\s+/g, '').replace(/;}/g, '}').replace(/([=:])\|/g, '$1').replace(/,\)/g, ')').replace(/;$/, '');

/** The `ts` blocks of one section of the design. */
function designTypes(from, to) {
  const text = read('docs/design/part-40.md');
  const part = text.slice(text.indexOf(`### ${from}`), text.indexOf(`### ${to}`));
  return [...part.matchAll(/```ts\n([\s\S]*?)```/g)].map((m) => m[1]).join('\n');
}

const groupsAt = (stage) => Object.keys(GROUPS).filter((k) => GROUPS[k].stage <= stage);

function stageArg(min) {
  const n = Number(rest[0]);
  if (!Number.isInteger(n) || n < min || n > 7) {
    console.error(`timpr ${cmd}: stage ${min} to 7 expected`);
    process.exit(2);
  }
  return n;
}

function walk(rel) {
  if (!existsSync(join(root, rel))) return [];
  return readdirSync(join(root, rel), { withFileTypes: true }).flatMap((e) =>
    e.name === 'node_modules' ? [] : e.isDirectory() ? walk(`${rel}/${e.name}`) : [`${rel}/${e.name}`],
  );
}

let ok = 'ok';

if (cmd === 'report') {
  const id = rest[0];
  const state = JSON.parse(read('autobuild/state.json') || '{}');
  const cur = state.current?.id === id ? state.current : null;
  const outside = [':!packages/intake-files', ':!docs', ':!autobuild'];
  if (rest.includes('--if-outside') && !changedSince(cur?.base ?? 'HEAD', '.', ...outside).length) {
    console.log('timpr report: no code outside the package changed, no full run asked');
    process.exit(0);
  }
  if (!/^Verify: exit 0 in [0-9.,]+ s/m.test(read(`autobuild/reports/${id}.md`)))
    bad.push(`autobuild/reports/${id}.md has no line "Verify: exit 0 in <s> s" (a full pnpm verify run to its end)`);
  // A review may run in a new container without `.tmp`; the gate's own checks run again there.
  const file = `.tmp/timpr-verify-${id}.json`;
  if (cur?.phase !== 'review' && !existsSync(join(root, file))) bad.push(`${file} is missing: copy .tmp/verify/vitest.json there after the full pnpm verify`);
  else if (cur?.phase !== 'review') {
    const j = JSON.parse(read(file));
    const results = j.testResults ?? [];
    if (j.success !== true || j.numFailedTests !== 0 || j.numFailedTestSuites !== 0) bad.push(`${file}: success ${j.success}, ${j.numFailedTests} failed tests`);
    if (results.length < 200) bad.push(`${file}: only ${results.length} test files, this is not the whole suite`);
    for (const f of OWN[id] ?? [])
      if (!results.some((r) => String(r.name).endsWith(`/${PKG}/test/${f}`) && r.status === 'passed')) bad.push(`${file}: ${f} is not in it as passed`);
    if (!(j.startTime > 0)) bad.push(`${file}: no startTime`);
    if (cur?.issued_at && j.startTime < Date.parse(cur.issued_at)) bad.push(`${file}: the run began before this attempt was issued (${cur.issued_at})`);
    for (const f of changedSince(cur?.base ?? 'HEAD', '.', ':!docs', ':!autobuild')) {
      const st = statSync(join(root, f), { throwIfNoEntry: false });
      if (st?.isFile() && st.mtimeMs > j.startTime) bad.push(`${f} changed after the full run began: run pnpm verify again`);
    }
    for (const o of readdirSync(join(root, '.tmp')).filter((f) => /^timpr-verify-.*\.json$/.test(f) && `.tmp/${f}` !== file))
      if (JSON.parse(read(`.tmp/${o}`)).startTime === j.startTime) bad.push(`${file} is a copy of .tmp/${o}`);
  }
} else if (cmd === 'shared') {
  needMain();
  const base = git('merge-base', 'origin/main', 'HEAD').stdout.trim();
  if (!base) bad.push('no merge base with origin/main');
  else {
    for (const f of ['tools/checks/layout.mjs', 'tools/checks/pins.mjs', '.dependency-cruiser.cjs', 'pnpm-workspace.yaml']) {
      const [added, removed] = git('diff', '--numstat', base, '--', f).stdout.trim().split('\t');
      if (removed && removed !== '0') bad.push(`${f}: ${removed} lines removed or changed, only added lines are allowed`);
      if (!added) bad.push(`${f}: no line added`);
    }
    const intake = changedSince(base, 'packages/intake');
    if (intake.length) bad.push(`packages/intake belongs to track TIMPK, changed here: ${intake.slice(0, 3).join(', ')}`);
  }
} else if (cmd === 'surface') {
  const pkg = JSON.parse(read(`${PKG}/package.json`) || '{}');
  if (pkg.name !== '@erp/intake-files') bad.push('package name is not @erp/intake-files');
  if (JSON.stringify(pkg.exports) !== JSON.stringify({ '.': './src/index.ts' })) bad.push('exports must be only { ".": "./src/index.ts" }');
  for (const [k, v] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
    if (k.startsWith('@erp/')) bad.push(`package.json depends on the workspace package ${k}`);
    if (v !== 'catalog:') bad.push(`package.json: ${k} is not "catalog:"`);
  }
  for (const f of walk(`${PKG}/src`)) if (/(from|import|require\()\s*\(?['"]@erp\//.test(read(f))) bad.push(`${f} imports a workspace package`);
  const files = git('ls-files', '--cached', '--others', '--exclude-standard', '--', 'apps', 'packages', `:!${PKG}`).stdout.split('\n');
  for (const f of files) {
    if (f.endsWith('/package.json') && read(f).includes('"@erp/intake-files"')) bad.push(`${f} depends on the package`);
    else if (/\.[cm]?[jt]sx?$/.test(f) && /(from|import|require\()\s*\(?['"]@erp\/intake-files/.test(read(f))) bad.push(`${f} imports the package`);
  }
  // The fence: no folder may import the package, and the package may import no folder.
  const rules = new Set(createRequire(join(root, 'package.json'))('./.dependency-cruiser.cjs').forbidden.map((r) => r.name));
  const folders = new Set([...rules].flatMap((n) => /^not-allowed:(.+)->(.+)$/.exec(n)?.slice(1) ?? []));
  folders.delete('intake-files');
  for (const must of ['client', 'admin', 'portal', 'worker', 'blocks', 'ui', 'builder', 'server', 'script-sdk']) if (!folders.has(must)) bad.push(`.dependency-cruiser.cjs: no rule names ${must}`);
  for (const x of folders) {
    if (!rules.has(`not-allowed:${x}->intake-files`)) bad.push(`.dependency-cruiser.cjs lets ${x} import intake-files`);
    if (!rules.has(`not-allowed:intake-files->${x}`)) bad.push(`.dependency-cruiser.cjs lets intake-files import ${x}`);
  }
  // The contract, word for word.
  for (const [file, from, to] of [['table.ts', '14.1', '14.2'], ['result.ts', '14.2', '14.3']]) {
    const want = declarations(designTypes(from, to));
    const have = declarations(read(`${PKG}/src/${file}`));
    if (want.size < 3) bad.push(`design ${from}: types not found`);
    for (const [n, d] of want) if (have.get(n) !== d) bad.push(`src/${file}: ${n} is not as in design ${from}: ${have.get(n) ?? 'missing'}`);
  }
  if (!normal(read(`${PKG}/src/read.ts`)).includes('readSource(input:{bytes:Uint8Array;fileName?:string;limits?:Partial<ReadLimits>}):Promise<ReadResult>'))
    bad.push('src/read.ts: readSource does not have the signature of design 14.2 written out');
  const index = read(`${PKG}/src/index.ts`);
  for (const n of ['Cell', 'SourceTable', 'SourceBundle', 'readSource', 'ReadResult', 'ReadLimits', 'ReadErrorCode', 'ReadNotice', 'ReadNoticeCode', 'DEFAULT_READ_LIMITS'])
    if (!new RegExp(`\\b${n}\\b`).test(index)) bad.push(`src/index.ts does not export ${n}`);
  if (/export\s*\*/.test(index)) bad.push('src/index.ts uses export *');
  if (index) {
    const m = await import(pathToFileURL(join(root, `${PKG}/src/index.ts`)).href);
    if (JSON.stringify(Object.keys(m).sort()) !== '["DEFAULT_READ_LIMITS","readSource"]') bad.push(`values exported: ${Object.keys(m).sort().join(', ')}`);
    const keys = new Set([...Object.keys(LIMITS), ...Object.keys(m.DEFAULT_READ_LIMITS ?? {})]);
    for (const k of keys) if (m.DEFAULT_READ_LIMITS?.[k] !== LIMITS[k]) bad.push(`default ${k} is ${m.DEFAULT_READ_LIMITS?.[k]}, the design says ${LIMITS[k]}`);
  }
  for (const f of walk(`${PKG}/test`).filter((x) => /\.tsx?$/.test(x))) {
    const t = read(f);
    if (/\.slow\.test\./.test(f)) bad.push(`${f}: a slow test is outside pnpm test`);
    if (/\b(it|test|describe)\s*\.\s*(skip|only|todo|fails|skipIf|runIf)\b|\bretry\s*:/.test(t)) bad.push(`${f}: skip, only, todo, fails or retry`);
    if (/\.test\.ts$/.test(f) && !t.startsWith('// @vitest-environment node')) bad.push(`${f}: first line is not "// @vitest-environment node"`);
  }
} else if (cmd === 'bundle') {
  const entry = `${PKG}/test/packages.ts`;
  const deps = Object.keys(JSON.parse(read(`${PKG}/package.json`)).dependencies ?? {}).filter((d) => !d.startsWith('@types/'));
  const text = read(entry);
  if (!deps.length) bad.push('no dependencies');
  if (/createRequire|\brequire\(|import\(/.test(text)) bad.push(`${entry}: only static imports`);
  for (const d of deps) if (!new RegExp(`from ['"]${d.replace(/[/.]/g, '\\$&')}(/[^'"]*)?['"]`).test(text)) bad.push(`${entry} does not import ${d}`);
  for (const f of walk(`${PKG}/src`)) if (/createRequire|\brequire\(/.test(read(f))) bad.push(`${f}: require is not followed by the bundler`);
  if (!bad.length) {
    const direct = run('node', [entry]);
    if (direct.status !== 0) bad.push(`node ${entry} exited ${direct.status}: ${direct.stderr.slice(-300)}`);
    // The options of tools/build/functions.mjs; the bundle runs in an empty folder, so that nothing is found in node_modules.
    const { build } = createRequire(join(root, 'package.json'))('esbuild');
    const { mkdtempSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const dir = mkdtempSync(join(tmpdir(), 'timpr-'));
    const out = join(dir, 'out.mjs');
    const banner = "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);";
    await build({
      stdin: { contents: "import './test/packages.ts'; import { readSource } from './src/index.ts'; const r = await readSource({ bytes: new Uint8Array([1, 0, 2]) }); if (r.ok) process.exit(3);", resolveDir: join(root, PKG), loader: 'ts' },
      bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile: out, banner: { js: banner }, logLevel: 'silent',
    }).catch((e) => bad.push(`esbuild: ${e.message.slice(0, 400)}`));
    if (!bad.length) {
      const r = spawnSync('node', [out], { cwd: dir, encoding: 'utf8' });
      if (r.status !== 0) bad.push(`the bundle exited ${r.status}: ${r.stderr.slice(-400)}`);
    }
    rmSync(dir, { recursive: true, force: true });
  }
  ok = `${deps.length} packages load and run bundled`;
} else if (cmd === 'frozen') {
  // A rescue that must correct a case does it in a new step TIMPRS02c, TIMPRS02d ..., which moves the base.
  const at = (re) => git('log', '-1', '--format=%H', '-E', `--grep=${re}`).stdout.trim();
  const cases = at('^TIMPRS02[a-z]: ');
  const plan = at('^autobuild: (plan for|replan)');
  if (!cases) bad.push('no commit of TIMPRS02a or TIMPRS02b');
  else for (const f of changedSince(cases, ...FROZEN)) bad.push(`${f} changed since TIMPRS02 (${cases.slice(0, 8)}): the cases bind builders and reviewers`);
  if (!plan) bad.push('no commit of the plan');
  else for (const f of changedSince(plan, 'autobuild/steps/timpr-checks.mjs')) bad.push(`${f} changed since the plan`);
} else if (cmd === 'red') {
  const names = rest.filter((n) => GROUPS[n]);
  if (!names.length || names.length !== rest.length) bad.push(`red: name groups of ${Object.keys(GROUPS).join(', ')}`);
  const g = status(names);
  let total = 0;
  for (const name of names) {
    for (const [i, side] of ['fixed', 'hostile'].entries()) {
      const x = counts(g[name], name, side, GROUPS[name].min[i]);
      if (!x) continue;
      total += x.total;
      // The stub answers unknown_format to everything: only a case that expects that may pass.
      for (const p of x.passed) if (p.expect !== 'unknown_format') bad.push(`${name} ${side} ${p.id}: passes against the stub, so it proves nothing`);
      if (x.total && !x.failed.length) bad.push(`${name} ${side}: no failing case`);
    }
  }
  ok = `${total} cases, failing until their step`;
} else if (cmd === 'tests') {
  const stage = stageArg(1);
  mkdirSync(join(root, '.tmp'), { recursive: true });
  const out = '.tmp/timpr-tests.json';
  for (const f of [out, FIGURES]) rmSync(join(root, f), { force: true });
  const r = run('pnpm', ['exec', 'vitest', 'run', PKG, '--reporter=json', `--outputFile=${out}`]);
  if (!existsSync(join(root, out))) bad.push(`vitest wrote no report (exit ${r.status}): ${(r.stderr || '').slice(-400)}`);
  else {
    const j = JSON.parse(read(out));
    const t = j.testResults.flatMap((f) => f.assertionResults);
    if (r.status !== 0 || !j.success) bad.push(`vitest exit ${r.status}, ${j.numFailedTests} failed: ${t.filter((x) => x.status === 'failed').slice(0, 5).map((x) => x.fullName).join('; ')}`);
    if (j.numPendingTests || j.numTodoTests) bad.push(`${j.numPendingTests} skipped and ${j.numTodoTests} todo tests`);
    const judged = t.filter((x) => x.ancestorTitles.includes('the case runner judges exactly') && x.status === 'passed').length;
    if (stage >= 2 && judged < 2) bad.push('describe "the case runner judges exactly": the exact answers and the mutations are not both proven');
    const names = groupsAt(stage).filter((n) => !GROUPS[n].worker);
    const g = names.length ? status(names, '--count') : {};
    for (const name of names)
      for (const side of ['fixed', 'hostile']) {
        const want = g[name]?.[side]?.total ?? -1;
        if (want < GROUPS[name].min[side === 'fixed' ? 0 : 1]) bad.push(`${name} ${side}: ${want} cases, at least ${GROUPS[name].min[side === 'fixed' ? 0 : 1]} expected`);
        const got = t.filter((x) => x.ancestorTitles.includes(`${side} files: ${name}`) && x.status === 'passed').length;
        if (got !== want) bad.push(`describe "${side} files: ${name}": ${got} passing tests, ${want} cases`);
      }
    ok = `${t.length} tests pass`;
    if (stage === 7) ok += `; ${figures()}`;
  }
} else if (cmd === 'kimp10') {
  // --reporter=default: in a Claude session vitest picks a quiet reporter that drops the lines of passing tests.
  rmSync(join(root, FIGURES), { force: true });
  const r = run('pnpm', ['test', PKG, '--reporter=default']);
  if (r.status !== 0) bad.push(`pnpm test ${PKG} exited ${r.status}: ${`${r.stdout}${r.stderr}`.slice(-600)}`);
  for (const side of ['fixed', 'hostile', 'damaged']) if (!r.stdout.includes(`KIMP10 ${side}: `)) bad.push(`the run prints no line "KIMP10 ${side}: ..."`);
  ok = figures();
} else if (cmd === 'docs') {
  const arch = read('docs/ARCHITECTURE.md');
  const section = arch.split(/^## /m).find((s) => /intake/i.test(s.split('\n')[0]) && /TIMPR/.test(s.split('\n')[0])) ?? '';
  if (!section) bad.push('docs/ARCHITECTURE.md: no section whose heading names intake and TIMPR');
  for (const [k, v] of Object.entries(LIMITS)) {
    const line = section.split('\n').find((l) => l.includes(k)) ?? '';
    if (!line.replace(/[,_\s]/g, '').includes(String(v))) bad.push(`docs/ARCHITECTURE.md: the section has no line with ${k} and ${v}`);
  }
  if (!/^\| `packages\/intake-files` \|/m.test(arch)) bad.push('docs/ARCHITECTURE.md: no row of packages/intake-files in the components table');
  if (!/^- `packages\/intake-files` /m.test(arch)) bad.push('docs/ARCHITECTURE.md: no dependency rule line of packages/intake-files');
  if (!/^#+ Read a file of a new format in intake$/m.test(read('docs/HOWTO.md'))) bad.push('docs/HOWTO.md: no section "Read a file of a new format in intake"');
  if (!/^## Final build, track TIMPR/m.test(read('docs/BUILD_REPORT.md'))) bad.push('docs/BUILD_REPORT.md: no section "## Final build, track TIMPR"');
  if (!/^## Final build, track TIMPR/m.test(read('docs/DECISIONS.md'))) bad.push('docs/DECISIONS.md: no section "## Final build, track TIMPR"');
  if (!/^\|[^\n]*TIMPRS09[^\n]*KIMP10/m.test(read('docs/KPI_LOG.md'))) bad.push('docs/KPI_LOG.md: no TIMPRS09 row of KIMP10');
  if (!/accepted deviation/i.test((read('docs/DECISIONS.md').split(/^## Final build, track TIMPR/m)[1] ?? '').split(/^## /m)[0])) bad.push('docs/DECISIONS.md: the TIMPR section does not name the accepted deviations');
  if (!/TIMPR[^\n]*TIMPRS08/.test(read('autobuild/FABLE_OWED.md'))) bad.push('autobuild/FABLE_OWED.md: no line of TIMPRS08');
  const report = read('autobuild/reports/TIMPRS09.md');
  for (const l of ['Deploy:', 'K6:', 'KIMP10 fixed:', 'KIMP10 hostile:', 'KIMP10 damaged:', 'Near-limit reads:', 'Accepted deviations:', 'Settled details:', 'For the chain session:'])
    if (!report.split('\n').some((x) => x.startsWith(l) && x.slice(l.length).trim())) bad.push(`autobuild/reports/TIMPRS09.md: no line starting "${l}"`);
  needMain();
  const start = git('merge-base', 'origin/main', 'HEAD').stdout.trim();
  const shell = (t) => JSON.parse(t || '{}').K6?.value?.shellKb;
  const [before, after] = [shell(git('show', `${start}:autobuild/kpi.json`).stdout), shell(read('autobuild/kpi.json'))];
  if (!(after <= before + 0.5)) bad.push(`K6: the shell is ${after} kB, ${before} kB where the branch left main`);
  const gone = git('diff', '--name-status', '--diff-filter=D', 'origin/main...HEAD', '--', '.', ':!autobuild/archive').stdout.trim();
  if (git('merge-base', 'origin/main', 'HEAD').status !== 0) bad.push('no merge base with origin/main');
  if (gone) bad.push(`deleted files: ${gone}`);
} else {
  console.error('timpr-checks: unknown subcommand; see the head of the file');
  process.exit(2);
}

if (bad.length) {
  for (const b of bad.slice(0, 60)) console.error(`timpr ${cmd}: ${b}`);
  process.exit(1);
}
console.log(`timpr ${cmd}: ${ok}`);
