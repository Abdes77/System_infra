# TS6CS09b · Sleep in the drain pass, a starting worker, the staff worker and the feed's expiry, and the operator's switch (needs TS6A in main)

## Outcome

Every process that serves queues, and the expiry of the change feed, leaves a sleeping database alone, and an operator switches sleeping on and off
for one database or for all without a deployment.

1. **The drain pass** reads the switch and, for a dedicated database, the note of its kind before it opens anything, and leaves one alone that
   `isAsleep`. Without a live worker it keeps the note itself: `idleSince` from the first pass that found nothing; activity as in TS6CS09a; after
   ten minutes the same questions in the same order (fresh `touched_at`, `nextWork`, `decideSleep`), then the note. The client drain
   runs its jobs inside `withoutTouch` for that database, the staff drain does not (as the workers of TS6CS09a). Where sleep is allowed its `mayWait`
   schedules follow `mayWaitDue`, one by one, with `openedAt` and the time of each one's last real claim (`onClaimed` of TS6CS09a) kept in the note; where it is not, schedules run
   as on `main`. The notes obey the drain's test seams like the cursor of TS6CS08: with `workerIds` a note counts only when its `worker` is in that
   list (`[]` counts none), its age is measured against `now` when given, and a drain or worker with `tenantIds` or `schema` writes one only
   with the seam `serves: true`.
2. **A worker that starts** leaves a database asleep whose note says so, names it in `jobs.serves:<kind>`, and takes over the watch.
3. **The staff worker** sleeps on its own note (`jobs.sleep:staff:<id>`). Work the two workers hand to each other must wake the other one. What a
   staff job commits touches like a write of the API. Two hand-overs commit nothing that touches: the dispatcher calls `touchDatabase` when it sent a job
   to queue `staff` of a dedicated database, and a staff run that failed for the last time calls it too (only a client lane reads queue `dead`). Not awaited by the pass; a failure is logged.
4. **The command** `pnpm db:databases sleep on|off [--id <id>]` in tools/db/databases.mjs, as the migrator, through `job_cursor_set`: without `--id` the word for all;
   with it the id is added to or taken from `off`. `job_cursor_set` overwrites, so read and write in one transaction behind one advisory lock; two operators then lose nothing. `list` gets a column `sleep` (`off`, `on`, or
   `asleep until <time>` from the client note). An unknown id is refused. `on` for all prints one reminder: the alert rules must know sleep (TS6CS10 is deployed).
5. **The expiry of the change feed**, `feed-expire` in packages/server/src/feed/expire-job.ts (client cron route, every 10 minutes, every registry database since TS6A), leaves out a
   database that is asleep: kind `dedicated`, sleep allowed by the switch, and its note of kind `worker` `isAsleep`. Without this a host that suspends after 5 minutes is
   awake half the time whatever the worker does.
   - The rule stands once: a function of sleep.ts, exported from `@erp/jobs`, that the drain pass asks too. `@erp/server` imports `@erp/jobs` already; `@erp/db`
     cannot and needs nothing (kind and `touched_at` come from `listDatabases`, at most 60 s old).
   - It is asked after the cursor `feed.expire` was set. What cannot be read means awake: expired as today. Nothing is remembered and nothing logged for one left out:
     the next run that finds it awake does it, and one pass in a waking is enough.
   - Seam `asleep` in `FeedExpireOptions`; its default does not go through `options.platform`, whose calls the existing cases count.
   - What it does to a row's lifetime, to be said in the file's header: the rows of a day go at the first run of the 14th day after it. A sleep lasts an hour at most and
     runs are 10 to 11 minutes apart, so on a sleeping database they go up to about 1 h 15 min later, and about 2 h 30 min later when a run just misses the ten waking
     minutes. The part is needed again only two days after it was due, and a reader never depends on the expiry (docs/design/part-06.md 2.4). The rows hold ids, no field value.

## Read

- autobuild/steps/TS6C-common.md (all of it); autobuild/SPEC.md Q30.42
- packages/jobs/src/{sleep,worker,lane,drain,dispatch,dead}.ts; `touchDatabase` and `withoutTouch` in packages/db/src/touch.ts
- the helpers at the top of packages/jobs/test/sleep.test.ts and its fixture
- tools/db/databases.mjs: `USAGE`, `COMMANDS`, `parseDatabasesArgs`, the `list` command; the helpers at the top of its test (`grep -rln "databases.mjs" tools packages --include=*.test.ts`)
- packages/server/src/feed/expire-job.ts and packages/server/test/feed/expire-job.test.ts (both whole)

## Owns

- packages/jobs/src/{sleep,worker,lane,drain,dispatch,index}.ts (dispatch.ts: the hand-over only), packages/jobs/test/sleep-others.test.ts (new)
- tools/db/databases.mjs (the command and the column) and added cases in its test
- packages/server/src/feed/expire-job.ts and added cases in packages/server/test/feed/expire-job.test.ts

## Do not change

- packages/db/** (`feed.expire()` and `expireFeed` among it), packages/server/** but the two files above, packages/jobs/src/run.ts, packages/jobs/test/sleep.test.ts and every earlier test (added cases elsewhere are fine), what `pnpm db:databases` does today

## Tags

- `sleep-drain:` the drain pass opens no connection to a sleeping database, and puts an idle one to sleep itself after ten passes a minute apart
- `sleep-drain-due:` it opens it again at its due time, after a touch and when switched off, and runs what is there
- `sleep-start:` a restarted worker leaves it asleep without a connection, and wakes it
- `sleep-staff:` client and staff lanes sleep apart; a `job.staff.*` pointer the client lane dispatches while the staff lane sleeps runs within one poll
- `sleep-staff-writes:` a staff job commits an event (and one rebuilds pointers for the client role) while the client lane sleeps: dispatched within one poll
- `sleep-staff-dead:` a staff job's last failure is recorded within one poll while the client lane sleeps
- `sleep-late-write-staff:` the case `sleep-late-write:` of TS6CS09a for the staff lane
- `sleep-command:` on, off, one id, twice the same, an unknown id, and two at once
- `feed-expire-asleep:` a sleeping dedicated database is not expired while the others are, and is at the first run after its waking; with the switch off, for a shared one, and
  with a note, switch or list that cannot be read it is expired as today

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS09b` passes (all of packages/jobs, the command's test and expire-job.test.ts, earlier cases unchanged)
- the report has the lines of the common file, `Verify: exit 0` among them

## Out of scope

- Alert rules and staff queues (TS6CS10). Switching it on anywhere: it stays off (an owner line, TS6CS15).

## For the reviewer

- Can two processes (two workers, a worker and a drain) disagree about a note for good? Who clears a note of a worker that died?
- Look for work one lane creates for the other that has no touch.
- Can a database miss its expiry for days (a note nobody clears, a forged one, a drain without a worker)? Two days late a part is used again with its old rows in it.
