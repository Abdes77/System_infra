STATUS: DONE

# TS6CS10: the staff side follows the registry, and a sleeping database is not "down"

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS10` passes:
  `ts6c-checks cases TS6CS10: ok`, exit 0; "the step's new test files take 0.5 s (limit 8 s)". No existing case changed.
- The report lines of the common file are below. `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0.

Verify: exit 0
Rule 14: nothing generic in this step
Decided: the five `- TS6CS10:` lines at the end of docs/DECISIONS.md (per-kind notes in `worker_down`; how long a note counts; `ctx.databaseIds` against the registry; which ids a failures cursor may name and the plain cursor; the reopening wrapper of `jobsQueueOf`).

The first full run of `pnpm verify` had one red test outside this step (request-path.test.ts, over its 5 s limit); it passes alone (25 of 25), is recorded as TS6C-10-1 in autobuild/FINDINGS.md, and the second full run was green (57,990 passed, 48 skipped).

## What changed

- packages/server-admin/src/procedures/jobs.ts: databases from `queueDatabases()`, at most 8 opened at once, unopenable ones left out with a log line; the overview does not open a sleeping database and adds its noted failures; a dedicated database's queue closes after `JOBS_QUEUE_IDLE_MS` without use (`setJobsIdleTimer` is the test seam); a failures cursor keeps the position of a database that left the list.
- packages/server-admin/src/fleet/alert-rules.ts: `worker_down` and `jobs_failing` as the brief says.
- Tests: packages/server-admin/test/fleet/asleep.test.ts (new, one case for each of the ten tags) and one added case in packages/server-admin/test/jobs.test.ts.

## For the reviewer: can a dead worker stay unnoticed because of an old note?

Yes, at most until 5 minutes after the note's `until`, which is at most `MAX_SLEEP_MS` (60 min) after the note's start: about 65 minutes, plus the rule's 60 s interval. A note with a longer span or a start in the future counts for nothing. Frequent touches do not extend this.

One related limit, from reading each kind's own note: a staff worker that died while its database was awake leaves no staff note. It is asked, and reported, even while the client's note says asleep, at the cost of one query that wakes the database.

## Deviations

none. The health pass and the rollout gate still open the queue of whichever database they ask about, sleeping or not (health.ts and the gate are not this step's; the health pass is named out of scope).

## Skipped

none
