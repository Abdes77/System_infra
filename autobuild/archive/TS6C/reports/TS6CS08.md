STATUS: DONE

# TS6CS08: the worker and the drain pass follow the registry

A running worker gives a newly registered database a lane at its next look (60 s at most) and closes the lane of one that is disabled or retired. A restored copy, or a database the registry does not list, never gets one. The drain pass serves the same databases and leaves alone, without a connection, those a live worker names in `jobs.serves:<kind>`.

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS08`: `ts6c-checks cases TS6CS08: ok`; the new test file takes 8.2 s (limit 15 s). Run on the final code, after the full verify.
- The pinned files are unchanged: `git diff --quiet HEAD` on `worker-lanes.test.ts`, `lanes-multi.test.ts`, `run.ts`, `dispatch.ts`, `sleep.ts` and `apps` exits 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- The full run: 57943 passed, 48 skipped, 0 failed; 1,800 s. It was started once.

Verify: exit 0

Load: measured for 60 s after 15 s of warm-up, one lane on database `y` without tenants, the four client queues, dispatch on, the product's jobs and schedules registered; queries counted at the `pg` client, connections in `pg_stat_activity`.
- Idle shared lane: 29.1 queries a second, 4 connections.
- Idle dedicated lane (`oneTenant`): 10.3 queries a second, 2 connections.
- 300 dedicated databases, all awake, in one worker: about 3,090 queries a second and 600 connections (2 on each database). This is the measured lane times 300, not a run with 300 databases.
- On the platform a worker adds one list query a minute and one cursor write every 10 s, whatever the number of databases. After a start, and each time the 5-minute credential cache expires, it also reads one credential per sealed database, one after the other.

Rule 14: nothing generic in this step

Decided: seven lines in docs/DECISIONS.md:
- a database only the environment names, without a listed row, has no queue; this replaces TS6CS07's line on that gap;
- the age of a list counts from when it was asked for, a query without an answer is shared for 30 s, and the worker asks with `maxAgeMs: 0`;
- the cursor names a database only while its lane is open **and** its heartbeats land;
- `startWorker` resolves at the latest 5 s after `main` was tried;
- an opening longer than 10 s no longer counts among the 8, and while the list fails a database that is not open yet is not tried again (`main` is);
- the drain gives the platform 3 s for the cursor and half its budget for the list, does not log an unreadable cursor, and opens dedicated databases with `oneTenant` too;
- tenant pools of `erp_client` and `erp_admin` to a closed database end by their own idle time of 20 s.

## How it is proven

- All tags are in `packages/jobs/test/registry-databases.test.ts`; one more `drain-live-worker:` case is in `drain.test.ts`. "Never gets a connection" is counted by a server that stands in for the database, and the `registry-restore:`, `registry-unlisted:` (for the shared one) and `drain-live-worker:` cases also show that this server does count.
- Both roles (item 7): `registry-added:` runs once as client worker and once as staff worker, which reads the registry as `erp_admin`. I also ran the two real entries once, `apps/worker/src/main.ts` and `apps/admin/server/worker.ts`, against scratch databases and with the product's intervals: `y`, registered while they ran, was opened by both 49 s later, and both ended with exit 0 on SIGTERM. That run was a temporary test and is not kept.
- I broke the code in 17 places, one at a time. 16 were caught. The other replaces a null check in `Lane.serves` that makes no difference at run time (the age check beside it gives the same answer).

Changed existing tests, `packages/db/test/registry/dispatch.test.ts`:
- `serves main, the environment, and each registry database …` said the old rule: its `only` had no row and was served. It now has a row without a credential.
- `dispatch-no-key:` said the old rule too: `own` now has a row.
- `dispatch-restore:` now also asks as a process that saw nothing before.
- New: `dispatch-unlisted:` (the new rule) and `dispatch-list-age:` (`maxAgeMs`).

Deviations:
- The brief says the cursor names "the ids whose lane is open". It names those whose heartbeats also land. Otherwise a database this worker has lost, but the cron host still reaches, would be served by nobody.
- `retired` and `disabled` cannot be set while a tenant row points at the database (`DATABASE_IN_USE`). The test sets them past that trigger, as the superuser, to keep its tenants for the next case.
- The start of the drain pass also turns with `databaseIds`; that changes the order only.

Skipped: none. The step has no live check.

UI: none.

## For the reviewer

- What is left of a stale list: the drain uses the list cached for up to 60 s, and while the platform fails the last list its process read, as the brief says. The worker may open a database up to one look after it was retired; the next look closes it.
- For TS6CS09a: `startLane` takes `{ id, kind }` instead of an id. The cursor's ids come from `Lane.serves()`, to which sleeping lanes have to be added.
- For TS6CS15: `docs/ARCHITECTURE.md` does not mention `jobs.serves:` yet; its brief writes that section.
