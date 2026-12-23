# TS6CS09a · An idle dedicated database sleeps, and wakes in time: the worker lane (needs TS6A in main)

## Outcome

KDB9: a dedicated database nobody uses gets **0 queries** from the client worker after 10 idle minutes, with the
product's own schedules registered, is served again within 10 s of a touch and at its next due time, and no pointer
is lost. Shared databases never sleep. Sleeping is **off** until an operator switches it on.

1. **The switch.** One platform job cursor `jobs.sleep`, JSON `{ "all": "on" | "off", "off": ["<id>", …] }`. Sleep is allowed for a database only
   when `all` is `on` and its id is not in `off`; a missing or unreadable cursor means off. `sleep.ts` provides `readSleepSwitch`. **Where sleep is
   not allowed nothing of this step applies:** the lane works and its schedules run exactly as on `main`, those with `mayWait` too.
2. **Activity** of a lane: its opening, a claimed pointer, a job that ran, and a `touched_at` that differs from the last one seen.
   A worker that also dispatches (role `client`) runs its jobs inside `withoutTouch(<the lane's database>, …)` (TS6CS06): what it writes it sees
   itself. The staff worker does **not**: its jobs make work for the client lane (a restore ends with `rebuildPointers({ role: 'client' })`),
   so they touch as the API does.
   On a dedicated lane that may sleep, each schedule with `mayWait` is claimed only when `mayWaitDue` (TS6CS03) allows that one; the lane keeps the
   time of its last real claim: `runSchedules` gets an option `onClaimed(names)`, called right after `claimSchedules`, so also when what follows fails. Its
   result keeps exactly its three fields, which existing tests compare whole. Without that a database would never be idle for ten minutes.
3. **Falling asleep**, for a lane of kind `dedicated` that is allowed to, when `mayAsk` says so, in this order:
   a. read `touched_at` fresh (`databases_list()`). **If it differs from the last value seen, that is activity now**: the ten minutes
      start again. (A write up to 60 s after a touch sends none of its own; the open lane must still be there for it.)
   b. ask `nextWork` once: its own queues, `dead` if it takes it, `wakingSchedules` of the database; then `decideSleep`.
   c. write the note, then close the lane as TS6CS02 closes one.
   A write after b. has a touch the watch sees as different from a.'s value; one before b. is found by b.
4. **The watch.** One loop per worker, not per database, while it has a dedicated database: every `TOUCH_POLL_MS = 10_000` one `databases_list()` and one read
   of the switch; no credential is read. `wakeReason` decides, and a switch turned off wakes at once (reason `off`); the lane is opened as TS6CS02
   opens one. A poll that fails still wakes by time. A lane whose database left the list stays closed.
5. **The note**, a job cursor `jobs.sleep:<kind>:<database id>`, JSON `{ worker, since, until, touchedAt, reason, idleSince, openFailures }` (`openFailures` from
   `failures.openCounts`, asked with b.), cleared after the woken lane wrote its heartbeat. A worker started with
   `tenantIds` or `schema` writes notes only with the seam `serves: true` of TS6CS08. `sleep.ts` provides `readSleepNote`, `writeSleepNote` and the
   pure `isAsleep(note, { kind, touchedAt, now })`. It answers **awake** for a kind other than `dedicated`, a note that cannot be read, `since`
   more than 60 s in the future, or `until` more than `MAX_SLEEP_MS` after `since` or after now: the client role can write any cursor,
   so a wrong note may never keep a database asleep for longer than the rule allows.
6. **Log lines** `db.sleep` (`databaseId`, `until`, `reason`) and `db.wake` (`databaseId`, `reason`: `due`, `touched`, `check` or `off`).

A change that only the platform sees while a database sleeps (staff switch on a feature or a plan with a schedule that wakes)
takes effect after at most one hour. Accepted in `autobuild/SPEC.md`; build nothing for it. A schedule with `mayWait` can wait about 70 minutes (claimed at the
opening, ten idle minutes, an hour asleep); accepted too.

