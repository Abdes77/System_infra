STATUS: DONE

# TVSPS04 · Vitest work and shared test setup

Attempt 2. Attempt 1 failed the gate at `pnpm test:split`: two runs in a row, each with 5 s timeouts. The failing files were all in the shared `node` project and all ran at the start of the run: `sql-isolation.test.ts`, `tools/config/test/online.test.ts`, `auth-functions.test.ts`, `restore/functions.test.ts`, staff sign-in and staff templates. I reproduced it here: `pnpm test:split` with four workers failed again in 901 s, with 2 tests of `sql-isolation.test.ts` at 5.0 s.

The cause is how much work each test does under split. There every database test works on three databases. The frozen contract suite `sql-isolation.test.ts` opens a fresh connection for each table, role and database, and takes 3.2 to 3.7 s per test with nothing else running (`ERP_TEST_ENV=split vitest run packages/db/test/contract/sql-isolation.test.ts --reporter=verbose`). Four workers on 4 CPUs push it past 5 s.

The fix is in `vitest.config.ts`: `maxWorkers` is now `split ? max(1, CPUs - 1) : CPUs`. Under split that is Vitest's default worker count again. `pnpm test` and the test phase keep one worker per CPU. Everything else from attempt 1 stays as it was.

## Done when

**Gate checks.** I ran each one myself, in the gate's order:
- `node autobuild/checks/guards.mjs` printed `guards ok: count tool since 46b779308397, limits/CI/contracts since ba97655a0392`.
- `node autobuild/checks/loosening.mjs` printed `loosening ok: 933 files compared with ba97655a0392, flags 0 -> 0`.
- `pnpm typecheck` exited 0; `pnpm lint` exited 0; `pnpm check` exited 0.
- `node tools/verify.mjs --only test` printed `verify: pnpm test ok in 809.4 s` and `verify: ok in 809.5 s`.
- `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify` exited 0. It shows only additions: 4 `verify-runner.test.ts` tests from TVSPS03.
- The leftover check (`pgrep -af '[p]rune-test-tenants|[d]eleteClosedTestTenants|[g]lobal-setup'`) found nothing: `no leftover`.
- `pnpm test:legacy` exited 0 in 174 s (limit 250 s).
- `pnpm test:split` passed twice with the fix:
  - exit 0, `Duration 1074.84s`; slowest `sql-isolation` test 4.51 s.
  - exit 0, `Duration 1040.98s`; slowest `sql-isolation` test 4.50 s.
  - Before the fix (4 workers): exit 1, 901 s, 2 failed tests.
- `pnpm kpi:k1 --gate && pnpm kpi:k2 --gate` exited 0:
  - `K1: 0 leaks (1497 cases, 0 failed; tenant tables covered 65 of 65; tenant procedures covered 131 of 131; tenant jobs covered 32 of 32)`
  - `K2: 100% (12134 of 12134 matrix cases pass, 0 fail …)`
- `node tools/test/under-load.mjs --runs 20 --file packages/permissions/test/service.test.ts --name 'nor through the union of several roles'` printed `20/20 passed, max 3436 ms, median 2342 ms`.
- `node tools/test/under-load.mjs --runs 20 --file packages/server/test/custom-domains-safety.test.ts --name 'email the admins of the tenant, and nobody else, once per event'` printed `20/20 passed, max 1004 ms, median 775 ms`.

**Unit tests.** `pnpm exec vitest run tools/test/vitest-projects.test.ts tools/test/verify-no-browser.test.ts tools/test/verify-runner.test.ts tools/db` gave `Test Files 7 passed (7)`, `Tests 120 passed (120)`.

**Other scripts.** `pnpm test:collect packages/db/test/contract/sql-isolation.test.ts packages/permissions/test/service.test.ts packages/blocks/test/list` collected 6 files and 60 tests and ran none, as expected. `pnpm test:contract` runs inside the test phase above.

