// Track TVSP, planner's check (not a builder file; protected in every step). Reviewers are not
// bound by `protect`, so this always-run check repeats the guard for them:
// - the count tool, its test and its baseline are unchanged since the last `TVSPS01: ` commit;
// - the acceptance limits, the CI workflow, the frozen contract files and these checks are
//   unchanged since the plan commit (`autobuild: plan for erp-final-TVSP`).
import { execFileSync } from 'node:child_process';
import { planBase } from './base.mjs';

const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 });
const first = (args) => git(args).split('\n').filter(Boolean)[0];
const changed = (rev, paths) => {
  const spec = paths.map((p) => `:(top,glob)${p}`);
  return [
    ...git(['diff', '--name-only', rev, '--', ...spec]).split('\n'),
    ...git(['ls-files', '--others', '--exclude-standard', '--', ...spec]).split('\n'),
  ].filter(Boolean);
};

const problems = [];
const plan = planBase();
const s01 = first(['log', '--format=%H', '--grep=^TVSPS01: ']);
if (!s01) problems.push('no commit "TVSPS01: …" yet: this check runs from TVSPS02 on');
else {
  for (const f of changed(s01, ['tools/test/count.mjs', 'tools/test/count.test.ts', 'tools/test/count-baseline.json']))
    problems.push(`${f} changed since TVSPS01 (${s01.slice(0, 12)})`);
}
for (const f of changed(plan, [
  'tools/accept/suites.json',
  '.github/**',
  'docs/contracts/**',
  'packages/*/test/contract/**',
  'tools/contract-frozen.json',
  'tools/contract-baseline.json',
  'tools/contract-pending.json',
  'autobuild/checks/**',
]))
  problems.push(`${f} changed since the plan commit (${plan.slice(0, 12)})`);

if (problems.length) {
  console.error(`guards check failed:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`guards ok: count tool since ${s01.slice(0, 12)}, limits/CI/contracts since ${plan.slice(0, 12)}`);
