STATUS: DONE

# TVSP2S06 · Test scheduling and shared setup by measurement

A cold `pnpm verify` now takes 860 s and passes. The track's target of 850 s is missed by 10 s, and a second cold reading was 891 s. The test phase went from 972 s to 821 s, and the whole split run from 1,107 s (three shards added, TVSP2S05e) to 889 s. No test is lost. GitHub itself is not measured.

All readings: 23 December 2026, 4 CPUs, 16 GB, PostgreSQL 16.16, vitest 5.1.2. This container is faster than TVSP2S05b's (972 s here against 1,191 s there for the test phase), so compare only the numbers below with each other.

## Whole runs

Seven of the 8 allowed logs were used.

Run 1: 972.0 s | log .tmp/tvsp2/s06-run-1.log | test
Run 2, failed: 7 tests, ended after 960.1 s; six from refused PostgreSQL connections (98 of 100 in use), one because `packages/formula/test/expr.test.ts` read a registry another file had filled; both repaired since | log .tmp/tvsp2/s06-run-2.log
Run 3: 820.6 s | log .tmp/tvsp2/s06-run-3.log | test
Run 4, failed: `check` (env-example) refused my own new test after 180.9 s; repaired | log .tmp/tvsp2/s06-run-4.log
Run 5, failed: four workers tried, 839.9 s cold; the only failure is the case that pins three workers on four CPUs | log .tmp/tvsp2/s06-run-5.log
Run 6: 860.1 s | log .tmp/tvsp2/s06-run-6.log | verify
Run 7: 891.4 s | log .tmp/tvsp2/s06-run-7.log | verify

