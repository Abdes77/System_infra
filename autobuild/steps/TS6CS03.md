# TS6CS03 · When a database may sleep: the rule and the time of the next work

Built on `main` without TS6A. This step decides; TS6CS09a acts on it.

## Outcome

Three pieces, each tested alone, that together answer "may the worker stop querying this database, and
until when". A wrong answer here leaves a tenant's job lying, so the rule is pure and its inputs are exact.

1. **The rule**, `packages/jobs/src/sleep.ts`, pure, every time in milliseconds of the caller's clock:
   - constants `IDLE_AFTER_MS = 600_000`; `MIN_SLEEP_MS = 300_000` (a host suspends after 5 minutes without a
     query: a shorter sleep saves nothing); `MAX_SLEEP_MS = 3_600_000` (a lost touch delays a job by an hour at
     most; the hourly loops of the platform wake the database anyway); `ASK_AGAIN_MS = 60_000`;
   - `mayAsk(now, activeAt)`: true once `IDLE_AFTER_MS` have passed since the last activity (TS6CS09a says what
     counts as one);
   - `mayWaitDue(now, { openedAt, touchedAt, claimedAt })`, asked **for each schedule with `mayWait` (below) by itself**: whether that one may be
     claimed on a dedicated lane now. Yes while it was not claimed since the lane opened (`claimedAt` null or before `openedAt`), nor since the
     last new touch was seen (`touchedAt`), nor for `MAX_SLEEP_MS`. `claimedAt` is the time this schedule was last **really** claimed, that is
     returned by `claimSchedules`: a turn in which it was not due yet uses nothing up, it stays allowed and is claimed when it becomes due. That matters
     for `records.index.fill`: its period is the longest sleep, 3,600 s, so it can become due a few seconds after every wake; with one
     common time it would never run. Without this rule a database would never fall asleep: `records.counts` runs every
     10 minutes for every tenant, `limits.measure` every 15, and `schedule.holds.sweep` writes even when nothing changed;
   - `decideSleep(now, nextInMs: number | null)`: `{ sleep: true, until, reason: 'due' | 'check' }` with `until`
     the earlier of the next work and `MAX_SLEEP_MS` (`check` when that limit decides), or `{ sleep: false,
     askAt }` when the next work is less than `MIN_SLEEP_MS` away, `askAt` at least `ASK_AGAIN_MS` later;
   - `wakeReason(now, asleep, touchedAt)`: `'touched'` when `touchedAt` **differs** from the value seen before
     the next work was read (compared for equality, never with a clock of another machine), else the noted
     reason once `until` is reached, else null.
2. **The next work**, `Queue.nextWork({ queues, schedules, tenantIds? }): Promise<number | null>` in
   `packages/db/src/queue.ts`: milliseconds from the database's own `now()` until the earliest of: `run_at` of
   `jobs.due`; a waiting job of the named queues in the queue's own schema (`created` or `retry`, its
   `start_after`); a job of them that is running (0); `next_run_at` of the named rows of `jobs.schedules`.
   At most 0 when something is due, null when there is nothing. One statement, no write, no tenant table.
   `tenantIds` is a test seam as in `claimDue`: only the pointers of these tenants count (other test files write due
   pointers into the shared `jobs.due` all the time).
3. **Schedules that may wait**: `defineSchedule({ …, mayWait?: boolean })` (default false). `mayWait: true` says:
   this job does nothing unless somebody wrote to the tenant's data since its last run, so it does not wake a
   database and runs as `mayWaitDue` says. `wakingSchedules(databaseId, { tenantIds?, scheduleNames? })` in `schedules.ts` answers the names
   of the registered schedules without `mayWait` whose job would run for an active tenant of that database
   (`tenantsOf` of TS6CS01, `wouldRun`).
   Expected to get `mayWait: true`: `records.counts`, `limits.measure`, `records.index.fill`,
   `schedule.holds.sweep`, `inbox.sweep`. Read each handler first and leave it out where the sentence is not
   true for it (a repair that then waits an hour at most is fine). Never for work that comes from outside or
   from the calendar (`inbox.email.poll`, `connections.oauth.refresh`, `notifications.digest`). Under
   `Schedules that wait:` the report gives one line per registered schedule with its period, answer and reason.

## Read

- autobuild/steps/TS6C-common.md (all of it)
- autobuild/SPEC.md Q30.42; docs/design/part-30.md section 2.15
- packages/jobs/src/schedules.ts, and `defineSchedule` and `ScheduleDef` in packages/jobs/src/registry.ts
- packages/db/src/queue.ts: the `Queue` interface, `claimDue`, `claimSchedules`, `stats` (the last reads the queue's own table); the comment at the top lists every method
- packages/db/migrations/tenant/0201_jobs_tables.sql lines 1 to 60
- `grep -rn "defineSchedule({" packages/server/src`, then each schedule's file header

## Owns

- packages/jobs/src/sleep.ts (new), packages/jobs/src/{schedules,registry,index}.ts; `nextWork` in packages/db/src/queue.ts
- one property at the schedules named above in packages/server/src
- packages/jobs/test/sleep-rule.test.ts, packages/db/test/queue-next-work.test.ts (new), added cases in schedules.test.ts and registry.test.ts
- docs/HOWTO.md "Add a schedule": a new numbered line on `mayWait` (no existing line changed)

## Do not change

- packages/db/migrations/**, packages/jobs/src/{worker,drain,dispatch}.ts, what any schedule does or how often

## Interfaces

- Provides the names above to TS6CS09a. Nothing calls them yet: say so in the report, it is planned.

## Tags

- `idle-ten-minutes:` false one millisecond before 10 minutes, true at 10 minutes
- `next-near:` work in 0, 1 and 299,999 ms: no sleep · `ask-again:` never asked again sooner than 60 s
- `next-far:` work in 300,000 ms: asleep until then, reason `due` · `next-none:` nothing: one hour, reason `check`
- `wake-due:` · `wake-check:` · `wake-touched:` an older, newer or first value all wake; the same value does not
- `next-pointer:` · `next-waiting-job:` a job sent with `startAfter` and a retry · `next-running-job:` 0
- `next-schedule:` only the named rows count · `next-own-queues:` a job of another queue does not count
- `next-empty:` a queue, tenants and schedules with nothing to do give null
- `may-wait-once:` allowed after the opening, not again without a touch, again after one, again after an hour; not yet due at the opening or the touch: still allowed, and claimed when it becomes due; two schedules do not use up each other's turn; one with a period of 3,600 s that is due 10 s after each hourly wake runs every hour
- `may-wait:` left out of `wakingSchedules` · `schedule-feature:` a schedule no tenant there has the feature of is left out

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS03` passes (with all of packages/jobs and packages/db/test/queue.test.ts)
- `node autobuild/steps/ts6c-checks.mjs report TS6CS03` passes (the common lines and `Schedules that wait:`)

## Out of scope

- Closing lanes, log lines, notes, the platform poll (TS6CS09a); the touch (TS6CS06).

## For the reviewer

- Is there work the queue can hold that `nextWork` does not see (a job in queue `dead`, a claimed pointer pushed 60 s ahead)?
- Check each `mayWait` against the handler, not against the report.
