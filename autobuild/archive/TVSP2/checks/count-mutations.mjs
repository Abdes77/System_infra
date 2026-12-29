// Track TVSP2, planner's check of TVSP2S01 (not a builder file; protected in every step). Copied from
// autobuild/archive/TVSP/checks/count-mutations.mjs; scratch folder .tmp/tvsp2/mutations.
// Proves `tools/test/count.mjs --compare` on real data: the baseline compared with the very
// reports it was written from passes, and four mutated copies of the first report (one test
// removed, one test marked skipped, one file removed, one test renamed) each make it exit 1 with
// a message naming the file.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

const root = process.cwd();
const BASELINE = 'tools/test/count-baseline.json';
const b = JSON.parse(readFileSync(BASELINE, 'utf8'));
const fail = (m) => {
  console.error(`count-mutations: ${m}`);
  process.exit(1);
};
if (!Array.isArray(b.sources) || b.sources.length === 0) fail('the baseline lists no "sources" (the reports it was written from)');
const rerunArgs = b.rerun ? ['--rerun', b.rerun] : [];
const compare = (sources) =>
  spawnSync('node', ['tools/test/count.mjs', '--compare', BASELINE, ...sources, ...rerunArgs], {
    encoding: 'utf8',
    maxBuffer: 1 << 26,
  });

const clean = compare(b.sources);
if (clean.status !== 0) fail(`the compare of the baseline with its own sources failed:\n${clean.stdout}${clean.stderr}`);

const src = JSON.parse(readFileSync(b.sources[0], 'utf8'));
const rel = (name) => (isAbsolute(name) ? relative(root, name) : name);
const rerunFiles = new Set(b.rerunFiles || []);
const idx = src.testResults.findIndex((t) => {
  const f = rel(t.name);
  const r = t.assertionResults;
  return (
    !rerunFiles.has(f) &&
    b.files?.[f] &&
    r.length >= 2 &&
    r.every((a) => a.status === 'passed') &&
    new Set(r.map((a) => [...a.ancestorTitles, a.title].join(' > '))).size === r.length
  );
});
if (idx < 0) fail('no file with two or more passed, distinctly named tests in the first source report');
const file = rel(src.testResults[idx].name);

const mutations = {
  'one test removed': (r) => r.testResults[idx].assertionResults.pop(),
  'one test marked skipped': (r) => {
    r.testResults[idx].assertionResults[0].status = 'skipped';
  },
  'one file removed': (r) => r.testResults.splice(idx, 1),
  'one test renamed': (r) => {
    const a = r.testResults[idx].assertionResults[0];
    a.title = `${a.title} (renamed)`;
    a.fullName = `${a.fullName} (renamed)`;
  },
};
const dir = resolve('.tmp/tvsp2/mutations');
mkdirSync(dir, { recursive: true });
const problems = [];
let n = 0;
for (const [what, mutate] of Object.entries(mutations)) {
  const copy = structuredClone(src);
  mutate(copy);
  const path = join(dir, `mutation-${++n}.json`);
  writeFileSync(path, JSON.stringify(copy));
  const r = compare([path, ...b.sources.slice(1)]);
  const out = `${r.stdout}${r.stderr}`;
  if (r.status === 0) problems.push(`${what}: the compare passed`);
  else if (!out.includes(file)) problems.push(`${what}: the compare failed without naming ${file}`);
  else console.log(`count-mutations: ${what} in ${file}: refused as expected`);
}
if (problems.length) fail(problems.join('; '));
console.log('count-mutations ok');
