STATUS: DONE

# TVSPS05a · Keep the TVSPS05 repairs, narrow the isolated test set, until `pnpm verify` ends under 1,000 s

Second attempt. It applied the first attempt's tree whole and made the one change the first attempt was refused: `pnpm test:split` now runs one worker per CPU too. Every check passes:
- `pnpm test:split` passed in 724.4 s (limit 960 s).
- Whole `pnpm verify` runs 5 and 6 passed at 688.0 s and 667.6 s (at most 900 s).

Readings are from 16 December 2026, 22:45 to 23:50 UTC, on this 4-CPU container.

## What this attempt did

1. `git apply --index autobuild/failed/TVSPS05a.patch`. `git apply --check` passed first, and the patch applied whole: 58 files, 1,322 insertions and 260 deletions.
   - It holds TVSPS05's 8 repairs, `packages/db/test/held-conn.ts` and its test, the narrowed isolated set, the moved and repaired test files, `KEEP_ISOLATED_FILES` and `node-alone`.
   - `autobuild/failed/TVSPS05.patch` was not applied again.
   - The first attempt's `- TVSPS05a:` lines in `docs/DECISIONS.md` were still in the tree and stay as they are.
2. In `vitest.config.ts` the only change is `maxWorkers: split ? Math.max(1, availableParallelism() - 1) : availableParallelism()` -> `maxWorkers: availableParallelism()`, with its comment rewritten.
   - New case in `tools/test/vitest-projects.test.ts`: "runs one worker per CPU, under `pnpm test:split` too". It expects `maxWorkers` to be `availableParallelism()` and `node-alone` to keep its 1.
   - The file runs in both `pnpm test` and `pnpm test:split`, so the case pins the count of both. It passed with `ERP_TEST_ENV=split` and without it: 43 of 43 each way.
   - New line at the end of `docs/DECISIONS.md`: `- TVSPS05a:` "`maxWorkers` … for `pnpm test:split` too; this replaces TVSPS04's split rule …", with the reason and the two readings.
3. `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` before split: 1,154 closed tenants deleted. Again before run 5: 1,608 deleted.
4. Measured: one split run, then runs 5 and 6 (below).

## Full verify runs, in order

Each run was started with `.tmp/tvsp/s05a-run.sh <n>`, in the background. That script:
- records the tenants of `erp_test` and its size in `.tmp/tvsp/s05a-verify-<n>.pre`;
- runs `pnpm verify > .tmp/tvsp/s05a-verify-<n>.log`;
- adds the CPU time the run used.

These are every run of this step whose log has an ok line. Runs 3 and 4 are the first attempt's, on the tree before the worker change. Runs 5 and 6 are on the final tree.

Verify run 3: 761.5 s | log .tmp/tvsp/s05a-verify-3.log | tenants 2793 | db 2127.7 MB
Verify run 4: 761.1 s | log .tmp/tvsp/s05a-verify-4.log | tenants 3029 | db 2112.9 MB
Verify run 5: 688.0 s | log .tmp/tvsp/s05a-verify-5.log | tenants 71 | db 2078.9 MB
Verify run 6: 667.6 s | log .tmp/tvsp/s05a-verify-6.log | tenants 1416 | db 2130.2 MB

