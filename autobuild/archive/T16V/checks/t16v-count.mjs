// T16VS06: a test file of packages/stock passes with at least <min> tests.
// `node autobuild/checks/t16v-count.mjs <file under packages/stock/test> <min>`
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { bad, finish, ok, root } from './t16v-lib.mjs';

const [file, minText] = process.argv.slice(2);
const min = Number(minText);
if (!file || !Number.isInteger(min)) {
  console.error('usage: t16v-count.mjs <file> <min>');
  process.exit(2);
}
mkdirSync(join(root, '.tmp'), { recursive: true });
const out = join(root, '.tmp', `t16v-count-${file.replace(/[^\w.-]/g, '_')}.json`);
rmSync(out, { force: true });
spawnSync('pnpm', ['exec', 'vitest', 'run', `packages/stock/test/${file}`, '--reporter=json', `--outputFile=${out}`], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
let report = null;
try {
  report = JSON.parse(readFileSync(out, 'utf8'));
} catch {
  bad.push(`vitest wrote no JSON report to ${out}`);
}
const f = (report?.testResults ?? []).find((r) => r.name.endsWith(`/packages/stock/test/${file}`));
ok(f, `no result for packages/stock/test/${file}`);
const passed = f ? f.assertionResults.filter((a) => a.status === 'passed').length : 0;
const total = f ? f.assertionResults.length : 0;
ok(passed === total, `${file}: ${total - passed} tests not passed`);
ok(passed >= min, `${file}: ${passed} passing tests; at least ${min}`);
finish(`${file}: ${passed} tests passed`);
