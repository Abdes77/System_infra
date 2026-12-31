STATUS: DONE

# TVSP2S05 · The slowest test files by cause, first batch (7 files repaired)

Order of work: the files with a test of 3.5 s or more in TVSP2S01's `Limits:` were measured alone first (`.tmp/tvsp2/s05-file-<name>-before.json`; per-test seconds through `.tmp/tvsp2/s05-tests.mjs`). Most of them wait on the wall clock. Seven of these files have a cause that can be repaired in test code or behind a behaviour-identical seam. The repairs are listed below and come in three kinds: a fake clock for imapflow's greeting timer; a schedule-pass seam with the product default; and `scratchQueue().age`, which moves one active job's start back (with its queue's monitor claim) instead of sleeping past the pg-boss expiry. Every test, case, assertion and name is kept. No `vi.waitFor` or `expect.poll` was added, and no timeout, loop bound or round changed. The before and after times are each file alone on this machine (4 CPUs), in `.tmp/tvsp2/s05-file-<name>-{before,after}.json`. The seven files' summed time alone went from 89.38 s to 46.18 s (−43.2 s).

Repaired: packages/server/test/adapters/mail-socket.test.ts: "gives up on a server that never greets" waited out imapflow's greeting timer (a `setTimeout` of the product's MAIL_TIMEOUT_MS, 10 s) on the wall clock -> vitest fake timers (`setTimeout`, `clearTimeout`, `Date`; `vi.useRealTimers()` in the case's finally) moved on by MAIL_TIMEOUT_MS once the silent TLS server saw the handshake end, so the product's own 10 s timer fires and every assertion is unchanged, 12.93 s -> 2.93 s
Repaired: packages/jobs/test/schedules.test.ts: "two workers … once more after the interval" waited for the workers' next schedule pass, every SCHEDULE_EVERY_MS (10 s) on the wall clock -> `startWorker` test seam `scheduleEveryMs` (default SCHEDULE_EVERY_MS, product unchanged) set to 500 ms by the file's workers; its 2 s pauses now hold several passes of each worker, 14.53 s -> 6.91 s
Repaired: packages/jobs/test/drain.test.ts: "a job fetched by a pass that then died runs in a later pass after its expiry" slept (EXPIRE_SECONDS + 1) s = 4 s past pg-boss's expiry -> `scratch.age(job, EXPIRE_SECONDS + 1)` moves that job's start and its queue's monitor claim back by the same 4 s (an injected clock for one job of the file's own scratch schema), 12.36 s -> 5.19 s
Repaired: packages/jobs/test/dead.test.ts: "a job fetched and abandoned expires … code expired" slept 2.5 s after each of its 3 fetches past the 2 s expiry -> `scratch.age(id, 2.5)` at each of the 3 fetches, the 3 supervise passes and every assertion as before, 7.75 s -> 0.29 s
Repaired: packages/db/test/queue-dead.test.ts: "after the last expiry: failure is null" slept 2.5 s after each of its 2 fetches past the 2 s expiry -> `scratch.age(id, 2.5)` at each fetch, the supervise passes and assertions as before, 5.08 s -> 0.10 s
Repaired: packages/db/test/queue.test.ts: "a job fetched and never completed returns after its expiry only once supervise() ran" slept 3 s past the 2 s expiry -> `scratch.age(id, 3)`; it still checks the job is not fetched and stays active until `supervise()` runs, 7.73 s -> 4.81 s
Repaired: packages/jobs/test/worker.test.ts: "SIGKILL in the middle of a job" waited about 4 s (EXPIRE_SECONDS) for the new worker's supervise pass to expire the killed child's job -> `scratch.age(job, EXPIRE_SECONDS + 1)` before the new worker starts; the worker's own supervise pass still expires and retries it, 29.00 s -> 25.95 s

Proof per file (`node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/tvsp2/s05-file-<name>-after.json`; a single-file report fails only for the other files): no line of the output names any of the seven files, so none lost or renamed a test. The after reports hold every test passed: mail-socket 17/17, schedules 7/8 (the split-only case skipped, as before), drain 9/9, dead 3/3, queue-dead 2/2, queue 21/21, worker 7/7. In the shards: drain 5.45, queue-dead 0.13, queue 4.52, mail-socket 3.00, schedules 7.40, worker 26.20, dead 0.41 s.

