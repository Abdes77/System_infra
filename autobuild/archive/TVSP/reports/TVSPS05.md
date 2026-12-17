STATUS: BLOCKED

# TVSPS05 · The slowest test files by cause, until `pnpm verify` ends under 1,000 s

Blocked on the numbers, after all 8 full verify runs the brief allows.

The last two runs of the final tree passed, at 826.6 s and 921.2 s. Both are under the gate's 1,000 s, but the second is not at most 900 s.

The two runs are the same tree. Their gap shows how much the machine's speed moved during the step:
- The CPU time used for the same work went from 2,784 CPU-s (run 7) to 3,046 CPU-s (run 8), read from `/proc/stat`.
- The same tree before run 7, without the `kpi.test.ts` lock (runs 5 and 6), took 915.4 and 915.3 s.

`pnpm test:split` took 1,212.4 s, over its 960 s limit. It failed on the frozen `sql-isolation.test.ts`, which went past its 5 s limit; that test was not changed (see "What is left").

The repairs took:
- the summed file time from 2,467.5 s (run 1, base tree) to 2,113.6 to 2,275.4 s (runs 7 and 8);
- the eight repaired files from 385.4 s to 173.3 to 176.3 s together, measured beside the suite.

They also removed the 5 s failures that stopped runs 2, 3 and 4. Readings are from 16 December 2026, 14:24 to 19:45 UTC, on this 4-CPU container. `pnpm verify` runs its tests with four workers (`maxWorkers` in `vitest.config.ts`). The TVSPS04 review lines in `docs/DECISIONS.md` describe three workers and a `nestedRun` switch, but that review's changes were dropped (`autobuild/failed/TVSPS04.review*.patch`) and are not in the tree.

## Full verify runs, in order

Each run was started with `pnpm verify > .tmp/tvsp/s05-verify-<n>.log` in the background. Tenants and size of `erp_test` were taken just before each run (`.tmp/tvsp/s05-verify-<n>.pre`). The `Verify run` lines below are the runs whose log ends in `verify: ok in`:

Verify run 1: 954.2 s | log .tmp/tvsp/s05-verify-1.log | tenants 1626 | db 1636.7 MB
Verify run 5: 915.4 s | log .tmp/tvsp/s05-verify-5.log | tenants 1467 | db 1727.6 MB
Verify run 6: 915.3 s | log .tmp/tvsp/s05-verify-6.log | tenants 3206 | db 1738.6 MB
Verify run 7: 826.6 s | log .tmp/tvsp/s05-verify-7.log | tenants 1640 | db 1828.4 MB
Verify run 8: 921.2 s | log .tmp/tvsp/s05-verify-8.log | tenants 1383 | db 1762.2 MB

Three runs failed in the test phase, each on a test that runs against the default 5 s limit. Their logs have no `verify: ok in` line, so they are written here in another form, which `s05-report.mjs` does not read as passed runs:
- Full run 2, failed: `verify: failed in 921.9 s at "pnpm test"`, log `.tmp/tvsp/s05-verify-2.log`, tenants 2199, db 1666.8 MB.
  - Failed test: `tools/kpi/test/kpi.test.ts` "runs the real contract suite on the sample test", 6.0 s.
- Full run 3, failed: `verify: failed in 913.3 s at "pnpm test"`, log `.tmp/tvsp/s05-verify-3.log`, tenants 3615, db 1735.1 MB.
  - Failed tests: both cases of `packages/server-admin/test/boundary/startup.test.ts` "the admin entry", 6.3 and 5.7 s.
- Full run 4, failed: `verify: failed in 926.6 s at "pnpm test"`, log `.tmp/tvsp/s05-verify-4.log`, tenants 122, db 1698.3 MB.
  - Failed tests: `kpi.test.ts` and `startup.test.ts` again.

What changed between the runs:
- Run 1: the base tree.
- Runs 2 and 3: the repairs of `world.ts`, `permissions/support.ts`, `part-03` and `prune-test-tenants`. Between them, the fingerprint stopped using parallel workers.
- Run 4: the same tree as run 3.
- Run 5: adds the `startup` and `kpi` repairs. Run 6: the same tree.
- Run 7: the final tree. The `prune-test-tenants` repair is reverted (see Deviations) and the `kpi.test.ts` delete lock is added. Before it, `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` deleted 5,219 closed tenants, so that the reverted case starts from a normal database.
- Run 8: the same tree as run 7.

