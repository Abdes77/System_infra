// T16V (Q16.7): one test body run in vitest's `browser` project (happy-dom) and in node.
// `node autobuild/checks/t16v-env.mjs <base> <min>` runs packages/stock/test/<base>.test.ts and
// <base>.node.test.ts and requires both to pass the same number of tests, at least <min>.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { bad, finish, ok, read, root } from './t16v-lib.mjs';

const [base, minText] = process.argv.slice(2);
const min = Number(minText);
if (!base || !Number.isInteger(min)) {
  console.error('usage: t16v-env.mjs <base> <min>');
  process.exit(2);
}
const dom = `packages/stock/test/${base}.test.ts`;
const node = `packages/stock/test/${base}.node.test.ts`;
ok(read(node).split('\n')[0] === '// @vitest-environment node', `${node}: the first line must be exactly // @vitest-environment node`);
ok(!read(dom).includes('@vitest-environment'), `${dom} must run in the browser project's happy-dom (no environment comment)`);
mkdirSync(join(root, '.tmp'), { recursive: true });
const out = join(root, '.tmp', `t16v-${base}.json`);
rmSync(out, { force: true });
spawnSync('pnpm', ['exec', 'vitest', 'run', dom, node, '--reporter=json', `--outputFile=${out}`], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
let report = null;
try {
  report = JSON.parse(readFileSync(out, 'utf8'));
} catch {
  bad.push(`vitest wrote no JSON report to ${out}`);
}
const count = { dom: 0, node: 0 };
for (const f of report?.testResults ?? []) {
  const which = f.name.endsWith(`/${base}.node.test.ts`) ? 'node' : f.name.endsWith(`/${base}.test.ts`) ? 'dom' : null;
  if (!which) continue;
  const failed = f.assertionResults.filter((a) => a.status !== 'passed');
  ok(failed.length === 0, `${which}: ${failed.length} tests not passed (${failed.slice(0, 3).map((a) => a.fullName).join('; ')})`);
  count[which] += f.assertionResults.length;
}
ok(count.dom === count.node, `happy-dom ran ${count.dom} tests, node ${count.node}; they must be equal`);
ok(count.dom >= min, `${count.dom} tests per environment; at least ${min}`);
finish(`${base}: ${count.dom} tests in happy-dom and ${count.node} in node, all passed`);
