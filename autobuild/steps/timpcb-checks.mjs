// Gate checks of track TIMPCB. Read by builders, edited by nobody during the run.
//   node autobuild/steps/timpcb-checks.mjs types                 types.ts holds the shapes of design 4.2
//   node autobuild/steps/timpcb-checks.mjs pure                  src/intake-setup imports and calls nothing impure
//   node autobuild/steps/timpcb-checks.mjs paths <regex>...      no changed file outside the step's paths
//   node autobuild/steps/timpcb-checks.mjs tests <min> <text>... the folder's tests pass, none skipped, and
//                                                                a passed test's full name holds each text
//   node autobuild/steps/timpcb-checks.mjs report <id> <text>... the step report holds each text
//   node autobuild/steps/timpcb-checks.mjs verify <id>           the report's `Verify:` line
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..', '..');
const src = join(root, 'packages/server/src/intake-setup');
const [cmd, ...args] = process.argv.slice(2);
const bad = [];
const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : (bad.push(`missing ${p}`), ''));

if (cmd === 'types') {
  // The shapes of the design, compared without comments, white space, `;` and a leading `|`.
  const flat = (t) =>
    t
      .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
      .replace(/[\s;]+/g, '')
      .replace(/([=:{(])\|/g, '$1')
      .replace(/,([)}])/g, '$1');
  const design = readFileSync(join(root, 'docs/design/part-40-settings.md'), 'utf8');
  const from = design.indexOf('export interface WishOption');
  const to = design.indexOf('export function proposeSetup');
  if (from < 0 || to < from) bad.push('the design no longer has the block of shapes');
  const mine = flat(read(join(src, 'types.ts')));
  for (const part of design.slice(from, to).split(/(?=^export )/m)) {
    if (part.trim() && !mine.includes(flat(part))) {
      bad.push(`types.ts lacks, word for word: ${part.split('\n')[0]}`);
    }
  }
} else if (cmd === 'pure') {
  const ALLOWED = /^(@erp\/config|@erp\/records\/model|zod|\.\/[a-z-]+\.ts)$/;
  for (const f of existsSync(src) ? readdirSync(src) : []) {
    const text = read(join(src, f));
    for (const m of text.matchAll(/\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
      if (!ALLOWED.test(m[1])) bad.push(`${f} imports ${m[1]}`);
    }
    const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    const hit = /Math\.random|Date\.now|new Date\(|randomUUID|process\.|globalThis|\beval\b|templates\//.exec(code);
    if (hit) bad.push(`${f} uses ${hit[0]}`);
    if (/\b(TODO|FIXME)\b/.test(text)) bad.push(`${f} has a TODO`);
  }
  if (!existsSync(src)) bad.push('packages/server/src/intake-setup is missing');
} else if (cmd === 'paths') {
  const out = execFileSync('git', ['status', '--porcelain', '--untracked-files=all', '-z'], {
    cwd: root,
    encoding: 'utf8',
  });
  const allowed = [/^autobuild\//, /^docs\/DECISIONS\.md$/, ...args.map((a) => new RegExp(a))];
  for (const entry of out.split('\0').filter((e) => /^.. /.test(e))) {
    const file = entry.slice(3);
    if (!allowed.some((r) => r.test(file))) bad.push(`changed outside the step's paths: ${file}`);
  }
} else if (cmd === 'tests') {
  const [min, ...want] = args;
  const file = join(root, '.tmp', 'timpcb-tests.json');
  mkdirSync(join(root, '.tmp'), { recursive: true });
  rmSync(file, { force: true });
  const run = spawnSync(
    'pnpm',
    ['exec', 'vitest', 'run', 'packages/server/test/intake-setup', '--reporter=json', `--outputFile=${file}`],
    { cwd: root, encoding: 'utf8' },
  );
  if (!existsSync(file)) {
    bad.push(`vitest wrote no report: ${(run.stderr || run.stdout).slice(-1500)}`);
  } else {
    const j = JSON.parse(readFileSync(file, 'utf8'));
    const all = j.testResults.flatMap((f) => f.assertionResults);
    const passed = all.filter((t) => t.status === 'passed').map((t) => t.fullName);
    for (const t of all) if (t.status !== 'passed') bad.push(`${t.status}: ${t.fullName}`);
    for (const f of j.testResults) if (f.status !== 'passed') bad.push(`failed file: ${f.name}`);
    if (run.status !== 0 && bad.length === 0) bad.push(`vitest ended with ${run.status}`);
    if (passed.length < Number(min)) bad.push(`${passed.length} tests passed, at least ${min} expected`);
    for (const w of want) if (!passed.some((n) => n.includes(w))) bad.push(`no passed test named "${w}"`);
    if (bad.length === 0) console.log(`${passed.length} tests passed`);
  }
} else if (cmd === 'report') {
  const [id, ...want] = args;
  const text = read(join(root, 'autobuild/reports', `${id}.md`));
  for (const w of want) if (!text.includes(w)) bad.push(`the report of ${id} lacks "${w}"`);
} else if (cmd === 'verify') {
  const [id] = args;
  const lines = ['Verify: exit 0'];
  const has = (p) => read(p).split('\n').some((l) => lines.includes(l.trim()));
  const report = join(root, 'autobuild/reports', `${id}.md`);
  const review = join(root, 'autobuild/reports', `${id}.review.md`);
  if (!has(report)) bad.push(`the report of ${id} lacks the line: ${lines.join('  or: ')}`);
  if (existsSync(review) && !has(review) && !/^No changes needed\./m.test(read(review))) {
    bad.push(`the review of ${id} changed files and lacks the line: ${lines.join('  or: ')}`);
  }
} else {
  bad.push(`unknown command "${cmd ?? ''}"`);
}

if (bad.length) {
  console.error(`timpcb-checks ${cmd} failed:\n${bad.slice(0, 40).map((b) => `  ${b}`).join('\n')}`);
  process.exit(1);
}
console.log(`timpcb-checks ${cmd} ok`);
