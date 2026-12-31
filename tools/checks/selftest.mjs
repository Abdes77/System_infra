// pnpm check:selftest: runs every registered check against each fixture under
// tools/checks/fixtures/<check>/<case>/ (the case folder is the root the check scans) and fails
// unless the check fails there with its own "<check> check failed" report (and, when the case
// has an expect.txt, a report that contains that text).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));
// An entry is a script name, optionally followed by the arguments it is registered with.
const entries = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'))
  .map((e) => e.split(/\s+/))
  .filter(([n]) => n !== 'selftest');
const names = entries.map(([n]) => n);
const problems = [];
let fixtures = 0;
for (const [name, ...registered] of entries) {
  const base = join(dir, 'fixtures', name);
  const cases = existsSync(base)
    ? readdirSync(base).filter((n) => statSync(join(base, n)).isDirectory())
    : [];
  if (cases.length === 0) {
    problems.push(`${name}: no fixture under tools/checks/fixtures/${name}/`);
    continue;
  }
  for (const c of cases) {
    fixtures++;
    const r = spawnSync(
      'node',
      [
        join(dir, `${name}.mjs`),
        join(base, c),
        '--no-build',
        '--no-database',
        '--dist=client-dist',
        ...registered,
      ],
      { encoding: 'utf8' },
    );
    const out = `${r.stdout}${r.stderr}`;
    if (r.status === 0) problems.push(`${name}/${c}: the check passed on a violation`);
    else if (
      existsSync(join(base, c, 'expect.txt')) &&
      !out.includes(readFileSync(join(base, c, 'expect.txt'), 'utf8').trim())
    ) {
      problems.push(`${name}/${c}: failed, but not for the expected reason:\n${out}`);
    } else if (!out.includes(`${name} check failed`)) {
      problems.push(`${name}/${c}: the check failed, but not with a report:\n${out}`);
    } else console.log(`selftest: ${name}/${c} fails as expected`);
  }
}
if (problems.length > 0) {
  console.error(`selftest failed:\n${problems.map((p) => `  ${p}`).join('\n')}`);
  process.exit(1);
}
console.log(
  `selftest check failed on ${fixtures} fixtures of ${names.length} checks`.replace(
    'check failed on',
    'ok:',
  ),
);
