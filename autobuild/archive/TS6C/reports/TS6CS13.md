STATUS: DONE

# TS6CS13: isolation of the worker over the registry, and the seams

Attempt 2 changed this report only. The gate refused attempt 1 for its form (`Findings:` had no text on its line). No code, test or document changed since the full verify below: every changed file but the orchestrator's `autobuild/state.json` is older than its log. So that run still holds and was not repeated.

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS13`: `ts6c-checks cases TS6CS13: ok`, the step's test file 4.6 s of 20 s.
- Tests of the repaired packages: part of the full verify below. Before it, `packages/jobs` with `packages/server-admin/test/fleet` and `test/jobs.test.ts`: 370 passed, 0 failed, 7 skipped.
- `node tools/checks/frozen.mjs --reviewed`: `frozen ok: 53 frozen files match the manifest and are reviewed`, exit 0.
- Full `pnpm verify`, run once with nothing beside it: 58,032 tests passed, 0 failed, 48 skipped by the suite itself, 1,723 s.

Verify: exit 0

K1 run: 2546 cases, 0 failed

Rule 14: nothing generic in this step

## The two cases (`packages/server/test/isolation/registry-worker.test.ts`)

They run the product's `startWorker` and `drainOnce` against a platform and two tenant databases of their own; every address of the second leads through a server that counts connections.

- `s6c-5:` the restored copy holds a real due pointer of A, a variable names it and its credentials are sealed. Client and staff worker and pass make 0 connections, also (client side) while the registry gives no list; the pointer stays as it was. Named `shared`, the same database is connected to, so the counter works.
- `s6c-6:` B's database sleeps. Three writes whose touch was lost and one that is noted each run once, as B, in B's database. A's jobs run meanwhile with no connection to B's. B's schedule queues for B only, by what stands in both queues.

Broken by hand, then put back: the `restore` rule off turns `s6c-5:` red. `s6c-6:` turns red with the wake by touch off, with sleeping off, and with a schedule for every tenant. For that last one I took out both filters in `schedules.ts` together (`database_tenants` and the look at `databaseId`); I did not try either alone.

## Findings

Findings: 6 repaired (1 to 5 and 9), 1 left open (12), the others none or a figure; each below

1. A lane, timer or connection that outlives its database's place in the list: **repaired**, packages/server-admin/src/procedures/jobs.ts:167. The staff process kept the queue of a shared database for good, and an open pg-boss queue asks its database something every minute, also after it was retired. It is closed once the list no longer names it. The worker's lanes: none.
2. A tenant-visible delay longer than an hour: **repaired**, packages/jobs/src/drain.ts:195. Without a worker a pass began one database further each minute; with 300 databases of which a pass reaches 40, one waited over 4 hours. Now 30 minutes at most, in a simulation of those numbers.
3. The same, by one database that hangs: **repaired**, packages/jobs/src/drain.ts:203 and :549. Opening could take 10 s of the 12 s of a pass, and a query without an answer had no limit at all. Now 5 s to open, and the time left plus 2 s for the rest.
4. A database nobody serves and nobody reports: **repaired**, packages/server-admin/src/fleet/alert-rules.ts:282 and :313. `worker_down` and `jobs_failing` asked one database after the other without a limit, so one that hung kept the rule from reporting anything. Now 8 at once, 5 s each; `worker_down` reports the one that hangs.
5. The same, after a changed password: **repaired**, packages/jobs/src/worker.ts:380 (lane) and packages/server-admin/src/procedures/jobs.ts:180 (staff queues). An open queue kept the old sealed password until the process was restarted. A refused one is now opened anew.
6. A log line or error with an address or key: none. Messages of a failed connection can still name a host and a user, never a password (known since TS6CS12).
7. A new start-up condition for an app or worker: none.
8. A loop over all tenants per database: none. `sweep_tenants` is used only while migration 3022 is missing.
9. A second implementation: **repaired**, packages/db/src/queue.ts:686. "A queue may run on this database" stood three times (queue.ts, worker.ts, alert-rules.ts); `queueMayRunOn` is now the one.
10. What 300 dedicated databases cost: about 3,090 queries a second and 600 connections for one worker, all awake (`Load:` of TS6CS08, one lane times 300). Platform calls a minute, **calculated from the intervals, not measured**: about 80 per worker (list 1, watch 12, sign of life 6, credentials up to 60), about 900 more for the client worker's schedules while all are awake, about 720 for the alert rules (two notes per database a minute, one more every 5 minutes, credentials). With a client and a staff worker some 1,800, or 30 a second, nearly all reads by key. Asleep, the 900 fall away.
11. What still queries a sleeping database: the health pass every 15 minutes and the look at the dated parts every hour (both out of scope), the nightly copy, a person opening the failures page, and `/ready` for a database a variable names. The capacity look skips one without a write since its last measure. `feed-expire` does not query it.
12. `/ready` reads the queue figures of every database a variable names, packages/server/src/health/facts.ts:164: **left open**, not a file of this track. A sleeping one is woken by each call, and a restored copy's old pointers would show as lag. It runs nothing there, so it is no security finding. Until it is changed, no variable should name a dedicated or restored database.
13. A transaction cut short because its pool was pushed out: none. The pool gets the process's transaction limit, at least 5 s (TS6CS07); `packages/db/test/registry/hardening.test.ts` holds the one that waits for a connection.

Tests of the repairs: `packages/jobs/test/drain.test.ts` (2), `packages/jobs/test/registry-databases.test.ts` (3 and 5), `packages/server-admin/test/fleet/asleep.test.ts` (1, 4 and 5). Each was seen red with its repair taken out. Two limits of that: in 4 only `worker_down` has a case for a database that hangs, `jobs_failing` uses the same call and has none; and in 5 the refusal comes from a stand-in queue, since the role's password belongs to the whole local cluster and cannot be changed in a test. 9 changes no behaviour and has no test of its own.

No function needed a repair, so there is no migration. Nothing for `docs/security/findings.json`. New row CF-TS6C-6 in `docs/THREAT_MODEL.md`.

Decided: six lines `TS6CS13` at the end of `docs/DECISIONS.md`: the order of the drain, its two limits, the reopening after a refused password, the closing of staff queues, the limits of the alert rules, the one rule `queueMayRunOn`.

## The run that failed

One run of `registry-worker.test.ts` ended with 1 failed, 8 passed, while a run of the same file that I had stopped was still going beside it. Its log was overwritten before I read it, so which case failed and its message are not known, and the cause is inferred, not read. What supports it: the fixture drops every database with the file's prefix when it starts. Two runs started 1, 2 and 3 s apart broke the earlier one each time (`database ... does not exist`), two pairs 5 s apart did not, and 12 runs one after the other all passed, as did the K1 folder and the full verify later. So two runs of this file at once on one machine can break each other. The K1 tools start the suite with a blocking call, one run after the other.

## For the reviewer

- The test seam `databaseIds` opens a restored copy when a variable names it (`namedDatabases`, packages/jobs/src/lane.ts: an id of the environment is taken without asking the registry). I first had `s6c-5:` demand a refusal there and it failed; I took that demand out, because no product entry passes the seam. The threat model row says so.

Deviations: none from the brief. The fixture `packages/jobs/test/fixtures/registry-databases.ts` got one more form of `nameInEnvironment`, since the check `db-access` forbids naming the variable in a server test.

Skipped: none
