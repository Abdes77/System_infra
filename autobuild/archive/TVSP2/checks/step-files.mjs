// Track TVSP2, planner's check (not a builder file; protected in every step).
// node autobuild/checks/step-files.mjs <step> [--split] [--static] [--max-ms <n>] [<test file> …]
// Runs the test files <step> changed itself (`stepChanged` of base.mjs), the test files that import
// a test helper it changed (`*/test/**`, by relative imports), and the files named, in one Vitest
// process, in the ordinary mode or with `--split` in the three-database mode (ERP_TEST_ENV=split,
// as `pnpm test:split`), each test within its own unchanged limit. Fails unless
// - every file ran and every test passed (skips are the files' own; loosening.mjs refuses new ones);
// - no test is lost: every test title and every assertion of the last merged main's version of a
//   file (`base.mjs`) is still in it, and in the ordinary mode every test name
//   tools/test/count-baseline.json has for it ran and none is newly skipped. A baseline older than
//   the merged main may hold a name main itself has renamed: that name is only printed. An assertion
//   written differently counts as kept only when a line of the step's report or review report
//   `Assertion reworded: <file>: <old text> => <new text>` holds the old text whole (the reviewer
//   judges the line; autobuild/checks/reworded.txt holds two older ones);
// - with `--max-ms`, no test of the files named on the command line took longer.
// `--static` does only the comparison with main's version and runs nothing.
// The report lands in .tmp/tvsp2/<step>-files.json (`…-files-split.json`).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { planBase, stepChanged } from './base.mjs';

const argv = process.argv.slice(2);
const step = argv.shift();
if (!/^TVSP2S\d+[a-z]*$/.test(step ?? '')) {
  console.error('usage: step-files.mjs <TVSP2S..> [--split] [--static] [--max-ms <n>] [<test file> …]');
  process.exit(2);
}
let split = false;
let onlyStatic = false;
let maxMs = null;
const named = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--split') split = true;
  else if (argv[i] === '--static') onlyStatic = true;
  else if (argv[i] === '--max-ms') maxMs = Number(argv[++i]);
  else named.push(argv[i]);
}
const isTest = (f) => /\.test\.tsx?$/.test(f) && !/\.(slow|live)\.test\./.test(f);
const git = (args) => spawnSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
const base = planBase();
const changed = stepChanged(step).filter((f) => existsSync(f));

// Test files that import a changed test helper, directly or through other helpers.
const helpers = new Set(changed.filter((f) => /(^|\/)test\/.+\.(m?[jt]sx?)$/.test(f) && !isTest(f)));
const importers = [];
if (helpers.size) {
  const all = git(['ls-files', '-co', '--exclude-standard', '--', 'packages', 'apps', 'tools']).stdout.split('\n').filter((f) => /\/test\/.+\.(m?[jt]sx?)$/.test(f) && existsSync(f));
  const imports = new Map(
    all.map((f) => [
      f,
      [...readFileSync(f, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)].map((m) => relative('.', resolve(dirname(f), m[1]))),
    ]),
  );
  for (let grew = true; grew; ) {
    grew = false;
    for (const [f, list] of imports) {
      if (helpers.has(f) || importers.includes(f) || !list.some((x) => helpers.has(x) || helpers.has(`${x}.ts`))) continue;
      if (isTest(f)) importers.push(f);
      else helpers.add(f);
      grew = true;
    }
  }
}
const files = [...new Set([...changed.filter(isTest), ...importers, ...named])].sort();
const bad = [];
for (const f of named) if (!existsSync(f)) bad.push(`${f} not found`);
if (!files.length) {
  console.log(`step-files ${step}: the step changed no test file and none was named`);
  process.exit(0);
}

