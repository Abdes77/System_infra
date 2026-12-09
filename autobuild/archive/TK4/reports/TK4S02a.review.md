# TK4S02a review

No changes needed.

What I checked:
- **Numbers against TK4S01.** The fixture's constants are 11.2/s for acme (run 5), 5.84/s for globex
  and a 30 ms run p50 (`rehearsal.probe`, 27 to 30 ms). They match `autobuild/reports/TK4S01.md`
  ("Production rate:", "Job run time:"). The test's header matches its "Cause:" and the drain cap of
  5.2 to 9.6/s. The `| TK4S01 |` rows of `docs/KPI_LOG.md` are KPI results with no rate figures, so
  nothing contradicts them. The derived rates are 14/s and 7.3/s (at least 1.25 times), the load runs
  20 s and the window is 10 s (an accepted deviation, at most 15 s). The p95 limit is 3 s, and the
  phase-2 limits are `QUEUE_SETTINGS.interactive.perTenant` and `perWorker` with no "+1".
- **Feasibility arithmetic:**
  - Per tenant: 2/0.060 s = 33.3/s, and 2/0.080 s = 25/s, against 14/s (1.8 to 2.4 times).
  - Worker: 8/0.060 s = 133/s, against 21.3/s.
  - Phase 2: 300/33.3 = 9 s, against the 21.4 s deadline.
  - Phase 3: 48 fetches, against 56 allowed.
  - All of these are correct. pg-boss 12.41.0 `resolveInterval` returns 0 on a full fetch when
    burst options are set, as the report says.
- **The real path:** `commitChange` events, `onEvent` and `startWorker` with dispatch on a
  `scratchQueue()` with no overrides. The fixture and the test name none of the forbidden settings
  and use no skip form.
- **What "done" means:** a run records `jobs_done`, and only `cancelJob` sets `processed_at`, so the
  done count cannot count a job that never ran. In my run, done plus never-ran made 428.
- **Dispatcher batches:** the dispatcher runs again at once after a full batch, so the 300-event
  backlog is not throttled by dispatch.
- **Fetch counter:**
  - pg-boss `fetchNextJob` SQL contains `j.name = '<name>'` and `next AS (` inline, so the needles
    match.
  - I checked in-process with a temporary probe file, which I deleted afterwards. An idle worker on
    today's code sent 48 fetches of `interactive` in 3001 ms, against 56 allowed. So the counter works
    and phase 3 does not fail spuriously.
- **Clean-up:** workers are stopped, the counter is removed, the tenants are purged and
  `scratch.drop()` runs.
- **The checks I ran:**
  - `timeout 120 pnpm test packages/jobs/test/tenant-drain.test.ts` exited 1 after 32.2 s of wall
    time with `AssertionError: every job done within 10000 ms` (276 of 428 done, 152 never ran,
    second tenant's p95 13.4 s).
  - `pnpm typecheck && pnpm lint && pnpm check` exited 0.
  - The whole suite with the JSON reporter gave 1 failed file, 384 passed and 8 skipped. The only
    file with a status other than `passed` is `packages/jobs/test/tenant-drain.test.ts`, and there
    were 0 "Unhandled" lines.
  - `git status --porcelain -- apps packages tools e2e templates` is clean, because the two files are
    committed.
- **Licences:** nothing was copied, and `THIRD_PARTY.md` needs no row.
- **Frozen contract files:** this step changed none.