The `age` helper (`packages/db/src/testing.ts`, a test helper): one transaction as `erp_dispatch` on the file's own scratch schema. It moves the active job's `started_on` back by the given seconds, and throws unless exactly one active job moved. It moves the queue's `monitor_claim_on` and `monitor_on` back by the same seconds, because pg-boss runs the expiry in a supervise pass that claims a queue at most once per monitor interval. Without that, two explicit `supervise()` calls less than 1 s apart skip the second expiry (seen in the first try: queue-dead and dead failed). Before the repair the sleep satisfied both, and the helper now does the same in the data.

Not repaired, by cause (from the measured befores):
- packages/jobs/test/tenant-drain.test.ts (33.0 s, one test): a load test at real rates (20 s of production at measured rates, a backlog and a 3 s idle window). The wall time is what it measures, so making it shorter would mean fewer rounds.
- packages/jobs/test/worker.test.ts heartbeat case (10.1 s): the beat interval could run on a fake `setInterval`. But the case's other half, "without dispatch it claims no pointer", holds only over real time, so a fake interval would weaken it. Left as is.
- packages/db/test/records-revert.test.ts (10.1 s): the revert waits out its own 10 s lock timeout in `packages/db/src/records-split.ts`, which is guarded. Named below.
- packages/records/test/index-plan.test.ts (37.4 s alone, 91 tests, no single wait) and packages/permissions/test/matrix/scopes.test.ts (3,604 cases at about 9 ms each through the record store): no repeated setup or wall-clock wait was found in the test code. The cost is the record store's list and plan work (guarded sources, `packages/records/src/**`). They are left for the next batch's profiling.

Slowest after: `node tools/test/count.mjs --slowest 10 .tmp/tvsp2/s05-1.json .tmp/tvsp2/s05-2.json .tmp/tvsp2/s05-3.json` (`.tmp/tvsp2/s05-slowest.txt`): files 1007, summed file time 1483.3 s (node 1363.4 s, browser 120.0 s; TVSP2S01 run 3: 1504.2 s)

| # | file | project | seconds | tests | share |
| --- | --- | --- | --- | --- | --- |
| 1 | packages/records/test/index-plan.test.ts | node | 45.0 | 91 | 3.0% |
| 2 | packages/permissions/test/matrix/scopes.test.ts | node | 33.1 | 3604 | 2.2% |
| 3 | packages/jobs/test/tenant-drain.test.ts | node | 33.1 | 1 | 2.2% |
| 4 | packages/server/test/isolation/procedures.test.ts | node | 27.9 | 566 | 1.9% |
| 5 | packages/server/test/permissions/builder-grants.test.ts | node | 27.4 | 27 | 1.8% |
| 6 | packages/jobs/test/worker.test.ts | node | 26.2 | 7 | 1.8% |
| 7 | tools/db/prune-test-tenants.test.ts | node | 19.5 | 40 | 1.3% |
| 8 | packages/server-admin/test/restore/swap.test.ts | node | 19.1 | 13 | 1.3% |
| 9 | packages/server/test/inbox/ingest.test.ts | node | 15.6 | 16 | 1.1% |
| 10 | packages/server/test/isolation/jobs.test.ts | node | 15.5 | 38 | 1.0% |

