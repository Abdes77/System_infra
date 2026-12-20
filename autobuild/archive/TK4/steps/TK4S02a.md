# TK4S02a · The reproducing test: a busy tenant drained in time, others served

## Start from the previous attempt

This step replaces TK4S02, whose builder wrote both files and reported BLOCKED only because one of
its checks was wrong as written (see "Corrected check" below). Start from that work:

```
git apply --include=packages/jobs/test/tenant-drain.test.ts --include=packages/jobs/test/fixtures/tenant-drain.ts autobuild/failed/TK4S02.patch
```

Then confirm the checks under "Done when"; keep the work unless a check shows a problem. The
previous builder's report, `autobuild/reports/TK4S02.md`, is kept for reference: its `Test:` and
`Feasibility:` lines and its readings may be reused in your report `autobuild/reports/TK4S02a.md`
after you have confirmed them. Two of its deviations are accepted: the phase 1 done-window of
10 s (the brief allows at most 15 s), and counting the worker's fetches at the socket
(`net.Socket.prototype.write`) rather than by wrapping `query` of pg-boss's `pg`, because importing
`pg` from `packages/jobs` breaks `pnpm check:db-access`.

**Corrected check.** TK4S02's check `pnpm test --exclude '**/tenant-drain.test.ts'` could not exit
0: vitest 5.1.2 applies a CLI `--exclude` only to the root config, and `vitest.config.ts` defines
`projects`, each with its own `exclude`, so the new file still ran and failed by design. The check is
now: the whole suite runs (`pnpm test` with the JSON reporter writing `.tmp/tk4s02a-suite.json`,
git-ignored), and the only file allowed to fail is `packages/jobs/test/tenant-drain.test.ts`; no
other file may fail and no unhandled error may be reported. Recorded in `docs/DECISIONS.md` (TK4).

## Outcome

`packages/jobs/test/tenant-drain.test.ts` and its fixture `packages/jobs/test/fixtures/tenant-drain.ts`
(both new; the fixture is required, even if small, because the plan protects both paths) reproduce
the cause that TK4S01 measured (`autobuild/reports/TK4S01.md`). The test fails today and passes
once TK4S03 has repaired the cause. TK4S03 may not edit either file, so together they are TK4S03's
specification: write them with care, from TK4S01's numbers, not new ones.

`pnpm verify` fails after this step on this one file only, so the plan skips verify here and runs
`pnpm check` and the rest of the test suite instead.

**The real path.** Commit events in test tenants with `commitChange` (`enqueueJob`, or a job
defined with `onEvent` on a test topic, defined in the fixture). Start a worker in-process with
`startWorker` (dispatch on, the `schema` of a `scratchQueue`, `tenantIds`, queue `interactive`),
as `packages/jobs/test/worker.test.ts` does. The product's settings apply: neither file names
`superviseIntervalSeconds`, `stopGraceMs`, `expireInSeconds`, `retryDelay`, `retryLimit`,
`pollingIntervalSeconds`, `localConcurrency`, `groupConcurrency` or `useListenNotify`, and
`scratchQueue()` is called with no overrides.

**Phase 1, the rate.** A busy tenant produces at least 1.25 times the acme rate TK4S01 measured,
for at least 20 s; each handler takes at least TK4S01's median run time; a second tenant produces
at a lower rate at the same time. Assert: every job of both tenants is done (its `jobs_done` row,
or `processed_at`) within a window of at most 15 s after the last commit; the second tenant's p95
wait is at most 3 s; no job ran twice.

**Phase 2, the backlog.** The busy tenant has several hundred `interactive` jobs queued at once;
the second tenant commits events while they drain. Assert: the second tenant's p95 wait is at most
3 s; the peak number of handlers running at once for one tenant is at most
`QUEUE_SETTINGS.interactive.perTenant` (plus one, only if you document the pg-boss race that
allows it), and for the worker at most `perWorker`; no job ran twice.

