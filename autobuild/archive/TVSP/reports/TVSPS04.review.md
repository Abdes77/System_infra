# TVSPS04 review

I reviewed `git diff a1f857e7..7fa01cb1` against the brief. I read the two project layout, the isolation patterns and their cache, `SlowFirstSequencer`, `onceForAllProjects`, the advisory locks, the parallel delete and the scratch template with its four users. I also read the gate logs of the build and of the discarded second review (`autobuild/logs/TVSPS04.*`).

## Problems found and what I changed

1. **`pnpm test:split` fails on `sql-isolation.test.ts` (serious; the gate failed on it).** This frozen contract test opens a fresh connection for each table, role and tenant database. Under split it took 3.7 to 4.1 s a test even with nothing else running (measured here). With other files running beside it, it went past its 5 s in four of six whole `test:split` runs of this step's gates. Two of those failures came with three workers (review 2, run 2).
   - Fix: `vitest.config.ts` has a new `ALONE_FILES` list, and a fourth project `node-alone` takes those files. It has one worker, a fresh module context (as before this step), and the same environment and global setup. Vitest runs a project like this as a group of its own after every other file. The test itself is untouched.
   - Tests: `tools/test/vitest-projects.test.ts` now expects `node-alone` for the listed files, and a new case checks that project's settings.
   - `pnpm test:split` here: exit 0, `Test Files 888 passed | 16 skipped`, 1175.0 s.

2. **A nested vitest run could hang 10 s at exit (serious; the gate's test phase was at risk).** The setup's delete loads the product code, and those connection pools stay open until they idle out. Vitest then waits its 10 s teardown limit before it exits.
   - I reproduced it: `vitest run tools/test/sample.test.ts` took 3.6 s with nothing to delete and 15 s with two tenants deleted ("close timed out after 10000ms").
   - Who is hit: `kpi.test.ts` "runs the real contract suite on the sample test" starts such a run inside a 5 s test, and measures 4.0 to 4.7 s in every gate. Tenants cross the 2 hour cutoff throughout a run, so that nested run would delete some and fail.
   - Fix: `nestedRun()` in `tools/db/global-setup.mjs` is true when `VITEST_WORKER_ID` is in the environment, and then the setup skips the delete and provides 0. The outer run keeps the delete, and `deleteStaleTestTenants` itself is unchanged.
   - Test: a new case in `tools/db/global-setup.test.ts`.
   - Checked: with a deletable tenant in place, a nested run took 3 s and deleted 0. In `test:split` the nested setup printed `deleted 0`.
   - Still open: a short top-level run that deletes still waits 10 s at exit, with exit code 0.

3. **Four workers make whole runs time out (serious).**
   - My first `pnpm verify` with the committed four workers failed in 947.4 s: `request-path.test.ts` "with unsafeDbEnv('superuser') the server entry refuses to start" hit 5,126 ms.
   - The discarded second review saw the same twice in `pnpm verify` and once in the test phase.
   - Fix: `maxWorkers` is back to Vitest's default (CPUs minus one) for every run. `pnpm test:legacy` alone gets `--maxWorkers=100%` (same files, same environment), because with three workers it took 255 s of its 250 s; with four it took 201 s here.
   - Tests: two cases in `vitest-projects.test.ts` pin the worker count and the scripts.
   - Cost: the test phase target of 850 s is not met with three workers on this machine (1097.0 s here). That is TVSPS05's.

4. **A false `docs/DECISIONS.md` line (minor).** The working tree still had a `- TVSPS04 (review):` line left by the discarded second review. It described a tree that did not exist. I removed it and added my own three lines at the end. `docs/ARCHITECTURE.md` (TVSP section) gained a paragraph on `node-alone` and nested runs, and its sentence on workers now says three workers.

I also checked these and found no problem:
- Every node file is in exactly one project, and the count compare loses nothing.
- No shared-project file matches the mock, stub, env, global or spy patterns. A sample of shared files that set `console.log`, `process.exitCode` and similar restore them.
- The isolation and permission suites are isolated.
- The advisory locks cover prune (transaction lock), delete (session lock, `wait: false` in the setup) and template (session lock in `postgres`).
- `lockedSql` with psql `-c` runs as one transaction.
- The template build renames into place and drops only `erp_tpl_*` databases.
- Scratch helpers fall back to migrating when there is no template.
- The guard of `prune-test-tenants.mjs` is unchanged; lever 5 was not done.

Still at the 5 s edge on this machine and not fixed here (single test costs, TVSPS05): tests that start a server entry with tsx (`request-path.test.ts`, `server-admin/test/gate/entry.test.ts`, about 4.5 s alone) and `apps/client/test/page-data-settings.test.tsx`. My second `pnpm verify` (three workers) failed on `entry.test.ts` and `page-data-settings.test.tsx` while the lane of typecheck, lint and check ran beside the tests (1163.1 s).

## Checks run (final tree)

| Check | Result |
| --- | --- |
| `node autobuild/checks/guards.mjs` | ok |
| `node autobuild/checks/loosening.mjs` | ok, flags 0 -> 0 |
| `pnpm exec vitest run tools/test/vitest-projects.test.ts tools/test/verify-no-browser.test.ts tools/test/verify-runner.test.ts tools/db` | 7 files, 124 tests passed |
| `node tools/verify.mjs --only test` | ok in 1097.2 s |
| `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify` | exit 0, additions only |
| Leftover check (prune, delete, setup processes) | none |
| `pnpm test:legacy` | exit 0, 201 s |
| `pnpm test:split` | exit 0, 1175.0 s |
| `pnpm lint` | ok |

Whole `pnpm verify` did not pass: 947.4 s with four workers, and 1163.1 s with three on the timeouts named above.

No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by the step or by this review. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