Changed product files: packages/jobs/src/worker.ts (the test seam `scheduleEveryMs`, default SCHEDULE_EVERY_MS: behaviour-identical, no caller outside the test passes it), packages/db/src/testing.ts (a test helper inside src: `ScratchQueue.age`; the product never calls `scratchQueue`)
Changed sensitive files: packages/db/src/testing.ts, packages/jobs/src/worker.ts, packages/db/test/queue-dead.test.ts, packages/db/test/queue.test.ts (each by the check's path rule: product source and database tests; none is a tenant isolation, sign-in or permission source, and none is in the guarded list; K1/K2 ran and passed below)

For the chain session:
1. `packages/db/src/records-split.ts` (guarded): `revertTenantRecords` waits out a fixed 10 s `lock_timeout`, and that wait is all of "changes nothing when the revert fails halfway" (10.1 s of its file's 10.6 s, every run). An injectable lock timeout with the same default would let the test hit the same 55P03 in well under a second.
2. `packages/records/test/index-plan.test.ts` (45.0 s in the shards) and `packages/permissions/test/matrix/scopes.test.ts` (33.1 s): no wait or repeated setup in the test code. Their cost is per-case work of the record store (`packages/records/src/**`, guarded), to be profiled with `node --cpu-prof` in the next batch.
3. No CI change is justified by these numbers. The local `max_connections = 200` from TVSP2S03 is still in place; test:split passed with it.

## Done when

- The gate's checks, each run by me:
  - `node autobuild/checks/guards.mjs`: `guards ok: count tool since 55d0838b9739, baseline since 269d02cd5c58; limits, CI, contracts, sensitive sources since 55d0838b9739`.
  - `node autobuild/checks/loosening.mjs`: `loosening ok: 1196 files compared with 55d0838b9739, flags 0 -> 0`.
  - `node autobuild/checks/scripts.mjs`: `scripts ok: 90 scripts, all but test and verify as at 55d0838b9739`.
  - `pnpm typecheck`, `pnpm lint` and `pnpm check` each exit 0 (`.tmp/tvsp2/s05-{typecheck,lint,check}.log`; check: `check ok: layout, pins, …, selftest`).
  - The three shards exit 0, run one after another in the background (`.tmp/tvsp2/s05-gate.log`): shard 1 in 248 s, shard 2 in 286 s, shard 3 in 232 s.
  - `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/tvsp2/s05-{1,2,3}.json` exits 0: `count: 1007 files, 34825 tests (30 skipped); baseline 1007 files, 34822 tests (30 skipped); added 3 tests in 1 files`. The 3 added tests are TVSP2S02's in `tools/test/under-load.test.ts` (`.tmp/tvsp2/s05-compare.txt`).
  - `node autobuild/checks/sensitive-k.mjs` exits 0: `K2: 100% (12524 of 12524 matrix cases pass …)` and `sensitive-k ok: K1 and K2 at target, coverage not below TVSP2S01`.
  - `pnpm test:legacy` exits 0 in 174 s (limit 250 s).
  - `pnpm test:split` exits 0 in 766 s (limit 960 s): `Test Files 991 passed | 16 skipped (1007)`, `Tests 34890 passed | 23 skipped (34913)`.
- `report-lines.mjs TVSP2S05 --repaired 8 'Slowest after:' 'For the chain session:'`: 7 `Repaired:` lines in the required form, plus `Slowest after:`, `Changed product files:`, `Changed sensitive files:` and `For the chain session:`. I run the check right after writing this report; it only reads files.
- `docs/DECISIONS.md` ends with seven `- TVSP2S05:` lines, one per repaired file, each with its cause, repair and seconds before and after. `node autobuild/checks/clean-db.mjs` was the last command that touched the database: `clean-db: erp_test rebuilt in 2.4 s; tenants 0, 17.9 MB`. Before it, `pgrep -af 'vitest|playwright|tsx'` found nothing running.
- I did not run `pnpm verify`; the brief says it is not this step's gate.

Deviations:
- 7 files repaired, not 8. The next candidates' costs are a real-rate load test, a case whose other half needs real time, a guarded source, or record-store work with no test-side cause found (see "Not repaired"). I did not force an eighth.
- Product change: the `scheduleEveryMs` seam in `packages/jobs/src/worker.ts`. The brief allows this ("an injectable interval with the same default"). `packages/jobs/src` is not in the protect list.
- `age` also moves the queue's pg-boss monitor claim. This is internal to pg-boss's own tables in the test's scratch schema. Without it, a second supervise pass within 1 s does not expire anything. The real wait satisfied this before.
- Rule 14 search: none. These are test-side waits and a seam, nothing generic. Vitest's own `vi.useFakeTimers` is used, as the brief asks.

Skipped: none. No live check is involved, and nothing was added to `docs/HUMAN_TODO.md`.

UI deferred: none.
