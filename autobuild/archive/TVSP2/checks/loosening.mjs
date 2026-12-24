// Track TVSP2, planner's check (not a builder file; protected in every step). Copied from
// autobuild/archive/TVSP/checks/loosening.mjs; TVSP2 watches every file in a test folder too.
// node autobuild/checks/loosening.mjs [--base <rev>]
// Fails when, compared with <rev> (default: the last merged main, `base.mjs`), a test file or test helper
// (TVSP2: any file in a test folder, and src/testing helpers) got more skip/only/todo markers, more or larger timeout
// or retry settings, fewer property-test runs or smaller literal loop bounds; or when
// package.json or tools/verify*.mjs got more timeout/retry/bail flags.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { planBase } from './base.mjs';

const git = (args, input) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28, input });
const argBase = process.argv.indexOf('--base');
const base = argBase > 0 ? process.argv[argBase + 1] : planBase();

const watched = (f) =>
  !f.includes('node_modules/') &&
  (/\.test\.tsx?$/.test(f) ||
    /(^|\/)test\/(.*\/)?support\.tsx?$/.test(f) ||
    // TVSP2: every helper in a test folder, and the test helpers inside src (`testing.ts`, `testing/`)
    /(^|\/)test\/.+\.(m?[jt]sx?)$/.test(f) ||
    /^packages\/[^/]+\/src\/(.*\/)?testing(\.ts|\/.+\.ts)$/.test(f) ||
    /(^|\/)vitest[^/]*\.(config|workspace)[^/]*$/.test(f) ||
    /(^|\/)vitest\.workspace[^/]*$/.test(f));

const sum = (re, t) => [...t.matchAll(re)].reduce((s, m) => s + Number(m[1].replaceAll('_', '')), 0);
const count = (re, t) => [...t.matchAll(re)].length;

/**
 * `vi.waitFor(…)` and `expect.poll(…)` calls (TVSP2, plan review round 1): their deadlines are a
 * metric of their own (`timeout: N` in the options, a number as the second argument, else vitest's
 * default 1,000 ms), and the calls are blanked before the other metrics are taken, so a deadline is
 * not also counted as a timeout setting. More deadline in a file passes only when a `Repaired:`
 * line of a TVSP2 step report names the file with `deadline <N> ms <= <M> ms` (the wait replaces a
 * loop or sleep of M ms), N <= M, and those N add up to at least the increase.
 */
function waits(t) {
  let total = 0;
  let out = t;
  for (const m of t.matchAll(/\b(?:vi\s*\.\s*waitFor|expect\s*\.\s*poll)\s*\(/g)) {
    let depth = 0;
    let i = m.index + m[0].length - 1;
    let quote = null;
    for (; i < t.length; i++) {
      const c = t[i];
      if (quote) {
        if (c === '\\') i++;
        else if (c === quote) quote = null;
        continue;
      }
      if (c === "'" || c === '"' || c === '`') quote = c;
      else if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c) && --depth === 0) break;
    }
    const call = t.slice(m.index, i + 1);
    const opt = /\btimeout\s*:\s*([0-9][0-9_]*)/.exec(call);
    const arg = /,\s*([0-9][0-9_]*)\s*\)$/.exec(call);
    total += Number((opt?.[1] ?? arg?.[1] ?? '1000').replaceAll('_', ''));
    out = out.slice(0, m.index) + call.replace(/[^\n]/g, ' ') + out.slice(i + 1);
  }
  return { total, rest: out };
}

