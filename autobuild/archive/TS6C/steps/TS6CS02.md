# TS6CS02 · Worker lanes that open and close while the worker runs

Built on `main` without TS6A.

## Outcome

`startWorker` no longer fixes its databases at start. It keeps one lane per id of a list it asks for again
every 60 s: a new id gets a lane without a restart, an id that left the list loses it cleanly, and the other
lanes never notice. On `main` the list is still the environment's (`dispatchDatabaseIds()`), so the product
behaves as today; TS6CS08 gives it the registry's list, and TS6CS09a closes and opens lanes for sleep with the
same two operations.

In `packages/jobs/src/worker.ts`:

- `StartWorkerOptions` gains `databases?: () => Promise<readonly string[]>` (default: `dispatchDatabaseIds()`)
  and two test seams: `refreshMs?: number` (default the new constant `DATABASES_EVERY_MS = 60_000`) and `reopenMs?: number`
  (default `REOPEN_MS`, unchanged at 5,000 ms: longer than a test may take).
  `databaseIds` (a fixed list) stays and means: never asked again; both at once is a `TypeError`.
- Each lane has its own stop: its loops (dispatch, schedules, dead), its pending reopen, its heartbeat and
  its hourly cleanup end with it. Closing a lane takes no new job, leaves the live builds (the heartbeat
  without its build, as `stop()` does now), lets running jobs end within `graceMs`, closes the queue, and
  after that sends **no query** to that database, pg-boss's own timers included.
- One change at a time per database: an id that comes back while its lane closes is opened after the close;
  an id removed while its lane is still being opened is closed as soon as it is open.
- A refresh never overlaps another. A list that rejects changes nothing and logs `worker.error` with step
  `databases`; opening one database never waits for another that hangs or fails.
- `stop()` works at any moment, also during a refresh, an open or a close, and is safe to call twice.
- Log lines `worker.database_opened` and `worker.database_closed` with the worker id and the database id.

What is there now stays: the promise resolves once every database was tried once, the retry every 5 s, the
start and stop lines, `stopOnSignal`, the build rules of T08ES16b.

## Read

- autobuild/steps/TS6C-common.md (all of it)
- packages/jobs/src/worker.ts (all of it); packages/jobs/src/dispatch.ts lines 39 to 63 (`buildsOverlap`)
- packages/server-admin/test/staff-roles/scratch.ts; packages/jobs/test/worker.test.ts (its helpers `start`, `scratchQueue`, `until`); packages/jobs/test/worker-cleanup.test.ts
- docs/ARCHITECTURE.md section 20.7 (`grep -n "### 20.7"`, that section only)
- `openQueue`, `close` and `work` in packages/db/src/queue.ts

## Owns

- packages/jobs/src/worker.ts, packages/jobs/src/index.ts (exports); a small new file beside it if the lane becomes one
- packages/jobs/test/worker-lanes.test.ts (new)

## Do not change

- packages/jobs/test/worker.test.ts, builds.test.ts, worker-limit.test.ts, worker-cleanup.test.ts, schedules.test.ts, tenant-drain.test.ts: they pin today's behaviour
- packages/db/**, apps/**, tools/kpi/**, packages/jobs/src/drain.ts

## Interfaces

- Provides `databases`, `refreshMs`, `DATABASES_EVERY_MS`, and inside the worker an `open lane` and a `close lane` that TS6CS09a calls.

## Tests

Plain `pnpm test` has one tenant database, and two ids on one database would share a queue and a `jobs.workers` row
(it is keyed by the worker's id alone), so they prove nothing. Use **two scratch databases of the file's own**, copied once
per file with `createFromScratchTemplate` (packages/db/src/testing.ts; exemplar packages/server-admin/test/staff-roles/scratch.ts):
the first holds the platform and the tenant database `main`, the second is `x`. Before the first import of `@erp/db` (dynamic
imports in `beforeAll`) stub the variables of all four roles: `CLIENT_`, `ADMIN_` and `MIGRATOR_PLATFORM_DATABASE_URL`, and
`CLIENT_`, `ADMIN_`, `MIGRATOR_` and `DISPATCH_TENANT_DATABASE_URL` with their `_X` forms. So the row `x` that `createTestTenant`
writes into `platform.databases` stands in the file's own platform, never in the shared one. Pass **no** `schema`: that option is one
name for all lanes; the copies have the product's schema `pgboss` to themselves. Every case checks **in which database** the
job ran and the heartbeat stands, and counts connections with `pg_stat_activity` on that database's name. Pass
`databases` as a function over a variable the test changes, a short `refreshMs`, and a short `reopenMs`.

## Tags

- `lane-opens:` an id added to the list gets a lane and runs a job without a restart
- `lane-closes:` an id that left: its running job ends, its heartbeat in **its** database has no build, and that database has no connection left
- `lane-others-go-on:` the other lane runs a job while one closes and while one hangs opening
- `lane-back:` removed and added again while closing: one lane afterwards, never two
- `lane-list-fails:` a rejecting list keeps every lane and logs step `databases`
- `lane-open-fails:` a database that cannot be opened is tried again and dropped when it leaves the list
- `lane-stop:` `stop()` during an open, a close and a refresh resolves and leaves nothing running
- `lane-fixed:` `databaseIds` is never refreshed; `databaseIds` with `databases` throws
- `lane-interval:` the product's interval is 60,000 ms

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS02` passes (all of packages/jobs and one-reporter.test.ts), the pinned files unchanged
- the report has the lines of the common file, `Verify: exit 0` among them

## Out of scope

- The registry's list (TS6CS08), sleep (TS6CS09a), the drain pass (it lists its databases at each call).

## For the reviewer

- Look for a loop, timer or pending open that outlives its lane, a lane opened twice, and a `stop()` that hangs.
- Does a job that runs while its lane closes settle exactly once?