// ---------- against main's version of the same file ----------
const squeeze = (s) => s.replace(/\s+/g, '').replace(/,([)\]}])/g, '$1').replace(/;$/, '');
/** The text without comments (strings and templates kept as they are). */
const plain = (t) =>
  t.replace(/('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, s) => s ?? ' ');
/** The end of the statement or argument that starts at `i`: the `;`, `,` or closing bracket at its own depth. */
function endOf(t, i) {
  let depth = 0;
  let quote = null;
  for (; i < t.length; i++) {
    const c = t[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
    } else if (c === "'" || c === '"' || c === '`') quote = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) {
      if (depth === 0) return i;
      depth--;
    } else if ((c === ';' || c === ',') && depth === 0) return i;
  }
  return i;
}
const tally = (list) => list.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map());
function parts(text) {
  const t = plain(text);
  return {
    titles: tally([...t.matchAll(/\b(?:it|test|describe)(?:\.\w+)*\s*(?:\((?:[^()'"`]|\([^()]*\))*\)\s*)?\(\s*('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`)/g)].map((m) => squeeze(m[1]))),
    asserts: tally([...t.matchAll(/(?<![\w$.])expect(?:\.\w+)?\s*\(/g)].map((m) => squeeze(t.slice(m.index, endOf(t, m.index))))),
  };
}
const reworded = [`autobuild/reports/${step}.md`, `autobuild/reports/${step}.review.md`, 'autobuild/checks/reworded.txt']
  .filter(existsSync)
  .flatMap((f) => readFileSync(f, 'utf8').split('\n'))
  .filter((l) => l.startsWith('Assertion reworded: '))
  .map((l) => squeeze(l.replaceAll('`', '')));
const mainText = new Map();
for (const f of files) {
  const r = git(['show', `${base}:${f}`]);
  if (r.status !== 0) continue; // a new file
  mainText.set(f, r.stdout);
  const was = parts(r.stdout);
  const is = parts(readFileSync(f, 'utf8'));
  for (const [kind, label] of [['titles', 'test title'], ['asserts', 'assertion']])
    for (const [text, n] of was[kind]) {
      if ((is[kind].get(text) ?? 0) >= n) continue;
      if (kind === 'asserts' && reworded.some((l) => l.includes(squeeze(f)) && l.includes(text.replaceAll('`', '')))) continue;
      bad.push(`${f}: ${label} of main's version gone (${n} -> ${is[kind].get(text) ?? 0}): ${text.slice(0, 160)}`);
    }
}
console.log(`step-files ${step}: ${files.length} files (${importers.length} through a changed helper), ${mainText.size} compared with main ${base.slice(0, 12)}`);
if (onlyStatic || bad.length) {
  if (bad.length) console.error(`step-files ${step} failed:\n  ${bad.join('\n  ')}`);
  process.exit(bad.length ? 1 : 0);
}

// ---------- the run ----------
const out = `.tmp/tvsp2/${step}-files${split ? '-split' : ''}.json`;
mkdirSync(dirname(out), { recursive: true });
rmSync(out, { force: true });
const env = { ...process.env };
if (split) env.ERP_TEST_ENV = 'split';
else delete env.ERP_TEST_ENV;
const started = Date.now();
const run = spawnSync('pnpm', ['exec', 'vitest', 'run', ...files, '--reporter=dot', '--reporter=json', `--outputFile.json=${out}`], { env, stdio: 'inherit' });
if (run.status !== 0) bad.push(`vitest exited with ${run.status}`);
const report = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : { testResults: [] };
const ran = new Map(report.testResults.map((r) => [relative('.', r.name), r]));
const SKIPPED = new Set(['pending', 'skipped', 'todo']);
const nameOf = (a) => [...(a.ancestorTitles ?? []), a.title].join(' > ');
const baseline = JSON.parse(readFileSync('tools/test/count-baseline.json', 'utf8'));
const fresh = git(['merge-base', '--is-ancestor', base, baseline.commit]).status === 0;
let tests = 0;
let skipped = 0;
for (const f of files) {
  const r = ran.get(f);
  if (!r) {
    bad.push(`${f} did not run`);
    continue;
  }
  if (r.status === 'failed') bad.push(`${f} failed${r.message ? `: ${r.message.split('\n')[0]}` : ''}`);
  const now = new Map();
  for (const a of r.assertionResults) {
    tests++;
    const e = now.get(nameOf(a)) ?? [0, 0];
    e[0]++;
    if (SKIPPED.has(a.status)) (skipped++, e[1]++);
    now.set(nameOf(a), e);
    if (a.status === 'failed') bad.push(`failed: ${f} > ${nameOf(a)}`);
    if (maxMs !== null && named.includes(f) && (a.duration ?? 0) > maxMs)
      bad.push(`${f} > ${nameOf(a)}: ${Math.round(a.duration)} ms, at most ${maxMs} ms asked for`);
  }
  if (split) continue; // the split mode has skips of its own; its names were checked above by title
  for (const [name, [n, s]] of Object.entries(baseline.files[f]?.names ?? {})) {
    const [cn, cs] = now.get(name) ?? [0, 0];
    if (cn >= n && cs <= s) continue;
    const what = cn < n ? `test lost: ${f} > ${name}` : `newly skipped: ${f} > ${name}`;
    const title = name.split(' > ').at(-1);
    if (cn < n && !fresh && mainText.has(f) && !mainText.get(f).includes(title)) console.log(`note: the old baseline's name is not in main's version: ${f} > ${name}`);
    else bad.push(what);
  }
}
if (bad.length) {
  console.error(`step-files ${step} failed:\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log(`step-files ok: ${files.length} files, ${tests} tests (${skipped} skipped) in ${((Date.now() - started) / 1000).toFixed(1)} s, ${split ? 'split' : 'ordinary'} mode`);
