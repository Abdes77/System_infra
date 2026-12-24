# TS6CS08 · The worker and the drain pass follow the registry (needs TS6A in main)

## Outcome

A database added to the registry gets a queue in every running worker within 60 s without a restart; a
retired or disabled one loses it; a restored copy never has one. The stand-in for the worker (the drain pass
of the every-minute cron routes) serves the same databases, and costs nothing while a worker lives.

1. `startWorker` takes its list from `queueDatabases()` (TS6CS07) through the lanes of TS6CS02. At start it must not wait for the
   platform: `main` is opened at once, **and only `main`**. Every other id of the environment waits for the first list that answers, since only the
   registry knows whether it is a restored copy or disabled. Later a list that fails keeps the open lanes and opens none; one that has not answered after 30 s counts
   as failed, or a hanging platform would end the looks for good (nothing limits the list today). At most 8
   lanes are opened at once. A dedicated database is opened with `oneTenant`: `openQueue` is called in `startLane` (packages/jobs/src/lane.ts), so the kind has to get
   there; the seam `databases` of the pinned tests stays a list of ids, and an id without a kind is `shared`.
2. **A sign of life on the platform.** Every `BEAT_MS` the worker writes the job cursor `jobs.serves:<kind>` (kinds `worker`, `staff`), JSON
   `{ at, worker, serves: [ids] }`, the ids whose lane is open (from TS6CS09a on also those it put to sleep). One write for all
   databases. Two workers of a kind overwrite each other; each names what it serves. A worker started with `tenantIds` or `schema` serves
   only a part and must not say it serves the database: it writes the cursor only with the test seam `serves: true`.
3. `drainOnce` reads that cursor first and leaves every named database alone, **without a connection**, while `at` is younger than
   `DRAIN_LIVE_SECONDS` (30 s) and not more than 60 s in the future. For the others it does what it does today (a queue is opened to ask
   `liveWorker`), from `queueDatabases()`; when that rejects, one `drain.error` line and the last list this process read, or `main` alone. The
   cursor unreadable: as today. The cursor obeys the drain's test seams, or tests that share one platform fail at random: with `workerIds` it counts
   only when its `worker` is in that list (`[]` counts none), and its age is measured against `now` when that is given. With more databases than fit in the budget the pass starts at `minute % count`, so none is starved.
4. **A database the registry does not list is not served.** `databases_list` leaves retired rows out, so today a process started after a
   retirement serves a retired database, a restored copy among them, that a variable still names (known gap of TS6CS07, autobuild/reports/TS6CS07.review.md).
   Repair it in `queueDatabases` (packages/db/src/queue.ts): once the list has answered, an id of the environment other than `main` that is not in it is left out,
   with one log line per process and id (id only). Nothing is lost by it: `platform.tenants.database_id` references `platform.databases`, so a
   database without a row holds no tenant. `main` is always served unless its row forbids it, as now. Correct the header comments and the cases of packages/db/test/registry/dispatch.test.ts that
   say the old rule (each named in the report), and write the line in docs/DECISIONS.md that replaces TS6CS07's on this gap.
5. **Within 70 s for real.** The list is cached for 60 s and the worker asks every 60 s: a timer a moment early gets the old list, and a new database waits
   about 120 s. The worker's look must not be answered from a list older than the look before it; registry.ts has no such option today: add one to `listDatabases` (an answer at most so old, which also refreshes the cache; calls at the same time share one query) and pass it through `queueDatabases`. Prove it with both real intervals on a fake clock.
6. `databaseIds` (tests) works in both as before, and an id neither the environment nor the registry knows is still a `TypeError`.
7. The staff worker (`apps/admin/server/worker.ts`) and the client worker need no change of their own; prove it for both roles.

The report has the line `Load:` with the measured queries a second and connections of one idle shared and one idle
dedicated lane, and what that makes for 300 dedicated databases (all awake) in one worker.

## Read

- autobuild/steps/TS6C-common.md (all of it)
- packages/jobs/src/{worker,lane,drain}.ts; `queueDatabases` and `oneTenant` in packages/db/src/queue.ts
- the helpers at the top of packages/jobs/test/worker-lanes.test.ts and packages/jobs/test/drain.test.ts; packages/jobs/test/fixtures/worker-child.ts from `interface ChildConfig` on
- packages/server-admin/test/staff-roles/scratch.ts; packages/server/src/routes/cron.ts lines 30 to 50 and 95 to 112

## Owns

- packages/jobs/src/{worker,lane,drain,index}.ts
- `queueDatabases` and the comments on it in packages/db/src/queue.ts, its option for a list of limited age, there and in `listDatabases` of packages/db/src/registry.ts (nothing else in that file); the cases of packages/db/test/registry/dispatch.test.ts that say the old rule, and one for the new
- packages/jobs/test/registry-databases.test.ts (new, with its fixture under packages/jobs/test/fixtures), added cases in drain.test.ts

## Do not change

- packages/jobs/src/{dispatch,run,sleep}.ts, everything else in packages/db, apps/**, the tests TS6CS02 pinned, packages/jobs/test/worker-lanes.test.ts

## Tests

Two databases of the test's own, copied from the scratch template: the first holds the platform and tenant
database `main`, the second is a tenant database `y` whose `hosting.settings.database_id` is `y`. The process under
test (a child, or the file with stubbed variables) has no variable for `y`: its client and dispatch credentials
are sealed with a key made in the test. Never write credentials or rows of `b` on target `multi`: another file owns them.

## Tags

- `registry-added:` the worker runs, then `y` is registered with its credentials: a job of a tenant in `y` runs **in `y`**, no restart
- `registry-retired:` state `disabled`, then `retired`: the lane closes and no connection of the worker to `y` is left
- `registry-restore:` a row of kind `restore` with a sealed dispatch credential never gets a connection of the worker or the drain; nor does a restore database **the environment names**, while the first list is slow, while it fails, and after it answered
- `registry-unlisted:` a process started after the retirement of `y` never connects to it although the environment names it, neither for a retired shared database nor for a retired restored copy; `main` without a listed row is served
- `registry-down:` the platform list fails: the lanes keep running jobs; at start `main` opens, and the others once a list answers
- `registry-drain:` without a worker the pass runs a job in `y`; two passes a minute apart start at different databases
- `drain-live-worker:` with a fresh cursor 0 connections to a served database; with a stale, broken or future one it looks as today; with `workerIds` a cursor of another worker does not count, and a worker with `tenantIds` writes none
- `registry-interval:` the product asks every 60,000 ms, so a new database is served within 70 s (the lane test uses `refreshMs`; the two 60 s intervals together on a fake clock)

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS08` passes (all of packages/jobs, packages/db/test/registry, cron-drain.test.ts, records-index-fill.test.ts and server-admin/test/cron), the pinned files unchanged
- the report has the common lines, `Load:` and `Verify: exit 0`

The gate also runs `pnpm test:split packages/jobs/test`.

## Out of scope

- Sleep (TS6CS09a, TS6CS09b); the staff procedures and alert rules (TS6CS10); the readiness route (it keeps the environment's list, by the spec).
- A job refused because its tenant's database is read-only for a move (`TENANT_MOVING`) uses an attempt (finding TS6A-F3). Nothing sets that state before moves
  exist: TS6D's, in run.ts, which stays as it is.

## For the reviewer

- A restored copy must never run a job, and a tenant's job must run in its own database only.
- Look for a path that opens a database from a stale list after it was retired, and for a database nobody serves because a cursor says somebody does.
