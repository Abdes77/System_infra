// Runs tests and proves the cases a brief names (TAS12): `node autobuild/checks/named-tests.mjs <step>`.
// named-tests.json has for each step `run`, the paths given to `pnpm test`, and `cases`: per new test file the
// titles that must have passed. A title matches when a test's full name (its describes and its title)
// contains it. In these files no test may be skipped, todo or failed.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { relative } from 'node:path';

const step = process.argv[2];
const { run, cases } = JSON.parse(
  readFileSync(new URL('./named-tests.json', import.meta.url), 'utf8'),
)[step];
const report = `.tmp/tas12/named-${step}.json`;
mkdirSync('.tmp/tas12', { recursive: true });
rmSync(report, { force: true });
spawnSync('pg_ctlcluster', ['16', 'main', 'start'], { stdio: 'ignore' });
const { status } = spawnSync(
  'pnpm',
  ['test', ...run, '--reporter=default', '--reporter=json', `--outputFile.json=${report}`],
  { stdio: 'inherit' },
);
if (status !== 0) process.exit(status ?? 1);

const byFile = new Map(
  JSON.parse(readFileSync(report, 'utf8')).testResults.map((f) => [
    relative(process.cwd(), f.name),
    f.assertionResults.map((a) => ({
      name: [...(a.ancestorTitles ?? []), a.title].join(' '),
      status: a.status,
    })),
  ]),
);
const problems = [];
for (const [file, titles] of Object.entries(cases)) {
  const tests = byFile.get(file);
  if (!tests) {
    problems.push(`${file} did not run`);
    continue;
  }
  for (const { name, status: how } of tests)
    if (how !== 'passed') problems.push(`${file}: ${how}: ${name}`);
  for (const title of titles)
    if (!tests.some(({ name, status: how }) => how === 'passed' && name.includes(title)))
      problems.push(`${file}: no passed test named "${title}"`);
}
if (problems.length) {
  console.log(`cases the brief of ${step} names are missing:\n${problems.join('\n')}`);
  process.exit(1);
}
