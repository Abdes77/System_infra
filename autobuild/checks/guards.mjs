// Track TVSP2, planner's check (not a builder file; protected in every step). Copied from
// autobuild/archive/TVSP/checks/guards.mjs and adapted. Reviewers are not bound by `protect`, so
// this always-run check repeats the guard for builders and reviewers alike:
// - the count tool and its test are unchanged since the plan commit, and from the last
//   `TVSP2S01: ` commit on the baseline too (TVSP2S01 writes the baseline; nobody after it);
// - the limits (acceptance suites and caps, the under-load 5 s limit), the CI workflow, the frozen
//   contract files, the browser suite, the repository checks (`tools/checks`, the K1/K2 measurements
//   in `tools/kpi`), these checks and the findings list are unchanged since the plan commit;
// - the product sources of tenant isolation, sign-in and permissions, the migrations, the apps and
//   the templates are unchanged since the plan commit (the track repairs tests by cause; a cause
//   in one of these is reported, not repaired). One exception (plan review, round 1): the client
//   API entry `apps/client/server/index.ts` may change in TVSP2S03 (load the server only after the
//   role check, behaviour-identical); its independent review is TVSP2S04, and after TVSP2S04's
//   last commit the file is guarded again.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { changedSince, planBase } from './base.mjs';

const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 });
const first = (args) => git(args).split('\n').filter(Boolean)[0];

export const FROZEN = [
  'docs/contracts/**',
  'packages/*/test/contract/**',
  'tools/contract-frozen.json',
  'tools/contract-baseline.json',
  'tools/contract-pending.json',
];
export const LIMITS = [
  'tools/accept/suites.json',
  'tools/accept/run.mjs',
  '.github/**',
  'e2e/**',
  'playwright.config.ts',
  'playwright.perf.config.ts',
  'playwright.pwa.config.ts',
  'tools/checks/**',
  'tools/kpi/*.mjs',
  'autobuild/checks/**',
  'autobuild/FINDINGS.md',
  'autobuild/RULES.md',
  'autobuild/CHAIN.md',
];
// Tenant isolation, sign-in and permissions (product source), migrations, UI and templates.
// The test helpers inside src (`testing.ts`, `testing/`) are not product code and are not listed.
export const SENSITIVE = [
  'packages/permissions/src/**',
  'packages/db/migrations/**',
  ...[
    'command-log.ts', 'contract.ts', 'db-role.ts', 'env.ts', 'id.ts', 'index.ts', 'isolation-probe.ts',
    'local-superuser.ts', 'migrate.ts', 'online.ts', 'outbox.ts', 'platform-api.ts', 'queue-schema.ts',
    'queue.ts', 'records-split.ts', 'reserved-subdomains.ts', 'resolve-tenant.ts', 'restore.ts',
    'role-safety.ts', 'schema/**', 'snapshot-fake.ts', 'snapshot.ts', 'storage.ts', 'tenant-db.ts',
    'tenant-tables.ts', 'write-path.ts',
  ].map((f) => `packages/db/src/${f}`),
  ...['contract.ts', 'expr/**', 'formula/**', 'index-fill.ts', 'index.ts', 'model/**', 'rollup/**', 'sql/**', 'store/**', 'system.ts'].map(
    (f) => `packages/records/src/${f}`,
  ),
  'packages/server/src/auth/**',
  'packages/server/src/middleware/**',
  'packages/server/src/context.ts',
  'packages/server/src/staff-access.ts',
  'packages/server/src/tenant-admins.ts',
  'packages/server-admin/src/auth/**',
  'packages/server-admin/src/gate.ts',
  'packages/server-admin/src/staff-roles.ts',
  'packages/server-admin/src/staff-rules.ts',
  'packages/server-admin/src/restore/**',
  'packages/api-contract/src/**',
  'packages/api-contract-admin/src/**',
  'tools/isolation/**',
  'tools/tenant-restore/capture.ts',
  'tools/tenant-restore/cli.ts',
  'apps/*/src/**',
  'apps/*/server/**',
  'templates/**',
];

/** The one sensitive file TVSP2S03 may change, reviewed independently by TVSP2S04. */
export const ENTRY_EXCEPTION = 'apps/client/server/index.ts';

if (import.meta.url === `file://${process.argv[1]}`) {
  const problems = [];
  const plan = planBase();
  const s01 = first(['log', '--format=%H', '--grep=^TVSP2S01[a-z]*: ']);
  const s04 = first(['log', '--format=%H', '--grep=^TVSP2S04[a-z]*: ']);
  const countTool = ['tools/test/count.mjs', 'tools/test/count.test.ts'];
  for (const f of changedSince(plan, countTool)) problems.push(`${f} changed since the plan commit (${plan.slice(0, 12)})`);
  if (s01) {
    for (const f of changedSince(s01, ['tools/test/count-baseline.json']))
      problems.push(`${f} changed since TVSP2S01 (${s01.slice(0, 12)}); only TVSP2S01 writes the baseline`);
  }
  for (const f of changedSince(plan, [...FROZEN, ...LIMITS, ...SENSITIVE, `!${ENTRY_EXCEPTION}`]))
    problems.push(`${f} changed since the plan commit (${plan.slice(0, 12)})`);
  if (s04)
    for (const f of changedSince(s04, [ENTRY_EXCEPTION]))
      problems.push(`${f} changed after its independent review TVSP2S04 (${s04.slice(0, 12)})`);
  const harness = readFileSync('tools/test/under-load.mjs', 'utf8');
  if (!/^export const LIMIT_MS = 5000;$/m.test(harness))
    problems.push('tools/test/under-load.mjs: `export const LIMIT_MS = 5000;` is gone (the 5 s limit of KVSP3)');

  if (problems.length) {
    console.error(`guards check failed:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log(
    `guards ok: count tool since ${plan.slice(0, 12)}${s01 ? `, baseline since ${s01.slice(0, 12)}` : ''}; limits, CI, contracts, sensitive sources since ${plan.slice(0, 12)}`,
  );
}
