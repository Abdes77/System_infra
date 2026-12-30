STATUS: DONE

# TUP5S02 · tenant.personal_users, the four feature keys, the limits, the KPI runner

Built: migration `packages/db/migrations/tenant/4700_personal_users.sql` with its Drizzle definition, manifest entry, row factory and world row; `markPersonal` in `packages/db/src/personal.ts`; the keys `personal.layout`, `personal.fields`, `personal.pages`, `personal.share` (off, in no plan); `PERSONAL_LIMITS` in `packages/config/src/personal/limits.ts`; the runner `tools/kpi/personal.mjs`.

## Done when

1. `node autobuild/steps/tup5-checks.mjs cases packages/db/test/personal-users-table.test.ts 'personal_users=9'`
   -> `tup5 cases: 14 cases of packages/db/test/personal-users-table.test.ts passed; personal_users=9`
2. `node autobuild/steps/tup5-checks.mjs cases tools/kpi/test/personal.test.ts 'kpi personal=6'`
   -> `tup5 cases: 7 cases of tools/kpi/test/personal.test.ts passed; kpi personal=6`
3. `pnpm test packages/db/test/tenant-tables.test.ts packages/db/test/write-path/exports.test.ts packages/config/test/personal-limits.test.ts packages/api-contract/test/contract.test.ts packages/server/test/billing`
   -> `Test Files 21 passed (21)`, `Tests 279 passed (279)`
4. `ERP_CONTRACT=1 pnpm exec vitest run packages/db/test/contract packages/server/test/isolation/tables.test.ts packages/server/test/isolation/whole.test.ts`
   -> `Test Files 9 passed (9)`, `Tests 2051 passed (2051)`
5. `node autobuild/steps/tup5-checks.mjs surface`
   -> `tup5 surface: 48 path(s) changed by this track since 640ee88df: none it must not touch, nothing deleted outside autobuild/, no new environment read`

Also run: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (exit 0 each); `procedures.test.ts`, `jobs.test.ts` and `client-role.test.ts` of the isolation suite with the new row in the world, with `tools/seed/platform.test.ts` and two files of this step (546 passed). `node autobuild/steps/tup5-checks.mjs sources` and `sourcesHash()` of the runner print the same hash. `node tools/kpi/personal.mjs` exits 1 today: there is no measure yet.

Faults planted, one at a time, and restored:
- `do nothing` in `markPersonal`: 4 cases red, the lock case among them.
- The user condition left out of `markPersonal`: only the case `personal_users statement` goes red. It reads the text, because the conflict target already names the user and the rows come out the same.
- A second condition behind the user's: `personal_users statement` red.
- `personal_users` out of `TENANT_TABLES`: 3 red.
- `personal.share` let into the plan list of `packages/server/src/testing.ts`, then of `packages/server/test/billing/support.ts`: `plan-keys.test.ts` red each time. `personal.layout` in `STANDARD_PLAN` of `tools/seed/platform.mjs`: `tools/seed/platform.test.ts` red.
- The sources left out of `detail`: 1 red.
- Row security of the table switched off in the local database `erp_test` (what the migration without `protect` would leave): 14 red, the four K1 cases of the table among them; switched on again, policy and grants as before.

For the reviewer: a key planted in `STANDARD_PLAN` stays in the local database after the code is restored, because the seed only adds rows. I removed mine: `delete from platform.plan_features where plan_key = 'standard' and feature_key = 'personal.layout'` in `erp_test`.

Rule 14: nothing here is generic enough to search a package for. Reused: `ownColumns` and `ownRows`, `seedWorkflowRows` and the row factories, `writeReading` and `gateExit` (`tools/kpi/lib.mjs`), `logRow` and `stepTag` (`tools/kpi/k3.mjs`), `readingRow` (`tools/kpi/sites.mjs`, whose runner is the pattern of this one).

K1 asks: `TENANT_TABLES` in `packages/db/src/tenant-tables.ts` (`tenant-tables.test.ts` fails for a table without a restore kind); a row factory in `packages/db/test/tenant-rows.ts` (`tables.test.ts` and the frozen SQL isolation test fail for a table without one); `packages/db/test/client-role.extras.json` (the frozen test of the client role's grants names every grant); a row of each tenant in `packages/server/test/isolation/world.ts` (so that the fingerprint of the neighbour has something to lose; `fingerprint` finds the table in the catalog by itself); the counts of `tenant-tables.test.ts` (56 to 57 `restore`). The migration calls `tenant_fn.protect`, which the frozen catalog test asks of every tenant table.

Deviations:
- `packages/server/test/billing/plan-keys.test.ts` is new and not under "Owns": without it a personal key let into one of the two helper plans turned no test red. For it `TENANT_FEATURES` of `packages/server/src/testing.ts` is exported, and the list in `packages/server/test/billing/support.ts` moved out of the function into the exported `PLAN_FEATURES`, unchanged but for the new line.
- `@erp/db` also exports the type `PersonalPart`.
- The lock case was wrong in its first form and failed once in this step: it looked for the waiting call from inside a transaction, where `pg_stat_activity` keeps what the first look found. It now looks from a connection without a transaction; 8 runs in a row passed, then the gate command.
- The `docs/KPI_LOG.md` row holds `detail` as the reading, so a measure's `detail` must hold its numbers (said at the head of the runner).

Skipped: none.

The full verify ran twice, on the same source tree (54819a00edd76f99), with nothing beside it:
- First run: exit 1 in 2364 s; 84,114 tests passed, 0 failed, but the `afterAll` hooks of `tools/backup/test/heartbeat.test.ts` (60 s) and `packages/db/test/tenant/for-each-tenant.test.ts` (10 s) ran out of time, both in `drop database`. The PostgreSQL log says why: from 10:59:54 to 11:00:39 every `drop database` was "still waiting for backend with PID 16060 to accept ProcSignalBarrier", and that backend was a connection of `erp_dispatch` to `erp_t12a_playbooks_c5ae806d`, the scratch database of `packages/server-admin/test/playbooks/work.test.ts`, left in the middle of its sign-in and ended at 11:00:40 by "canceling authentication due to timeout". No file of this step is involved.
- Each of the two alone: `heartbeat.test.ts` 8 passed, `for-each-tenant.test.ts` 2 passed.
- Second run: exit 0; 2,137 files and 84,114 tests passed. Nothing was changed between the runs.

For the chain session: the abandoned connection of `playbooks/work.test.ts` can turn any full verify red in the same way; it is not repaired here (not this step's file).

Verify: exit 0 in 2325 s