`node tools/checks/verify-selftest.mjs` also runs whole verifies (a failing test phase and a clean run). These are the gate's check, not part of this loop; see "Done when".

## Repairs

How each repair was proved:
- On the file alone, with `pnpm exec vitest run <file>` and the JSON reporter (`.tmp/tvsp/runfiles.sh`; the lines are in `.tmp/tvsp/s05-before-alone.txt` and `s05-after-alone.txt`).
- Before: the base version of the file and its helpers, restored for the measurement. After: the repaired one.
- `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify` passed after runs 6, 7 and 8. Every baseline name is there and none is newly skipped. The only additions are 4 cases of the new `held-conn.test.ts` and earlier steps' tests.

Repaired: packages/server/test/isolation/procedures.test.ts: `fingerprint` and `refresh` of `world.ts` opened 3 to 4 fresh connections and sent 82 statements after every case (each fresh connection loads the catalog of the 65 tenant tables and their partitions again: 128 ms a fingerprint, 64 s of the file's 100 s), and the statement over all tables ran with parallel workers -> one held migrator connection per target (`heldConn`), one `union all` statement for the tenant tables in the same transaction with `max_parallel_workers_per_gather = 0`, one statement for the platform rows, 99.7 s -> 33.4 s
Repaired: packages/server/test/isolation/platform-api.test.ts: the same fingerprint after each of its 339 cases -> the same repair, 46.8 s -> 11.4 s
Repaired: packages/server/test/isolation/jobs.test.ts: four fingerprints per job case -> the same repair, 35.3 s -> 19.7 s
Repaired: packages/server/test/permissions/builder-grants.test.ts: the helper `draft()` of `permissions/support.ts` read through `builder.draftGet`, which loads and parses every template layer for its `layers` (5.6 of 7.4 s of the calls in one case), about 170 times a case -> `getDraft(ws.db)` of the store, which is what the procedure answers as `draft` (without `limits`), 61.9 s -> 28.8 s
Repaired: packages/server/test/workflows/permissions.test.ts: the same `draft()` helper -> the same repair, 43.2 s -> 25.5 s
Repaired: packages/permissions/test/matrix/part-03.test.ts: `asOwner` opened a fresh connection for every statement, about seven per case -> one `heldConn('admin', tenant.target)` per describe, closed in `afterAll`; every statement still runs in its own transaction under the tenant's row security, 38.6 s -> 21.2 s
Repaired: packages/server-admin/test/boundary/startup.test.ts: each case started the admin entry with tsx (2.6 s alone; it loads the whole admin API) against the 5 s case limit (failed runs 3 and 4) -> both processes start once per file, side by side, in `beforeAll`, and each case asserts on the run of its own environment, 5.9 and 5.3 s -> 3.2 and 2.9 s
Repaired: tools/kpi/test/kpi.test.ts: the case ran a whole nested Vitest run (pnpm, configuration, global setup: 3.7 s alone) against 5 s (failed runs 2 and 4), and the nested setup deleted any closed tenants past its cutoffs and then waited Vitest's 10 s close limit for that delete's pools (15 s in all; this failed the clean verify of the first selftest) -> `runSuite` runs once per file in the describe's `beforeAll`, while the test holds the setup's delete lock (`TEST_LOCKS`, `pg_try_advisory_lock`), so the nested setup skips its delete ("another process is deleting closed test tenants") as it does beside any other delete, 4.0 and 3.8 s -> 3.8 and 3.8 s (with 662 closed tenants past the cutoffs the nested setup ended in 2.2 s)

Details of the repairs:
- `fingerprint` equivalence.
  - The old and the new `fingerprint` were both run on every call of a whole `platform-api.test.ts` run: 340 calls, 0 differences. Then the old one was removed.
  - With `performance.now()` around the parts (temporary, removed), a fingerprint took 128 ms before, 44 ms with the held connection and the two statements, and about 25 ms with parallel workers off.
  - `EXPLAIN ANALYZE` of the union: `Parallel Append ... loops=3`, 22.4 ms of execution; with `max_parallel_workers_per_gather = 0`, 11.4 ms.
- `heldConn` (new, `packages/db/test/held-conn.ts`).
  - It keeps one `withConn` connection open; it opens no raw connection. Runs take turns. It closes after 1 s without a run, or at once when a run fails.
  - `held-conn.test.ts` has 4 cases:
    - the same backend for successive runs;
    - two runs started together never see each other's transaction;
    - the connection closes after the idle time, and a new one is opened;
    - a failed run closes it, and the next run is outside the failed transaction.
- `draft()`.
  - One case of `builder-grants.test.ts` took 7.9 s with `builder.draftGet` and 3.2 s with `getDraft`.
  - The procedure is still called where it is the subject: the mover's `builder.draftGet` in "every builder procedure against every grant set", and `builder-field-round-trip.test.ts`.
  - Every file that uses `grantWorkspace` passes: 14 files run alone, and the whole suite in runs 5 to 8.
- Nothing was loosened.
  - No case, assertion, round, row or table entry was removed or changed.
  - No skip, timeout or retry was added. `node autobuild/checks/loosening.mjs`: `flags 0 -> 0`.
  - The two `beforeAll` moves are the brief's "tsx process per case -> once per file". The hooks keep Vitest's default limit.

The 5 slowest files now (run 8), with their cause:
1. `packages/records/test/index-plan.test.ts`, 73.2 s: list queries of the record store against 3,000 seeded records, with and without the index.
   - A CPU profile of the worker shows the process idle 78% of the time, waiting on PostgreSQL.
   - The cost is in `packages/records/src` (protected) and in the database.
2. `packages/permissions/test/matrix/scopes.test.ts`, 50.9 s: 3,604 cases, each one or two record-store calls.
   - The process is idle 67% of the time.
   - Of its own CPU, `loadDbEnv` (`packages/db/src/env.ts`, protected) took 2.5 s of 51 s.
3. `packages/server/test/isolation/procedures.test.ts`, 40.0 s: what is left is the 503 API calls themselves, plus `refresh` (`getDraft` and four more store reads per case, about 20 ms) and the fingerprint (about 25 ms).
4. `packages/jobs/test/tenant-drain.test.ts`, 35.4 s: a load test.
   - It produces events at fixed real rates for 20 s and 6 s, then watches an idle worker for 3.5 s.
   - That time is what it measures.
5. `packages/db/test/records-split.test.ts`, 34.0 s: the split runner moving tenants under concurrent writers.
   - That is product work in `packages/db/src` (protected).
   - Its writers open their own connections on purpose: the test is about concurrency.

## What is left

- **The machine.** The same tree took 915.3, 826.6 and 921.2 s.
  - The CPU time for the same work moved by 9% between runs 7 and 8 (2,784 and 3,046 CPU-s). My CPU count includes steal time.
  - With the step's repairs, verify is at or under 900 s only while the machine is in its faster state.
- **CPU-bound.** In runs 5, 6 and 8 the four CPUs were 86 to 87% busy.
  - PostgreSQL backends used 835 to 854 CPU-s, from the postmaster's reaped-children time.
  - The rest is Vitest, the processes the tests spawn, and the typecheck → lint → check lane beside the tests (67 to 84 s).
- **Per-file overhead (TVSPS04's domain).**
  - 361 node files run isolated, 204 of them in `packages/server/test`.
  - A probe file that only imports `packages/server/src/testing.ts` took 5.5 to 6.6 s alone, against 2.5 to 2.8 s for an empty file.
  - Vitest reports import at 18 to 20% of worker time.
  - From about 540 s on, the run is mostly small isolated and browser files at about a second of imports each.
- **`loadDbEnv`** (`packages/db/src/env.ts`, protected): 1.9 to 2.5 s of the worker's CPU in each DB-heavy file profiled (`scopes`, `builder-grants`, `index-plan`).
- **Database settings.**
  - As a diagnosis only, I set `jit = off` and `max_parallel_workers_per_gather = 0` server-wide with `ALTER SYSTEM`, then reset both (`postgresql.auto.conf` is empty again).
  - Three files run side by side then took about 10% less: `index-plan` 65.0 s, `scopes` 48.1 s, `builder-grants` 31.5 s.
  - Nothing of this was kept.
- **Waits on real time.** These are product constants (`packages/jobs/src`, `packages/db/src`, the mail adapter) that the tests wait for:
  - `schedules` 12 s;
  - the worker heartbeat 10 s;
  - the IMAP greeting timeout 10 s;
  - pg-boss expiries 6 to 8 s (`dead`, `drain`, `rebuild`);
  - the 10 s lock timeout of `records-revert`.
- **The setup's delete keeps pools open.**
  - When the global setup deletes closed tenants, Vitest then waits its 10 s close limit, because the product code's connection pools stay open: "close timed out after 10000ms", seen here.
  - A narrowed `prune-test-tenants.test.ts` (tried, then reverted; see Deviations) therefore costs more than it saves until `tools/db/global-setup.mjs` (protected) closes those pools.
- **5 s tests near their limit beside the suite, not repaired.** Worst of runs 1 to 8:
  - `owner-commit.test.ts` "makes one owner…": 4.9 s
  - `gate/entry.test.ts`: 4.5 s (five tsx starts)
  - `owner-lock.test.ts`: 4.5 s
  - `request-path.test.ts`, the superuser refusal: 4.2 s
- **`pnpm test:split`.** 1,212.4 s on the final tree, failing 4 cases of the frozen `packages/db/test/contract/sql-isolation.test.ts` at 5 s.
  - That suite opens a fresh connection per table, role and database. TVSPS04 found the same cause; its fix (running the file alone in a project of its own) was in the dropped review.
  - The earlier split run, with the prune repair, took 1,121.6 s. It failed `tools/tenant-restore/test/cli.test.ts` once (capture answered `source_failed`; the file passes alone under split, 23 passed in 35.3 s).

test:split: 1212.4 s (exit 1: 4 cases of `sql-isolation.test.ts` at 5 s; log `.tmp/tvsp/s05-split-2.log`)

Changed product files: none. No file under `packages/*/src` or any other product path changed. Changed are only test files, test helpers, the new `packages/db/test/held-conn.ts` and its test, and `docs/DECISIONS.md`. `tools/db/prune-test-tenants.mjs` was changed and then put back as it was.
Changed sensitive files: none in product code. The isolation and permission test helpers changed: `packages/server/test/isolation/world.ts`, `packages/server/test/permissions/support.ts`, `packages/permissions/test/matrix/part-03.test.ts`. The gate's K1 and K2 run for them; both pass (below).

## Done when

- `pnpm verify` exits 0 within the gate's 1,000 s: **met.**
  - Runs 5 to 8 exit 0 (`exit 0` at the end of each log): `verify: ok in 915.4 s`, `915.3 s`, `826.6 s`, `921.2 s`.
  - Run 8's tail:
    ```
     Test Files  888 passed | 17 skipped (905)
    verify: pnpm test ok in 921.0 s
    verify: ok in 921.2 s
    ```
- Count compare: **met.** `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify`, after runs 6, 7 and 8 and after the selftest's clean run:
  - `count: 905 files, 32435 tests (30 skipped); baseline 901 files, 32377 tests (30 skipped); added 58 tests in 9 files`, exit 0.
  - It was 32436 tests while the extra `prune` case existed (runs 5 and 6).
- Guard and loosening checks: **met.**
  - `node autobuild/checks/guards.mjs`: `guards ok: count tool since 46b779308397, limits/CI/contracts since ba97655a0392`.
  - `node autobuild/checks/loosening.mjs`: `loosening ok: 933 files compared with ba97655a0392, flags 0 -> 0`.
  - The two `grep` checks of `service.test.ts` hold; the file was not touched.
- `pnpm test:legacy`: **met.** `Duration 166.40s`, `real 2m47.337s`, exit 0 (`.tmp/tvsp/s05-legacy.log`).
  - It ran before the `prune` revert and the `kpi` lock. Its files (`packages/records`, the permission contract, the isolation suite, `background/records-`) did not change after.
- `pnpm test:split` within 960 s: **not met.** 1,212.4 s, exit 1 (`.tmp/tvsp/s05-split-2.log`).
  - Failing: 4 cases of the frozen `sql-isolation.test.ts`, at 5 s.
  - The earlier run took 1,121.6 s, exit 1, on one case of `cli.test.ts` (`.tmp/tvsp/s05-split.log`).
- K1/K2: **met.** `pnpm kpi:k1 --gate && pnpm kpi:k2 --gate`, exit 0, 2 min 47 s:
  - `K1: 0 leaks (1497 cases, 0 failed; tenant tables covered 65 of 65; tenant procedures covered 131 of 131; tenant jobs covered 32 of 32)`
  - `K2: 100% (12134 of 12134 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 5890, workflow principal matrix 988, matrix folder 4519))`
  - After it, only a comment moved in `part-03.test.ts`.
- `node tools/checks/verify-selftest.mjs`: **met** on the final tree. `verify fails at "pnpm typecheck"`, `"pnpm lint"`, `"pnpm check"`, `"pnpm test"` as expected; `verify passes on the clean tree`; `verify selftest ok`; exit 0 in 1,837 s (`.tmp/tvsp/s05-selftest-2.log`).
  - Its clean run's last file ended at 793.9 s, with 0 failed tests.
  - The first selftest, before the `kpi.test.ts` lock, failed its clean run on that test's hook. It took 1,983 s (`.tmp/tvsp/s05-selftest.log`).
- 2 to 8 `Verify run` lines, each under 1,000 s and the last two at most 900 s: **not met.**
  - There are 5 lines, each under 1,000 s.
  - The last two are 826.6 s and 921.2 s, so `node autobuild/checks/s05-report.mjs` fails on "one of the last two runs is over 900 s".
  - 8 `Repaired:` lines, `test:split:`, `Changed product files:` and `Changed sensitive files:` are there.
- `docs/DECISIONS.md` ends with `- TVSPS05:` lines: **met.** There is one line per repaired file (cause, repair, seconds before and after), plus the line on the reverted `prune-test-tenants` repair.
- Also run: `pnpm typecheck` exit 0; `pnpm lint` exit 0 (86 warnings, as before); `pnpm check` exit 0 (`check ok: layout, pins, licences, …, selftest`).
- Tests of the touched files: `pnpm exec vitest run tools/kpi/test/kpi.test.ts tools/db/prune-test-tenants.test.ts packages/db/test/held-conn.test.ts`: `Tests 66 passed (66)`.
- The isolation suite with `server-admin/test/restore/other-tenants.test.ts`: every file passed. So did the 14 `grantWorkspace` files.
- Processes: no server or vitest of mine is left. The only `apps/admin/server/index.ts` process (pid 22503) was started about 7 hours before this step and was left alone.

Deviations:
- Runs 2 to 4 failed, so they are recorded as "Full run n, failed" lines and not as "Verify run n:" lines. `s05-report.mjs` requires an ok line in every log it is given.
- Two of the files repaired were not among the slowest.
  - `startup.test.ts` and `kpi.test.ts` failed runs 2 to 4 at their 5 s limit.
  - Their processes now start once per file in `beforeAll`. No timeout setting was added.
  - For `kpi.test.ts` the cause also includes the global setup (protected; TVSPS04's dropped `nestedRun`). The test-side repair is to hold the lock the setup already honours.
- `tools/db/prune-test-tenants.test.ts`: repaired, then reverted.
  - The repair: the option `only` of `deleteClosedTestTenants` in `tools/db/prune-test-tenants.mjs`, narrowing its slow case to its own five tenants. Alone the file went from 110.9 s to 23.9 s.
  - The case had been deleting every closed tenant older than 5 minutes of the shared database in every run.
  - Without it, closed tenants stayed until the global setup's cutoffs. Every later run's setup then deleted them before the tests start (668 tenants: 8 s), and Vitest waited its 10 s close limit for the delete's pools.
  - In back-to-back runs that is more on the critical path than the case costs in one worker, so both files are back as they were.
  - The reasoning is in `docs/DECISIONS.md`. It does not count among the repaired files.
- The local database: before run 7 I ran the documented `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` once (deleted 5,219 closed tenants, about 1 min 55 s). The prune repair had let them pile up, and the reverted case would otherwise have spent run 7 deleting them. The `.pre` files show the state before every run.
- The database settings were changed for one diagnosis and reset; see "What is left".
- Rule 14: nothing generic was built. The connection holder is test glue on `withConn`. No search was made, nothing was copied, and `THIRD_PARTY.md` is unchanged.

Skipped: none (no live check in this step; nothing added to `docs/HUMAN_TODO.md`).

UI deferred: none (no screen in this step).