function metrics(text) {
  const w = waits(text);
  const t = w.rest;
  const trailingBlock = /^\s*\}\)?\s*,\s*([0-9][0-9_]*)\s*\)\s*;?\s*$/gm;
  const trailingLine =
    /\b(?:it|test|beforeAll|beforeEach|afterAll|afterEach)(?:\.\w+)*\([^\n]*,\s*([0-9][0-9_]*)\s*\)\s*;?\s*$/gm;
  return {
    skip: count(/\.(skip|todo|only|skipIf|runIf|fails)\b/g, t),
    timeoutKeys: count(
      /\b(testTimeout|hookTimeout|teardownTimeout|setConfig)\b|\bretry\s*:|\brepeats\s*:|\btimeout\s*:/g,
      t,
    ),
    trailingCount: count(trailingBlock, t) + count(trailingLine, t),
    trailingSum: sum(trailingBlock, t) + sum(trailingLine, t),
    numRuns: sum(/\bnumRuns\s*:\s*([0-9][0-9_]*)/g, t),
    loops:
      sum(/for\s*\(\s*(?:let|var)\s+\w+\s*=\s*0\s*;\s*\w+\s*<=?\s*([0-9][0-9_]*)\s*;/g, t) +
      sum(/Array\.from\(\s*\{\s*length\s*:\s*([0-9][0-9_]*)\s*\}/g, t),
    waits: w.total,
  };
}

/** The deadlines `Repaired: <file>: … deadline <N> ms <= <M> ms …` lines list for a file, or null. */
function listedDeadlines(file) {
  if (!existsSync('autobuild/reports')) return null;
  let total = null;
  for (const r of readdirSync('autobuild/reports').filter((x) => /^TVSP2S\d+[a-z]*\.md$/.test(x))) {
    for (const l of readFileSync(`autobuild/reports/${r}`, 'utf8').split('\n')) {
      if (!l.startsWith(`Repaired: ${file}:`)) continue;
      for (const m of l.matchAll(/deadline ([0-9][0-9_,]*) ms <= ([0-9][0-9_,]*) ms/g)) {
        const n = Number(m[1].replace(/[_,]/g, ''));
        const max = Number(m[2].replace(/[_,]/g, ''));
        if (n <= max) total = (total ?? 0) + n;
      }
    }
  }
  return total;
}

// Old contents through one `git cat-file --batch`.
const oldFiles = git(['ls-tree', '-r', '--name-only', base]).split('\n').filter(watched);
const batch = spawnSync('git', ['cat-file', '--batch'], {
  input: oldFiles.map((f) => `${base}:${f}`).join('\n') + '\n',
  maxBuffer: 1 << 29,
});
const buf = batch.stdout;
const old = new Map();
let pos = 0;
for (const f of oldFiles) {
  const nl = buf.indexOf(10, pos);
  const header = buf.subarray(pos, nl).toString();
  const size = Number(header.split(' ')[2]);
  old.set(f, buf.subarray(nl + 1, nl + 1 + size).toString('utf8'));
  pos = nl + 1 + size + 1;
}

const problems = [];
let compared = 0;
for (const [f, text] of old) {
  if (!existsSync(f)) continue; // a lost test file is the count tool's finding
  const a = metrics(text);
  const b = metrics(readFileSync(f, 'utf8'));
  compared++;
  if (b.skip > a.skip) problems.push(`${f}: skip/only/todo/skipIf/runIf/fails markers ${a.skip} -> ${b.skip}`);
  if (b.timeoutKeys > a.timeoutKeys) problems.push(`${f}: timeout/retry settings ${a.timeoutKeys} -> ${b.timeoutKeys}`);
  if (b.trailingCount > a.trailingCount || b.trailingSum > a.trailingSum)
    problems.push(`${f}: timeout arguments ${a.trailingCount} (sum ${a.trailingSum}) -> ${b.trailingCount} (sum ${b.trailingSum})`);
  if (b.numRuns < a.numRuns) problems.push(`${f}: numRuns ${a.numRuns} -> ${b.numRuns}`);
  if (b.loops < a.loops) problems.push(`${f}: literal loop bounds ${a.loops} -> ${b.loops}`);
  if (b.waits > a.waits) {
    const allowed = listedDeadlines(f);
    if (allowed === null) problems.push(`${f}: waitFor/poll deadlines ${a.waits} -> ${b.waits} ms, and no Repaired: line names it with "deadline <N> ms <= <M> ms"`);
    else if (allowed < b.waits - a.waits) problems.push(`${f}: waitFor/poll deadlines grew by ${b.waits - a.waits} ms, the Repaired: lines list ${allowed} ms`);
  }
}
const now = git(['ls-files', '-co', '--exclude-standard']).split('\n').filter(watched);
for (const f of now) {
  if (old.has(f) || !existsSync(f)) continue;
  const m = metrics(readFileSync(f, 'utf8'));
  if (m.skip > 0) problems.push(`${f} (new): ${m.skip} skip/only/todo/skipIf/runIf/fails markers`);
}

const flags = /testTimeout|hookTimeout|--retry|--bail/g;
const flagFiles = (list) => list.filter((f) => f === 'package.json' || /^tools\/verify[^/]*\.mjs$/.test(f));
const oldFlags = flagFiles(git(['ls-tree', '-r', '--name-only', base]).split('\n')).reduce(
  (s, f) => s + count(flags, git(['show', `${base}:${f}`])),
  0,
);
const newFlags = flagFiles(git(['ls-files', '-co', '--exclude-standard']).split('\n'))
  .filter(existsSync)
  .reduce((s, f) => s + count(flags, readFileSync(f, 'utf8')), 0);
if (newFlags > oldFlags) problems.push(`package.json, tools/verify*.mjs: timeout/retry/bail flags ${oldFlags} -> ${newFlags}`);

if (problems.length) {
  console.error(`loosening check failed against ${base.slice(0, 12)}:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`loosening ok: ${compared} files compared with ${base.slice(0, 12)}, flags ${oldFlags} -> ${newFlags}`);
