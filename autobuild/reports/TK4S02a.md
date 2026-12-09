STATUS: DONE

# TK4S02a: the reproducing test (a busy tenant drained in time, the others served, idle unchanged)

I started from TK4S02's work: `git apply --include=packages/jobs/test/tenant-drain.test.ts
--include=packages/jobs/test/fixtures/tenant-drain.ts autobuild/failed/TK4S02.patch`. I read both
files against the brief and changed nothing. All the checks under "Done when" hold, including the
corrected suite check. The `Test:` and `Feasibility:` lines below reuse TK4S02's, after I confirmed
them with this step's own readings.

Test: The test is `packages/jobs/test/tenant-drain.test.ts` and its fixture is
`packages/jobs/test/fixtures/tenant-drain.ts`. Every rate and the run time come from TK4S01's report
and its `| TK4S01 |` rows.
- **Busy tenant:** 14 events/s. That is 1.25 × acme's highest measured rate of 11.2/s (TK4S01
  "Production rate:", run 5). It produces for 20 s: 281 open-loop commits, one `commitChange` per
  event. The measured rate was 14.01/s.
- **Second tenant:** 7.3 events/s, which is 1.25 × globex's highest rate of 5.84/s. That is lower
  than the busy tenant's rate. It produces for the same 20 s: 147 commits.
- **Handler:** each one works 30 ms, the top of TK4S01's `rehearsal.probe` p50 of 27 to 30 ms
  ("Job run time:"). The queue's run p50 (`completed_on - started_on`) was 50 ms in this step's runs.
  That is inside TK4S01's p95 of 51 to 54 ms.
- **The real path:** one job, `tenantdrain.probe<suffix>`, is defined in the fixture (queue
  `interactive`, feature `core`). It takes topic `tenantdrain.event<suffix>` through `onEvent`. The
  worker is `startWorker({ role: 'client', kind: 'worker', queues: ['interactive'], dispatch: true,
  schema, databaseIds: ['main'], tenantIds })`. It runs in the test's own process, on a
  `scratchQueue()` with no overrides.
- **Phase 1:**
  - Every job is done (`processed_at`, or its `jobs_done` row) within 10 s after the last commit.
    The brief allows at most 15 s, and 10 s is an accepted deviation.
  - The second tenant's p95 wait from commit to handler start is at most 3 s.
  - Every job ran exactly once: none twice, none never.
- **Phase 2:**
  - The busy tenant commits 300 events in one transaction.
  - The second tenant then commits at 7.3/s for 6 s (43 events) while the 300 drain. Its p95 wait
    must be at most 3 s.
  - At most `QUEUE_SETTINGS.interactive.perTenant` (2) handlers of one tenant run at once. There is
    no "+1", because pg-boss 12.41.0 gives back a racing group claim. At most `perWorker` (8)
    handlers run at once in all.
  - Every job runs exactly once.
  - A deadline of 300 / 14 per s = 21.4 s after the commit keeps the test from waiting without end.
- **Phase 3:** a 0.5 s settle, then a 3 s idle window. The window may have at most 8 loops ×
  (3 / 0.5 + 1) = 56 fetches of `interactive`. These are today's options, written as constants in the
  fixture. The test also checks that the counter saw fetches at all.
- **Fetch counting:** the fixture counts fetches at `net.Socket.prototype.write` (an accepted
  deviation). It matches `<schema>.`, `j.name = 'interactive'` and `next AS (`.
- **Timeout and wall time:** the test's timeout is 100 s, above every window. Each wait loop ends at
  its own deadline. On today's code the file failed after 31.6 s of vitest duration (33 s of wall
  time under `timeout 120`).

Feasibility: This is what a repair inside design 2.5 can reach: 8 per worker, 2 per tenant, pg-boss
groups, and a fetch cadence that does not wait while work is ready.
- **The cadence:** pg-boss 12.41.0 `resolveInterval` returns 0 while the last fetch was full and
  the ready count exceeds `burstWhenReadyExceeds`, so the loop fetches again at once. An empty fetch
  falls back to the 0.5 s poll.
- **One slot:** a tenant's slot cycles once per fetch plus one run. A fetch takes at most 10 ms
  (TK4S01 saw all 8 fetches inside 55 ms).
- **Per-tenant ceiling:**
  - With this test's run p50 of 50 ms: 2 / 0.060 s = 33.3 jobs/s.
  - With TK4S01's run p95 of 54 ms plus 16 ms for the runner: 2 / 0.080 s = 25 jobs/s.
  - Against the test's 14/s, the margin is 1.8 to 2.4×.
- **Worker ceiling:** 8 / 0.060 s = 133 jobs/s, against 21.3/s from both tenants together (6.3×).
- **Phase 1 window:** no backlog builds, so the last event waits only for:
  - the dispatch pass (`DISPATCH_EVERY_MS`, 1 s),
  - at most one idle poll (0.5 s),
  - one run (0.05 s),
  - the test's 0.2 s look.

  That is at most 1.75 s against the 10 s window (5.7×).
- **Second tenant's p95:** about 1 s + 0.5 s = 1.5 s against 3 s (2×). It has its own 2 slots, and
  6 of the worker's 8 are free.
- **Phase 2:** 300 / 33.3 per s = 9.0 s, against the 21.4 s deadline (2.4×). The second tenant's p95
  is again at most 1.5 s against 3 s.
- **Phase 3:** a cadence that bursts only on full fetches polls exactly as today when idle: 8 × 2/s ×
  3 s = 48 fetches, against 56 allowed.
- **Wall time:** the designed total is at most 45 s.
  - Phase 1: about 20 s, plus about 1 s of drain.
  - Phase 2: about 9 s.
  - Phase 3: 3.5 s.
  - Set-up: about 2 s.

  TK4S02's experiment (a temporary burst-on-full-fetch change, reverted) passed 4 times out of 4 at
  33.1 to 34.1 s. That leaves about 11 s of margin to 45 s and about 86 s to the checks'
  `timeout 120`. In that experiment:
  - phase 1 was done 0.85 s after the last commit;
  - phase 2 drained in 8.2 s;
  - the second tenant's p95 was 1.2 to 1.35 s;
  - the peaks were 2 per tenant and 4 in all;
  - there were 48 idle fetches.

  I did not repeat the experiment: the brief allows reusing the readings, and this step's own
  readings on today's code match TK4S02's.
- **Today's code does not reach the rate:**
  - The 8 loops fetch in phase every 0.5 s.
  - So a tenant gets about 2 to 6 jobs per burst, which is 4 to 12/s. TK4S01 measured 5.2 to 9.6/s.
    Both are against the test's 14/s.
  - In this step's runs, 168 to 177 of the 428 phase-1 jobs had not run 10 s after the last commit.
  - The second tenant's p95 was 13.3 to 13.4 s.

## Done when

1. **Both files exist, with no skip form and no forbidden setting name.**
   - I ran `grep -nE '\.(skip|skipIf|runIf|todo|fails|only)\b|ctx\.skip|superviseIntervalSeconds|stopGraceMs|expireInSeconds|retryDelay|retryLimit|pollingIntervalSeconds|localConcurrency|groupConcurrency|useListenNotify|scratchQueue\([^)]'`
     on both files. It found nothing (exit 1).
   - `scratchQueue()` is called with no argument.
2. **`pnpm typecheck && pnpm lint && pnpm check` exit 0.** The last line was "check ok: layout, pins,
   licences, imports, db-access, …, findings, selftest".
3. **The whole suite fails in `packages/jobs/test/tenant-drain.test.ts` only.**
   - The command was `pnpm test --reporter=default --reporter=json
     --outputFile.json=.tmp/tk4s02a-suite.json`. It exited 1 with "Test Files 1 failed | 384 passed
     | 8 skipped (393)", "Tests 1 failed | 11154 passed | 15 skipped" and "Duration 257.61s".
   - Reading the JSON with node gave the file statuses `{ passed: 392, failed: 1 }`. The one failed
     file is `packages/jobs/test/tenant-drain.test.ts`, and `numFailedTests` is 1. In this JSON the
     skipped files carry the status `passed`.
   - `grep -c Unhandled` on the output gave `0`.
4. **`timeout 120 pnpm test packages/jobs/test/tenant-drain.test.ts` fails with an
   `AssertionError`.**
   - It exited 1 after 33 s of wall time, with no timeout and no hang. The vitest duration was
     31.62 s.
   - The output was: `AssertionError: every job done within 10000 ms; phase 1:
     {"busyCommitted":281,"busyPerSecond":14.01,"otherCommitted":147,"done":251,"doneAfterLastCommitMs":null,"busyWaitP95Ms":20123,"otherWaitP95Ms":13301,"ranTwice":0,"neverRan":177,"queueRunP50Ms":50}:
     expected 251 to be 428`.
5. **This report has lines starting `Test:` and `Feasibility:`** (above).
6. **`git status --porcelain -- apps packages tools e2e templates` shows only the two files.** It
   shows only `?? packages/jobs/test/fixtures/tenant-drain.ts` and
   `?? packages/jobs/test/tenant-drain.test.ts`.

Deviations:
- These are the two deviations the brief accepts:
  - the phase-1 done-window is 10 s, not up to 15 s;
  - fetches are counted at `net.Socket.prototype.write`, because importing `pg` from
    `packages/jobs` breaks `pnpm check:db-access`.
- The test logs one `tenant-drain phase N: {…}` line per phase. The same summary is in every
  assertion message.
- I added no line to `docs/DECISIONS.md`. The brief puts documents under "Do not change", and the
  corrected check is already recorded there (TK4, line 1059).

Skipped: none. No live service or account is needed.

Search for existing code (rule 14): none was new in this step. The files reuse `scratchQueue`,
`createTestTenant`, `withConn` and `purgeTenant` from `@erp/db/testing`; `startWorker`, `defineJob`
and `onEvent` from `@erp/jobs`; the plan and tenant set-up of `packages/jobs/test/worker.test.ts`;
and `node:net`. Nothing was copied, so `THIRD_PARTY.md` has no new row.