**Phase 3, idle.** Once everything is done, count the worker's fetches on `interactive` for a few
idle seconds and assert they are no more frequent than today's options allow (8 loops, one fetch
per 0.5 s each). `pg_stat_statements` is not loaded on this machine; the worker runs in the test
process, so count in-process, for example by wrapping `query` of the `pg` that pg-boss itself
imports and matching the fetch of the scratch schema.

**Behaviour.** Today it fails with an `AssertionError`, never a vitest timeout or a hang (set the
test's timeout above your windows). All phases together are designed for at most 45 s of wall
time, with the margin stated in the report; the checks run it under `timeout 120`. It sleeps no
longer than it needs, and cleans up (workers stopped, `scratch.drop()`, `purgeTenant`). No
`.skip`, `.skipIf`, `.runIf`, `.todo`, `.fails`, `.only` or `ctx.skip()`.

**Feasibility.** The test must be passable by a repair inside design 2.5 (8 per worker, 2 per
tenant, pg-boss groups). In the report, line `Feasibility:`, give the arithmetic: the per-tenant
drain ceiling those limits allow with TK4S01's run time and with a fetch cadence that does not wait
while work is ready (pg-boss 12.41.0 has burst options: read `resolveInterval`), against the test's
rate, window and p95, with the margin.

**If the cause is elsewhere.** If TK4S01's `Cause:` says the worker keeps up and jobs are lost
elsewhere (for example a job taken by a build without its handler and pushed into back-off), the
test reproduces that cause instead, on the real path, and the report says why. If it says K4
counts as lost a job that ran exactly once inside the wait, report `STATUS: BLOCKED` with the
numbers: a change to how K4 counts is a change to a check and needs its own reviewed step.

**Existing code first** (`autobuild/RULES.md`, builder rule 14): reuse the helpers of
`@erp/db/testing`, `packages/jobs/test/` and installed packages before writing generic ones;
allowed licences only; nothing from n8n.

## For the reviewer

Check the `Feasibility:` arithmetic and that the test's rates, run time and windows match
TK4S01's report and its `| TK4S01 |` rows of `docs/KPI_LOG.md`; do not measure again. `pnpm verify`
fails on this file by design; run the plan's checks of this step instead.

## Read

- `autobuild/reports/TK4S01.md`, `autobuild/SPEC.md`
- `packages/jobs/test/worker.test.ts` (the `describe('startWorker')` block) and
  `packages/jobs/test/fixtures/worker-child.ts`
- `packages/db/src/queue.ts` (the contract comment, `QUEUE_SETTINGS`); `packages/db/src/testing.ts`
  (`scratchQueue`, `createTestTenant`, `withConn`)
- pg-boss 12.41.0 `dist/manager.js`, `work()` and `resolveInterval`

## Owns

- `packages/jobs/test/tenant-drain.test.ts`, `packages/jobs/test/fixtures/tenant-drain.ts` (new)
- `autobuild/reports/TK4S02a.md`

## Do not change

- Product code, tools, other tests, documents, the frozen contract files.

## Done when

- Both files exist; neither has a skip form nor a forbidden setting name (above).
- `pnpm typecheck && pnpm lint && pnpm check` exit 0, and the whole suite run with
  `pnpm test --reporter=default --reporter=json --outputFile.json=.tmp/tk4s02a-suite.json` fails in
  `packages/jobs/test/tenant-drain.test.ts` only (every other file in the JSON report has status
  `passed`; no "Unhandled Error" in the output). The gate runs this; it takes several minutes.
- `timeout 120 pnpm test packages/jobs/test/tenant-drain.test.ts` fails with an `AssertionError`.
- `autobuild/reports/TK4S02a.md` has lines starting `Test:` (rates, windows and phases chosen, from
  which TK4S01 numbers) and `Feasibility:` (the arithmetic above).
- `git status --porcelain -- apps packages tools e2e templates` shows only the two files.

## Out of scope

The repair (TK4S03) and everything after it.
