# TS9BS07 · The upkeep job and the daily check

## Outcome

In a tenant with the key, stored totals build and keep themselves up to date in the background, at most about half a minute behind.
Once a day a job compares them with the records and replaces what is wrong. In a tenant without the key the copies are deleted within a day.

## Read

- autobuild/steps/TS9B-common.md (all of it; section 2 items 4 to 7 and 10)
- packages/records/src/store/rollup/index.ts and the two files behind it
- packages/server/src/jobs/records-counts.ts and records-index-fill.ts (a scheduled job, its budget, its options for tests), formula-recalc.ts (the comment on `ctx.commit` and `again`)
- packages/jobs/src/registry.ts (`JobContext`), run.ts (`runHandler`, `decide`), schedules.ts (`wouldRun`); docs/HOWTO.md "Add a job", "Add a schedule"
- packages/server/test/background/records-counts.test.ts, packages/server/test/isolation-jobs/README.md and records.ts, packages/server/test/isolation/jobs.test.ts lines 1 to 60
- `platformApi().tenant_runtime` as used in packages/server/src/jobs/connections-oauth-refresh.ts

## Owns

- packages/server/src/jobs/totals-sync.ts, totals-check.ts, their lines in jobs/index.ts
- packages/jobs/src/registry.ts and run.ts: one optional member `n?: number` of `JobContext`; the constant named below
- packages/server/test/background/totals-sync.test.ts, totals-check.test.ts, packages/server/test/isolation-jobs/totals.ts

## Do not change

- packages/records/src/store/rollup (repair a fault only, with a test there), other jobs, contract tests

## `totals.sync` (queue `bulk`, feature `totals.rollups`, schedule every 60 seconds)

- `JobContext.n`: how many times this run was continued with `again` (`data.n`; 0 for the first). Add it in `runHandler`; nothing else of the runner changes.
- A run works for at most `SLICE_MS` (packages/server/src/limits/bulk.ts), stops early on `ctx.signal`, and always finishes the change it began: first the rebuild checks (`readPass`, `rebuildReasonOf`), then upkeep of every `building` and `live` rollup until its pass is complete, then
  building, then deleting rollups in `disabled` or `failed` that still have members or rows. Schema from `defaultSchemaOf` (an option for tests, as in records-index-fill.ts).
- Each change is one `ctx.commit` with `lockTotals(tx, 'try')` first; `TotalsBusy` ends the run without `again` and without an error (another run is at work). One change covers up to five batches of 1,000 records, or all rollups' small upkeep of a pass, so it stays far inside the
  5 s transaction limit and an active tenant gets few audit rows. Nothing to do: no change at all. Audit: action `totals.sync`, object `{ kind: 'totals', id: tenantId }`, detail counts only; one event `totals.synced`.
- A data error (`isDataError`) of one rollup sets that rollup `failed`, reason `data`; the others go on.
- What is next, only when `ctx.event` is absent: work left and `n < 10`: `{ again: { afterSeconds: 0 } }`; nothing left but an active rollup and `n < 3`: `{ again: { afterSeconds: TOTALS_SYNC_SECONDS } }`; else nothing (the next schedule starts anew). Set `TOTALS_SYNC_SECONDS` in
  `packages/records/src/rollup/constants.ts` from 20 to 15, so the pauses fill the minute (two tests of TS9M repeat the number: constraints.test.ts and browser-bundle.test.ts in packages/records/test/rollup; change it there, nothing else). A run started by an event does its slice and ends.

## `totals.check` (queue `bulk`, feature `core`, schedule every 86,400 seconds)

- The tenant has the key: `checkSlice` for each `live` rollup not checked for 20 hours, within `SLICE_MS`; `checked_at` and `check_after` are written once per rollup and run. A difference: `rebuildRollups(..., 'mismatch')` and one log line `totals.mismatch {"tenantId","rollupId","kind"}` as other
  jobs log. `again` with 0 seconds while rollups are left and `ctx.event` is absent.
- The tenant has not: active rollups become `disabled` with reason `feature_off`, and members and rows are purged until none is left. A tenant that never had the key costs one read.

## Tests, names with these tags

- `sync-end-to-end:` rows inserted for a rollup, runs through `runJobsUntilIdle` and the handler: `live`; then saves, a delete and an undelete through a store are in the stored rows after the next run
- `sync-with-event:` started by an event it ends without `again` and its event is processed; `sync-drain:` the same through `drainOnce`
- `sync-overlap:` two runs at once: one works, the other ends quietly, rows are right; `sync-schedule:` the schedule queues for a tenant with the key only, and the chain of `again` ends inside the minute
- `check-rebuild:` a corrupted stored row and a corrupted member are found and rebuilt; `check-log:` the line holds ids and the kind only
- `key-off-purge:` the key is taken away: after the next daily run no member or row is left in the tenant, and another tenant's stay

The isolation entries for both jobs assert what design 5.3 case 2 says: B and C hold rollups, members and change-log rows of the same type ids; a run for A changes none and `produced` shows A's rows only.

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s07` passes
- `pnpm test packages/jobs packages/server/test/isolation/jobs.test.ts packages/server/test/background` passes
- `node -e` or a test shows `registerServerJobs()` twice defines each job once
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`

## Out of scope

- Which rollups exist (TS9BS08); the request path (TS9BS09).
