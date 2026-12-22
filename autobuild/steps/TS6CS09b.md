# TS6CS09b · Sleep in the drain pass, a starting worker, the staff worker, and the operator's switch (needs TS6A in main)

## Outcome

Every process that serves queues leaves a sleeping database alone, and an operator switches sleeping on and off
for one database or for all without a deployment.

1. **The drain pass** reads the switch and, for a dedicated database, the note of its kind before it opens anything, and leaves one alone that
   `isAsleep`. Without a live worker it keeps the note itself: `idleSince` from the first pass that found nothing; activity as in TS6CS09a; after
   ten minutes the same questions in the same order (fresh `touched_at`, `nextWork`, `decideSleep`), then the note. The client drain
   runs its jobs inside `withoutTouch` for that database, the staff drain does not (as the workers of TS6CS09a). Where sleep is allowed its `mayWait`
   schedules follow `mayWaitDue`, one by one, with `openedAt` and the time of each one's last real claim kept in the note; where it is not, schedules run
   as on `main`. The notes obey the drain's test seams like the cursor of TS6CS08: with `workerIds` a note counts only when its `worker` is in that
   list (`[]` counts none), its age is measured against `now` when given, and a drain or worker with `tenantIds` or `schema` writes one only
   with the seam `serves: true`.
2. **A worker that starts** leaves a database asleep whose note says so, names it in `jobs.serves:<kind>`, and takes over the watch.
3. **The staff worker** sleeps on its own note (`jobs.sleep:staff:<id>`). Work the two workers hand to each other must wake the other one. What a
   staff job commits touches like a write of the API. Two hand-overs commit nothing that touches: the dispatcher calls `touchDatabase` when it sent a job
   to queue `staff` of a dedicated database, and a staff run that failed for the last time calls it too (only a client lane reads queue `dead`). Not awaited by the pass; a failure is logged.
4. **The command** `pnpm db:databases sleep on|off [--id <id>]` in tools/db/databases.mjs, as the migrator, through `job_cursor_set`: without `--id` the word for all;
   with it the id is added to or taken from `off`. A compare-and-set, so two operators lose nothing. `list` gets a column `sleep` (`off`, `on`, or
   `asleep until <time>` from the client note). An unknown id is refused. `on` for all prints one reminder: the alert rules must know sleep (TS6CS10 is deployed).

## Read

- autobuild/steps/TS6C-common.md (all of it); autobuild/SPEC.md Q30.42
- packages/jobs/src/{sleep,worker,drain,dispatch,dead}.ts; `touchDatabase` and `withoutTouch` in packages/db/src/touch.ts
- the helpers at the top of packages/jobs/test/sleep.test.ts and its fixture
- tools/db/databases.mjs: `USAGE`, `COMMANDS`, `parseDatabasesArgs`, the `list` command; the helpers at the top of its test (`grep -rln "databases.mjs" tools packages --include=*.test.ts`)

## Owns

- packages/jobs/src/{sleep,worker,drain,dispatch,index}.ts (dispatch.ts: the hand-over only), packages/jobs/test/sleep-others.test.ts (new)
- tools/db/databases.mjs (the command and the column) and added cases in its test

## Do not change

- packages/db/**, packages/jobs/src/run.ts, packages/jobs/test/sleep.test.ts and every earlier test (added cases elsewhere are fine), what `pnpm db:databases` does today

## Tags

- `sleep-drain:` the drain pass opens no connection to a sleeping database, and puts an idle one to sleep itself after ten passes a minute apart
- `sleep-drain-due:` it opens it again at its due time, after a touch and when switched off, and runs what is there
- `sleep-start:` a restarted worker leaves it asleep without a connection, and wakes it
- `sleep-staff:` client and staff lanes sleep apart; a `job.staff.*` pointer the client lane dispatches while the staff lane sleeps runs within one poll
- `sleep-staff-writes:` a staff job commits an event (and one rebuilds pointers for the client role) while the client lane sleeps: dispatched within one poll
- `sleep-staff-dead:` a staff job's last failure is recorded within one poll while the client lane sleeps
- `sleep-late-write-staff:` the case `sleep-late-write:` of TS6CS09a for the staff lane
- `sleep-command:` on, off, one id, twice the same, an unknown id, and two at once

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS09b` passes (all of packages/jobs and the command's test, earlier cases unchanged)
- the report has the lines of the common file, `Verify: exit 0` among them

## Out of scope

- Alert rules and staff queues (TS6CS10). Switching it on anywhere: it stays off (an owner line, TS6CS15).

## For the reviewer

- Can two processes (two workers, a worker and a drain) disagree about a note for good? Who clears a note of a worker that died?
- Look for work one lane creates for the other that has no touch.
