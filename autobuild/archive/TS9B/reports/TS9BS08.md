STATUS: DONE

# TS9BS08 · The upkeep loop and the daily check

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s08`: `ts9b-checks cases s08: ok`.
- `pnpm test packages/jobs packages/server/test/background`: 33 files passed, 1 skipped; 273 tests passed, 3 skipped (the slow volume tests, as before).
- `pnpm test packages/server/test/isolation/jobs.test.ts`: 54 passed, with the cases `tenant job totals.sync` and `tenant job totals.check`.
- `registerServerJobs()` twice defines each job once: first test of `packages/server/test/background/totals-sync.test.ts` ("registerServerJobs() again defines nothing twice; ...").
- The full `pnpm verify`, second run: `verify: ok in 1680.4 s`, `TS9B-EXIT 0`.

Verify: exit 0

The first full run ended with 1. Three tests outside this step were red, and each passes alone (22, 40 and 9 tests):

- `tools/db/prune-test-tenants.test.ts` (120 s limit) and `packages/server-admin/test/plans/billing-policies.test.ts`: both known from earlier steps.
- `tools/kpi/test/kpi.test.ts`: new. Its `beforeAll` timed out in 10 s on the lock that test-tenant deletion holds; probably a result of the first one, which was running then.

They are TS9B-08-1 to TS9B-08-3 in `autobuild/FINDINGS.md`. Before the second run I deleted 2,670 closed test tenants from the local test database with `tools/db/prune-test-tenants.mjs --all`.

## What was built

- `packages/jobs/src/registry.ts`, `run.ts`: `again.loop`. The continuation gets the number 1 or 2 in turn; without `loop` nothing changes.
- `packages/server/src/jobs/totals-sync.ts`, `totals-check.ts`, and their lines in `jobs/index.ts`.
- `TOTALS_SYNC_SECONDS` is 15, also in the two tests of TS9M.
- Tests: `totals-sync.test.ts` (11), `totals-check.test.ts` (6), two `loop-merges:` tests, the isolation entries in `isolation-jobs/totals.ts`.

A livelock found while testing `sync-burst:`, and repaired in the job: a pass stores its position as a transaction number. A run that stopped inside the transaction it began with left the next run at the same place, for ever when one transaction holds more changes than a slice. The run now goes on past that point. It has a test of its own ("a transaction with more changes than a slice holds").

Reused:
- `@erp/records/rollup-maintenance` (all reads and writes of stored totals), `runBudget` (records-index-fill.ts), `defaultSchemaOf`, `SLICE_MS`, `TOTALS_BATCH`, `ctx.commit`, `platformApi().tenant_runtime`.
- Tests: `packages/records/test/rollup/support.ts`, `dropTenants` (records-index-fill-support.ts), `scratchQueue`, `runJobsUntilIdle`, `drainOnce`, `runSchedules`.
- No search for outside code: nothing generic in this step (rule 14).

Deviations:
- `sync-end-to-end:` the record store has no undelete. The test writes the row back and sends the event `record.restored` through `commitChange`.
- `sync-burst:` runs with a slice of one batch, not of 4 s, so that 5,500 changes need more than five slices. The seconds are the measured run times plus the pauses and 2 s of polling per run; the pauses are read from the queue, not waited for. The real 4 s slice is only covered by adding up the constants.
- `sync-overlap:` the queue never gives out two `bulk` jobs of one tenant, so the test marks the second one running by SQL.
- One change also begins no further batch after 2 s, besides the five batches of the brief. Rollups are brought up to date oldest first.
- `totals.check` leaves out a rollup that upkeep is about to replace. After a comparison that ends with an error it still compares the others, then the run fails.
- A second log line, `totals.data_error`, holds ids and the database's error code only.
- An extra file, `packages/server/test/background/totals-support.ts`, holds what the two test files share.

Known limits:
- `checkRows` on one key too large for the database's time limit (5 s per transaction in an API process, 10 s per statement) fails every day; that rollup then stays unchecked, the others do not. For TS9BS14 and TS9BS15 to measure. Tested with a comparison that errors, not with one that is slow.
- While an old write transaction stays open, the horizon stands still. A backlog larger than a slice is then read again from the same place until that transaction ends.

Skipped: none