- Runs 5 and 6 used 2,278 and 2,222 CPU-s. Both ended with `Test Files  888 passed | 17 skipped (905)` and `Tests  32412 passed | 30 skipped (32442)`.
- `sql-isolation.test.ts` ran in `node-alone`: 7.8 s in run 5 and 7.3 s in run 6.
- The worker change does not apply to `pnpm verify`, which already used one worker per CPU. Runs 5 and 6 are faster than runs 3 and 4 mainly because the database was cleaned first: 71 and 1,416 tenants, against 2,793 and 3,029.
- Runs 1 and 2 (the first attempt's) failed and have no ok line. Their first-attempt account is unchanged: `verify: failed in 887.2 s` and `829.9 s at "pnpm test"`; their causes led to `KEEP_ISOLATED_FILES`.
- That makes 6 full verify runs in this step, the bound.

## Repairs

TVSPS05's eight repairs came back with the patch, unchanged; their times are TVSPS05's, copied. This step made no further slow-file repair.

Repaired: packages/server/test/isolation/procedures.test.ts: `fingerprint` and `refresh` of `world.ts` opened 3 to 4 fresh connections and sent 82 statements after every case (each fresh connection loads the catalog of the 65 tenant tables and their partitions again: 128 ms a fingerprint, 64 s of the file's 100 s), and the statement over all tables ran with parallel workers -> one held migrator connection per target (`heldConn`), one `union all` statement for the tenant tables in the same transaction with `max_parallel_workers_per_gather = 0`, one statement for the platform rows, 99.7 s -> 33.4 s
Repaired: packages/server/test/isolation/platform-api.test.ts: the same fingerprint after each of its 339 cases -> the same repair, 46.8 s -> 11.4 s
Repaired: packages/server/test/isolation/jobs.test.ts: four fingerprints per job case -> the same repair, 35.3 s -> 19.7 s
Repaired: packages/server/test/permissions/builder-grants.test.ts: the helper `draft()` of `permissions/support.ts` read through `builder.draftGet`, which loads and parses every template layer for its `layers` (5.6 of 7.4 s of the calls in one case), about 170 times a case -> `getDraft(ws.db)` of the store, which is what the procedure answers as `draft` (without `limits`), 61.9 s -> 28.8 s
Repaired: packages/server/test/workflows/permissions.test.ts: the same `draft()` helper -> the same repair, 43.2 s -> 25.5 s
Repaired: packages/permissions/test/matrix/part-03.test.ts: `asOwner` opened a fresh connection for every statement, about seven per case -> one `heldConn('admin', tenant.target)` per describe, closed in `afterAll`; every statement still runs in its own transaction under the tenant's row security, 38.6 s -> 21.2 s
Repaired: packages/server-admin/test/boundary/startup.test.ts: each case started the admin entry with tsx (2.6 s alone; it loads the whole admin API) against the 5 s case limit (failed runs 3 and 4) -> both processes start once per file, side by side, in `beforeAll`, and each case asserts on the run of its own environment, 5.9 and 5.3 s -> 3.2 and 2.9 s
Repaired: tools/kpi/test/kpi.test.ts: the case ran a whole nested Vitest run (pnpm, configuration, global setup: 3.7 s alone) against 5 s (failed runs 2 and 4), and the nested setup deleted any closed tenants past its cutoffs and then waited Vitest's 10 s close limit for that delete's pools (15 s in all; this failed the clean verify of the first selftest) -> `runSuite` runs once per file in the describe's `beforeAll`, while the test holds the setup's delete lock (`TEST_LOCKS`, `pg_try_advisory_lock`), so the nested setup skips its delete ("another process is deleting closed test tenants") as it does beside any other delete, 4.0 and 3.8 s -> 3.8 and 3.8 s (with 662 closed tenants past the cutoffs the nested setup ended in 2.2 s)

## Isolation

Isolation: 76 files moved to node, 285 left in node-isolated (and `packages/db/test/contract/sql-isolation.test.ts` from node to node-alone); reasons changed: "stubs env or globals", "spies on shared objects" and "fakes timers" no longer isolate a file that undoes every cause of them in a top-level `afterEach`/`afterAll` of its own (`vi.unstubAllEnvs()`, `vi.unstubAllGlobals()`, `vi.restoreAllMocks()`, `vi.useRealTimers()`), when no helper shows the cause at its own top level; new reason "starts processes near its 5 s limit" for the 2 files of `KEEP_ISOLATED_FILES`; every other reason unchanged, and the isolation and permission suites (`ISOLATED_DIRS`/`ISOLATED_SUITES`, untouched) stay isolated.

This is the first attempt's work, applied unchanged. Its account stands:
- the detector (`UNDOABLE_REASONS`, `scanTopLevel`, `isolationOf`, `nodeUndoneReasons`);
- the 76 moved files in three groups, with their repairs;
- the shuffle proof: seeds 101 to 909, logs `.tmp/tvsp/s05a-shuffle-<seed>.*`, every run exit 0;
- `KEEP_ISOLATED_FILES` (`gate/entry.test.ts`, `request-path.test.ts`);
- `node-alone`.

It is in that attempt's report (git `HEAD:autobuild/reports/TVSPS05a.md`) and in its `- TVSPS05a:` lines of `docs/DECISIONS.md`.

`tools/test/vitest-projects.test.ts` now has 43 cases: the first attempt's 42 and the worker-count case. No case was removed.

## test:split

test:split: 724.4 s (exit 0, within the 960 s limit; log `.tmp/tvsp/s05a-split-2.log`)

- Run as `pnpm test:split`, after the database clean, on the final tree.
- Vitest: `Test Files  889 passed | 16 skipped (905)`, `Tests  32507 passed | 23 skipped (32530)`, `Duration  722.53s`.
- Before: 1,038.2 s and two tests at their limits with three workers (`.tmp/tvsp/s05a-split-1.log`).

Changed product files: none. No file under `packages/*/src`, apps or any other product path changed. What changed:
- `vitest.config.ts`: the isolation lists, the detector and the one alone project (first attempt), and the `maxWorkers` line with its comment (this attempt);
- `tools/test/vitest-projects.test.ts`: new cases and the first attempt's three adapted cases;
- test files and test helpers: the 48 repaired for the move, TVSPS05's re-applied files, and `packages/db/test/held-conn.ts` with its test;
- `docs/DECISIONS.md`.

Changed sensitive files: none in product code.
- TVSPS05's, re-applied: the isolation and permission test helpers `packages/server/test/isolation/world.ts`, `packages/server/test/permissions/support.ts`, `packages/permissions/test/matrix/part-03.test.ts`.
- The first attempt's: `packages/server/test/email/tenant-support.ts`, also a helper of the isolation suite's `isolation/email.test.ts`. Its env writes became `vi.stubEnv` with the same values.
- `vitest.config.ts` decides which project runs a test file. The isolation and permission suites stay isolated, and a case checks it.
- K1 and K2 run for these and pass (below).

## Done when

Each check run here on the final tree:
- **Whole `pnpm verify` under 1,000 s: met.** Runs 5 and 6 exit 0. The tail of run 6:
  ```
  verify: pnpm test ok in 667.4 s
  verify: ok in 667.6 s
  ```
- **The report check:** `node .tmp/s05a-report.mjs` is the plan's `sed` copy of `s05-report.mjs`. I ran it against this text, written to the scratch folder, before writing this file: `report TVSPS05a ok: 4 verify runs, 8 Repaired lines`.
- `node autobuild/checks/guards.mjs`: `guards ok: count tool since 46b779308397, limits/CI/contracts since ba97655a0392`.
- `node autobuild/checks/loosening.mjs`: `loosening ok: 933 files compared with ba97655a0392, flags 0 -> 0`.
- The `service.test.ts` greps (`round < 150;`, `round < 300;`): both found.
- `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify`, after run 6: exit 0, `count: 905 files, 32442 tests (30 skipped); baseline 901 files, 32377 tests (30 skipped); added 65 tests in 9 files`.
  - Only additions. That is one more than the first attempt: the worker-count case.
- K1/K2: `pnpm kpi:k1 --gate && pnpm kpi:k2 --gate` exit 0 in 2 min 13 s (`.tmp/tvsp/s05a-k1k2-2.log`):
  - `K1: 0 leaks (1497 cases, 0 failed; tenant tables covered 65 of 65; tenant procedures covered 131 of 131; tenant jobs covered 32 of 32)`
  - `K2: 100% (12134 of 12134 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 5890, workflow principal matrix 988, matrix folder 4519))`
- `pnpm test:legacy` (250 s): exit 0, `Test Files  100 passed (100)`, `Duration  132.74s`, real 2 min 13.6 s (`.tmp/tvsp/s05a-legacy-2.log`).
- `pnpm test:split` (960 s): exit 0 in 724.4 s (above).
- `node tools/checks/verify-selftest.mjs`: exit 0 in 25 min 2 s (`.tmp/tvsp/s05a-selftest-2.log`).
  - It printed `verify fails at` for `"pnpm typecheck"`, `"pnpm lint"`, `"pnpm check"` and `"pnpm test"`, each "as expected".
  - Then `verify passes on the clean tree` and `verify selftest ok`.
- `pnpm exec vitest run tools/test/vitest-projects.test.ts`: `Tests  43 passed (43)`, with and without `ERP_TEST_ENV=split`.
- Processes: no server, vitest or verify of mine is left running.

Deviations:
- The `Verify run` lines list runs 3 and 4 of the first attempt as well as runs 5 and 6, as the correction asks ("every run of this step whose log has an ok line"). Runs 3 and 4 were on the tree before the worker change. That change does not touch `pnpm verify`.
- Beyond the correction, the first attempt's deviations stand:
  - `KEEP_ISOLATED_FILES`;
  - `process.env` writes turned into `vi.stubEnv`;
  - the prune before its run 2;
  - no repairs beyond TVSPS05's 8.
- Rule 14: nothing generic was built; nothing was searched or copied; `THIRD_PARTY.md` is unchanged.

Skipped: none (no live check in this step; nothing added to `docs/HUMAN_TODO.md`).

UI deferred: none (no screen in this step).

Plan changes needed:
- **TVSPS06 (three verify runs in a row under 1,000 s):**
  - The tree passes at 668 to 688 s from a cleaned database, and at about 761 s with about 3,000 tenants.
  - The prune case of `tools/db/prune-test-tenants.test.ts` deletes every closed tenant older than 5 minutes. A run that follows many other vitest runs pays for their tenants: 220 s and a timeout in the first attempt's run 1.
  - Start the runs from a database cleaned with `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`.