After a lane closed two things may still reach the database: the pool of `getTenantDb` keeps idle connections for 20 s, and a handler that outlived the grace goes on. The
first is over long before ten idle minutes are; the second is a job that runs, so such a lane is not idle until it ended.

## Read

- autobuild/steps/TS6C-common.md (all of it); autobuild/SPEC.md Q30.42; docs/design/part-30.md 2.15
- packages/jobs/src/{sleep,worker,lane,schedules}.ts; `nextWork` and `queueDatabases` in packages/db/src/queue.ts; packages/db/src/touch.ts
- packages/jobs/test/registry-databases.test.ts and its fixture (two scratch databases; reuse them)

## Owns

- packages/jobs/src/{sleep,worker,lane,schedules,index}.ts (schedules.ts: the option `onClaimed` only), packages/jobs/test/sleep.test.ts (new), fixtures under packages/jobs/test/fixtures
- docs/THREAT_MODEL.md: one new row on the cursors `jobs.sleep`, `jobs.sleep:…` and `jobs.serves:…` (writable by `erp_client`; what a forged one can and cannot do)

## Do not change

- packages/db/** (a fault there: repair it in the smallest way and say so), packages/jobs/src/{dispatch,run,drain}.ts, the tests of TS6CS02, TS6CS03 and TS6CS08

## Tests

An injected clock moves the minutes and hours (never a real wait). A counter sees **every** query to the database, pg-boss's
timers and new connections included: a small TCP proxy in the test before the dispatch and client URLs is the
simplest honest one. The numbers go on the report line `KDB9: queries while asleep <n>; wake after touch <s> s; pointers lost <n>`.

## Tags

- `kdb9-zero:` after 10 idle minutes and one last question: 0 connections and 0 bytes to the database until the wake
- `sleep-product-schedules:` the same with `registerServerJobs()`, a tenant with core, inbox (without `inbox.email`) and schedule, and one confirmed future hold: every `mayWait` schedule ran once after the opening, then 0 queries
- `kdb9-due:` a pointer due in 20 minutes and a schedule that wakes: open at that time, the job runs
- `kdb9-touch:` a write while asleep is served after at most one poll, and the poll interval is 10,000 ms
- `kdb9-none-lost:` pointers written before, during and just after falling asleep, and 50 due while asleep: each runs exactly once
- `sleep-late-write:` a touch 30 s before the question, then a write without a touch 20 s after it: the lane was still open and ran it
- `sleep-shared:` a shared database with the same silence stays open · `sleep-log:` the two lines, ids and reasons only
- `sleep-off-all:` without the cursor nothing ever sleeps, and a schedule with `mayWait` keeps its own period on a dedicated lane; switched off, sleeping lanes open within one poll · `sleep-off-one:` the same for one id
- `sleep-note-bad:` each case of 5. answers awake · `sleep-list-fails:` a failing platform poll still wakes at the due time

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS09a` passes (all of packages/jobs, earlier tests unchanged)
- the report has the common lines, `KDB9:` and `Verify: exit 0`

The gate also runs `pnpm kpi:jobs --gate` (delivery and delay of a shared database are as before).

## Out of scope

- The drain pass, a starting worker, the staff worker, the operator command (TS6CS09b): until then they keep opening every database, which is safe.
- Alert rules and staff queues (TS6CS10). The 15-minute health pass and the hourly loops that wake a database (a known cost of the design). The cron job
  `feed-expire`, which since TS6A opens every registry database every 10 minutes: TS6CS09b makes it leave a sleeping one alone. `KDB9` counts the worker's queries only.

## For the reviewer

- Walk the race: question asked, pointer committed, touch late, touch throttled, touch failed. What is the longest delay in each?
- Can a lane sleep with a job running or a retry waiting? Can a schedule that waits be starved while a lane stays open for days?