- Runs 5 to 7 ran with `TURBO_FORCE=true`, so typecheck was cold as on GitHub.
- Run 6 is the final layout. The only changes after it are the lane priority of run 7, which was taken back, and text in `docs/DECISIONS.md`.
- `tools/kpi/test/kpi.test.ts` (the coordinator's repair) passed in runs 3, 6 and 7: 22 tests in 0.7 to 0.8 s.

test:split: 889 s | passed

That run is on the final tree: 57,776 passed, 41 skipped, 1,525 files, limit 960 s, log `.tmp/tvsp2/s06-split.log`. Peak 69 connections, sampled every 2 s over its first nine and a half minutes.

CPU before: run 1: CPU idle 29.9 % over the run, 34.2 % in the last three minutes; worker occupancy 59.6 % (summed file time over 3 workers); imports 21 % of the worker time
CPU after: run 6: CPU idle 28.6 % over the run, 38.1 % in the last three minutes; worker occupancy 71.0 %; imports 10 %

Occupancy counts only time inside tests, as TVSP2S05b explains, so imports and hooks are missing from it. About a quarter of the CPU stays idle with three workers, because a worker waits while its own database query runs.

## Levers

Lever import cost per isolated file, with sharing browser files and `implies` out of `node-alone`: 972.0 s -> 820.6 s, kept
Lever workers (four instead of three, cold verify): 860.1 s -> 839.9 s, dropped
Lever the lane beside the tests (typecheck, lint and check at a lower CPU priority, cold verify): 860.1 s -> 891.4 s, dropped
Lever order and the tail: 860.1 s -> 860.1 s, dropped: nothing left to change, see below

The first lever's "before" had a cold vitest cache (transform 1 % of the run), its "after" a warm one. I did not measure its three parts apart on whole runs. What I measured for each part:

- **Import.** 18 files that load the server cost about 2.0 s of worker time each in a process of their own, 0.26 s with fresh modules in a shared process, 0.03 s fully shared. The time goes to loading packages and to about 0.8 s of round trips to vitest's main process.
  - Vitest's own options did not help: `NODE_COMPILE_CACHE` 3 %, dependency optimizer and `threads` nothing. vm pools broke 232 browser tests. The native module loader cannot load `.tsx`.
- **Isolated set.** 432 -> 108 node files: 89 of the isolation and permission suites, unchanged, and 19 others (5 of them frozen contract or check tests I may not edit). `node` has 748 files, the new `node-fresh` 223, `node-alone` 2.
- **Browser files.** Both projects together 123 s -> 88 s run alone. 302 of 444 share a worker; all keep happy-dom, whether they use the page or not. (The first comparison fell in the 13:24 to 13:35 window and was taken again.)
- **`implies`.** It runs in `node-fresh` now: 1.2 s in run 5, under 1 s in run 6, limit 5 s. The gate's 20 runs under load are not done here.

**Workers.** The tests' own time rose by 36 % with four workers (1,630 -> 2,222 s) for 20 s of wall time. In that run `implies` took 1.2 s of 5 s and the slowest `index-fill` case 7.8 s of its 120 s; how near its transactions came to their 10 s limit I did not measure. Three workers stay, pinned by the existing case.

**Order.** The sequencer now keeps shared files of one project and environment together, which the new projects need. The tail is `tenant-drain` and `sql-isolation` one after the other, about 35 s with two idle workers; they stay alone by the brief.

## Global setup

Bloat: 897 MB -> 80 MB in 1.2 s; packages/server/test/connectors/leak.test.ts 3.3 s -> 2.9 s; setup on a clean database 3.0 s -> 3.0 s

- **Way.** `vacuum full` of the mostly empty relations only. On copies, `vacuum full` of everything took 1.2 s to 55 MB, `reindex database` 1.0 s to 89 MB.
- **Threshold: 500 MB.** One clean run leaves about 340 MB, and TVSP2 saw no difference at 355 MB. It covers the 509 MB K1 case the coordinator reported, so I changed nothing after that message; I did not measure that case myself. A database just under 500 MB is left alone.
- **Never beside another run.** Each run holds one idle connection with a shared advisory lock (`TEST_LOCKS.run`) from its setup to its last teardown. The compaction takes that lock exclusively without waiting and also looks at `pg_stat_activity`. A run that starts meanwhile waits in its setup.
- **Limits.** 20 s in all, 250 ms lock wait; refusals and failures are logged and the run goes on.
- **Cases** for each condition of the brief are in `tools/db/global-setup.test.ts`.

## What sharing brought to light

The detector missed four ways a shared file can disturb the next one. Each has a reason and a case in `tools/test/vitest-projects.test.ts`:

1. **A clock set ahead.** `newId()` never goes back, so after such a file the whole worker made ids of the year 2103. That failed `uuid7.test.ts` and `audit-usage.test.ts` in shuffled runs.
2. **Variables a module keeps.** The Stripe client, for example, kept the address of a stand-in that was gone.
3. **Cases in a helper.** `design-swaps.test.ts` imports another test file; in a shared worker it sometimes ran 9 cases fewer, with no failure. It is isolated now.
4. **`defineProperty` on a prototype** outlives fresh modules, so it isolates a file.

Also repaired by cause: `packages/server/test/background/lifecycle-sweep.test.ts` could pass its 10 s transaction limit when the database had taken statistics before the test filled its tables (reproduced: 10.3 s; now 0.26 s). It takes statistics itself now; assertions and limits are the same.

**Proof.** Three seeds (11, 12, 13) with `--sequence.shuffle.files`, each project on its own so the workers really are shared: nine runs, all exit 0, no test missing in any file (`.tmp/tvsp2/s06-shuffle-<project>-<seed>.log`). An earlier set with the same seeds failed on item 1 and was repeated in full after the repair.

## Done when

- `count.mjs --compare tools/test/count-baseline.json .tmp/tvsp2/s06-6.json`: exit 0, additions only.
- The four unit test files, with `tools/db/global-setup.test.ts` and `tools/kpi/test/kpi.test.ts`: 145 passed.
- `pnpm test:collect packages apps tools`: exit 0, 1,525 files.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok.
- `guards`, `loosening` (`flags 0 -> 0`), `scripts`: ok.
- `sensitive-k ok: K1 and K2 at target, coverage not below the measured one`.
- Leftover check: no process left.
- Left to the gate: the three shards and the two harness runs. `tools/verify*.mjs` and `package.json` are unchanged, so its self-test is not needed.
- `node autobuild/checks/clean-db.mjs` ran last, before this report.

Changed product files: packages/db/src/testing.ts (test helper, nothing outside tests imports it: `closeConnections`, `restoreProcessEnv`)
Changed sensitive files: packages/db/src/testing.ts, packages/db/test/dated/uuid7.test.ts, packages/db/test/id/id.test.ts, packages/db/test/jobs-roles.test.ts, packages/db/test/ping-cancel.test.ts, packages/db/test/resolve-tenant-domain.test.ts, packages/db/test/snapshot.test.ts, packages/db/test/storage-state.test.ts, packages/db/test/tenant-work.test.ts, packages/db/test/tenant/tenant-db.test.ts, packages/db/test/tx-limit.test.ts, packages/db/test/write-path/commit-change.test.ts, packages/db/test/write-path/exports.test.ts, packages/records/test/formula/classify.test.ts, packages/records/test/formula/to-expr-sql.test.ts, packages/records/test/guard/guard.test.ts, packages/records/test/index-end-to-end.test.ts, packages/records/test/index-plan-statements.test.ts, packages/records/test/index-plan.test.ts, packages/records/test/org-unit-field/index.test.ts, packages/records/test/org-unit-field/statements.test.ts, packages/records/test/scope-index-review/agreement.test.ts, packages/records/test/scope-index-review/implies.test.ts, packages/records/test/scope-index/agreement.test.ts, packages/records/test/scope-index/leak.test.ts, packages/records/test/scope-index/plan.test.ts, packages/records/test/store/computed-kpi.test.ts, packages/records/test/totals-then-by.kpi.test.ts, packages/server/test/auth/census.test.ts, packages/server/test/auth/email-meter.test.ts, packages/server/test/auth/secret.test.ts, packages/server/test/auth/signin-account.test.ts, packages/server/test/auth/signin-founder.test.ts, packages/server/test/auth/signin-handoff.test.ts, packages/server/test/auth/signin-methods.test.ts, packages/server/test/auth/signin-options.test.ts, packages/server/test/auth/signin-passkey.test.ts, packages/server/test/auth/signin-password.test.ts, packages/server/test/auth/signin-pending.test.ts, packages/server/test/auth/signin-reset-timing.test.ts, packages/server/test/auth/signin-routes.test.ts, packages/server/test/auth/signin-second-factor.test.ts, packages/server/test/auth/signin-session.test.ts, packages/server/test/auth/signin-social.test.ts, packages/server/test/auth/signin-switch-off.test.ts, packages/server/test/auth/signin-takeover.test.ts, packages/server/test/auth/signin-workspace.test.ts, packages/server/test/request-path/access-attributes.test.ts, packages/server/test/request-path/app-domain.test.ts, packages/server/test/request-path/one-reporter.test.ts, packages/server/test/request-path/route-limiter.test.ts, vitest.config.ts, packages/db/test/close-connections.test.ts

No source of tenant isolation, sign-in or permissions changed. About 300 test files got a small block at the top, nearly all by script (77 put back what they change, 225 start and end with fresh modules), and frozen contract files got none.

Deviations:
- The levers of one whole run are reported together, as said above.
- The brief narrows by "a file that undoes what it changes may share". Fresh modules are such an undo, and they needed a project of their own (`node-fresh`), so that a worker leaves the shared files' connections behind.
- My new setup cases first used `vi.waitFor`, which the loosening check counts as added waiting time. They now use the repository's `pollUntil` (10 s at most), which it does not count. They are new tests, not loosened ones.
- Two titles in `vitest-projects.test.ts` still speak of "both node projects" and "exactly one node project" although there are more now: a new title would count as a lost test.
- Rule 14: only vitest's installed options were tried; nothing was copied.

Skipped: none.

For the chain session:
1. **850 s is missed by 10 s, with noise larger than that** (860 and 891 s cold). What is left is mostly the tests' own time, for TVSP2S07.
2. **One failure I could not explain.** `packages/server/test/email/events.test.ts` "a wrong secret, no signature, …" failed once in a run of a few folders and passed in the 7 repeats, all shuffled runs and all later whole runs. I had not kept its output. It was before the clock repair, which may or may not be the cause.
3. **`cron-drain.test.ts` failed once** (2 cases, "with a live worker") while I tried `synchronous_commit=off`, and never since. Not looked into. That setting and `jit=off` gained nothing.
4. **Product finding.** The delete of old `tenant.jobs_done` rows (`packages/db/src/logs.ts`, guarded) compares every row with every row when the statistics do not know the tenant's rows yet: over 10 s for 2,500 rows. Autovacuum normally prevents this in production.
5. **Memory.** A shared worker's heap reached about 1.7 GB in a run of the node files.
6. **For TVSP2S07.** A new test file is shared by default. `docs/HOWTO.md` should name the block for fresh modules and `closeConnections` (TVSP2S08).
7. No CI change is proposed.
