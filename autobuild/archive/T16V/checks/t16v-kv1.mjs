// KV1 (spec "KPIs of this track"): every test of packages/stock passes; the fixed cases run in
// happy-dom and in node; 5,000 generated sequences agree with the reference.
// `node autobuild/checks/t16v-kv1.mjs` (writes .tmp/t16v-kv1.json)
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { bad, finish, ok, pkg, root } from './t16v-lib.mjs';

mkdirSync(join(root, '.tmp'), { recursive: true });
const out = join(root, '.tmp', 't16v-kv1.json');
rmSync(out, { force: true });
spawnSync('pnpm', ['exec', 'vitest', 'run', 'packages/stock', '--reporter=json', `--outputFile=${out}`], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
let report = null;
try {
  report = JSON.parse(readFileSync(out, 'utf8'));
} catch {
  bad.push(`vitest wrote no JSON report to ${out}`);
}
const per = {};
let total = 0;
let files = 0;
let ms = null;
for (const f of report?.testResults ?? []) {
  const name = f.name.split('/packages/stock/test/')[1] ?? f.name;
  files += 1;
  const failed = f.assertionResults.filter((a) => a.status !== 'passed');
  ok(failed.length === 0, `${name}: ${failed.length} tests not passed`);
  per[name] = f.assertionResults.length;
  if (name === 'generated.test.ts') ms = f.endTime - f.startTime;
  total += f.assertionResults.length;
}
ok(total > 0 && report?.success !== false, 'the stock tests did not all pass');
const { PLAN_CASES } = await import(join(pkg, 'test', 'plan-cases.ts'));
const { GENERATED_COUNT, GENERATED_SEED } = await import(join(pkg, 'test', 'generate.ts'));
for (const b of ['numbers', 'state', 'plan']) {
  ok(per[`${b}.test.ts`] > 0 && per[`${b}.test.ts`] === per[`${b}.node.test.ts`], `${b}: ${per[`${b}.test.ts`]} tests in happy-dom, ${per[`${b}.node.test.ts`]} in node`);
}
ok(per['plan.test.ts'] >= PLAN_CASES.length && PLAN_CASES.length >= 80, `plan tests ${per['plan.test.ts']} for ${PLAN_CASES.length} fixed cases`);
ok(per['generated.test.ts'] >= GENERATED_COUNT && GENERATED_COUNT === 5000, `generated tests ${per['generated.test.ts']}; want 5000`);
ok(ms !== null && ms <= 15000, `generated.test.ts took ${ms === null ? 'an unknown time' : `${Math.round(ms)} ms`}; at most 15,000 ms (pnpm verify is near its 1,000 s limit)`);
ok(per['reference-table.test.ts'] >= PLAN_CASES.length, `reference-table tests ${per['reference-table.test.ts']} for ${PLAN_CASES.length} fixed cases`);
finish(
  `KV1: ${total} tests in ${files} files, all passed; ${PLAN_CASES.length} fixed plan cases (${per['plan.test.ts']} tests in happy-dom, ${per['plan.node.test.ts']} in node), ` +
    `${per['state.test.ts']} state and ${per['numbers.test.ts']} number tests per environment, ${per['generated.test.ts']} of ${GENERATED_COUNT} generated sequences (seed ${GENERATED_SEED}) in ${Math.round(ms ?? 0)} ms`,
);
