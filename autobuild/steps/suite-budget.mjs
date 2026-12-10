// Plan tooling of track T08E (not product code; archived with the briefs when the track closes).
//
//   node autobuild/steps/suite-budget.mjs
//
// Checks the change T08ES16 makes to tools/accept/suites.json against the plan's decisions:
// - the suite `workflow-engine` exists with exactly ENGINE_COMMAND, step T08ES15, and a timeout of
//   at least 1.5 times the reading `suite seconds workflow-engine: <n>` of the T08ES15 report
//   (else of the T08ES14 report);
// - `workflow-permissions` has a timeout of at least 1.5 times `suite seconds workflow-permissions`;
// - the seconds were taken from `kpi:k1` only (its timeout between 420 and 600), `test:pwa` keeps 340;
// - no other entry differs from HEAD, apart from those three;
// - docs/DECISIONS.md has a `- T08ES16:` line naming `kpi:k1` and `workflow-engine`.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

export const ENGINE_COMMAND =
  'ERP_KW=1 pnpm test packages/server/test/workflows/leak.test.ts packages/server/test/workflows/exactly-once.test.ts packages/server/test/workflows/latency.test.ts packages/server/test/workflows/triggers.test.ts packages/server/test/workflows/flow.test.ts packages/server/test/procedures/workflows.test.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const errors = [];
const reading = (suite) => {
  for (const step of ['T08ES15', 'T08ES14']) {
    const file = join(root, 'autobuild/reports', `${step}.md`);
    if (!existsSync(file)) continue;
    const m = new RegExp(`suite seconds ${suite}: ([0-9]+(?:\\.[0-9]+)?)`).exec(readFileSync(file, 'utf8'));
    if (m) return Number(m[1]);
  }
  errors.push(`no "suite seconds ${suite}: <n>" line in the T08ES15 or T08ES14 report`);
  return Number.POSITIVE_INFINITY;
};
const now = JSON.parse(readFileSync(join(root, 'tools/accept/suites.json'), 'utf8'));
const head = JSON.parse(execFileSync('git', ['show', 'HEAD:tools/accept/suites.json'], { cwd: root, encoding: 'utf8' }));
const by = (list, id) => list.suites.find((s) => s.id === id);

const engine = by(now, 'workflow-engine');
if (!engine) errors.push('suite workflow-engine is missing');
else {
  if (engine.command !== ENGINE_COMMAND) errors.push(`workflow-engine command differs: ${engine.command}`);
  if (engine.step !== 'T08ES15') errors.push('workflow-engine step must be T08ES15');
  const r = reading('workflow-engine');
  if (!(engine.timeout >= 1.5 * r)) errors.push(`workflow-engine timeout ${engine.timeout} < 1.5 x ${r}`);
}
const perm = by(now, 'workflow-permissions');
const rp = reading('workflow-permissions');
if (!perm || !(perm.timeout >= 1.5 * rp)) errors.push(`workflow-permissions timeout ${perm?.timeout} < 1.5 x ${rp}`);
const k1 = by(now, 'kpi:k1');
if (!k1 || k1.timeout < 420 || k1.timeout > 600) errors.push(`kpi:k1 timeout ${k1?.timeout} must stay between 420 and 600`);
if (by(now, 'test:pwa')?.timeout !== 340) errors.push('test:pwa timeout must stay 340');
const allowed = new Set(['workflow-engine', 'workflow-permissions', 'kpi:k1']);
for (const s of now.suites) {
  if (allowed.has(s.id)) continue;
  if (!isDeepStrictEqual(s, by(head, s.id))) errors.push(`suite ${s.id} differs from HEAD`);
}
for (const s of head.suites) if (!by(now, s.id)) errors.push(`suite ${s.id} was removed`);
if (!isDeepStrictEqual(now.kpiSteps, head.kpiSteps)) errors.push('kpiSteps differs from HEAD');
const decisions = readFileSync(join(root, 'docs/DECISIONS.md'), 'utf8')
  .split('\n')
  .filter((l) => l.startsWith('- T08ES16:'));
if (!decisions.some((l) => l.includes('kpi:k1') && l.includes('workflow-engine'))) {
  errors.push('docs/DECISIONS.md has no "- T08ES16:" line naming kpi:k1 and workflow-engine');
}
if (errors.length) {
  for (const e of errors) console.error(`suite-budget: ${e}`);
  process.exit(1);
}
console.log('suite-budget ok');