**Levers.** Each was measured on `pnpm exec vitest run --project 'node*'` against the previous lever's result (attempt 1; the container had moved hosts, so the baseline was taken again):
- Lever per-file overhead (two node projects `node` / `node-isolated`, one order over all projects): 908.3 s -> 819.4 s, kept.
- Lever per-file overhead, pool `threads` (probe of 24 one-test files per project that import the server package): node-isolated 17.43 -> 17.37 s, node 4.82 -> 4.10 s, browser 8.62 -> 7.43 s, dropped. The probe files were removed.
- Lever four workers: 819.4 s -> 725.2 s, kept. `pnpm test:split` stays at Vitest's default (CPUs minus one), as described above.
- Lever slow files first, shared files before isolated ones (`SlowFirstSequencer`): kept. Isolated-first gave test phases of 806.3 s and 783.3 s, but the second failed: `upgrades.test.ts` R17 went over 5 s in 5 of 8 runs.
- Lever shared files on one worker less (`groupOrder` 1, 3 workers): 725.2 s -> 765.5 s, dropped.
- Lever global setup off the critical path plus scratch template (delete in groups of 100, 4 at a time, under advisory locks; template `erp_tpl_<hash>`): 725.2 s -> 656.6 s, kept. With a cold vitest cache: 709.6 s.
  - Delete per tenant: 32.9 ms -> 11.5 ms.
  - The seven files that use the template, run alone: wall 21.5 -> 16.5 s.
- Lever one database per worker: not done. `pg_stat_activity` sampled every 2 s showed per sample 0.08 backends waiting on `Lock:transactionid`, 0.01 on advisory locks, 0.04 on `IO:WALSync` and 0.67 on CPU.

**Test phase runs** (`node tools/verify.mjs --only test`):
- Test phase run 1: 830.5 s (attempt 1)
- Test phase run 2: 822.7 s (attempt 1)
- Test phase run 3: 809.4 s (this attempt, final tree)

All three are under the 850 s target.

**Peak connection count** (`pg_stat_activity`, client backends):
- 75 in the test phase and 86 in a `--project 'node*'` run (attempt 1).
- 98 under `pnpm test:split` with three workers (this attempt, sampled every second). max_connections is 100; before this step the peak was 37 to 40.
  - At that peak one shared worker held 78 idle product-pool connections: 10 per role and database for admin, client and migrator, on erp_test_tenant and erp_test_tenant_b. A shared worker keeps those until the pools' 20 s idle timeout.
  - No test failed on connections. TVSPS05 should know the margin is small under split.

**Decisions.** `docs/DECISIONS.md` ends with the `- TVSPS04:` lines. The last line is new in this attempt (the worker count under split).

## Deviations

- Workers: `pnpm test:split` runs with Vitest's default worker count (CPUs minus one), not one per CPU. This is the only way I found to make split pass without touching a test. The frozen `sql-isolation.test.ts` is too close to its 5 s under four workers, and that suite's own cost belongs to TVSPS05.
- Shuffle: the non-isolated set was proven with `--sequence.shuffle.files` (seeds 11, 2026, 90210), not plain `--sequence.shuffle`. Plain `--sequence.shuffle` also reorders the tests inside each file, and 93 tests that depend on their file's own order then fail. They fail the same way in an isolated run (see `docs/DECISIONS.md`).
- Setup delete: it stays in the setup (made faster) instead of moving beside the tests, so `staleTenantsDeleted` keeps its meaning (the count is known when the setup ends).

## Skipped

None.

## Rule 14

None of this is generic code, so nothing was searched. The test layout, sequencer, advisory locks and scratch template are specific to this platform. Vitest's own `BaseSequencer` is reused for `--shard`.

## Review focus

- Every node test file is in exactly one of `node` / `node-isolated` (`tools/test/vitest-projects.test.ts`). The count compare against the baseline adds only 4 tests and loses none.
- `nodeIsolationReasons` sends every file that mocks modules, stubs env or globals, writes `process.env`, changes the working directory, fakes timers, spies or calls a module-state seam to `node-isolated`. The isolation and permission suites always go there.
- Nothing the setup starts outlives the run.
- The advisory locks (`TEST_LOCKS`) cover the prune, the delete and the template build.
- The guard of `tools/db/prune-test-tenants.mjs` is unchanged; lever 5 was not done.
- Under split, one worker less (`vitest.config.ts`, `maxWorkers`).

## UI deferred

None.
