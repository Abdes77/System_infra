No changes needed.

# Track T02A: independent review of the staff permissions after merge `59af17c`

Merge `59af17c` joined this track's staff group `jobs` (`jobs.read`, `jobs.manage`) with main's
track T11C staff group `credits` (`credits.read`, `credits.manage`) in 21 conflicted files. This
review did not see the merge being made. It found no defect: the resolution is the plain union of
both sides, so no code, test or document was changed and the only commit is this report.

## What was checked, and the result

**1. Every role holds exactly what each side intended.** A script read `contract.ts` and
`roles.ts` of the merge base (`c6e4bdc`), of the track (`59af17c^1`), of main (`59af17c^2`) and
of HEAD, and built the table "procedure, permission, owner, support" for each.

| Check | Result |
| --- | --- |
| Procedures | base 33, track 37, main 42, merge 46; the merge is exactly track ∪ main |
| Rows that differ from the side they came from | none |
| Rows of the base whose permission or holders changed | none |
| `STAFF_PERMISSIONS` | 15, no duplicate; exactly track ∪ main |
| `owner` | all 15 |
| `support` | `audit.read`, `billing.override`, `credits.read`, `jobs.read`, `support.signin`, `templates.read`, `tenants.read`, `usage.read`; exactly track ∪ main |
| The text read by the script against the running contract (`contractToJson`) | 46 procedures, identical |

The 13 new rows:

| Procedure | Permission | owner | support |
| --- | --- | --- | --- |
| `jobs.overview`, `jobs.failures` | `jobs.read` | yes | yes |
| `jobs.retry`, `jobs.discard` | `jobs.manage` | yes | no |
| `credits.months`, `credits.month`, `credits.schedule` | `credits.read` | yes | yes |
| `credits.setSchedule`, `setUptime`, `compute`, `apply`, `hold`, `waive` | `credits.manage` | yes | no |

**2. No procedure is ungated.** Every one of the 46 has a handler in
`packages/server-admin/src/procedures/index.ts` (both groups), and all pass through `gateStage`
(`gate.ts`, unchanged by both sides). The gate reads the roles from `STAFF_ROLES` in code, and
`staff.me` answers the same list, so a database whose `staff.roles` rows are older cannot widen
or narrow anything. The only route outside the gate is the track's `/api/internal/cron`, opened
by `CRON_SECRET` alone; main added no route. `app.ts` differs from main only by that route and
from the track only by main's multipart reading of the audit input.

**3. Audit.** `READ_ONLY_PROCEDURES` is the union: the three credits reads and the two jobs
reads; the six credits writes and `jobs.retry`, `jobs.discard` are audited. Main made
`staffId` of an audit entry nullable (the monthly credits run); the jobs procedures always pass
the staff id of the session, and nothing of the track reads `platform.staff_audit` assuming a
staff id.

**4. Tenant and database boundaries.** In `erp_e2e`, where the track's role `erp_dispatch` and
main's migration `1105_service_credits.sql` meet, `erp_client` and `erp_dispatch` have no usage
on schemas `platform` and `staff` and no select, insert or delete on `platform.uptime_months`,
`platform.credit_schedule`, `platform.service_credits` or `platform.staff_audit`; `erp_admin`
has no delete on `service_credits` and `staff_audit`, as main intends. The credits code creates
no job and the job code reads no credits table.

**5. Tests of both sides assert what they did.**

- Files that only one side owns are byte-identical to that side: `test/credits/**`,
  `test/boundary/**`, `src/credits/**`, `procedures/credits.ts`, `e2e/admin/credits.spec.ts`
  (main); `test/jobs.test.ts`, `test/cron/**`, `packages/server/test/isolation/**`,
  `procedures/jobs.ts`, `e2e/admin/operations.spec.ts`, `tools/kpi/**` (track).
- For each of the 15 conflicted code and test files, the lines the merge adds and removes
  against main are the same set as the track's change since the base, and the other way round.
  The three files that differ (`router.tsx`, `shell.tsx`, `contract.test.ts`) differ only in one
  line both sides had edited: a header comment, and the name of the groups test, which now lists
  `credits` and `jobs`. No assertion was removed or loosened; the sorted lists hold both sides'
  entries.
