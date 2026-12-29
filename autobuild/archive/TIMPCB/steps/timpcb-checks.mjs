// Gate checks of track TIMPCB. Read by builders, edited by nobody during the run.
//   node autobuild/steps/timpcb-checks.mjs types                 types.ts holds the shapes of design 4.2
//   node autobuild/steps/timpcb-checks.mjs pure                  src/intake-setup imports and calls nothing impure
//   node autobuild/steps/timpcb-checks.mjs paths <regex>...      no changed file outside the step's paths
//   node autobuild/steps/timpcb-checks.mjs tests <min> <text>... the folder's tests pass, none skipped, and
//                                                                a passed test's full name holds each text;
//                                                                'text>=n': at least n passed tests do
//   node autobuild/steps/timpcb-checks.mjs expected              type-ops.expected.json has enough cases
//   node autobuild/steps/timpcb-checks.mjs report <id> <text>... the step report holds each text
//   node autobuild/steps/timpcb-checks.mjs verify <id>           the `Verify:` line of the report, and of the
//                                                                review by what the reviewer changed
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..', '..');
const src = join(root, 'packages/server/src/intake-setup');
const [cmd, ...args] = process.argv.slice(2);
const bad = [];
/** Every file the working tree adds, changes, moves or deletes against HEAD. */
const changed = () => {
  const z = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  return [...z('diff', '--name-only', '--no-renames', '-z', 'HEAD'), ...z('ls-files', '--others', '--exclude-standard', '-z')];
};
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
  // Of autobuild/ only what an agent or the gate itself writes; the plan, briefs and this file never.
  const allowed = [/^autobuild\/(reports|failed)\//, /^autobuild\/(state|kpi)\.json$/, /^docs\/DECISIONS\.md$/, ...args.map((a) => new RegExp(a))];
  for (const file of changed()) {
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
    for (const w of want) {
      const [, text, n] = /^(.*?)(?:>=(\d+))?$/s.exec(w);
      const found = passed.filter((name) => name.includes(text)).length;
      if (found < Number(n ?? 1)) bad.push(`${found} passed tests named "${text}", at least ${n ?? 1} expected`);
    }
    if (bad.length === 0) console.log(`${passed.length} tests passed`);
  }
} else if (cmd === 'expected') {
  const file = join(root, 'packages/server/test/intake-setup/type-ops.expected.json');
  const j = JSON.parse(read(file) || '{}');
  for (const [list, least] of Object.entries({ cases: 10, several: 2, names: 12 })) {
    const have = Array.isArray(j[list]) ? j[list] : [];
    // Repeated entries prove nothing: only different ones count.
    const n = new Set(have.map((e) => JSON.stringify(list === 'names' ? e : { ...e, name: '' }))).size;
    if (n < least) bad.push(`type-ops.expected.json: ${n} different entries in "${list}", at least ${least} expected`);
    if (list !== 'names' && have.some((e) => !e.layer || !e.doc || 'live' in e)) {
      bad.push(`type-ops.expected.json: an entry of "${list}" lacks layer or doc, or stores live`);
    }
  }
} else if (cmd === 'report') {
  const [id, ...want] = args;
  const text = read(join(root, 'autobuild/reports', `${id}.md`));
  for (const w of want) if (!text.includes(w)) bad.push(`the report of ${id} lacks "${w}"`);
} else if (cmd === 'verify') {
  const [id] = args;
  const has = (p, line) => read(p).split('\n').some((l) => l.trim() === line);
  const FULL = 'Verify: exit 0';
  if (!has(join(root, 'autobuild/reports', `${id}.md`), FULL)) bad.push(`the report of ${id} lacks the line: ${FULL}`);
  // The builder's work is committed before the review, so what the working tree changes then is the reviewer's.
  const state = join(root, 'autobuild/state.json');
  const now = existsSync(state) ? JSON.parse(readFileSync(state, 'utf8')).current : null;
  if (now?.id === id && now.phase === 'review') {
    const files = changed().filter((f) => !f.startsWith('autobuild/'));
    const review = join(root, 'autobuild/reports', `${id}.review.md`);
    const DOCS = 'Verify: documents only, check exit 0';
    if (files.some((f) => !f.startsWith('docs/'))) {
      if (!has(review, FULL)) bad.push(`the review of ${id} changed ${files.find((f) => !f.startsWith('docs/'))} and lacks the line: ${FULL}`);
    } else if (files.length > 0 && !has(review, DOCS)) {
      bad.push(`the review of ${id} changed ${files[0]} and lacks the line: ${DOCS}`);
    }
  }
} else {
  bad.push(`unknown command "${cmd ?? ''}"`);
}

if (bad.length) {
  console.error(`timpcb-checks ${cmd} failed:\n${bad.slice(0, 40).map((b) => `  ${b}`).join('\n')}`);
  process.exit(1);
}
console.log(`timpcb-checks ${cmd} ok`);
