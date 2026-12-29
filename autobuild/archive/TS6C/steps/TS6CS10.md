# TS6CS10 · The staff side: same databases, and a sleeping one is not "down" (needs TS6A in main)

## Outcome

The staff process looks at the databases the worker serves, does not take a sleeping database for a broken one, does
not keep it awake, and says so when a database is served by nobody. Without this step a sleeping database raises the
critical alert `worker_down` after five minutes, the Operations page (it asks every 10 s) keeps every dedicated database
awake, and a database without a usable credential disappears without a word.

1. `packages/server-admin/src/procedures/jobs.ts`
   - `allQueues` takes its ids from `queueDatabases()`, `main` first, and opens at most 8 at once. One that cannot be opened is left
     out with a log line; the others are answered. When the list itself fails: the last list this
     process read, or `main` alone.
   - `jobs.overview`: a database whose client note `isAsleep` is **not opened**; its `openFailures` of the note count in the sum.
   - `jobs.failures`, `jobs.retry`, `jobs.discard` may wake a database: a person asked. A page cursor that names an id which is not in the list any
     more (asleep, retired, unreachable) keeps that id's position instead of refusing the cursor; an id that was never a database id is still refused.
   - `jobsQueueOf`: a queue of a **dedicated** database is closed 60 s after its last use (`JOBS_QUEUE_IDLE_MS`); one of a shared database stays
     open as today. The next use opens it again. A use that is still running is never cut off.
2. `packages/server-admin/src/fleet/alert-rules.ts`, `worker_down` and `jobs_failing`:
   - the databases are those of `databases_list()` with kind `shared` or `dedicated` and state `active` or `draining` (no restored copy, no disabled one).
     **Not** `queueDatabases()`: what is missing there is what must be reported. `ctx.databaseIds` works as before;
   - a listed database that `queueDatabases()` leaves out, or whose queue cannot be opened, is a `worker_down` condition of kind `worker` for that database
     only; the other databases are still looked at. When the platform itself cannot be read the rule throws, as today;
   - `worker_down`: for a dedicated database a note of that kind that `isAsleep` means no condition and **no query**. The note stops counting
     5 minutes (`WORKER_DOWN_SECONDS`) after its `until`, or after a touch newer than the one it noted: a worker should have woken it by then;
   - `jobs_failing`: a sleeping database adds the note's `openFailures` without a query.

## Read

- autobuild/steps/TS6C-common.md (all of it)
- packages/server-admin/src/procedures/jobs.ts lines 1 to 260 and `findFailure`; packages/server-admin/src/fleet/alert-rules.ts lines 1 to 185
- `readSleepNote` and `isAsleep` in packages/jobs/src/sleep.ts; `queueDatabases` in packages/db/src/queue.ts
- the header of packages/server-admin/test/fleet/alert-rules.test.ts (how `queueOf`, `databaseIds`, `workerIds` are passed); packages/server-admin/test/jobs.test.ts lines 190 to 230

## Owns

- packages/server-admin/src/procedures/jobs.ts, packages/server-admin/src/fleet/alert-rules.ts
- packages/server-admin/test/fleet/asleep.test.ts (new), added cases in packages/server-admin/test/jobs.test.ts

## Do not change

- packages/jobs/**, packages/db/**, existing cases of alert-rules.test.ts and jobs.test.ts, packages/server-admin/src/fleet/{health,tick,isolation}.ts, any procedure's contract, apps/admin

Tests pass `databaseIds` or use a platform of their own: the shared test platform holds rows of other tracks without a credential, and each would be a `worker_down` condition.

## Tags

- `asleep-not-down:` worker seen an hour ago, note says asleep: no alert; a shared one with the same heartbeat alerts
- `asleep-no-query:` neither rule opens the queue of a sleeping database · `asleep-overview:` nor does the overview, and its failures are in the sum
- `asleep-failures:` 20 failures noted in a sleeping database open `jobs_failing`
- `asleep-touched-down:` touched 6 minutes ago, or `until` 6 minutes past, and still no heartbeat: `worker_down`
- `alert-no-credential:` a listed database without a usable dispatch credential is `worker_down` · `alert-one-unreachable:` one that cannot be opened too, and the next one is still checked
- `staff-registry:` the overview adds up a database of the registry; one that cannot be opened is left out
- `staff-paging:` a database that leaves the list between two pages: the second page is answered, and its position is kept
- `staff-queue-closes:` a dedicated database's queue closes after 60 s without use (injected timer), not during a use; a shared one stays

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS10` passes (all of test/fleet, test/rollouts and jobs.test.ts, existing cases unchanged)
- the report has the lines of the common file, `Verify: exit 0` among them

## Out of scope

- Any screen. The health pass that reads every tenant each 15 minutes (a known cost of the design).

## For the reviewer

- Can a worker that really died stay unnoticed because of an old note? For how long at most?
