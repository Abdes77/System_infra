STATUS: DONE

Verify: exit 0
Rule 14: nothing generic in this step

## Done when

1. `node autobuild/steps/ts6c-checks.mjs cases TS6CS02` passes, the pinned files unchanged.
   Output: `the step's new test files take 7.0 s (limit 15 s)`, `ts6c-checks cases TS6CS02: ok`, exit 0.
   `git diff HEAD --name-only -- packages/jobs/test packages/db apps tools/kpi` prints nothing
   (`packages/jobs/test/worker-lanes.test.ts` is new, 13 tests).
2. The lines of the common file stand in this report. The full `pnpm verify` ran once, alone:
   `verify: ok in 1442.0 s`, `TS6C-EXIT 0`.

## What was built

- `packages/jobs/src/lane.ts` (new): `startLane(databaseId, settings)`, one database's queue, heartbeat, hourly
  cleanup and loops, and `close()`. Moved from `worker.ts` with its behaviour: the job handler, the loops, the opening.
- `packages/jobs/src/worker.ts`: `databases`, `refreshMs`, `reopenMs`, `DATABASES_EVERY_MS`, the refresh, and inside
  `startWorker` the two operations `openLane(databaseId)` and `closeLane(databaseId)` for TS6CS09a.
- `packages/jobs/src/index.ts`: exports `DATABASES_EVERY_MS`; `BEAT_MS` and `DISPATCH_EVERY_MS` now come from `lane.ts`.

## Limits a reviewer should know

- Between the call of `close()` and pg-boss's stop lie the end of the passes under way and the last heartbeat. A job
  claimed in that window still runs and settles normally, as with `stop()` before this step: the frozen `Queue` has no
  way to stop claiming without closing.
- A job that outlives the grace is failed by pg-boss and retried, while its handler may go on in this process, now also
  after a lane close. `tenant.jobs_done` keeps an event job to one effect, as for an expired run. There is no test for this.
- After a close "no connection" means the lane's own (role `erp_dispatch`), which is what the tests count. The pool
  `getTenantDb` opened for the jobs (`packages/db`, frozen here) keeps idle connections for up to 20 s, without a query.
- A `databases()` that never answers blocks later looks at the list, and at the start also the promise of
  `startWorker`. TS6CS08's list needs a time limit of its own; the option's comment says so.

Decided: (the same as in `docs/DECISIONS.md`)
- The lane is a file of its own; `worker.ts` keeps the list, `openLane`, `closeLane` and the stop.
- A list never read yet is asked for again after `reopenMs` (5 s), not after 60 s.
- Ids of `databases` are compared in lower case, as `openQueue` reads them.
- `stop()` waits for a lane at most the grace and 5 s more (one that hangs while opening: the grace alone), logs
  `worker.error` step `close` and resolves; before, a hanging database held it for ever. A closing lane gives its passes,
  and then its last heartbeat, the grace each and closes the queue all the same.
- A lane told to close before its first heartbeat writes none; `worker.database_closed` is logged only for a lane that
  logged `worker.database_opened`.

Deviations:
- The lanes of the first list open side by side, not one after the other: opening one must not wait for another that hangs.
- `docs/ARCHITECTURE.md` 20.7 is not touched: TS6CS15 writes that section.

Skipped: none