- The three commits after the merge (`501cbba`, `945fdbe`, `9c2d8fd`) touch only
  `autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/acceptance/suites.json` and the merge report.
- Frozen contract files: the merge changed none against the track;
  `node tools/checks/frozen.mjs --reviewed` answers "52 frozen files match the manifest and are
  reviewed".

**6. The tests would catch a wrong resolution.** Each change below was made alone in the
working tree, the tests were run, and the file was restored (the tree was clean afterwards).

| Change tried | Tests that failed |
| --- | --- |
| `support` loses `jobs.read` | `contract.test.ts` (2), `coverage.test.ts` (1) |
| `support` loses `credits.read` | `contract.test.ts` (2), `coverage.test.ts` (1) |
| `support` gains `jobs.manage` | `contract.test.ts` (2), `coverage.test.ts` (1) |
| `support` gains `credits.manage` | `contract.test.ts` (2), `coverage.test.ts` (1) |
| `jobs.retry` under `jobs.read` | `contract.test.ts` (1) |
| `credits.apply` under `credits.read` | `contract.test.ts` (1) |
| `jobs.overview` under `credits.read` | `contract.test.ts` (1) |
| `credits.months` under `jobs.read` | `contract.test.ts` (1) |
| the handler of `jobs.retry` dropped | `coverage.test.ts` (2), `gate.test.ts` (1) |
| `jobs.retry` listed as read-only | `jobs.test.ts` (2) |
| `jobs.discard` listed as read-only | `jobs.test.ts` (2) |
| `credits.waive` listed as read-only | `credits/permissions.test.ts` (2) |

## Noted, not changed

- No test names the fifteen `STAFF_PERMISSIONS` as a literal list; `owner` is compared with the
  list itself. A missing entry still fails (`permissionProblems`, `coverage.test.ts`, the type
  of `adminProcedure`), and both sides had it this way before the merge.
- The sidebar shows "Operations" to every signed-in staff member and "Service credits" only
  with `credits.read`. Each is its own side's design; the Operations page asks for no data
  without `jobs.read` (`operations/page.test.tsx`) and both seeded roles hold it.
- `docs/DECISIONS.md` has no line for this union. None is needed: neither side's decision
  changed, and `docs/ARCHITECTURE.md` section 13 and `docs/THREAT_MODEL.md` state the merged
  roles correctly.

## Commands run

| Command | Exit | Result |
| --- | --- | --- |
| `pg_ctlcluster 16 main start` | 0 | already running |
| `git merge-tree --write-tree --name-only 59af17c^1 59af17c^2` | 1 | the 21 conflicted files (objects only, no checkout) |
| `git diff` of `59af17c` against each parent and of each parent against `c6e4bdc` | 0 | point 5 |
| the matrix script (point 1), and `tsx` on the running contract | 0 | point 1 |
| `pnpm vitest run` of `contract.test.ts`, `coverage.test.ts`, `gate/gate.test.ts` | 0 | 32 of 32 passed |
| `pnpm vitest run` of `coverage.test.ts`, `boundary/audit.test.ts`, `jobs.test.ts`, `credits/permissions.test.ts`, `packages/server/test/isolation/staff.test.ts` | 0 | 128 passed, 4 skipped |
| the twelve changes of point 6, each with the tests above | 1 each | as listed |
| `node tools/checks/frozen.mjs --reviewed` | 0 | frozen ok |
| `pnpm verify` | 0 | 354 files passed, 7 skipped; 10425 tests passed, 13 skipped; `verify: ok` |
| `pnpm exec playwright test e2e/admin/credits.spec.ts e2e/admin/operations.spec.ts --trace off` | 0 | 4 passed (owner and support in the browser, both groups) |
| `psql` as `postgres` on `erp_e2e`: privileges of `erp_admin`, `erp_client`, `erp_dispatch` | 0 | point 4 |

The full browser suite was not run (GitHub's e2e job runs it on the pull request). No server or
worker is left running. Nothing pushed.
