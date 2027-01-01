STATUS: DONE

# TS9BS09: The plan job: which stored totals a tenant keeps

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s09`: `ts9b-checks cases s09: ok`. With `legacy`: also `ok`.
- `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/totals packages/config/test packages/permissions/test`: `Test Files 77 passed (77)`, `Tests 9387 passed (9387)`.
- The full `pnpm verify`, second run: `Test Files 1509 passed | 26 skipped`, `Tests 57887 passed | 48 skipped`, `verify: ok in 1754.6 s`, `TS9B-EXIT 0`. No file but this report was changed after it.

Verify: exit 0

The first full run ended with 1, with two red tests:

- `packages/server/test/inbox/kpi.test.ts` (KINB1): caused by this step. The test expects every job of its tenants to end `done`. `totals.plan` runs on their publish and ended `skipped`, because they did not have the key. The test's tenants now get `totals.rollups`, as they already get `inbox.ai.reply`; the assertion is unchanged.
- `tools/db/prune-test-tenants.test.ts` (120 s limit): known from earlier steps, passes alone (40 of 40). It is TS9B-09-1 in `autobuild/FINDINGS.md`. Before the second run I ran `tools/db/prune-test-tenants.mjs --all` on the local test database; it deleted 1 closed tenant.

## What was built

- `packages/server/src/totals/plan-tenant.ts`: `planTenant`. It first decides in a read. Only when something differs does it make one change: it waits for the tenant's lock, reads the rollups again and decides anew.
- `packages/server/src/jobs/totals-plan.ts` and its line in `jobs/index.ts`: queue `bulk`, feature `totals.rollups`, on `config.published` and every 86,400 s.
- `packages/server/test/background/totals-plan.test.ts`: 11 tests. All nine tags of the brief, one for the registration, and one for a run that waits for the lock and finds the work done.
- The isolation entry `totals.plan` in `isolation-jobs/totals.ts`: B's pages show more than A's, and the shared type is large in B and C but small in A. A must get only the rollup of its own page.

Reused:
- `planRollups`, `definitionAllowed`, `TOTALS_PLAN_FROM`, `TOTALS_UNUSED_DAYS`, `totalsShapesOf`; `storedRollups`, `insertRollup`, `markUnneeded`, `setRollupState`, `lockTotals`, `readPass`, `rebuildReasonOf`, `rebuildRollups`; `isActive` and `TOTALS_SYNC_JOB` of `totals-sync.ts`; `nodesOf`, `rolesOf`, `toSchemaView`; `expandRoleVars`, `ROLE_VARIABLES`; `ctx.commit`, `jobEvent`.
- Tests: `totals-support.ts`, `packages/records/test/rollup/support.ts`, the job `records.counts` for the counts.
- No search for outside code: nothing generic in this step (rule 14).

Deviations:
- `packages/server/src/usage-sweep.ts`: the body of `defaultSchemaOf` is now `publishedConfigOf` (the whole published configuration), which `defaultSchemaOf` calls. The plan needs pages and roles too, and a second loader would have been a copy.
- Files outside "Owns": that one, `packages/server/test/background/totals-support.ts` (registers the job with the options a test sets) and `packages/server/test/inbox/kpi.test.ts` (see above).
- `packages/permissions/src/index.ts` needed no line: it exports `vars.ts` already.
- A staff rollup whose definition no longer fits its type is left to `totals.sync` (at most 60 s later). I read "Rollups of `source = 'staff'` are only touched by the next line" strictly.
- A staff rollup switched off with the feature returns only if its row is the newest of its definition, none is active and the type still allows it. Otherwise an old row would undo, every day, what staff switched off later.
- `plan-role-variable:` no publish lets an unknown variable through, so that part of the test changes the configuration after it was loaded.
- `plan-config:` and most other cases run the job alone, as the daily schedule starts it, so that no other job can have done the work. `plan-figure:`, `plan-publish:` and the first half of `plan-small-type:` go through the publish event.

Known limits:
- A new measured field on every publish makes a new rollup each time, and the old ones stay active for 7 days. The limits of 8 per type and 24 per tenant hold for what is needed, not for needed and unneeded together. This follows the design (2.17); TS9BS14 and TS9BS15 may want to measure it.
- A type is planned only once `records.counts` has counted it, and then at the next publish or daily run.

Skipped: none
