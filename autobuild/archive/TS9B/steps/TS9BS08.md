# TS9BS08 · The upkeep job and the daily check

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
- packages/jobs/src/registry.ts and run.ts: the looping `again` below, packages/jobs/test/run.test.ts; docs of it in the comment; the constant named below
- packages/server/test/background/totals-sync.test.ts, totals-check.test.ts, packages/server/test/isolation-jobs/totals.ts

## Do not change

- packages/records/src/store/rollup (repair a fault only, with a test there), other jobs, contract tests

## `totals.sync` (queue `bulk`, feature `totals.rollups`, schedule every 60 seconds)

**The loop.** `JobResult` gains `again: { afterSeconds?: number; loop?: true }`. With `loop` the runner sends the continuation with `n = data.n % 2 + 1` in place of `data.n + 1`: 1 and 2 in turn. The queue keeps one waiting or running job per key `<job>:<tenant>#<n>` (`QUEUE_POLICY`) and `send` answers null for a second one, so two loops of a tenant end as one within a step, and a
scheduled start (`#0`) beside a living loop adds nothing. Without `loop` nothing changes. That is the whole change of the runner; the running job has the other key, so its continuation is not refused by itself. (Two runs of one tenant never run at the same time in `bulk`: its limit per tenant is one.)

- A run works for at most `SLICE_MS` (packages/server/src/limits/bulk.ts), stops early on `ctx.signal`, and always finishes the change it began: first the rebuild checks (`readPass`, `rebuildReasonOf`), then upkeep of every `building` and `live` rollup until its pass is complete, then
  building, then deleting rollups in `disabled` or `failed` that still have members or rows. Schema from `defaultSchemaOf` (an option for tests, as in records-index-fill.ts).
- Each change is one `ctx.commit` with `lockTotals(tx, 'try')` first; `TotalsBusy` ends the run's work without an error and counts as work left (staff, the plan job or a restore holds the lock for a moment; the loop must not die of it). One change covers up to five batches of 1,000 records, or all rollups' small upkeep of a pass, so it stays far inside the
  5 s transaction limit and an active tenant gets few audit rows. Nothing to do: no change at all. Audit: action `totals.sync`, object `{ kind: 'totals', id: tenantId }`, detail counts only; one event `totals.synced`.
- A data error (`isDataError`) of one rollup sets that rollup `failed`, reason `data`; the others go on.
- What is next, only when `ctx.event` is absent: work left: `{ again: { afterSeconds: 0, loop: true } }`; nothing left but an active rollup: `{ again: { afterSeconds: TOTALS_SYNC_SECONDS, loop: true } }`; no active rollup and nothing to delete: nothing, the loop ends. A run started by an event does its slice and ends; the schedule (60 s) starts the loop, and starts it again
  after a crash. Set `TOTALS_SYNC_SECONDS` in `packages/records/src/rollup/constants.ts` from 20 to 15 (two tests of TS9M repeat the number: constraints.test.ts and browser-bundle.test.ts in packages/records/test/rollup; change it there, nothing else).

**Why 30 s hold, also after a burst.** Between the end of one pass and the reading of the next lie at most: the pause 15 s, the queue's polling 2 s, and work begun before upkeep in the next run (the rebuild checks, under 1 s). Reading and applying take up to a slice, 4 s. So a save waits at most about 15 + 2 + 1 + 4 = 22 s, on average half of it; a slice of another `bulk` job of the same tenant in between (an import, the daily check) adds at most 6 s, still under 30. After a burst, or while a rollup is being built, there
is no pause at all: each run begins with upkeep and the next follows after about 2 s of polling, so the wait is about 4 + 2 + 4 = 10 s, plus one slice for each 30,000 or so changed records left. No count of slices ends the loop, so no minute without a run can follow a burst. Only a dead loop waits for the schedule (60 to 70 s, claimed every 10 s). In drain mode the cron's minute is the pause.

## `totals.check` (queue `bulk`, feature `core`, schedule every 86,400 seconds)

- The tenant has the key: for each `live` rollup not checked for 20 hours, `checkRows` slice after slice from `checkRow` until every key was compared, then one `checkMembers`; position and time through `saveCheck`, one change per run. Within `SLICE_MS`; `again` with 0 seconds and `loop` while a comparison is unfinished and `ctx.event` is absent, so a large rollup is finished over many runs and never starts anew each day.
  A difference: `rebuildRollups(..., 'mismatch')` and one log line `totals.mismatch {"tenantId","rollupId","kind"}` as other jobs log.
- The tenant has not: active rollups become `disabled` with reason `feature_off`, and members and rows are purged until none is left. A tenant that never had the key costs one read.

## Tests, names with these tags

- `sync-end-to-end:` rows inserted for a rollup, runs through `runJobsUntilIdle` and the handler: `live`; then saves, a delete and an undelete through a store are in the stored rows after the next run
- `sync-with-event:` started by an event it ends without `again` and its event is processed; `sync-drain:` the same through `drainOnce`
- `sync-overlap:` two runs at once: one works, the other finds the lock taken and changes nothing, rows are right and one loop goes on; `sync-schedule:` the schedule queues for a tenant with the key only; the loop ends when no rollup is left
- `loop-merges:` (packages/jobs/test/run.test.ts) continuations alternate between keys 1 and 2; two loops of one tenant become one; without `loop` the number still grows
- `sync-burst:` more changes than five slices hold, then a single save: every run answers `again` without a pause until upkeep is done, upkeep comes before building in each, then the pause is 15 s and the loop goes on; counted with the times above the single save is in within 30 s. The same with a build going on
- `check-resumes:` a rollup whose comparison needs several runs is finished, and a stop between two runs goes on where it was
- `check-rebuild:` a corrupted stored row and a corrupted member are found and rebuilt; `check-log:` the line holds ids and the kind only
- `key-off-purge:` the key is taken away: after the next daily run no member or row is left in the tenant, and another tenant's stay

The isolation entries for both jobs assert what design 5.3 case 2 says: B and C hold rollups, members and change-log rows of the same type ids; a run for A changes none and `produced` shows A's rows only.

## Done when

- `node autobuild/steps/ts9b-checks.mjs cases s08` passes
- `pnpm test packages/jobs packages/server/test/isolation/jobs.test.ts packages/server/test/background` passes
- `node -e` or a test shows `registerServerJobs()` twice defines each job once
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`

## Out of scope

- Which rollups exist (TS9BS09); the request path (TS9BS10).
