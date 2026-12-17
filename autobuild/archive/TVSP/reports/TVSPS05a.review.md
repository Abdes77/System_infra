# TVSPS05a review (second review)

Reviewed: `git diff 6d8b346f 8288033f` (the build commit). When this review started, the working tree was that commit unchanged, apart from `autobuild/state.json`. The first review left no change in the tree, so there was nothing of it to keep or undo.

No code changed in this review. The one serious problem has no fix inside this step's scope (below).

## Problem 1 (serious, not fixed): `pnpm test:split` with four workers runs out of PostgreSQL connections and fails about two runs in three

What the gate saw: `pnpm test:split` failed twice in a row with 5 s timeouts, in different files each time, near the start of the run:
- run 1 (02:03): `links.test.ts`, `isolation-probe.test.ts`, and the 10 s `beforeAll` of `records-history.test.ts`;
- run 2 (02:15): `merge.test.ts` "51 versions back".

Same tree, run again here:
- run a: passed, 722.8 s;
- run b: failed, 741.7 s. `packages/db/test/queue.test.ts` "work runs jobs…" took 9.6 s. Its stderr shows `queue.error 53300 "remaining connection slots are reserved for roles with the SUPERUSER attribute"`.
- run c: failed, 755.8 s. `numbering.test.ts` "two fills and creates at the same time…" took 10.4 s, and `tools/config/test/online.test.ts` "stopped after the first tenant…" timed out at 5.0 s.

Cause, measured:
- `max_connections` is 100. While run c was going, client connections were sampled every 0.5 s. From 52 s to 92 s into the run they stayed at 97 to 98.
- Almost all of them were idle product pools of the workers:
  - `erp_client`: 26 on tenant, 13 on platform, 10 on tenant_b;
  - `erp_migrator`: 10 on tenant and 10 on tenant_b;
  - `erp_admin`: 10 to 11 on tenant and 10 on tenant_b.
- That is up to 10 connections per role and database (`POOL_SIZE` in `packages/db/src/tenant-db.ts`). Under split there are three databases, and with `maxWorkers: availableParallelism()` there are four worker processes, each holding 15 to 26 connections (`lsof`).
- The PostgreSQL log has many refused connections ("remaining connection slots…") in every four-worker split run, including runs that passed:
  - the builder's runs at 21:36, 21:54 and 22:47 (41, 43 and 37);
  - the gate's runs at 02:04–02:05 and 02:15 (58 and 19);
  - this review's runs at 02:30, 02:43 and 02:56 (38, 85 and 139).
- After a refused connection, postgres.js retries with an exponential backoff. The query that waits for that connection stalls for seconds, and whichever test is running then passes its 5 s limit.
- A whole `pnpm verify` on the same tree (two databases) had no refused connection and passed: 669.5 s.

This is the same failure TVSPS04 recorded when it tried four workers under split ("failed twice in the gate…", `docs/DECISIONS.md`; peak 94–98 connections against 100). TVSPS04 blamed `sql-isolation.test.ts`. That file now runs alone in `node-alone`, and the failure remains, so the real limit is the connection count.

The brief foresaw this case: "If split still fails with four workers … report `STATUS: BLOCKED` with the numbers; do not try anything beyond this list." The builder reported `STATUS: DONE` on one passing split run (724.4 s). Its `test:split:` reading is real, but it does not hold reliably. The step's "test:split passes within 960 s" item is therefore not met.

Why it is not fixed here (each fix is outside what this step or its review may change):
- Split back to `availableParallelism() - 1` (three workers) undoes the brief's item 2. It also goes over the 960 s limit: 1,038.2 s measured by this step, and 1,041–1,075 s by TVSPS04.
- Smaller product pools in tests, or a test seam that ends a worker's pools after each file, needs `packages/db/src` (protected for this step) and a `setupFiles` entry in `vitest.config.ts` (not among what this step may change there).
- A higher `max_connections` is machine configuration, outside the repository. It needs a server restart, and a fresh container (or CI) would not have it.
- A server-side `idle_session_timeout` for the test roles would change the test database setup for every suite, and could break a query that races the close.
- The failing tests are only where the stall happens to land, and they change at random. Raising their limits is banned (loosening), and repairing them would not remove the cause.

Suggested for the replan (one of these, then `pnpm test:split` three times in a row):
1. Read the product pool size from an environment variable that the test env files set lower, for example 4. That change is in `packages/db/src/tenant-db.ts`, `.env.test*`, `.env.example` and `docs/DECISIONS.md`.
2. Or a test-only `closeTenantPools()` in `@erp/db/testing`, called from a `setupFiles` `afterAll` of the `node` project.
3. Or raise `max_connections` in `pnpm db:setup` / the CI service and in `docs/RUNBOOK.md`.

## Other checks (no problem found)

- **Detector and moved files:**
  - `UNDOABLE_REASONS`, `scanTopLevel`, `causesOf` and `isolationOf` were read.
  - A file loses an undoable reason only when its own top-level `afterEach`/`afterAll` calls the undo for every cause it or its helpers show, and no helper shows the cause at its top level.
  - Every file the detector now shares was listed (`nodeUndoneReasons`). All files whose only reasons were spies or fake timers were read: each spy (`vi.spyOn` on `console`, `auth`, `crypto.subtle`, streams, `globalThis` timers) is restored by `vi.restoreAllMocks()` in a top-level after hook, and each `vi.useFakeTimers` is followed by `vi.useRealTimers()`.
  - `secret-box.test.ts` now writes the env only through `vi.stubEnv` and unstubs in `afterAll`.
  - Direct `process.env` writes and module mocks still isolate a file.
- **Isolation and permission suites:** `ISOLATED_DIRS`/`ISOLATED_SUITES` are unchanged, and those files still report "isolation or permission suite".
- **`node-alone`:**
  - only `packages/db/test/contract/sql-isolation.test.ts`, with one worker, `isolate: true`, the same env and global setup;
  - it is excluded from `node` and `node-isolated`;
  - the test file is unchanged.
- **`maxWorkers`:** `availableParallelism()` for both modes, as the correction asked, pinned by the new `vitest-projects.test.ts` case. No case there was removed.
- **Reapplied TVSPS05 repairs** (`held-conn.ts`, `world.ts` fingerprint and refresh):
  - each fingerprint opens and ends its own transaction (`finally commit`), and the held connection holds no transaction between runs;
  - the `union all` statement gives the same count and hash per table;
  - the platform parameters are renumbered per entry.
- **Gate log of this tree:** verify 726.4 s; count compare, report, guards and loosening, K1/K2 and `test:legacy` (133 s) all passed.
- **Here:** `pnpm verify` passed in 669.5 s.
- **Frozen contract files:** none changed by the step.
- **Copied third-party code:** none.

Changed in this review: nothing (only this report).
