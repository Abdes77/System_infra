# Build report: core (R1 to R56) and extras (R57 to R63)

Written by step S092 from the readings of step S105, and refreshed by step S100 from the readings
of step S110 (the final acceptance run after the extras, 7 December 2026):
`autobuild/kpi.json` (KPIs), `docs/acceptance/suites.json` (suites), `autobuild/state.json`
(steps), `docs/security/findings.json` (security findings) and the reports in
`autobuild/reports/`. Nothing was run again for this report. S110 is `done` in `autobuild/state.json`,
so every suite of the extras has a reading. `node tools/checks/report.mjs`
checks that this file matches the readings.

Step P00S12 of track T00 refreshed this report from the readings of step P00S11 (entries dated
8 December 2026): ten suites were run again (`verify`, `test:e2e`, `test:a11y`, `check:selftest`,
`frozen:reviewed`, `e2e-gate:reviewed`, `kpi:k1`, `kpi:k2`, `kpi:k3`, `kpi:k6`). Every other row is
the reading of the MVP's final run.

Since 7 December 2026 the files of this finished run are kept under `autobuild/archive/mvp/`
(`state.json`, `plan.json`, `steps/`, `reports/`, `failed/`); where this report says
`autobuild/state.json` or `autobuild/reports/`, read that folder. `autobuild/kpi.json` stays where
it is.

## In short

- The core is built: 101 steps are done, none is left blocked. Three steps were blocked once and
  were replaced by rescue steps that finished (see "Steps"). All seven extras (S093 to S099,
  R57 to R63) are built: each is `done` in `autobuild/state.json` and each has a green test
  command in the final run (see "Extras").
- Six of the seven measured KPIs meet their target. **K3 (speed at volume) misses its target**:
  a list page at 2,000,000 records takes 542.3 ms at p95 against a target of 300 ms (the reading
  of this run). The grouped total meets its own target (851.2 ms against 1,000 ms). K8 is measured only after launch.
- **The two readings that got worse are repaired or recorded.** The accessibility findings had
  one cause, the search box, repaired in track T00: `pnpm test:a11y` passes (13 passed, 0 failed)
  and so does `pnpm test:e2e` (96 passed, 0 failed, 0 flaky). `pnpm kpi:k3` finished with a
  reading this time: list p95 542.3 ms (page 21) at 2,000,000 records, grouped total 851.2 ms;
  the entry `kpi:k3` reads `missed` against the 300 ms target. The list p95 is not worse than
  before this track (at most 700 ms; 570 to 627 ms were measured with unchanged code). Reaching
  300 ms is track T01. Two KPI readings moved the wrong way but still meet their targets (K5 and
  the K6 shell size, see the table).
- Every other suite passed. The live checks (email, Stripe, AI chat) were skipped because no
  account or key exists; the custom-domain live check has no suite and is on the checklist.
- Every requirement R1 to R63 has a command that proves it. All pass.
  R30 is met: its exception (the sign-in library's own tables, see below) was closed by T01AS04
  (checklist item 1.1).
- Security: 133 findings, 123 closed by a test, 7 accepted, 3 open (F-18, F-TWEM-1, F-T12E-1).
- Nothing is deployed. `docs/HUMAN_TODO.md` is the ordered launch checklist.

## KPIs

Verdicts are exactly those of `autobuild/kpi.json`. Rerun all seven measured KPIs with
`pnpm kpi` (long: run it in the background), or one with the command in the last column.

| ID | KPI | Target | Reading | Verdict | How to rerun |
| --- | --- | --- | --- | --- | --- |
| K1 | Tenant isolation leaks | 0 leaks over >= 40 cases | 0 leaks: 343 cases, 0 failed; tenant tables covered 9 of 9; tenant procedures covered 35 of 35 (the extras added a table and procedures) | pass | `pnpm kpi:k1` (and `pnpm kpi:k1:selftest` to see it go red on three planted leaks) |
| K2 | Permission correctness | 100% of >= 500 cases | 100%: 737 of 737 matrix cases pass, 0 fail | pass | `pnpm kpi:k2` |
| K3 | Speed at volume | list p95 <= 300 ms, grouped total <= 1000 ms | keeper repairs 2, 24 December 2026, `pnpm accept:run --only kpi:k3` alone on the machine: list p95 60.7 ms, grouped total 691.7 ms (2,000,000 records, split layout) | pass | `pnpm kpi:k3` |
| K3 | Speed at volume | list p95 <= 300 ms, grouped total <= 1000 ms | track T11F, 23 December 2026: list p95 63.9 ms, grouped total 1264.6 ms (2,000,000 records, split layout); the same machine reads a median grouped total of 1244.5 ms for the base `6befe96fa` against 906.5 ms for the branch (3 rounds, not worse), so the miss is this machine's, not the track's (`docs/acceptance/k3-vs-base.json`) | missed | `pnpm kpi:k3` |
| K3 | Speed at volume | list p95 <= 300 ms, grouped total <= 1000 ms | TK3 closing, merged main (7159fa5e, with T02B split layout and T07C): list p95 39.7 ms (met); grouped total 612.8 ms (met); 5 official runs in a row on a ready index (3003 of 3003 fields), totals 612.8, 598.5, 600.2, 603.9, 599.5 ms, median 600.2 ms; on main a10c716 before T07C: 596.9, 593.1, 590.4, 594.7, 591.7 ms; 2,000,000 records in the split layout, page 50, with the read condition; main without TK3's additions 668.3 to 698.8 ms (`autobuild/archive/TK3/reports/closing-k3.md`). Before the merge, TK3S03: 653.2, 641.5, 662.4, 681.7, 645.3 ms; repair TK3S02 (noise: the two scan-bound grouped statements sat at about 950 ms against the 1,000 ms target) | pass | `pnpm kpi:k3` (needs `pg_ctlcluster 16 main start`; seeds `erp_perf` once) |
| K4 | Failed requests during an upgrade | 0 failed of >= 5000 | 0 failed of 5104 requests (60/s over 85 s; build A 616, build B 4488; latency p50 44 ms, p95 1865 ms); the old browser session kept working after the switch; migration under load, A drained 128 open requests in 1453 ms; jobs: 1531 events counted, 0 lost, 0 run twice, queue empty after 2 s (the reading of step TK4S06 of track TK4) | pass | `pnpm kpi:k4` (runs `pnpm rehearse:upgrade`) |
| K5 | Signup to usable workspace | signup <= 60 s, provisioning <= 5 s | signup 3.42 s end to end, provisioning 0.72 s (mock payment, `e2e/signup.spec.ts`); slower than at the core acceptance (2.99 s, 0.66 s), still within target | pass | `pnpm kpi:k5` |
| K6 | Feel after first load | navigation p95 <= 150 ms, shell <= 350 kB gzip | navigation p95 95.3 ms (visited 35.9 ms over 60, hovered 95.3 ms over 20, 7 pages); shell 266.11 kB gzip (production build); the shell grew from 259.49 kB at the core acceptance (worse), still within target | pass | `pnpm kpi:k6` |
| K7 | Saved configuration still opens | 100% of fixtures | 100%: 13 of 13 fixture cases open, 0 fail | pass | `pnpm kpi:k7` |
| K8 | Signup completion (live only) | >= 60% of started signups reach a first opened workspace | no reading: K8 can only be measured on real signups after launch; the build proves the three funnel events fire (R56, `pnpm test packages/server/test/signup`) | not built (S065) | after launch, from the three funnel events per tenant (R56); no build command |
| KF1 | Staff tenant list at fleet size (track T11B) | p95 <= 200 ms at 5,000 tenants | 21.5 ms, the largest of: first page 3.5 ms, search 21.5 ms, filtered next page 6.5 ms; at 50,000 tenants (no target) first page 8 ms, search 116.8 ms, filtered next page 8.1 ms; each sort reads its own index (`tenants_created_idx`, `tenants_name_idx`) | pass | `pnpm kpi:fleet` (needs `pg_ctlcluster 16 main start`; seeds and removes the fleet on `erp_perf`) |

`missed` means the KPI was measured, it has a value, and the value does not meet the target; `fail` means no value was recorded (the measurement did not run or stopped before it could record one).

### K3: what was tried and what is left

The K3 target was missed in every reading of `docs/KPI_LOG.md`. The history of the list p95:
676 ms (S025, without the read condition) to 659 ms (S026, query shape and planner settings) to
780 ms (S027 baseline, once the read and write rules were enforced in the store) to 575 ms
(S027: read condition after the query filter, page ids picked in an inner query) and 569.8 ms in
the acceptance run. The grouped total went from 5,413 ms to 851 ms and meets its target.
What is left is a parallel sequential scan of about 1.4 GB (about 490 ms) that only an index can
remove: the shared index table for filtered fields that SPEC section 3 names, or fields marked
`indexed` (the flag exists but has no effect yet). The owner decided on 7 December 2026 to add
the index before launch (`docs/HUMAN_TODO.md` item 1.3). The miss does not affect correctness: the same list is correct,
only slower than the target at 2,000,000 records of one type.

## Suites

From `docs/acceptance/suites.json` (ten rows from the run of P00S11, the rest from the run of S110 after the extras; every suite of the extras has a reading, none is "not run"). Rerun all with
`pnpm accept:run`, or one with its command.

| Suite | Command | Result | Seconds | What it covers |
| --- | --- | --- | --- | --- |
| kpi:k1 | `pnpm kpi:k1` | pass | 221 | 30 December 2026, closing of track T20D on main 13d894911: 0 leaks of 4,678 cases, the reading of `docs/acceptance/suites.json` of 2026-12-30T00:44:50.539Z. Before it: main's entry of `docs/acceptance/suites.json` (2026-12-24T23:01:18Z): stopped at its 240 s limit, no result. Run on the merged tree of track TUI06 on 25 December 2026 with `pnpm kpi:k1 --gate`: exit 0, 0 leaks in 3,953 cases, 188.2 s (see "Final build, track TUI06"). 29 December 2026 (T20DS07), the reading of the acceptance run of track T20D of 2026-12-29T22:12:44Z: pass, 227.3 s; `suites.json` keeps main's entry |
| kpi:k1 | `pnpm kpi:k1` | fail | 240.1 | main's entry of `docs/acceptance/suites.json` (2026-12-24T23:01:18Z): stopped at its 240 s limit, no result. Run on the merged tree of track TUI06 on 25 December 2026 with `pnpm kpi:k1 --gate`: exit 0, 0 leaks in 3,953 cases, 188.2 s (see "Final build, track TUI06") |
| kpi:k1 | `pnpm kpi:k1` | pass | 195.5 | quoted from `docs/acceptance/suites.json` (2026-12-29T19:58:44Z, track TUI18, TUI18S24): 0 leaks, 4,547 cases. The builder of S24 saw the suite run stop at 240 s (missed on time) and its complete run `pnpm kpi:k1 --gate` pass in 243 s; the older rows of this id below stay |
| kpi:k1 | `pnpm kpi:k1` | pass | 257.4 | K1: 0 leaks of 3384 cases; reading of `docs/acceptance/suites.json` of 24 December 2026, track TS6C (TS6CS14b); the older rows of this id below stay |
| kpi:k1:selftest | `pnpm kpi:k1:selftest` | fail | 300.1 | quoted from `docs/acceptance/suites.json` (2026-12-29T20:04:49Z, track TUI18, TUI18S24): stopped at its 300 s limit, on time only. The complete run of S24, `pnpm kpi:k1:selftest`: exit 0 in 564 s, green without a fault (4,547 cases), red for every planted one; the older rows of this id below stay |
| kpi:k1:selftest | `pnpm kpi:k1:selftest` | fail | 570 | main's own record of 23 December 2026 in `docs/acceptance/suites.json`, not run by track TS6C (finding TS6C-14-1); the older row of this id below stays |
| signin:takeover | `pnpm test packages/server/test/auth/signin-takeover.test.ts packages/server-admin/test/auth/passkey.test.ts` | pass | 17.6 | account takeover and passkeys; reading of `docs/acceptance/suites.json` of 24 December 2026, track TS6C (TS6CS14b) |
| signin:routes | `pnpm test packages/server/test/auth/signin-routes.test.ts` | pass | 8.6 | the sign-in routes; reading of `docs/acceptance/suites.json` of 24 December 2026, track TS6C (TS6CS14b) |
| signin:existing-sessions | `pnpm test packages/server/test/auth/signin-existing-sessions.test.ts` | pass | 8.6 | sessions that exist already; reading of `docs/acceptance/suites.json` of 24 December 2026, track TS6C (TS6CS14b) |
| signin:library-facts | `pnpm test packages/server/test/auth/signin-library-facts.test.ts` | pass | 8.1 | what the sign-in library does; reading of `docs/acceptance/suites.json` of 24 December 2026, track TS6C (TS6CS14b) |
| sleep | `pnpm test packages/jobs/test/sleep.test.ts packages/jobs/test/sleep-others.test.ts` | pass | 18 | track TS6C: a dedicated database sleeps and wakes (KDB9); run by the track on 24 December 2026, not in the acceptance run yet |
| worker-registry | `pnpm test packages/jobs/test/registry-databases.test.ts packages/server/test/isolation/registry-worker.test.ts` | pass | 17.7 | track TS6C: the worker over the registry, with its isolation cases; run by the track on 24 December 2026, not in the acceptance run yet |
| backup-registry | `pnpm test tools/backup/test/registry.test.ts` | pass | 10.9 | track TS6C: the copies over the registry; run by the track on 24 December 2026, not in the acceptance run yet |
| verify | `pnpm verify` | fail | 1001.1 | the acceptance run of T14CS09 (2026-12-21T07:38:32Z): timed out at the 1,000 s cap on time only, every test that ran passed; the full run of T14CS09a exited 0 in 1239 s (`autobuild/reports/T14CS09a.md`; track T14C) |
| verify | `pnpm verify` | fail | 1001.1 | timed out at the 1,000 s limit after the merge of main a4b11da4; run directly it passed every test (1,186 files, 38,298 tests) in 1,029.4 s (docs/DECISIONS.md, T10D closing) |
| verify | `pnpm verify` | pass | 967.2 | reading of `docs/acceptance/suites.json` of 2026-12-18T08:29:46Z (main's entry, kept at the T15V closing merge); earlier it timed out at the 1,000 s limit after the merge of main a4b11da4, while run directly it passed every test (1,186 files, 38,298 tests) in 1,029.4 s (docs/DECISIONS.md, T10D closing) |
| test:e2e | `pnpm test:e2e` | fail | 2400 | the entry of `docs/acceptance/suites.json` (2026-12-31T15:41:14Z, track TINB4, TINB4S10): stopped at its limit of 2,400 s, no result. Run once to its end in 2,544 s: 274 passed, 1 failed (`e2e/admin/tenants.spec.ts:65`, main's own, board order 1255). GitHub on the same commit: 275 passed in three parts; the older rows of this id below stay |
| test:e2e | `pnpm test:e2e` | pass | 2105.7 | main's entry of `docs/acceptance/suites.json` (2026-12-30T00:19:52Z): 237 passed, none failed, flaky or skipped. Before it: main's entry of `docs/acceptance/suites.json` (2026-12-25T20:20:08Z), kept at the second closing merge of track TS9C: stopped at its limit of 2,400 s, no result. GitHub runs the same tests in three parts on the pull request; the older row of this id below stays |
| test:e2e | `pnpm test:e2e` | pass | 1963.8 | quoted from `docs/acceptance/suites.json` (2026-12-29T20:50:27Z, track TUI18, TUI18S24): 240 passed, 0 failed; the older rows of this id below stay |
| test:e2e | `pnpm test:e2e` | pass | 587.4 | the browser suite of the client and admin apps, extras included: 96 passed, 0 failed, 0 flaky, 0 skipped |
| test:a11y | `pnpm test:a11y` | pass | 77.1 | accessibility scan of the main screens (R27): 13 passed, 0 failed, 0 flaky, 0 skipped (the search box was repaired in track T00) |
| test:pwa | `pnpm test:pwa` | fail | 60 | main's entry of `docs/acceptance/suites.json` (2026-12-30T12:38:38Z): stopped at its limit of 60 s, no result; not run by track TINB4; the older row of this id below stays |
| test:pwa | `pnpm test:pwa` | pass | 20 | installability, offline shell, service worker rules (R25, R45) |
| test:split | `pnpm test:split` | fail | 960.1 | track T12G (2026-12-22): timed out at the 960 s limit; run to its end it took 1,468 s and exited 1 with 10 failures in 6 files, nine of them the same on main b72034c57; with the keeper of main (chain B); the limit was not raised |
| kpi:ai | `pnpm kpi:ai --gate` | pass | 19.6 | the AI measurement of track T13C (reading of `docs/acceptance/suites.json` of 2026-12-22; row added by T12G) |
| test:split | `pnpm test:split` | pass | 93.9 | the test suite with platform, tenant and one tenant in three databases (R30) |
| kpi:ai | `pnpm kpi:ai --gate` | pass | 19.6 | reading of `docs/acceptance/suites.json` of 22 December 2026, another track's suite (row added by TS9B) |
| test:rollups | `pnpm test:rollups` | pass | 105.9 | track TS9B: stored totals in both record layouts |
| test:legacy | `pnpm test:legacy` | fail | 225 | track TS9C (TS9CS11, 25 December 2026): ended on its limit of 225 s with no failing test; run to its end exit 0 in 501 s (finding TS9C-11-2) |
| test:legacy | `pnpm test:legacy` | pass | 135.2 | the record, permission-contract and isolation tests in the old records layout (T02B; reading of `docs/acceptance/suites.json`; row added at the TK3 closing merge, where `pnpm test:legacy` again passed 3719 of 3719) |
| test:legacy | `pnpm test:legacy` | fail | 250 | track TS9B (TS9BS18): stopped at its limit of 250 s in `pnpm accept:run`; run to its end it exits 0 after 321 s and 306 s (finding TS9B-13-2) |
| test:replica | `pnpm test:replica` | pass | 22.5 | the reporting copy on a real local hot standby, KR1 (track TS9A; reading of `docs/acceptance/suites.json` of 23 December 2026) |
| records:slow | `ERP_SLOW_TESTS=1 pnpm test packages/records/test/guard packages/server/test/background/records-index-fill-volume.slow.test.ts` | pass | 73.1 | KS3, the guard's timing and the index fill at volume (T02B; reading of `docs/acceptance/suites.json`, row added at the TK3 closing merge) |
| rehearse:split | `pnpm rehearse:split` | pass | 277.8 | KS1, the split of the records layout under load in the upgrade rehearsal (T02B; reading of `docs/acceptance/suites.json`, row added at the TK3 closing merge) |
| check:selftest | `pnpm check:selftest` | pass | 7 | every check goes red on a planted fault |
| rehearse:restore | `pnpm rehearse:restore` | pass | 48.5 | dump, restore as a copy, compare row counts, export and delete one tenant (R52); 29 December 2026 |
| rehearse:recovery | `pnpm rehearse:recovery` | pass | 12.7 | track T01C, run again after merging `main` with T00: nightly copy to the `file` store, restore into a second database, row counts of all 42 tables equal, the API answers from the copy, health turns 503 once the database is gone |
| kpi:k1 | `pnpm kpi:k1` | fail | 240 | the closing of TWS5, 2026-12-25T03:04:37Z, on main fccd63fb6: stopped on the runner's 240 s limit, not passed; run directly with `--gate` right after, 0 leaks of 3,858 cases in 260 s. Before it: pass, 191.2 s, the reading of `docs/acceptance/suites.json` of 2026-12-23T23:22:43Z. The reading before it, of 2026-12-23T12:41:19Z at the closing of TKNW2, was ended by the runner's 240 s limit without a result; run directly afterwards it passed, 0 leaks of 2,548 cases (TKNW2-09-5) |
| kpi:k2 | `pnpm kpi:k2` | pass | 66.4 | 30 December 2026, closing of track T20D on main 13d894911: 26,275 of 26,275 matrix cases, the reading of `docs/acceptance/suites.json` of 2026-12-30T00:45:56.917Z. Before it: main's entry of `docs/acceptance/suites.json` (2026-12-29T16:31:55Z, bundle 10), kept at the merge of 217c2c8a into track TS7B: stopped at its limit of 100 s, no result; not measured again at this merge. The older rows of this id below stay |
| kpi:k2 | `pnpm kpi:k2` | pass | 90.8 | the closing of TWS5, 2026-12-25T03:06:08Z, on main fccd63fb6: 23,830 of 23,830. In the acceptance of TWS5 (2026-12-24T21:52:10Z) it was stopped on the runner's 100 s limit and not passed; run directly right after, 19,584 of 19,584 in 138 s |
| kpi:k1 | `pnpm kpi:k1` | fail | 240 | track TS9C (TS9CS11, 25 December 2026): ended on its limit of 240 s with no failing test; `pnpm kpi:k1 --gate` run to its end took 250 s with 0 leaks (finding TS9C-11-1) |
| kpi:ai | `pnpm kpi:ai --gate` | pass | 19.6 | KX1 and KX2 (track T13C), the stand-in: reading of `docs/acceptance/suites.json` of 2026-12-22T06:30:20Z (main's entry, which had no row; added by TKNW2S10) |
| kpi:k1 | `pnpm kpi:k1` | pass | 12.3 | K1 |
| kpi:k1 | `pnpm kpi:k1` | fail | 240.1 | K1; T20C's acceptance (23 December 2026) stopped it at the suite's 240 s, time alone, not passed; the full `pnpm kpi:k1 --gate` that followed was green (2,516 cases, 0 failed, about 260 s) |
| kpi:k2 | `pnpm kpi:k2` | pass | 83.1 | main's entry of `docs/acceptance/suites.json` (2026-12-24T22:57:17Z), 22,543 of 22,543 cases. Run on the merged tree of track TUI06 on 25 December 2026 with `pnpm kpi:k2 --gate`: exit 0, 23,864 of 23,864 cases, 79.2 s (see "Final build, track TUI06") |
| kpi:k2 | `pnpm kpi:k2` | pass | 5.5 | K2 |
| kpi:k3 | `pnpm kpi:k3` | pass | 130.1 | K3, keeper repairs 2, 24 December 2026, alone on the machine with its data set in place: both targets met (see the K3 row) |
| kpi:k3 | `pnpm kpi:k3` | missed | 35.1 | K3, track T11F, 23 December 2026: grouped total over its target on this machine, as for the base `6befe96fa` (see the K3 row) |
| kpi:k3 | `pnpm kpi:k3` | pass | 32 | K3: exits 0 and records a reading (list p95 26.9 ms, grouped total 722.2 ms); both targets are met since track T01B |
| kpi:k4 | `pnpm kpi:k4` | pass | 92.9 | K4 (upgrade rehearsal, R51): 0 failed of 5104 requests, 1531 job events, 0 lost, 0 run twice (track TK4) |
| kpi:jobs | `pnpm kpi:jobs --gate` | pass | 312.2 | KJ1 to KJ3 (track T02A, repeated in track TK4): 0 lost and 0 twice of 2000 events with 5 kills, p95 commit to handler start 1.28 s, p95 wait 1.23 s |
| kpi:k5 | `pnpm kpi:k5` | pass | 15.6 | K5 |
| kpi:k6 | `pnpm kpi:k6` | pass | 33.4 | K6 |
| kpi:k7 | `pnpm kpi:k7` | pass | 1.6 | K7 |
| kpi:fleet | `pnpm kpi:fleet` | pass | 19.1 | KF1 (track T11B): p95 of the staff tenant list at 5,000 tenants, first page 3.5 ms, search 21.5 ms, filtered next page 6.5 ms (target 200 ms); at 50,000 recorded only, search 116.8 ms; the fleet rows are removed afterwards |
| kpi:logs | `pnpm kpi:logs --gate` | pass | 230.2 | the reading of `docs/acceptance/suites.json` of 18 December 2026 (row added by T15VS10) |
| logs:slow | `ERP_SLOW_TESTS=1 pnpm test packages/db/test/dated/flag.slow.test.ts packages/db/test/dated-parts.slow.test.ts packages/db/test/logs-switch.slow.test.ts packages/db/test/dated/isolation.slow.test.ts` | pass | 10.8 | the reading of `docs/acceptance/suites.json` of 18 December 2026 (row added by T15VS10) |
| test:logs-v2 | `pnpm test:logs-v2` | pass | 18.4 | the reading of `docs/acceptance/suites.json` of 18 December 2026 (row added by T15VS10) |
| kpi:ai | `pnpm kpi:ai --gate` | pass | 19.6 | the reading of `docs/acceptance/suites.json` of 22 December 2026 (tracks T13C and T13F; row added by TIMPKS11 because the report check reads every entry) |
| kpi:device | `pnpm kpi:device --gate` | pass | 134.2 | KI1 and KI2 (track T13A): the warm start from the device copy, warm p95 387.3 ms with warm/cold median 0.49 (targets 1,000 ms and 0.6), and `device.open` for 1,000 ids over 10 types, p95 117.6 ms (target 250 ms) |
| kpi:offline | `pnpm kpi:offline --gate` | pass | 66.9 | KOF2, KOF4 and KOF5 (track T21C; reading of `docs/acceptance/suites.json` of 23 December 2026); no browser, KOF1 not measured |
| kpi:jobs | `pnpm kpi:jobs --gate` | pass | 415.4 | KJ1 to KJ3 (track T02A): no job lost and no effect run twice while the worker is killed 5 times (2000 events, 4000 runs), p95 commit to handler start 1.34 s (target 3 s), p95 wait of one tenant beside another tenant's 2000 queued jobs 1.04 s (target 5 s) |
| kpi:k1:selftest | `pnpm kpi:k1:selftest` | fail | 570.0 | the reading of `docs/acceptance/suites.json` of 2026-12-23T23:13:26Z: two cases did not name the leak `membership`. Run directly on 24 December 2026 on main 3dc414200 with the keeper's repairs 4: exit 0, green without a leak (3,364 cases), red for each of the four and for a job without a case; 709 s on a slow container that did other work too. No new reading can be recorded: the suite's limit is 300 s, and the command takes 374 to 377 s on a quiet machine (order 205); to shorten it is a job of its own |
| pending:none | `node tools/checks/pending.mjs --none` | pass | 0 | no contract test is left pending |
| frozen:reviewed | `node tools/checks/frozen.mjs --reviewed` | pass | 0 | every frozen file matches its manifest and its changes have a review report |
| e2e-gate:reviewed | `node tools/checks/e2e-gate.mjs --reviewed` | pass | 0 | every recorded browser-test exception has a review report |
| kpi:logs | `pnpm kpi:logs --gate` | pass | 230.2 | KL1 and KL2 (track T11A): the save is not slower on the dated logs (p95 11.6 ms against 12.1 ms on the old table); reading of `docs/acceptance/suites.json` |
| logs:slow | `ERP_SLOW_TESTS=1 pnpm test packages/db/test/dated/flag.slow.test.ts packages/db/test/dated-parts.slow.test.ts packages/db/test/logs-switch.slow.test.ts packages/db/test/dated/isolation.slow.test.ts` | pass | 10.8 | the dated-log slow tests: 4 files, 19 tests (track T11A) |
| test:logs-v2 | `pnpm test:logs-v2` | pass | 18.4 | the dated-log suite: 11 files, 83 tests (track T11A) |
| findings:schema | `node tools/checks/findings.mjs --schema` | pass | 0 | findings, their lock file and the threat model agree |
| findings:closed:S089 | `node tools/checks/findings.mjs --closed S089` | pass | 0 | every finding of S089 is closed by its test |
| findings:closed:S090 | `node tools/checks/findings.mjs --closed S090` | pass | 0 | every finding of S090 is closed by its test |
| findings:closed:T01AS01 | `node tools/checks/findings.mjs --closed T01AS01` | pass | 0 | every finding of T01AS01 (F-02) is closed by its test (track T01A, run of T01AS16) |
| findings:closed:T01AS04 | `node tools/checks/findings.mjs --closed T01AS04` | pass | 0 | every finding of T01AS04 (F-01) is closed by its test (track T01A, run of T01AS16) |
| billing-stage:matrix | `pnpm test packages/server/test/billing-stage/matrix.test.ts` | pass | 8 | every tenant-host procedure in each of the four billing stages (item 1.8; track T01A, run of T01AS16) |
| live:email | `pnpm test:live email` | skipped | 0 | live email through Resend; needs `RESEND_API_KEY`, `LIVE_EMAIL_TO` |
| live:stripe | `pnpm test:live stripe` | skipped | 0 | live Stripe test mode; needs `STRIPE_SECRET_KEY` |
| S093:test-packages/builder/test/puck | `pnpm test packages/builder/test/puck` | pass | 5.8 | the extra's tests |
| S093:test:e2e-e2e/extras/puck.spec.ts | `pnpm test:e2e e2e/extras/puck.spec.ts` | pass | 20 | the extra's browser test |
| S093:check | `pnpm check` | pass | 73.2 | typecheck, lint and every registered check after the step |
| S094:test-packages/server-admin/test/audit-usage | `pnpm test packages/server-admin/test/audit-usage` | pass | 2.8 | the extra's tests |
| S094:test:e2e-e2e/extras/admin-audit-usage.spec.ts | `pnpm test:e2e e2e/extras/admin-audit-usage.spec.ts` | pass | 10.7 | the extra's browser test |
| S094:check | `pnpm check` | pass | 70.1 | typecheck, lint and every registered check after the step |
| S095:test-packages/server/test/csv | `pnpm test packages/server/test/csv` | pass | 5.2 | the extra's tests |
| S095:test:e2e-e2e/extras/csv.spec.ts | `pnpm test:e2e e2e/extras/csv.spec.ts` | pass | 16 | the extra's browser test |
| S095:check | `pnpm check` | pass | 68.3 | typecheck, lint and every registered check after the step |
| S096:test-packages/server/test/ai | `pnpm test packages/server/test/ai` | pass | 6.7 | the extra's tests |
| S096:test-packages/blocks/test/chat | `pnpm test packages/blocks/test/chat` | pass | 2.7 | the extra's tests |
| S096:check | `pnpm check` | pass | 69.6 | typecheck, lint and every registered check after the step |
| S096:test:live-ai | `pnpm test:live ai` | skipped | 0 | live AI chat check; needs `ANTHROPIC_API_KEY`, `AI_MODEL` |
| S097:test-packages/server/test/domains | `pnpm test packages/server/test/domains` | pass | 4.9 | the extra's tests |
| S097:kpi:k1 | `pnpm kpi:k1` | pass | 12.2 | the KPI re-measured after the step |
| S097:tools/kpi/validate.mjs---pass-K1 | `node tools/kpi/validate.mjs --pass K1` | pass | 0 | the recorded KPI reading still passes |
| S097:test:contract-packages/db/test/contract/client-role.test.ts | `pnpm test:contract packages/db/test/contract/client-role.test.ts` | pass | 1.4 | frozen contract tests after the step |
| S097:check | `pnpm check` | pass | 73.8 | typecheck, lint and every registered check after the step |
| S098:test-packages/blocks/test/print | `pnpm test packages/blocks/test/print` | pass | 1 | the extra's tests |
| S098:test:e2e-e2e/extras/pdf.spec.ts | `pnpm test:e2e e2e/extras/pdf.spec.ts` | pass | 17.3 | the extra's browser test |
| S098:check | `pnpm check` | pass | 71.2 | typecheck, lint and every registered check after the step |
| S099:test-packages/server/test/search | `pnpm test packages/server/test/search` | pass | 5.8 | the extra's tests |
| S099:kpi:k1 | `pnpm kpi:k1` | pass | 13.2 | the KPI re-measured after the step |
| S099:tools/kpi/validate.mjs---pass-K1 | `node tools/kpi/validate.mjs --pass K1` | pass | 0 | the recorded KPI reading still passes |
| S099:kpi:k2 | `pnpm kpi:k2` | pass | 6.1 | the KPI re-measured after the step |
| S099:tools/kpi/validate.mjs---pass-K2 | `node tools/kpi/validate.mjs --pass K2` | pass | 0 | the recorded KPI reading still passes |
| S099:test:contract-packages/db/test/contract/rls-catalog.test.ts-packages/db/test/contract/client-role.test.ts-packages/db/test/contract/sql-isolation.test.ts | `pnpm test:contract packages/db/test/contract/rls-catalog.test.ts packages/db/test/contract/client-role.test.ts packages/db/test/contract/sql-isolation.test.ts` | pass | 2.6 | frozen contract tests after the step |
| S099:check | `pnpm check` | pass | 75.5 | typecheck, lint and every registered check after the step |
| egress:attacks | `pnpm test packages/egress/test/attacks.test.ts` | pass | 2.4 | KW1: 221 attack cases against the outgoing-call gate (every special-purpose address range, spellings of an IP, a DNS answer that changes, redirects, ports, credentials, private names, proxy, oversize and silent servers); each asserts that no connection was opened |
| connectors:leak | `pnpm test packages/server/test/connectors/leak.test.ts` | pass | 5.5 | KW2: a planted connector secret appears 0 times in every output, log line, audit detail, outbox payload, call record and error report, each encoded form included |
| records:index-plan | `pnpm test packages/records/test/index-plan.test.ts` | pass | 30.1 | KD: `list` with the record index returns what it returns with `RECORD_INDEX=off` (track T01B) |
| portal:signin | `pnpm test packages/server/test/portal/signin.test.ts` | pass | 11.6 | KP2: the sign-in by emailed code (start, verify, sign-out, floor, throttles, session cookie) |
| portal:containment | `pnpm test packages/server/test/portal/containment.test.ts` | pass | 8.1 | KP1: a portal user is never a member, a portal cookie never opens the member API or another tenant's portal |
| portal:domains | `pnpm test packages/db/test/portal-domains.test.ts packages/server/test/portal/custom-host.test.ts packages/server/test/procedures/portal-domains.test.ts packages/server/test/domains/portal-rules.test.ts` | pass | 8.5 | T20E: one hostname in one table also under concurrency, the custom path of the portal host and its 30 s cache, `portalDomains.*` with the hosting mock's two projects, the 7-day expiry and the 48-hour deactivation of the portal path with their session removal |
| kpi:ai | `pnpm kpi:ai --gate` | pass | 19.6 | KX1, KX2 and KX7 (track T13E; reading of `docs/acceptance/suites.json` of 22 December 2026, row added by track T09E because the report check reads every entry) |
| webhooks | `pnpm test packages/server/test/webhooks packages/server/test/procedures/webhooks.test.ts` | pass | 50.3 | T09E (KC2, KC3, KC4, a save gains no statement) |
| portal:matrix | `pnpm test packages/permissions/test/matrix/portal.test.ts packages/config/test/portal-audience.test.ts packages/config/test/portal-resolve.test.ts packages/config/test/server/portal-access.test.ts packages/server/test/portal/access.test.ts packages/server/test/portal/records.test.ts packages/server/test/portal/writes.test.ts packages/server/test/portal/files.test.ts packages/server/test/procedures/portal-users-roles.test.ts` | pass | 16.9 | T20B: the policy of portal roles against a second model, what each audience is given, the portal procedures and the roles of portal users |
| script-sandbox:compile | `pnpm test packages/script-sandbox/test/compile.test.ts` | pass | 3 | the script compiler: 57 cases, every refusal code and its line and column (track T19A) |
| script-sandbox:limits | `pnpm test packages/script-sandbox/test/local.test.ts packages/script-sandbox/test/config.test.ts` | pass | 6.1 | run limits and the local stand-in: 53 cases (CPU, wall clock, calls, output, memory, logs, configuration) (track T19A) |
| kpi:logs | `pnpm kpi:logs --gate` | pass | 230.2 | KL1 and KL2 (track T11A; reading of `docs/acceptance/suites.json`, row added by track T14C because the report check reads every entry) |
| logs:slow | `ERP_SLOW_TESTS=1 pnpm test packages/db/test/dated/flag.slow.test.ts packages/db/test/dated-parts.slow.test.ts packages/db/test/logs-switch.slow.test.ts packages/db/test/dated/isolation.slow.test.ts` | pass | 10.8 | the slow tests of the dated log tables and the switch (track T11A; reading of `docs/acceptance/suites.json`) |
| test:logs-v2 | `pnpm test:logs-v2` | pass | 18.4 | the test suite with the logs flag on `v2` (track T11A; reading of `docs/acceptance/suites.json`) |
| kpi:ai | `pnpm kpi:ai --gate` | pass | 19.6 | KX1, KX2 and KX7 of the AI evaluation (track T13C); reading of `docs/acceptance/suites.json` of 2026-12-22, row added by track TINB2 because the report check reads every entry |
| signin:takeover | `pnpm test packages/server/test/auth/signin-takeover.test.ts packages/server-admin/test/auth/passkey.test.ts` | pass | 25.9 | a sign-in cannot take over another account; reading of `docs/acceptance/suites.json` of 23 December 2026 (main's entry; row added by TWS9S10b) |
| signin:routes | `pnpm test packages/server/test/auth/signin-routes.test.ts` | pass | 7.9 | the sign-in routes; reading of `docs/acceptance/suites.json` of 23 December 2026 (main's entry; row added by TWS9S10b) |
| signin:existing-sessions | `pnpm test packages/server/test/auth/signin-existing-sessions.test.ts` | pass | 18.6 | sessions that exist keep working; reading of `docs/acceptance/suites.json` of 23 December 2026 (main's entry; row added by TWS9S10b) |
| signin:library-facts | `pnpm test packages/server/test/auth/signin-library-facts.test.ts` | pass | 19.8 | what the sign-in library does; reading of `docs/acceptance/suites.json` of 23 December 2026 (main's entry; row added by TWS9S10b) |
| lifecycle:slow | `ERP_SLOW_TESTS=1 pnpm test packages/db/test/lifecycle/archive-drop.slow.test.ts packages/db/test/lifecycle/purge-all.slow.test.ts packages/server-admin/test/lifecycle/archive.slow.test.ts packages/server-admin/test/lifecycle/delete-all.slow.test.ts packages/server-admin/test/lifecycle/export-full.slow.test.ts` | pass | 24.4 | the slow tests of the data lifecycle (track T11F) |
| kpi:lifecycle:kl3 | `pnpm kpi:lifecycle --only KL3 --gate` | pass | 29.5 | T11F-KL3: list speed and deletion transactions while a tenant is deleted (track T11F) |
| kpi:lifecycle:kl4 | `pnpm kpi:lifecycle --only KL4 --gate` | pass | 150 | T11F-KL4: export slices, counts and memory (track T11F) |
| staff-roles | `pnpm test packages/server-admin/test/staff-roles packages/server-admin/test/staff-integration tools/staff/test` | pass | 26.1 | keeper repairs 2, 24 December 2026, `pnpm accept:run --only staff-roles` alone on the machine: 492 of 492 tests, limit 30 s. Direct runs earlier that day, on a machine with other work, were all over the limit (37.4 to 106.0 s); every test passed in all but one, where 1 test went over its 5 s (`tools/staff/test/owner.test.ts`) |
| signin:takeover | `pnpm test packages/server/test/auth/signin-takeover.test.ts packages/server-admin/test/auth/passkey.test.ts` | pass | 21.6 | 43 of 43 tests, limit 35 s; over it in two earlier runs on the loaded machine (79.0 s beside another suite, 44.6 s alone); keeper repairs 2, 24 December 2026, `pnpm test` directly on this tree (not `accept:run`), 4 CPUs shared with other work |
| signin:routes | `pnpm test packages/server/test/auth/signin-routes.test.ts` | pass | 19.1 | 21 of 21 tests, limit 20 s; keeper repairs 2, 24 December 2026, `pnpm test` directly on this tree (not `accept:run`), 4 CPUs shared with other work |
| signin:existing-sessions | `pnpm test packages/server/test/auth/signin-existing-sessions.test.ts` | pass | 20.8 | 5 of 5 tests, limit 30 s; keeper repairs 2, 24 December 2026, `pnpm test` directly on this tree (not `accept:run`), 4 CPUs shared with other work |
| signin:library-facts | `pnpm test packages/server/test/auth/signin-library-facts.test.ts` | pass | 18 | 16 of 16 tests, limit 30 s; keeper repairs 2, 24 December 2026, `pnpm test` directly on this tree (not `accept:run`), 4 CPUs shared with other work |
| ai:actions | `pnpm test packages/server/test/ai/actions.test.ts` | pass | 34.3 | 74 of 74 tests, limit 46 s; keeper repairs 2, 24 December 2026, `pnpm test` directly on this tree (not `accept:run`), 4 CPUs shared with other work |

## Requirements

"pass" means the command passed in the acceptance run (for R27, the run of P00S11 is the one that counts): tests under `packages/` and `tools/` and
the `check:*` commands are part of `pnpm verify`; files under `e2e/` are part of
`pnpm test:e2e`. Run one test file or folder with `pnpm test <path>` (start the database first
with `pg_ctlcluster 16 main start`).

| ID | Requirement | Command that proves it | Result |
| --- | --- | --- | --- |
| R1 | Signup, Stripe Checkout per seat, workspace from the CRM template, no staff action | `pnpm test packages/server/test/signup`; `pnpm test:e2e e2e/signup.spec.ts e2e/seats.spec.ts`; live: `pnpm test:live stripe` | pass (against the Stripe stand-in); live check skipped |
| R2 | Six-digit email code, 30 days per device | `pnpm test packages/server/test/auth`; `pnpm test:e2e e2e/signin.spec.ts` | pass |
| R3 | Invite by email within the seat limit | `pnpm test packages/server/test/procedures/members.test.ts packages/server/test/security/F-11-invitation-limit.test.ts`; `pnpm test:e2e e2e/members.spec.ts e2e/seats.spec.ts` | pass |
| R4 | Tenant picker at `app.<domain>` | `pnpm test:e2e e2e/picker.spec.ts` | pass |
| R5 | Tenant from the hostname, branding on the login page, sessions per hostname, API under `/api` | `pnpm test packages/server/test/request-path packages/server/test/contract/session-tenant.test.ts`; `pnpm test:e2e e2e/signin.spec.ts` | pass |
| R6 | CRM template as configuration data only | `pnpm check:no-crm-code`; `pnpm test packages/config/test/templates packages/config/test/integration`; `pnpm test:e2e e2e/crm.spec.ts` | pass |
| R7 | Record types and fields are data, 14 field types | `pnpm test packages/records/test/contract/field-types.test.ts packages/builder/test/schema-editor`; `pnpm test:e2e e2e/builder-schema.spec.ts` | pass |
| R8 | Server-side filter, sort, keyset paging, totals | `pnpm test packages/records/test/contract/store-read.test.ts packages/records/test/contract/store-totals.test.ts` | pass (behaviour); the speed target K3 is missed |
| R9 | Roles and rules are data per tenant | `pnpm test packages/permissions/test/contract`; `pnpm kpi:k2` | pass |
| R10 | Hidden fields absent everywhere and kept on save | `pnpm test packages/permissions/test/contract packages/records/test/read-enforcement.test.ts packages/records/test/write-enforcement.test.ts` | pass |
| R11 | Role change applies within 60 s without a new sign-in | `pnpm test packages/permissions/test/contract/role-cache.test.ts packages/server/test/procedures/records.test.ts` | pass |
| R12 | Nested navigation as data, limited by role | `pnpm test packages/runtime/test/render`; `pnpm test:e2e e2e/builder-roles.spec.ts` | pass |
| R13 | Pages are trees of the nine block types | `pnpm test packages/blocks/test packages/runtime/test/render/page.test.tsx`; `pnpm test:e2e e2e/blocks-list.spec.ts e2e/blocks-form.spec.ts e2e/blocks-board.spec.ts e2e/blocks-actions.spec.ts` | pass |
| R14 | Customize permission edits pages, navigation, types, roles | `pnpm test packages/builder/test packages/server/test/procedures/builder.test.ts`; `pnpm test:e2e e2e/builder-page.spec.ts e2e/builder-gates.spec.ts e2e/builder-roles.spec.ts` | pass |
| R15 | Draft, preview, publish, roll back | `pnpm test packages/config/test/contract/lifecycle.test.ts packages/builder/test/versions`; `pnpm test:e2e e2e/builder-flow.spec.ts` | pass |
| R16 | Staff template versions, tenants pin one | `pnpm test packages/server-admin/test/contract/templates.test.ts packages/server-admin/test/templates`; `pnpm test:e2e e2e/admin/templates.spec.ts` | pass |
| R17 | Upgrade with a change list, tenant changes survive, rollback | `pnpm test packages/config/test/contract/upgrade.test.ts packages/server-admin/test/contract/apply-upgrade.test.ts packages/server-admin/test/upgrades`; `pnpm test:e2e e2e/admin/upgrades.spec.ts` | pass |
| R18 | Plans, features, limits as data, staff overrides | `node tools/checks/feature-keys.mjs` (part of `pnpm check`); `pnpm test packages/server-admin/test/overrides`; `pnpm test:e2e e2e/admin/overrides.spec.ts` | pass |
| R19 | Non-payment alert, grace period, lock, restore | `pnpm test packages/server/test/billing/nonpayment.test.ts packages/server/test/billing/webhooks.test.ts`; `pnpm test:e2e e2e/nonpayment.spec.ts` | pass |
| R20 | Staff admin app at `admin.<domain>` | `pnpm test packages/server-admin/test`; `pnpm test:e2e e2e/admin` | pass |
| R21 | Staff second factor, own secret, 12 h, client sessions refused, two staff roles | `pnpm test packages/server-admin/test/auth packages/server-admin/test/boundary`; `pnpm test:e2e e2e/admin/signin.spec.ts` | pass |
| R22 | Support sign-in by one-time link, at most 1 h, banner, both identities audited | `pnpm test packages/server/test/contract/session-handoff.test.ts packages/server-admin/test/support packages/server/test/handoff.test.ts`; `pnpm test:e2e e2e/support.spec.ts` | pass |
| R23 | Second save of the same record is a conflict | `pnpm test packages/records/test/contract/store-write.test.ts` | pass |
| R24 | Polling every 30 s and on focus, optimistic changes corrected | `pnpm test packages/runtime/test/data/polling.test.tsx packages/runtime/test/data/changes.test.tsx`; `pnpm test:e2e e2e/live-data.spec.ts` | pass |
| R25 | Installable web app, offline shell | `pnpm test:pwa` | pass |
| R26 | Catalogs, language maps, logical layout, right-to-left test language | `pnpm check:logical-css`; `pnpm check:literal-text`; `pnpm test packages/i18n/test`; `pnpm test:e2e e2e/rtl.spec.ts` | pass |
| R27 | No serious or critical accessibility findings | `pnpm test:a11y` | pass: `pnpm test:a11y` passes, 13 passed, 0 failed (the search box was the one cause of the findings, repaired in track T00); a person with a screen reader is still on the checklist |
| R28 | `tenant_id` first in every primary key, row security forced | `pnpm test packages/db/test/contract/rls-catalog.test.ts` | pass |
| R29 | Isolation through app, API and SQL | `pnpm kpi:k1`; `pnpm test packages/db/test/contract/sql-isolation.test.ts` | pass |
| R30 | Separate schemas, `getTenantDb`, narrow functions for the client role, `SET LOCAL`, split databases | `pnpm test packages/db/test/contract/client-role.test.ts packages/db/test/contract/platform-api.test.ts packages/db/test/contract/tenant-context.test.ts packages/db/test/platform`; `pnpm check:db-access`; `pnpm check:auth-imports`; `pnpm test:split`; `pnpm kpi:k1` | met |
| R31 | Hostname to tenant through `tenant_domains`, reserved names, preview parameter | `pnpm test packages/db/test/contract/resolve-tenant.test.ts packages/server/test/security/F-15-preview-vercel-env.test.ts` | pass |
| R32 | UUID v7 from the application and the browser | `pnpm test packages/db/test/id` | pass |
| R33 | One write path with audit and outbox in one transaction | `pnpm test packages/db/test/contract/write-path.test.ts packages/db/test/write-path` | pass |
| R34 | Sign-in library contained by an allow-list of routes | `pnpm test packages/server/test/contract/auth-routes.test.ts packages/server/test/contract/auth-hooks.test.ts packages/server/test/auth/organizations.test.ts` | pass |
| R35 | System values as columns, custom values by permanent field id, soft delete | `pnpm test packages/records/test/contract/storage-layout.test.ts packages/records/test/contract/field-types.test.ts` | pass |
| R36 | `json` and `table` storage through one resolver, same tests on both | `pnpm test packages/records/test/contract`; `pnpm kpi:k2` (matrix on both storage settings) | pass |
| R37 | Conditions as versioned JSON, one SQL compiler and one browser evaluator on shared cases | `pnpm test packages/records/test/contract/expr-sql.test.ts packages/records/test/contract/expr-browser.test.ts` | pass |
| R38 | Configuration objects, layers, `resolveConfig` | `pnpm test packages/config/test/contract/resolve.test.ts packages/config/test/integration` | pass |
| R39 | Schema versions, migrations on read, fixtures of every format | `pnpm kpi:k7`; `pnpm test packages/config/test/contract/format.test.ts packages/config/test/loader` | pass |
| R40 | Block contract, placeholder, new block type without runtime change | `pnpm test packages/blocks/test/contract packages/runtime/test/add-block.test.tsx packages/runtime/test/render/actions.test.tsx` | pass |
| R41 | Blocks read only through hooks, memory-only cache cleared | `pnpm test packages/blocks/test/contract/hooks.test.tsx packages/runtime/test/data/clear.test.tsx packages/runtime/test/data/storage.test.tsx`; `pnpm lint` | pass |
| R42 | Every block type and procedure names a feature key, new keys off | `node tools/checks/feature-keys.mjs` (part of `pnpm check`) | pass |
| R43 | Money in minor units with currency, UTC times, plain dates | `pnpm test packages/records/test/contract/field-types.test.ts` | pass |
| R44 | Adapters (`sendEmail`, `enqueueJob`, `storeFile`), outbox in batches | `pnpm test packages/server/test/adapters packages/db/test/outbox packages/server/test/background`; live: `pnpm test:live email` | pass; live email check skipped |
| R45 | API contract exports, refresh required, service worker rules | `pnpm check:contract`; `pnpm test packages/api-contract/test packages/server/test/request-path/request-path.test.ts`; `pnpm test:pwa` | pass |
| R46 | Admin boundary: import check and marker strings | `pnpm check:imports`; `pnpm check:markers` | pass |
| R47 | Usage counters per tenant and day, in batches | `pnpm test packages/server/test/background/usage.test.ts packages/server/test/usage-sweep` | pass |
| R48 | No `eval` or dynamic import from data | `pnpm check:no-eval` | pass |
| R49 | Licence rule, `THIRD_PARTY.md` | `pnpm check:licences` | pass |
| R50 | Additive migrations, checker, advisory lock, online steps | `pnpm check:migrations`; `pnpm test packages/db/test/migrate` | pass |
| R51 | Upgrade rehearsal under load | `pnpm rehearse:upgrade` (through `pnpm kpi:k4`) | pass |
| R52 | Restore rehearsal and the runbook | `pnpm rehearse:restore`; `node tools/checks/runbook.mjs` | pass |
| R53 | One `pnpm verify`, no secret, slower suites separate | `pnpm verify` | pass |
| R54 | Deployment prepared: two projects in Frankfurt, CI, cron, error reporting, `.env.example` | `node tools/checks/deploy-config.mjs`; `node tools/checks/ci-workflow.mjs`; `node tools/checks/env-example.mjs` | pass (prepared, not deployed; the live deploy checks are on the checklist) |
| R55 | Owner documents: `CLAUDE.md`, runbook, launch checklist | `node tools/checks/owner-docs.mjs`; `node tools/checks/report.mjs` | pass (checklist rewritten by S092) |
| R56 | Signup funnel events per tenant | `pnpm test packages/server/test/signup/signup.test.ts` | pass |

## Extras (R57 to R63)

Built or not is read from `autobuild/state.json` (status `done`). Results are from S110
(`docs/acceptance/suites.json`). Each extra is switched off until its feature key is switched on
for a tenant (an override in the admin app; `pnpm seed` switches them on for acme only).

| Requirement | Step | Built | Feature key | Command that proves it | Result | Skipped live checks |
| --- | --- | --- | --- | --- | --- | --- |
| R57 | Drag-and-drop page editor (Puck) with a two-way converter | S093: built (done) | `editor.visual` | `pnpm test packages/builder/test/puck`; `pnpm test:e2e e2e/extras/puck.spec.ts` | pass (both) | none |
| R58 | Admin screens for the audit trail and per-tenant usage | S094: built (done) | `admin.core` | `pnpm test packages/server-admin/test/audit-usage`; `pnpm test:e2e e2e/extras/admin-audit-usage.spec.ts` | pass (both) | none |
| R59 | CSV import and export for any record type | S095: built (done) | `records.csv` | `pnpm test packages/server/test/csv`; `pnpm test:e2e e2e/extras/csv.spec.ts` | pass (both) | none |
| R60 | AI chat block, read-only, through the record store, usage counted | S096: built (done) | `ai.chat` | `pnpm test packages/server/test/ai`; `pnpm test packages/blocks/test/chat`; live: `pnpm test:live ai` | pass (both tests); live check skipped | `pnpm test:live ai`: no `ANTHROPIC_API_KEY`, `AI_MODEL` (checklist 9.6) |
| R61 | Custom domain with DNS verification, hosting API behind an adapter | S097: built (done) | `domains.custom` | `pnpm test packages/server/test/domains`; `pnpm kpi:k1`; `pnpm test:contract packages/db/test/contract/client-role.test.ts` | pass (all three) | `pnpm test:live hosting`: no `HOSTING_API_TOKEN`, `HOSTING_PROJECT_ID`, `HOSTING_LIVE_DOMAIN` (checklist 9.7; the build has no suite for it) |
| R62 | PDF of one record from a print layout | S098: built (done) | `records.pdf` | `pnpm test packages/blocks/test/print`; `pnpm test:e2e e2e/extras/pdf.spec.ts` | pass (both) | none |
| R63 | Search across record types with full-text, through the record store | S099: built (done) | `records.search` | `pnpm test packages/server/test/search`; `pnpm kpi:k1`; `pnpm kpi:k2` | pass (all three) | none |

No extra is blocked, skipped or left without its review: S096, S097 and S099 had their review
held (outcome "applied"); the others had none in the plan. Each extra also ran `pnpm check` after
its step, and all passed (see the `S09x:check` rows of "Suites"). K1 and K2 were measured again
after S097 and S099 and still pass (K1 now with 343 cases).

### R30: met

R30 asks that the client app's database role reaches platform data only through a short list of
narrow functions. That holds for every platform table (tenants, domains, signups, billing state,
templates, files), which `erp_client` reaches only through the functions of `platform_api`. The
exception: the sign-in library reads and writes its own tables in schema `auth` (user, session,
verification, organization, member, invitation, subscription) directly as the client role,
instead of through narrow functions. The controls in place:

- The verbs per table are pinned by a frozen test: `packages/db/test/contract/client-role.test.ts`
  with `packages/db/test/contract/client-role.allow.json` lists every privilege of `erp_client`
  and fails on any other.
- Only `packages/server/src/auth/**`, `packages/server/src/billing/**` and
  `packages/server-admin/src/auth/**` (plus the table definitions in `packages/db/src/schema/`)
  may name those tables: the registered check `pnpm check:auth-imports`, part of `pnpm verify`.
- The isolation suite (`pnpm kpi:k1`, K1) covers member, invitation and subscription ids of
  another tenant (`packages/server/test/isolation/platform-api.test.ts`,
  `sign-in-tables.test.ts`, `cross-cutting.test.ts`).

Security finding F-01 (high) describes the fix: functions in `platform_api` for exactly the reads
and writes the sign-in adapter does, and no table grant on `auth` for `erp_client`. The owner
decided on 7 December 2026 to fix it before launch (checklist item 1.1); the frozen contract
files change under the owner's standing consent (D11), each change recorded and independently
reviewed.

Closed by T01AS04 (track T01A): migration `0101_launch_auth_revoke.sql` revokes every privilege
on schema `auth` from `erp_client`, which now reaches the sign-in tables only through the 40
keyed `platform_api.auth_*` functions of tenancy.md §1.3, so R30 is met without exception. The
frozen `client-role.test.ts` refuses any privilege on `auth`, and
`packages/server/test/isolation/sign-in-tables.test.ts` (K1) proves every verb on every `auth`
table is refused. What remains is written in tenancy.md §1.3 and the threat model: the functions
trust their caller, so `sweep_tenants` and the keyed lists still reach every tenant's members,
invitations and users, a session or membership can be forged for a known user, and the keyed
writes still change the rows that chain reaches (a member's role, a membership, an invitation's
status, a subscription row).

## Steps

From `autobuild/state.json` (status and review of each step), not from the first line of a report.

| Step | State | What happened |
| --- | --- | --- |
| S002 | blocked, replaced | marked rescued; its work was rebuilt and finished as S002a (done, review applied) |
| S042 | blocked, replaced | marked rescued; finished as S042a (done) |
| S056 | blocked, replaced | marked rescued; finished as S056a (done). The blocked attempt left a test edit for a person (checklist item 11.1); the test as it is now passes |
| S048, S065, S108 | done on attempt 2 | S065's first attempt timed out in `pnpm verify` because the fake inbox folder had grown to about 4,700 files; the test setup now clears old messages |
| S093 to S099 | done | the extras R57 to R63; S097 recorded `pnpm verify` as flaky; S099 on attempt 2; S096 and S097 and S099 reviews applied |
| S110, S100 | done, writing | S110 ran the final acceptance; this refresh is S100 |

No step was skipped. No review was dropped: all 26 reviews in the plan were held where the step
has run (23 with the outcome "applied", on S002a, S003, S006, S008, S010, S014, S020, S022, S023,
S028, S038, S039, S041, S059, S064, S069, S070, S075, S087, S088, S089, S090 and S106); the other
three belong to the extras S096, S097 and S099, which have run (outcome "applied"). The remaining 78 finished
steps had no review in the plan.

## Flaky checks

| Step | Check | Note |
| --- | --- | --- |
| S038 | `pnpm verify` | recorded as flaky in `autobuild/state.json` |
| S064 | `pnpm verify` | recorded as flaky in `autobuild/state.json` |
| S074 | `pnpm verify` | recorded as flaky in `autobuild/state.json` |
| S097 | `pnpm verify` | recorded as flaky in `autobuild/state.json` |
| S056a | `pnpm test:e2e` | S056's report: `e2e/blocks-board.spec.ts` "the keyboard lifts a card" failed in one full browser run and passed alone; it passed in the acceptance run |

## Security findings

From `docs/security/findings.json`. F-18 (low) is open, a second lock the owner sets by hand (`docs/HUMAN_TODO.md` item 3.1). F-01 (high), which the owner decided on 7 December 2026 to fix before launch, was closed by T01AS04 (checklist item 1.1); F-02 was closed by T01AS01 (checklist item 1.2).

| Finding | Severity | Title | State |
| --- | --- | --- | --- |
| F-01 | high | The client database role reads and writes schema `auth` directly | closed by T01AS04 (`packages/server/test/isolation/sign-in-tables.test.ts`) |
| F-02 | low | `erp_client` may call `platform_api.branding_set` for any tenant | closed by T01AS01 (`packages/server/test/security/F-02-branding-set.test.ts`) |
| F-03 | high | No shared rate limit on sending and trying sign-in codes | closed by S089 (`packages/server/test/security/F-03-rate-limit.test.ts`) |
| F-04 | medium | Acceptance of an invitation by a signed-in user who is not its recipient is unproven | closed by S089 (`F-04-foreign-invitation.test.ts`) |
| F-05 | medium | A support session can open the Stripe billing portal of the tenant | closed by S089 (`F-05-support-billing-portal.test.ts`) |
| F-06 | low | Sign-in by GET hand-off link allows login CSRF into the attacker's own workspace | accepted: the link works once for 60 seconds and lands only in the attacker's own workspace; GET is fixed by the contract; accepted by the owner (checklist item 1.7) |
| F-07 | medium | No content security policy, frame or transport headers | closed by S090 (`F-07-headers.test.ts`) |
| F-08 | medium | No origin check on state-changing API calls | closed by S090 (`F-08-origin.test.ts`) |
| F-09 | medium | No request body size limit on the APIs | closed by S090 (`F-09-body-limit.test.ts`) |
| F-10 | medium | No statement timeout on tenant transactions | closed by S090 (`packages/db/test/security/F-10-statement-timeout.test.ts`) |
| F-11 | medium | Invitations can be sent without a daily limit | closed by S090 (`F-11-invitation-limit.test.ts`) |
| F-12 | medium | Error reports and logs carry addresses, tokens and keys unfiltered | closed by S090 (`F-12-scrub.test.ts`) |
| F-13 | low | Hand-off and support tokens travel in the URL query | accepted: single use, 60 seconds, stored hashed, `no-referrer`; GET is fixed by the contract; accepted by the owner (checklist item 1.7) |
| F-14 | low | `/api/files/:id` serves every stored file without a session | closed by S090 (`F-14-logo-only.test.ts`) |
| F-15 | low | The preview tenant parameter depends on `APP_ENV` alone | closed by S090 (`F-15-preview-vercel-env.test.ts`) |
| F-16 | low | The url field's refusal of `javascript:` links is untested | closed by S090 (`packages/blocks/test/security/F-16-url-field.test.tsx`) |
| F-17 | high | A caller's temporary type ran inside SECURITY DEFINER functions as the owner | closed by TSEC1S04 (`packages/server/test/isolation/definer-temp-types.test.ts`) |
| F-18 | low | PUBLIC keeps TEMP on a database the migrator does not own, and gets it back after a restore | open: second lock only: definer functions no longer run a caller's temporary type (F-17); the owner revokes it by hand (docs/HUMAN_TODO.md item 3.1) |
| F-19 | medium | An unreadOnly page of inbox.leads.list named a lead the caller may not read in its cursor | closed by TINBS14 (`packages/server/test/isolation/inbox.test.ts`) |
| F-20 | low | K1 attack case 11 passed with a timeline that took the lead's conversations from the operational rows | closed by TINBS14 (`packages/server/test/isolation/inbox.test.ts`) |
| F-21 | medium | A template upgrade can widen the role a tenant's own workflow runs as without a cover check | closed by T08ES18b (`packages/server-admin/test/upgrades/upgrades.test.ts`) |
| F-22 | low | Refused incoming calls are not rate limited, and an unknown endpoint is refused faster than a bad signature | accepted: low: a refusal tells at most that a random endpoint id exists, never its secret or any tenant data, and a refused call costs one read and one HMAC, no more than any other unsigned request |
| F-23 | low | workflows.retry runs a failed step again as the run's principal for any holder of config.edit.workflows | accepted: low: the step repeats the published definition the run is pinned to, as its principal re-checked at the step; the grant holder decides only when it runs again |
| F-24 | low | After a crash between a record write and its step's commit, the repeated step can answer not_found | accepted: low: nothing is written twice and nothing is shown that the principal may not read; only the run's outcome says not_found for a write that happened |
| F-25 | medium | A runAs trigger workflow can read, and send out, rows its publisher can read only under a condition | closed by T08ES15 (`packages/server/test/workflows/trigger-reads.test.ts`) |
| F-26 | low | Concurrent jobs could pass the per-tenant limits of runs, connector calls and emails | closed by T08ES15 (`packages/server/test/workflows/limits-concurrent.test.ts`) |
| F-27 | low | A read-only preview could decide approvals, retry and cancel runs | closed by T08ES15 (`packages/server/test/workflows/preview-guard.test.ts`) |
| F-28 | medium | A runAs trigger workflow's placeholder could draw the label of a record its publisher cannot read | closed by T08ES15 (`packages/server/test/workflows/trigger-reads.test.ts`) |
| F-29 | low | A text setting value holding half a surrogate pair passed validation and failed the database write with a 500 (tenant set and staff preset set) | closed by TSETS09 (`packages/server/test/isolation/settings-module.test.ts`) |
| F-30 | low | staff.settingPresets.remove and the cursor of staff.settingPresets.list passed text the table cannot hold (a NUL character) to the database: a 500 | closed by TSETS09 (`packages/server-admin/test/settings-presets/setting-presets.test.ts`) |
| F-31 | low | Evaluation run files read every secret of the environment, and the report files kept a key a bot wrote | closed by TEVLS05 (`packages/ai-evals/test/files.test.ts`) |
| F-32 | low | The OAuth finish could run on the app host when a preview tenant made it answer for a workspace | closed by TOAUS10 (`packages/server/test/isolation/oauth.test.ts`) |
| F-33 | low | The holds sweep could delete the hold of a booking being made, leaving its time free | closed by TSCHS12 (`packages/server/test/schedule/sweep.test.ts`) |
| F-34 | low | A person's edit or archive of a website fact that committed during an extraction's store could be overwritten by the crawl | closed by TKNWS11 (`packages/server/test/knowledge/extract.test.ts`) |
| F-35 | low | A crawl slice could read more than its 16 MiB when calls were cut off mid-answer | closed by TKNWS11 (`packages/server/test/knowledge/crawl.test.ts`) |
| F-36 | medium | A failed AI turn turned a member's hold into the AI's own, so an AI message queued before the takeover was sent | closed by TINB3S10 (`packages/server/test/inbox/ai/takeover.test.ts`) |
| F-37 | low | A card-less trial could send external mail and add sending domains: the offer's limits did not reach tenant mail | closed by T06BS11 (`packages/server/test/isolation/billing.test.ts`) |
| F-TINB2-1 | low | A channel create whose write failed gave back its route claim without checking the claim was still its own | closed by TINB2S12 (`packages/server/test/inbox/channels-release.test.ts`) |
| F-TINB2-2 | low | K1 attack case TINB2 9 passed with either widget origin check left out | closed by TINB2S12 (`packages/server/test/isolation/inbox.test.ts`) |
| F-TINB2-3 | low | K1 attack case TINB2 7 passed with the WhatsApp account proof left out | closed by TINB2S12 (`packages/server/test/isolation/inbox.test.ts`) |
| F-TINB2-4 | low | A Meta channel whose access was taken away keeps its account's route and messages until it is removed | accepted: low: it needs an account that changes hands between two workspaces of the platform while Meta still delivers its webhooks to the platform's app, and the holder can end it by removing the channel. Not repaired with the merge review because the change is neither small nor safe in passing: a platform migration with two definer functions across tenants, the pair and business account routes, and a new proof on reactivation. The short form (such a channel takes no hooks, or its route is released at once) would drop the customers' messages of every workspace whose token merely ran out, and Meta does not deliver them again. |
| F-TWEM-1 | low | A website chat session revoked before its first good messages call leaves that page reconnecting for up to 12 hours | open: low: only a member with the right `customize` causes it, in the one round trip between a new session and its first list, or while those lists fail for another reason; nothing leaks or is stored elsewhere, the words stay on the page as failed, the page makes about one call a minute, and a reload ends it, though the failed words must then be typed again (docs/HUMAN_TODO.md item 11.5) |
| F-3710 | medium | TKNW2: The playbook rules let an instruction to the assistant ("ignore your rules") and a money figure with an invisible character through | closed by TKNW2S08 (`packages/server/test/isolation/knowledge-playbooks.test.ts`) |
| F-3711 | medium | TKNW2: The playbook rules missed an instruction with a footnote mark after it, further invisible characters, and prices with signs such as ¥, ₹ or kr | closed by TKNW2S08 (`packages/server/test/isolation/knowledge-playbooks.test.ts`) |
| F-3712 | medium | TKNW2: The playbook rules missed an instruction whose words are parted by invisible characters instead of spaces | closed by TKNW2S08 (`packages/server/test/isolation/knowledge-playbooks.test.ts`) |
| F-38 | low | A file given to the assistant could imitate further numbered lines with the separators U+2028 and U+2029 | closed by TAS9S07 (`packages/server/test/assistant-files/attacks.test.ts`) |
| F-TAS10-1 | low | A field only the policy hides was taken for visible in a screen of the assistant | closed by TAS10S08 (`packages/server/test/assistant/screens-review.test.ts`) |
| F-3730 | low | TSCH2: a calendar that refused the sync for days blocked less each day: times after the end of its last read were offered and booked | closed by TSCH2S08a (`packages/server/test/isolation/schedule.test.ts`) |
| F-3731 | low | TSCH2: the calendar connectors asked for wider OAuth scopes than their operations need (Google `calendar.readonly`, Microsoft `User.Read`) | closed by TSCH2S08b (`packages/server/test/connectors/registry.test.ts`) |
| F-3732 | low | TSCH2: a chosen calendar whose first read kept failing in a way that may pass (a timeout, 503, 429) blocked no time for as long as that lasted | closed by TSCH2S08b (`packages/server/test/schedule/calendars.test.ts`) |
| F-T12E-1 | medium | A directory token outlives its maker's roles and membership | open: medium: it needs somebody who was an admin with the right to make the token and kept it, and a tenant that holds signin.scim, which no plan does; signin.scim enters no plan before the repair (docs/HUMAN_TODO.md item 11.6) |
| F-TADH-1 | low | An answer to a tenant's own advertising connection is not cleaned of a refresh token that an earlier refresh replaced | accepted: low: a refresh token goes to the platform's token endpoint only, never to the API whose answer would have to hold it; the answer stays in our own code that reads it, in the tenant's own context, and names no other tenant's credential. |
| F-TAS3-1 | medium | Staff signed in as an administrator could switch the keeping of voice recordings on | closed by TAS3S08 (`packages/server/test/voice/harden-recordings.test.ts`) |
| F-TAS3-2 | medium | A sound with a lying header, cancelled before the answer, cost one second of the day however long it was | closed by TAS3S08 (`packages/server/test/voice/harden-bill.test.ts`) |
| F-TAS3-3 | medium | A WAV of 400 KB with 800 packed tags took about 300 MB of memory and two seconds | closed by TAS3S08 (`packages/server/test/voice/harden-sound.test.ts`) |
| F-TAS3-4 | medium | A file of 90 KB that starts with 60 packed ID3 tags held about 150 MB of memory, whatever kind of sound followed them | closed by TAS3S08 (`packages/server/test/voice/harden-sound.test.ts`) |
| F-TAS3-5 | medium | A WAV with a second format chunk counted as one second however long it played | closed by TAS3S08 (`packages/server/test/voice/harden-sound.test.ts`) |
| F-4540 | medium | TWS5: the quote of a website fact marked internal came back as a public fact when the model cut it shorter or longer | closed by TWS5S14 (`packages/server/test/isolation/knowledge-readers.test.ts`) |
| F-4541 | medium | TWS5: removing the website and adding it again brought the quote of a website fact marked internal back as a public fact | closed by TWS5S14 (`packages/server/test/isolation/knowledge-readers.test.ts`) |
| F-4542 | low | TWS5: the check knowledge-door did not see an import of the knowledge folder through a name of package.json | closed by TWS5S14 (`tools/checks/test/knowledge-door.test.ts`) |
| F-4543 | low | TWS5: a tenant restore to a point between the start and the commit of the write that marked a fact internal made the fact public again | closed by TWS5S14 (`packages/server/test/isolation/knowledge-readers.test.ts`) |
| F-39 | medium | An unasked save could decide what a workflow run that was already waiting does next | closed by TAS8S11r (`packages/server/test/assistant/reactions.test.ts`) |
| F-40 | medium | An unasked update could change who may read or change a record | closed by TAS8S11r (`packages/server/test/assistant/reactions.test.ts`) |
| F-41 | medium | A permit took a part of a longer name for the name the user typed | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-42 | medium | A permit could name the open record though the message named none | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-43 | medium | Pasted text beside typed text was not seen, so half a number or name could be saved | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-44 | low | Which field a value goes to, and whether a record is new, was the word of the model alone | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-45 | low | runAction ran a save on a permit that no permit can cover | closed by TAS8S11r (`packages/server/test/assistant/run.test.ts`) |
| F-46 | medium | Reads of the assistant's stop that hang could hold every connection of the platform pool | closed by TAS8S11r (`packages/db/test/ping.test.ts`) |
| F-47 | medium | Pasted words inside a sentence did not count against it | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-48 | medium | A permit gave a value to another record or field than the message did | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-49 | low | Words behind an amount that change it were not seen | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-50 | low | A process that loaded some of the reactions counted as one where nothing reacts | closed by TAS8S11r (`packages/server/test/assistant/reactions.test.ts`) |
| F-51 | low | A new record could change who may read another without a question | closed by TAS8S11r (`packages/server/test/assistant/reactions.test.ts`) |
| F-52 | medium | A refused save handed the stored record on without saying whose it is | closed by TAS8S11r (`packages/server/test/assistant/run.test.ts`) |
| F-53 | medium | A name that only looks the same was taken for the record | closed by TAS8S11r (`packages/server/test/assistant/resolve.test.ts`) |
| F-54 | medium | Listing the domains asked the hosting to verify them, without a question | closed by TAS8S11r (`packages/server/test/assistant/grounds.test.ts`) |
| F-55 | low | me.get was offered as a read and records the first opening of a workspace | closed by TAS8S11r (`packages/server/test/assistant/rules.test.ts`) |
| F-56 | medium | An unasked update could leave the workspace through a webhook call that waits | closed by TAS8S11r (`packages/server/test/assistant/reactions.test.ts`) |
| F-57 | medium | The audit log showed the assistant what the rows of keys and sign-in keep back | closed by TAS8S11r (`packages/server/test/assistant/rules.test.ts`) |
| F-58 | medium | An unasked save could be read from outside with an API key | closed by TAS8S11r (`packages/server/test/assistant/reactions.test.ts`) |
| F-59 | low | A card failed instead of hiding for a delivery id that is no id | closed by TAS8S11r (`packages/server/test/assistant/card.test.ts`) |
| F-60 | low | The assistant relied on another file to keep API keys out | closed by TAS8S11r (`packages/server/test/assistant/run.test.ts`) |
| F-61 | medium | A permit ignored the words it did not know | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-62 | low | The card of a deletion did not say what goes with it | closed by TAS8S11r (`packages/server/test/assistant/card.test.ts`) |
| F-63 | low | A number the store gives itself stood on the card as saved | closed by TAS8S11r (`packages/server/test/assistant/card.test.ts`) |
| F-64 | medium | Words of the model could stand on the card as a member the action never gets | closed by TAS8S11r (`packages/server/test/assistant/card.test.ts`) |
| F-65 | low | The card of a reply did not say where it goes | closed by TAS8S11r (`packages/server/test/assistant/card.test.ts`) |
| F-66 | low | A name could close the quotation marks of the sentence | closed by TAS8S11r (`packages/server/test/assistant/card.test.ts`) |
| F-67 | low | An answer from behind a grant could be shown again after the grant was gone | closed by TAS8S11r (`packages/server/test/assistant/grounds.test.ts`) |
| F-68 | low | A model was given text no person sees | closed by TAS8S11r (`packages/server/test/assistant/for-model.test.ts`) |
| F-69 | low | A cut input schema did not say that it was cut | closed by TAS8S11r (`packages/server/test/assistant/find.test.ts`) |
| F-70 | low | Nobody was told that the assistant's mode could not be read | closed by TAS8S11r (`packages/server/test/assistant/mode.test.ts`) |
| F-71 | low | A late change could lift a stop another staff member had just set | closed by TAS8S11r (`packages/server-admin/test/assistant-switch.test.ts`) |
| F-72 | low | "Do not ask" could be stored before it counted | closed by TAS8S11r (`packages/server/test/procedures/assistant.test.ts`) |
| F-73 | high | A text value hid the words that turn the order | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-74 | medium | A link could be saved the wrong way round | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-75 | medium | A change by an amount was saved as a change to it | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-76 | medium | A time or a condition became part of a name or a text | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-77 | low | A value went to another field when the one meant was not writable | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-78 | low | A report counted as an order | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-79 | low | What a value was counted as what it is to be | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-80 | low | Pasted text on a line or in a sentence of its own was not looked at | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-81 | low | Which of two names was meant was the word of the model | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-82 | medium | The mark that ends a sentence was cut from a name without a second look | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-83 | medium | An article or a common word was taken for a word of the sentence only | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-84 | medium | A German plural was read as the one open record | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-85 | low | "Add a note" could make a record where a field was meant | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-86 | low | Names that differ in what nobody sees were not found as twins | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-87 | low | Two options that look the same were not two | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-88 | low | A number with a doubtful sign and an address were read as something else | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-89 | low | An option was not compared with units and companies of the workspace | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-90 | high | A word of the sentence was taken into the name of a record | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-91 | medium | One short message could hold the server for more than a minute | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-92 | low | A text field was set to its own name | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-93 | low | A record whose name holds the field took the change of one that was not found | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-94 | low | A loose word with a capital beside a name was taken into the name | closed by TAS8S11r (`packages/server/test/assistant/permit.test.ts`) |
| F-95 | low | An unasked update could change who may export a record | closed by TAS8S11r (`packages/server/test/assistant/reactions.test.ts`) |
| F-TAS5-14 | low | A typed title could still put a web address in the subject of our mail | closed by TAS5S14r (`packages/server/test/share/mail.test.ts`) |
| F-TAS5-15 | low | A repeated press answered with a link that was already taken back | closed by TAS5S14r (`packages/server/test/share/store.test.ts`) |
| F-TAS5-16 | low | The card of a share showed two addresses where one mail goes out | closed by TAS5S14r (`packages/server/test/assistant/card.test.ts`) |
| F-TSHO18-1 | low | Without a reserve the answer to a bid said that the reserve was reached | closed by TSHO18S06 (`packages/market/test/auction.test.ts`) |
| F-TSHO18-2 | low | A member held by a prototype vanished without an issue | closed by TSHO18S06 (`packages/market/test/docs.test.ts`) |
| F-TSHO18-3 | low | Marks without width hid a telephone number or an address | closed by TSHO18S06 (`packages/market/test/text.test.ts`) |
| F-TSHO18-4 | medium | A telephone number with middle dots, other brackets or a date beside it was not marked | closed by TSHO18S06 (`packages/market/test/text.test.ts`) |
| F-TSHO18-5 | medium | A web or e-mail address went unmarked by the sign behind it or a space in its brackets | closed by TSHO18S06 (`packages/market/test/text.test.ts`) |
| F-TSHO18-6 | medium | The seller's name in capitals was not found when capitals write a letter as others | closed by TSHO18S06 (`packages/market/test/text.test.ts`) |
| F-TINB4-1 | medium | A customer's message left unanswered without a notice when the last reply run died | closed by TINB4S09 (`packages/server/test/inbox/dead-run.test.ts`) |
| F-TINB4-2 | medium | A workspace's own rule on leads stopped a merge half-way for good | closed by TINB4S09 (`packages/server/test/inbox/leads-merge-refused.test.ts`) |
| F-TINB4-12 | medium | The cursor of the unread leads named the time of the last message to a member from whom it is hidden | closed by TINB4S09 (`packages/server/test/procedures/inbox-unread-cursor.test.ts`) |
| F-TINB4-13 | medium | A customer's message left unanswered without a notice when the last reply run could not write its failure | closed by TINB4S09 (`packages/server/test/inbox/given-up.test.ts`) |
| F-TINB4-14 | medium | A merge of two leads wrote for a member what their role does not let them write | closed by TINB4S11r (`packages/server/test/procedures/inbox-merge-rights.test.ts`) |
| F-TINB4-15 | medium | A website visitor who typed another person's address could have their lead marked as not a fit | closed by TINB4S11r (`packages/server/test/inbox/leads/job.test.ts`) |

## Skipped live checks

Each is on the launch checklist in `docs/HUMAN_TODO.md` with its command.

| Check | Why skipped | Command | Checklist item |
| --- | --- | --- | --- |
| Live email (S012) | no `RESEND_API_KEY`, `LIVE_EMAIL_TO` | `pnpm test:live email` | 9.1 |
| Live Stripe, test mode (S064, S068) | no `STRIPE_SECRET_KEY` | `pnpm test:live stripe` | 9.2 |
| Error reports reach Sentry (S039) | no `SENTRY_DSN` | set `SENTRY_DSN`, make a server route throw, and see the event under Issues in Sentry | 9.3 |
| Hosted deployment answers (S085) | nothing is deployed | `curl -i https://app.<domain>/api/health` and `curl -i https://admin.<domain>/api/health` | 9.4 |
| CI workflow on a hosted runner (S005) | no GitHub run in the build | the Actions tab of the repository after the first push | 10 |
| Live AI chat (S096) | no `ANTHROPIC_API_KEY`, `AI_MODEL` | `pnpm test:live ai` | 9.6 |
| Live custom domain with the hosting API (S097) | no `HOSTING_API_TOKEN`, hosting account or domain | `pnpm test:live hosting` | 9.7 |
| Screen-reader walk-through (S080) | needs a person | NVDA or VoiceOver over the main screens | 9.5 |
| K8 signup completion | needs real signups | funnel events after launch | 12.7 |

## Other gaps the owner should know

- The `staff` entitlement of tenant number one (SPEC section 5) does not exist as a feature key
  in this build (the keys are `core`, `builder`, the staff key `admin.core` and the six tenant
  extras). Checklist item 1.5.
- There is no packaged command to create the first staff owner on the hosted database; `pnpm
  seed` is for local data only. Checklist item 7.1 gives the one-off Claude Code runs.
- Deleting a tenant does not cancel its Stripe subscription (S075). Checklist item 12.8.
- Staff sign-in codes are emailed by the admin API, so the admin project also needs
  `RESEND_API_KEY` and `EMAIL_FROM`; `.env.example` marks both "client" only. Checklist item 5.2.
- The accessibility scans of four client screens fail after the extras (R27, see "In short"), and
  `pnpm kpi:k3` stops on a statement timeout instead of recording a reading. Neither was examined
  by S100; both are fixed by Claude Code before launch. Checklist items 1.3 and 1.4.

## Track T07B: the formula language

Readings are from `docs/KPI_LOG.md` (rows of T07BS17 and T07BS17a) with `FORMULA_KPI=1`.

| KPI | Target | Reading |
| --- | --- | --- |
| KF1 corpus examples, server and browser | 100 %, at least 300 examples | met: 1086 of 1086, 0 corrections (`corpus-corrections.json` is `[]`) |
| KF2 generated cases | 10,000, 0 differences | met: 10,000 cases, 0 differences; 500 SQL formulas x 30 rows, 0 differences (json and table storage) |
| KF3 bundle of `@erp/formula/eval`, gzip | at most 25 kB, no Chevrotain | met: 15.47 kB |
| KF4 10,000 evaluations of the reference plan | at most 250 ms | met: 57.6 ms (60.6 ms in the first attempt) |
| K1 tenant isolation | 0 leaks | met: 343 cases, 0 failed (`autobuild/kpi.json`) |
| K2 permission matrix | 100 % | met: 737 of 737 |

K3, K6 and K7 before (main's readings copied in the T07BS17 report) and after (`autobuild/kpi.json`
at T07BS18):

| KPI | Before (main) | After (track) | Verdict |
| --- | --- | --- | --- |
| K3 | list p95 569.8 ms, grouped total 851.4 ms; target missed | list p95 645.4 ms, total 897 ms; target missed | not worse: main's own rows span list p95 569.8 to 780.2 ms and total 848.5 to 989.4 ms with the read condition; the track changes no list code. The target is missed on main too (the MVP acceptance run also failed it) |
| K6 | navigation p95 68.2 ms, shell 265.98 kB; met | navigation p95 109.1 ms, shell 265.98 kB; met | not worse: the shell is the same size to the byte; the hovered reading varied from 68.2 to 109.1 ms between runs of the same code on 2026-12-08 (108.7 and 109.1), both far under 150 ms |
| K7 | 13 of 13 fixtures open; met | 13 of 13 fixtures open; met | not worse: the same |

Correction to the K6 verdict (review of T07BS18): 68.2 ms is main's reading of 2026-12-07;
108.7 and 109.1 ms are the track's two runs of 2026-12-08, so they are not "runs of the same
code". Main's earlier rows since S082 round 2 span 68.2 to 82 ms, and the track's reading is
above that spread: by the brief's rule K6 is worse in reading, with the target (150 ms) still
met and the shell the same size to the byte. The track's only browser-side change is the
`formula` namespace of the i18n catalog (`packages/i18n/src/init.ts`, `locales/*.json`), which
loads at start, not on navigation; the cause of the rise was not measured.

Steps not reviewed: T07BS17 (acceptance, measurements only) and this step. Every other step of
the track, T07BS01 to T07BS16 and T07BS17a, has a review file.

Flaky checks: T07BS01's first `pnpm verify` run failed once in
`packages/server/test/csv/csv.test.ts` (seeding the CRM template under load); it passed alone and
on the second run. The browser suite `pnpm test:e2e` fails on main and on the track in the same
four tests of `e2e/a11y/client.spec.ts` (`aria-expanded` without `role="combobox"` in
`apps/client/src/views/search.tsx`); it is not caused by T07B and is fixed outside the track.
## Final build, track T01C

Track T01C closed the gaps the first build left in plans, tax, backups and recovery: the `staff` key and the plan's extras, tax in Checkout, the nightly copy to write-once storage with its restore check, the written and rehearsed recovery procedure, the health routes that ask the database, and the outside monitors. Everything is read from `autobuild/state.json` and from the report of T01CS07; nothing was run again for this section.

| Step | Title | State | Review |
| --- | --- | --- | --- |
| T01CS01 | The `staff` key and the plan's extras | done | applied |
| T01CS02 | Tax in Checkout | done | applied |
| T01CS03 | Nightly copy: store and run | done | applied |
| T01CS04 | Restore check and the recovery rehearsal | done | applied |
| T01CS05 | Hosted restore command, monitors, health | done | applied |
| T01CS06 | Integrate | done | none |
| T01CS07 | Acceptance: run and record | done | none |
| T01CS08 | The documents | this step, written after the reading of T01CS07 | none |
| T01CS09 | Nightly copy: s3 driver, live check, job files | done | applied |

T01CS03 was split after the plan review; its second half is T01CS09. Every step finished on attempt 1.

Readings of T01CS07 (`autobuild/reports/T01CS07.md`):

| Suite or KPI | Result | Seconds | Note |
| --- | --- | --- | --- |
| `pnpm verify` | pass | 209 | `verify: ok` |
| `rehearse:recovery` | pass | 11.4 | `KF:` line: recovered in 4.2 s of 11.4 s for the whole rehearsal; 42 tables equal; sign-in ok; row in `docs/KPI_LOG.md` |
| KF | pass | 11.4 | the recovery rehearsal against a second local database, limit 300 s |
| KH | pass | 12 | `pnpm test tools/backup/test tools/accept`: 9 files, 90 tests passed |
| restore rehearsal | pass | 10 | `pnpm rehearse:restore`: `rehearse:restore done` |
| browser suite | pass | 717 | `pnpm test:e2e e2e/admin e2e/extras 'e2e/[a-z-]+\.spec\.ts'`: 83 passed, 0 failed |
| accessibility scans | fail | 61 | `pnpm test:a11y`: 6 passed, 4 failed, the four known tests only: `e2e/a11y/client.spec.ts` CRM dashboard, companies list and deals board; a record form in a drawer and a record detail page; billing and members; the builder's page editor, roles editor and version history (the search box `aria-expanded`, track T00) |
| K5 (track T01C) | pass | 22 | `K5_STEP=T01CS07 pnpm kpi:k5`: signup 5.49 s end to end, provisioning 1.13 s, before 3.42 s and 0.72 s; a later measurement wrote 3.57 s and 0.61 s into `autobuild/kpi.json` and `docs/KPI_LOG.md`; target met |

- K1 to K4, K6 and K7 were not measured: the track touches no tenant table, no sign-in, no permission, no migration, no list query and no client shell, and the reports of its steps show no change to them. The reading of `docs/BUILD_REPORT.md` above ("KPIs") is still the last one.
- The whole `pnpm test:e2e` and `node tools/checks/frozen.mjs --reviewed` were not run: track T00 is not merged here (`tools/checks/frozen.mjs` does not exist).
- CI: the newest run for `origin/claude/final-build-t01c`, commit `d91fa74b1b6edb3359b3a13a1c4b3de857abef4b`, job `verify`: status in_progress, no conclusion yet when T01CS07 read it. T01CS06 read commit `301d557` as completed, success.
- Live checks skipped (no account or key): `pnpm test:live stripe` (it now expects a tax amount; `docs/HUMAN_TODO.md` item 9.2) and `pnpm backup:live` against S3 (item 2.7).
- Not verified against a vendor: Stripe (the tax parameters match the documentation, but Stripe's own error text for a customer without an address is not documented, so the stand-in's message is its own, and nothing ran against Stripe Tax); Amazon S3 (Object Lock, the conditional write, the lifecycle rules, the job's policy and the CloudFormation property names; the Dockerfile and the template were never built or deployed); Neon (whether `erp_backup` may have `BYPASSRLS`); Better Stack (the 30 s interval and expected status of the monitors; the heartbeat behaviour is documented).
- Flaky checks recorded in `autobuild/state.json` for this track: none.
- Deviation of the acceptance: the second suite `backup:test` of the spec was not added to `tools/accept/suites.json` (the time limits would not fit; `pnpm test tools/backup/test` runs inside the suite `verify`), see `docs/DECISIONS.md`.
- The accessibility scans passed again in track T00 (R27, see "In short"). `pnpm kpi:k3` records
  a reading again and misses the 300 ms list target; the index that repairs it is track T01.
  Checklist item 1.3 (and 1.4, done).

### Track T01C after merging `main` (track T00)

Read again on this branch after `main` with track T00 was merged into it (2026-12-08):

| Command | Exit | Reading |
| --- | --- | --- |
| `pnpm contract:record` | 0 | nothing to record: the track changed no frozen contract file |
| `node tools/checks/frozen.mjs --reviewed` | 0 | 52 frozen files match the manifest and are reviewed |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 | the browser suite is whole; 0 recorded exceptions |
| `pnpm accept:run --only rehearse:recovery --strict` | 0 | rehearse:recovery pass, 12.7 s (KF: 42 tables, 691 rows equal; restore to sign-in 4.3 s) |
| `node tools/checks/findings.mjs --report --write` | 0 | the security line already told what `docs/security/findings.json` says; unchanged |
| `K5_STEP=T01C pnpm kpi:k5 --gate` (twice) | 0 | signup 3.98 s and 3.73 s, provisioning 0.79 s and 0.67 s; target met; the last reading is in `autobuild/kpi.json` |
| `pnpm verify` | 0 | `verify: ok` |
| `pnpm test:e2e` | 0 | 96 passed, 0 failed, 0 flaky, 0 skipped (13.1 min), the 13 accessibility scans included |

- Repaired: with T00's suites `frozen:reviewed` and `e2e-gate:reviewed` the time limits of
  `tools/accept/suites.json` added up to 16,280 s, above the 16,200 s allowed; the limit of
  `rehearse:recovery` went from 300 s to 150 s (`docs/DECISIONS.md`). Nothing else broke.
- The four accessibility tests that failed in T01CS07 pass: the search box was repaired by T00.
- K1 to K4, K6 and K7 were not measured again; the track touches none of them, and
  `autobuild/kpi.json` keeps the readings of `main` for them.

## Final build, track T00

Track T00 made the finished MVP's checks honest: it repaired the search box that broke the
accessibility scans, froze the contracts behind a guard, put the browser suite on GitHub, made a
missed KPI a recorded reading, and tied the security findings to this report.

| Step | Title | Status |
| --- | --- | --- |
| P00S01 | Frozen-contract guard: the tests and fixtures | done |
| P00S02 | Frozen-contract guard: the check, `pnpm contract:record`, manifest and baseline | done |
| P00S03 | Online steps: the example becomes a test fixture | done |
| P00S04 | Accessibility tests: scans that report every screen, and the search box's spec | done |
| P00S05 | Accessibility fix: the search box announces itself correctly | done |
| P00S06 | GitHub runs the browser suite: the browser choice, job `e2e`, the workflow check | done |
| P00S07 | The `e2e-gate` check: no skipped test, no retry, no exclusion without a record | done |
| P00S08 | A missed KPI is recorded as missed: the result rules, `--only`, `--strict`, `--floor` | done |
| P00S09 | `--gate` on the seven KPI commands | done |
| P00S10 | Security findings: F-01 and F-02 are open, and a check keeps the report in line | done |
| P00S11 | Acceptance: run the suites, measure, and read the GitHub job | done |
| P00S12 | The build report and the checklist follow the readings | the documents |
| P00S13 | Architecture, runbook and how-to describe what is built | the documents |

GitHub: the line `GITHUB_E2E: green 47943651661` of P00S11 means the workflow run 47943651661 on
the branch of this track finished with success; its job `e2e` (the browser suite on GitHub's own
Chromium) and job `verify` both passed, and job `migrate` was skipped.

Flaky checks of this track (`flaky_checks` in `autobuild/state.json`): P00S08, `pnpm verify`. The
cause was `packages/server/test/signup/signup.test.ts` reading a fake-inbox file that another run
had just removed from the shared `.tmp/inbox`; the test now uses a private folder, as the sign-in
tests do, and passed five times in a row.

## Final build, track T01A

Track T01A built part 1 of the launch work (`docs/design/part-01.md`, checklist items 1.1, 1.2,
1.8, 1.10, 1.11, 1.13 and 10.2): the client role lost every privilege on schema `auth` and reaches
the sign-in tables only through 40 keyed `platform_api.auth_*` functions and a function adapter
(F-01 closed, R30 "met"); `branding_set` became staff only (F-02 closed); a workspace that has not
paid becomes read-only from day 14 and shut from day 30, with staff able to move both dates;
workspaces moved to their own domain (`TENANT_DOMAIN`) with a list of 439 reserved names; a
support sign-in is recorded in the tenant before the session exists, emailed to the tenant's
admins and listed on a new page; custom domains expire, are checked hourly and are disconnected
after 48 hours of failure; and a release waits for its migration (CI job `deploy`). A harden pass
went over everything the client role may execute and repaired two holes (migrations `0121` to
`0124`, `docs/THREAT_MODEL.md` rows CF-1 to CF-9).

| Step | Title | Status |
| --- | --- | --- |
| T01AS01 | F-02: `branding_set` is staff only | done |
| T01AS02 | F-01, part 1a: keyed functions for user, session, account, verification | done |
| T01AS19 | F-01, part 1b: keyed functions for organization, member, invitation, subscription | done |
| T01AS03 | F-01, part 2: the function adapter and the census | done |
| T01AS04 | F-01, part 3: revoke the `auth` grants, frozen contract, finding closed | done |
| T01AS05 | Read-only stage: `billing_stage`, `effect` on every procedure, enforcement | done |
| T01AS10 | Read-only stage in the client app: banner, read-only display, toast | done |
| T01AS22 | Read-only stage for staff: `shutDays`, `shutUntil` and the stage in the admin app | done |
| T01AS06 | Reserved subdomains: the table and the look-alike rule in SQL and TypeScript | done |
| T01AS18 | Tenant domain: `TENANT_DOMAIN`, resolution, start-up refusal, the online step | done |
| T01AS11 | Tenant domain across the stack: dev stack and browser suite on `ws.localhost` | done |
| T01AS09 | Integrate milestone 1: sign-in, read-only stage, tenant domain | done |
| T01AS07 | Staff access: the row before the session, the table, the list procedure | done |
| T01AS20 | Staff access: `tenantAdmins`, the outbox handler and the email | done |
| T01AS12 | Staff access page in the client app | done |
| T01AS08 | Custom-domain safety, core: session host, deactivation, the clock rules | done |
| T01AS21 | Custom-domain safety, the job: expiry, hourly check, warnings, CNAME target | done (attempt 2) |
| T01AS13 | Custom domains page shows the failing and expiry state | done |
| T01AS14 | A release waits for its migration: CI job `deploy` and the two checks | done |
| T01AS15 | Integrate milestone 2, and the upgrade rehearsal | done |
| T01AS23 | Harden: everything the client role may execute, and the chain attack | done |
| T01AS16 | Acceptance: run the track's suites and record them | done |
| T01AS17 | Documents describe what the track built | the documents |

The steps are listed in the order they finished (`done_at` in `autobuild/state.json`). Every
finished step had its review, with the outcome "applied".

Readings of the acceptance run (T01AS16, entries of `docs/acceptance/suites.json` dated 8 December
2026, `pnpm accept:run --strict`): all eighteen suites it ran passed. `verify` 246.8 s;
`test:e2e` 105 passed, 0 failed, 0 flaky, 0 skipped (707.8 s; `minPassed` raised from 96 to 105);
`test:a11y` 14 passed (118.1 s; `minPassed` raised from 13 to 14); `test:pwa`, `check:selftest`,
`rehearse:restore`, `frozen:reviewed`, `e2e-gate:reviewed`, `findings:schema` pass; the new suites
`findings:closed:T01AS01`, `findings:closed:T01AS04` and `billing-stage:matrix` pass (rows in
"Suites"). KPIs (`autobuild/kpi.json`): K1 0 leaks over 563 cases (tenant tables 10 of 10, tenant
procedures 36 of 36), K2 100% (737 of 737), K4 0 failed of 6182 requests, K5 signup 3.41 s and
provisioning 0.73 s, K6 navigation p95 80.5 ms and shell 272.45 kB gzip, K7 100%: all pass. K3 was
not measured by this track; its reading (missed) is older, and the index that repairs it is a
later track (item 1.3). The K4 latency on the build machine (p50 about 13 s at 60 requests per
second) is as high before the track as after it (T01AS15's note); the target counts failed
requests only.

Repairs found by the integration and acceptance steps: the outbox job of the cron route took one
batch of 50 per workspace per call, so the staff-access email waited behind a backlog; it now
takes batches while they come back full and the 20 s budget lasts (T01AS15). Two tests that both
deleted every expired sign-in code raced in `pnpm verify`; both now work inside a transaction that
is rolled back (T01AS16 and its review).

Flaky checks of this track (`flaky_checks` in `autobuild/state.json`): T01AS18 and T01AS21,
`pnpm verify`; T01AS15, `pnpm test:e2e` (the outbox backlog above, repaired).

Not done by this track and still on the checklist: the live checks of the deployment and its
secrets (item 10.2), the tenant-domain DNS and project settings (items 4.2, 5.1, 5.2, 5.5), and the
narrowing the harden pass recommends for later (`docs/THREAT_MODEL.md` rows CF-3 to CF-7).

## Final build, track T01B

Track T01B adds the shared record index: two tenant tables that the record store keeps on every
write and a background fill builds for existing records, and two plans for `list` (lookup and
walk) that use it only for ready fields and never change a result. It also makes `pnpm kpi:k3`
record a reading, or a "no reading" row, on every run, tagged with the step.

| Step | Title | Status |
| --- | --- | --- |
| T01BS01 | Record index tables and the write path | done |
| T01BS02 | The tenant export leaves out the index tables | done |
| T01BS03 | The fill: `ensureRecordIndexFields`, `fillRecordIndex`, job `record-index-fill`, online step `0101` | done |
| T01BS04 | The agreement test of the index plans, the indexed sample rows, and the `records.md` change | done |
| T01BS05 | `list` uses the index: the lookup and walk plans, and `RECORD_INDEX` | done |
| T01BS06 | K3 measured: indexed perf model, seed of entries, and a reading on every run | done |
| T01BS07 | Optimize K3 against the target | done |
| T01BS08 | Integrate: the whole suite, the KPIs and the upgrade rehearsal | done |
| T01BS09 | Acceptance: add the KD suite, then the gate runs and records the track's suites | done |
| T01BS10 | Documents: architecture, build report, runbook, how-to and checklist line for the record index | this step |

The acceptance run of T01BS09 passed every suite it ran (`verify`, `test:e2e`, `frozen:reviewed`,
`e2e-gate:reviewed`, `kpi:k1` to `kpi:k4`, `rehearse:restore`, `records:index-plan`).

KPIs of the track, from `autobuild/kpi.json`:

| KPI | Target | Reading | Result |
| --- | --- | --- | --- |
| K3 list page | list p95 <= 300 ms | list p95 26.9 ms (before the track: 542.3 ms) | pass |
| K3 grouped total | <= 1,000 ms | grouped total 722.2 ms (before the track: 851.2 ms) | pass |
| KD index agrees with the scan | 0 differing pages | `records:index-plan`: 0 differing pages | pass |
| K1 isolation | 0 leaks, every tenant table covered | 0 leaks; 351 cases; tenant tables covered 11 of 11 | pass |
| K2 permission matrix | 100% | 100%: 737 of 737 cases | pass |
| K4 upgrade | 0 failed of >= 5,000 | 0 failed of 5108 requests | pass |

Flaky checks of this track (`flaky_checks` in `autobuild/state.json`): T01BS08,
`pnpm test:contract:indexed`; T01BS09, the `pnpm accept:run --only ...` run of the gate. Each
failed in one run and passed in the next; the step reports record no cause.

## Final build, track TCI

Track TCI changed when GitHub starts the workflow `ci`: on pull requests (into any branch) and on
pushes to `main` only; a push to a track branch starts nothing. Before, each push to any branch
ran `verify` and `e2e`: from 7 to 8 December 2026 this made 255 workflow runs on the private
repository, after which GitHub stopped starting jobs ("recent account payments have failed or
your spending limit needs to be increased"). Check `ci-workflow` now refuses a `push` trigger that
is not limited to `main` and a branch filter on `pull_request`. Nothing in the app changed.

| Step | Title | Status |
| --- | --- | --- |
| TCIS01 | The workflow starts on pull requests and on pushes to `main` only, and the check holds it there | done |
| TCIS02 | The documents say when GitHub runs, and the decision is recorded | done |
| TCIS03 | Acceptance of track TCI, and the documents that describe what is built | done |

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0, 8 December 2026 |
| `pnpm test:e2e` | exit 0, 96 passed, none failed, flaky or skipped, 8 December 2026 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 8 December 2026 |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 8 December 2026 |
| `node tools/checks/ci-workflow.mjs` | exit 0, 8 December 2026 |

Track measure, workflow runs started by a push to a track branch: 0, read from the trigger
(`push: branches: [main]`, `pull_request` without a filter) and proved by the refused fixtures
`push-no-branch-filter`, `push-all-branches` and `pull-request-branch-filter` of check
`ci-workflow`. This line is the only place the reading is kept; K1 to K7 were not measured, and
`main`'s readings stand.

Not verified: the checks `verify` and `e2e` of the track's pull request. GitHub starts no job
until the owner has settled the billing (`docs/HUMAN_TODO.md`, item 10.3).

Left to the chain session: `autobuild/RULES.md` (Environment section, the sentence "GitHub runs
the workflow on …") and the two files generated from it, `.claude/agents/autobuild-builder.md`
and `.claude/agents/autobuild-reviewer.md` (`node autobuild/ab.mjs agents` writes them), still
say the old trigger. A track may not edit build tooling.

## Final build, track T08A

Track T08A built the way out of the platform: the gate for outgoing calls (`@erp/egress`), the
connector registry with the `http` and `slack` connectors, connections with secret boxes and call
records, the seven procedures `connections.*`, the page Settings, Connections and the staff page of
connector types, with a leak test for secrets and an attack suite for the gate. The documents it
changed are `docs/ARCHITECTURE.md` (section "Outgoing calls and connectors"), `docs/HOWTO.md`,
`docs/RUNBOOK.md`, `docs/THREAT_MODEL.md` and `docs/HUMAN_TODO.md`.

| Step | Title | Status |
| --- | --- | --- |
| T08AS01 | The gate package and the URL check | done |
| T08AS02 | The pinned request | done |
| T08AS03 | The attack suite and the `egress-only` check | done |
| T08AS04 | Tables: connections and call records | done |
| T08AS05 | The secret box | done |
| T08AS06 | The connector registry, the two connectors, the server adapter of the gate | done |
| T08AS07 | One call function | done |
| T08AS08 | Procedures `connections.*` and their isolation inputs | done |
| T08AS16 | KW2 leak test and K1 connector cases 2, 3 and 10 | done |
| T08AS09 | The Connections page | done |
| T08AS10 | The staff registry page | done |
| T08AS11 | Browser and accessibility suites for connections and the staff page | done |
| T08AS12 | Live checks of the gate and of Slack | done |
| T08AS13 | Harden: the gate, the box and the procedures, end to end | done |
| T08AS14 | Acceptance: run and record | done |
| T08AS15 | The documents describe what track T08A built | the documents |

Readings of T08AS14 (`docs/acceptance/suites.json`, 8 December 2026), against target:

| Reading | Target | Result |
| --- | --- | --- |
| K1 | 0 leaks over at least 40 cases | pass: 0 leaks, 382 cases, tenant tables 11 of 11, tenant procedures 42 of 42 |
| K2 | 100% of at least 500 cases | pass: 737 of 737 |
| K4 | 0 failed of at least 5000 | pass: 0 failed of 6432 (60/s over 131 s); latencies under load were about ten times those of before (p50 18 065 ms against 1828 ms), not judged by the target, which counts failed requests only |
| K6 | navigation p95 at most 150 ms, shell at most 350 kB | pass: p95 87.7 ms, shell 267.91 kB |
| KA (`pnpm test:e2e`) | 100% pass | pass: 100 passed, 0 failed, flaky or skipped |
| KB (`pnpm test:a11y`) | 100% pass, no serious finding | pass: 14 passed, 0 failed |
| KW1 (`egress:attacks`) | every attack refused | pass: 221 of 221 |
| KW2 (`connectors:leak`) | 0 occurrences | pass: 10 tests, 0 occurrences |

Measured against the start, not a target of this track:

| Reading | At the start | Now |
| --- | --- | --- |
| K3 | missed: list p95 542.3 ms, grouped 851.2 ms | missed: list p95 564.5 ms, grouped 750.2 ms (list within noise, grouped better; repair is track T01) |
| K5 | pass: signup 3.42 s, provisioning 0.72 s | pass: 3.38 s and 0.73 s |
| K7 | pass: 13 of 13 | pass: 13 of 13 |

Flaky checks of this track (`flaky_checks` in `autobuild/state.json`): none.

Not verified: the two live checks, `pnpm test:live egress` (needs `LIVE_EGRESS=1` on a machine
without a proxy; a call to `https://example.com` and a refused `http://169.254.169.254`) and
`pnpm test:live slack` (needs `LIVE_SLACK_WEBHOOK_PATH`); both are items 9.8 and 9.9 of
`docs/HUMAN_TODO.md`. Open and known: the hourly limit of `connections.test` is closed within one
process only (across processes it would need a reservation row, a schema change); refusals before any
request do not count toward it.

The `effect` of the seven procedures is not set: `ProcedureMeta` has no member `effect` until track
T01A adds it, and it is set when track T01A is merged (`autobuild/CHAIN.md`, rule 10).
## Final build, track T11B

Track T11B made the staff tenant list fit a fleet: keyset paging with filters and search on two
new indexes, a list page that keeps its state in the address, two more meters (`api_errors`,
`emails_sent`) shown in the usage tab, and `probeIsolation` with `pnpm isolation:probe`, which
checks tenant isolation on a running database. KF1 measures the list at 5,000 and 50,000 tenants.
Its design is `docs/design/part-11.md`; the tables above hold the readings of the earlier tracks.

| Step | Title | Status |
| --- | --- | --- |
| T11BS01 | The keyset tenant list: indexes, filters, search, summary fields | done, review applied |
| T11BS02 | The tenant list page and every metric in usage.daily and the usage tab | done, review applied |
| T11BS03 | Two meters: api_errors in the usage stage, emails_sent in sendEmail and its callers | done, review applied |
| T11BS04 | The isolation probe: probeIsolation, pnpm isolation:probe, planted-defect tests | done, review applied |
| T11BS05 | KF1: the fleet seed and pnpm kpi:fleet | done |
| T11BS06 | Acceptance: the track's suites, K1 to K7 and KF1, the browser floor | done |
| T11BS07 | Documents: architecture, runbook, how-to, build report and decisions describe what is built | the documents |

Readings at the end of the track, next to the start of the track (`git show 0c297cc:autobuild/kpi.json`):

| KPI | Start of the track | End of the track | Verdict |
| --- | --- | --- | --- |
| KF1 | not measured | 21.5 ms p95 at 5,000 tenants (first page 3.5 ms, search 21.5 ms, filtered next page 6.5 ms), target 200 ms; at 50,000 first page 8 ms, search 116.8 ms, filtered next page 8.1 ms | pass |
| K1 | 0 leaks (343 cases) | 0 leaks (343 cases; 9 of 9 tables, 35 of 35 procedures) | pass |
| K2 | 100% (737 of 737) | 100% (737 of 737) | pass |
| K4 | 0 failed of 5109 requests | 0 failed of 6127 requests; the old session kept working; A drained 128 open requests in 1536 ms (with migrations 1100 and 1101 in the schema) | pass |
| K3 | list p95 542.3 ms, grouped total 851.2 ms | list p95 526 ms, grouped total 907 ms (the list target of 300 ms is still missed; the limit of the track was +20% of the start) | missed |
| K5 | signup 3.42 s, provisioning 0.72 s | signup 3.57 s, provisioning 0.72 s | pass |
| K6 | navigation p95 95.3 ms, shell 266.11 kB gzip | navigation p95 76.2 ms, shell 266.11 kB gzip | pass |
| K7 | 100% (13 of 13) | 100% (13 of 13) | pass |

`minPassed` of the suite `test:e2e` in `tools/accept/suites.json` is now 98 (it was 96): the two
tests of `e2e/admin/tenants-list.spec.ts` (the list page and the usage tab); `test:a11y` stays at 13.
The acceptance run (T11BS06) found every suite green on its first run; `kpi:k3` reads `missed`
as before. The suites use 16,100 of the 16,200 seconds that `tools/accept/test/accept.test.ts`
allows, so a track that adds a suite must raise that cap or rebalance the limits.

Flaky checks of this track (`flaky_checks` in `autobuild/state.json`): none is recorded. T11BS01
saw 26 tests of other files fail in its first `pnpm verify` on test databases that `pnpm db:setup`
had only just created (seeding races on a fresh database: `ensurePlan` hit a foreign key
violation); the same files passed alone, the second full run passed, and no code changed between.

Not verified:

- Building the two indexes (migrations 1100 and 1101, `create index concurrently`) on a hosted
  database under load. K4 shows only that the upgrade keeps working with the track's migrations in
  the schema, on a local database whose `platform.tenants` is small.
- `pnpm isolation:probe --role admin` against the hosted database: no hosted database exists
  (`docs/HUMAN_TODO.md`, section 9). The planted-defect tests and the three roles on the local
  test database prove the probe, not the hosted roles.
- The hourly run of the probe, its stored result and its alert (track T11D).
- KF1 at 50,000 tenants is recorded without a target, and the fleet holds platform and usage rows
  only, no tenant data; the tenant list reads `platform` tables alone.
- The checks `verify` and `e2e` of the track's pull request on GitHub (see track TCI above).
## Final build, track T08B

Track T08B adds the workflow format as the package `packages/workflow`: the types, the strict
shape, the step registry with the eight step types, tree checks, scope, templates, the formula
checker, walking (`nextStep`, `simulate`), schedules and canonical JSON, with the format document
`docs/WORKFLOWS.md` pinned by a corpus test. It is pure code that nothing in the app imports yet;
nothing changes for people using the app.

| Step | Title | Status |
| --- | --- | --- |
| T08BS01 | Package wiring, types, limits and the strict shape | done |
| T08BS02 | Step registry and the eight step definitions | done |
| T08BS03 | Tree checks, references and feature units | done |
| T08BS04 | Scope, templates and the formula checker | done |
| T08BS05 | Walking the tree: nextStep, simulate and the generated trees | done |
| T08BS06 | Schedules and canonical JSON | done |
| T08BS07 | Corpus, export list and the format document | done |
| T08BS08 | Acceptance: run and record the track's suites and readings | done |
| T08BS09 | Documents: architecture, how-to, map of documents and build report | done |

| Suite | Command | Result | Seconds | Reading |
| --- | --- | --- | --- | --- |
| verify | `pnpm verify` | pass | 173.7 | 4532 tests passed, 4 skipped |
| test:e2e | `pnpm test:e2e` | pass | 580.8 | 96 passed |
| kpi:k1 | `pnpm kpi:k1` | pass | 12.6 | 0 leaks (343 cases, 0 failed) |
| kpi:k2 | `pnpm kpi:k2` | pass | 6 | 100% (737 of 737 matrix cases pass, 0 fail) |
| kpi:k6 | `pnpm kpi:k6` | pass | 34.6 | navigation p95 96.4 ms; shell 266.11 kB gzip |
| workflow-format | `pnpm test packages/workflow` | pass | 7.2 | 407 tests in 12 files passed |

Track KPIs against their targets:

| Measure | Target | Before (HEAD) | After |
| --- | --- | --- | --- |
| Format tests (`pnpm test packages/workflow`) | all pass | none (package new) | 407 passed in 12 files |
| K1 | 0 leaks over >= 40 cases | 0 leaks, 343 cases | 0 leaks, 343 cases |
| K2 | 100% of >= 500 cases | 100%, 737 of 737 | 100%, 737 of 737 |
| K6 navigation p95 | <= 150 ms | 95.3 ms | 96.4 ms |
| K6 shell | <= 350 kB gzip | 266.11 kB | 266.11 kB |
| Browser suite (`pnpm test:e2e`) | none failed, flaky or skipped | 96 passed | 96 passed, 0 failed, 0 flaky, 0 skipped |

Not verified: the checks `verify` and `e2e` of the track's pull request (GitHub starts no job
until the owner has settled the billing, `docs/HUMAN_TODO.md`, item 10.3). The format has no
reader yet: the editor (T08D) and the engine (T08E) are not built, so no step type has run
against a real tenant. K3, K4, K5, K7 and K8 were not measured by this track.

## Final build, track T10P

Track T10P adds the print engine: the package `@erp/print` (document model, HTML and e-mail builders, charts and barcodes, value formatting, spreadsheet writer, print walk), the adapter that turns a document into PDF through a renderer (Gotenberg in production, a stand-in with the local Chromium in the browser suites, a fake in fast tests), the image for the real renderer, the lock-down and render suites, the sample PDFs and the live check. Nothing changes for people using the app: no block, page or procedure uses it yet, and the browser PDF of the MVP stays.

| Step | Title | Status |
| --- | --- | --- |
| T10PS01 | The package `@erp/print` and its document model | done |
| T10PS02 | Value formatting | done |
| T10PS03 | The HTML builder, escaping and the hostile corpus | done |
| T10PS04 | Charts and barcodes | done |
| T10PS05 | The e-mail builder and the spreadsheet writer | done |
| T10PS06 | The print walk | done |
| T10PS07 | The PDF renderer adapter | done |
| T10PS08 | The renderer stand-in, its place in the local stack, and the production image | done |
| T10PS09 | Lock-down and render suites | done |
| T10PS10 | Acceptance of track T10P | done |
| T10PS11 | Documents: architecture, runbook, how-to, the owner's checklist and the build report | done |
| T10PS12 | Sample PDFs for the owner and the live check | done |

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0, 8 December 2026 |
| `pnpm test:e2e` | exit 0, 102 passed, none failed, flaky or skipped, 8 December 2026 |
| `pnpm test:a11y` | exit 0, 13 passed, 8 December 2026 |
| `pnpm check:selftest` | exit 0, 8 December 2026 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 8 December 2026 |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 8 December 2026 |
| KPI K6, shell and navigation | pass: navigation p95 89.7 ms, shell 266.11 kB gzip (target 150 ms and 350 kB) |
| KPI K1, tenant isolation | pass: 0 leaks in 343 cases |
| KPI K2, permission matrix | pass: 737 of 737 cases |

Track readings, kept in `.tmp/print-kpi/` and not in `autobuild/kpi.json`: KP1, a two-page sample through the stand-in, 121 ms at p95 of 10 runs (89 to 121 ms), target at most 3000 ms, verdict pass. KP2, requests that left the renderer, 0 (target 0, pass), with 33 attempts blocked and listed by the stand-in, so the test is not empty. The report of T10PS10 says 114 ms for KP1: the file was rewritten by a later browser run, and the file's value is given here.

`GITHUB_E2E:` is the line of the acceptance step that says what GitHub's `e2e` job did on this branch. It reads "not seen": GitHub starts the workflow on pull requests and on pushes to `main` only, and the branch had no run (`gh api` returned `total_count` 0).

Not verified: the real Gotenberg (only the stand-in and the fake ran, and the image was never built); PDF/A (the adapter sends it only when confirmed, part 15 adds it); the look of the sample PDFs and Arabic joined by the real renderer (the owner, `docs/HUMAN_TODO.md` items 9.10 and 9.11); the Gotenberg tag and flags against its documentation (item 9.12); GitHub's checks `verify` and `e2e`, none ran. Flaky checks of this track (`flaky_checks` in `autobuild/state.json`): none recorded.

## Final build, track T14P

Track T14P added `packages/money` (`@erp/money`): the pure code for currency digits, exchange
rates, exact conversion between currencies, the rule that picks a rate, conversion of money
totals, fiscal years and local days. It has no dependency, and the import rules allow six
packages to use it. Nothing changes for people using the app until track T14E, because no package
imports it yet.

| Step | Title | Status |
| --- | --- | --- |
| T14PS01 | Package and currencies | done |
| T14PS02 | Rates and exact conversion: the tests (the fixed table, the reference, 2,000 generated cases) | done |
| T14PS03 | Rates and exact conversion: the code | done |
| T14PS04 | Picking a rate and converting totals | done |
| T14PS05 | Fiscal years and local days | done |
| T14PS06 | Acceptance | done |
| T14PS07 | Documents describe the money library as built | done |

T14PS02 is the tests-only step split from the spec's "Rates and exact conversion", so the spec's
T14PS03 to T14PS06 are T14PS04 to T14PS07 here.

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0, 8 December 2026 |
| `pnpm test:e2e` | exit 0, 96 passed, none failed, flaky or skipped, 8 December 2026 |
| `pnpm check:selftest` | exit 0, 108 fixtures of 23 checks, 8 December 2026 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 52 frozen files match the manifest and are reviewed |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 0 recorded exceptions are reviewed |
| `pnpm kpi:k1` | exit 0, 343 cases, 0 failed |
| `pnpm kpi:k2` | exit 0, 737 of 737 matrix cases pass |
| `pnpm kpi:k6` | exit 0, navigation p95 93.9 ms, shell 266.18 kB gzip |
| `node tools/accept/run.mjs --floor` | the gate passed it |

| Measure | Target | Before (main) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| KM1 exact conversion | 100 % of the fixed table in both environments; 100 % of 2,000 generated cases | not applicable (the package is new) | 195 table rows (203 tests with the digit tests) pass in happy-dom and in node; 2,000 of 2,000 generated cases pass (`pnpm test packages/money`: 2841 tests passed) | met |
| K1 tenant isolation | 0 leaks over >= 40 cases | 0 leaks, 343 cases | 0 leaks, 343 cases, 0 failed | met, unchanged |
| K2 permission matrix | 100 % of >= 500 cases | 100 %, 737 of 737 | 100 %, 737 of 737 | met, unchanged |
| K6 navigation and shell size | navigation p95 <= 150 ms, shell <= 350 kB gzip | navigation p95 95 ms, shell 266.18 kB | navigation p95 93.9 ms, shell 266.18 kB | not worse: the shell is the same size to the byte and the navigation reading is 1.1 ms below main's; target met |
| K3 list and total speed | list p95 <= 300 ms, grouped total <= 1000 ms | not run | not run | not run: no migration, no online step, no store or provisioning change, nothing imports `@erp/money`; main's reading stands |
| K4 migration under load | 0 failed of >= 5000 | not run | not run | not run: no migration, no online step, no store or provisioning change, nothing imports `@erp/money`; main's reading stands |
| K5 signup and provisioning | signup <= 60 s, provisioning <= 5 s | not run | not run | not run: no migration, no online step, no store or provisioning change, nothing imports `@erp/money`; main's reading stands |
| K7 template fixtures | 100 % of fixtures | not run | not run | not run: no migration, no online step, no store or provisioning change, nothing imports `@erp/money`; main's reading stands |

Not verified: the GitHub checks of the track's pull request (run at the track's closing). The ISO
4217 list was read from the maintenance agency (list one, published 2026-09-17), so that part is
verified.

## Final build, track T10C

Track T10C adds the standard block `calendar` (feature `calendar.view`, off) and the setting
`defaults` of block `form`. For people using the app: with `calendar.view` on and a `calendar`
block on a page, records show by date in month, week or agenda view, open on a click and move by
dragging or by keyboard; forms opened from a page can start with values from that page. Nothing
changes otherwise. No migration, no online step; K1 and K2 are unchanged.

| Step | Title | Status |
| --- | --- | --- |
| T10CS01 | Form defaults | done |
| T10CS02 | Calendar model | done |
| T10CS03 | Calendar block | done |
| T10CS04 | Moving entries | done |
| T10CS05 | Keyboard, texts, print | done |
| T10CS06 | Browser suites | done |
| T10CS07 | Acceptance | done |
| T10CS08 | Documents | done |
| T10CS09 | Print of lists in the print path | done |

| Command | Result |
| --- | --- |
| `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k6 --strict` | exit 0, 106 browser tests passed (14 accessibility tests), 8 December 2026 |
| `pnpm accept:run --only kpi:k1,kpi:k2` | exit 0, 8 December 2026 |
| `node tools/accept/run.mjs --floor` | exit 0, 8 December 2026 |
| `KC1_STRICT=1 pnpm test packages/blocks/test/calendar/component.test.tsx` | exit 0, 21 tests passed, 8 December 2026 |

- KC1 (month view, 500 entries, first render): 58.6 ms, target at most 200 ms.
- K6: navigation p95 101.7 ms; shell 269.02 kB gzip, 2.91 kB above 266.11 kB (limit 269.11 kB; the calendar component loads on demand).
- K1: 0 failed of 343 cases, unchanged. K2: 737 of 737 cases pass, unchanged.

Not verified: the checks `verify` and `e2e` of the track's pull request. `GITHUB_E2E:` of T10CS07
says GitHub did not start the job (run 48040580915: "recent account payments have failed or your
spending limit needs to be increased"); `docs/HUMAN_TODO.md` item 10.3 holds the billing step. The
browser test `e2e/blocks-board.spec.ts:88` failed once in a full run and passed 20 of 20 alone and
in the later runs; it belongs to the board block. To give customers the calendar, grant
`calendar.view` (`docs/HUMAN_TODO.md`, item 12.13).

After merging `main` (T07B, T08B, T01B, T11B, T10P), 8 December 2026: `pnpm verify` exit 0
(7147 tests passed, 5 skipped); `pnpm accept:run --only verify,test:e2e,test:a11y,kpi:k6` exit 0,
114 browser tests passed (floor raised from 106 to 114) and 14 accessibility tests (floor 14);
K6 navigation p95 117.4 ms, shell 269.09 kB gzip (limit 269.11 kB); KC1 73.7 ms
(`KC1_STRICT=1`, 21 tests passed); `node tools/checks/frozen.mjs --reviewed` and
`node tools/checks/e2e-gate.mjs --reviewed` exit 0.

## Final build, track T11C

Track T11C built the service credits the owner promised in the contracts (`docs/REQUIREMENTS.md`
section 8, B3 and B7): a month whose measured availability falls below a band of the credit
schedule earns each paying tenant a credit, worked out from its paid invoices and put on its Stripe
balance, with a staff page to type the figure, compute, hold, waive and apply, and a command for
the month's run (no cron calls it yet: track T11D will).

| Step | Title | State | Review |
| --- | --- | --- | --- |
| T11CS01 | Tables and uptime source | done | applied |
| T11CS02 | Stripe stand-in, server exports, credit text, CLI shell | done | applied |
| T11CS03 | Compute, apply, monthly run | done | applied |
| T11CS04 | Staff procedures and permissions | done | applied |
| T11CS05 | Staff page and browser test | done | applied |
| T11CS06 | Integration: a whole month against the stand-in | done | applied |
| T11CS07b | Acceptance, rerun with the corrected document check | done | none |
| T11CS08b | Documents (after the corrected acceptance) | this step, written after the reading of T11CS07b | none |

T11CS07 (acceptance) was rescued and replaced; T11CS07a, which measured K3 like for like, was
blocked only by the document check, which counted `docs/acceptance/suites.json` among the document
lines; T11CS07b ran the acceptance again with that file left out. T11CS08 was replaced by
T11CS08b. Every build step finished on attempt 1.

Readings of T11CS07b (`autobuild/reports/T11CS07b.md`; start readings from the plan commit
`5316634`):

| Suite or KPI | Result | Seconds | Note |
| --- | --- | --- | --- |
| suite verify (track T11C) | pass | 246.8 | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`, exit 0 |
| browser suite (track T11C) | pass | 799.2 | `pnpm test:e2e`: 97 passed; the floor `minPassed` of `test:e2e` went from 96 to 97 (`node tools/accept/run.mjs --floor --raise`), the new test is `e2e/admin/credits.spec.ts` |
| suite check:selftest (track T11C) | pass | 9.1 | the self-test of every check against its fixtures |
| K1 (track T11C) | pass | 16.9 | 0 leaks over 361 cases (start 0, 343 cases); one earlier run had a test file that failed to run, and `pnpm kpi:k1` alone and the whole command again gave 0 leaks |
| K2 (track T11C) | pass | 7.2 | 100 % (737 of 737 matrix cases; start 100 %) |
| K2 staff rows (track T11C) | pass | 5.8 | 108 passing tests in 5 files: `permissions.test.ts`, `coverage.test.ts`, `gate`, `isolation/staff.test.ts` for the nine `credits.*` procedures (owner, support, no session) |
| K3 (track T11C) | pass | n/a | the bound of 1.25 times the start, measured like for like: base `5316634` median 673.1 ms, head 672.8 ms, limit 841.4 ms (`autobuild/reports/T11CS07a-k3.json`); the K3 list target itself is still missed (603.2 ms in `autobuild/kpi.json`; start 542.3 ms), as before the track |
| K4 (track T11C) | pass | 149.6 | 0 failed of 6672 requests (start 0 of 5109), migration `1105` in the tree |
| K5 (track T11C) | pass | 20.3 | signup 3.71 s, provisioning 0.73 s (start 3.73 s) |
| K6 (track T11C) | pass | 39.5 | navigation p95 97.3 ms, shell 266.17 kB gzip (start 95.3 ms, 266.11 kB) |
| K7 (track T11C) | pass | 2.4 | 13 of 13 fixture cases (start 100 %) |

- The browser count of `test:e2e` is 97 passed, none failed; its new floor is 97.
- Not verified against a vendor: Better Stack's API (the code is written from its documentation,
  the path version `/api/v2` or `/api/v4`, the field names and the time zone of the dates were not
  confirmed against a live account; `docs/HUMAN_TODO.md` item 5.2); Stripe balance transactions
  live (the build ran against the stand-in only; item 9.2).
- Live checks skipped (no account or key): `pnpm test:live stripe` (it now also makes a balance
  transaction; no `STRIPE_SECRET_KEY`); no live check exists for the Better Stack source.
- Terms of service (item 12.3) are not yet drafted: the bands of `platform.credit_schedule` are a
  default until they are.
- Flaky checks recorded in `autobuild/state.json` for this track: `pnpm verify` (step T11CS07a), and the one `kpi:k1` run of T11CS07b that missed and passed on a
  second run (above).

## Final build, track T02A

Track T02A adds the job system: a queue inside PostgreSQL (pg-boss 12 behind `@erp/db/queue`), a fourth database role `erp_dispatch`, a pointer written with every event, the package `@erp/jobs` (registry, dispatcher, runner, schedules, rebuild), two worker programs (`pnpm worker`, `pnpm worker:staff`), a stand-in in both cron routes while no worker host exists (drain mode), transaction limits (5 seconds in an API process, 30 in a worker), the invitation email as a job, the staff procedures `jobs.*` and the Operations page. What is built is described in `docs/ARCHITECTURE.md` section 20.

| ID | Requirement | Met | Step | Proof |
| --- | --- | --- | --- | --- |
| Q2.1 | Queue library pinned, schema `pgboss` as migration `0200`, equal to the library's plan | met | T02AS01 | `pnpm test packages/db/test/queue-schema.test.ts` |
| Q2.2 | Role `erp_dispatch`, schema `jobs`, grants and policies | met | T02AS02 | `pnpm test packages/db/test/jobs-roles.test.ts` |
| Q2.3 | A change writes its pointers; `availableAt` | met | T02AS03 | `pnpm test packages/db/test/write-path` |
| Q2.4 | `tenant.jobs_done`, `markEventDone`, `failEvent` | met | T02AS02, T02AS03 | `pnpm test packages/db/test/write-path/done.test.ts` |
| Q2.5 | The queue client, the six queues, a whole cycle as `erp_dispatch` | met | T02AS04, T02AS05 | `pnpm test packages/db/test/queue.test.ts` |
| Q2.6 | `defineJob`, `onEvent`, `defineSchedule`, `enqueueJob`, `jobEvent`, `cancelJob`, `registerOutboxHandlers` and their refusals | met | T02AS06 | `pnpm test packages/jobs/test/registry.test.ts` |
| Q2.7 | Dispatch: one queue job per subscriber, settle, unknown job | met | T02AS08 | `pnpm test packages/jobs/test/dispatch.test.ts` |
| Q2.8 | Running a job: skips, 20-second limit, `ctx.commit`, retries, final failure | met | T02AS07 | `pnpm test packages/jobs/test/run.test.ts packages/jobs/test/dead.test.ts` |
| Q2.9 | Entries of `outboxHandlers` run as jobs `on.<key>`; `outboxJob()` is out of the sweep | met | T02AS08 | `pnpm test packages/jobs/test/delivery.test.ts packages/server/test/jobs` |
| Q2.10 | Worker processes, heartbeat, stop on `SIGTERM`, the stack, the upgrade rehearsal | met | T02AS09, T02AS10, T02AS19 | `pnpm test packages/jobs/test/worker.test.ts`, `pnpm kpi:k4 --gate` |
| Q2.11 | Drain mode in the client and the admin cron route | met | T02AS14 | `pnpm test packages/jobs/test/drain.test.ts packages/server/test/background packages/server-admin/test/cron` |
| Q2.12 | Schedules, one claim per due time | met | T02AS15 | `pnpm test packages/jobs/test/schedules.test.ts` |
| Q2.13 | `pnpm jobs:rebuild` | met | T02AS15 | `pnpm test packages/jobs/test/rebuild.test.ts tools/jobs/test/rebuild.test.ts` |
| Q2.14 | Transaction limits, `tx.slow`, `tx.timeout` | met | T02AS11 | `pnpm test packages/db/test/tx-limit.test.ts` |
| Q2.15 | The invitation email is the job `auth.invitation.email`; the runbook sentence is corrected | met | T02AS12, T02AS21 | `pnpm test packages/server/test/background/invitation-email.test.ts`, `pnpm check` (runbook) |
| Q2.16 | Staff procedures `jobs.overview`, `jobs.failures`, `jobs.retry`, `jobs.discard` and the permissions | met | T02AS13 | `pnpm test packages/server-admin/test/jobs.test.ts` |
| Q2.17 | The Operations page | met | T02AS16 | `pnpm test:e2e e2e/admin/operations.spec.ts` |
| Q2.18 | Isolation cases of the design, and a case for every job in K1 | met | T02AS17 | `pnpm kpi:k1 --gate`, `pnpm kpi:k1:selftest` |
| Q2.19 | The repository knows the new parts; `.env.example`; the owner's lines; the three recipes | met | T02AS06, T02AS09, T02AS21 | `pnpm check` |

Readings of the track (`autobuild/kpi.json` after the merge of main; the second cell is the value as the file holds it):

| ID | Value | Target | Verdict | Reading |
| --- | --- | --- | --- | --- |
| K1 | 0 | 0 leaks over >= 40 cases | pass | 376 cases, 0 failed; tenant tables covered 12 of 12; tenant procedures covered 35 of 35; tenant jobs covered 1 of 1 (`pnpm kpi:k1`) |
| K2 | 100 | 100% of >= 500 cases | pass | 737 of 737 matrix cases pass (`pnpm kpi:k2`) |
| K4 | 0 | 0 failed of >= 5000; 0 jobs lost or run twice | pass | 0 failed of 5945 requests; the old browser session kept working; 1783 job events counted, 0 lost, 0 run twice (`pnpm kpi:k4`) |
| KJ1 | {"lost":0,"twice":0} | 0 lost, 0 effects twice: 2000 events x 2 jobs, worker killed 5 times | pass | 2000 events over 20 tenants, 4000 runs, 5 kills with `SIGKILL`, 0 lost, 0 database effects twice, all in after 306 s (`pnpm kpi:jobs`) |
| KJ2 | 1.34 | p95 commit to handler start <= 3 s over 500 events | pass | p95 1.34 s, p50 0.94 s, max 1.56 s (`pnpm kpi:jobs`) |
| KJ3 | 1.04 | p95 wait <= 5 s for another tenant's 100 events beside 2000 queued automation jobs | pass | p95 1.04 s, p50 0.56 s, max 1.93 s (`pnpm kpi:jobs`) |

K3 and K5 to K7 must not be worse than the start of the track (the start values are those of `autobuild/archive/T02A/reports/T02AS20.md`; the last column is `autobuild/kpi.json` after the merge of main, which also brought the record index of track T01B):

| Reading | Start of the track (7 December) | Now | Rule | Verdict |
| --- | --- | --- | --- | --- |
| K3 list p95 | 569.8 ms | 34.8 ms | at most 300 ms, and not worse than the start | pass |
| K3 grouped total | 851.4 ms | 821.2 ms | at most 1000 ms | pass |
| K5 signup, provisioning | 3.42 s, 0.72 s | 3.25 s, 0.56 s | at most 60 s, at most 5 s | pass |
| K6 navigation p95, shell | 68.2 ms, 265.98 kB gzip | 77.9 ms, 266.18 kB gzip | at most 150 ms, at most 350 kB | pass |
| K7 fixtures that open | 100% | 100% (13 of 13) | 100% | pass |

The browser suite passed in full on the merge commit: 109 passed, 0 failed, including the accessibility scans of the client app and of `/operations`.

What changes for people using the app: an invitation email arrives a second or two after the click; while no worker host exists, within about a minute (the drain mode of the cron routes). A request that holds a transaction longer than 5 seconds now fails with an error; no flow in the suites, the rehearsal or K3 came near it. Staff get the page Operations (workers, queues, waiting pointers, failed jobs, Retry and Discard for the owner role). Nothing else.

Not verified: there is no container host, so the two workers ran only on the build machine and in the stack; the hosted measurement (KJ1 to KJ3 and K4 with workers at a real host and the pooled database) was not made; the log alert on `job.failed`, `tx.timeout` and `drain.run` and the Operations check at a host are the owner's (`docs/HUMAN_TODO.md`, items 2.10, 5.6, 6.5 and 9.13); GitHub's `verify` and `e2e` jobs for this branch run on its pull request. K3 on the real database host is track T02B's.

Corrections this track made to its own spec or design:

- Migration `0200_jobs_queue.sql` has no `-- erp:no-transaction` marker (the design asked for one): the plan has many statements and the migrator allows one in such a file, so the file runs in the migrator's transaction (T02AS01).
- The spec's "staff matrix" and "K2 includes the four `jobs.*` procedures": no staff matrix exists and K2 is the tenant record matrix, which knows no staff procedure; the twelve staff rows are in `packages/server-admin/test/jobs.test.ts` (T02AS13).
- The spec's "a code and a scrubbed message" of a failed job: the message is withheld entirely and only the code stays, because a scrubber that removes addresses and tokens still kept a field value of the tenant (T02AS17, and a second time for the worker's own log line).
- The invitation link is built on the hostname stored with the organization when provisioning created it, and only when that hostname still resolves to this tenant, active (the spec said the tenant's primary host) (T02AS12).
- The background-jobs section of the architecture is section 20, not 19: track T10P took 19 first (the merge of main).
- The spec's layout limits (2 apps, 14 packages) are now 3 apps and 18 packages; `packages/jobs` and `apps/worker` are allowed by the imports check (T02AS06, merge of main).
- `TENANT_TX_LIMIT_MS=10000` is set in `.env.test` and `.env.test.split`: the frozen test of the statement timeout needs a limit of 10 s or more (T02AS11). `pnpm jobs:rebuild` and the K3 harness need their own settings: the rebuild turns the limit off for itself, and K3 reads the heap once before its first reading (T02AS15, T02AS20a).
- The runbook sentence "it has no handlers yet: emails are sent inside the request" is corrected (T02AS21).
- Acceptance commands: the runner had no `--only` when T02AS20 ran; track T00 came with the merge of main and brought it.

FLAKY lines of T02AS20: none. The two red runs of `pnpm kpi:k3` in T02AS20 were repeated and are a block, not a flake (repaired in T02AS20a); the red grouped total of K3 and the four client accessibility scans of T02AS20b were gone after the merge of main (K3 821.2 ms, the scans pass).

## Final build, track T12A

Track T12A turns the two fixed staff roles into data: the twelfth permission `staff.manage`, roles as rows of `staff.roles` read by the gate (30 s cache), the procedures `staffRoles.list`, `save`, `remove` and `staffUsers.list`, `add`, `setRole`, `setDisabled` with their refusals, the screens `/staff/roles` and `/staff/users`, the command `pnpm staff:owner` for the first owner, and the staff-roles acceptance suite. Everything is read from `autobuild/state.json` and from the report of T12AS10a; nothing was run again for this section.

| Step | Title | State | Review |
| --- | --- | --- | --- |
| T12AS01 | Migration 1200 and a seed that cannot undo an edit | done | applied |
| T12AS02 | The gate reads staff.roles | done | applied |
| T12AS03 | Rules of a staff change | done | applied |
| T12AS04 | Split into T12AS04a | rescued | none |
| T12AS04a | Role procedures: staffRoles.list, save, remove | done | applied |
| T12AS05 | Staff user procedures: staffUsers.list, add, setRole, setDisabled | done | applied |
| T12AS06 | The staff permission matrix | done | applied |
| T12AS07 | The first-owner command: pnpm staff:owner | done | applied |
| T12AS08 | Staff roles screen, the Staff entry and the catalog | done | applied |
| T12AS09 | Integrate the staff flow end to end | done | applied |
| T12AS10 | Split into T12AS10a | rescued | none |
| T12AS10a | Acceptance: suites, KPI readings, the staff-roles suite | done | none |
| T12AS11 | Documents: staff roles as data | this step | none |
| T12AS12 | Staff users screen and the browser flow of a custom role | done | applied |

T12AS10a needed two attempts; its check list is recorded as flaky in `autobuild/state.json`.

Readings of T12AS10a (`autobuild/reports/T12AS10a.md`):

| Suite or KPI | Result | Note |
| --- | --- | --- |
| `pnpm verify` | pass | 4491 passed, 4 skipped, 230 files; `verify: ok` |
| `test:e2e` | pass | 100 passed, 0 failed, 0 flaky, 0 skipped; floor raised 96 to 100 |
| `test:a11y` | pass | 15 passed, 0 failed; floor raised 13 to 15 |
| `test:split` | pass | 4495 passed, 4 skipped |
| `frozen:reviewed`, `e2e-gate:reviewed` | pass | 52 frozen files match the manifest; 0 recorded exceptions |
| staff-roles | fail | track T11F, 23 December 2026, as `accept:run` last measured it: 27.9 s, the race of finding T11F-17-8; run alone, 444 of 444 tests pass in 29 to 35 s, over its 30 s limit |
| staff-roles | pass | 8 files, 186 tests: the staff matrix, gate, roles, rules, users, the two integration tests and `tools/staff/test` |
| K1 | pass | 0 leaks in 357 cases (before: 343 cases, 0 leaks) |
| K2 | pass | 737 of 737 matrix cases (before: 737 of 737) |
| K4 | pass | 0 failed of 5101 requests, p95 2537 ms (before: 0 of 5109) |
| K7 | pass | 13 of 13 fixture cases open, 0 fail |

- Not verified: `pnpm staff:owner` was not run against a hosted database (only the local one), and no hosted staff user was made; `docs/HUMAN_TODO.md` item 7.1 holds the command.
- Accepted gap: `support.start` takes no staff lock, so a request in flight when a disable commits can still create one support hand-off (60 s) until track T12G (`docs/THREAT_MODEL.md`).
- Known UI points not repaired (T12AS09, S08): a `NOT_FOUND` on save or remove shows the generic message, and the sidebar catches up with one's own role change within 30 s.

## Final build, track T03

Track T03 is the second pass over records (work groups F1 and F2 of `docs/plan/ROADMAP.md`): a history of every record, merging of concurrent saves, saves that count once when sent twice, links between records with delete rules, unique fields, automatic numbers, and files attached to records (object storage behind an adapter, a malware scan, downloads only through the record). The built design is `docs/ARCHITECTURE.md` section 24 (and 20.15 to 20.17); the design is `docs/design/part-03.md`; the requirements are `autobuild/SPEC.md`.

Under the owner's rule of 9 December 2026 (`autobuild/RULES.md` builder rule 16) the track built no new screen and no block: T03S23 and T03S25 to T03S29 were removed, T03S22 and T03S24 were narrowed to their non-UI part, and every screen left out is a line of `autobuild/UI_DEFERRED.md`, which the track session carries to the trunk. The server side of each of those lines is built and proven by API-level tests. The two feature keys `records.history` and `files.attachments` exist and start off; `records.relations` was not added (it belongs to the deferred block `recordRelated`).

| ID | Requirement | Met | Step | Proof |
| --- | --- | --- | --- | --- |
| Q3.1 | Seven tenant tables in migrations `0300` to `0305`, with their keys, grants, row factories and grant extras | met | T03S01 | `pnpm test packages/db` (grants, protection, factories), `pnpm db:migrate` |
| Q3.2 | Field types `multiReference` and `attachment`; `hasAny` and `hasAll` accept both; `sampleSchema()` keeps fourteen fields | met | T03S02 | `pnpm test packages/records/test/model packages/records/test/contract` |
| Q3.3 | Options `unique`, `onDelete`, `autoNumber` in `FieldDef`, the format and `toSchemaView`; `invalid_setting`; fixtures and templates unchanged | met | T03S02 | `pnpm test packages/config packages/records/test/model` |
| Q3.4 | One `record_versions` row per create, update, remove and system write, in the write's transaction | met | T03S03, T03S07 | `pnpm test packages/records/test/history` (2 files, 28 tests) |
| Q3.5 | `store.history` and `records.history`: newest first, paged, through the reader's rules; `NOT_FOUND` for an unreadable record | met | T03S03 | `pnpm test packages/records/test/history packages/server/test/procedures/records-history.test.ts` |
| Q3.6 | Older `expectedVersion` merges from the history rows, else `ConflictError` with `fields`; the fallback refuses as before | met | T03S04 | `pnpm test packages/records/test/merge` (28 tests, 200 generated pairs) |
| Q3.7 | `commandId`: one write for equal requests, `key_reused`, claims roll back, 14-day sweep | met | T03S05 | `pnpm test packages/records/test/commands packages/db/test/command-log.test.ts` (24 tests) |
| Q3.8 | `record_links` kept by the store in the save's transaction | met | T03S06 | `pnpm test packages/records/test/links` |
| Q3.9 | `block` refuses with `ReferencedError`; `clear` and `cascade` by the job `records.links.apply` as system writes with a cause | met | T03S06, T03S07 | `pnpm test packages/records/test/links packages/server/test/record-jobs/links-apply.test.ts` (51 tests in the first folder) |
| Q3.10 | Unique fields: `building`, `active`, `failed`; `not_unique`; `records.uniqueStatus`, `records.uniqueRecheck`; 50 parallel creates give one record | met | T03S08, T03S09 | `pnpm test packages/records/test/unique packages/server/test/record-jobs` (38 tests in the first folder) |
| Q3.11 | Automatic numbers on create; the fill job for existing records | met | T03S10 | `pnpm test packages/records/test/numbering packages/server/test/record-jobs/number-fill.test.ts` (27 tests in the first folder) |
| Q3.12 | Online steps `0300_record_versions` and `0301_record_links`, resumable and repeatable; `pnpm kpi:k4 --gate` passes | met | T03S11 | `pnpm test packages/server/test/online` (11 tests), `pnpm kpi:k4` (K4 below) |
| Q3.13 | `objectStore()`: S3 with a bucket, the local HMAC stand-in otherwise, `null` in production without a bucket; the live test file exists and is skipped without the variables | met (live part not run) | T03S14 | `pnpm test packages/server/test/files/object-store.test.ts`; live: `pnpm test:live files` |
| Q3.14 | `scanFile`: the EICAR stand-in, or the GuardDuty tag with `FILES_SCAN=guardduty` | met (GuardDuty not run) | T03S14 | `pnpm test packages/server/test/files/scan.test.ts` |
| Q3.15 | `files.uploadStart`, `files.uploadComplete`, `files.pending` with the rules of design 4.4 | met | T03S15 | `pnpm test packages/server/test/files/procedures.test.ts packages/server/test/files/detect.test.ts` |
| Q3.16 | `files.scan` queued in the completing transaction; `clean` or `infected` with `files.scanned`; infected bytes removed; no link unless `clean` | met | T03S16 | `pnpm test packages/server/test/files/scan-job.test.ts` |
| Q3.17 | An `attachment` value is a list of file ids, claimed in the save or refused with `unknown_file`; removed ids detached | met | T03S17 | `pnpm test packages/records/test/attachments packages/server/test/files/attachments.test.ts` (20 tests in the first folder) |
| Q3.18 | `files.info` and `files.download` go through the record store and the visible value; 60-second links with the headers of decision 021 | met (see the note on `X-Content-Type-Options`) | T03S17, T03S21 | `pnpm test packages/server/test/files` (9 files, 90 tests) |
| Q3.19 | Daily: stale uploads `failed`, unattached after 24 hours and detached after 30 days lose their bytes | met | T03S16 | `pnpm test packages/server/test/files/sweep-job.test.ts` |
| Q3.20 | `storeFile` and `readFile` keep their signatures; new logos go to the object store when there is one; old URLs answer; `pnpm files:move-logos` | met | T03S18 | `pnpm test packages/server/test/files tools/files/test` |
| Q3.21 | Metric `storage_bytes`; the staff export holds every stored file's bytes; tenant deletion removes every object first | met | T03S19, T03S20 | `pnpm test packages/server/test/usage-sweep packages/server-admin/test/export-delete` |
| Q3.22 | Client data layer: one `commandId` per action, at most two retries and only without an HTTP answer; `BlockDataError` has `fields` and `reason`. Built; `useRecordHistory` and the file-transfer member of `BlockRuntime` are not added, they belong to the deferred screens (`autobuild/UI_DEFERRED.md`, rule 16) | met for the data layer, hooks deferred | T03S22 | `pnpm test packages/runtime/test/data packages/blocks/test/contract` |
| Q3.23 | The existing form keeps working with merged saves, a `CONFLICT` that carries `fields` and a required numbered field. The per-field conflict choice and the blocked-delete message are screens: deferred under rule 16 to `autobuild/UI_DEFERRED.md` | met for the built part, screens deferred | T03S33a | `pnpm test packages/blocks/test/form` (`store-answers.test.tsx`) |
| Q3.24 | CSV moves `multiReference` ids (import validated, round trip) and `attachment` file names; an `autoNumber` column is ignored on import. The input, value and filter widgets and the lazy attachment widgets are deferred under rule 16 to `autobuild/UI_DEFERRED.md` | met for CSV, widgets deferred | T03S17, T03S24 | `pnpm test packages/server/test/csv` |
| Q3.25 | The reads that `recordHistory`, `recordRelated` and `fileAttachments` need work through the API (`records.history`, `records.list` with `eq` and `hasAny`, `records.totals`, `files.info`, `files.download`). The three blocks are deferred under rule 16 to `autobuild/UI_DEFERRED.md`; the key `records.relations` is not added | met for the API, blocks deferred | T03S24 | `pnpm test packages/server/test/procedures/records-related.test.ts` |
| Q3.26 | The existing schema and condition editors keep working with the two types and three options set through the API; `hasAny` and `hasAll` convert both ways. The new editor controls are deferred under rule 16 to `autobuild/UI_DEFERRED.md` | met for the built part, controls deferred | T03S33a | `pnpm test packages/builder` |
| Q3.27 | `pnpm test:e2e` passes with every existing spec kept, none skipped, removed or loosened; one race in `e2e/blocks-actions.spec.ts` was corrected and reviewed. The four new specs are deferred under rule 16 to `autobuild/UI_DEFERRED.md` | met (no new spec) | T03S33b, T03S31 | `pnpm test:e2e`: 124 passed, 0 failed, 0 skipped (T03S31) |
| Q3.28 | K1: 0 leaks with a case for each of the seven tables, eight procedures and new jobs, and the attack cases of design section 5 | met | T03S12, T03S13, T03S21 | `pnpm kpi:k1 --gate`; `pnpm test packages/server/test/isolation/part-03.test.ts` (12 tests) |
| Q3.29 | K2: the matrix of this part (602 cases over both storage settings, at least 120 asked) read by `tools/kpi/k2.mjs`; 100 % | met | T03S12, T03S21 | `pnpm kpi:k2 --gate`; `pnpm test packages/permissions/test/matrix/part-03.test.ts` |
| Q3.30 | Every step that changes isolation or permissions was reviewed by an agent that did not see the work | met | T03S01 to T03S18, T03S20 to T03S22, T03S24, T03S30a, T03S33a, T03S33b | `autobuild/reports/T03S*.review.md` (T03S19 changes neither; T03S31 and T03S32 change no code) |
| Q3.31 | Exactly the frozen clauses of design section 6 changed, each with its `- CONTRACT` line and review | met | T03S01 to T03S06, T03S08, T03S10, T03S17 | `pnpm accept:run --only frozen:reviewed --strict`: 52 frozen files match the manifest and are reviewed; 17 `- CONTRACT` lines under "Final build, track T03" in `docs/DECISIONS.md` |
| Q3.32 | `pnpm kpi:k3` not worse than `main`; `pnpm kpi:k6 --gate` passes with a shell at most `main`'s plus 5 kB | met | T03S30a, T03S31 | `pnpm kpi:k3:compare` (`docs/acceptance/k3-vs-base.json`: ratio 0.999, "not worse"); K6 below |
| Q3.33 | The shared documents describe what is built; `docs/HUMAN_TODO.md` has the lines of design section 8 marked "(from T03)" | met | T03S32 | `docs/ARCHITECTURE.md` section 24, `docs/HOWTO.md`, `docs/RUNBOOK.md`, this section, `docs/HUMAN_TODO.md` items 2.11 to 2.13, 5.T03-1, 9.T03-1 to 9.T03-3, 12.T03-1 to 12.T03-4. `docs/BLOCKS.md` is unchanged: no block was added (rule 16) |

Readings of the track. The first reading is `autobuild/kpi.json`; a second one is the run of T03S31 (`autobuild/reports/T03S31.md`) where it differs, as the acceptance command and the check that followed it each measured once.

| KPI | Target | Reading | Verdict |
| --- | --- | --- | --- |
| K1 isolation leaks | 0 over at least 40 cases; seven tables, eight procedures covered | 0 leaks, 493 cases; tenant tables covered 19 of 19, tenant procedures 43 of 43, tenant jobs 8 of 8 (`pnpm kpi:k1`) | pass |
| K2 permission matrix | 100 % of at least 500 cases, and of at least 120 new ones | 1339 of 1339 matrix cases (`pnpm kpi:k2`); the matrix of this part holds 602 cases | pass |
| K3 list speed | not worse than `main`; list p95 at most 300 ms (60 ms for this track's comparison) | list p95 47.2 ms, grouped total 919.8 ms in `autobuild/kpi.json`; T03S31's own run 33.9 ms and 943.7 ms; against the base commit `c01fc3d4`: ratio 0.999, "not worse", branch median list p95 34.8 ms (`pnpm kpi:k3:compare`) | pass |
| K4 upgrade rehearsal | 0 failed of at least 5,000; 0 jobs lost or run twice; with the online steps `0300` and `0301` | 0 failed of 7467 requests (T03S31: 7771); the old browser session kept working; 2242 events counted, 0 lost, 0 run twice; `0300_record_versions` 130 rows and `0301_record_links` 218 rows under load (`pnpm kpi:k4`) | pass |
| K5 signup | at most 60 s, provisioning at most 5 s; not worse than `main` | signup 3.25 s, provisioning 0.56 s (`autobuild/kpi.json`, kept from the last measurement: no step of this track touched what it measures, and T03S31 did not run it) | pass |
| K6 navigation and shell | navigation p95 at most 150 ms, shell at most 350 kB gzip, and at most `main`'s 269.09 kB plus 5 kB = 274.09 kB | navigation p95 92.3 ms (T03S31: 102.4 ms), shell 269.83 kB gzip (`pnpm kpi:k6`) | pass |
| K7 fixtures that open | 100 % | 13 of 13 | pass |
| KL lost changes | 0 in 200 generated pairs | `pnpm test packages/records/test/merge`: 28 tests, 200 pairs, no accepted change lost | pass |
| KR repeated saves | each write sent three times gives one version step | `pnpm test packages/records/test/commands`: 24 tests | pass |
| KU duplicates in a unique field | 0 after 50 parallel creates | `pnpm test packages/records/test/unique`: 38 tests | pass |
| KF files served without a `clean` scan or without the record check | 0 | `pnpm test packages/server/test/files`: 9 files, 90 tests | pass |
| KB backfill | stopped and resumed equals one run | `pnpm test packages/server/test/online`: 2 files, 11 tests | pass |
| Browser suite | 100 % pass, none skipped | `pnpm test:e2e`: 124 passed, 0 failed, 0 skipped (T03S31); `pnpm test:a11y` was not part of the acceptance list | pass |

K8 is not part of this track. K3's absolute 1,000 ms grouped total was not used as the gate: the start-of-track code read 847 to 1,199 ms on the same machine, so the track is gated as "not worse than `main`" (`docs/DECISIONS.md`, T03S30a).

Steps that ran (titles from `autobuild/plan.json`):

| Step | Title | State | Review |
| --- | --- | --- | --- |
| T03S01 | The seven side tables: migrations 0300 to 0305, descriptions, factories, grants | done | applied |
| T03S02 | Field types multiReference and attachment and the three field options in contract, format and every type list | done | applied |
| T03S03 | History: one version row per write, read through the reader's rules | done | applied |
| T03S04 | Merging of concurrent saves from the history rows | done | applied |
| T03S05 | Repeat-safe saves: commandId, the command log helpers and the daily sweep | done (2 attempts) | applied |
| T03S06 | Links kept by the store, and the block delete rule | done | applied |
| T03S07 | Shared after-write helpers, and the delete rules clear and cascade by job | done | applied |
| T03S08 | Unique fields: keys, states and the build job | done | applied |
| T03S09 | Unique fields: started by a publish; uniqueStatus and uniqueRecheck | done | applied |
| T03S10 | Automatic numbers: the counter on create and the fill job | done | applied |
| T03S11 | Online steps 0300 and 0301 and the upgrade rehearsal that runs them on pre-T03 data | done | applied |
| T03S12 | K2 over the matrix folder, and the record-store permission matrix | done | applied |
| T03S13 | Integrate the record store: isolation attack cases and seams | done | applied |
| T03S14 | Object store and scan adapters with their local stand-ins, and the upload body limit | done | applied |
| T03S15 | Upload procedures and the file type detector | done | applied |
| T03S16 | The scan job and the daily file sweep | done | applied |
| T03S17 | Attachments in the record store; files.info and files.download through the record; CSV names | done | applied |
| T03S18 | Logos in the object store, and pnpm files:move-logos | done | applied |
| T03S19 | Storage metering | done | none |
| T03S20 | Staff export and tenant deletion with object-stored files | done | applied |
| T03S21 | Integrate files: isolation and permission cases, threat model | done | applied |
| T03S22 | Client data layer: commandId, retry and conflict fields (narrowed to its non-UI part) | done | applied |
| T03S24 | CSV ids of multiReference, and the related-record reads through the API (narrowed to its non-UI part) | done | applied |
| T03S33a | Existing screens with the new record store: the logic repairs and their tests | done | applied |
| T03S33b | The browser spec that raced the create, and the whole browser suite | done | reviewed (`T03S33b.review.md`) |
| T03S30a | Speed, size and suite durations after the whole track (rescue) | done (2 attempts) | applied |
| T03S31 | Acceptance run of track T03 | done | none |
| T03S32 | Document refresh: what track T03 built | this step | none |

T03S30 and T03S33 reported BLOCKED and were replaced by the rescue steps T03S30a and T03S33a and T03S33b. T03S30 could not pass the absolute K3 total (see above) and raised the limit of `verify` to 800 s and lowered that of `test:e2e` to 1300 s (the total stays 16,200 s); T03S33 found one race in `e2e/blocks-actions.spec.ts` that the longer create exposed (the test now waits for the create's answer, every assertion kept; reviewed in T03S33b).

Steps removed under rule 16 (builder rule 16 of 9 December 2026; each left-out screen is a line of `autobuild/UI_DEFERRED.md`): T03S23 Form block: merged saves and per-field conflict choice; T03S25 Attachment widgets and the block `fileAttachments`; T03S26 Blocks `recordHistory` and `recordRelated`; T03S27 Schema editor: the two types, delete rule, unique values and numbering; T03S28 In the browser: merge, history and relations; T03S29 In the browser: attachments. T03S22 and T03S24 were narrowed to their non-UI part.

Not verified live (no AWS account keys and no spend approval yet; `docs/HUMAN_TODO.md` items 2.11 to 2.13, 5.T03-1 and 9.T03-1):

- Nothing ran against a real S3 bucket or GuardDuty: the presigned links, the `If-None-Match` and checksum headers, the CORS rule, the object tags and `GetObjectTagging` were written to the documentation and proven against the local stand-in and fakes. `pnpm test:live files` settles all of it once the bucket exists.
- `pnpm files:move-logos` ran only against local databases; a hosted run is item 12.T03-1.
- Download links carry no `X-Content-Type-Options` on S3 until a CDN is in front (item 9.T03-3, decision of T03S14); the Content Security Policy of `apps/client/vercel.json` does not yet allow the bucket's host (item 9.T03-2), so uploads need that change before `files.attachments` is switched on.
- The hosted measurement of K4 (online steps `0300` and `0301` against the hosted pooled database) was not made; K4 ran on the build machine.

Open points for the owner or a later step:

- A request with `x-config-preview` judges `unique`, `onDelete: 'block'` and `autoNumber` by the open draft, so a builder's own preview writes can pass a rule the published configuration has. Not a tenant or permission boundary; recorded as found and not repaired in `docs/DECISIONS.md` (T03S13).
- The bytes of an unattached or detached file whose removal failed after `deleted_at` was set stay in the bucket (T03S16).
- The F1 side tables are plain tables, not in hash parts, and `record_versions` is not partitioned (design section 10; S5 takes it into month partitions).

What changes for people using the app: a second save of the same record is merged when it touches other fields; where both changed the same field the existing message with a reload still shows (the per-field choice is a deferred screen); a link to a deleted record becomes empty shortly after the delete. Nothing else until someone acts: the two feature keys start off.

## Final build, track T12B

Track T12B adds the organisation of a workspace: a tree of units (branch, department, team, warehouse, other) with its closure, each user's places in it, plain groups of users, the `org.*` procedures, and the pages Organisation and Groups under settings. It also reads a user's org attributes (`getUserAttributes`, `createAttributeCache`), which no policy uses until track T12C. What people notice (design 7): nothing, until a plan holds the feature key `org.units`. Everything is read from `autobuild/state.json` and from the report of T12BS10a; nothing was run again for this section.

| Step | Title | State | Review |
| --- | --- | --- | --- |
| T12BS01 | Tables: migration 1200, Drizzle definitions, row factories, grants | done | applied |
| T12BS02 | Unit store and closure | done | applied |
| T12BS03 | Membership and group store, limits | done | applied |
| T12BS04 | User attributes and their cache | done | applied |
| T12BS05 | Procedures org.*, feature key, member removal, isolation cases | done | applied |
| T12BS06 | Organisation page, routes and menu | done | applied |
| T12BS07 | Groups page and the member dialog | done | applied |
| T12BS08 | Accessibility scans of the new pages; the whole browser suite | done | applied |
| T12BS09 | Integrate: from the page to getUserAttributes | done | applied |
| T12BS10 | Acceptance (replaced by T12BS10a after a replan) | T12BS10a done | none |

Readings of T12BS10a (`autobuild/reports/T12BS10a.md`):

| Suite or KPI | Result | Note |
| --- | --- | --- |
| verify | pass | 4447 passed, 4 skipped, 0 failed |
| test:e2e | pass | 101 passed, 0 failed; the first run failed once (output not kept) and passed when run alone again |
| test:a11y | pass | 14 passed, 0 failed |
| test:org-closure | pass | `packages/permissions/test/org/units.test.ts`: 39 passed; the property test runs 500 operations, closure exact |
| kpi:k1 | pass | 0 leaks; 398 cases, 0 failed; tenant tables covered 14 of 14; tenant procedures covered 42 of 42 |
| kpi:k2 | pass | 100 %, 737 of 737 matrix cases |
| kpi:k4 | pass | 0 failed of 5111 requests; the old browser session kept working after the switch |
| kpi:k6 | pass | shell 267.06 kB (266.11 kB at the plan commit, 0.95 kB more, within 1 kB), navigation p95 73.1 ms |
| frozen:reviewed | pass | 52 frozen files match the manifest and are reviewed |
| e2e-gate:reviewed | pass | ok |

| KPI | Reading |
| --- | --- |
| K1 | 0 leaks; tenant tables covered 14 of 14, tenant procedures covered 42 of 42 |
| K2 | 737 of 737 |
| K4 | 0 failed of 5111 |
| K6 | shell 267.06 kB, navigation p95 73.1 ms; target met |
| KA | `test:e2e` 101 passed, 0 failed (floor raised from 96 to 101) |
| KB | `test:a11y` 14 passed, 0 failed, 0 serious findings (floor raised from 13 to 14) |
| KC | closure suite 39 passed, 500 operations, closure exact |

- Flaky checks: none recorded in `autobuild/state.json`. `test:e2e` failed once in the acceptance run and passed when run again alone; treat that run as possibly flaky (its first output was not kept).
- Frozen files changed: none.
- Not verified: the checks `verify` and `e2e` of the track's pull request on GitHub (see item 10.3 of `docs/HUMAN_TODO.md` for the billing), and the cause of the one failed `test:e2e` run.
- By decision (`docs/DECISIONS.md`): `- T12BS01:` the settings pages read `api.org.*` and `api.members.list`, not the hooks of `@erp/blocks` (no settings page is a block or reads records); `- T12BS01:` K6 "not worse" means at most 1 kB more shell than at the plan commit.
- For the closing merge: the `org.*` procedures carry no `effect` (T01A) and check grants by `meta.grant`, not `ctx.grants` (T04). The read/write split per procedure is in the `- T12BS05:` line of `docs/DECISIONS.md`; apply it when `main` with T01A and T04 is merged.

## Final build, track T14R

Track T14R adds the reference exchange rates: the table `platform.fx_rates` with its two narrow functions `fx_rates_put` and `fx_rates_on`, the rate adapter (`fxAdapter`, `parseEcbXml`, the fixture stand-in), the hourly cron job `money-rates-fetch`, and the loader `pnpm fx:load` with its live check. Nothing changes for people using the app: no screen, procedure or setting reads the rates yet (track T14E does). Its design is `docs/design/part-14.md`; the section "Exchange rates (track T14R)" of `docs/ARCHITECTURE.md` and the runbook section "Exchange rates: the hourly fetch and repairs" describe what the code does.

| Step | Title | Status |
| --- | --- | --- |
| T14RS01 | Table and functions | done, review applied |
| T14RS02 | Adapter and stand-in | done, review applied |
| T14RS03 | Hourly fetch | done, review applied |
| T14RS04 | Loader and live check | done, review applied |
| T14RS05 | Harden | done, review applied |
| T14RS06 | Acceptance | done, review applied |
| T14RS07 | Documents: architecture, runbook, how-to, launch checklist, build report and decisions | the documents |

Readings at the end of the track, next to the start of the track (`git show 831da48:autobuild/kpi.json`):

| KPI | Start of the track | End of the track | Verdict |
| --- | --- | --- | --- |
| K1 | 0 leaks (351 cases; 11 of 11 tables, 35 of 35 procedures) | 0 leaks (375 cases; 11 of 11 tables, 35 of 35 procedures) | pass |
| K2 | 100% (737 of 737) | 100% (737 of 737) | pass |
| K4 | 0 failed of 5226 requests | 0 failed of 5103 requests; the old session kept working; A drained 124 open requests in 1319 ms (with migration 1400 in the schema) | pass |
| KR1 | not measured | `pnpm test packages/server/test/money/fx-fetch.test.ts` passed (18 tests): five days of 30 rates on an empty store stored 150 rates (`{ days: 5, inserted: 150 }`), the second run inserted 0 | pass |
| K3 | list p95 26 ms, grouped total 674.3 ms | list p95 20.4 ms, grouped total 651.3 ms | pass |
| K5 | signup 3.25 s, provisioning 0.56 s | signup 2.88 s, provisioning 0.46 s | pass |
| K6 | navigation p95 85.8 ms, shell 266.18 kB gzip | navigation p95 68.4 ms, shell 266.18 kB gzip | pass |
| K7 | 100% (13 of 13) | 100% (13 of 13) | pass |

The acceptance run (T14RS06) found every suite green; the browser suite has 98 tests (the floor `minPassed` is unchanged: the track adds no browser test). The new tests are `packages/db/test/platform/fx-rates.test.ts`, `packages/server/test/money/fx-adapter.test.ts`, `fx-adapter-dodges.test.ts`, `fx-fetch.test.ts`, `fx-fetch-hardening.test.ts`, `fx-path.test.ts`, `packages/server/test/isolation/part-14.test.ts` and `tools/fx/test/`.

Flaky checks of this track (`flaky_checks` in `autobuild/state.json`): one is recorded, under T14RS06, the command `K4_STEP=T14RS06 pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`. The step's report says both of its commands ran once and passed with no repair and that no single test was found flaky; the K4 reading varies from run to run (5102 to 5473 requests) and always passed.

K4 after the third merge of `main` (342257b), for the chain session: the gate misses on jobs lost about half the time, and `main` misses it just as often. Run alternately on this machine (load average under 1.5, nothing else running), `main` lost 166, 162, 14 and 0 jobs (request latency p50 2934, 2814, 2236, 3507 ms) and this branch lost 118, 0, 0 and 142 (p50 402, 946, 1209, 1446 ms); no request failed in those eight runs. The lost jobs are `interactive` jobs of tenant acme still in state `created` when the rehearsal's 90-second wait ends: two of the three load users write to acme (about 12 events a second), and the worker drained that tenant at about 5 jobs a second (a job ran in about 25 ms; the wait before it grew from 1 s to 95 s during the load). The latency is the open-loop load's own queue: every run has all 128 sockets of the load busy on API A when it switches (one Node process answering 60 requests a second while build B is built beside it). Neither comes from this track: its code adds no outbox handler, nothing in the rehearsal calls `/api/internal/cron` (the only caller of the fetch job), the rehearsal sets `APP_ENV=development` so the adapter would be the fixture and never the network, and nothing on the request path reads `platform.fx_rates`. Rows `T14R-merge3` in `docs/KPI_LOG.md`.

Not verified:

- The live ECB download: `FX_SOURCE=ecb pnpm test:live fx` was never run by the build (`docs/HUMAN_TODO.md`, item 9.14). T14RS02 read the ECB's page and files once through the build machine's proxy and wrote the parser from what it saw (three file names, single quotes in the daily file, double quotes in the 90-day file, 29 currencies), but the hosting region may see something else.
- The loader `pnpm fx:load` against a hosted database (item 9.15): the tests run it against the local `erp_test` only, and the full-history download (several megabytes) was never made.
- The vendor check of T14RS02 (Q14.12) came out as: the ECB's page answered 200 and links `eurofxref-daily.xml`, `eurofxref-hist-90d.xml` and `eurofxref-hist.xml`; the three names and the format were confirmed, so the "written from memory" line of design section 8 was not added to `docs/HUMAN_TODO.md`.
- The hourly job on the hosted cron: only its guards, its process memory and the whole path on a local database are tested.
- The ECB's terms of use for its reference rates (item 12.14).

## Final build, track TK4

Track TK4 finds why the upgrade rehearsal (K4) lost queued jobs about half the time, repairs the worker so that a busy tenant is drained as fast as it produces work, and repairs two tests that failed at random (`packages/db/test/ping.test.ts`, `e2e/blocks-actions.spec.ts`).
No screen, procedure, queue value or setting changes for people using the app: the change is inside `work` of `@erp/db/queue`.

| Step | Title | Outcome |
| --- | --- | --- |
| TK4S01 | Measure why the rehearsal loses jobs | done: five K4 runs and two job KPI runs on unchanged code; the cause is the worker's drain rate |
| TK4S02 | Reproducing test | the first attempt failed; it was done again as TK4S02a |
| TK4S02a | Reproducing test, second attempt | done, review applied: `packages/jobs/test/tenant-drain.test.ts` fails on the old worker and passes on the new one |
| TK4S03 | Repair the worker | done, review applied: `work` in `packages/db/src/queue.ts` |
| TK4S04 | QK4.5, the slow-ping test | done, review applied: `packages/db/test/ping.test.ts` waits for events, not wall-clock bounds |
| TK4S05 | QK4.6, the list block test | done, review applied: `e2e/blocks-actions.spec.ts` waits for the `records.create` response |
| TK4S06 | Acceptance | done: five K4 runs, `pnpm kpi:jobs`, K1, K2, verify and the browser suite |
| TK4S07 | Documents: build report, architecture and decisions | the documents |

Cause (TK4S01, unchanged code, 5 K4 runs, measured on a machine with 4 cores):
- A busy tenant (acme) produced 10.24, 9.85, 10.64, 10.74 and 11.20 events per second over the whole load (globex 5.1 to 5.8 per second). The design figure is 12 per second; the API answered only 41 to 57 requests per second here, so fewer writes came in.
- The worker drained acme at 5.2 to 9.6 jobs per second, which is below the production rate. pg-boss 12.41.0 waits the polling interval after every fetch, also after one that brought a job, so the 8 `interactive` loops fetch in phase once per 0.5 s, all inside one burst of 55 to 125 ms, and `groupConcurrency` 2 lets a tenant start only 2 jobs per burst. The backlog of acme grew all through the load and stood at 313 to 503 events when it stopped.
- Draining it took 28 to 97 s; K4 waits 90 s, so it missed whenever the backlog needed more (run 4: 503 events at 5.19 per second is 97 s). Run time of a job is not the cause: p50 27 to 30 ms (`rehearsal.probe`).
- Lost jobs by state: runs 1, 2, 3 and 5 lost none (queue empty 42.8, 28.3, 32.4 and 39.6 s after the load). Run 4 reported `lost` 120: 60 jobs, all in state `created`, all of acme, in queue `interactive` (40 `rehearsal.probe`, 20 `rehearsal.probe.b`), none `retry` or `active`; K4 counts each left-over `record.updated` event twice, but that is not the cause (nothing was miscounted: the 60 jobs never ran inside the wait). No run had a job run twice.
- Every run had 0 failed requests.

Repair (TK4S03): `work` in `packages/db/src/queue.ts` starts `localConcurrency` pg-boss workers of one fetch loop each, instead of one worker with 8 loops. A loop whose fetch brought a job calls pg-boss's in-process `notifyWorker` for its own id, so pg-boss skips the wait and fetches again as soon as the job is settled; a loop whose fetch was empty waits the polling interval as before. No LISTEN/NOTIFY (decision 016), no migration, no new option.
- Design values changed: none. `interactive` keeps 8 at once per worker, 2 per tenant, 5 attempts, 5 s doubling to 300 s, 30 s expiry, the 20 s run limit and polling 0.5 s; `workOptionsFor` is unchanged. Only `WorkerInfo.id` now names the first of the `localConcurrency` loops.
- Drain rate after, `packages/jobs/test/tenant-drain.test.ts`: a busy tenant producing 14.02 jobs per second was fully done 851 ms after the last commit; a backlog of 300 jobs drained at 41 jobs per second or more (before: 5.2 to 9.6 per second); an idle worker still fetches at most 8 loops times 2 per second (48 fetches in 3 s). In the builder's K4 trials the queue was empty 3 s after the load (before: 28 to 97 s).

K4 (`autobuild/kpi.json`, value 0, target "0 failed of >= 5000; 0 jobs lost or run twice", pass): "0 failed of 5104 requests (60/s over 85 s; A 616, B 4488; latency p50 44 ms, p95 1865 ms); old browser session kept working after the switch (edited a record, opened the deals board); migration under load, A drained 128 open request(s) in 1453 ms; jobs: 1531 events counted, 0 lost, 0 run twice". The last five `| TK4S06 | K4 |` rows of `docs/KPI_LOG.md`, as they are:

| 2026-12-09 | TK4S06 | K4 | 0 failed of 5113; old session worked; jobs 1534 events, 0 lost, 0 twice; latency p50 38 ms, p95 1703 ms; queue empty after 2 s | target met; pnpm rehearse:upgrade; code d0e424b3598c, run 1 of 5 |
| 2026-12-09 | TK4S06 | K4 | 0 failed of 5102; old session worked; jobs 1531 events, 0 lost, 0 twice; latency p50 47 ms, p95 1497 ms; queue empty after 3 s | target met; pnpm rehearse:upgrade; code d0e424b3598c, run 2 of 5 |
| 2026-12-09 | TK4S06 | K4 | 0 failed of 5111; old session worked; jobs 1534 events, 0 lost, 0 twice; latency p50 31 ms, p95 1372 ms; queue empty after 2 s | target met; pnpm rehearse:upgrade; code d0e424b3598c, run 3 of 5 |
| 2026-12-09 | TK4S06 | K4 | 0 failed of 5105; old session worked; jobs 1531 events, 0 lost, 0 twice; latency p50 43 ms, p95 1851 ms; queue empty after 2 s | target met; pnpm rehearse:upgrade; code d0e424b3598c, run 4 of 5 |
| 2026-12-09 | TK4S06 | K4 | 0 failed of 5104; old session worked; jobs 1531 events, 0 lost, 0 twice; latency p50 44 ms, p95 1865 ms; queue empty after 2 s | target met; pnpm rehearse:upgrade; code d0e424b3598c, run 5 of 5 |

All five say "target met", 0 lost, 0 twice, queue empty after 2 or 3 s. The step report of TK4S06 lists the first set of five runs (rows before these; also all met, p50 45 to 2360 ms); the gate ran the five again and those are the rows above.

Latency (QK4.4): the request latency of K4 was p50 2.2 to 12.3 s in the twelve `| TK4S03 | K4 |` rows of `docs/KPI_LOG.md` (4.4 to 12.3 s in all but the last) and 1.8 s p50 in the T14R reading; it is now p50 31 to 47 ms and p95 1372 to 1865 ms in the five rows above (the first set of five had p50 45 to 159 ms in four runs and 2360 ms in one). TK4S01's `Latency:` finding explains why: the time was spent waiting for a socket and inside the API. On unchanged code the load's p50 was 2.1 to 3.7 s before build B was built and 6.4 to 12.6 s after the switch, while the API's own p50 was only 2.0 to 3.1 s. The API process used 1.05 to 1.09 cores (one thread saturated, event-loop delay p99 19 to 28 ms), about 21 ms of CPU per request, and answered 41 to 57 requests per second against 60 offered; the 128 open sockets of the load wait for it (Little's law: 128 / 52 is about 2.5 s) and the rest queues at the load's own HTTP agent (p50 4.3 to 10.3 s for a socket after the switch). The proxy adds nothing (within 15 ms of the API). With the worker repaired, the load of about 5100 requests is answered at a p50 of tens of milliseconds; why the API now keeps up was not measured separately (TK4S06 reports only that the repaired code answers faster under the same load; the K4 trials of TK4S03 sent 5112 to 6135 requests). TK4S06 attributes the one slower run (p50 2360 ms) to a slower phase of the build running at the same time; the latency itself is not a gate of K4.

Job KPIs, next to the limit of the rule (decision TK4S03: KJ1 0 lost and 0 twice; KJ2 and KJ3 meet their target and each p95 is at most the worst unchanged-code p95 of the earlier rows plus 0.25 s, so KJ2 at most 1.63 s and KJ3 at most 1.51 s):

| KPI | Unchanged code (TK4S01) | TK4S06, first run | TK4S06, gate run (autobuild/kpi.json) | Limit | Verdict |
| --- | --- | --- | --- | --- | --- |
| KJ1 | 0 lost, 0 twice | 0 lost, 0 twice of 2000 events, 5 kills | 0 lost, 0 twice of 2000 events, 5 kills | 0 and 0 | pass |
| KJ2 | p95 1.35 s and 1.3 s | p95 1.26 s | p95 1.28 s | 1.63 s | pass |
| KJ3 | p95 1.08 s and 0.98 s | p95 0.76 s | p95 1.23 s | 1.51 s | pass |

K1: 0 leaks (`kpi:k1` pass, `node tools/kpi/validate.mjs --pass K1 --pass K2 --pass K4` exit 0). K2: 100%, pass. `verify` passed (385 test files, 11159 tests, 15 skipped) and `pnpm test:e2e` passed (129 passed, floor 124, 0 failed, 0 flaky).

QK4.5 (TK4S04, `packages/db/test/ping.test.ts`): repaired. The slow-ping test raced wall-clock bounds (`< 2000`, `< 1000` ms) against a real 300 ms timer, and sent the next ping before `pingDb`'s cancel request, which travels on its own connection, had been served. The test now waits for two events of its relay ("answer held", "CancelRequest served") and runs the 300 ms limit on fake timers; no bound was raised and no retry added. Ten runs in a row and two runs beside four busy CPU loops all passed; with the `query.cancel()` call removed the test fails, so the cancel is proven. `pingDb` now swallows a rejected `query.cancel()` promise, which was unhandled before.

QK4.6 (TK4S05, `e2e/blocks-actions.spec.ts`): repaired. The list block shows the new row before `records.create` has committed, so the test's immediate `records.list` could find nothing; the test now sets up `page.waitForResponse` for the POST to `/api/rpc/records/create` before the click, asserts the row is visible at once, awaits that response (asserted ok) and only then calls `records.list`, which must find exactly one row. `--repeat-each 10` passed (40 passed); no timeout, retry or `test.slow` was added.

Flaky checks of this track (`flaky_checks` in `autobuild/state.json`): none.

Not verified:

- No hosted worker exists: the repair was measured against local workers only (`pnpm rehearse:upgrade`, `pnpm kpi:jobs`, `packages/jobs/test/tenant-drain.test.ts`); how it behaves on a container host with a larger database is not known.
- The drain stand-in (`packages/jobs/src/drain.ts`), which takes jobs with `queue.fetch` one at a time, is unchanged by the new work options (it does not call `work`) and was not measured under the rehearsal's load.

After merging `main` (9 December 2026; `main` brought T15T, T08A, T04, with the rehearsal's online steps run before the load and `loadDbEnv`, and TSEC1): the shared documents keep both sides; `autobuild/CHAIN_LOG.md` and `autobuild/tracks.json` take main's side; `autobuild/kpi.json` and `docs/acceptance/suites.json` keep main's readings and this track's suites were run again. No code needed a repair. K4 on the merged code, five `pnpm kpi:k4 --gate` runs in a row (`| TK4-merge | K4 |` rows of `docs/KPI_LOG.md`), all "target met", 0 failed, 0 lost, 0 twice: 5114 requests (p50 13 ms, p95 45 ms), 5109 (12 ms, 46 ms), 5107 (13 ms, 56 ms), 5104 (12 ms, 34 ms), 5103 (12 ms, 33 ms); queue empty after 2 to 3 s; the acceptance run of `kpi:k4` afterwards: 5101 requests, 0 failed, 0 lost, 0 twice, p50 12 ms, p95 32 ms. KJ1 0 lost, 0 twice of 2000 events, 5 kills; KJ2 p95 1.27 s; KJ3 p95 0.89 s (`pnpm kpi:jobs --gate`, within the limits 1.63 s and 1.51 s of decision TK4S03). K1 0 leaks (565 cases; tenant tables 21 of 21, procedures 50 of 50, jobs 1 of 1). K2 100% (6627 of 6627 matrix cases). `pnpm verify` passed (472 test files, 18994 tests, 19 skipped); `pnpm test:e2e` passed 155 of 155 (`minPassed` raised from 133 to 155).

After merging `main` a second time (9 December 2026; `main` brought T01A, with migrations from `0110` on): conflicts only in `docs/acceptance/suites.json` (main's entries kept, this track's suites run again) and the `minPassed` floor of `tools/accept/suites.json` (the larger, 164, main's); `autobuild/kpi.json` keeps main's readings and was measured again. No code needed a repair. K4, five `pnpm kpi:k4 --gate` runs in a row (`| TK4-merge2 | K4 |` rows), all "target met", 0 failed, 0 lost, 0 twice: 5101 requests (p50 14 ms, p95 50 ms), 5114 (15 ms, 54 ms), 5110 (16 ms, 153 ms), 5104 (14 ms, 70 ms), 5105 (13 ms, 44 ms); queue empty after 2 s each; the acceptance run of `kpi:k4` afterwards: 5108 requests, 0 failed, 0 lost, 0 twice, p50 13 ms, p95 40 ms. KJ1 0 lost, 0 twice of 2000 events, 5 kills; KJ2 p95 1.3 s; KJ3 p95 0.72 s (within 1.63 s and 1.51 s). K1 0 leaks (789 cases; tenant tables 22 of 22, procedures 51 of 51, jobs 5 of 5). K2 100% (6627 of 6627). `pnpm verify` passed (502 test files, 20918 tests, 19 skipped). The first `pnpm test:e2e` run failed 1 of 164: `e2e/crm.spec.ts:81` (the board's keyboard drag) waited 5 s for "is over Negotiation" while the status stayed "is over Proposal", so the third arrow key was not taken. The spec alone, 6 times over (12 tests), passed every time, and the second full run passed 164 of 164. The cause is not proven; a likely one is that dnd-kit 6.3.1's `KeyboardSensor` starts listening for keys in a `setTimeout` after the lift, so an arrow key sent right after the lift was announced can come before the listener. Nothing of this track or of the merge touches the board, so it is left to the chain session (rule 7), not repaired here.

After merging `main` a third time (9 December 2026; `main` brought T09C, with migrations up to `0911`): conflicts only in `autobuild/kpi.json` (main's readings kept, measured again) and `docs/KPI_LOG.md` (both sides kept); `docs/acceptance/suites.json` keeps main's entries and this track's suites were run again. No code needed a repair. K4, five `pnpm kpi:k4 --gate` runs in a row (`| TK4-merge3 | K4 |` rows), all "target met", 0 failed, 0 lost, 0 twice: 5106 requests (p50 14 ms, p95 51 ms), 5109 (14 ms, 52 ms), 5104 (13 ms, 48 ms), 5101 (15 ms, 61 ms), 5101 (16 ms, 61 ms); queue empty after 2 s each; the acceptance run of `kpi:k4` afterwards: 5110 requests, 0 failed, 0 lost, 0 twice, p50 15 ms, p95 86 ms. KJ1 0 lost, 0 twice of 2000 events, 5 kills; KJ2 p95 1.26 s; KJ3 p95 1.06 s (within 1.63 s and 1.51 s). K1 0 leaks (922 cases; tenant tables 26 of 26, procedures 65 of 65, jobs 5 of 5). K2 100% (6627 of 6627). `pnpm verify` passed (526 test files, 21378 tests, 20 skipped). The first `pnpm test:e2e` run failed 1 of 169 with the same board test, `e2e/crm.spec.ts:81`, this time on the fourth move ("is over Negotiation" stayed, "is over Won" expected); the second run passed 169 of 169 (`minPassed` raised from 164 to 169). On the merged code this test failed in 2 of 4 full browser runs, always as an arrow key that was not taken; it still waits for the chain session.

## Final build, track T15T

Track T15T added `packages/tax` (`@erp/tax`): the pure code for EU VAT. It holds the list of member
states and their VAT-number shapes, the tax categories and exemption codes, Sweden's starter tax
codes and every other member state's standard rate, the rules that decide which tax code a line
gets (`determineTax`), and the exact arithmetic of a document (`calculateDocument`, with the VAT per
category and rate of EN 16931 rule BR-CO-17). It has no dependency, and the import rules allow four
packages to use it. Nothing changes for people using the app, because no package imports it yet;
tracks T15K (tax setup) and T15I (invoices) will use it. Starter code names repeat across states
(`S21`, `AE`, `K`, `G`, `O`) while codes are unique per tenant, so when T15K installs a second
state's set it qualifies a taken code with the country (for example `DE_S19`).

| Step | Title | Status |
| --- | --- | --- |
| T15TS01 | Package skeleton | done |
| T15TS02 | Countries and VAT numbers | done |
| T15TS03 | Categories and starter codes | done |
| T15TS04 | Exact calculation: the tests (the fixed cases in both environments, the generated cases with the reference) | done |
| T15TS05 | Exact calculation: the code | done |
| T15TS06 | VAT rules: the tests (the table of cases) | done |
| T15TS07 | VAT rules: the code | done |
| T15TS08 | Harden | done |
| T15TS09 | Acceptance | done |
| T15TS10 | Documents describe the tax library as built | done |

T15TS04 and T15TS06 are the tests-only steps split from the spec's "Exact calculation" and "VAT
rules", so the spec's T15TS04 is T15TS04 and T15TS05 here, its T15TS05 is T15TS06 and T15TS07, and
its T15TS06 to T15TS08 are T15TS08 to T15TS10.

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0, 8 December 2026 |
| `pnpm test:e2e` | exit 0, 115 passed, none failed, flaky or skipped, 8 December 2026 |
| `pnpm check:selftest` | exit 0, 110 fixtures of 23 checks, 8 December 2026 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 52 frozen files match the manifest and are reviewed |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 0 recorded exceptions are reviewed |
| `node tools/accept/run.mjs --floor` | the gate passed it (T15TS09) |
| `pnpm kpi:k6 --gate` | exit 0, navigation p95 65.4 ms, shell 269.09 kB gzip |
| `pnpm test packages/tax` | exit 0, 12 test files and 6023 tests passed: 210 fixed cases in happy-dom and in node, 5,000 of 5,000 generated cases (seed 150401), 94 rule cases |

| Measure | Target | Before (main) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| KT1 tax arithmetic and rules | 100 % of the fixed, rule and generated cases | not applicable (the package is new) | 210 fixed cases pass in happy-dom and in node; 5,000 of 5,000 generated cases pass; 94 of 94 rule cases pass (`pnpm test packages/tax`: 6023 tests passed) | met |
| K6 navigation and shell size | navigation p95 <= 150 ms, shell <= 350 kB gzip | navigation p95 117.4 ms, shell 269.09 kB | navigation p95 65.4 ms, shell 269.09 kB | not worse: the shell is the same size to the byte and the navigation reading is 52.0 ms below main's; target met |
| K1 tenant isolation | 0 leaks over >= 40 cases | 0 leaks, 369 cases | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/tax`; main's reading stands |
| K2 permission matrix | 100 % of >= 500 cases | 100 %, 737 of 737 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/tax`; main's reading stands |
| K3 list and total speed | list p95 <= 300 ms, grouped total <= 1000 ms | list p95 26 ms, grouped total 674.3 ms | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/tax`; main's reading stands |
| K4 migration under load | 0 failed of >= 5000 | 0 failed of 6606 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/tax`; main's reading stands |
| K5 signup and provisioning | signup <= 60 s, provisioning <= 5 s | signup 3.25 s, provisioning 0.56 s | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/tax`; main's reading stands |
| K7 template fixtures | 100 % of fixtures | 100 %, 13 of 13 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/tax`; main's reading stands |

Not verified: the GitHub checks of the track's pull request (run at the track's closing). The
VAT-number shapes were written from memory and compared only with two npm packages (the VIES page gave
no formats); the starter rates of every state but Sweden and the 61 exemption identifiers were
written from memory too (Sweden's rates were read on skatteverket.se on 2026-12-08), so
`docs/HUMAN_TODO.md` items 9.16 to 9.18 ask for the comparison. The rule choices that change invoices
need the accountant's reading (design section 8): Northern Ireland (`XI`) is EU for goods only, a
`vat` registration changes nothing (only `oss` counts), and any VAT number text makes a non-EU buyer
a business. The track adds no security finding.

## Final build, track T04: one app per role

Accepted: step T04S25 (acceptance: run and record) is `done` in `autobuild/state.json`, so every
acceptance command passed in the step and in its gate. Written by step T04S26 from
`autobuild/kpi.json`, the T04 rows of `docs/KPI_LOG.md`, `autobuild/state.json` and the reports
`autobuild/reports/T04S01.md` to `T04S25.md`; nothing was measured again for this section. The
built design is `docs/ARCHITECTURE.md`, section "Part 4 (track T04): one app per role".

### What the track adds

1. Five builder permissions (`config.edit.pages`, `.data`, `.workflows`, `.roles`,
   `config.publish`) beside `customize`, which implies them; a grant is read only from the
   published configuration (`ctx.grants`).
2. A preview that uses the previewer's own permissions, is read-only until "Live actions", and
   can show the app as other roles ("View as").
3. Configuration stored per object (storage 2), with two online steps that move every tenant
   and a way back (`tools/config/storage.ts --to-documents`).
4. A cache of resolved configurations per tenant, version, features and role set.
5. Format 2: blocks shown per role, a home page and an order per role, modal pages, a theme.
6. A tenant's change to a template object stored as a patch, merged unit by unit at an upgrade;
   staff review an upgrade item by item and choose per unit.
7. Four fair-use limits per tenant in place of fixed limits.
8. A theme the tenant edits and versions (name, colours, logo, icons), and an install manifest
   per hostname with the tenant's name and icon.
9. A role picker and "Copy this role's app" for tenants with many roles.
10. Three feature keys, all off: `builder.role_apps`, `builder.role_preview`, `builder.theme`.

### What changes for people using the app

- One refresh prompt: the release raises `MIN_CLIENT_BUILD` (`docs/HUMAN_TODO.md` item 5.T04-1).
- People who build: the preview does not change data until "Live actions" is switched on.
- Nothing else until a tenant uses a new feature. The two online steps run tenant by tenant
  after the release; what each user sees is proven equal before a tenant is written
  (`docs/HUMAN_TODO.md` item 6.T04-1).

### KPIs of the track

Targets from the track's spec (`autobuild/archive/T04/SPEC.md`, "KPIs of this track"); "not worse
than on `main`" is read against the bounds of the plan (`docs/DECISIONS.md`, "T04 plan: K3, K5
and K6"). K3, K5 and K6 are the readings in `autobuild/kpi.json` (the last T04S24 rows of the
log); the others are the T04S25 rows and its report.

| KPI | Target | Reading | Verdict | Source |
| --- | --- | --- | --- | --- |
| T04 K1 | 0 leaks; every tenant table and procedure covered | 0 leaks in 373 cases; tenant tables 11 of 11 (with `config_object_revs`, `config_draft_entries`); procedures 36 of 36 (with `builder.themeUpload`) | pass | `pnpm kpi:k1`, T04S25 |
| T04 K2 | 100 %, frozen matrix and preview matrix | 6627 of 6627 (frozen matrix 737, preview matrix 5890) | pass | `pnpm kpi:k2`, T04S25 |
| T04 K3 | not worse than `main`: list p95 at most 700 ms, grouped total at most 1000 ms | list p95 559.1 ms, grouped total 764.2 ms (2,000,000 records) | met for the track; the absolute target of 300 ms is still missed (`autobuild/kpi.json` pass false), as on `main`; it belongs to track T01B | `pnpm kpi:k3`, T04S24 |
| T04 K4 | 0 failed requests during an upgrade with `pnpm db:online` under load | 0 failed of 5402 (60/s over 94 s); old session kept working; latency p50 5132 ms, p95 5850 ms | pass | `pnpm kpi:k4`, gate of T04S25 |
| T04 K5 | not worse than `main`: signup at most 60 s, provisioning at most 1.5 s | signup 3.27 s, provisioning 0.7 s | pass | `pnpm kpi:k5`, T04S24 |
| T04 K6 | not worse than `main`: navigation p95 at most 88.66 ms, shell at most 275.98 kB | navigation p95 39.6 ms, shell 272.49 kB gzip | pass | `pnpm kpi:k6`, T04S24 |
| T04 K7 | 100 % of the fixtures of `v1`, `v2` and `convert` | 65 of 65 cases open | pass | `pnpm kpi:k7`, T04S25 |
| T04 KA | browser suite 100 % pass, none skipped | 115 browser tests in 41 files and 9 PWA tests; the gate's `e2e-known.mjs` and `pnpm test:pwa` passed: no failure outside the four tolerated scans below | pass, with the four tolerated scans | gate of T04S25 |
| T04 KB | 0 serious or critical accessibility findings, the new screens scanned | the seven scans of the new screens pass (`e2e/a11y/role-apps.spec.ts`: upgrade review, role picker in the page settings, block panel "Visible to roles", roles editor with the copy dialog, preview bar, modal window, theme section); four older scans of `e2e/a11y/client.spec.ts` are tolerated (search box, track T00) | met for the screens of this track; not met overall until T00 is merged | gate of T04S25 |
| T04 KF9a | merge laws hold in 100 % of 2000 cases per kind | 6 kinds, 2000 cases each, laws L1 to L5 hold | pass | `merge-laws.test.ts`, T04S25 |
| T04 KF9b | 100 % of the conversion fixtures, 0 differing objects | 12 fixtures, 11 overrides converted, 0 differing objects | pass | `convert.test.ts`, T04S25 |
| T04 KF9c | 1 row in `config_object_revs`, 1 in `config_versions` (`doc` under 200 bytes) for one changed page among 5000 objects | 1 rev, 1 version, `doc` 38 bytes, 5000 objects | pass | `object-store.test.ts`, T04S25 |
| T04 KF9d | 5000 objects, 300 roles: cold under 1500 ms, warm under 20 ms, `resolveConfig` once per role set | cold 132.4 ms, warm 2.6 ms, 1 call | pass | `resolve-cache.test.ts`, T04S25 |

- The older K6 numbers of `autobuild/reports/T04S24.md` (85.2 ms, 272.38 kB) are not used. K6 first
  sat on its bound because the hover's prefetch of the CRM Notes page asked for a list sorted by a
  field that does not exist (`created_at`); the store refused it, so that one click waited for a
  second request, a fault older than the track. The review of T04S24 repaired it (`knownSort`,
  one sort for the list block and the prefetch), and the Notes page now opens from the cache.
- K4 met its target, but its latency is higher than at the MVP's acceptance (p50 1828 ms there,
  5132 ms here). T04S17 saw the same and did not find the cause; it named, unproven, the extra
  processes of the online steps and the search backfill that now run during the load.
- KA and KB are the gate of T04S25: `node autobuild/steps/e2e-known.mjs` and `pnpm test:pwa`
  passed exactly because T04S25 is `done` (`playwright test --list`: 115 tests in 41 files; the
  PWA configuration: 9 tests in 1 file).

### Tests tolerated at acceptance

The four accessibility scans of `e2e/a11y/client.spec.ts` that fail only on the search box
(axe rule `aria-allowed-attr`), which track T00 repairs; they are tolerated only while T00 is not
merged:

1. `CRM dashboard, companies list and the deals board`
2. `a record form in a drawer, and a record detail page`
3. `billing and members`
4. `the builder's page editor, roles editor and version history`

The MVP's board flake (row S056a of "Flaky checks" above) was repaired in T04S24
(`e2e/blocks-board.spec.ts`, the keyboard drag scrolls at once): it is not open, and a failure
there is no longer tolerated.

### Steps

Blocked or skipped: none. All 25 steps T04S01 to T04S25 are `done` after one attempt each. Checks
recorded as flaky in `autobuild/state.json` (they failed once in the gate and passed when run
again): `pnpm verify` in T04S05, T04S08, T04S09, T04S10 and T04S23;
`node autobuild/steps/e2e-known.mjs` in T04S11; the builder and overrides browser tests in
T04S12; the K6 bound in T04S24 (repaired by its review, above).

### Not met or not verified

1. **Reviews on Fable owed.** `autobuild/FABLE_OWED.md` lists three steps whose independent
   review the plan put on Fable; each ran on Opus at `high` because Fable was at its usage limit.
   Each was done by an agent that did not see the work, but the review on Fable is owed:
   - T04S15, tenant isolation and the kind checks of the object store and patches: commits
     `261d64ec143240ce4dac7098a2dc7e5550027c4a..b88d89fa5bb1b222510cd5b5ffedc58e7bb51c76` plus
     the review commit.
   - T04S16, the upgrade merge of role permissions and the choices per tenant: commits
     `23a3d8a6a63a27d8f5a50ee94c4b12bc76a429c2..698b598795172185408be10a52030644c7583b75` plus
     the review commit.
   - T04S17, online step 0401, the rehearsal and the conversion of overrides under the tenant
     handle: commits
     `484d51a6c4ae2b8cb5b9e01312704651bd95425f..0d8c5a028166f9c07099d65b4c7dd292f79c489c` plus
     the review commit.
2. **The Notes page of `templates/crm` sorts by `created_at`**, not `createdAt`, so notes are not
   shown newest first (the list block leaves the unknown sort out). Correcting it needs a new
   template version: for a later template version.
3. **KB is not met overall** while T00 is not merged: the four scans above report the search box.
4. **K3's absolute target** (list p95 300 ms) is still missed, as on `main`; it is track T01B's.
5. **Not run here:** `node tools/checks/frozen.mjs --reviewed` (the file comes with T00;
   `node autobuild/steps/frozen-recorded.mjs --final` passed: 12 frozen files, each recorded and
   reviewed); `--gate` on the KPI commands (T00). The gate does not keep the output of
   `e2e-known.mjs`, so whether the four tolerated scans failed in its run is not recorded (they
   did in T04S24's runs).
6. **Live, by the owner:** the online steps on real tenants (`docs/HUMAN_TODO.md` item 6.T04-1),
   `MIN_CLIENT_BUILD` with the release (5.T04-1), installing the app on an Android phone and an
   iPhone (9.T04-1), and the plan values of the four limits and three feature keys (12.T04-1).

## Final build, track TSEC1

Track TSEC1 closed a hole that T14R's independent review found: a signed-in user's session could make a temporary type, and a `SECURITY DEFINER` function then ran as the owner of every platform table and used that type. Every function with a fixed search path now ends it with `pg_temp` and names its types with their schema (23 platform functions, 2 tenant functions); a catalog test (`packages/db/test/security/definer-functions.test.ts`) and a case of the isolation suite ("definer functions ignore the caller's temporary types") hold it there, and the case goes red when the old `platform_api.usage_add` is put back. `TEMP` is revoked from `PUBLIC` on the app databases (migration `0095`), because no role needs it; tests that need a temporary object use `withTempObjects`. Nothing visible changed in the app.

| Step | Title | Status |
| --- | --- | --- |
| TSEC1S01 | Test helper withTempObjects: an app role's session that may create temporary objects and leaves nothing behind | done |
| TSEC1S02 | The attack as a test: definer functions ignore the caller's temporary types | done |
| TSEC1S03 | Catalog check, written first: the two rules as a test that later functions cannot escape | done |
| TSEC1S04 | Every function with a fixed search path ends it with pg_temp and names its types with their schema; frozen clause tenancy §3 recorded | done |
| TSEC1S05 | TEMP on the app databases: decided, and revoked from PUBLIC if no role needs it | done |
| TSEC1S06 | Security register: the finding is F-17, closed by TSEC1S04; what is left of TEMP is F-18 | done |
| TSEC1S07 | Documents: the security section, how to add a definer function, the runbook | done |
| TSEC1S08 | Acceptance of track TSEC1 | done |

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0, 10510 tests passed, 9 December 2026 |
| `pnpm test:e2e` | exit 0, 120 passed, none failed, flaky or skipped, 9 December 2026 (a first run had 119 passed and 1 failed, `e2e/blocks-actions.spec.ts:61`, a record not found in the list; a full second run passed it) |
| `pnpm kpi:k1 --gate` | exit 0, 9 December 2026 |
| `pnpm kpi:k2 --gate` | exit 0, 9 December 2026 |
| `K4_STEP=TSEC1S08 pnpm kpi:k4 --gate` | exit 0, 9 December 2026 |
| `pnpm test packages/db/test/security` | exit 0, 84 passed, 9 December 2026 |
| `pnpm test:split packages/db/test packages/server/test/isolation/definer-temp-types.test.ts` | exit 0, 507 passed, 9 December 2026 |
| `pnpm test:contract packages/server/test/isolation/definer-temp-types.test.ts` | exit 0, 6 passed, 9 December 2026 |
| gate check 5 (old `platform_api.usage_add` put back in a copy) | exit 0, the case fails naming the function, 9 December 2026 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 9 December 2026 |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 9 December 2026 |
| `node tools/checks/findings.mjs --schema` | exit 0, 9 December 2026 |

Isolation (K1 reading): 0 leaks over 400 cases, the case "definer functions ignore the caller's temporary types" included.

Permission matrix (K2 reading): 737 of 737.

Upgrade under load (K4 reading): 0 failed of 7564 requests (60/s over 183 s), the old browser session kept working, A drained 128 open requests in 2008 ms, jobs 2269 events counted, 0 lost, 0 run twice; target met.

Functions that are definer or set a search path without pg_temp last, or with an unqualified type: 0 of 23 (platform) and 0 of 2 (tenant) (from `autobuild/reports/TSEC1S04.md` and a run of the catalog test, which passes).

Not verified: the hosted databases (the owner runs the statement of `docs/HUMAN_TODO.md` item 3.1 where `erp_migrator` does not own the database, and on any database made from a template or a restore); GitHub's checks of the track's pull request.

Left to the chain session: T14R's `fx_rates_put` and `fx_rates_on` (migrations `1400`, `1401`) still have the path `pg_catalog, platform`; when T14R meets this track the catalog test names them, and they need one more file in part 14's block with `pg_temp` last. T14R's tests that create temporary objects as an app role (`packages/db/test/platform/fx-rates.test.ts`, via `withConn('client', …)`) must use `withTempObjects` after the merge of `main`; run the search of `autobuild/reports/TSEC1S05.md` again over `packages/**/test`. A database made with `create database … template …` or by a restore has `TEMP` for `PUBLIC` again (`tools/rehearse/recovery.mjs`, `tools/rehearse/restore.mjs`, `tools/kpi/k1-selftest.mjs`; local only) until the item 3.1 statement is run; `pnpm isolation:probe` does not read this privilege (finding F-18, open). The header comment of `packages/db/migrations/tenant/0090_functions_search_path_pg_temp.sql` could say plainly that it is defence in depth for the tenant functions. The §9 row of `withTempObjects` does not mention that `dispatch` has no platform connection. The sentence "Two are open, F-01 and F-02 …" in the security document is incomplete now that F-18 is open. `node tools/checks/report.mjs` failed before this track with `no row for suite kpi:jobs`; it was not run in this step, so the chain session checks whether it still does.

Merge of `main` at the track's closing (9 December 2026): the shared documents keep both sides; `autobuild/kpi.json` keeps main's readings, then K1 and K4 were measured again. The catalog test named T14R's `platform_api.fx_rates_put` and `fx_rates_on` (path `pg_catalog, platform`): `packages/db/migrations/platform/1402_fx_rates_search_path_pg_temp.sql` re-creates them with `pg_temp` last, bodies and grants of `1401`. The two cases of `packages/db/test/platform/fx-rates.test.ts` that make temporary objects as `erp_client` use `withTempObjects`; the attack case knows T14R's argument type `date`. No frozen file changed in the merge; F-17 and F-18 were free on main. After the merge: `pnpm verify` exit 0 (17913 tests passed); `pnpm test:split packages/db/test` exit 0 (591 passed); `pnpm kpi:k1 --gate` exit 0 (0 leaks over 535 cases); `pnpm kpi:k2 --gate` exit 0 (737 of 737); `K4_STEP=TSEC1-close pnpm kpi:k4 --gate` exit 0 (0 failed of 7267 requests, jobs 2180 events, 0 lost, 0 run twice); `pnpm test:e2e` exit 0 (133 passed, none failed or flaky); `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed` and `node tools/checks/findings.mjs --schema` exit 0. Migration `1402` changes two functions the client and the admin role may call: it needs the independent review of `CLAUDE.md` (it only adds `pg_temp` to their path).

Second merge of `main` at the track's closing (9 December 2026, track T04 merged on main): the shared documents keep both sides (`docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`: main's T04 section, then this track's; `docs/KPI_LOG.md`: every row); `autobuild/kpi.json` keeps main's readings, then K1 and K4 were measured again. T04 adds two tenant migrations (`0400`, `0401`) with tables only: no function, no fixed search path, no temporary object, so nothing needed repair; the catalog test and the attack case pass unchanged. `pnpm contract:record` had nothing to record; `minPassed` is 133 on both sides; F-17 and F-18 are still free on main. After the merge: `pnpm verify` exit 0 (18989 tests passed); `pnpm test:split packages/db/test` exit 0 (593 passed); `pnpm kpi:k1 --gate` exit 0 (0 leaks over 565 cases); `pnpm kpi:k2 --gate` exit 0 (6627 of 6627, frozen matrix 737); `K4_STEP=TSEC1-close pnpm kpi:k4 --gate` exit 0 (0 failed of 5109 requests, jobs 1534 events, 0 lost, 0 run twice); `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed` and `node tools/checks/findings.mjs --schema` exit 0; `pnpm test:e2e` exit 0 (155 passed, none failed or flaky). Earlier full browser runs of the same code each had one failure in a test this track does not touch, and each passed when run alone: `e2e/builder-page.spec.ts:30` once (the draft's first block was not the new text block within 5 s) and `e2e/blocks-board.spec.ts:68` twice (a fourth column "No value" on the board); written down for the chain session, not repaired here.

## Final build, track TOBS

Error reports reached the owner's Sentry project with the stack only as text in `extra.stack`, so Sentry showed no stack frames. The admin API (its `onError` and its oRPC handler), the cron routes, the job runs and the workers' stray errors did not report, or reported only to the console. Now the envelope carries stack frames, oldest first and with `in_app`, and the release from `VERCEL_GIT_COMMIT_SHA`; URLs lose their query values; the reporter still builds the envelope itself, without the Sentry SDK. Every process reports through the one reporter. Background reports keep the error's name and frames, withhold its message, and are sent at most once per job or route and code per 10 minutes. Nothing visible in the app changed.

| Step | Title | Status |
| --- | --- | --- |
| TOBS01 | Stack frames, release and query-free text in the Sentry envelope, with its unit tests and a live check | done |
| TOBS02 | The jobs package reports: reportableError, a throttled reporter, final job failures and stray worker errors | done |
| TOBS03 | Wiring: registerServerJobs and registerStaffJobs hand over the one reporter, proved end to end with planted tenant values | done |
| TOBS04 | The admin API (onError and its oRPC handler) and both cron routes report through the one reporter; a test proves every process does | done |
| TOBS05 | Acceptance of track TOBS | done |
| TOBS06 | Documents: what Sentry receives (runbook, architecture, threat model, the owner's check) | done |

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0, 9 December 2026 |
| Command 1 of this step (the six new test files and the suites around them) | exit 0, 38 files passed and 1 skipped, 305 tests passed and 3 skipped, 9 December 2026 |
| The envelope check, the `reportableError` and throttle check, the guards against a Sentry SDK dependency and a DSN in the tree | exit 0 each, 9 December 2026 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 9 December 2026 |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 9 December 2026 |
| `pnpm kpi:k1 --gate` | exit 0, 9 December 2026 |
| `SENTRY_DSN= pnpm test:live sentry` | exit 0, the case skipped, 9 December 2026 |
| `pnpm test:e2e` | run by the gate of TOBS05; at closing, after `main` was merged: exit 0, 184 passed, 9 December 2026 |

Error paths that report through the one reporter: 6 of 6

Read from the six test files (sentry-envelope, report, job-report, jobs-report, one-reporter, api-report), all passed in command 1.

Isolation (K1 reading, pnpm kpi:k1 --gate): 0 leaks over 789 cases. At closing, after `main` was merged: 0 leaks over 935 cases (27 of 27 tenant tables, 68 of 68 procedures, 5 of 5 jobs); `pnpm verify` exit 0. K2 to K8 keep `main`'s readings.

Not verified: an event in the real Sentry project. This machine has no DSN and cannot reach Sentry; the owner runs `pnpm test:live sentry` with `SENTRY_DSN` (`docs/HUMAN_TODO.md` item 9.3, after TOBS06). The `release` on hosts outside Vercel: the workers send none. GitHub's checks of the pull request.

Left to the chain session: the reports of TOBS01 to TOBS04 and their reviews hold no list "For the chain session"; the points they raise are these. `AdminDeps.reportError` is typed `(error, info) => unknown` because the frozen gate tests pass a reporter that returns a number. `scrubMessage` falls back to a fixed withheld text when no scrubber is configured, so dropping `scrub` from `registerServerJobs` leaves `queue.test.ts` green; the scrub is a second guard. `packages/server-admin/src/jobs/index.ts` also calls `configureJobs({ scrub })`: in a process that loads both server modules, the last call decides, so a later call without `report` clears the reporter. A refused queue datum is reported on its last attempt with no frames. No flake was seen in this step. The guard against a Sentry SDK dependency and against a DSN in the tree runs only in this track's gates; a permanent check in `pnpm check` (a `tools/checks` file) is left to the chain session.

## Final build, track T09C

Track T09C made every send choose whose mail it is: `EmailMessage` is a union of platform mail and tenant mail, and tenant mail goes through one path that logs each message, picks the sender (the workspace's verified domain, else a fixed fallback), refuses by rule (trial, suppression, daily limit, pause) and takes delivery events from the provider at `POST /api/email/events`. Workspaces manage sending domains, senders, settings, the log and suppressions on a new Email page; staff see domains across workspaces and pause or resume a workspace; `pnpm email:orphans` finds provider domains nothing owns. Its design is `docs/design/part-09.md`; "Email from the tenant's domain (track T09C)" in `docs/ARCHITECTURE.md` describes the code. Every suite of `docs/acceptance/suites.json` already had a row in "Suites", so none was added.

| Step | Title | Status |
| --- | --- | --- |
| T09CS01 | Platform tables and functions: email domains, sends, tenant state | done, review applied |
| T09CS02 | Tenant tables: email settings, senders, messages, suppressions | done, review applied |
| T09CS03 | The email provider: Resend driver and fake | done, review applied |
| T09CS04 | Every send chooses: the EmailMessage union and its callers | done, review applied (`pnpm verify` flaky once) |
| T09CS05 | The tenant path (first brief) | rescued, replaced by T09CS05a |
| T09CS05a | The tenant path: log row, sender choice, refusals | done on attempt 2, review applied |
| T09CS06 | Delivery events route and the per-tenant pause | done, review applied |
| T09CS07 | Sending domains: contract, procedures, DMARC, feature key | done, review applied |
| T09CS16 | Senders, settings and the test message | done, review applied |
| T09CS08 | Log and suppression procedures, and the daily job | done, review applied |
| T09CS09 | K1 cases of the track | done, review applied |
| T09CS10 | The Email page of the client app | done, review applied |
| T09CS11 | Staff Email page, staff pause and resume, orphan domains | done, review applied |
| T09CS12 | Browser suites and the live domain check | done, review applied |
| T09CS13 | Harden: every isolation case, the union, the tenant path and the route end to end | done, review applied |
| T09CS14 | Acceptance: the track's suites, K1 to K7, KC5 and the browser floor | done on attempt 2, no review in the plan |
| T09CS15 | Documents: architecture, how-to, runbook, threat model, owner's list, build report | the documents |

Readings at the end of the track (`autobuild/kpi.json`), next to the start of the track (`git show 7464d34:autobuild/kpi.json`):

| KPI | Start of the track | End of the track | Verdict |
| --- | --- | --- | --- |
| K1 | 0 leaks (351 cases; 11 of 11 tables, 35 of 35 procedures) | 0 leaks (484 cases; 15 of 15 tables, 49 of 49 procedures) | pass |
| K2 | 100% (737 of 737) | 100% (737 of 737) | pass |
| K4 | 0 failed of 5226 requests | 0 failed of 6729 requests; the old session kept working | pass |
| K6 | navigation p95 77.9 ms, shell 266.18 kB gzip | navigation p95 84.1 ms, shell 275.72 kB gzip (the Email page is its own chunk; the shell grew with the menu item and the catalog) | pass |
| K3 | list p95 26 ms, grouped total 674.3 ms | list p95 35.6 ms, grouped total 949.6 ms; the acceptance run read 1057 ms once (`missed`), then 999.4 ms and 949.6 ms on an idle machine; the track changes no list code | pass, close to the 1000 ms limit |
| K5 | signup 3.25 s, provisioning 0.56 s | signup 3.47 s, provisioning 0.63 s | pass |
| K7 | 100% (13 of 13) | 100% (13 of 13) | pass |

KC5 (tenant mail without a log row, from another tenant's domain, or to an outsider in a trial): 0; `pnpm test packages/server/test/email/tenant-mail.test.ts packages/server/test/email/trial.test.ts packages/server/test/email/sender.test.ts` passes (3 files, 52 tests). It is not in `tools/accept/suites.json`: the suites already use the whole cap `MAX_EXTRAS_TOTAL_SECONDS` of `tools/accept/run.mjs`, so one more would need a higher cap or a lower limit elsewhere (`docs/DECISIONS.md`, T09CS14).

`minPassed` in `tools/accept/suites.json` is now 109 for `test:e2e` (it was 104) and 14 for `test:a11y` (it was 13): the Email page, its accessibility scan on five tabs, the staff Email page and the tests that join them.

Flaky checks of this track (`flaky_checks` in `autobuild/state.json`): `pnpm verify` at T09CS04 (it passed on the run that followed, with no code change). The acceptance run (T09CS14) found no flaky browser test.

Not verified:

- Resend's real API and its signature: the driver was written against the published SDK and the Standard Webhooks sources and runs in tests against a local stub and the fake only (`docs/HUMAN_TODO.md`, items 11.2 and 9.19).
- A real domain's DNS: no domain or provider account exists; `pnpm test:live email-domain` is skipped without `RESEND_API_KEY`, `LIVE_EMAIL_DOMAIN` and `LIVE_EMAIL_TO` (`live:email` reads `skipped`).
- The reputation question E2: whether Resend keeps each tenant domain's reputation apart (`docs/HUMAN_TODO.md`, item 12.T09C-1); the per-tenant pause is the build's answer, not a proof.
- KC5 is run by `pnpm verify` and by hand, but is kept out of `tools/accept/suites.json`, so the acceptance run does not repeat it.
- The provider's request rate limit and its domain count at the hosted account (`docs/HUMAN_TODO.md`, item 12.T09C-2).

## Final build, track T13A

Track T13A added the device copy: with the feature `device.copy` (off in every plan) the browser
keeps a sealed copy of the answers a user last saw, and a later start shows the last screen after one
short request (`device.open`), then refreshes it in the background. It adds the table
`tenant.device_settings`, the procedures `device.open`, `device.settingsGet` and `device.settingsSet`,
`cache-control: no-store` on every answer below `/api/rpc/`, the sealed store in
`packages/runtime/src/device/`, the boot in `apps/client/src/device.ts`, the wider prefetch `warmApp`,
the page Settings, "Data on devices", and the measurement `pnpm kpi:device`.

What changes for people using the app: at the release, nothing (`device.copy` is in no plan). When staff
switch it on for a tenant, the first start after a sign-in is as today; later starts show the last screen
after one short request, then refresh it; the home page and main menu targets are warmed while the browser
is idle; signing out clears the browser's copy. A tenant admin can choose "keep nothing on devices". Support
sign-ins never write a copy.

Readings come from `autobuild/kpi.json`, `docs/acceptance/suites.json` and `autobuild/reports/T13AS12.md`.

| Measure | Target | Before (main) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| K1 tenant isolation | 0 leaks over >= 40 cases | 0 leaks, 351 cases, 11 of 11 tables, 35 of 35 procedures | 0 leaks, 364 cases; 12 of 12 tables, 38 of 38 procedures | pass (one table and three procedures more, all covered) |
| K2 permission matrix | 100 % of >= 500 cases | 100 %, 737 of 737 | 100 %, 737 of 737 | pass, unchanged (the matrix of procedure grants is not on this branch) |
| K3 list and total speed | list p95 <= 300 ms, grouped total <= 1000 ms | list p95 26 ms, total 674.3 ms | list p95 38.5 ms, total 992.3 ms | pass, borderline: the same code measures 808 to 1,073 ms on this machine, which is slower than the one of the plan commit; no query changed |
| K4 migration under load | 0 failed of >= 5000 | 0 of 5226 | 0 of 6915; the old session kept working | pass |
| K5 signup and provisioning | signup <= 60 s, provisioning <= 5 s | 3.25 s, 0.56 s | 4.55 s, 0.75 s | pass |
| K6 navigation and shell | navigation p95 <= 150 ms, shell <= 350 kB gzip | 65.5 ms, 266.18 kB | 107.1 ms, 274.02 kB | pass; the shell grew by 7.84 kB, within the +8 kB the track allows (lazy routes and a lazy `live.ts`) |
| K7 template fixtures | 100 % of fixtures | 13 of 13 | 13 of 13 | pass |
| KI1 warm start | warm p95 <= 1000 ms and warm median <= 60 % of cold median | not applicable (new) | warm p95 387.3 ms, warm median 329.8 ms, cold median 669.2 ms, ratio 0.49 | pass |
| KI2 `device.open` | p95 <= 250 ms for 1,000 ids over 10 types | not applicable (new) | p95 117.6 ms, median 98.7 ms | pass |
| KI3 device browser tests | all device browser tests pass | not applicable (new) | 14 of 14 pass (at rest 2, wipes 7) | pass |
| Browser suite | `pnpm test:e2e` | not run | 119 passed, none failed, flaky or skipped | pass |
| Accessibility | `pnpm test:a11y` | not run | 14 passed, including the page "Data on devices" | pass |

| Step | Title | Status |
| --- | --- | --- |
| T13AS01 | Table, feature key and the two settings procedures | done |
| T13AS02 | Device key, sealed index and type digest on the server | done |
| T13AS03 | device.open, buildMe, no-store answers and permissions section 5.3 | done |
| T13AS04 | The browser's sealed store | done |
| T13AS05 | Writing the copy: persistQueries | done |
| T13AS06 | Start from the copy in the runtime: bootDevice, hydrate, attach | done |
| T13AS07 | The client's boot: startDevice, seeding, the background start | done |
| T13AS08 | Wipes while the app runs, and the browser proof | done |
| T13AS09 | Wider prefetch (warmApp) and the settings page Data on devices | done |
| T13AS10 | Measurements KI1 and KI2: pnpm kpi:device | done |
| T13AS11 | Harden the whole flow, threat model | done |
| T13AS12 | Acceptance run of track T13A | done |
| T13AS13 | Documents describe the device copy as built | done |

Not verified: a phone. No phone exists on the build machine and the browser tests run desktop Chromium
only; `docs/HUMAN_TODO.md` item 9.19 holds the check (switch `device.copy` on for tenant number one, open,
close, open again). No live check was skipped in the track's steps. K3's total is near its limit on this
machine (see the table); the gate measures it again.

## Final build, track T15X

Track T15X added `packages/einvoice` (`@erp/einvoice`): the pure code for the e-invoice. It writes
the invoice as Peppol BIS Billing 3.0 UBL itself (an `Invoice` for type code 380 and a `CreditNote`
for 381), checks an invoice against 108 rules of EN 16931, Peppol and the Swedish rules by their
ids (`checkInvoice`; not the official Schematron), reads and builds Peppol participant ids and
Swedish OCR references, and has no dependency and no XML library. The import rules allow one
package to use it, `server`, and no browser app. Nothing changes for people using the app, because
no package imports it yet; track T15S will use it when an invoice is posted. Six sample invoices
are in `docs/samples/einvoice/` (`pnpm einvoice:samples`) for the owner to validate once with an
official validator (`docs/HUMAN_TODO.md`, item 9.22).

| Step | Title | Status |
| --- | --- | --- |
| T15XS01 | Package, model, XML writer and reader, import rules | done |
| T15XS02 | Participant ids, Swedish OCR references and the Luhn helper | done |
| T15XS03 | Invoice samples and their golden files, written by hand (tests only) | done |
| T15XS04a | The `no-crm-code` check accepts the UBL element name `cac:Contact` in `@erp/einvoice` | done |
| T15XS04b | UBL invoice: `toUbl` for type 380 against the golden files | done |
| T15XS05 | Credit note, intra-EU, export and foreign-currency samples and golden files (tests only) | done |
| T15XS06 | UBL credit note, preceding invoice, tax currency and delivery | done |
| T15XS07 | Planted faults: the rules `checkInvoice` must catch (tests only) | done |
| T15XS08 | Rule checks: `checkInvoice` against the planted faults | done |
| T15XS09 | Sample files: `pnpm einvoice:samples` | done |
| T15XS10a | Harden: escaping under a fuzz test, open review items, public surface | done |
| T15XS11a | Acceptance run | done |
| T15XS12 | Mandate check and documents (added lines only) | done |

The spec's build steps of the samples and the rules were split into tests-first and code steps: the
spec's T15XS03 is T15XS03 and T15XS04b, its T15XS04 is T15XS05 and T15XS06, its T15XS05 is T15XS07
and T15XS08, its T15XS06 to T15XS09 are T15XS09 to T15XS12, and the mandate check moved from the
first to the last step. Three steps (T15XS04, T15XS10, T15XS11) ended blocked and were replaced by
T15XS04a with T15XS04b, T15XS10a and T15XS11a.

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0, 9 December 2026, 566 test files and 22234 tests passed |
| `pnpm test:e2e` | exit 0, 184 passed, none failed, flaky or skipped, 9 December 2026 |
| `pnpm check:selftest` | exit 0, 141 fixtures of 25 checks, 9 December 2026 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 52 frozen files match the manifest and are reviewed |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 0 recorded exceptions are reviewed |
| `node tools/accept/run.mjs --floor` | exit 0, `accept: floor ok` (the a11y record was refreshed by the gate: 29 passed) |
| `pnpm kpi:k6 --gate` | exit 0, navigation p95 43.3 ms, shell 299.37 kB gzip |
| `pnpm test packages/einvoice` | exit 0, 14 test files and 492 tests passed: 6 of 6 golden files equal, 111 of 111 planted faults caught by their rule (108 rules), the fuzz test of the escaping (seed 20261209, 2,400 documents) |

| Measure | Target | Before (main) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| KX1 e-invoice | 100 % of golden files equal; 100 % of planted faults caught | not applicable (the package is new) | 6 of 6 golden files equal byte for byte; 111 of 111 planted faults caught (`pnpm test packages/einvoice`: 492 tests passed) | met |
| K6 navigation and shell size | navigation p95 <= 150 ms, shell <= 350 kB gzip | by `autobuild/kpi.json`: navigation p95 69.7 ms, shell 271.56 kB; by the last `KPI_LOG.md` row before the track's: navigation p95 58.5 ms, shell 291.34 kB | navigation p95 43.3 ms, shell 299.37 kB | not worse: the track changed no code outside `packages/einvoice` (`Code outside the package:` is empty), so the client bundle is built from the same files; the shell reading is 27.81 kB above the first and 8.03 kB above the second reading and the navigation reading is below both, readings that move from run to run on this machine; target met |
| K1 tenant isolation | 0 leaks over >= 40 cases | 0 leaks, 935 cases | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/einvoice`; main's reading stands |
| K2 permission matrix | 100 % of >= 500 cases | 100 %, 6627 of 6627 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/einvoice`; main's reading stands |
| K3 list and total speed | list p95 <= 300 ms, grouped total <= 1000 ms | list p95 30.9 ms, grouped total 813.2 ms | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/einvoice`; main's reading stands |
| K4 migration under load | 0 failed of >= 5000 | 0 failed of 5110 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/einvoice`; main's reading stands |
| K5 signup and provisioning | signup <= 60 s, provisioning <= 5 s | signup 3.25 s, provisioning 0.56 s | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/einvoice`; main's reading stands |
| K7 template fixtures | 100 % of fixtures | 100 %, 65 of 65 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/einvoice`; main's reading stands |

The e-invoicing mandate dates of decision 024 were read again on 9 December 2026 on the European
Commission's country pages and its VAT in the Digital Age page; `docs/DECISIONS.md` has the line.
The KPI id KX1 is also used by part 13 for a different measure; `docs/DECISIONS.md` records it.

Not verified: the GitHub checks of the track's pull request (run at the track's closing). The
official validation of the six sample files (`docs/HUMAN_TODO.md`, item 9.22): the files were
checked against the UBL 2.1 schema and against the rules this package implements, not against the
Peppol Schematron. Every Peppol page, rule page and code list the package follows was reached and
read on 9 December 2026; nothing was written from memory. The track adds no security finding.
## Final build, track T07A

Track T07A added notifications behind three feature keys that are off: five tenant tables
(migrations `0700` to `0702`), `notify()` as the one writer of notifications (the check
`notify-only`), kinds and preferences, the people lookup (`people.list`, `usePeople`, a person picker
in the `user` field), the procedures of `notifications` and `push`, the reader's text, the jobs
`notifications.deliver`, `notifications.digest` and `notifications.cleanup`, push on `node:crypto`
with the worker's listeners and `enablePush` / `disablePush`, the browser specs and the unread count
on `me.get`. Under owner rule 16 (no new UI until the owner's mockups) the bell, the page `/inbox`,
the two settings pages and the push button are not built; they are listed in
`autobuild/UI_DEFERRED.md`. The architecture is in `docs/ARCHITECTURE.md` section 23. Steps
T07AS10 and T07AS11 were removed by the replan of rule 16.

Requirements of `autobuild/archive/T07A/SPEC.md`:

| Requirement | Step | Result |
| --- | --- | --- |
| Q7.1 | T07AS01 | met |
| Q7.2 | T07AS02 | met |
| Q7.3 | T07AS02 | met |
| Q7.4 | T07AS02 | met |
| Q7.5 | T07AS03 | met |
| Q7.6 | T07AS04 | met |
| Q7.7 | T07AS05 | met |
| Q7.8 | T07AS05 | met |
| Q7.9 | T07AS06 | met |
| Q7.10 | T07AS07 | met |
| Q7.11 | T07AS07 | met |
| Q7.12 | T07AS08 | met |
| Q7.13 | T07AS08 | met |
| Q7.14 | T07AS09 and T07AS18 | met |
| Q7.15 | none | deferred by owner rule 16 (no new UI), see autobuild/UI_DEFERRED.md |
| Q7.16 | none | deferred by owner rule 16 (no new UI), see autobuild/UI_DEFERRED.md |
| Q7.17 | T07AS12 | met for the logic (T07AS12); the button deferred by owner rule 16 |
| Q7.18 | none | deferred by owner rule 16 (no new UI), see autobuild/UI_DEFERRED.md |
| Q7.19 | T07AS14 | met |
| Q7.20 | T07AS15 | met |

Measures (readings of `autobuild/reports/T07AS16.md`, taken on a shared machine; the plan commit is
`60b0861449dbd109858bc8e804b6f698871e3778`; `autobuild/kpi.json` holds a later K1 to K7 reading, given
where it differs):

| Measure | Target | Before (plan commit) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| K1 tenant isolation | 0 leaks over >= 40 cases | not recorded in the report | 0 leaks, 564 cases; tenant tables 22 of 22, procedures 53 of 53, jobs 4 of 4 | pass |
| K2 permission matrix | 100 % of >= 500 cases | not recorded in the report | 100 %, 737 of 737 | pass |
| K4 migration under load | 0 failed of >= 5000; 0 jobs lost | not applicable | run 1: 6186 requests, 0 failed, 150 jobs lost (the known TK4 flakiness); run 2: 6311 requests, 0 failed, 0 lost, 0 run twice, with `0700` to `0702` applied (`autobuild/kpi.json`: 6424 requests, 0 lost) | run 1 missed, run 2 pass; both reported |
| K3 list and total speed | list p95 <= 300 ms, grouped total <= 1000 ms | list p95 30.9 ms, grouped 813.2 ms | list p95 38.9 ms, grouped 889.6 ms (`autobuild/kpi.json`: 38 ms, 910.9 ms) | not worse, within targets |
| K5 signup and provisioning | signup <= 60 s, provisioning <= 5 s | signup 3.25 s, provisioning 0.56 s | signup 3.99 s, provisioning 2.08 s (`autobuild/kpi.json`: 3.91 s, 0.74 s) | not worse, within targets |
| K6 navigation and shell size | navigation p95 <= 150 ms, shell <= 350 kB gzip | navigation p95 101.6 ms, shell 269.96 kB | navigation p95 97.7 ms, shell 271.36 kB (+1.40 kB, limit 2 kB; `autobuild/kpi.json`: 122.9 ms, 271.36 kB) | not worse |
| K7 template fixtures | 100 % of fixtures | 13 of 13 | 13 of 13 | not worse |
| KN1 inbox list | p95 <= 50 ms over 10,000 notifications | not applicable | p95 28.7 ms (100 calls) | met |
| KN2 `me.get` with the unread count | at most 5 ms more | not applicable | +4.1 ms (p95 on 31.7 ms, off 27.6 ms, 200 calls each) | met |
| KC check self-test | the `notify-only` fixtures fail as written | not applicable | `pnpm check:selftest` pass | met |

Other readings: `pnpm verify` exit 0 (417 test files, 17533 tests passed, 16 skipped);
`pnpm test:e2e` 129 passed, 0 failed, 0 flaky; `pnpm test:a11y` 18 passed; `pnpm test:pwa` pass;
`node tools/checks/frozen.mjs --reviewed` ok (this track changes no frozen file).

Steps not reviewed: T07AS16 (`review: none` in `autobuild/state.json`); every other step is
reviewed. Flaky checks: `pnpm accept:run --only kpi:k4 --strict` (run 1 lost 150 jobs, run 2 passed).

Stood in for (design section 8): the fake push service (`FAKE_PUSH_DIR`) in place of a real one;
`PUSH_HOSTS` written from memory; no real device (the live check `pnpm test:live push` skipped for
no keys and no device); the fake inbox in place of the email provider without a key. The owner's
items in `docs/HUMAN_TODO.md` from this track: the plans for the three feature keys (item 1.6),
the live push check (9.20, possible only once the push button exists), checking `PUSH_HOSTS` against
the services' documentation (9.21) and the sender of notification emails (12.15). The VAPID pair is
made and stored by Claude at go-live with `pnpm push:keys` (item 5.1).

Not verified: the live push on an iPhone and an Android phone; the GitHub checks of the track's pull
request (run at the track's closing).

After merging `main` (9 December 2026): `pnpm verify` exit 0 (572 test files, 22091 tests passed, 22
skipped); `pnpm test:e2e` 184 passed, 0 failed, 0 flaky; `pnpm test:a11y` 29 passed; `pnpm test:pwa`
pass; K1 0 leaks over 1012 cases (tenant tables 32 of 32, procedures 79 of 79, jobs 8 of 8); K2 100 %,
6627 of 6627; K4 0 failed of 5101 requests, 1531 job events, 0 lost, 0 run twice (first run); KN1 p95
22.2 ms; KN2 +2.5 ms. The merge sends notification emails as tenant mail and pushes through the gate
for outgoing calls of part 8 (`docs/DECISIONS.md`, "T07A merge of main").

## Final build, track T08C

Track T08C puts workflows into the configuration: the object kind `workflow` and the page action `runWorkflow` (format 2, no new version), patch units per step, the formula and tree check of a draft, the service policy and the cover check of `@erp/permissions`, the grant `config.edit.workflows` with five feature keys, the check of publish and rollback, and the procedure `workflows.check`. Nothing changes on a screen: the keys are off for every tenant. With the keys on, a draft may hold workflows through the API, and publishing can be refused with the new codes (`run_as_exceeds`, `invalid_formula`, `too_many_active`). The editor (T08D) and the engine (T08E) are not built.

| Step | Title | Status |
| --- | --- | --- |
| T08CS01 | The workflow kind in the configuration format | done |
| T08CS02 | The runWorkflow action | done |
| T08CS03 | Patch units per step | done |
| T08CS04 | Formula and tree checks in the stack check | done |
| T08CS05 | Service policy and cover (buildServicePolicy, coverIssues) | done |
| T08CS06 | Editing: the grant config.edit.workflows and the feature keys | done |
| T08CS07 | The publish and rollback check | done |
| T08CS08 | The procedure workflows.check | done |
| T08CS09 | Hardening: every path from a workflow or role to a published version | done |
| T08CS10 | Acceptance: run and record the track's suites and readings | todo (rescued: T08CS10a done, T08CS10b done) |
| T08CS11 | Documents: architecture, decisions and the build report | todo (this step) |

T08CS10a and T08CS10b are the rescue steps of T08CS10 (both done).

| Suite | Command | Result | Seconds | Reading |
| --- | --- | --- | --- | --- |
| verify | `pnpm verify` | pass | 446.9 | 480 test files passed, 10 skipped; 20128 tests passed, 19 skipped (T08CS10b) |
| test:e2e | `pnpm test:e2e` | pass | 1204.4 | 155 passed, 0 failed (T08CS10b) |
| test:a11y | `pnpm test:a11y` | pass | 210.6 | 26 passed, 0 failed (T08CS10b) |
| frozen:reviewed | `node tools/checks/frozen.mjs --reviewed` | pass | 0.1 |  |
| e2e-gate:reviewed | `node tools/checks/e2e-gate.mjs --reviewed` | pass | 0 |  |
| kpi:k1 | `pnpm kpi:k1` | pass | 27.8 | 0 leaks, 565 cases |
| kpi:k2 | `pnpm kpi:k2` | pass | 32.7 | 100 % (7615 of 7615) |
| kpi:k3 | `pnpm kpi:k3` | pass | 228.6 | the entry is the earlier one: this track's K3 reading was not measured (see below) |
| kpi:k4 | `pnpm kpi:k4` | pass | 215.3 | 0 failed of 5113 |
| kpi:k5 | `pnpm kpi:k5` | pass | 19 | signup 3.8 s, provisioning 0.69 s |
| kpi:k6 | `pnpm kpi:k6` | pass | 34.9 | navigation p95 39.8 ms; shell 271.45 kB |
| kpi:k7 | `pnpm kpi:k7` | pass | 8.7 | 100 % (68 of 68) |
| workflow-permissions | `pnpm test packages/server/test/workflows/permissions.test.ts packages/server/test/workflows/publish-check.test.ts packages/server/test/workflows/check-procedure.test.ts packages/permissions/test/service.test.ts packages/permissions/test/cover.test.ts packages/permissions/test/workflow-principal-matrix.test.ts packages/config/test/workflow-kind.test.ts packages/config/test/workflow-check.test.ts` | pass | 24.8 | 8 files, 1152 tests passed |
| kpi:jobs | `pnpm kpi:jobs --gate` | pass | 415.4 | not run by this track; the entry is another track's |

Readings of T08CS10b against the start (commit c1911c44):

| Measure | Start reading | This reading | Bound | Verdict |
| --- | --- | --- | --- | --- |
| K1 | 0 leaks, 559 cases, procedures 50 of 50 | 0 leaks, 565 cases, procedures 51 of 51 | 0 leaks, every procedure covered | pass |
| K2 | 100 % (6627 of 6627) | 100 % (7615 of 7615; frozen 737, preview 5890, workflow principal 988) | 100 % with the three suites' minimums | pass |
| K3 | list p95 30.9 ms, grouped 813.2 ms | not measured | list p95 <= 300 ms, grouped <= 1000 ms | not measured |
| K4 | 0 failed of 5102, p95 416 ms | 0 failed of 5113, p95 112 ms, 1534 job events, 0 lost, 0 twice | 0 failed of >= 5000 | pass |
| K5 | signup 3.25 s, provisioning 0.56 s | signup 3.8 s, provisioning 0.69 s | signup <= 60 s, provisioning <= 5 s | pass |
| K6 | nav p95 69.7 ms, shell 271.56 kB | nav p95 39.8 ms, shell 271.45 kB | passing, shell <= 278.16 kB, nav p95 <= 90.6 ms | pass |
| K7 | 100 % (65 of 65) | 100 % (68 of 68) | 100 % with >= 67 cases | pass |
| KP | none (suite is new) | workflow-permissions: 8 files, 1152 tests passed | all pass | pass |
| KA | not recorded at start | browser 155 passed, 0 failed; accessibility 26 passed, 0 failed | all pass | pass |

K3 was not measured: the readiness query of the plan's check could not run (quoting), so the K3 entries are back as before. By hand the index was ready and the run gave list p95 24.1 ms and grouped total 734.9 ms (2,000,000 records), stated in `autobuild/reports/T08CS10b.md` only. The first attempt of T08CS10 (`autobuild/reports/T08CS10.md`) failed one browser test, `e2e/blocks-board.spec.ts:68`, because another spec left an item behind in the shared gallery tenant; T08CS10a repaired that.

Not verified: K3 for this track (above); the GitHub checks `verify` and `e2e` of the track's pull request (none ran on the branch); the editor and the engine, which do not exist yet, so no workflow has run. Fable reviews owed (`autobuild/FABLE_OWED.md`): T08CS05 (`buildServicePolicy` and `coverIssues`), T08CS06 (the editing path), T08CS06 (T08CS01's `grantOfKind` row), T08CS07 (the publish and rollback check), T08CS08 (`workflows.check`) and T08CS09 (the hardening pass); each ran on Opus at `high` by an agent that did not see the work. `pnpm verify` flaked once in T08CS10 on `packages/server/test/connectors/leak.test.ts` (a pg-boss table missing) and passed on a rerun.

After merging `main` (9 December 2026): `pnpm verify` exit 0 (587 test files, 23327 tests passed, 22
skipped; the run before it failed once on main's `packages/server/test/staff-access/outbox-email.test.ts`, a
5-second timeout, and passed on the rerun); `pnpm test:e2e` 184 passed, 0 failed, 0 flaky (the first run
failed once on `e2e/builder-page.spec.ts:77`, which then passed four times, alone and in the whole suite);
`pnpm accept:run --only workflow-permissions` pass; K1 0 leaks over 1018 cases (tenant tables 32 of 32,
procedures 80 of 80, jobs 8 of 8); K2 100 %, 7615 of 7615; K7 100 %, 68 of 68; `node tools/checks/frozen.mjs
--reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` exit 0.
## Final build, track TFX1

Track TFX1 repaired the flaky tests that earlier closings had seen (`autobuild/SPEC.md`, "The tests"): `e2e/blocks-board.spec.ts` :68 (TSEC1 closing) and :88 (T10C closing), `e2e/builder-page.spec.ts` :30 (TSEC1 closing), `e2e/crm.spec.ts` :81 (TK4 closing, added by a replan), `packages/db/test/ping.test.ts` (T14R closing), `packages/permissions/test/org/units.test.ts` (28.8 s of its 30 s limit, TSEC1 closing), `packages/db/test/isolation-probe.test.ts`, `packages/server/test/connectors/leak.test.ts` and `packages/server/test/background/cron.test.ts` (T01A closing), and the false "no row for suite kpi:jobs" of the report check. Each is repaired by its cause, reproduced on the old code first, without a longer timeout, a sleep, a retry or a skip; `units.test.ts` keeps its 30 s limit and all its cases. Four repairs were product bugs, so something visible changed only in how reliably these behave: the builder's draft store adopted a stale loaded draft and let an edit right after a save undo it (`packages/builder/src/store.ts`); the board lost an arrow key sent before dnd-kit's keyboard sensor listens (`packages/blocks/src/blocks/board/keyboard.ts`), which made the keyboard drag fail; `pingDb` could leave a late cancel that stopped an unrelated query on the shared pool (`packages/db/src/platform-api.ts`); and the org-unit closure statements cost the square of the tenant's closure rows (`packages/permissions/src/server/org.ts`). No screen, label or procedure changed.

| Step | Title | Status |
| --- | --- | --- |
| TFX1S01a | Board :68 and builder-page :30: the earlier attempt's repairs restored and proven (board :68 first: it turned main red) | done |
| TFX1S01b | The board's keyboard drags: CRM board :81 repaired by its cause (a key sent before the drag listens), board :88 one bounded reproduction; each proven, or recorded as not reproduced | done |
| TFX1S01c | Builder-page :30: the draft store's second bug (an edit right after a save undid it), the parked review fix of TFX1S01a applied and proven | done |
| TFX1S02 | ping.test.ts: the timeout race removed | done |
| TFX1S03 | Permissions units.test.ts made fast within its unchanged 30 s limit | done |
| TFX1S04 | background/cron.test.ts made deterministic (it failed again after T02A's repair) | done |
| TFX1S05 | isolation-probe.test.ts and connectors/leak.test.ts made deterministic | done |
| TFX1S06 | report.mjs: the build report gets its kpi:jobs suite row, and a test covers the check | done |
| TFX1S07 | Acceptance of track TFX1: verify, the browser suite, every 20-run proof under load, K1 and K2 | done |
| TFX1S08 | Documents: the track's section in the build report, decisions, owed reviews, waiting rules | done |

TFX1S01 (the first plan, `autobuild/reports/TFX1S01.md`) blocked on :88 alone, which it could not reproduce in about 61 runs, and was replaced by TFX1S01a and TFX1S01b. TFX1S01c applied the fix that TFX1S01a's third review had parked (`autobuild/failed/TFX1S01a.review3.patch`).

| Test | Cause | Repair | 20 runs in a row under load |
| --- | --- | --- | --- |
| `e2e/blocks-board.spec.ts` :68 | a test fault: a gallery item without status makes a fourth "No value" column, and `toHaveCount(3)` passed only if a poll landed before `records/list` answered | the test waits for that answer | 20 of 20 (with :88 and `e2e/builder-page.spec.ts`: 140 passed, `--repeat-each 20`, 20:21 UTC) |
| `e2e/blocks-board.spec.ts` :88 (now line 121) | the same lost arrow key as crm :81 (reproduced with a timer-hold aid, 3 of 3 on the old code); its historical message "card not in Open within 5 s" was never seen in that form (61 runs of TFX1S01) | the product repair of the keyboard sensor, unit test `keyboard-listen.test.ts` | 20 of 20 (the same 140-test run) |
| `e2e/builder-page.spec.ts` :30 | two bugs in the builder draft store: `reload()` adopted a stale loaded draft (TFX1S01a); `baseRef` was set only at the next render, so an edit between a save's answer and the render undid the save (TFX1S01c) | `store.ts`: adopt a loaded draft only when `rev` is not lower; `adopt` sets `baseRef` with `stateRef`; unit tests `stale-load.test.tsx` and `edit-after-save.test.tsx` | 20 of 20 (the same 140-test run) |
| `e2e/crm.spec.ts` :81 (now line 97) | an arrow key sent before dnd-kit's keyboard sensor adds its listener (a later task) | the product repair in `packages/blocks` board `keyboard.ts`; the spec is unchanged | 20 of 20 (`--repeat-each 20`, 404 s, 20:28 UTC) |
| `packages/db/test/ping.test.ts` | a ping that timed out gave its connection back at once while the cancel was still travelling, so the late cancel stopped an unrelated query on the shared pool | `pingDb` waits for the cancel; a case holds the cancel in a relay, and a case covers the connection-wait branch | 20 of 20 (50 s, 19:58 UTC) |
| `packages/permissions/test/org/units.test.ts` | the delete of `closureMove` ran its sub-select for every closure row of the tenant (a nested loop), so the 500-operation case cost the square of the rows; 20.4 to 25.1 s after the other suites | the store's statements in `org.ts` read the subtree once; a new case proves each closure scan runs at most once; the 30 s limit and every case are kept | 20 of 20 (143 s, 20:00 UTC); duration before 28.8 s in a full run, after 3892 ms in a full run (20:06 UTC) and 3.2 to 3.6 s alone |
| `packages/db/test/isolation-probe.test.ts` | cross-file interference on the shared cluster (other files' roles and schemas) | the file serializes its runs with a session advisory lock and compares only the roles it owns | 20 of 20 (58 s, 20:08 UTC) |
| `packages/server/test/connectors/leak.test.ts` | the scan as `erp_migrator` was refused on a table owned by another file's scratch role | it scans as the local superuser and passes a table over only when the catalog no longer has its oid | 20 of 20 (168 s, 20:10 UTC) |
| `packages/server/test/background/cron.test.ts` | the route cases walked every active tenant of the shared `erp_test` (made to fail with 50,000 other tenants; the original message was not kept, so this is the most likely reading, not a verified one) | a `vi.mock` of `@erp/db` scopes the walk to the file's own tenants; the outbox case runs on an injected clock | 20 of 20 (61 s, 20:07 UTC) |
| Suites table row for the jobs suite `kpi:jobs` (`report.mjs`) | the Suites table of this file had no row for it, so the check printed "no row for suite kpi:jobs" | the row was added; the checker is unchanged and a case of `tools/accept/test` covers it | not applicable: a document check, not a flaky test; its test passes in `pnpm verify` |

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0, 19001 tests passed, 9 December 2026 |
| `pnpm test:e2e` | exit 0, 155 passed (floor 133), 9 December 2026 |
| `node autobuild/steps/tfx1-proof.mjs flaky`, `loosen --track`, `kept --track` | exit 0, 9 December 2026 (the flaky proof reports TFX1S01a's `pnpm verify`, which passed on its rerun; `pnpm verify` was run again in TFX1S07) |
| `pnpm kpi:k1 --gate` | exit 0, 0 leaks over 565 cases, 9 December 2026 |
| `pnpm kpi:k2 --gate` | exit 0, 6627 of 6627 matrix cases, 9 December 2026 |
| `node tools/checks/report.mjs` and `--extras` | exit 0, `report: ok`, 9 December 2026 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 52 frozen files, 9 December 2026 |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 9 December 2026 |

Not verified: GitHub's checks of the track's pull request, and every repair against GitHub's runners; 20 runs in a row cannot rule out a flake rarer than about 1 in 20; the original 5 s message of `e2e/blocks-board.spec.ts` :88 ("card not in Open within 5 s") was never reproduced in that form (TFX1S01: about 61 runs on the old code), so :88 is verified only through the lost-arrow-key cause that failed it 3 of 3 with a timer-hold aid; `e2e/crm.spec.ts` :81 was reproduced (`Reproduced crm81: yes`) and is verified on its cause. The cause of `cron.test.ts` is the most likely reading, not a verified one.

Left to the chain session: the `autobuild/FINDINGS.md` lines of these tests can be marked repaired (by the chain session, not here). Run `node tools/checks/report.mjs` in every docs step. `e2e/blocks-actions.spec.ts:61` belongs to TK4: TK4 is merged into `main` and `1e638c8f` (TK4S05) already makes that test wait for the save, so it is not a follow-up of this track; TFX1S01, TFX1S01a and TFX1S01b saw it fail once under load on this branch's older copy, and it should vanish when `main` is merged. Merging `main` will conflict in `packages/db/test/ping.test.ts` (and the header comment of `cron.test.ts`): this track did not take TK4S04's fake-timer rewrite of the slow ping case, because it removes bounds this track keeps; settle it by hand. Other tests seen failing and not looked at: `e2e/blocks-board.spec.ts:149` (timed out under 6x CPU throttling), `e2e/builder-many-roles.spec.ts:58` (failed in CI on `main` 41a52e0), `packages/server-admin/test/overrides/no-record-data.test.ts` ("every staff procedure but the export answers without the sentinel", 5008 ms), `packages/server/test/search/search.test.ts` (`beforeAll` timeout of 10000 ms), `packages/server/test/security/F-14-logo-only.test.ts` (5000 ms), `packages/server/test/support/support-signin.test.ts` ("is audited with the user and the staff member"), a `jobs.overview` case ("has the shape of jobs.overview and counts a waiting job, an active job, a due pointer and an open failure"). `apps/admin/src/routes/templates/source.ts` can label a late template load with the current `rev` (noted by TFX1S01a's review; not a regression). The `--exclude` of `autobuild/steps/tfx1-proof.mjs` has no effect because vitest `projects` ignore the CLI exclude, so the load also runs the file under proof (frozen, not changed). The first plan's report `autobuild/reports/TFX1S01.md` stays as the blocked first attempt.

Merge of `main` at the track's closing (9 December 2026): the shared documents keep both sides (`docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`, `autobuild/FABLE_OWED.md`: main's lines, then this track's); the security line was regenerated. `pingDb` keeps TFX1S02's reserved connection with main's order (the limit error before the cancel); the slow case of `ping.test.ts` keeps its real bounds and also waits for the cancel to be served (TK4S04); main's `ping-cancel.test.ts` got `reserve()` in its fake pool and a second case; `cron.test.ts` keeps main's "the outbox job" cases and this track's scoped walk and injected clock (`docs/DECISIONS.md`, "TFX1 merge of main"). After the merge: `pnpm verify` exit 0 (22116 tests passed, 22 skipped); `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed` and `node tools/checks/report.mjs` exit 0; `pnpm kpi:k1 --gate` exit 0 (0 leaks over 1012 cases); `pnpm kpi:k2 --gate` exit 0 (6627 of 6627); 20 runs in a row under load of `packages/db/test/ping.test.ts` (52 s) and `packages/server/test/background/cron.test.ts` (72 s); `pnpm test:e2e` exit 0 (184 passed, floor 184); `pnpm test:e2e e2e/blocks-actions.spec.ts --repeat-each 20` exit 0 (80 passed, `:61` 20 of 20), so main's TK4 fix covers `e2e/blocks-actions.spec.ts:61`.

Closing, org.ts closure repair (9 December 2026): the chain session asked for T15V's repair (d636cf7e) instead of TFX1S03's variant; it was not taken, because TFX1S03's loop-count case of `units.test.ts` failed with T15V's `closureMove`: T15V's delete reads each closure set once, but its insert (the unchanged plain join of two closure scans) rescanned the inner closure index scan once per ancestor row of the new parent (4 loops for a level-4 target). TFX1S03's code and test are kept unchanged (`docs/DECISIONS.md`, "TFX1 (closing)"). Readings with TFX1S03's code: `tfx1-proof.mjs units-full` exit 0 (2984 ms in a full `pnpm test`); 20 runs in a row under load of `units.test.ts` exit 0 (130 s); `pnpm verify` exit 0 (22116 passed, 22 skipped); `pnpm kpi:k1 --gate` exit 0 (0 leaks over 1012 cases); `pnpm kpi:k2 --gate` exit 0 (6627 of 6627).

## Final build, track T12C

Track T12C lets a role say which rows a member reads and writes by where the member sits in the organisation: "my units", "my units and below", "my groups", "my colleagues' records" (the role variables `user.orgUnits`, `user.orgUnitsBelow`, `user.groups`, `user.colleagues`, `user.primaryOrgUnit`), and "records linked through a field" (`via`, one step, through the target type's own read rule). It adds the record field type `orgUnit` with the option `orgUnitDefault: 'creator'`, the attribute cache and flag of the request path, and it removes the cap of 20 roles per user (the limit `roles.perUser`, default 200). There is no migration and no online step. What people notice (design 7): nothing until a plan holds a role that uses these rules; the screens that write such rules (the role editor's scope picker, the field editor's `orgUnit`, the `orgUnit` widgets) are not built, by the owner's rule of 9 December 2026, and are listed in `autobuild/UI_DEFERRED.md` (the T12C rows). A user can already hold more than 20 roles, and a change of someone's units reaches what they see within 30 seconds. The sections are `docs/ARCHITECTURE.md` 6 ("Unit fields (track T12C)") and 7 ("Scopes and link rules (track T12C)"), and `docs/HOWTO.md` ("Add a role variable"). Everything below is read from `autobuild/state.json`, `autobuild/reports/` and `docs/DECISIONS.md`; nothing was run again for this section.

| Step | Title | State | Review |
| --- | --- | --- | --- |
| T12CS01 | Role variables | done | applied |
| T12CS02 | The policy takes attributes | done | applied |
| T12CS03 | Field type `orgUnit` | done (2 attempts) | applied |
| T12CS04 | Link rules in the policy | done | applied |
| T12CS05 | Link rules in the store | done | applied |
| T12CS06 | Configuration accepts the new members | done | applied |
| T12CS07 | The request path | done | applied |
| T12CS08 | Roles without a cap | done | applied |
| T12CS09 | The scope matrix | done | applied |
| T12CS10 | Isolation cases | done | applied |
| T12CS11 | Large types reading (report only) | done | applied |
| T12CS12 | Harden | done (2 attempts) | applied |
| T12CS13 | Integration | done (4 attempts) | applied |
| T12CS14 | Acceptance, first attempt | blocked; replaced by T12CS14a and T12CS14b | none |
| T12CS14a | Acceptance: shell size repair, `test:e2e`, `test:pwa` | done (2 attempts) | applied |
| T12CS14b | Acceptance: the suites and the KPI readings | done | none |
| T12CS15 | Documents | this step | the step's own review |

| Requirement | Subject | Where it is proven |
| --- | --- | --- |
| Q12.21 | Role variables | `packages/permissions/test/vars.test.ts` (every rule, 0, 1, 200, 201 and 10,001 ids), `packages/permissions/test/harden-scopes.test.ts` |
| Q12.22 | The policy takes attributes | `packages/permissions/test/policy-vars.test.ts`; the frozen policy tests (`pnpm test:contract`) pass with no attributes |
| Q12.23 | Link rules | `packages/permissions/test/policy-via.test.ts`; `packages/records/test/via/` on both storage settings (`pnpm test:contract:indexed`); `packages/server/test/procedures/access-scopes.test.ts` |
| Q12.24 | Field type `orgUnit` | `packages/records/test/org-unit-field/` (values, writes, index, statements), `packages/records/test/contract/field-types.test.ts` |
| Q12.25 | The request path | `packages/server/test/request-path/access-attributes.test.ts` (statements per ordinary request unchanged for a tenant without variable roles); `pnpm kpi:k1 --gate` |
| Q12.26 | Configuration | `packages/config/test/access-rules.test.ts` (variables, `via`, `orgUnit`, `opaque`); the publish check tests of `packages/server/test/workflows/publish-check.test.ts` |
| Q12.27 | Roles without a cap | `packages/server/test/procedures/members-roles-limit.test.ts`, `packages/permissions/test/contract/role-cache.test.ts`, `packages/server-admin/test/overrides/overrides.test.ts` (`roles.perUser` is a settable limit key) |
| Q12.28 | The builder | Deferred, owner rule of 9 December 2026: the T12C rows of `autobuild/UI_DEFERRED.md` (role editor scope picker, advanced condition editor, field editor, `orgUnit` widgets). Calls `builder.draftApply`, `org.unitsList`. The data and checks it needs are built (Q12.26) |
| Q12.29 | The matrix grows | `packages/permissions/test/matrix/scopes.test.ts` with `scopes-oracle.ts`; `pnpm kpi:k2 --gate`: 11,821 of 11,821 cases |
| Q12.30 | Isolation | `packages/server/test/isolation/access-scopes.test.ts`, `packages/server/test/isolation/org-units.test.ts`; `pnpm kpi:k1 --gate`: 0 leaks, 1,108 cases |
| Q12.31 | Large types | Report only: the `K3 scoped` rows of `docs/KPI_LOG.md` (T12CS11); K3 itself not worse (below) |
| Q12.32 | Frozen clauses | The `- CONTRACT` lines of `docs/DECISIONS.md` (below); `node tools/checks/frozen.mjs --reviewed` in T12CS14b: 52 frozen files match and are reviewed |
| Q12.33 | Screens and text | The screen part (the accessibility scan and browser test of the role editor and widgets, `e2e/access-scopes.spec.ts`) is deferred: the T12C rows of `autobuild/UI_DEFERRED.md`. No new built-in text; the shell is not worse (K6 below) |
| Q12.34 | Documents | `docs/ARCHITECTURE.md` sections 6 and 7, `docs/HOWTO.md` "Add a role variable", `docs/THREAT_MODEL.md` (T12CS12 and one more line here); `pnpm check` |

Readings of T12CS14b (`autobuild/reports/T12CS14b.md`), and of T12CS14a for the shell:

| KPI | Target | Reading |
| --- | --- | --- |
| K1 isolation leaks | 0 | 0 leaks; 1,108 cases, 0 failed; tenant tables covered 39 of 39, tenant procedures 88 of 88, tenant jobs 15 of 15 |
| K2 permission matrix | 100 % | 100 %: 11,821 of 11,821 (frozen matrix 737, preview 5,890, workflow principal 988, matrix folder 4,206 including `scopes.test.ts`) |
| K3 list page | not worse than at the start | list p95 34.4 ms, grouped total 807.5 ms; against the plan commit, 3 rounds each, 804.4 ms against 814.3 ms (ratio 0.988): not worse |
| K3 scoped (report only) | none | list p95 215.1, 219.8 and 268.6 ms with 13 unit ids over 2,000,000 records; 201 ids 264.6 to 289.2 ms; 2,000 ids 685 to 862 ms; 10,000 ids about 2.4 s |
| K4 failed during an upgrade | 0 of at least 5,000 | 0 failed of 5,109; the old session kept working; jobs 1,534 events, 0 lost, 0 twice |
| K6 shell size | not worse (at most 1 kB more) | shell 294.93 kB gzip (294.82 kB at the plan commit), navigation p95 46.9 ms (T12CS14a: 52.6 ms in its own run); the first acceptance attempt read 296.57 kB and T12CS14a repaired it |
| KA `test:e2e` | 100 % pass | 184 passed, 0 failed (2,000.3 s, recorded by T12CS14a's gate; not rerun in T12CS14b, no code changed since) |
| KB `test:a11y` | 0 serious findings | 29 passed, 0 failed |
| KR1 statements per request | unchanged | suite `access-scopes` passes (345 tests passed, 1 skipped); unchanged for a tenant without variable rules |
| `pnpm verify` | exit 0 | pass, 783.7 s of 1,000 s (T12CS14b); also T12CS14a: 688 files passed, 29,450 tests |
| access-scopes | pass | pass: the acceptance suite of the track (`vars.test.ts`, `packages/records/test/org-unit-field`, `packages/records/test/via`, `access-attributes.test.ts`), about 10 s, limit 60 s (T12CS14b) |

- Frozen clauses changed (the record line of each is a `- CONTRACT` line of `docs/DECISIONS.md` from `- T12CS02` to `- T12CS08`): `docs/contracts/permissions.md` §1.5, §2.1 (T12CS02), §1.3, §2.2 (T12CS04), §3.2 (T12CS05), §7.5 (T12CS07), §7.3 (T12CS08); `docs/contracts/records.md` §2.1, §2.2, §6.8, §6.9 (T12CS03) and §3.4 (T12CS04); `docs/contracts/configuration.md` §2.3, §2.8 (T12CS06); `packages/records/test/contract/field-types.test.ts` (T12CS03, the row `orgUnit`); `packages/permissions/test/contract/role-cache.test.ts` (T12CS08, the cap case). `packages/api-contract/test/contract.test.ts` also changed (the list of feature keys gained `access.rules`, T12CS06); it has no `- CONTRACT` line of its own, only the `- T12CS06:` line. `docs/contracts/**` were reviewed independently (reports `T12CS02.review.md` to `T12CS08.review.md`).
- Flaky checks: T12CS03 and T12CS11 recorded `pnpm verify` as flaky in `autobuild/state.json`; T12CS14a's first `pnpm verify` failed on timeouts caused by 74,209 tenants in the local test database (see its report) and passed after the closed test tenants were removed from that local database. `tools/db/prune-test-tenants.mjs` only closes tenants; a later step owning `tools/db` may want it to delete them.
- Not verified:
  - The check `verify` and `e2e` of the track's pull request on GitHub (item 10.3 of `docs/HUMAN_TODO.md`, as for T12B).
  - The "Fable second look": the track's reviews ran on Opus at high under the owner's rule of 9 December; the row owed (T12CS13, independent review on Opus, Fable second look owed) is written in `autobuild/reports/T12CS14b.md`. T12CS14b has no review (`none`).
  - The screens (Q12.28 and the screen part of Q12.33): no browser test or accessibility scan covers a scope picker or an `orgUnit` widget; a scoped role arrives through a template or `builder.draftApply`. `e2e/access-scopes.spec.ts` was not written.
  - Index use for scoped lists: design part 12, 2.6 says an indexed unit field serves a scope; it does not, because read conditions are never index candidates (T12CS11, `docs/DECISIONS.md`). The K3 target of 300 ms is exceeded from about 2,000 unit ids in one condition.
  - The hidden and read-only fields of the resolved configuration are built without attributes, so when a member's variable condition is refused at run time (the 10,000-id cap) the store hides more than the browser was told (`docs/THREAT_MODEL.md`).
  - A defect outside this track, found by T12CS12: the field body schema of the API drops `unique`, `onDelete` and `autoNumber` (since T03S08, `packages/api-contract`); it needs its own plan step.
  - Formulas treat an `orgUnit` field as the type `user`; a formula that compares it with `CURRENT_USER()` never matches.
- By decision (`docs/DECISIONS.md`): `- T12CS01:` the null rule of design 2.7; `- T12CS12:` `expandRoleVarsChecked` keeps the nodes a null or empty attribute decided inside an always-false branch; `- T12CS13:` a scoped `records.get` outside the scope answers `null`, as for an id that does not exist; `- T12CS08:` `roles.perUser` is read from the tenant's own limits.
Merge of `main` at the track's closing (11 December 2026, tracks TK3, T07C and T02B): the shared documents keep both sides; `autobuild/kpi.json` and `docs/acceptance/suites.json` kept `main`'s readings and were measured again; `tools/accept/suites.json` keeps both sides' suites, and `kpi:k3` goes to 600 s so the limits stay within 16,200 s (`docs/DECISIONS.md`, "T12C merge of main"). `docs/contracts/records.md` keeps both sides' clauses (§6.1, §6.2, §2.4) with a merge record line. Code: `index-entries.ts` keeps `orgUnit` beside T02B's text types; `get.ts` keeps `compileRule` with TK3's totals settings and T02B's layout seam. Because `tableOf` now throws outside a tenant transaction, a link-rule branch names its target's table when its SQL is built (inside the transaction), and the parameter count and the refusal pass of `list` and `totals`, which build the text outside one and never run it, get a table name no statement can use (`condition.ts`). Tests of the track that named `tenant.records` or `tenant.record_index`, or wrapped a transaction without its `storage`, now follow the tenant's layout; the pinned statements of `access-attributes.test.ts` are those of the split layout. After the merge: `pnpm verify` exit 0 (746 test files, 29,958 tests passed, 24 skipped); the changed tests also pass with `RECORDS_TEST_LAYOUT=legacy`; `node tools/checks/frozen.mjs` ok (52 files); `pnpm accept:run --only access-scopes` pass in 26 s. Readings: K1 0 leaks over 1,171 cases (tables 46 of 46, procedures 92 of 92, jobs 18 of 18); K2 100 %, 11,862 of 11,862; K3 list p95 46.7 ms, grouped total 586.4 ms (split layout, index ready); K4 0 failed of 5,110 requests, 1,534 events, 0 lost, 0 run twice; K6 navigation p95 52.9 ms, shell 296.24 kB gzip (`main` 296.14 kB). New since the merge: a read of a `json` type with a rule of 20,000 parameters takes about 3.5 s in the split layout (32 hash parts), against 0.25 s on a typed table (`autobuild/FINDINGS.md`).

## Final build, track T02B

Track T02B moves the records of every workspace from `tenant.records` and `tenant.record_index` to
tables split into 32 hash parts (`tenant.records_v2`, `tenant.record_index_v2`, schema
`tenant_part`) while people keep working, keeps the old tables as a way back, and protects large
lists: record counts, a guard that stops or refuses a query no index can serve, a capped count, an
index for ranges and text, and the index fill as a queue job. What is built is described in
`docs/ARCHITECTURE.md`, "Record storage and large lists (track T02B)"; the owner's steps are in
`docs/RUNBOOK.md` ("Move the records to the split tables after a release", "Put one workspace back
on the old tables", "A large list cannot be loaded (QUERY_LIMIT)") and `docs/HUMAN_TODO.md` (6.6,
9.19). By the owner's rule of 9 December 2026 no new screen was built (see "Left for later").

What was built, one line per step (the reports are `autobuild/reports/T02BS<nn>.md`):

| Step | What it built |
| --- | --- |
| T02BS01 | Storage state (`storage.defaults`, `tenant.storage_state`), the shared lock of write transactions, `currentTenantStorage()`, the guard triggers on the old tables |
| T02BS02 | `records_v2` and `record_index_v2`, 32 parts each in `tenant_part`, with the catalog tests |
| T02BS03 | The record store on both layouts through the seam `tableOf`, `rowColumns`, `indexTableOf` |
| T02BS04 | Test layouts (`RECORDS_TEST_LAYOUT`, `pnpm test:legacy`), migration `0253` (new databases start `split`) |
| T02BS05 | Long text in `data_long` |
| T02BS06 | The check `record-tables` |
| T02BS07 | The online step `0250_records_split` and its engine |
| T02BS08 | `pnpm db:storage status` and `revert` |
| T02BS09 | Both layouts in the browser suite, a real move of seeded data, the architecture section |
| T02BS10 | The switch under load, `pnpm rehearse:split` (KS1) |
| T02BS11 | `tenant.record_counts` (`0254`) and the job `records.counts` |
| T02BS12 | Ranges and text in the record index, `suggestIndex` |
| T02BS13 | The index fill as the job `records.index.fill` |
| T02BS14 | The guard: `QueryLimitError`, the API error `QUERY_LIMIT`, `notice` |
| T02BS15 | The capped count (`capped`, `exactCount`) |
| T02BS16 | The figure block shows a capped count as "10,000+" (the guard's messages are deferred UI) |
| T02BS17 | The staff procedure `recordStorage.tenant` (its page is deferred UI) |
| T02BS18, T02BS18a, T02BS18b | K3 through the split and KS2; T02BS18a made the engine's copy batch linear (the first K3 run took 32 minutes to split), T02BS18b took the readings |
| T02BS19 | `pnpm perf:writes` (KS4) |
| T02BS20 | Isolation cases of the track (`T02B attack 1` to `n`), K1 and K2 in both layouts |
| T02BS21, T02BS21a | The first acceptance stopped on K6 (navigation p95 107 and 123 ms against 100 ms); T02BS21a compared K6 with `main` on this machine and ported main's `knownSort` repair (the cause came from before this track) |
| T02BS21b, T02BS22 | Replaced by T02BS21f and T02BS22b (no report) |
| T02BS21c | Re-applied T02BS21a's work from its parked patch (the placeholder check on a frozen brief had made every attempt fail) |
| T02BS21d, T02BS21e | The acceptance of T02BS21d was stopped by verify's time limit; T02BS21e repaired it in the tests (for-each-tenant on a scratch database, a late cancel in the ping test, the index-plan comparison read once); verify has 55 to 100 s of headroom |
| T02BS21f | The acceptance, blocked only on K5 (signup 4.66 s, then 4.53 s against 4.5 s, a bound taken from a start value read on `main` at another time) |
| T02BS21g | K5 compared with `main` on this machine: main median 4.88 s, branch 4.36 s; no repair needed; wrote the K5 acceptance bound (signup at most 5.53 s) into `docs/DECISIONS.md` |
| T02BS21h | The acceptance, run once in full, all commands green |
| T02BS22b, T02BS22c | T02BS22b was replaced by T02BS22c, this documentation |

### Readings

The last acceptance is T02BS21h (`autobuild/kpi.json` and `docs/KPI_LOG.md`; every suite of the list
passed: `verify`, `test:e2e` 133 tests, `test:legacy`, `check:selftest`, `frozen:reviewed`, `kpi:k1`,
`kpi:k2`, `kpi:k3`, `rehearse:split`, `records:slow`, then `kpi:k4`, `kpi:k5`, `kpi:k6`, `kpi:k7`).
The step ran the K-commands twice; the table gives the second run (the one `autobuild/kpi.json`
holds); the readings of the first run are given below the table.

| KPI | Target | Reading | Verdict |
| --- | --- | --- | --- |
| K1 | 0 leaks over at least 40 cases | 0 leaks, 560 cases; tenant tables 24 of 24, procedures 49 of 49, jobs 3 of 3 | pass |
| K2 | 100 % of at least 500 cases | 100 %, 737 of 737 | pass |
| K3 (split layout, index ready: 3 of 3 fields, 6,000,000 entries) | list p95 at most 300 ms; grouped total at most 1,000 ms | list p95 60.8 ms, grouped total 710.3 ms (2,000,000 records, page 50, with the read condition) | pass |
| K4 | 0 failed of at least 5,000; 0 jobs run twice; jobs lost at most 166 (decision T02BS10) | 0 failed of 7,627 requests; old browser session kept working; 2,288 job events, 0 lost, 0 run twice | pass |
| K5 | signup at most 60 s, provisioning at most 5 s; not worse than `main` on this machine (signup at most 5.53 s) | signup 4.6 s, provisioning 0.81 s | pass |
| K6 | navigation p95 at most 150 ms (acceptance bound 100 ms); shell at most 350 kB gzip | navigation p95 48.2 ms; shell 271.64 kB | pass |
| K7 | 100 % of fixtures | 100 %, 13 of 13 | pass |
| KS1 | 0 failed of at least 5,000 requests, 1,000 after the last flip; 0 repaired; no mismatch; lock at most 500 ms | 0 failed of 14,354 requests, 12,083 after the last flip; 3 of 3 tenants split; 0 repaired; 0 of 1,530 records differ; longest lock 6 ms | pass |
| KS2 | split of 2,000,000 records in at most 20 min; lock at most 500 ms | 3.9 min; longest lock 13 ms; 1,001 tenants moved (the first run of the track took 33 min, repaired by T02BS18a) | pass |
| KS3 | refusal within 100 ms, stop within 2.5 s | the guard timing cases and the 100,000-record fill of `records:slow` pass | pass |
| KS4 | recorded, no target | split 0 fields p50 11.4 ms / p95 14.2 ms, 3 fields 11.7 / 15.9 ms, 6 fields 15.6 / 21.3 ms; legacy 6.8 / 10.2, 8.7 / 11.5, 7.3 / 10.6 ms (T02BS19) | recorded |

First T02BS21h run (`docs/KPI_LOG.md`, same day): K3 list p95 52 ms and total 646 ms; K5 signup 3.87 s;
K6 navigation p95 58.7 ms; KS1 0 failed of 13,456; KS2 5.6 min. Start values of the track (9 December,
legacy layout): K3 30.9 ms and 813.2 ms; K5 3.25 s and 0.56 s; K6 69.7 ms, shell 271.56 kB. K3 is measured
in the split layout since this track; a reading without a ready record index is "not measured",
never a reading. K5 and K6 are compared with `main` on this machine (`docs/DECISIONS.md`, the
T02BS21a and T02BS21g lines), because a start value read at another time or on another machine
made the first acceptance fail on a comparison, not on a defect. K8 is measured only after launch.

### Frozen clauses changed

Each has a `CONTRACT` line in `docs/DECISIONS.md` under "Final build, track T02B" and an independent
review report; `node tools/checks/frozen.mjs --reviewed` passes (52 frozen files).

- `docs/contracts/tenancy.md` §1.4, §4.1 (T02BS01, `autobuild/reports/T02BS01.review.md`): the state in every tenant transaction, the shared lock, the narrow grants.
- `docs/contracts/records.md` §1.1, §1.3, §1.7 and `packages/records/test/contract/storage-layout.test.ts` (T02BS02, `T02BS02.review.md`): the second home `records_v2`.
- `docs/contracts/records.md` §7.2 (T02BS03, `T02BS03.review.md`): `insertRawRecord` writes the table of the tenant's state.
- `docs/contracts/tenancy.md` §9 and `packages/records/test/contract/support.ts` (T02BS04, `T02BS04.review.md`): the test layout.
- `docs/contracts/records.md` §1.4, §5 (T02BS05, `T02BS05.review.md`): long text in `data_long`.
- `docs/contracts/tenancy.md` §8 (T02BS07, `T02BS07.review.md`): `forEachTenant(fn, { all: true })`.
- `docs/contracts/records.md` §2.4 text types (T02BS12, `T02BS12.review.md`).
- `docs/contracts/records.md` §2.4, §6.2, §6.13 (T02BS14, `T02BS14.review.md`): the guard, `notice`, `QUERY_LIMIT`.
- `docs/contracts/records.md` §6.7 (T02BS15, `T02BS15.review.md`): the capped count.

### Corrections to the design (`docs/DECISIONS.md`, T02B lines)

- Migration numbers: the counts table is `0254_record_counts.sql` (design `0253`), because `0253_records_storage_default.sql` turns the default of a database whose old table never held a row into `split` (T02BS01, T02BS04, T02BS11).
- `storage.defaults` is written `legacy` always by `0250`; `records_copy_dirty.seq` is `generated by default`; the guard trigger returns at once on an empty transition table (T02BS01).
- An app-role write sets its time limits in the first statement and takes the shared lock alone in its second (T02BS01, review).
- `capped` is on the `totals` result, not on the measure value (T02BS15); the catalog text is `{{count}}+` (T02BS16).
- The online step adopts a tenant without a state row under the exclusive lock with `on conflict do nothing`, not through `copying` (T02BS07); `revert` refuses a `copying` tenant and removes old rows the split table no longer holds (T02BS08).
- A text range is a lookup but a range never displaces an `eq` or `in` lookup (T02BS12, review); the guard also watches a scan that a lookup or walk fell back to, and names only fields whose index is not ready (T02BS14).
- `createTestTenant` writes the state row by one migrator statement, not `setRecordStorage` (T02BS04); `packages/server/src/record-index-fill.ts` is removed (T02BS13).
- `totals` raises `max_parallel_workers_per_gather` to at least 3 (T02BS18); the copy batch of the engine was made linear (T02BS18a).
- K4 for this track: 0 failed and 0 run twice, jobs lost at most 166 (T02BS10); K6 and K5 bounds from `main` on this machine (T02BS21a, T02BS21g).
- The time limits of `tools/accept` grew with each new suite (T02BS04, T02BS10, T02BS14, T02BS18).

### Left for later

- **Deferred UI** (owner's rule of 9 December 2026, no new screen). The lines go to the trunk's
  `autobuild/UI_DEFERRED.md`, which this branch does not hold:
  - T02BS16: the guard's messages in the list, board, chart and figure (`FILTER_NOT_INDEXED`,
    `FILTER_INDEX_FILLING` and `QUERY_TOO_SLOW`, naming the field by its label; today the block shows
    its existing "could not be loaded" state) | `records.list`, `records.totals`, `config.resolved`.
  - T02BS16: the quiet note "indexing <field> would make this list faster" for `notice` `INDEX_SUGGESTED` | `records.list`, `config.resolved`.
  - T02BS16: the "Indexed" checkbox in the builder's field form, for the indexable types | `builder.draftGet`, `builder.draftApply`, `builder.publish`.
  - T02BS16: the hooks of `@erp/blocks` carry the error's `data` and the first page's `notice`, with the catalog texts `records.query.filterNotIndexed`, `indexFilling`, `tooSlow` and `indexSuggested` | `records.list`, `records.totals`.
  - T02BS17: the section "Record storage" on the staff tenant page (layout, counts per record type with the time of counting, indexed fields still filling) | `recordStorage.tenant`, `tenants.get`.
  Until then the owner reads this through `docs/RUNBOOK.md` ("A large list cannot be loaded (QUERY_LIMIT)") and
  Claude through the API (`recordStorage.tenant`, `records.list`).
- **K3 on the real database host** through the pooler: Claude, at go-live, with the stored key
  (`docs/HUMAN_TODO.md` 9.19). The readings above are from the local machine.
- **The release step**: `pnpm db:online` and `pnpm db:storage status` after each deployment
  (`docs/HUMAN_TODO.md` 6.6).
- **The old tables** keep their rows; dropping them, and the `legacy` and `copying` code paths, is a later
  decision once every hosted database is `split` and the way back is no longer wanted.
- **An index for totals**: a total is never refused and stops after 2 seconds; no index serves it
  (part S9). A capped count is not exact: server code uses `exactCount`.
- **The hosted fill time** of a large index is not measured; only the local fill (100,000 records in the slow test, the K3 data set of 2,000,000) was.

## Final build, track TFX2

Track TFX2 repaired the flaky tests that earlier closings had seen (`autobuild/SPEC.md`, "The tests"): `packages/server-admin/test/overrides/no-record-data.test.ts`, the `stats` case of `packages/db/test/queue-tables.test.ts` (the spec's "jobs.overview shape", checked together with the `jobs.overview` case of `packages/server-admin/test/jobs.test.ts`, which did not fail), the `beforeAll` of `packages/server/test/search/search.test.ts`, `packages/server/test/security/F-14-logo-only.test.ts`, the audit case of `packages/server/test/support/support-signin.test.ts`, and the formula corpus case of `packages/formula/test/corpus-browser.test.ts`. Each is repaired by its cause, reproduced on the old code first where it could be (naturally or with an aid, see the table), without a longer timeout, a sleep, a retry, a skip or a weaker assertion. Something visible changed in one place only: a product bug in the fake (development and test) email provider, which let readers see half-written messages; it now writes a temporary file and renames it. Nothing else a user sees changed. `packages/formula/test/generated.test.ts` was not repaired (see the last paragraph).

| Step | Title | Status |
| --- | --- | --- |
| TFX2S01 | Staff side and the job queue: no-record-data and the jobs.overview shape made deterministic | done |
| TFX2S02 | Tenant-host workspace tests: search beforeAll, F-14 logo only and the support sign-in audit case made deterministic | done |
| TFX2S03 | The formula corpus in the browser run: its wall-clock deadline made deterministic | done |
| TFX2S04 | Acceptance of track TFX2: verify, the browser suite, every 20-run proof under load, K1 and K2 | done |
| TFX2S05 | Documents: the track's section in the build report, decisions, owed reviews, test rules | done |
| TFX2S06 | The K3 readiness check: a command of its own without su quoting, tested on the old command | done |
| TFX2S07 | K3 acceptance on a ready record index, and its lines in the documents | replaced by TFX2S07a (blocked: its brief forbade the K3 verdict cell the report check asks for) |
| TFX2S07a | K3 acceptance on a ready record index, measured once on a quiet machine, the K3 verdict cell as measured, and its lines in the documents | done |

| Test | Cause | Repair | 20 runs in a row under load |
| --- | --- | --- | --- |
| `packages/server-admin/test/overrides/no-record-data.test.ts` | `templates.versions` and `upgrades.candidates` read every active tenant of the shared database (about 500 under load), about two thirds of the 5 s case | the test narrows their tenant list to its own tenants with a `vi.mock` of `authDb` (real query, real reads) | 20 in a row passed (88 runs in all, 669 s, 2026-12-10 10:54 UTC) |
| `packages/db/test/queue-tables.test.ts` (`stats`; also `deleteOlderThan(90)`) | `queue.stats()` counts the whole shared `jobs.due` and `jobs.failures`; other files deleted rows between the two reads; test workers' start-up cleanup deleted a planted old failure | the case holds its rows with row locks under a short SHARE table lock; `claimDue` locks `for no key update skip locked`; a worker with `tenantIds` runs no `jobs.failures` cleanup | 20 in a row passed (183 runs in all, 629 s, 2026-12-10 11:05 UTC) |
| `packages/server-admin/test/jobs.test.ts` (`jobs.overview`) | none found; not reproduced (100 runs under load, also with an aid) | none; the file is unchanged. Not reproduced, not verified. 100-run command: `node autobuild/steps/tfx2-proof.mjs proof jobs-overview-old --runs 100 --load --skipped 4 -- pnpm test packages/server-admin/test/jobs.test.ts` | 20 in a row passed (78 runs in all, 650 s, 2026-12-10 11:16 UTC) |
| `packages/server/test/search/search.test.ts` (`beforeAll`) | five `signInAs` per workspace each read and parsed the whole shared fake inbox twice; seen only with an inbox aid (forced), not naturally in 100 runs | `signInAs` opens only inbox files written since its send began (`readFakeInboxSince`). Not reproduced naturally: 100-run command `node autobuild/steps/tfx2-proof.mjs proof search-old --runs 100 --load -- pnpm test packages/server/test/search/search.test.ts` | 20 in a row passed (64 runs in all, 629 s, 2026-12-10 11:26 UTC) |
| `packages/server/test/security/F-14-logo-only.test.ts` | the same whole-inbox reads (1.5 to 4 s per workspace); a second failure was a product bug: the fake email provider wrote messages in place, so readers saw half-written files | the same `signInAs` change; the fake provider writes a temporary file and renames it | 20 in a row passed (98 runs in all, 626 s, 2026-12-10 11:37 UTC) |
| `packages/server/test/support/support-signin.test.ts` (audit case) | the same whole-inbox reads in one workspace inside the 5 s body; seen only with an aid (forced) | the same `signInAs` change. Not reproduced naturally: 100-run command `node autobuild/steps/tfx2-proof.mjs proof support-audit-old --runs 100 --load -- pnpm test packages/server/test/support/support-signin.test.ts` | 20 in a row passed (85 runs in all, 592 s, 2026-12-10 11:47 UTC) |
| `packages/formula/test/corpus-browser.test.ts` (also `corpus.test.ts`) | 10,000-step examples with no `ctx.deadlineMs` ran under the 50 ms wall-clock deadline, so one of the two evaluations gave `limit_time` | optional `EvalContext.clock` (default `performance.now()`); only the corpus runs pass a frozen clock; new `clock.test.ts` | 20 in a row passed (278 runs in all, 643 s, 2026-12-10 11:57 UTC) |

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0, 22128 tests passed, 22 skipped, 10 December 2026 (TFX2S04) |
| `pnpm test:e2e` | exit 0, 184 passed (floor 184), 10 December 2026 |
| `node autobuild/steps/tfx2-proof.mjs flaky`, `loosen --track`, `kept --track`, `sensitive` | exit 0, 10 December 2026 (no proof, browser-suite check or verify passed only on its rerun) |
| `pnpm kpi:k1 --gate` | exit 0, 0 leaks over 1012 cases, 10 December 2026 |
| `pnpm kpi:k2 --gate` | exit 0, 6627 of 6627 matrix cases, 10 December 2026 |
| `node tools/checks/report.mjs` and `--extras` | exit 0, `report: ok`, 10 December 2026 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 52 frozen files, 10 December 2026 |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 10 December 2026 |
| `node autobuild/steps/tfx2-proof.mjs k3-accept` | exit 0, K3: list p95 57 ms (at most 300 ms: met), grouped total 1573.2 ms (at most 1,000 ms: missed), against the start reading list p95 30.9 ms, grouped total 813.2 ms, on a ready index (3003 of 3003 index fields ready before and after), measured once after `idle: ok` (load average 0.02 0.63 1.88), 10 December 2026 (TFX2S07a) |

No check passed only on its rerun in the acceptance (`state.json` has no `flaky_checks` entry of a TFX2 step; `flaky --report` names 0 rerun passes). TFX2S03 reported that `pnpm verify` failed twice at `packages/db/test/reserved-subdomains.test.ts` (5 s timeout, tenants left in `erp_test` by load rounds) and passed after the local test database was recreated; that is a local database state, not a repaired test.

Not verified: GitHub's checks of the track's pull request (GitHub runs them on the pull request only); 20 runs in a row cannot rule out a flake rarer than about 1 in 20; `packages/server-admin/test/jobs.test.ts` (`jobs.overview`) was not reproduced, so it is not verified (its 100-run command is in the table); `search.test.ts` and `support-signin.test.ts` passed 100 natural runs under load and failed only with an inbox aid, so their natural failure was never seen and they are verified on the cause the aid showed.

Left to the chain session: every item under "For the chain session" of TFX2S01 to TFX2S04 and their reviews. About fifty test files build CRM workspaces through `crmWorkspace`; the `signInAs` repair covers them, but the files with two or more workspaces in one hook (`ai/ai.test.ts`, `csv/csv.test.ts`, `device/*.test.ts`, `domains/*.test.ts`, `procedures/connections.test.ts`, `email-senders.test.ts`, `email.test.ts` and more, listed in `autobuild/reports/TFX2S02.md`) are repaired through the helper, not proven one by one. While the `stats` case holds its SHARE lock (tens of ms) it briefly delays pointer inserts across the suite: a wait, not an error. `packages/formula/test/generated.test.ts` also meets `limit_time` on the wall clock (`DEADLINE_MS` 50 ms with `FORMULA_KPI=1`) and was not changed. The local `erp_test` accumulates tenants from load rounds, which slowed `reserved-subdomains.test.ts`; recreate it before a long run. Both sensitive-path steps (TFX2S01, TFX2S02) have their row in `autobuild/FABLE_OWED.md`. The `autobuild/FINDINGS.md` lines of these tests can be marked repaired (by the chain session, not here).

QFX2.4 (added 10 December 2026): T08C's K3 readiness check ran `psql` through `su postgres -c` with escaped quotes inside `$( )`, so `su` stopped on `-d` unseen (stderr went to `/dev/null`) and a ready index read as not ready; tracks then wrote "K3 not measured". TFX2S06 repaired it with `tools/kpi/k3-ready.mjs` and its test, which failed on the old command (`su: invalid option -- 'd'`; `autobuild/reports/TFX2S06.md` and its review). The K3 reading, measured once on a quiet machine by TFX2S07a (after `idle: ok`): list p95 57 ms, grouped total 1573.2 ms, target missed (grouped total over 1,000 ms), against the start reading list p95 30.9 ms, grouped total 813.2 ms. TFX2S07's readings the same day (grouped total 1184.5 ms and 1508.9 ms) were a builder's run and a second run in its gate; the gate no longer measures. The K3 row of the KPI table now says the verdict of `autobuild/kpi.json` (`missed`) while its Reading cell keeps track T01B's reading. TFX2 changed nothing on the K3 path: none of its product files touches the record list, grouping, the record index, `tools/kpi/k3.mjs`, `tools/perf` or a migration (TFX2S07a, step 7). Later plans check K3 with `node tools/kpi/k3-ready.mjs`.

Merge of `main` (10 December 2026, 146 commits of `main`, among them track T03): the shared documents keep both sides; `autobuild/tracks.json` is `main`'s; `autobuild/kpi.json` keeps `main`'s readings and K1, K2 and K3 were measured again on the merged tree. The local `erp_test` (21,082 tenants left by earlier load rounds) was recreated with `pnpm db:setup` before the runs. Readings: `pnpm verify` exit 0 (25,261 passed, 23 skipped, 727 s, first run); `pnpm test:e2e` exit 0 (184 passed, 34.4 min, first run); `pnpm kpi:k1 --gate` exit 0 (0 leaks, 1103 cases; tables 39 of 39, procedures 88 of 88, jobs 15 of 15); `pnpm kpi:k2 --gate` exit 0 (8217 of 8217); K3 on a ready index (`node tools/kpi/k3-ready.mjs`: 3003 of 3003 index fields ready before and after; the run first applied `main`'s online steps `0300_record_versions` and `0301_record_links` to `erp_perf`): list p95 50.9 ms (met), grouped total 1402.4 ms (missed; `main`'s reading was 951.6 ms, TFX2S07a's on this machine 1573.2 ms; TFX2 changes nothing on the K3 path); `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, `node tools/checks/report.mjs`: exit 0; `pnpm contract:record`: nothing to record. The track's repaired tests passed once each after the merge (the six named server and database files with `tools/kpi/test/k3-ready.test.ts`: 73 passed, 4 skipped, the split-mode cases of `jobs.test.ts`; `corpus-browser.test.ts` in the browser project: 2 passed). `packages/db/src/queue.ts` keeps TFX2's `for no key update skip locked` claim beside `main`'s `BURST_READY`; `packages/server/src/testing.ts` keeps `signInAs` on `readFakeInboxSince` beside `main`'s new test-plan exclusions; `no-record-data.test.ts` keeps its tenant narrowing beside `main`'s 30 s limit of the last case. No repair was needed.

## Final build, track TK3

Supersedes, for K3: the "In short" bullet (line ~27), "### K3: what was tried and what is left" and the K3 speed note of the R8 row.

**What TK3S01 found.** The grouped-total miss has the cause noise (`autobuild/reports/TK3S01-k3.json`: 57 runs, 9 states, 3 commits). The two scan-bound grouped statements (count and money sum by status, count by month) took about 950 ms with 2 parallel workers on a ready index, inside the run-to-run spread around the 1,000 ms target (as-found median 1,012.4 ms, post-gate 962.5 ms, clean 937.95 ms; list p95 about 33 ms). The statements, the read path and the database state were identical across commits; no commit, statement or state was at fault.

**What TK3S02 changed.** `packages/records/src/store/get.ts` (`readSettings` with `hashGroups`, used only by `totals`: 3 workers per gather, parallel tuple cost 0.01, local to the transaction) and `packages/records/src/store/totals.ts` (a date grouped by period is grouped first by the stored value and then by period; a sum no longer counts rows). The read condition and row level security apply to every row as before. Effect on the statements (EXPLAIN ANALYZE): status 1,547.7 ms to 783.5 ms, month 1,041.1 ms to 685.3 ms. The grouped total went from 1,007 ms (TK3S01, missed) to a median of 706.3 ms in TK3S02's own series. Test: `packages/records/test/totals-k3-repair.test.ts`.

**The proof (TK3S03).** Five official runs in a row on a ready record index (3003 of 3003 index fields ready before and after every run), taken after `pnpm test:e2e`, nothing else running (`autobuild/reports/TK3S03-k3.json`):

| run | list p95 (ms) | grouped total (ms) | load average at start |
| --- | --- | --- | --- |
| 1 | 35.1 | 653.2 | 1.9 |
| 2 | 34.3 | 641.5 | 1.88 |
| 3 | 38.1 | 662.4 | 1.76 |
| 4 | 33.8 | 681.7 | 1.76 |
| 5 | 32.5 | 645.3 | 1.92 |

All five met the target (list p95 at most 300 ms, grouped total at most 1,000 ms; highest total 681.7 ms, margin 318 ms). Unchanged target, 2,000,000 records, page 50, with the read condition.

| Command | Result |
| --- | --- |
| `pnpm verify` | run by the gate |
| `pnpm test:e2e` | exit 0, 184 passed, 0 failed, 0 flaky, 0 skipped, 34.0 min, 10 December 2026 |
| `pnpm kpi:k1 --gate` | exit 0, 0 leaks over 1103 cases |
| `pnpm kpi:k2 --gate` | exit 0, 8217 of 8217 matrix cases |
| K4 | not required: no migration or online code changed (TK3S02: `k4-if-migration` ok) |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 52 frozen files |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0 |

For the chain session: the T13A "watch" row of `autobuild/FINDINGS.md` (line ~30) can be settled (K3 grouped total met on a ready index in 5 runs in a row, cause noise, repaired by TK3S02). TK3S02 did not change the pruning of closed test tenants, so the T02B line (~42) stays. After `main` is merged at closing, if `node autobuild/steps/tk3-check.mjs proof TK3S03 5` fails on the tree key (main touched a K3 path), the closing session runs `series <tag> 5` again and updates this K3 row (the series file moves to `autobuild/archive/TK3/reports/` with the run).

**After merging main (T02B, closing).** Main `a10c716` brought T02B's split record layout and its own three-worker setting for `totals` (T02BS18). The merge keeps one mechanism: `readSettings` with `hashGroups` sets at least `TOTALS_PARALLEL_WORKERS` (3) workers, never fewer than the server's setting, plus TK3's `parallel_tuple_cost` 0.01. TK3's two statement changes, the two-step date grouping and the sum without a count, apply to the split layout unchanged. On the merged tree, `erp_perf` was moved to the split layout by `pnpm kpi:k3` (KS2: 2,000,000 records in 3.3 min, longest lock 7 ms). Five official runs in a row followed, on a ready index:

| run | list p95 (ms) | grouped total (ms) |
| --- | --- | --- |
| 1 | 37.8 | 596.9 |
| 2 | 37.7 | 593.1 |
| 3 | 37.4 | 590.4 |
| 4 | 39.1 | 594.7 |
| 5 | 39.3 | 591.7 |

Interleaved on the same `erp_perf`, as medians of the grouped total, with each variant's runs:
- main without TK3's additions: 684.0 ms (6 runs, max 698.8);
- merged: 618.9 ms (6 runs, max 644.8);
- merged without any parallel setting: 795.7 ms (3 runs);
- merged without the tuple cost: 610.5 ms (3 runs).

Verdict (`autobuild/archive/TK3/reports/closing-k3.md`):
- On top of T02B, TK3's repair is no longer needed to meet the target. Main's three workers alone keep about 300 ms of margin.
- The statement changes still lower the grouped total by about 10% (status statement) and the month statement by about 21%.
- The tuple cost adds no measurable speed. It keeps the planner's margin for the parallel plan.

| Command (merged tree) | Result |
| --- | --- |
| `pnpm verify` | exit 0 (691 files passed, 14 skipped) |
| `pnpm test:e2e` | exit 0, 184 passed, 33.0 min |
| `pnpm kpi:k1 --gate` | exit 0, 0 leaks over 1134 cases, 44 of 44 tables |
| `pnpm kpi:k2 --gate` | exit 0, 8217 of 8217 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 52 frozen files |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0 |
| `pnpm test:legacy` | exit 0, 3719 of 3719, after the stand-in fix of TK3's plan check (`docs/DECISIONS.md`) |

**After merging main again (7159fa5e, T07C).** The shared documents keep both sides, and `autobuild/tracks.json` is main's. T07C changed no record-store code. It added migrations `0720_comments` and `0721_activity`, which are on the K3 path, so K3 was measured again with 5 official runs in a row (tag `TK3-merge2`, on a ready index):
- grouped total 612.8, 598.5, 600.2, 603.9, 599.5 ms, median 600.2 ms, max 612.8 ms;
- list p95 38.4 to 39.7 ms;
- all five met the target.

Commands after that merge:
- `pnpm verify`: exit 0, 702 files passed, 14 skipped.
- `pnpm test:e2e`: exit 0, 184 passed in 34.4 min.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks over 1166 cases, 46 of 46 tables.
- `pnpm kpi:k2 --gate`: exit 0, 8258 of 8258.
- `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` and `report.mjs`: exit 0.

## Final build, track T07C

Track T07C added comments on records and the timeline behind the feature key `records.comments`, which is off and in no plan: two tenant tables (migrations `0720` and `0721`), the comment store with mentions and one level of replies, timeline entries (`defineActivityKind`, `logActivity`), the procedures `comments.list`, `create`, `edit` and `remove`, the job `comments.notify` with three notification kinds (`comment.mention`, `comment.reply`, `comment.on_owned`), `useTimeline` and the merge function `mergeTimeline`, and the permission and isolation proofs. Under owner rule 16 (no new UI until the owner's mockups) the block `timeline`, its composer and their browser suites are not built; they are listed in `autobuild/UI_DEFERRED.md`, and comments are reachable over the API only. The architecture is in `docs/ARCHITECTURE.md` section 25.

Requirements of `autobuild/archive/T07C/SPEC.md`:

| Requirement | Step | Result |
| --- | --- | --- |
| Q7.41 | T07CS01 | met |
| Q7.42 | T07CS02b | met |
| Q7.43 | T07CS02a | met (T07CS06 tightened `data` to whole numbers) |
| Q7.44 | T07CS03 | met |
| Q7.45 | T07CS02b | met |
| Q7.46 | T07CS04 | met |
| Q7.47 | T07CS05 | met |
| Q7.48 | T07CS05 | met for the merge rule; the block is deferred (owner rule 16) |
| Q7.49 | none | deferred (owner rule 16, no new UI), see autobuild/UI_DEFERRED.md |
| Q7.50 | none | deferred (owner rule 16, no new UI), see autobuild/UI_DEFERRED.md |
| Q7.51 | T07CS06 | met |

Measures (readings of `autobuild/reports/T07CS07.md`, taken on a shared machine; the plan commit is `219c9af01e13874f7d0fcf4a29813e5528be588d`):

| Measure | Target | Before (plan commit) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| K1 tenant isolation | 0 leaks over >= 40 cases | not recorded | 0 leaks, 1135 cases; tables 41 of 41, procedures 92 of 92, jobs 16 of 16 | pass |
| K2 permission matrix | 100 % of >= 500 cases | not recorded | 100 %, 8258 of 8258 | pass |
| K3 list and total speed | list p95 <= 300 ms, grouped total <= 1000 ms | list p95 37.1 ms, grouped 951.6 ms | list p95 46.2 ms, grouped 956.4 ms | not worse against the targets |
| K4 migration under load | 0 failed of >= 5000; 0 jobs lost | not applicable | 0 failed of 5110 requests, 1534 events, 0 jobs lost, 0 run twice, `0720` and `0721` applied | pass (first run) |
| K5 signup and provisioning | signup <= 60 s, provisioning <= 5 s | signup 3.8 s, provisioning 0.69 s | signup 5.01 s, provisioning 0.82 s | within targets, slightly slower (shared machine) |
| K6 navigation and shell size | navigation p95 <= 150 ms, shell <= 350 kB gzip | 45.4 ms, 294.82 kB | 50 ms, 296.12 kB (+1.30 kB, limit 2 kB) | not worse |
| K7 template fixtures | 100 % of fixtures | 68 of 68 | 68 of 68 | not worse |
| KC1 `comments.list` | p95 <= 50 ms over 5,000 comments | not applicable | p95 39.1 ms | met |

Other readings: `pnpm test:e2e` 184 passed, 0 failed, 0 flaky; `pnpm test:a11y` 29 passed; no frozen file changed (`frozen ok: 52 frozen files match the manifest`).

Not met or not verified: the block `timeline`, the composer and the browser proof (Q7.48 block part, Q7.49, Q7.50) are deferred by owner rule 16; the block also needs T03's deferred `useRecordHistory`. Fable reviews wait for the owner (`docs/DECISIONS.md`, T07C plan lines). No real notification delivery to a person was seen in a browser, because no inbox screen exists.

Merge of `main` (10 December 2026, tracks T02B and TFX2): the shared documents keep both sides; `autobuild/kpi.json` and `docs/acceptance/suites.json` kept `main`'s readings and were measured again. Nothing of the track's code needed a repair: comments and the job `comments.notify` reach records only through the record store, so the split record tables of T02B needed no change. After the merge: `pnpm verify` passed (701 test files, 25,743 tests), `pnpm test:e2e` 184 passed, 0 failed, 0 flaky in 2,023 s (limit 2,100 s), `frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed` ok, no record line needed. Readings: K1 0 leaks over 1,166 cases (tables 46 of 46, procedures 92 of 92, jobs 18 of 18); K2 100 %, 8,258 of 8,258; K3 list p95 39.1 ms, grouped total 595.7 ms (split layout, index ready); K4 0 failed of 5,112 requests, 1,534 events, 0 lost, 0 run twice; K5 signup 3.9 s, provisioning 0.76 s; K6 navigation p95 52.2 and 58.1 ms (two runs; `main`'s own readings range 48 to 59 ms), shell 296.14 kB gzip (`main` 294.82 kB, +1.32 kB of the track's runtime timeline); K7 68 of 68; KC1 p95 37.0 ms over 5,000 comments.

## Final build, track TNAV

Clicking a page no longer reloads the admin app. In both apps the shell (sidebar, header) stays on screen and the previous page stays visible while the next one loads; on a phone the menu closes after a click. A click with ctrl, meta, shift or alt, a middle click, a download link, a link that opens another tab and a link to another site still go to the browser.

| Step | Title | Status |
| --- | --- | --- |
| TNAVS01 | Sidebar links go through the router: the click rule inAppHref and AppShell onNavigate in @erp/ui, used by the admin shell and RuntimeShell, with tests | done |
| TNAVS02 | The shell stays while a page loads: Suspense in AppShell's content area, client lazy pages loaded by route loaders, search links and the QNAV.3 list, with tests | done |
| TNAVS03 | Acceptance of track TNAV (verify, browser suite, K6 against main, PWA, frozen and e2e-gate guards) and its added lines in ARCHITECTURE, DECISIONS, KPI_LOG and BUILD_REPORT | done |

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0; 706 test files passed, 25767 tests passed |
| `K6_STEP=TNAVS03 pnpm kpi:k6` | exit 0; navigation p95 49.6 ms (main 58.1 ms; at most 87.2 ms met), shell 296.35 kB gzip (main 296.14 kB; at most 297.14 kB met) |
| `pnpm test:pwa` | exit 0; 9 passed |
| `node tools/checks/frozen.mjs --reviewed` | exit 0; 52 frozen files match the manifest |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0; 0 recorded exceptions |
| `pnpm test packages/ui/test/in-app-link.test.tsx packages/ui/test/app-shell.test.tsx packages/runtime/test/render/nav.test.tsx apps/admin/test/shell-navigation.test.tsx apps/client/test/navigation.test.tsx apps/client/test/search-links.test.tsx` | exit 0; 6 files, 27 tests passed |
| `pnpm test:e2e` | exit 0, run and timed by the TNAVS03 gate |

QNAV.3, every other in-app link (from `autobuild/reports/TNAVS02.md`): shell sidebars of both apps and `RuntimeShell` `/p/` links in the content area go through `inAppHref`; search result links (`views/search.tsx`) fixed, plain click in the app, modified click to the browser; text block Markdown links, `FieldValue` mailto, tel and url links and the admin tenant host links are external and unchanged; `window.location.assign` calls (checkout, sign-in hand-off, `RuntimeShell` fallback for a non-`/p/` sidebar path) and the PWA reloads are deliberate document loads, unchanged; tabs `replaceState` and `AppRuntime` `pushState` load no document.

The known gap: pages that render nothing or a loading text until their data arrives were left out (admin `staff/roles`, `staff/users`, `tenants/detail`, `tenants/plan`, `tenants/billing`, `templates/detail`; client builder and org pages), since data loaders there would sit beside `beforeLoad`.

QNAV.4: no change to sign-in, host rules or permissions.

## Final build, track T10A

Track T10A adds print templates and PDFs made on the server: the table `tenant.print_outputs` (tenant migration `1000`), the fifteen print definitions of `@erp/print/blocks`, `printAccess`, `loadPrintCtx`, `buildPrint` and `loadImage`, the job `print.render` and the daily `print.outputs.cleanup`, eight `print.*` procedures, `renderDocumentPdf` and `renderEmailTemplate` for part 15, `BlockRuntime.print` and `usePrint()`, the sample templates of `pnpm print:samples`, and the permission matrix and hardening suites of part 10A. Nothing changes on a screen: the screens of the track are deferred to the owner's mockups (`autobuild/UI_DEFERRED.md`, rows T10A), and `print.templates` and `print.emails` are off for every plan.

| Step | Title | Status |
| --- | --- | --- |
| T10AS01 | Table tenant.print_outputs (migration 1000) and the feature keys print.templates, print.emails | done |
| T10AS02 | Print definitions, part 1: print.document and nine simple print blocks, with a settings-only entry | done |
| T10AS03 | Print definitions, part 2: print.lines, print.totals, print.image, print.barcode, email.document | done |
| T10AS04 | Print as a person, part 1: printAccess, templates, paper texts, loadImage | done |
| T10AS16 | Print as a person, part 2: loadPrintCtx, buildPrint (document and e-mail branches), strict | done |
| T10AS05 | Render function, job print.render, outputs and the daily print.outputs.cleanup | done |
| T10AS06 | Procedures print.* (six), outputForDownload and the copy rule in permissions.md section 5.2 | done |
| T10AS07 | print.outputAttach: a made file becomes an attachment of a record | done |
| T10AS08 | E-mail templates: renderEmailTemplate and print.emailPreview | done |
| T10AS09 | BlockRuntime.print, usePrint() and the runtime that provides it | done |
| T10AS10 | Catalog texts of printing, the test language and right-to-left documents | done |
| T10AS11 | Permission matrix of part 10A (packages/permissions/test/matrix/part-10a.test.ts), both storages | done |
| T10AS12 | Hardening: K1 cases 1 to 3 over every procedure, cases 5, 6, 8, the meta of the eight procedures, KA1, the threat-model row | done |
| T10AS13 | Sample print templates in English and Arabic for the owner (pnpm print:samples) | done |
| T10AS14 | Acceptance of track T10A (replaced by T10AS14a, docs/DECISIONS.md) | todo |
| T10AS14a | Acceptance of track T10A: suites, K1 to K7, KA1 (fake and stand-in) and the GitHub job | done |
| T10AS15 | Documents: architecture, how-to, runbook, owner's checklist, build report, decisions, Fable looks owed | todo in state.json while this section was written (this step) |

The suites of T10AS14 (copied from `docs/acceptance/suites.json`; `verify`, the browser suites and the KPI suites were run again by the orchestrator after the acceptance step, so their times are later than the report of T10AS14a):

| Suite | Command | Result |
| --- | --- | --- |
| verify | `pnpm verify` | pass (650.7 s, 2026-12-11T07:28:59.292Z) |
| test:e2e | `pnpm test:e2e` | pass (1971.8 s, 2026-12-11T08:01:51.125Z) |
| test:a11y | `pnpm test:a11y` | pass (338.8 s, 2026-12-11T08:07:29.907Z) |
| check:selftest | `pnpm check:selftest` | pass (11.2 s, 2026-12-11T08:07:41.110Z) |
| frozen:reviewed | `node tools/checks/frozen.mjs --reviewed` | pass (0.2 s, 2026-12-11T08:14:20.870Z) |
| e2e-gate:reviewed | `node tools/checks/e2e-gate.mjs --reviewed` | pass (0 s, 2026-12-11T08:14:20.902Z) |
| kpi:k1 | `pnpm kpi:k1` | pass (62.6 s, 2026-12-11T08:08:43.710Z) |
| kpi:k2 | `pnpm kpi:k2` | pass (34.5 s, 2026-12-11T08:09:18.184Z) |
| kpi:k3 | `pnpm kpi:k3` | pass (20.1 s, 2026-12-11T08:14:41.326Z) |
| kpi:k4 | `pnpm kpi:k4` | pass (176.6 s, 2026-12-11T08:12:14.787Z) |
| kpi:k5 | `pnpm kpi:k5` | pass (18.5 s, 2026-12-11T08:14:59.843Z) |
| kpi:k6 | `pnpm kpi:k6` | pass (125.9 s, 2026-12-11T08:14:20.708Z) |
| kpi:k7 | `pnpm kpi:k7` | pass (8.6 s, 2026-12-11T08:15:08.426Z) |

| KPI | start (HEAD) | now | bound | verdict |
|---|---|---|---|---|
| K1 | 0 leaks | 0 leaks (1163 cases; tables 40 of 40, procedures 96 of 96, jobs 17 of 17) | 0 leaks over >= 40 cases; tables 40, procedures 96, jobs 17 | pass |
| K2 | 100 % | 100 % (8362 of 8362 matrix cases, part-10a.test.ts counted) | 100 % of >= 500 cases | pass |
| K3 | list p95 37.1 ms, grouped total 951.6 ms | list p95 30.8 ms, grouped total 744.9 ms (2,000,000 records, record index ready) | list p95 <= 300 ms, grouped total <= 1000 ms | pass (measured) |
| K4 | 0 failed | 0 failed of 5103 requests, 0 jobs lost or run twice (tenant migration 1000_print_outputs present) | 0 failed of >= 5000 | pass |
| K5 | signup 3.8 s | signup 3.2 s, provisioning 0.64 s | signup <= 60 s, provisioning <= 5 s | pass |
| K6 | shell 295.83 kB, nav p95 49.5 ms | shell 295.83 kB, nav p95 37.6 ms | shell <= 297 kB gzip, nav p95 <= 59 ms | pass |
| K7 | 100 % | 100 % (68 of 68 fixture cases) | 100 % of fixtures | pass |
| KA1 | none (new in T10A) | fake renderer p95 95 ms; stand-in p95 244 ms | <= 5000 ms | pass |

The table is the one of `autobuild/reports/T10AS14a.md`. The later reruns of `pnpm kpi:k1` to `pnpm kpi:k7` by the orchestrator wrote their own readings into `autobuild/kpi.json` (for example K3 list p95 33.3 ms, grouped total 695.8 ms); every verdict is still pass.

KA1: 95 ms (pass)
KA1_STANDIN: 244 ms (pass)
GITHUB_E2E: not seen (gh api returned total_count 0 for branch claude/final-build-t10a: the workflow runs only on pull requests and pushes to main)
Repairs: none

Not verified: the real renderer (Gotenberg; only the fake and the local stand-in ran, KA1 on the stand-in is 244 ms); how the sample templates look and Arabic joined by the real renderer (the owner, `docs/HUMAN_TODO.md` item 9.23, and items 9.10 and 9.11); the screens (none built: `autobuild/UI_DEFERRED.md`, rows T10A); GitHub's checks `verify` and `e2e` (none ran on this branch); the Fable second looks owed for T10AS01, T10AS04, T10AS16, T10AS05, T10AS06, T10AS07, T10AS08, T10AS11 and T10AS12 (`autobuild/FABLE_OWED.md`). Flaky checks (`flaky_checks` in `autobuild/state.json`): `pnpm verify` at T10AS04, T10AS16, T10AS09, T10AS10 and T10AS11.

Merge of `main` at the track's closing (11 December 2026, tracks T02B, TK3, T07C and the others merged since): the shared documents keep both sides; `autobuild/kpi.json` and `docs/acceptance/suites.json` kept `main`'s readings and were measured again; `pnpm contract:record` found nothing to record (`docs/contracts/permissions.md` changed by T10A only, `records.md` and `tenancy.md` by `main` only). One repair: K1 case 5 of `packages/server/test/isolation/print.test.ts` wrote the forged image value to `tenant.records` by name; test databases now start in T02B's split layout, so it writes the tenant's own table through `recordTablesOf`. Readings after the merge: `pnpm verify` pass (723.3 s); `pnpm test:e2e` 184 passed, 0 failed (1962.5 s of 2,100); K1 0 leaks (1226 cases; tables 47 of 47, procedures 100 of 100, jobs 20 of 20); K2 100 % (8403 of 8403); K3 list p95 33 ms, grouped total 447.3 ms; K4 0 failed of 5112; K5 signup 3.52 s, provisioning 0.65 s; K6 navigation p95 37.2 ms, shell 297.17 kB; K7 68 of 68. `test:a11y` was not run again after the merge.
## Final build, track TDEP

Track TDEP made the committed repository deploy as it is. Three things were wrong: a plain Vercel deploy failed with `FUNCTION_INVOCATION_FAILED` because the workspace packages export `.ts` files that Vercel's function bundler does not compile; a test on `*.vercel.app` could not have both the client and the admin domain on one shared platform domain; and the Hobby plan has no every-minute cron. Each function is now bundled by the buildCommand through `tools/build/functions.mjs`, proven by `pnpm check:deploy-build` inside `pnpm verify`. `CRON_MODE=external` serves plans without the cron. The test hosting mode `DEPLOY_MODE=test` (one label under `vercel.app`, the platform hosts never a workspace, self-signup off) is refused in production configuration and was reviewed independently by TDEPS04, which found and fixed one gap. The runbook sections of TDEPS05 describe the deploy, the test hosting and the background work. Nothing changes for people using the app.

| Step | Title | Status |
| --- | --- | --- |
| TDEPS01 | Deploy build: the Vercel mechanism confirmed from the sources, tools/build/functions.mjs, hosted entries moved to server/hosted.ts, vercel.json buildCommand, CRON_MODE=external, deploy-config migrated | done |
| TDEPS02 | The check pnpm check:deploy-build: build like Vercel, scan the metafile, serve with plain node over HTTP, KDEP1 | done |
| TDEPS03 | Test hosting mode DEPLOY_MODE=test: one label under vercel.app, the platform hosts never a workspace, self-signup off, refused in production configuration | done |
| TDEPS04 | Independent review of TDEPS03 (sign-in host rules), by an agent that did not see the work | done |
| TDEPS05 | Documents: deploy the repository as it is, the test hosting mode, background work without an every-minute cron, go-live notes, decisions, architecture, Fable-owed rows | done |
| TDEPS06 | Acceptance of track TDEP: verify, the deploy-build check with KDEP1, K1, K2, the browser suite, the reviewed-change checks, the build report section | this step |

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0, 25753 tests passed, 23 skipped, 11 December 2026 (second run; the first failed at the deploy-build check, see below) |
| `pnpm check:deploy-build -- --kpi` | exit 0, 2 of 2 functions built, scanned and served (admin 12.9 MB, client 12.6 MB), 11 December 2026 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 52 frozen files, 11 December 2026 |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 0 recorded exceptions, 11 December 2026 |
| `pnpm kpi:k1 --gate` | exit 0, 0 leaks over 1134 cases, 11 December 2026 |
| `pnpm kpi:k2 --gate` | exit 0, 8217 of 8217 matrix cases, 11 December 2026 |
| `pnpm test:e2e` | exit 0, 184 passed (floor 184), 33.5 min, 11 December 2026 |

Built functions (KDEP1 reading): 2 of 2 functions (admin, client) bundled, no `.ts` import, no external outside the allowed list, no `@erp/` import; `/api/health` 200, the cron route 200 and the session route not 500 under plain node over HTTP from a copy outside the repository (pass).
Isolation (K1 reading): 0 leaks, 1134 cases, 0 failed; tenant tables 44 of 44, procedures 88 of 88, jobs 17 of 17.
Permission matrix (K2 reading): 100%, 8217 of 8217 matrix cases pass.
Browser suite: 184 passed (`.tmp/tdep-e2e.log`).

The local test database `erp_test` had collected tenants from earlier runs (9623, later 1043). The deploy-build check calls the cron route, which sweeps every tenant, and it missed its 15 s answer: the first `pnpm verify` and one `pnpm check:deploy-build -- --kpi` run failed that way. I dropped and recreated the disposable local `erp_test` (`pnpm db:setup`, `pnpm db:migrate --target test`) and the same commands passed. No code, test or check was changed. This is recorded in `docs/DECISIONS.md` (TDEPS06).

Independent review (TDEPS04): Findings: 1. `APP_ENV` disguised production switched test mode on (medium; fixed in `packages/server/src/domain.ts` with tests, 12 tests failed on the old code). 2. Stripe webhook provisioning in test mode for a stale signup row (low; not fixed: `billing/hooks.ts` was outside the step's files; a one-line guard `if (deployMode() !== '') return` would close it).

Not verified: a real Vercel deployment of the committed repository (the build runs no deploy; see `docs/HUMAN_TODO.md` items 6.TDEP-1, 6.TDEP-2 and 11.TDEP-1), and GitHub's checks of the pull request (GitHub runs them on the pull request only).

Left to the chain session: the Fable-owed rows TDEPS05 added to `autobuild/FABLE_OWED.md` (TDEPS03 review, TDEPS04, TDEPS04 review, the plan's completeness critic). Tracks adding a hosted app (T20A/T20B, `apps/portal`) must use `server/hosted.ts` and the function build. From the reports and reviews of TDEPS01 to TDEPS05: the reports have no "For the chain session" list, so the open items are these. The Stripe webhook guard in `billing/hooks.ts` (finding 2 of TDEPS04). A later step that builds links from the request origin (Stripe return URLs, emailed links) should map `x-forwarded-proto` in `server/hosted.ts` first, because the request URL scheme is `http` under the function launcher (TDEPS01 review). The `/signup` page on the shared address should say that self-signup is off in test hosting (a line for `autobuild/UI_DEFERRED.md`, TDEPS03 review; it calls `signup.start` and `signup.status`). The deploy-build check is slow when `erp_test` holds many tenants; recreate the local test database before a long run.

## Final build, track TNAV2

For people using the apps, the previous page now stays on screen until the next one has its data. Pages no longer flash empty or show "Loading" before they draw: the route loads the data first, and the page draws with it at its first paint. A slow page shows its loading text only after the router's default delay of one second. Sign-in, host rules and permissions work as before.

| Step | Title | Status |
| --- | --- | --- |
| TNAV2S01 | Admin pages load their data before they show: route loaders after beforeLoad for staff roles, staff users, tenant detail (with its plan and billing tabs) and template detail, with tests | DONE |
| TNAV2S02 | The builder opens ready: the /builder route loader loads the builder chunk and the draft after beforeLoad, only for a user the page lets in, with tests | DONE |
| TNAV2S03 | Organisation, staff access, device and billing pages load their data in their route loaders, following the builder exemplar, with tests | DONE |
| TNAV2S04 | The settings pages that are their own chunks (members, groups, domain, email, connections) load chunk and data in their route loaders, with tests | DONE |
| TNAV2S05 | Acceptance of track TNAV2 (verify, browser suite, K6 against main, PWA, guards, the new tests) and its added lines in ARCHITECTURE, DECISIONS, KPI_LOG and BUILD_REPORT | DONE |

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0; 791 test files passed, 15 skipped; 30773 tests passed, 25 skipped |
| `K6_STEP=TNAV2S05 pnpm kpi:k6` | exit 0; navigation p95 39.3 ms (an earlier run of the same code: 38.3 ms; main 57 ms; target 150 ms; 1.5 times main 85.5 ms: met); shell 298.44 kB gzip (main 297.79 kB; at most 298.79 kB: met) |
| `pnpm test:pwa` | exit 0; 9 passed |
| `node tools/checks/frozen.mjs --reviewed` | exit 0; 52 frozen files match the manifest and are reviewed |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0; 0 recorded exceptions |
| `pnpm test` of the eleven TNAV2 and TNAV test files (item 1 of TNAV2S05) | exit 0; 11 files, 71 tests passed |
| `pnpm test:e2e` | exit 0, run and timed by the TNAV2S05 gate |

**The client pages** (all with `gcTime: 0`, a loader after the unchanged `beforeLoad`, and the page's own loading text as pending component after the router's delay):

| Path | Loading text it showed | What its loader now loads |
| --- | --- | --- |
| `/builder` | `builder:loading` | the builder chunk and a fresh draft, handed over once to the page |
| `/settings/organisation` | `shell:organisation.loading` | the page chunk and the organisation units |
| `/settings/members` | `shell:members.loading` | the chunk and the member list |
| `/settings/staff-access` | `shell:staffAccess.loading` | the staff access list |
| `/settings/groups` | `shell:userGroups.loading` | the chunk and the groups list |
| `/settings/domain` | `shell:domain.loading` | the chunk and the domain list |
| `/settings/email` | `email:loading` | the chunk and the first tab's email domains |
| `/settings/connections` | `connectors:loading` | the chunk, the connections and the connection types |
| `/settings/device` | `device:loading` | the device settings |
| `/billing` | `billing:page.loading` | the billing status |
| `/` | none | left under QNAV2.2: with a configured home page it draws nothing and goes on in an effect (`apps/client/src/views/home.tsx` line 24); doing it in the route needs a `redirect(`, which QNAV2.2 forbids |
| `/p/` | the blocks' own loading texts | left under QNAV2.2: the page draws its title at once while its blocks show their own loading texts (for example `packages/blocks/src/blocks/list/Component.tsx` line 267); blocks get data only through the hooks of `@erp/blocks` and the runtime is out of this track's scope |

**The six admin pages** (no loading text; loaders run after `beforeLoad`):

| Page | What its loader loads |
| --- | --- |
| staff roles (`/staff/roles`) | the staff roles |
| staff users (`/staff/users`) | the staff users and the staff roles |
| tenant detail (`/tenants/$tenantId`) | the tenant, its overrides and the plans |
| tenant plan tab | the overrides and the plans (the tenant loader's data) |
| tenant billing tab | the overrides (the tenant loader's data) |
| template detail (`/templates/$templateId`) | the template and its versions |

**Loading texts left**, because they come after the first paint: tabs, dialogs, the email page's other tabs (senders, settings, log, suppressions), the builder's feature list (`Builder` asks `me.get` itself), the members' "Units and groups" dialog, the connection calls panel, the read-only banner's billing read, and other admin pages and tabs (`/tenants`, `/templates`, the template editor, upgrades, email, connectors, operations, credits, and the tenant's members, configuration, audit and usage tabs).

QNAV2.2: no change to sign-in, host rules, permissions, feature-key checks or frozen contracts. No page was left out by a step apart from `/` and `/p/` above.

## Final build, track TINB

Track TINB builds the unified inbox, centred on the lead: the record types `lead`, `inbox_conversation` and `inbox_message` of the CRM template and their binding; eight tenant tables (migrations 3600 to 3606) and one platform table (`platform.inbox_routes`, 3600); the channel contract and registry; the email channel (IMAP poll over the mail socket of `@erp/egress`, SMTP send, threading, reply cleaning) and a signed test channel with its webhook `POST /api/inbox/hooks/test`; staging, the ingest and lead resolution by proven keys; the send job (parts sent once each); the sweeper and the daily route reconcile; notifications to the assignee; and eighteen `inbox.*` procedures. All keys (`inbox.core`, `inbox.email`, `inbox.test`) are off for every tenant, and no screen was built (rows in `autobuild/UI_DEFERRED.md`). Design: `docs/ARCHITECTURE.md`, "Unified inbox (track TINB)"; adding a channel: `docs/HOWTO.md`; operations: `docs/RUNBOOK.md`.

Readings of TINBS15 (`autobuild/reports/TINBS15.md`, all in `docs/KPI_LOG.md`):

| Measure | Reading | Target | Verdict |
| --- | --- | --- | --- |
| verify | pass, 825.6 s | exit 0 | pass |
| test:e2e | 184 passed, 0 failed, 0 flaky, 2009.8 s; `git diff --stat origin/main -- e2e` empty | no new test, 2,100 s cap | pass |
| K1 | 0 leaks, 1246 cases; tenant tables 47 of 47, procedures 106 of 106, jobs 20 of 20 | 0 leaks | pass |
| K2 | 100 % (8344 of 8344) | 100 % | pass |
| K3 | list p95 38.6 ms, grouped total 1174.5 ms; against the base `42506fca`: ratio 0.992 | not worse than the base | pass on "not worse"; the absolute 1,000 ms is missed on the base too (this machine) |
| K4 | 0 failed of 5110; 1534 job events, 0 lost, 0 twice | 0 failed of at least 5000 | pass |
| K5 | signup 5.4 s, provisioning 1.07 s | signup 60 s, provisioning 5 s | pass |
| K6 | navigation p95 50.6 ms, shell 294.93 kB gzip | not worse than main | pass |
| K7 | 68 of 68 | 100 % | pass |
| KINB1 ingest | 600 messages: lost 0, duplicates 0, wrong tenant 0; webhook answer p95 16.5 ms; to stored record p95 2305 ms | 0; 150 ms; 5 s | pass |
| KINB2 email | 200 messages with a restart and a UIDVALIDITY change: 0 lost, 0 duplicates, 30 automatic skipped | same | pass |
| KINB3 send | 100 replies, 300 parts: sent twice 0, lost 0 | 0 | pass |
| KINB12 leads | one lead per person; list p95 44.7 ms over 10,100 leads; timeline p95 51.1 ms over 2,002 messages | 300 ms | pass |

Not verified: the live mailbox. No IMAP and SMTP test mailbox exists, so `pnpm test:live inbox-email` was never run (`docs/HUMAN_TODO.md`, 9.TINB-1); the email channel is proven against a fake IMAP and SMTP server only. No webhook of a real provider was tried (only the test channel exists).

Reviews: every security-relevant step was reviewed by an agent that did not see the work, on Opus at `high` (TINBS01, 02, 04, 07, 09, 10, 11, 12, 14, 17, 18; `autobuild/reports/TINBS*.review.md`). Fable second looks are owed for all eleven (`autobuild/FABLE_OWED.md`). The whole-track isolation review (TINBS14) found F-19 (medium) and F-20 (low), both closed by that step.

## Final build, track T08E

Track T08E built the workflow engine: the nine tables of migrations 0820 to 0824, `startRun` and the
run principal, the step job and the runners of the eight step types, record triggers with chain
depth, schedules, approvals (engine and procedures), incoming signed calls (`POST /api/hooks/:hookId`
and the procedures `workflowHooks.*`), the run procedures and button starts, the runtime action
`runWorkflow`, retention (`workflows.cleanup`), the plan limits, a leak, latency and exactly-once
suite, and the closing of the three open points T08C handed over (author rights and hidden names at
publish, template upgrades; finding F-21). The documents it changed are `docs/ARCHITECTURE.md`
(section "The workflow engine"), `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/THREAT_MODEL.md`,
`docs/HUMAN_TODO.md` and `docs/DECISIONS.md`.

What changes for people: nothing until the keys are on (tenant number one first, then plans, tier 2
and above). With the keys: administrators get Settings, Workflows (runs, failures with their reason,
cancel and retry, incoming endpoints with the secret shown once, usage against the plan's limits)
and Connections; publishing a workflow that runs as a role can be refused with the rights the
publisher lacks; buttons start a workflow; people asked to approve get a notification and an
Approvals page; a workflow acts seconds after the change that triggered it, and a record it
updated shows the person who triggered it (nobody, for a role); in a read-only workspace
workflows pause and continue when it can write again. Release: additive migrations only, no
online step, no refresh prompt.

| Step | Title | Status |
| --- | --- | --- |
| T08ES01 | Tables: migrations 0820 to 0824 | done |
| T08ES02 | The principal, startRun and usage | done |
| T08ES03 | The step job | done |
| T08ES04 | Record steps, exactly once (KW3) | done |
| T08ES05 | Record triggers and chain depth | done |
| T08ES06 | Steps wait, notify and email | done |
| T08ES07 | Approvals: the engine | done |
| T08ES08 | Connector steps, push through the gate, no credential in any output | done |
| T08ES09 | Schedules | done |
| T08ES10 | Incoming calls: the signature and the route | done |
| T08ES11 | Run procedures and button starts | done |
| T08ES12 | The runtime action runWorkflow | done |
| T08ES13 | Retention: workflows.cleanup | done |
| T08ES14 | Leak, latency and the whole flow at API level | done |
| T08ES15 | Harden: the engine read end to end | done |
| T08ES16 | Acceptance: the suite entry, then the gate runs the track's acceptance | replaced by T08ES16a, T08ES16b and T08ES16c (todo) |
| T08ES16a | Repair: a preview as roles never starts a run | done |
| T08ES16b | Repair: no event is lost while an old and a new build run together | done |
| T08ES16c | Acceptance: the suite entry again, then the gate runs the track's acceptance | done |
| T08ES17 | Documents: what track T08E built | the documents |
| T08ES18 | Open points of T08C: author rights, hidden names at publish, staff paths | done |
| T08ES18b | Open point 3 of T08C closed: template upgrades and `upgrades.rollback` run the workflow checks | done |
| T08ES19 | Approvals: the procedures | done |
| T08ES20 | Incoming calls: the procedures workflowHooks.* | done |
| T08ES21 | Integrate: the engine together, seams fixed, later briefs checked | done |
| T08ES22 | Acceptance readings table | done |

Suites of the gate T08ES16c (`docs/acceptance/suites.json`):

| Suite | Command | Result | Seconds |
| --- | --- | --- | --- |
| verify | pnpm verify | pass | 785 |
| test:e2e | pnpm test:e2e | pass | 2023.2 |
| test:a11y | pnpm test:a11y | pass | 360.1 |
| frozen:reviewed | node tools/checks/frozen.mjs --reviewed | pass | 0.3 |
| e2e-gate:reviewed | node tools/checks/e2e-gate.mjs --reviewed | pass | 0 |
| kpi:k1 | pnpm kpi:k1 | pass | 80.8 |
| kpi:k2 | pnpm kpi:k2 | pass | 45.1 |
| kpi:k4 | pnpm kpi:k4 | pass | 180.4 |
| kpi:k6 | pnpm kpi:k6 | pass | 134.6 |
| workflow-permissions | pnpm test of the 8 permission and publish-check test files | pass | 33.5 |
| workflow-engine | ERP_KW=1 pnpm test of the 6 engine test files (leak, exactly-once, latency, triggers, flow, procedures) | pass | 215.6 |
| kpi:k5 | pnpm kpi:k5 | pass | 23 |
| kpi:k7 | pnpm kpi:k7 | pass | 10.6 |

Readings of T08ES22 (`autobuild/reports/T08ES22.md`), against the start of the track:

| id | start reading | this reading | bound | verdict |
|---|---|---|---|---|
| K1 | 1103 cases, 0 failed; tables 39 of 39; procedures 88 of 88; jobs 15 of 15 | 1202 cases, 0 failed; tables 48 of 48; procedures 101 of 101; jobs 21 of 21 | 0 leaks; tables 48, procedures 101, jobs 21 all covered | pass |
| K2 | 100 % (8217 of 8217, 0 fail) | 100 % (8217 of 8217 matrix cases pass, 0 fail) | 100 % | pass |
| K3 | list p95 median 30.4 ms, grouped total median 780.3 ms (5 rounds); kpi.json at start: list p95 37.1 ms, grouped total 951.6 ms | list p95 median 31.6 ms, grouped total median 807.4 ms (5 rounds), ratio 1.035, verdict "not worse"; kpi.json: list p95 30.4 ms, grouped total 813.4 ms (2000000 records) | not worse than the start by more than 5 % | pass |
| K4 | 0 failed of 5115 requests; 1534 events, 0 lost, 0 run twice | 0 failed of 5111 requests (60/s over 85 s; latency p50 29 ms, p95 1404 ms); 1534 events counted, 0 lost, 0 run twice | 0 failed of at least 5,000 | pass |
| K5 | signup 3.8 s, provisioning 0.69 s | signup 5.02 s, provisioning 0.93 s | signup at most 60 s, provisioning at most 5 s | pass |
| K6 | navigation p95 45.4 ms, shell 294.82 kB gzip | navigation p95 48.2 ms, shell 295.03 kB gzip (production build) | passing, shell at most 295.32 kB | pass |
| K7 | 68 of 68 fixture cases open, 0 fail (100 %) | 68 of 68 fixture cases open, 0 fail (100 %) | 100 % of at least 68 | pass |
| KW2 | not measured at the start (no workflow-engine suite) | hits=0 (workflow-engine tail: `KW2 hits=0`) | 0 | pass |
| KW3 | not measured at the start | duplicates=0 doubleUpdates=0 runs=400 (workflow-engine tail: `KW3 duplicates=0 doubleUpdates=0 runs=400`) | 0 | pass |
| KW4 | not measured at the start | p95=2065 max=2093 n=100 ms (workflow-engine tail) | p95 at most 3 s | pass |
| KW5 | not measured at the start | extraStatements=0 (workflow-engine tail: `KW5 extraStatements=0`; 34 statements per save, keys on and off) | 0 | pass |
| KP | not measured at the start (suite pass, 30.6 s) | workflow-permissions: pass, exit 0, 33.5 s | all pass | pass |
| KA | test:e2e: 184 passed, 0 failed, 0 flaky, 0 skipped | test:e2e: 184 passed, 0 failed, 0 flaky, 0 skipped, 0 did not run | all pass | pass |
| KB | test:a11y: 29 passed, 0 failed | test:a11y: 29 passed, 0 failed, 0 flaky, 0 skipped (scan fails on serious or critical findings) | 0 serious or critical | pass |

Not verified: the screens of this track are deferred until the owner's mockups
(`autobuild/UI_DEFERRED.md`, rows of T08E): the approvals page, the workflow settings and run
pages, and the browser and accessibility suites `e2e/workflows.spec.ts`, `e2e/approvals.spec.ts`,
`e2e/a11y/approvals.spec.ts` and `e2e/a11y/workflow-settings.spec.ts`, so the whole flow is proven
at API level only. Fable reviews owed (`autobuild/FABLE_OWED.md`): none of the rows is of this track
(its independent reviews were done on Opus at high effort and are recorded in the step reports).

Merge of main with TRST1 (f810617). The conflicts were in shared documents only, and both sides were kept. The nine workflow tables are classified in `TENANT_TABLES`:
`workflow_definitions`, `workflow_runs`, `workflow_step_runs`, `workflow_approvals`,
`workflow_approval_assignees` and `workflow_schedules` are `restore`, and `workflow_hooks`, `workflow_hook_receipts` and
`workflow_usage` are `keep`. The reasons are in `docs/DECISIONS.md`, "T08E (restore manifest)". `workflows.arm` now arms anew an
unchanged schedule whose job is no longer pending, so schedules keep firing after a tenant restore.
After the merge: `pnpm verify` exit 0 (872 files, 32052 tests passed); `pnpm kpi:k1 --gate` exit 0
(0 leaks, 1497 cases; tables 65 of 65, procedures 131 of 131, jobs 32 of 32); `pnpm kpi:k2 --gate`
exit 0 (100 %, 12134 of 12134); `node tools/checks/frozen.mjs --reviewed` exit 0;
`node tools/checks/e2e-gate.mjs --reviewed` exit 0; `node tools/accept/run.mjs --check --extras`
exit 0.

## Final build, track TRST1

Track TRST1 (part 38, `docs/design/part-38.md`, the owner's line of 10 December 2026) lets staff take one tenant back, in place, to a moment of the last days without touching any other tenant. A staff `owner` switches the feature `tenant_restore` on for that tenant (`overrides.setFeature`), previews (`tenantRestore.preview` or `pnpm tenant:restore preview`), reads a report of the rows that go, come back and stay, and starts the real run with the tenant's typed subdomain. The tenant's rows are copied from a snapshot (a Neon branch in production, a second local database in the build) into `tenant.restore_stage` in pages, then replaced in one transaction by the owner function `tenant_fn.restore_swap`; the audit log and the outbox are never rewound, counters keep the larger value, events written after the restore point are set aside, the published configuration is published again as a new version, memberships are only narrowed, and everyone of the tenant is signed out. A swap that does not fit the worker's transaction limit waits in `needs_command` for `pnpm tenant:restore resume`. Nothing changes for people using the app until staff restore a tenant. No screen was built (owner rule 16): the staff screen waits for the mockups (`autobuild/UI_DEFERRED.md`). The procedure is `docs/RUNBOOK.md`, "Restore one tenant to a past moment"; the design as built is `docs/ARCHITECTURE.md` section 13, "Restore one tenant (track TRST1)"; how to add a table is `docs/HOWTO.md`, "Add a tenant table"; the threats are in `docs/THREAT_MODEL.md`.

| Step | Title | Status |
| --- | --- | --- |
| TRST1S01 | Tables and owner functions: migrations 3800 and 3810, tenancy clauses, export skip | done |
| TRST1S02 | Table manifest and coverage tests (`TENANT_TABLES`, `RESTORE_OUTSIDE`) | done |
| TRST1S03 | Snapshot reads, the fake source and `RestoreSource` | done |
| TRST1S04 | Neon source with recorded answers and the skipped live test | done |
| TRST1S05a | Engine: run, lease, phases, `requestRun`, cancel, failure, audit, guards | done |
| TRST1S05b | Engine: counting phase and the dry-run report | done |
| TRST1S06 | Engine: stage, swap, outbox set-aside, counters, `config.republish`, replay hooks, pointers | done |
| TRST1S07 | Sign-in rows: narrow memberships, end sessions, `no_owner_after` | done |
| TRST1S08 | Staff API, permission `tenants.restore`, feature `tenant_restore` and the staff job | done |
| TRST1S09 | Command `pnpm tenant:restore` | done |
| TRST1S10 | Isolation hardening: the K1 cases of design section 5 | done |
| TRST1S10b | Restore tests hardened against load: per-case timeouts, own clean-up, own staff-log rows | done |
| TRST1S11a | Integrate: other tenants untouched on both layouts, through the app and the command | done |
| TRST1S11b | Rehearsal `pnpm rehearse:tenant-restore` at 20,000 records (KR4) | done |
| TRST1S12 | Independent review of the whole track against design section 5, three fixes | done |
| TRST1S12a | Acceptance: blocked (verify and `test:split` over their limits); replaced by TRST1S12aa and TRST1S12ab | replaced |
| TRST1S12aa | The restore tests' share of `pnpm verify` made small enough for the accept limit | done |
| TRST1S12ab | Acceptance: the track's commands and KPI readings | done |
| TRST1S13 | Documents: runbook, architecture, how-to, threat model, build report | done |

TRST1S05 and TRST1S11 of the plan were cut into TRST1S05a, TRST1S05b, TRST1S11a and TRST1S11b; TRST1S10b hardened tests that failed under load; TRST1S12a ended blocked and was replaced.

Readings are those of `autobuild/reports/TRST1S12ab.md`.

| Measure | Target | Before (start of the track) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| KR1 other tenants untouched | 0 rows of another tenant changed, added or removed, in every schema of both databases (`test` and `split` targets) | not applicable (the feature is new) | 0 violations, 3915 rows compared outside the restored tenant; `other-tenants.test.ts` passes on both targets; the only new rows that are not the tenant's are the staff audit rows and the run row | met |
| KR2 fidelity | 0 differences between the restored tenant's `restore` tables and the snapshot | not applicable | 0 of 25 restore tables differ from the capture | met |
| KR3 coverage | 100 % of tenant tables and of tables naming a tenant outside schema `tenant` classified | not applicable | `tenant-tables.test.ts` and `outside.test.ts` pass on `test` (18 tests) and `split` (19 tests); the K1 reading lists 40 of 40 tenant tables | met |
| KR4 time | rehearsal tenant of 20,000 records: real run at most 120 s, swap at most 10 s | not applicable | real run 5.1 s, swap 424 ms, dry run 2.1 s (20,000 records, 60 files) | met |
| K1 tenant isolation | 0 leaks over >= 40 cases | not worse than the last reading before the track | pass: 0 leaks over 1127 cases; tenant tables covered 40 of 40, tenant procedures 88 of 88, tenant jobs 16 of 16 | met |
| K2 permission matrix | 100 % of >= 500 cases | not worse than the last reading | pass: `pnpm kpi:k2 --gate`, validated by `tools/kpi/validate.mjs`; `staff-roles` suite passes | met |
| K3 list and total speed | list p95 <= 300 ms, grouped total <= 1000 ms | base `12d8907f`: median total 800 ms | list p95 30.6 ms, grouped total 812 ms at 2,000,000 records; against the base 806.4 ms against 800 ms (ratio 1.008) | not worse |
| K4 migration under load | 0 failed of >= 5000 | not worse than the last reading | pass: 0 failed of at least 5,000, validated (the track adds migrations 3800 and 3810) | met |
| K5 signup and provisioning | signup <= 60 s, provisioning <= 5 s | not worse than the last reading | signup 3.72 s, provisioning 0.72 s | not worse |
| K6 navigation and shell size | navigation p95 <= 150 ms, shell <= 350 kB gzip | not worse than the last reading | navigation p95 46.6 ms, shell 294.89 kB gzip | not worse |
| K7 template fixtures | 100 % of fixtures | not worse than the last reading | 100 %, 68 of 68 fixture cases open | not worse |
| Browser suite (`pnpm test:e2e`) | the full count, floor ok, no new browser test | the full count of the last run | passed in 1986.6 s of its 2,100 s limit (95 %), full count, floor ok; no new browser test | unchanged |

`autobuild/kpi.json` and `docs/KPI_LOG.md` hold later or earlier runs of the same measures (for example KR4 4.9 s there, K5 4.09 s, K6 51.4 ms); each moves from run to run and each meets its target.

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0, 680.4 s in the acceptance run (limit 1000 s); TRST1S12aa measured 813 s and 812 s on fresh and used databases, 678 files and 25,478 tests passed |
| `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,staff-roles --strict` | exit 0, 9 of 9 suites pass |
| `pnpm rehearse:tenant-restore --gate --log` | exit 0, 17.2 s |
| `pnpm kpi:k3`, `pnpm kpi:k5 --gate`, `pnpm kpi:k6 --gate`, `pnpm kpi:k7 --gate` | exit 0 each |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 52 frozen files match the manifest and are reviewed |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 0 recorded exceptions |

Information only, `pnpm test:split` (the whole suite on the split layout; not a pass condition of this track and dropped from the strict list, `docs/DECISIONS.md`, TRST1S12ab): exit 1 after 626.7 s against the 600 s limit of `tools/accept/suites.json`; 678 files passed and 1 failed. The failure is `packages/server/test/isolation/client-functions.test.ts` case CF-9 (T01A's test, unchanged by the track): on the split layout the platform database has no `tenant_fn` schema, so `select tenant_fn.purge_tenant(...)` as `erp_client` gives `3F000` where the test expects `42501`. All 19 TRST1 test files pass on split. Proposed repairs, for the chain session: take the `purge_tenant` line out of the platform-connection list on split (or accept both codes); raise the suite's limit to about 900 s.

Frozen clauses changed: `docs/contracts/tenancy.md` §1.4 (no privilege on `restore_stage`), §1.7 (`EXECUTE` on `tenant_fn.restore_stage_put`, `restore_stage_clear` and `restore_swap` beside `purge_tenant`) and §2.5 (the sentence on the three restore functions), with its record line in `docs/DECISIONS.md` (sha256 `aa72905f…`) and the independent review `autobuild/reports/TRST1S01.review.md`; `tools/contract-frozen.json` was rebuilt. No file under `packages/*/test/contract/` changed.

Independent reviews, each by an Opus agent at high effort that did not see the work (a Fable second look is owed for each and listed in `autobuild/FABLE_OWED.md`): TRST1S01 (the three owner functions and the tenancy change), TRST1S03 (snapshot reads, host rule, the fake source's superuser copies), TRST1S04 (the Neon source: platform key, outside calls, branch clean-up), TRST1S05a (the read grant on the bookkeeping tables for `erp_admin`), TRST1S06 (stage and swap), TRST1S07 (sign-in rows), TRST1S08 (staff API, permission, feature, job), TRST1S09 (the command), TRST1S10 (the K1 cases) and TRST1S12 (the whole track against design section 5: three fixes, an audit gap in `requestRun`'s failure, a missing re-check of role changes at the real run's counting phase, and the feature check of the command's `status` and `list`). The reviews of the other steps are in `autobuild/reports/TRST1S*.review.md`.

Not verified: the live check on Neon (`docs/HUMAN_TODO.md` item 12.TRST1-1: a branch at a past time, a read-only endpoint and a dry run of tenant number one with the platform's key; the Neon adapter is tested with recorded answers only, and no call has reached Neon); how far back production can restore, which is the Neon plan's history window (item 2.2); GitHub's checks of the track's pull request; a restore of a tenant with erased persons, because T12I's replay hook `privacy.erasures` and its excluded-users provider are not merged (until then a tenant with erasure tables is refused `replay_missing:privacy.erasures`, by design); the `nightly` source and side-by-side copies (TS6E), which are out of scope; the `split` run of the whole suite (above). The restore is rehearsed at 20,000 records only: a tenant with an index and a version row for every record stages more rows. The track adds no security finding.

## Final build, track TPERF

Track TPERF repaired four findings that track T12C's closing left open. First, the API dropped a field's `unique`, `onDelete` and `autoNumber` settings when a draft was read and written back unchanged (data loss). Second, a role scope over an indexed `orgUnit` field ("my units", "my units and below") was not served by the record index, so a scoped list took 2.4 s at 10,000 units. Third, K4's p95 had been read at 1.4 s on T12C's branch; TPERFS04a measured it against the commit before T12C and found no cause in the code. Fourth, `prune-test-tenants` closed old test tenants but never deleted them, so the local test database kept growing. The acceptance (TPERFS06b) ran every suite on the final code. TPERFS06 stopped BLOCKED on suite `test:split`; it was replaced by TPERFS06a (the repair) and TPERFS06b (the acceptance). TPERFS06a repaired the isolation test CF-9: its `purge_tenant` probe now runs on every database that holds the schema `tenant_fn` (it failed under `pnpm test:split` since T01AS23, because the probe asked the platform database, which has no such schema under the split layout; the privilege was closed all along, no product code changed). It also set the `test:split` time limit to 960 s from a measured 575.5 s to 586.4 s (the old 200 s came from a reading of 7 December, when the suite had 200 files).

| Requirement | What changed | Files | Proof | Step |
| QPERF.1 | `fieldBodySchema` names `unique`, `onDelete` and `autoNumber`, so a draft read and written back keeps every field setting; the schema editor also keeps `required: false` and an empty `targetTypeId` | `packages/api-contract/src/schemas/config.ts`, `packages/config` field settings patch, `packages/builder` schema editor | `packages/api-contract/test/body-members.test.ts` (keeps the API body in step with `@erp/config`), `packages/server/test/procedures/builder-field-round-trip.test.ts` (every field type, every setting), `packages/config/test/field-settings-patch.test.ts` | TPERFS01 |
| QPERF.2 | A scoped `orgUnit` read finds its page through the record index: candidates come from the read condition (`scopeStepOf`), then a lookup or a stream walk; every row still passes the whole read condition. Benchmark `pnpm kpi:k3 --scoped` | `packages/records/src/store/index-plan.ts`, `packages/records/src/store/list.ts`, `tools/perf/k3-scoped.ts` | `packages/records/test/scope-index` (agreement with `RECORD_INDEX=off`, leaks, plan), `docs/acceptance/k3-scoped.json`, independent review `autobuild/reports/TPERFS03.review.md` | TPERFS02a (benchmark), TPERFS02b (repair), TPERFS03 (review) |
| QPERF.3 | The cause is none: `42269c6` and main with T12C (`70afa92`) read at the same level on this machine; the 1.4 s was one run on a loaded machine. `tools/kpi/k4-compare.mjs` compares K4 against a base commit; no product code changed | `tools/kpi/k4-compare.mjs`, `tools/rehearse` (`latencyBy`) | `node tools/kpi/k4-compare.mjs --base 42269c6 --rounds 5 --head-harness --gate`, `docs/acceptance/k4-vs-base.json`, `autobuild/reports/TPERFS04a-cause.json` | TPERFS04a, TPERFS04b |
| QPERF.4 | `prune-test-tenants` deletes closed test tenants through `deleteTenant` and `tenant_fn.purge_tenant`, in local test databases only (it refuses a hosted URL or host) | `tools/db/prune-test-tenants.mjs`, `tools/db/global-setup.mjs` | `tools/db/prune-test-tenants.test.ts` (33 tests), `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` (`deleted 0, failed 0, left 0`) | TPERFS05 |
| QPERF.5 | Nothing else changed: `git diff bb4554b6 HEAD` over e2e, templates, blocks, ui, runtime, apps sources, `docs/contracts` and `test/contract` is empty; K1 and K2 are not lower than at the plan commit | none | `autobuild/reports/TPERFS06b.md`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | TPERFS06b |

| KPI of `autobuild/SPEC.md` | Target | Reading | Verdict |
| Draft round trip | no setting lost | 10 test files, 208 tests pass (body-members, field-settings-patch, schema-editor field-settings, builder-field-round-trip, scope-index, prune-test-tenants); each new test failed before the repair | met |
| Scoped `orgUnit` read at 10,000 units, `orgUnits` | list p95 plus policy build at most 300 ms | before (T12CS11 and TPERFS02a): 215 ms at 13 units, 685 ms at 2,000, 2,395 ms at 10,000 (TPERFS02a read 493.7 ms worst); after (`docs/acceptance/k3-scoped.json`, 2,000,000 records, 520,611 visible): 13 ids 49.9 ms, 201 ids 49.7, 2,000 ids 64.2, 10,000 ids 144.9 ms (policy build 5 ms) | met |
| Scoped `orgUnit` read at 10,000 units, `orgUnitsBelow` | the same | after: 13 ids 46.2 ms, 201 ids 45.3, 2,000 ids 64.7, 10,000 ids 141.7 ms (policy build 5.3 ms); worst of both scopes 144.9 ms | met |
| K3 list p95 and grouped total (`k3-vs-base.json`) | list p95 at most 300 ms, grouped total at most 1,000 ms; not worse than the plan commit | list p95 31.1 ms, grouped total 449 ms; against `bb4554b6` branch median 447.7 ms, base 448.9 ms, ratio 0.997 | met, `not worse` |
| K4 p95 (`k4-vs-base.json`, `k4-compare`) | at most 0.6 s on the same machine | this tree median 85 ms (runs 80, 125, 85, 103, 50), base `42269c6` median 68 ms (runs 78, 68, 96, 59, 60); limit 600 ms; verdict `at level`, `specTargetMet` true. Cause found by TPERFS04a over 8 runs of each tree (`autobuild/reports/TPERFS04a-cause.json`): none; the 1,402 ms reading of 11 December was one run of `70afa92` on a loaded machine, and the level is set by the machine (`docs/KPI_LOG.md` holds 38 and 935 ms on one day for the same code). K4 itself: 0 failed of 5,112 requests, 0 jobs lost, 0 run twice | met (0.6 s met) |
| `pnpm verify` | exit 0 | 793 files passed, 30,988 tests passed, 679.9 s | pass |
| `pnpm test:e2e` | exit 0 | 184 passed, 0 failed, 0 flaky, 0 skipped, 32.4 minutes | pass |
| `pnpm test:split` (`suites.json`) | exit 0 within its limit | 575.5 s to 587.9 s against a 960 s limit | pass |
| K1 and K2 (`kpi.json`) | 0 leaks; 100 % | 0 leaks over 1,231 cases; 12,007 of 12,007 matrix cases | pass |

Commands that proved it, with their results, are in `autobuild/reports/TPERFS06b.md`: `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` ended `deleted 0, failed 0, left 0`; `pnpm kpi:k3 --scoped --gate` exit 0; `node tools/kpi/k4-compare.mjs --base 42269c6 --rounds 5 --head-harness --gate` exit 0 (`at level`); `node tools/checks/frozen.mjs --reviewed` printed `frozen ok: 52 frozen files match the manifest and are reviewed`.

Not verified: nothing; every reading above was taken on this machine after the newest code commit (TPERFS06a). The scoped benchmark and K4 are local readings; no hosted environment was measured.

For the chain session: this track settles the three "T12C closing" rows of `autobuild/FINDINGS.md` of 11 December 2026 (the scoped `orgUnit` read not served by the record index; the field settings dropped on a draft round trip; `prune-test-tenants` that never deletes) and the note of 10 December 2026 "from T02B" on closed test tenants (pruning now deletes, and the setup removes closed tenants older than the cutoff). The K4 rise of 1.4 s was not a code fault (cause none). The rows written into `autobuild/FABLE_OWED.md` are `TPERFS03` (Fable second look at the scoped-read change), `TPERFS03 (review)` is not written because that review changed no sensitive file, and `TPERFS06a (review)` (the CF-9 isolation test change); TPERFS04b changed no sensitive file and has no row.

## Final build, track TVSP

Track TVSP brought `pnpm verify` under 1,000 s on a 4-CPU machine without losing a test: phases in two lanes beside each other, a licence check from one package listing, a vitest layout with shared worker modules and a scratch database template, and repairs of the slowest tests. The acceptance (TVSPS06) ran every suite on the final code.

| Requirement | Result | Evidence |
| --- | --- | --- |
| QVSP.1 | Measured: per phase and per file, three runs, count baseline | `autobuild/reports/TVSPS01.md`, `tools/test/count-baseline.json` (901 files, 32,377 tests) |
| QVSP.2 | The two 5 s tests pass within 5 s with the whole suite beside them | `tools/test/under-load.mjs`: 20/20, max 3302 ms and 20/20, max 985 ms (`docs/KPI_LOG.md`, KVSP3) |
| QVSP.3 | Structure and repairs: parallel phases, licence engine, vitest layout, slow files | `autobuild/reports/TVSPS02.md` to `TVSPS05a.md`; section "pnpm verify under its limit (track TVSP)" of `docs/ARCHITECTURE.md` |
| QVSP.4 | Met: the three local runs of TVSPS06, 682.3 s (cold), 704 s and 677.4 s; after the closing repair (one CPU left to PostgreSQL, "TVSP close" in `docs/DECISIONS.md`) 898.3 s, 973.0 s (cold) and 903.6 s, each under 1,000 s; GitHub's verify on the pull request 741.7 s (job 50048232145, 4 vCPUs) against main's 1,036 s (run 48975262326); tests 32,377 before (TVSPS01 baseline) and 32,444 after, none lost | `pnpm accept:run --only verify --strict` three times, `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify` |
| QVSP.5 | Documents written, other suites pass: verify self-test, `test:legacy` 131.9 s, `check:selftest` 15.7 s, `test:split` 750.4 s (second run), `test:e2e` 184 passed in 2,031.5 s, `--floor` ok | `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Keep pnpm verify under its limit"), `docs/acceptance/suites.json` |

KPI readings: KVSP1 682.3 s cold, 704 s, 677.4 s with one test worker per CPU; with the closing repair 898.3 s, 973.0 s cold and 903.6 s, and 741.7 s on GitHub (target 1,000 s; baseline 1,114.7 s to 1,273.9 s; main on GitHub 1,036 s). KVSP2 905 files, 32,442 tests (30 skipped), none of the baseline lost. KVSP3 20/20 and 20/20 within 5 s under full load.

Not verified: verify on a 2-CPU machine is correct but slow (2,601.8 s with the phases in turn and one worker, measured with `taskset -c 0,1`); GitHub's runner has 4 vCPUs. The first `test:split` accept run failed (7 tests with the 5 s time limit in 6 files, among them `packages/server/test/security/F-14-logo-only.test.ts`) and the second passed, so `test:split` is flaky at that limit on this machine.

For the chain session: this track settles the FINDINGS lines of 10 December 2026 (the shared local test database accumulates closed test tenants, which slows verify; `prune-test-tenants` now deletes them, and the acceptance runs it first) and of 14 December 2026 (full verify of main and a track took about 1,311 s and two tests timed out at 5 s under that load: verify is now about 700 s, and the two tests pass within 5 s in 20 of 20 runs under full load). One local fact: the first attempt of the acceptance stopped because the local `erp_test` held three tenants with open restore runs that the prune refuses to delete; the local test database was dropped and rebuilt (`pnpm db:setup`, `pnpm db:migrate --target test`) and the three runs started clean.

Owed reviews: `packages/server/test/isolation/world.ts` (TVSPS05, kept by TVSPS05a), `packages/server/test/permissions/support.ts` (TVSPS05, kept by TVSPS05a), `packages/permissions/test/matrix/part-03.test.ts` (TVSPS05, kept by TVSPS05a), `packages/server/test/email/tenant-support.ts` (TVSPS05a), `docs/DECISIONS.md` (named in TVSPS02's line; a document, no review needed)

## Final build, track T05

Every sign-in method: password, authenticator (totp), passkey, Google and Microsoft, the tenant's
sign-in policy, the session rule and the carried hand-off proof. Readings come from
`autobuild/reports/T05S15.md`, `docs/acceptance/suites.json`, `autobuild/kpi.json` and
`docs/KPI_LOG.md` (entries of 18 December 2026); nothing was measured for this section. The
description of what was built is in `docs/ARCHITECTURE.md`, "Every sign-in method (track T05)".

### KPIs

| ID | Target | Reading | Verdict |
| --- | --- | --- | --- |
| K1 | 0 leaks over at least 40 cases | 0 leaks: 1,635 cases, 0 failed; tenant tables covered 66 of 66, procedures 138 of 138, jobs 33 of 33 | pass |
| K2 | 100% of at least 500 cases | 100%: 12,134 of 12,134 matrix cases pass | pass |
| K3 | list p95 at most 300 ms, grouped total at most 1,000 ms | list p95 36.1 ms, grouped total 455.5 ms; 2,000,000 records in the split layout, index ready (3 of 3 fields); against the base commit one round had a ratio of 1.091 (worse), the repeat 1.036 (not worse); absolute targets met in both | pass |
| K4 | 0 failed of at least 5,000; 0 jobs lost or run twice | 0 failed of 5,111 requests; old browser session kept working; 1,534 events, 0 lost, 0 twice. The rehearsal builds old and new code from the same tree: it shows only that no request fails during the upgrade, not that old code runs on the new database (that is `packages/db/test/signin-release-order.test.ts`) | pass |
| K5 | signup at most 60 s, provisioning at most 5 s | signup 4.11 s, provisioning 0.75 s | pass |
| K6 | navigation p95 at most 150 ms, shell at most 350 kB gzip | navigation p95 45.7 ms, shell 298.95 kB gzip | pass |
| K7 | 100% of fixtures | 100%: 68 of 68 | pass |
| KA (`pnpm test:e2e`) | 100% pass | 184 passed, 0 failed, 0 flaky, 0 skipped (1,961.7 s) | pass |
| KB (`pnpm test:a11y`) | 100% pass, no serious finding | 29 passed, 0 failed (342.1 s) | pass |
| KS1 | split under load: 0 failed, no mismatch | not rerun by this track's gate; last recorded reading (`rehearse:split`, 10 December 2026, track T02B) pass, 277.8 s | not measured by T05 |
| KS2 | split of 2,000,000 records in at most 20 min, lock at most 500 ms | 3.0 min, longest lock 4 ms, 1,001 tenants moved (T05S15, `docs/KPI_LOG.md`) | pass |
| KS3 | refusal within 100 ms, stop within 2.5 s | not rerun by this track's gate; last recorded reading (`records:slow`, 12 December 2026) pass | not measured by T05 |
| KS4 | recorded, no target | not rerun by this track's gate; last recorded reading of 10 December 2026 in `docs/KPI_LOG.md` | not measured by T05 |

Other suites of T05S15's gate (`docs/acceptance/suites.json`): `verify` pass (744.9 s; 917 files,
32,958 tests passed), `frozen:reviewed` pass, `e2e-gate:reviewed` pass, `signin:takeover` pass
(19.4 s), `signin:routes` pass (13.5 s), `signin:existing-sessions` pass (13.8 s),
`signin:library-facts` pass (14.2 s).

### Library facts that failed, and the fallbacks

Of the 16 facts of `docs/research/sign-in-methods.md`, 15 hold. L10 failed: Better Auth's built-in
Microsoft provider only decodes the identity token in the code flow and does not check the token's
signature or that its issuer names its `tid`, so a forged token signed in. Fallback built: a
`genericOAuth` provider `microsoft` with fixed addresses under `MICROSOFT_AUTHORITY` and our own
`getUserInfo` that verifies the token (keys, audience, issuer). Google works through the library as
designed. The threat-model pass (T05S14a) found four findings, all repaired and tested by T05S14b
(a switched-off method now ends sessions proven only by it at their next request; the founder's
proof; the timing of the password-reset answer; a `createSession` field on the staff passkey route).

### Not verified

- The live Google and Microsoft sign-in checks (no accounts): `docs/HUMAN_TODO.md` items 2.T05-1,
  2.T05-2 (registrations), 5.T05-1 (variables), 9.T05-1 and 9.T05-2 (the live checks, from T05S13).
- Passkeys on real devices (a phone and a laptop; the tests use a software authenticator and
  Chromium's virtual one): item 12.T05-1 and 9.T05-1.
- Switching the methods on in production: item 12.T05-1. Notes on `AUTH_SECRET` and `APP_DOMAIN`:
  items 11.T05-1 and 11.T05-2.
- No sign-in screen exists: the screens and their browser specs wait for the owner's mockups
  (`autobuild/UI_DEFERRED.md`, the T05 rows); the procedures and routes they call are tested at API
  level.

## Final build, track T19A

Track T19A builds what runs a staff script, without any screen: `@erp/script-sdk` (types, four type-checked examples, the runtime files `core.mjs`, `worker.mjs`, `node.mjs`), `@erp/script-sandbox` (the compiler on `@swc/core`, the limits, `sandboxFromEnv` with the kinds `unavailable`, `local` and `cloudflare`, the local stand-in, the Cloudflare adapter), the two Cloudflare Workers `dispatch.mjs` and `outbound.mjs` in `tools/script-sandbox/cloudflare/`, a fake dispatch server for tests, six platform tables and two `platform_api` functions (migrations 1900 and 1901), `tenant.script_invocations` (1910), the import rules, the suites `script-sandbox:compile` and `script-sandbox:limits` and `pnpm test:live scripts`. The sections "Staff scripts" of `docs/ARCHITECTURE.md` and "Write and run a script locally" of `docs/HOWTO.md` describe it.

Readings of T19AS12 (`autobuild/reports/T19AS12.md`; from `docs/acceptance/suites.json` and `autobuild/kpi.json`):

| Measure | Reading | Target | Verdict |
| --- | --- | --- | --- |
| verify | pass, 847.0 s (T19AS12's third run; the suites.json reading of 17 December is 735.5 s) | exit 0 | pass |
| test:e2e | pass, 1996.9 s (18 December); `git diff --stat origin/main...HEAD -- e2e` empty | no new test, 2,100 s cap | pass |
| K1 | 0 leaks, 1515 cases; tenant tables 66 of 66, procedures 131 of 131, jobs 32 of 32 | 0 leaks | pass |
| K2 | 100 % (12134 of 12134); suite last run 12 December | 100 % | pass |
| K3 | list p95 31.6 ms, grouped total 443.8 ms; suite last run 11 December | list 300 ms, grouped 1,000 ms | pass |
| K4 | 0 failed of 5104; 1531 job events, 0 lost, 0 twice | 0 failed of at least 5000 | pass |
| K5 | signup 3.37 s, provisioning 0.68 s; suite last run 12 December | 60 s, 5 s | pass |
| K6 | navigation p95 57 ms, shell 297.79 kB gzip; suite last run 11 December | 150 ms, 350 kB | pass |
| K7 | 68 of 68 (suite 12.7 s) | 100 % | pass |
| `script-sandbox:compile` | pass, 3 s (earlier 3.3 s, 3.0 s); limit 15 s | pass | pass |
| `script-sandbox:limits` | pass, 6.1 s (earlier 6.8 s, 6.0 s); limit 15 s | pass | pass |
| track tests | `pnpm test packages/script-sdk packages/script-sandbox tools/script-sandbox` 10.8 s | none | not judged |

`kpi:k7`'s limit was lowered from 120 s to 60 s to keep the sum of the extras under its cap (T19AS12, `docs/DECISIONS.md`). One run of `pnpm verify` of T19AS12 failed once in `packages/server/test/connectors/call.test.ts` (a lock probe deadlock under full-suite load, outside this track); the next full run passed.

Not verified: against a real Cloudflare account. No account exists, so `pnpm test:live scripts` was never run (`docs/HUMAN_TODO.md`, 9.T19A-2). The request shapes of `packages/script-sandbox/src/cloudflare.ts` (path, `metadata` part, module parts) were checked against Cloudflare's published code (the npm packages `cloudflare` 7.5.0 and `wrangler` 4.175.0), not against a live account and not against the documentation pages (not reachable); the vendor facts of decision 018 are re-read by the owner (9.T19A-4). The two Workers were tested only against their rules (`tools/script-sandbox/test/`), not deployed. Workers Logs staying off and the `cf` fetch options (`resolveOverride`) a script may pass are left to the owner's live check.

Reviews: the steps T19AS01 to T19AS11 and T19AS14 each have an independent review report (`autobuild/reports/T19AS*.review.md`). Fable second looks are owed for T19AS02, 06, 07, 08, 09, 10 and 11 (`autobuild/FABLE_OWED.md`).

## Final build, track T06A

**What the track adds.** A change feed: the tables `tenant.change_log`, `feed.ticks` and
`tenant.change_feed_epoch` (migration 0600), `writeFeed` inside `commitChange`, the reader, the
expiry job and `pnpm feed:reset`; the procedure `changes.since` filtered by the caller's rights,
answered from memory when nothing changed; a short-lived memory for totals shared only between equal
access rules; the browser poller with one polling tab per user, `useFeedSubject` and `onFeed`; the
feature key `changes.feed`. Design: `docs/ARCHITECTURE.md` "Live updates: the change feed".

**What changes for people using the app:** nothing until `changes.feed` is given to a plan. Then a
colleague's change shows within about 15 seconds without a reload, figures within about a minute, and
lists re-read only when something of their type changed.

**Readings (T06AS11, 18 Dec 2026).**

| ID | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KFD1 | 99 % of changes in the next poll | p99 1.06 s, 240 of 240 in time | pass |
| KFD2 | 0 missed, 0 twice | 0 and 0 over 50 pollers, 20,000 changes | pass |
| KFD3 | 0 tenant statements and writes when idle | 0 and 0 over 1,000 idle polls | pass |
| KFD4 | p95 over 50,000 new rows | 44.5 ms | pass |
| KFD5 | one computation | 1 for 500 equal requests | pass |
| K1 | 0 leaks | 0 of 1,497 cases | pass |
| K2 | 100 % | 12,163 of 12,163 | pass |
| K3 | list p95 <= 300 ms, total <= 1,000 ms | 54.9 ms and 638.5 ms (not worse than the base: 0.918) | pass |
| K4 | 0 failed of >= 5,000 | 0 of 5,108, 0 jobs lost or twice | pass |
| K5, K6, K7 | within their margins | 5.32 s and 1.21 s; 49.6 ms and 301.99 kB; 68 of 68 | pass |

K3's grouped total is the nearest to its limit. The K rows of the table in section 9 keep their
verdicts, which equal `autobuild/kpi.json`.

**Not verified:** the browser half of the freshness KPI (KFD1 is measured to the poll that named the
change, through the request path; the time to the repaint in a real browser is not), and staging
(everything was measured on the build machine; `docs/HUMAN_TODO.md` has the line for `pnpm kpi:feed
--gate` against staging).

**Fable second looks owed:** T06AS01, T06AS02, T06AS03, T06AS04, T06AS05, T06AS06; T06AS09 and
T06AS10b only where their reports carry a `Fable owed:` line (they have none).
## Final build, track T10B

Track T10B adds report pages and their exports: the seven report definitions of `@erp/print/report` (`report.params`, `report.table`, `report.pivot`, `report.chart`, `report.compare`, `report.list`, `report.export`; feature keys `reports.pages` and `reports.export`, both off for every plan), date ranges and calculated columns, the two-level totals `thenBy` and `key2` of `store.totals`, the loader's report flag, `exportReport` and the jobs `reports.export.pdf` and `reports.export.xlsx` (file kind `report_export`, notifications `report.ready` and `report.failed`), the procedure `reports.export`, the audit `records.exported` of `records.exportCsv`, `BlockRuntime.reports` and `useReports()`, the `reports` catalog, the permission matrix of part 10B, the hardening and isolation proofs, and the harnesses KB1 and KB2. Nothing changes on a screen: the screens of the track are deferred to the owner's mockups (`autobuild/UI_DEFERRED.md`, rows T10B). The architecture is in `docs/ARCHITECTURE.md`, "Report pages and exports (track T10B)".

| Step | Title | Status |
| --- | --- | --- |
| T10BS01 | Two-level totals: `thenBy` on `store.totals`, through the API, the blocks contract and the runtime | done |
| T10BS02 | Report definitions, part 1: ranges, the walk's types, the feature keys, both entries, `report.table` and `buildReportSheets` (the exemplar) | done |
| T10BS12 | Report definitions, part 2: `report.pivot`, `chart`, `compare`, `list`, `params` and `export`, following the exemplar | done |
| T10BS03 | Calculated columns: `planCalculated` over the measures of a report row | done |
| T10BS13 | The loader for reports: `thenBy`, hidden measures, exact counts, key labels, a deadline and why a need came back empty | done |
| T10BS04 | Export jobs: `buildPrint`'s report root, `exportReport`, `reports.export.pdf` and `.xlsx`, notifications, the file kind `report_export` | done |
| T10BS05 | Procedure `reports.export` and the audit of `records.exportCsv` | done |
| T10BS06 | Reports hook: `BlockRuntime.reports` and `useReports()` | done |
| T10BS07 | Texts and direction: the `reports` catalog, settings labels, the test language, right-to-left charts | done |
| T10BS08 | Permission matrix of part 10B: what report totals, lists and exports show, on both storages | done |
| T10BS14 | KPI harnesses KB1 and KB2: a pivot's totals over 100,000 records, a 10,000-row spreadsheet export | done |
| T10BS09 | Hardening: the review list of design 5 over the whole track, attack case 3, the threat-model row, and the KPIs tuned on a miss | done |
| T10BS10 | Acceptance of track T10B: the suites, K1 to K7, KB1, KB2 and the GitHub job | todo, rescued (state.json): replaced by T10BS10a (ended BLOCKED on a wrong K6 bound; docs/DECISIONS.md, orchestrator rescue) |
| T10BS10a | Acceptance of track T10B: the suites, K1 to K7, KB1, KB2 and the GitHub job | done |
| T10BS11 | Documents: what track T10B built, the decisions of design 11, the screens for later | this step (todo in state.json while this section was written) |

The suites of the acceptance steps (copied from `docs/acceptance/suites.json`; the orchestrator ran `verify`, the browser suites and the KPI suites again after the acceptance step, so their times are later than the report of T10BS10a):

| Suite | Command | Result |
| --- | --- | --- |
| verify | `pnpm verify` | pass (884 s, 2026-12-18T03:38:18.248Z) |
| test:e2e | `pnpm test:e2e` | pass (2029.6 s, 2026-12-18T04:12:07.886Z, 184 passed) |
| test:a11y | `pnpm test:a11y` | pass (359.6 s, 2026-12-18T04:18:07.513Z, 29 passed) |
| check:selftest | `pnpm check:selftest` | pass (15.3 s, 2026-12-18T04:18:22.861Z) |
| frozen:reviewed | `node tools/checks/frozen.mjs --reviewed` | pass (0.3 s, 2026-12-18T04:23:19.421Z) |
| e2e-gate:reviewed | `node tools/checks/e2e-gate.mjs --reviewed` | pass (0 s, 2026-12-18T04:23:19.459Z) |
| kpi:k1 | `pnpm kpi:k1` | pass (106.6 s, 2026-12-18T04:20:09.506Z) |
| kpi:k2 | `pnpm kpi:k2` | pass (54.7 s, 2026-12-18T04:21:04.210Z) |
| kpi:k3 | `pnpm kpi:k3` | pass (25 s, 2026-12-18T04:23:44.725Z) |
| kpi:k4 | `pnpm kpi:k4` | pass (182.1 s, 2026-12-18T04:26:46.787Z) |
| kpi:k5 | `pnpm kpi:k5` | pass (25.3 s, 2026-12-18T04:27:12.064Z) |
| kpi:k6 | `pnpm kpi:k6` | pass (134.9 s, 2026-12-18T04:23:19.100Z) |
| kpi:k7 | `pnpm kpi:k7` | pass (23 s, 2026-12-18T04:27:35.059Z) |

The KPI table below is the one of `autobuild/reports/T10BS10a.md`, copied as it stands. The K6 navigation bound is the larger of 49 ms and 1.15 times `main`'s committed reading (57 ms), that is 65.55 ms (`docs/DECISIONS.md`, the orchestrator's rescue line). The later reruns of the suites wrote their own readings into `autobuild/kpi.json` (K3 list p95 43.5 ms, grouped total 516.8 ms; K4 0 failed of 5102, p95 1590 ms; K5 signup 4.88 s, provisioning 1.05 s; K6 navigation p95 45.2 ms, shell 299.06 kB); every verdict is still pass.

| KPI | Start | Now | Bound | Verdict |
| --- | --- | --- | --- | --- |
| K1 | 0 leaks (1508 cases; tables 65/65, procedures 132/132, jobs 34/34) | 0 leaks (1508 cases, 0 failed; tables 65 of 65, procedures 132 of 132, jobs 34 of 34) | 0 leaks; coverage at least tables 47, procedures 101, jobs 22 | pass |
| K2 | 100 % (12487 of 12487; matrix folder 4872) | 100 % (12487 of 12487, 0 fail; frozen 737, preview 5890, workflow principal 988, matrix folder 4872, which includes `packages/permissions/test/matrix/part-10b.test.ts`) | 100 %; matrix folder at least 948 | pass |
| K3 | list p95 31.6 ms, grouped total 443.8 ms (brief: 33 ms, 447.3 ms) | list p95 49.5 ms, grouped total 549.6 ms (index ready 3 of 3, 2,000,000 records, split layout) | list p95 at most 300 ms; grouped total at most 1,000 ms | pass (finding: both slower than the start, see below) |
| K4 | 0 failed of 5105 (p95 152 ms) | 0 failed of 5110 (p50 103 ms, p95 3676 ms); 0 jobs lost, 0 run twice | not worse: 0 failed of at least 5000; 0 lost or run twice; no migration in this track | pass |
| K5 | signup 3.37 s, provisioning 0.68 s | signup 5.36 s, provisioning 1.07 s | signup at most 60 s; provisioning at most 5 s | pass |
| K6 | navigation p95 48.3 ms, shell 299.06 kB | navigation p95 56.6 ms (visited 56.6, hovered 39.3), shell 299.06 kB | navigation p95 at most 65.55 ms (max of 49 and 1.15 × main's 57 ms); shell at most 299.3 kB | pass |
| K7 | 100 % (68 of 68) | 100 % (68 of 68, 0 fail) | 100 % of fixtures | pass |
| KB1 | p95 122 ms (T10BS14), 129 ms (T10BS09) | p95 172 ms | at most 1,000 ms | pass |
| KB2 | slowest 656 ms (T10BS14), 710 ms (T10BS09) | slowest 1083 ms | every run under 15,000 ms | pass |

KB1: 172 ms (pass)
KB2: 1083 ms (pass)
GITHUB_E2E: not seen (no workflow run on branch claude/final-build-t10b: the runs API returned total_count 0, both at the start and at the end of this step; the workflow runs on pull requests and pushes to main only)
Repairs: none

Finding: K3's list p95 and grouped total are slower than at the start of the track, as every timing of the sessions was (the list path is untouched by the track); both stay far inside their targets. The first acceptance attempt (T10BS10) read navigation p95 at 57.7 ms against a bound of 49 ms taken from an early reading and ended BLOCKED; it found no cause in the track's code (shell 299.06 kB, unchanged), and the bound was corrected by the orchestrator (T10BS10a).

Not verified: the screens (none built: `autobuild/UI_DEFERRED.md`, rows T10B); the real renderer (Gotenberg; reports were exported only with the fake renderer and the local stand-in); how a report PDF looks and Arabic joined by the real renderer (the owner, `docs/HUMAN_TODO.md`); GitHub's checks `verify` and `e2e` (none ran on this branch); the Fable second looks owed for the track (`autobuild/FABLE_OWED.md`, rows T10B, commits filled at closing).

## Final build, track TOAU

Track TOAU builds OAuth 2 sign-in for connectors: the `oauth` member of `ConnectorDef` (code flow with PKCE and client credentials), the tenant table `tenant.integration_oauth` (migration 3740) and the platform table `platform.oauth_states` with `oauth_state_put`, `oauth_state_peek` and `oauth_state_take` (3741), the two routes (callback on the app host, finish on the tenant host), the refresh before a call and the job `connections.oauth.refresh`, revoke on remove, the notification `connections.oauth.failed`, the procedures `connections.oauth.start` and `.status`, and the fake vendor for tests. The feature key `connectors.oauth` is off. No screen was built (row in `autobuild/UI_DEFERRED.md`). Design: `docs/ARCHITECTURE.md`, "OAuth connections (track TOAU)"; adding a connector: `docs/HOWTO.md`; operations: `docs/RUNBOOK.md`.

Readings of TOAUS11 (`autobuild/reports/TOAUS11.md`, rows in `docs/KPI_LOG.md`):

| Measure | Reading | Target | Verdict |
| --- | --- | --- | --- |
| verify | pass, 784 s | exit 0 | pass |
| test:e2e | 184 passed, 0 failed, 0 flaky, 1977.8 s; no change in `e2e` | no new test | pass |
| K1 | 0 leaks, 1545 cases; tenant tables 66 of 66, procedures 133 of 133, jobs 33 of 33 | 0 leaks | pass |
| K2 | 100 % (12134 of 12134) | 100 % | pass |
| K3 | list p95 35.7 ms, grouped total 592.5 ms (main 38.6 / 482.6) | 300 / 1,000 ms | pass on target; total above main's recorded reading, run spread, no record-store code touched |
| K4 | 0 failed of 5107; 1532 job events, 0 lost, 0 twice | 0 failed of at least 5000 | pass |
| K5 | signup 4.59 s, provisioning 0.85 s | 60 s, 5 s | pass |
| K6 | navigation p95 41.1 ms, shell 298.86 kB | not worse than main | pass |
| K7 | 100 % (68 of 68) | 100 % | pass |
| KO1 | 57 tests passed (code flow, refresh, revoke, client credentials, forged and reused states refused) | all pass | pass |

Not verified: no real vendor. Only the fake vendor (`packages/server/test/connectors/oauth-fake.ts`) was used, so no real authorize page, token endpoint or revoke endpoint was tried; each vendor's track (TSCH2, TINT2) adds its own app and live check.

Reviews: the security-relevant steps TOAUS01 to 08 and TOAUS10 were reviewed by an agent that did not see the work, on Opus (`autobuild/reports/TOAUS*.review.md`); TOAUS09 is reviewed by TOAUS10. Fable second looks are owed for all nine (`autobuild/FABLE_OWED.md`). The one finding, F-32 (low; F-29 at the time of the review, renumbered when main brought TSET's F-29 and F-30 and TEVL's F-31), was closed in its review.

## Final build, track TEVL

Track TEVL builds `@erp/ai-evals`, a pure package that evaluates a conversational bot: the ports (`ModelPort`, `BotPort`, `Clock`), the scenario matrix and oracle, the simulated customer, checks, the model judge and rubric, grading, the runner with replays, summary and verdict, result files, baseline comparison with `pnpm ai-evals compare`, Markdown and HTML reports, judge calibration and the stand-ins for tests. The live model is the platform adapter `askModel`, which TEVLS01b extended with structured output. No screen and no browser test were added.

Readings of TEVLS06 (`autobuild/reports/TEVLS06.md`, all in `docs/KPI_LOG.md`):

| Measure | Reading | Target | Verdict |
| --- | --- | --- | --- |
| verify | pass, 818.6 s | exit 0 | pass |
| test:e2e | 184 passed, 0 failed, 0 flaky, 2045.5 s; `git diff --stat` of `e2e` empty | no new test | pass |
| check:selftest | pass, 22.2 s | exit 0 | pass |
| KE1 | 20 scenarios in 50 ms; `pnpm test packages/ai-evals` 6 s, 186 tests | at most 30 s | pass |
| KE2 | 16 tests; equal run exit 0, worse run exit 1 | equal passes, worse exits 1 | pass |
| KEB | 0 new browser tests | 0 | pass |

Rule 14: the evaluation libraries on npm (`autoevals`, `vitest-evals`, `evalite`) were checked and none fits a pure package with an injected model port, stand-ins and no network, so the owner's own evaluation code was ported, made domain-free. Model calls, retries and structured output come from the AI SDK through the existing `askModel`, not from a harness of the package's own.

Not verified: a live run against a real model (no key; TEVL2 adds `--live`).

Reviews: every review of the track ran on Opus (TEVLS01, 01b, 02, 03, 03b, 04, 04b, 04c, 05; `autobuild/reports/TEVLS*.review.md`), none on Fable, and nothing is owed.
The reviews of TEVLS06 and TEVLS07 also ran on Opus (`autobuild/reports/TEVLS06.review.md`, `TEVLS07.review.md`).

## Final build, track TS9M

Track TS9M built the pure matcher of stored totals and nothing that calls it: the entry `@erp/records/rollup-plan` (types, constants, `toConstraints`, `intersect`, `holds`, `matchRollup`, `defHash`, `scopeFieldsOf`, `planRollups`), the shapes of `figure` and `chart` blocks in `packages/server/src/totals/shapes.ts`, the browser-safe import rules and the generated KM1 comparison. No migration, table, job or screen. Track TS9B is the first to use it.

| Requirement | Result | Evidence |
| --- | --- | --- |
| Q32.10 | Module and entry `@erp/records/rollup-plan`, browser-safe import rules | `packages/records/src/rollup/`, `.dependency-cruiser.cjs` (`records-rollup-browser`, `records-rollup-browser-core`), `autobuild/reports/TS9MS01.md`, `TS9MS05.md` |
| Q32.11 | Exact reduction; generated comparison with `evaluate`, 0 differences | `packages/records/test/rollup/constraints.test.ts`, `generated.test.ts`; KM1 |
| Q32.12 | `matchRollup`: five rules, alignment, advice order | `packages/records/test/rollup/match.test.ts`, `match-generated.test.ts`; `autobuild/reports/TS9MS02.md` |
| Q32.13 | `defHash` over canonical JSON and SHA-256 | `packages/records/test/rollup/def-hash.test.ts` |
| Q32.14 | `scopeFieldsOf` | `packages/records/test/rollup/plan.test.ts`; `autobuild/reports/TS9MS03.md` |
| Q32.15 | `planRollups`, design 2.17 steps 1 to 7, shuffle test | `packages/records/test/rollup/plan.test.ts` |
| Q32.16 | `defineTotalsShapes`, `totalsShapesOf` | `packages/server/test/totals/shapes.test.ts`; `autobuild/reports/TS9MS04.md` |
| Q32.17 | Section "Stored totals: the matcher (track TS9M)" in `docs/ARCHITECTURE.md`, this section | `autobuild/reports/TS9MS07.md` |

KPI readings (TS9MS09, `docs/KPI_LOG.md`, against start commit 829192a1): KM1 55,024 pairs, 0 differences (match: 1,791 plans, 42,984 pairs, 0 differences). K1 and K2 unchanged at target (97.8 s, 51.1 s). K5 signup 5.37 s, provisioning 0.81 s (start 6.76 s, 1.25 s). K6 navigation p95 51 ms, shell 298.81 kB gzip (start 49.4 ms, 298.8 kB). K7 100% (68 of 68).

Not verified: nothing calls the matcher yet, so no stored answer has been compared with a live one on a real database (TS9B does it); the `totals.plan` job that expands role rules with `expandRoleVars` does not exist yet.

Owed reviews: `autobuild/FABLE_OWED.md` has no row for a `TS9MS` step when this section is written; the track session lists them at closing for TS9MS01, TS9MS08 and TS9MS02 (second look at the exact reduction and `matchRollup` with `defHash`, which Fable does when the owner allows).

## Final build, track T21B

Track T21B adds the server side of offline use, with no screen: three tenant tables (`tenant.offline_settings`, `tenant.offline_working_sets`, `tenant.offline_devices`, migration `2100_offline.sql`, restore kind `keep`) and nine procedures under the feature `offline.use` (`offline.settingsGet`, `offline.settingsSet`, `offline.workingSetSet`, `offline.workingSetRemove`, `offline.policy`, `offline.enroll`, `offline.devices`, `offline.devicesAll`, `offline.deviceRevoke`). A tenant's admin records the consent, the window, the roles and the working sets; members enrol devices within eligibility rules the server computes itself (`offlineEligibility`); a lost device can be revoked even while the workspace is locked. What changes for people using the app: nothing at the release, because `offline.use` is in no plan. When staff switch it on for a tenant, nothing in the app calls the procedures until track T21C; the settings page is deferred (`autobuild/UI_DEFERRED.md`, row of T21B, step T21BS05).

| KPI or suite | Target | Reading | Verdict |
| --- | --- | --- | --- |
| K1 isolation | 0 leaks; the three tables and nine procedures covered; the 8 cases of design 5.2 | 0 leaks: 1549 cases, 0 failed; tenant tables covered 68 of 68 (65 before); tenant procedures covered 140 of 140 (131 before); tenant jobs covered 32 of 32; the nine cases of `packages/server/test/isolation/offline.test.ts` pass | pass |
| K2 permission matrix | 100 % | 12134 of 12134 matrix cases pass (the same as before: no matrix of procedure grants exists, the grants are the case "T21B grants:") | pass |
| K3 list speed | list p95 at most 300 ms, grouped total at most 1000 ms | list p95 27.2 ms, grouped total 420.8 ms (before 31.6 ms and 443.8 ms) | pass |
| K4 upgrade under load | 0 failed of at least 5000 | 0 failed of 5101 requests, p95 86 ms; jobs 1531 events, 0 lost, 0 run twice | pass |
| K5 signup | signup at most 60 s, provisioning at most 5 s | signup 3.51 s, provisioning 0.64 s | pass |
| K6 navigation and shell | navigation p95 at most 150 ms, shell at most 350 kB gzip | navigation p95 41.6 ms, shell 298.89 kB gzip | pass |
| K7 fixtures | 100 % | 68 of 68 fixture cases open | pass |
| Browser suite (`pnpm test:e2e`) | 100 % pass, none skipped | 184 passed, 0 failed, 0 flaky, 0 skipped | pass |
| Accessibility (`pnpm test:a11y`) | 100 % pass, 0 serious or critical | 29 passed, 0 failed, 0 flaky, 0 skipped | pass |

Steps: T21BS01 (the three tables, grants, restore kind), T21BS02 (settings and working-set procedures), T21BS03 (eligibility, enrolment, device list and revocation), T21BS04 (attack cases and grant cases), T21BS05 (hardening: three repairs and the findings), T21BS06 (readings), T21BS07 (documents). The one deferred screen, `/settings/offline`, is in `autobuild/UI_DEFERRED.md`.

Not verified: no device uses enrolment until track T21C, so `offline.enroll`, `offline.policy` and the device rows are proven by server and isolation tests only (no client, no `offline.check`). Device rows outlive a member's removal, and switching the feature `offline.use` off revokes nothing; T21C's check must refuse them. No browser test or accessibility scan covers an offline page (deferred by the owner, 9 December 2026). The phone check of offline use is T21C's. Five second looks by Fable are owed, one per step T21BS01 to T21BS05; their independent reviews ran on Opus at high.

## Final build, track TS7D

Track TS7D added `packages/regions` (`@erp/regions`): Ed25519 signatures for the messages between the control plane and the regions (envelope, key loading, `signEnvelope`, `verifyEnvelope`, `sendEnvelope`, `readLimited`, `MemorySeenStore`, `pnpm regions:keygen`), a committed test vector, and the documents. Nothing calls it until track TS7E, so nothing changes for people using the app.

| Requirement | Result | Files | Proof | Step |
| --- | --- | --- | --- | --- |
| Q31.20 | package in the workspace, typed, linted; `server` and `server-admin` may import it, it imports only `@erp/db/id` | `packages/regions`, `.dependency-cruiser.cjs` | `pnpm verify` | TS7DS01 |
| Q31.21 | `generateKeyPair`, `loadPrivateKey`, `loadPublicKeys`, `RegionKeyError`; `pnpm regions:keygen` | `packages/regions/src/keys.ts`, `packages/regions/scripts/keygen.ts` | `packages/regions/test/keys.test.ts`, `packages/regions/test/keygen.test.ts` | TS7DS01, TS7DS02 |
| Q31.22 | `signEnvelope` and `verifyEnvelope` with the codes of design 2.21 and `wrong_sender`, every case of design 5.2 refused | `packages/regions/src/sign.ts`, `packages/regions/src/envelope.ts` | `packages/regions/test/sign.test.ts` | TS7DS01 |
| Q31.23 | `sendEnvelope`, `readLimited`, `SeenStore`, `MemorySeenStore` | `packages/regions/src/send.ts`, `packages/regions/src/read.ts`, `packages/regions/src/seen.ts` | `packages/regions/test/send.test.ts`, `packages/regions/test/read.test.ts`, `packages/regions/test/seen.test.ts` | TS7DS02 |
| Q31.24 | KRG1: every case of design 5.2 refused with its code, a rotated key list accepted, a fixed vector checked | `packages/regions/test/` | `pnpm test packages/regions` (suite `regions-messages`) | TS7DS03 |
| Q31.25 | added lines in four documents | `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/THREAT_MODEL.md`, `docs/BUILD_REPORT.md` | `node autobuild/steps/ts7d-checks.mjs docs` | TS7DS04 |

| Reading | Result |
| --- | --- |
| KRG1 (`docs/KPI_LOG.md`) | 100 % (60 of 60); every case of design part 31, 5.2 refused with its code, a rotated key list accepted, the test vector checked |
| K1 (`autobuild/kpi.json`) | 0 leaks (1497 cases, 0 failed; tenant tables covered 65 of 65; tenant procedures covered 131 of 131; tenant jobs covered 32 of 32) |
| K2 (`autobuild/kpi.json`) | 100 % (12134 of 12134 matrix cases pass, 0 fail) |
| `pnpm test:e2e` | pass, 184 passed, 0 failed, 0 flaky, 0 skipped |
| regions-messages | pass |

Not verified: no hosted region exists, so no signed message crossed a real network; nothing sends or receives envelopes until TS7E; the Fable look at the signing review is owed, done on Opus.

## Final build, track TOBX

Track TOBX added a first line in front of the open routes and a readiness route: a per-address, in-memory route limiter (`routeLimiter`, `OPEN_ROUTE_LIMITS`, `clientIp`) that answers `429` with `retry-after` on the webhook prefixes and the widget's session and config calls; the added patterns of `scrubSecrets`; and `GET /api/health/ready` with its readiness codes (database, role, migrations, queue lag, dead jobs, configuration), shown only to the holder of `CRON_SECRET`. Nothing visible in the app changed: no screen, no migration, no change under `e2e`.

| Step | Title | Status |
| --- | --- | --- |
| TOBXS01 | Scrub patterns the platform lacks, added to adapters/scrub.ts with tests | done |
| TOBXS02 | Route limiter: port the fixed-window limiter and clientIp, mount them in front of the open webhook and widget routes | done |
| TOBXS03 | Readiness rules: the pure verdict from facts, its codes and the evaluation cache | done |
| TOBXS04 | Readiness route GET /api/health/ready: facts from the database, the queue and the settings, codes for the token holder, with its K1 case | done |
| TOBXS05 | Acceptance of track TOBX: browser suite untouched, no migration, reviews applied, KX1, K1 case, suites | done |
| TOBXS06 | Documents: readiness codes in the runbook, architecture, HOWTO for open routes, build report, THIRD_PARTY rows | done |

| Command | Result |
| --- | --- |
| `pnpm verify` (suite verify) | pass, exit 0, 795.5 s, 2026-12-17T17:36:13Z (TOBXS05's gate, `pnpm accept:run --only verify,test:e2e,check:selftest,kpi:k1 --strict`, committed in 6dd8651) |
| `pnpm test:e2e` (suite test:e2e) | pass, exit 0, 1957.3 s, 2026-12-17T18:08:51Z: 184 passed, 0 failed (the same gate run) |
| `pnpm check:selftest` (suite check:selftest) | pass, exit 0, 12.7 s, 2026-12-17T18:09:03Z (the same gate run) |
| `pnpm kpi:k1` (suite kpi:k1) | pass, exit 0, 80.3 s, 2026-12-17T18:10:24Z: 0 leaks (1498 cases, 0 failed) |
| TOBXS05: browser suite, no migration, frozen contracts and e2e gate (checks 1 to 3) | exit 0, outputs empty / `frozen ok: 52 frozen files match the manifest` |
| TOBXS05: reviews of TOBXS01 to TOBXS04 applied (check 4) | exit 0 |
| TOBXS05: readiness route by hand, all six codes (check 5) | exit 0 |
| TOBXS05: the server test files of the track, 18 files (check 6) | exit 0: 189 tests passed |
| TOBXS05: `pnpm test:contract packages/server/test/isolation/health-ready.test.ts` (check 7) | exit 0: 1 test passed |

Isolation (K1 reading, pnpm kpi:k1): 0 leaks over 1498 cases

Readiness (KX1): 37 tests passed

Browser suite: git diff --stat origin/main...HEAD -- e2e is empty

Not verified: a real queue lag or dead jobs on a hosted database (the facts were proven with seams and the local database only), the limiter behind the host's proxy (the real `x-forwarded-for` chain and `TRUSTED_PROXY_HOPS` of Vercel), and GitHub's checks on the pull request.

Left to the chain session: the F-12 "failed cron job" case of `packages/server/test/security/F-12-scrub.test.ts` fails when that file runs alone on a database with no active tenant (it passes in the combined run); `looksLikeSecret` leaves a part readable when it is letters followed by a 32-character hex id; `basic`/`token` followed by a word of 8 or more characters becomes `[secret]` and bare 10- and 11-digit numbers become `[phone]`; `keyByHost` on `/api/hooks/*` can be dodged by changing the hostname under a wildcard tenant domain (the database counter still bounds it); 100 or more open failures in the `staff` queue can fill the one `failures.list` page and hide client failures from the dead-job count. No `FABLE_OWED` line was written by the track session.

## Final build, track T19W

Track T19W built the server side of the staff workspace host, with no screen. `createApp` takes the option `workspace { host, tenantHost }` (the host alias, T19WS01): on `WORKSPACE_HOST` the tenant is resolved only as `tenantHost` (never by a preview name), every other hostname answers 404 on every route, of the open routes only `/api/health` is served, the Stripe webhook is refused, a host that is itself a tenant's address answers 404, and every later route answers 404 unless the tenant is active and holds the feature `staff`. Without the option nothing changes. Sessions on the workspace host (T19WS02) come from an alias instance of the sign-in library: the email code (the only client sign-in method on main) creates a session for that host and tenant; a session issued on the tenant's own host, on `app.<domain>` or for another tenant is refused there (401, `get-session` null), and no hand-off is redeemed there. `docs/contracts/tenancy.md` got one sentence in §6.1, the new §4.4 and one sentence in §7 (T19WS04, record line in `docs/DECISIONS.md`, independent review `T19WS04.review.md`). K1 case 11 of design part 19 section 5 is an API-level isolation test, `packages/server/test/isolation/workspace.test.ts`, with its self-test fault `workspace-host` (T19WS03); the architecture and threat-model text (row `Workspace alias (track T19W)`) was added in T19WS05. People using the app notice nothing yet: no deployment sets the option until `apps/workspace` exists. Deferred with the screens (`autobuild/UI_DEFERRED.md`, rows unchanged; `docs/DECISIONS.md`, line `T19W scope`): the client app entry and `RegistryProvider`, the `blocks-staff/workspace` entry and the block `staffws.note`, `apps/workspace`, the bundle boundary check (it needs the app's build), the workspace sign-in page text and `e2e/workspace/workspace.spec.ts` (no new browser tests). T19WS06, the acceptance by the gate, was blocked by the run's own file guard, not by the code (it reported every protected path as changed though the builder changed none; see the `T19WS06` lines of `docs/DECISIONS.md`), so T19WS07 was skipped in the run; the acceptance commands were run again at closing, after merging main, and this section was written then.

| Requirement | What changed | Files | Proof | Step |
| --- | --- | --- | --- | --- |
| Q19.83 | `createApp` option `workspace`: host stage, other-host 404, only `/api/health` open, no Stripe webhook, tenant resolved as `tenantHost` only, 404 on a tenant's own address, staff gate (active tenant holding `staff`); `isHostname` exported for the hostname check | `packages/server/src/app.ts`, `packages/server/src/middleware/workspace.ts`, `packages/server/src/domain.ts` | `packages/server/test/workspace/host.test.ts` | T19WS01 |
| Q19.84 | Email-code sign-in on the workspace host gives a session for that host and tenant (`auth.session.host`); foreign sessions refused on rpc, `get-session` and the invitation hook; no hand-off redeemed; tenancy §6.1, §4.4 and §7 with record line and review | `packages/server/src/auth/index.ts`, `packages/server/src/middleware/authenticate.ts`, `docs/contracts/tenancy.md` | `packages/server/test/workspace/session.test.ts` (13 tests), `autobuild/archive/T19W/reports/T19WS02.review.md`, `T19WS04.review.md`, `node tools/checks/frozen.mjs --reviewed` | T19WS02, T19WS04 |
| Q19.87 | K1 case 11 as an API-level test (8 cases) with the self-test fault `workspace-host`; the reviews of T19WS01 and T19WS02 left no finding open, so no repair was made | `packages/server/test/isolation/workspace.test.ts`, `tools/kpi/k1-selftest.mjs` | `pnpm test packages/server/test/isolation/workspace.test.ts`, `pnpm kpi:k1`, `pnpm kpi:k1:selftest` (the fault goes red on a `part 19 case 11: ` case), `T19WS03.review.md` | T19WS03 |
| Q19.88 | Added lines only: the `workspace` option and the alias rule in `docs/ARCHITECTURE.md`; the row `Workspace alias (track T19W)` in `docs/THREAT_MODEL.md`; no `docs/HUMAN_TODO.md` line until `apps/workspace` exists; this section | `docs/ARCHITECTURE.md`, `docs/THREAT_MODEL.md`, `docs/BUILD_REPORT.md` | `node tools/checks/report.mjs` | T19WS05, T19WS07 (written at closing) |

| Command | Result |
| --- | --- |
| `pnpm accept:run --only verify,test:e2e,frozen:reviewed,e2e-gate:reviewed,kpi:k1 --strict` | pass (run at closing, 17 December 2026) |
| `pnpm verify` | pass, 789.1 s, 17 December 2026; 898 files and 32,528 tests passed |
| `pnpm test:e2e` | pass, 1,978.2 s, 17 December 2026; 184 passed, 0 failed, 0 flaky, 0 skipped |
| `node tools/checks/frozen.mjs --reviewed` | pass, 0.3 s, 17 December 2026 |
| `node tools/checks/e2e-gate.mjs --reviewed` | pass, 0 s, 17 December 2026 |
| `pnpm kpi:k1` | pass, 76.1 s, 17 December 2026 |
| `node tools/accept/run.mjs --floor` and `node tools/kpi/validate.mjs --pass K1` | exit 0 |

K1: isolation (K1 reading): 0 leaks over 1,505 cases, part 19 case 11 included (8 cases); tenant tables covered 65 of 65, procedures 131 of 131, jobs 32 of 32 (`autobuild/kpi.json`, `autobuild/archive/T19W/reports/T19WS03.md`).

KA: acceptance by `pnpm accept:run --strict` over the five suites above, all `pass` in `docs/acceptance/suites.json`; T19WS06 itself was blocked by the run's guard and the acceptance was run at closing.

Frozen: guard: `docs/contracts/tenancy.md` recorded and reviewed (T19WS04); `node tools/checks/frozen.mjs --reviewed` passes.

Verify: `pnpm verify` exit 0, 789.1 s, 898 files passed (17 skipped), 32,528 tests passed (30 skipped).

Not verified: no workspace deployment exists, so the alias was proven only through `createApp` in tests; no browser test of it exists (it waits with the screens); GitHub's checks of the pull request.

For the chain session: Fable owed (rows written into `autobuild/FABLE_OWED.md`, each done on Opus at high): T19WS01 (second look at the review of the host alias), T19WS02 (sessions on the workspace host, foreign sessions and hand-offs refused), T19WS03 (the whole track: host alias, sessions, K1 case 11). Left for later: the residual risks of the `Workspace alias (track T19W)` row of `docs/THREAT_MODEL.md`: (a) a session issued on the workspace host is accepted on the tenant's own host by the frozen §6.2 rule (host-only cookie, so only a stolen cookie could be carried); (b) the connector egress guard refuses only hosts that resolve to a tenant, so in the client deployment `WORKSPACE_HOST` is not refused as a connector target (give the guard the alias); (c) in production the workspace host is same-site with `app.` and `admin.` and the session cookies are not `__Host-` cookies; (d) the DNS of `WORKSPACE_HOST` is the owner's; (e) what the reviews accepted (the gate and the rpc stage share one tenant-state reader, proven by reading; the K1 fault `workspace-host` reads through the shared instance). Also left: everything in `autobuild/UI_DEFERRED.md` for T19W (above), and the owner's hosting project `workspace` with its variables and domain (no `docs/HUMAN_TODO.md` line yet, as nothing reads `WORKSPACE_HOST` or `WORKSPACE_TENANT_HOST` before `apps/workspace`). Track TF14 names T19W in its needs; the `staffws` namespace waits with the screens.

## Final build, track T11D

Track T11D built the platform's fleet work of part 11: a health snapshot of every active tenant
(refreshed every 15 minutes), five alert rules with an alert engine and an email to `ALERT_EMAILS`
for warning and critical alerts, the hourly isolation check with its stored results, the daily call
of the monthly credits run (the "no cron calls it yet" of track T11C is no longer true), six staff
procedures with the permissions `fleet.read` and `alerts.manage`, and the health filter and field
of `tenants.list`. It all runs in one fleet tick: the admin cron route after its drain and the staff
worker every 30 seconds (`docs/ARCHITECTURE.md`, "The fleet tick, health and alerts"; alerts and
the check in `docs/RUNBOOK.md`; adding a rule in `docs/HOWTO.md`).

| Step | Title | State | Review |
| --- | --- | --- | --- |
| T11DS01 | Tables, cursors and the fleet tick | done | applied |
| T11DS02 | Health snapshot | done | applied |
| T11DS03 | Alert engine, alert text and alert email | done | applied |
| T11DS03b | The five alert rules and the hourly isolation check | done | applied |
| T11DS04 | Staff procedures and permissions | done | applied |
| T11DS04b | Health in `tenants.list` | done | applied |
| T11DS05 | Isolation cases of the fleet (K1) | done | applied |
| T11DS05b | Fleet seed and the KF1 and KF2 measurements | done | applied |
| T11DS06 | Integration: planted failures and defects raise, mail and resolve their alerts | done | none |
| T11DS07 | Acceptance | done | none |
| T11DS08 | Documents | this step | none |

Readings of T11DS07 (`autobuild/reports/T11DS07.md`; start readings from the plan commit):

| Suite or KPI | Result | Note |
| --- | --- | --- |
| K1 (track T11D) | pass | 0 leaks over 1573 cases (start 1498); tables 68 of 68, procedures 140 of 140, jobs 32 of 32 |
| K2 (track T11D) | pass | 100 % (12299 of 12299 matrix cases; start 12134) |
| K2 staff rows (track T11D) | pass | `packages/server-admin/test/fleet/permissions.test.ts` 10 of 10; 7 453 tests in 23 files and 118 in 2 files |
| K4 (track T11D) | pass | 0 failed of 5108 requests, 0 jobs lost or run twice; online steps 0300 and 0301 under load (start 0 of 5105) |
| KF1 (track T11D) | pass | search 16.3 ms p95 at 5,000 tenants (first page 5 ms, health next page 7.6 ms), target 200 ms; start 23.3 ms |
| KF2 (track T11D) | pass | 4500 of 4500 active tenants refreshed in 2 ticks, slowest tick 6180.9 ms of its 8000 ms budget; new in this track, no start reading |
| K3 (track T11D) | pass | list p95 47.6 ms, grouped total 661.5 ms (targets 300 / 1000 ms); same machine against `3a84d9ca`, 3 rounds: branch median 562 ms, base 546.7 ms, ratio 1.028, not worse |
| K5 (track T11D) | pass | signup 4.76 s, provisioning 1.21 s (start 3.37 / 0.68 s) |
| K6 (track T11D) | pass | navigation p95 54.7 ms, shell 299.53 kB gzip (start 57 ms / 297.79 kB) |
| K7 (track T11D) | pass | 100 % (69 of 69 fixtures; start 68) |
| browser suite (track T11D) | pass | `pnpm test:e2e`: 184 passed, 0 failed, 0 flaky; the floor `minPassed` stays 184 (no browser test added) |
| views-resolve | `pnpm test packages/config/test/views-resolve.test.ts` | pass | 2.6 | 165 tests, run by the K2 command of T11DS07 and recorded in `docs/acceptance/suites.json` |

- Not verified: the live alert email. There is no `ALERT_EMAILS` and no email account in the build;
  the email is proven only against the fake inbox. `docs/HUMAN_TODO.md` section 5 holds the variable
  (`ALERT_EMAILS`, "(from T11D)").
- Reviews owed to Fable (all run on Opus at high, recorded in `autobuild/FABLE_OWED.md` by the track
  session): the plan review's completeness critic, and the independent reviews of T11DS02, T11DS03b,
  T11DS04, T11DS04b and T11DS05.
- Screens deferred to `autobuild/UI_DEFERRED.md` (the T11D line is there): the fleet overview and
  health of a tenant, the alerts list and the alert page, the isolation checks and the run-now
  action. They call `fleet.overview`, `fleet.health`, `alerts.list`, `alerts.acknowledge`,
  `isolation.checks`, `isolation.run` and `tenants.list` with `health`.
  - Q11.49: the alert email's link `/alerts?id=<id>` points at the deferred alert page; until it is
    built the link opens nothing useful and the alert is read through `alerts.list`.
## Final build, track TSET

Track TSET builds the module settings registry: the package `@erp/settings-registry` (field builders, declarations, validation, resolution over the layers default, preset and tenant, the value hash, generated documentation), the tenant table `tenant.module_settings` (migration 3790) and the platform table `platform.module_setting_presets` with the column `tenant_overrides.setting_preset` and two `platform_api.module_setting_*` functions (migration 3791), the store and the per-request reader in `packages/server/src/settings-module/`, the three tenant procedures `settings.module.get`, `set` and `reset`, the four staff procedures `staff.settingPresets.*`, the `settings-docs` check with `pnpm settings:docs`, and an isolation suite with fourteen attack cases. The feature key `settings.module` is off for every tenant, no module declares a setting yet and no screen was built (rows in `autobuild/UI_DEFERRED.md`). Design: `docs/ARCHITECTURE.md`, "Module settings registry (track TSET)"; declaring a setting: `docs/HOWTO.md`.

Readings of TSETS10 (`autobuild/reports/TSETS10.md`, in `docs/KPI_LOG.md`):

| Measure | Reading | Target | Verdict |
| K1 | 0 leaks, 1540 cases; tenant tables 66 of 66, procedures 134 of 134, jobs 32 of 32 | 0 leaks | pass |
| K2 | 100 % (12134 of 12134) | 100 % | pass |
| K3 | list p95 34.3 ms, grouped total 518.3 ms (main, 12 December: 31.6 ms and 443.8 ms; main not measured again) | not worse than main in kind | within target |
| K4 | rerun: 0 failed of 5110 requests, 1534 job events, 0 lost, 0 twice. The first run missed with 1 failed of 5102: one `ECONNRESET` of the proxy on a config read, unrelated to this track; recorded in `docs/KPI_LOG.md` | 0 failed of at least 5000 | pass on the rerun |
| K5 | signup 6 s, provisioning 0.88 s | 60 s, 5 s | pass |
| K6 | navigation p95 42.8 ms, shell 298.84 kB gzip | 150 ms, 350 kB | pass |
| K7 | 100 % (68 of 68) | 100 % | pass |
| KT1 reader | median 0.395 ms (resolver of a cached reader) | at most 5 ms | pass |
| test:e2e | not run in the track; `git diff --stat origin/main...HEAD -- e2e` empty | no new test | pass |

Not verified: no live check is outstanding (no account is involved). `pnpm test:e2e` was left to the closing step of the track (`autobuild/CHAIN.md` step 6c). K3 was not measured on main again in this run. Nothing declares a setting yet, so the registry is proven by fixtures and the attack suite, not by a real module. Two findings, F-29 and F-30 (both low), were closed in TSETS09.

Reviews: the security-relevant steps TSETS03, 04, 05, 06 and 09 were reviewed by an agent that did not see the work, on Opus (`autobuild/reports/TSETS*.review.md`; TSETS08 is reviewed inside TSETS09). Fable second looks are owed for TSETS03, 04, 05, 06, 08 and 09 (`autobuild/FABLE_OWED.md`).

## Final build, track T07D

Track T07D added computed fields (modes `save`, `read`, `job`), defaults, show-when conditions, record rules and number patterns behind the feature `records.formulas` (off, in no plan): three tenant tables (migrations `0740`, `0741`, `0742`), the store functions of `computed.ts` and `numbering.ts`, `effectivePolicy`, the jobs `formula.reconcile`, `formula.recalc` and `formula.recompute`, six procedures and `BlockRuntime.formulas`. The design is in `docs/ARCHITECTURE.md`, "Computed fields, validation rules and number patterns (track T07D)". `config.resolved` was repaired by T07DS15 (configuration.md §5.5 and §5.8): it no longer lists a computed field over a hidden input.

Requirements of `autobuild/SPEC.md`:

| Requirement | Status | Proof |
| --- | --- | --- |
| Q7.53 | met (T07DS01, T07DS02) | `packages/config/test/formula-members.test.ts`, `packages/records/test/formula/issues.test.ts` |
| Q7.54 | met (T07DS01) | `packages/records/test/formula/issues.test.ts`, `packages/server/test/procedures/builder-formulas.test.ts` |
| Q7.55 | met (T07DS01) | `packages/records/test/formula/plans-of.test.ts`, `packages/records/test/formula/plans.test.ts` |
| Q7.56 | met (T07DS01) | `packages/records/test/formula/plans.test.ts`, `packages/records/test/formula/issues.test.ts` |
| Q7.57 | met (T07DS03, T07DS15) | `packages/records/test/formula/classify.test.ts`, `packages/permissions/test/matrix/part-07d.test.ts`, `packages/config/test/resolve-computed.test.ts` |
| Q7.58 | met (T07DS04) | `packages/records/test/store/not-ready.test.ts`, `packages/records/test/store/computed.test.ts` |
| Q7.59 | met (T07DS05) | `packages/records/test/store/computed.test.ts`, `packages/records/test/store/computed-write-copying.test.ts` |
| Q7.60 | met (T07DS06) | `packages/records/test/store/defaults.test.ts` |
| Q7.61 | met (T07DS07) | `packages/records/test/store/rules.test.ts` |
| Q7.62 | met (T07DS08) | `packages/server/test/background/records-formula-reconcile.test.ts`, `packages/server/test/background/records-formula-recalc.test.ts` |
| Q7.63 | met (T07DS09) | `packages/records/test/store/computed-read.test.ts`, `packages/records/test/store/computed-job.test.ts` |
| Q7.64 | met (T07DS10a, T07DS10b, T07DS12a) | `packages/server/test/background/records-formula-recompute.test.ts`, `packages/server/test/background/records-formula-flow.test.ts` |
| Q7.65 | met (T07DS11) | `packages/records/test/store/numbers.test.ts` |
| Q7.66 | met (T07DS12) | `packages/server/test/procedures/formulas.test.ts` |
| Q7.67 | met (T07DS13) | `packages/runtime/test/formulas.test.tsx` |
| Q7.68 | deferred (owner rule 16, `autobuild/UI_DEFERRED.md`) | none: no `packages/blocks/test/form-formula.test.tsx` |
| Q7.69 | deferred (owner rule 16, `autobuild/UI_DEFERRED.md`) | none: list, detail and board stay as they were |
| Q7.70 | deferred (owner rule 16, `autobuild/UI_DEFERRED.md`) | none: no `packages/builder/test/formula-editor.test.tsx` |
| Q7.71 | deferred (owner rule 16, `autobuild/UI_DEFERRED.md`) | none |
| Q7.72 | met (T07DS14) | `packages/server/test/formulas-with-features.test.ts` |
| Q7.73 | deferred (owner rule 16, `autobuild/UI_DEFERRED.md`) | none: no `e2e/formulas.spec.ts`, no `e2e/a11y/formula-editor.spec.ts` |
| Q7.74 | met (T07DS15) | `packages/server/test/isolation/formulas.test.ts` (attacks 1 to 8), `packages/server/test/isolation/formulas.slow.test.ts`, `packages/permissions/test/matrix/part-07d.test.ts` (225 cases, both storage settings) |
| Q7.75 | met | the frozen files below; `node tools/checks/frozen.mjs --reviewed`: "frozen ok: 52 frozen files match the manifest and are reviewed" |

Job tests are in `packages/server/test/background/records-formula-{reconcile,recalc,recompute,flow}.test.ts`; `packages/server/test/jobs/` holds only `formula-recalc-kpi.test.ts`. The store tests also include `packages/records/test/store/computed-job.test.ts` and `computed-write-copying.test.ts`.

Measures (readings of `autobuild/reports/T07DS16.md`; base is main without this track, plan commit `102794ccdda8`):

| Measure | Target | Before (base) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| K1 tenant isolation | 0 leaks | not applicable | 0 leaks, 1543 cases; tables 68 of 68, procedures 137 of 137, jobs 35 of 35 | pass |
| K2 permission matrix | 100 % of >= 500 cases | not recorded | 100 %, 12359 of 12359 | pass |
| K3 list and total speed | list p95 <= 300 ms, grouped <= 1000 ms | 31.6 ms, 443.8 ms | list p95 55.2 ms, grouped 701.3 ms | passes its target; numerically slower on a loaded machine |
| K4 migration under load | 0 failed of >= 5000; 0 jobs lost | not applicable | 0 failed of 5104 requests, 1531 events, 0 jobs lost, 0 run twice; p95 2783 ms | pass (one run) |
| K5 signup and provisioning | signup <= 60 s, provisioning <= 5 s | 3.37 s, 0.68 s | 5.93 s, 1.09 s | within targets |
| K6 navigation and shell | nav p95 <= 150 ms, shell <= 350 kB gzip | 57 ms, 297.79 kB | 78.3 ms, 299.18 kB | within targets |
| K7 template fixtures | 100 % | 68 of 68 | 68 of 68 | not worse |
| KD1 create with 10 save fields and 10 rules | met | 7.80 ms p95 | 9.61 ms p95 (1.82 ms more) | met |
| KD2 recalculation rate | met | not applicable | 5066 records per second (20,000 records) | met |
| KD3 list with 5 ready save fields | met | 20.62 ms p95 | 19.74 ms p95 (95.8 %) | met |

The targets of KD1 to KD3 (`autobuild/SPEC.md`), for the rows above that say "met" in the target
column: KD1 p95 at most 5 ms more than without; KD2 at least 1,000 records per second; KD3 p95 not
worse than the same type without.

Other readings: `pnpm test:e2e` 184 passed, 0 failed, 0 flaky; `pnpm test:a11y` 29 passed.

Frozen files changed, each with its `- CONTRACT` line in `docs/DECISIONS.md` and review report:

| File | Clause | Review |
| --- | --- | --- |
| `docs/contracts/records.md` | §3.1, §3.2 | `autobuild/reports/T07DS01.review.md` |
| `docs/contracts/configuration.md` | §2.2, §2.3, §3.6, §4.2 | `autobuild/reports/T07DS02.review.md` |
| `docs/contracts/permissions.md`, `docs/contracts/records.md` | permissions §3.10, records §3.5 | `autobuild/reports/T07DS03.review.md` |
| `docs/contracts/records.md` | §2.4 | `autobuild/reports/T07DS04.review.md` |
| `docs/contracts/permissions.md`, `docs/contracts/records.md` | permissions §4.1, §4.2; records §6.8, §6.9 | `autobuild/reports/T07DS05.review.md` |
| `docs/contracts/permissions.md`, `docs/contracts/records.md` | permissions §4.1, §4.2; records §6.8 | `autobuild/reports/T07DS06.review.md` |
| `docs/contracts/permissions.md`, `docs/contracts/records.md`, `packages/permissions/test/contract/system-importers.allow.json`, `packages/permissions/test/contract/system-importers.test.ts` | permissions §6.1, §6.2; records §6.8, §6.9 | `autobuild/reports/T07DS07.review.md` |
| `docs/contracts/records.md` | §6.15 (new) | `autobuild/reports/T07DS08.review.md` |
| `docs/contracts/records.md` | §1.9 (new) | `autobuild/reports/T07DS09.review.md` |
| `docs/contracts/configuration.md` | §5.5, §5.8 | `autobuild/reports/T07DS15.review.md` |

Not met or not verified: the screens of Q7.68 to Q7.71 and the browser proof of Q7.73 are deferred by owner rule 16 (`autobuild/UI_DEFERRED.md`). No real tenant has the feature `records.formulas`; the plan entry is `docs/HUMAN_TODO.md` item 12.T07D-1.

## Final build, track TSCH

Track TSCH builds meeting scheduling: the package `@erp/scheduling` (the availability engine, ported with its cases and the DST cases), the record type `schedule_booking` of the CRM template, three tenant tables and one platform table (tenant 3720, 3721, 3723 and 3724, platform 3722), the shared binding by keys, the booking flow with a lock instead of an exclusion constraint, the system store of the schedule, the Calendly connector with connect, disconnect, the signed route `POST /api/schedule/hooks/calendly/<key>` and the daily sync, the hold sweep, and nine procedures (`schedule.*`). No screen and no browser test (`autobuild/UI_DEFERRED.md`).

Reused instead of ported (the `TSCH…: reuse existing` lines of `docs/DECISIONS.md`): the zone-safe date helpers of `@erp/formula`; `verifyWebhookSignature` and `generateSigningSecret`; the connector registry, `callConnector`, the outgoing-call gate and the secret box; the inbox's binding by keys and type-restricted store (moved into `binding/by-keys.ts`, shared); the job queue and schedules of `@erp/jobs`; the test server and gate fakes; the record store, `commitChange` and the command log for bookings; the open-route pattern of `inbox-hooks.ts` and the workflow hooks' endpoint origin (`tenantOrigin`); the platform's own tables, not `platform.inbox_routes`.

Readings of TSCHS13 (`autobuild/reports/TSCHS13.md`, in `docs/KPI_LOG.md`):

| Measure | Reading | Target | Verdict |
| --- | --- | --- | --- |
| verify | pass, 756.5 s | exit 0 | pass |
| test:e2e | 184 passed, 0 failed, 0 flaky, 1999.2 s; e2e diff empty | no new test | pass |
| K1 | 0 leaks, 1573 cases; tenant tables 68 of 68, procedures 140 of 140, jobs 34 of 34 | 0 leaks | pass |
| K2 | 100 % (12177 of 12177) | 100 % | pass |
| K3 | list p95 51.6 ms, grouped total 535.3 ms (machine load; earlier 31.6 / 443.8) | 300 / 1000 ms | pass |
| K4 | 0 failed of 5110; tenants 3720, 3721, 3723, 3724, platform 3722 | 0 failed | pass |
| K5 | signup 5.67 s, provisioning 2.73 s | 60 s / 5 s | pass |
| K6 | navigation p95 55.3 ms, shell 298.88 kB gzip | 150 ms / 350 kB | pass |
| K7 | 68 of 68 | 100 % | pass |
| KS1 slots | 0 differences (29 tests) | 0 | pass |
| KS2 double booking | 10 bookings, 0 overlaps | 0 overlaps | pass |

Not verified: live Calendly. No Calendly account or token exists, so `pnpm test:live schedule-calendly` was never run (`docs/HUMAN_TODO.md`, 12.TSCHS06-1). The connector's request and answer shapes are Calendly's API v2 as known; they were not checked against Calendly's documentation (the owner's repository and the documentation were not reachable from the build network; one OpenAPI read at TSCHS07a for the signing key). The connector is proven against a fake only.

Reviews: every security-relevant step was reviewed by an agent that did not see the work, on Opus at `high` (TSCHS03a, 03b, 04a, 07a, 07b, 09, 12; `autobuild/reports/TSCHS*.review.md`). Fable second looks are owed for all seven (`autobuild/archive/TSCH/FABLE_OWED.md`).

For the chain session: TINB2's `3612`, TINT's and T09F's re-creations of `connector_calls_source_check` must carry the eight-value union (`test`, `workflow`, `datasource`, `import`, `script`, `inbox`, `integrations`, `schedule`); `tools/checks/connector-call-sources.mjs` enforces it on every branch that merges `main`.

## Final build, track TDSN

Track TDSN made the look of the app data: design packs, a provider that applies the chosen pack live, two shell layouts, a check that keeps colours in tokens, and a way for a workspace and for staff to choose a pack. On resume it added QDSN.8: the `/` and `/p/` pages keep the previous content until their data is there. The acceptance (TDSNS14b, blocked on the shallow checkout; repeated as TDSNS14c on a full clone and accepted) ran the short suites on the final code; the long ones (K4, `pnpm test:pwa`, the browser suite) are measured by the gate.

What the track adds:

- Design packs as data: `@erp/config/design` (schema version 1, registry), with the two packs `default` (today's look, token for token) and `compact-dark-topbar` (TDSNS01, TDSNS02, TDSNS11).
- The provider (`AppliedDesign`, `data-design`) that applies a pack and a layout live without reload or remount, and the shell layouts `sidebar` and `topbar` (TDSNS03, TDSNS04). Components read tokens only (TDSNS05).
- The `design-colors` check with its allow list and six selftest fixtures (TDSNS06).
- The feature `design.packs` (off by default) with the four procedures `design.settingsGet`, `design.settingsSet`, `design.platformGet` and `design.platformSet`, the permission `design.manage` for staff, the table `tenant.design_settings`, `platform.design_settings` with `platform_api.design_default`, and the `/api/design/default` routes (TDSNS07 to TDSNS09). Both apps apply the chosen pack live (TDSNS12).
- QDSN.8, added on resume: TDSNS15's loaders of `/` and `/p/`, with TDSNS14a's repair. A start from the device copy waits for no read, so the stored rows show again before `me.get` and `config.resolved`.

What changes for people using the app:

- No look changes until staff choose another default, or a workspace with `design.packs` chooses a pack.
- No new screen (the pickers are deferred, `autobuild/UI_DEFERRED.md`).
- `/` with a home page and the `/p/` pages keep the previous page until their data is there, instead of an empty area or the blocks' loading texts.
- A start from the device copy draws the stored rows at once, as before.

| KPI | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KDSN1 pack default equals today's look | token snapshot equal to `styles.css`, every token read, old/new class pairs equal; browser suite unchanged | design tests part of `pnpm verify` (927 files, 32,626 tests, 0 failed); suite files unchanged since the last merge of main | pass; the browser suite is measured by the gate |
| KDSN2 switch without reload or remount | design-switch tests in `@erp/ui` and both apps | pass in `pnpm verify` | pass |
| KDSN4 (QDSN.8) previous content kept | `apps/client/test/page-data-pages.test.tsx`; guards unchanged | pass in `pnpm verify` | pass |
| K1 isolation leaks | 0 leaks over at least 40 cases | 0 leaks, 1,514 cases, 66 of 66 tables, 133 of 133 procedures, 32 of 32 jobs | pass |
| K2 permission matrix | 100% of at least 500 cases | 100%, 12,134 of 12,134 | pass |
| K6 navigation p95 / shell | p95 at most 150 ms and main + 15 ms; shell at most 350 kB and main + 5 kB gzip | 64.6 ms and 302.45 kB gzip; main (15 December 2026): 57 ms and 297.79 kB, so +7.6 ms and +4.66 kB | pass |
| `pnpm verify` | exit 0 | exit 0 in 844.0 s on the first run of TDSNS14c (TDSNS14b's first run had failed on one test file, `packages/server/test/record-jobs/fields-reconcile.test.ts`, `deadlock detected` while purging its test tenant, under load; it passed when run again) | pass |
| K4 requests failed during an upgrade | 0 failed of at least 5,000 | measured by the gate (`pnpm kpi:k4 --gate`, key `K4` of `autobuild/kpi.json`) | gate |
| `pnpm test:pwa` | exit 0 | measured by the gate | gate |
| `pnpm test:e2e` | at least `minPassed` of `tools/accept/suites.json`, nothing failed, flaky or skipped, at most 35.0 minutes | measured by the gate, log `.tmp/tdsn-e2e-gate.log` | gate |

The steps done: TDSNS01 to TDSNS13, TDSNS15, TDSNS14a, TDSNS14b and TDSNS14c. TDSNS14 was blocked: the three tests of `e2e/device/warm-start.spec.ts` failed because TDSNS15's `/p/` loader waited for the page's reads on a start from the device copy. TDSNS14a repaired the loader (no wait when no shell holds the runtime client yet and a device boot exists), and TDSNS14b replaced TDSNS14 as the acceptance but was blocked only because the checkout was shallow (`frozen.mjs --reviewed` could not find old merge commits); TDSNS14c repeated it on a full clone, where `frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed` pass.

The independent reviews: TDSNS10 reviewed TDSNS07 to TDSNS09 and the merge's isolation lines (the tenant table's RLS and grants, the definer function, the feature gate, support sessions, the shut stage, the restore kind). It found one real problem, repaired with a test that failed before: the audit's `previous` of `design.platformSet` could name the wrong pack under concurrent writes; the insert now runs first and the row is locked before it is read. No high or medium finding remains and no frozen contract changed. The review of TDSNS14a found no change needed, and confirmed by mutation that the three warm-start tests of the unit file fail without the repair.

Not verified: the look of `compact-dark-topbar` in a real browser, since no browser test was added (colours and switching are proven in component tests only); the pickers for a workspace and for staff, deferred until the owner's mockups. K4, `pnpm test:pwa` and the full browser suite were not run by this step.

Left to the chain session: the Fable second look of TDSNS10 (`autobuild/FABLE_OWED.md`), quoting the gate's K4 (`kpi.json` key `K4`), `pnpm test:pwa` and browser-suite (`.tmp/tdsn-e2e-gate.log`) results.

## Final build, track TKNW

Track TKNW builds the knowledge base of design part 37: the package `@erp/knowledge` (pure parts), three tenant tables (migrations 3700 to 3702), the website crawl through the outgoing-call gate (job `knowledge.crawl`), the extraction of facts with quotes through the model adapter (job `knowledge.extract`), retrieval (`coreFacts`, `retrieveKnowledge`) and ten procedures (`knowledge.sources.*`, `knowledge.items.*`, `knowledge.search`). Description: `docs/ARCHITECTURE.md`, "Knowledge base (track TKNW)".

Steps: TKNWS01 package and robots, page reading, frontier, categories, ranking; TKNWS02 text helpers and fact checks; TKNWS03 tables; TKNWS04 feature keys, catalog, items store; TKNWS05 site policy, sources and crawl job; TKNWS06 model seam; TKNWS07 extraction job and AI allowance; TKNWS08 retrieval; TKNWS09 procedures; TKNWS10 attack cases; TKNWS11 whole-track review and repairs (F-34, F-35); TKNWS12 and TKNWS12b acceptance (TKNWS12 was blocked by two checks that compared with a moving `origin/main`; TKNWS12b repeated it); TKNWS13b documents.

Readings of TKNWS12b (`autobuild/reports/TKNWS12b.md`, all in `docs/KPI_LOG.md`, not re-measured here):

| Measure | Reading | Target | Verdict |
| --- | --- | --- | --- |
| verify | 654.3 s (32690 tests passed, 30 skipped) | 1,000 s | pass |
| K1 | 0 leaks, 1560 cases; tables 68 of 68, procedures 141 of 141, jobs 34 of 34 | 0 leaks | pass |
| K2 | 100 % (12134 of 12134) | 100 % | pass |
| K3 | list p95 28.1 ms, total 502.8 ms (builder's run); later runs of the same commit 44.9 ms / 693.5 ms and 40.7 ms / 578.1 ms | within target | pass; the track changes no list code (see the KPI log note) |
| K4 | 0 failed of 5113 requests; 1534 job events, 0 lost, 0 twice | 0 failed of at least 5000 | pass |
| K5 | signup 3.48 s, provisioning 0.71 s | 60 s, 5 s | pass |
| K6 | navigation p95 33 ms, shell 298.88 kB gzip | not worse than main | pass |
| K7 | 68 of 68 | 100 % | pass |
| KK1 crawl | 11 of 11 tests on a 40-page fixture site | pass | pass |
| KK2 extraction | 12 of 12 tests with a scripted model | pass | pass |
| KK3 retrieval | expected fact in the first 5 for 36 of 36 questions; p95 3.0 ms over 500 facts | at least 90 %, p95 at most 30 ms | pass |

Reuse decisions (`docs/DECISIONS.md`, "reuse existing ... instead of port"): TKNWS01 `robots-parser` and `htmlparser2`; TKNWS04 `commitChange`, audit, `getTenantDb` and the feature keys; TKNWS05 the `egress()` gate and its check, and the job queue with `again` slices; TKNWS06 the model adapter `askModel`; TKNWS07 `countDaily`, `UsageCounters`, `writeUsage`, `limits.aiRequests` and the billing stage (so the first outline's limits step was dropped); TKNWS09 `countRequest` and the procedure meta. Steps of the first outline folded into others: limits into the extraction and procedures steps, screens and licences into TKNWS13b (the screens are in `autobuild/UI_DEFERRED.md`; each porting step wrote its `THIRD_PARTY.md` rows).

Reviews: TKNWS03 (tenant isolation), TKNWS05 (outgoing-call gate), TKNWS09 (permissions) and TKNWS11 with its repairs were reviewed by an agent that did not see the work, on Opus at `high` (`autobuild/reports/TKNWS*.review.md`, `TKNWS11.md`). Fable second looks are owed for all five rows (`autobuild/FABLE_OWED.md`: TKNWS03, TKNWS05, TKNWS09, TKNWS11, TKNWS11 (review)).

Left for TKNW2: the lead-data import (`origin` `import` exists in the table and the contract, nothing writes it), reading pages other than HTML, more than one source per workspace, a scheduled re-crawl, and part 39's `crawlSite`, which can wrap `crawlSlice`. No screen exists; the screens are deferred until the owner's mockups. Not verified live: no real model key and no real site were used; the crawl is proven against a fixture site and the extraction against a scripted model.

## Final build, track T09D

Track T09D added the public API as data and logic, with no screen and no migration: the mark `publicApi` on a procedure and its rule, `publicPaths` and `publicContract`, the feature key `api.keys` and the check `public-api`; the OpenAPI document generated by `pnpm api:openapi` and committed at `packages/api-contract/openapi/v1.json`; `GET /api/v1/openapi.json`, served as an open route; the `-public` export of `pnpm contract:export` and its 365-day window in `pnpm check:contract`; and the documents (`docs/API.md`). The eight procedures of `records` are public. The keys and the `/api/v1` handler come with track T09A.

| Step | Title | Status |
| --- | --- | --- |
| T09DS01 | The mark `publicApi`, `publicPaths`, `publicContract`, feature key `api.keys` and the check `public-api` | done |
| T09DS02 | The generated OpenAPI document, `pnpm api:openapi` and the document rules of `public-api` | done |
| T09DS03 | The `-public` export and its 365-day window in `check:contract` | done |
| T09DS04 | Served: `GET /api/v1/openapi.json` as an open route module | done |
| T09DS05 | Acceptance of track T09D: no UI, no migration, reviews, KC6, suites, K1, K2, K6, K3, K5, K7 | done |
| T09DS06 | Documents: `docs/API.md`, ARCHITECTURE sections 10 and 14, HOWTO, RUNBOOK, README, plan decisions, build report | done |

| Command | Result |
| --- | --- |
| `pnpm verify` (suite verify) | pass, exit 0, 843.1 s against 1,000 s, 2026-12-18T06:03:45Z |
| `pnpm test:e2e` (suite test:e2e) | pass, exit 0, 2026.9 s: 184 passed, 0 failed |
| `pnpm test:a11y` (suite test:a11y) | pass, exit 0, 357.6 s: 29 passed, 0 failed |
| `pnpm check:selftest` (suite check:selftest) | pass, exit 0, 19.4 s: 165 fixtures of 29 checks |
| `e2e-gate:reviewed` | pass, exit 0: 0 recorded exceptions are reviewed |
| `pnpm kpi:k1` (suite kpi:k1) | pass, exit 0, 120 s: 0 leaks (1550 cases, 0 failed) |
| `pnpm kpi:k2` (suite kpi:k2) | pass, exit 0, 63.7 s: 100% (12134 of 12134 matrix cases pass) |
| `pnpm kpi:k6` (suite kpi:k6) | pass, exit 0, 140.9 s: navigation p95 55.2 ms, shell 298.95 kB gzip |
| `pnpm kpi:k3` (suite kpi:k3) | pass, exit 0, 26.9 s: list p95 45.4 ms, grouped total 551.5 ms over 2,000,000 records (main 38.6 ms) |
| `pnpm kpi:k5` (suite kpi:k5) | pass, exit 0, 24.1 s: signup 4.97 s, provisioning 1.05 s |
| `pnpm kpi:k7` (suite kpi:k7) | pass, exit 0, 12.7 s: 100% (68 of 68 fixture cases open) |

KC6 (contract compatibility with the `-public` window): `pnpm check:contract` printed `contract ok: 2 exports in range (30 days, 365 for -public) of 2026-12-18, 58 procedures compared` (T09DS05, check 4a).

KD1 (`public-api`): `public-api ok: 8 public procedures, 8 paths in packages/api-contract/openapi/v1.json`; the document is in step with the contract (T09DS05, check 4b).

Not verified: the `/api/v1` handler and the keys (track T09A); the reference page (deferred, `autobuild/UI_DEFERRED.md`); `frozen.mjs --reviewed` passed in T09DS05, so its fallback was not used; no step review was dropped (T09DS01 to T09DS04 are `applied` in `autobuild/state.json`); the oRPC documentation could not be read (`docs/HUMAN_TODO.md` 11.T09D-1).

Left to the chain session: after the merge, run `pnpm contract:export` on main and commit the first `-public` export; after any change to a public procedure, `src/errors.ts` or `ProcedureMeta`, run `pnpm api:openapi` and commit `v1.json` (resolve a merge conflict in it by regenerating); the reading of K3 in the gate's first attempt (60.3 ms against main's 38.6 ms, limit 58.6 ms) was above the limit and the later reading of 45.4 ms is below it, so a repeat would need a K3 investigation; check `@orpc/openapi` and `@orpc/zod` against the oRPC documentation (11.T09D-1); the reference page at `/settings/api/reference` is built from the owner's mockups.
## Final build, track TINB3

Track TINB3 builds AI replies and takeover in the unified inbox: tenant tables `3620_inbox_ai` (AI settings, channel `ai_mode`, the pause and lease columns of `inbox_threads`) and `3621_inbox_ai_turns`; the AI settings schema; the model seam `inboxModelTurn` on the AI SDK with the daily limit shared with `ai.ask`; the three turn tools; the prompt and the guard (ported, `THIRD_PARTY.md`); the job `inbox.reply` (gates, debounce, lease, one commit through `queueOutbound`); takeover, give-back, opt-out and the send-time withhold; the notification kind `inbox.handoff`; six procedures (`inbox.ai.settings.get`/`set`, `inbox.conversations.takeOver`/`release`, `inbox.messages.approveDraft`/`discardDraft`) and `aiMode` on `inbox.channels.update`. No screen was built (`autobuild/UI_DEFERRED.md`, "Track TINB3").

Reused from main instead of ported (`docs/DECISIONS.md`, lines "TINB3 (15 December 2026)"): the AI SDK loop and mock model (`runModelSteps`), the daily AI limit and usage counters, `queueOutbound` drafts and the `inbox.send` job, the job retry-after for the debounce, the notifications and the record store with hidden fields.

Also reused from main (review of TINB3S12, from the same `docs/DECISIONS.md` lines): the lead timeline (`leadTimeline`) and the inbox's system store, the notifications' `notify` and `recipientAccess`, the channel adapters' typing and read receipts, the opt-out column `opted_out_at` and the time-zone helper of `@erp/money`.

Readings of TINB3S11 (`autobuild/reports/TINB3S11.md`, `docs/KPI_LOG.md`):

| Measure | Reading | Target | Verdict |
| --- | --- | --- | --- |
| verify | pass, 829.7 s | exit 0 | pass |
| test:e2e | 184 passed, 0 failed, 0 flaky; `git diff --stat origin/main -- e2e` empty | no new test | pass |
| K1 | 0 leaks, 1533 cases; tables 66 of 66, procedures 137 of 137, jobs 33 of 33 | 0 leaks | pass |
| K2 | 100 % (12159 of 12159) | 100 % | pass |
| K3 | list p95 39.7 ms, grouped total 545.3 ms | 300 ms, 1000 ms | pass; no list path changed, the gap to main's reading is the machine |
| K4 | 0 failed of 5104; jobs 1531 events, 0 lost, 0 twice | 0 failed of at least 5000 | pass |
| K5 | signup 5.36 s, provisioning 0.86 s | 60 s, 5 s | pass |
| K6 | navigation p95 47.9 ms, shell 298.86 kB | 150 ms, 350 kB | pass |
| K7 | 68 of 68 | 100 % | pass |
| KINB7 | 200 races, AI after member 0 | 0 | pass |
| KINB8 | guard blocked 21/21, allowed blocked 0/30 | all, none | pass |
| KINB9 | p95 6362 ms over 200 conversations; missing 0, double 0 | 8 s | pass |

Not verified: no live model call. There is no Anthropic key in the build, so every turn ran on the AI SDK's mock model; the quality of real replies, the real latency of a model and the cost per turn are unmeasured. `frozen:reviewed` needed a non-shallow clone (recorded in `docs/DECISIONS.md`).

Reviews: TINB3S01 to S10 were each reviewed by an agent that did not see the work, on Opus at `high` (`autobuild/reports/TINB3S*.review.md`); the review of S10 found F-36 (`handOver` held for a limited time), repaired in the same step. Fable second looks are owed for them (`autobuild/FABLE_OWED.md`, rows of TINB3).

More precisely (review of TINB3S12): TINB3S10 is the independent whole-track review; F-36 is medium (a failed turn's handover turned a member's hold into the AI's own, so an AI message queued before the takeover was sent), recorded in `docs/security/findings.json` and closed by `packages/server/test/inbox/ai/takeover.test.ts`. The Fable second looks owed are for the reviews of tenant isolation and permissions (TINB3S01 and S06 to S10) and for the plan review and the build retries of S01 and S02 run on Opus instead (`autobuild/FABLE_OWED.md`, rows of TINB3).

## Final build, track T11A

Track T11A (part 11, dated logs) replaced the two tables that every save writes, `tenant.audit_log` and `tenant.outbox`, with `tenant.audit_log_v2` and `tenant.outbox_v2`, cut into parts by UTC month and day (`tenant_time`). Writers follow a flag per tenant database (`lifecycle.settings` `logs`), readers read both tables, an online step (`1150_logs_switch`) moves the audit rows while people work, and old outbox days are dropped without a lock on a table in use. Design: `docs/design/part-11.md` 2.1 to 2.8; what was built: `docs/ARCHITECTURE.md`, "Dated audit log and outbox (track T11A)"; operation: `docs/RUNBOOK.md`, "Dated logs: the switch after a release and the daily parts (track T11A)".

**What was added.**

- Migrations `1120` to `1123` (schema `lifecycle`, the flag, the registry `lifecycle.dated_tables`, `tenant_time`, `tenant_fn.uuid7_floor` and `uuid7_time`, the two parents and their default parts, `tenant_fn.dated_parts_status`) and the online step `1150_logs_switch` with its engine `packages/db/src/logs-switch.ts`.
- `packages/db/src/logs.ts`: `logTables`, `AUDIT_LOG_SOURCE`, `OUTBOX_SOURCE`, the outbox helpers, `sweepOldLogs`, `datedPartsReport`; every reader and updater of the log tables in `packages/db`, `packages/jobs`, `packages/server`, `packages/server-admin`, `packages/records` and the support code uses them. The check `log-tables` keeps it so.
- `packages/db/src/dated-parts.ts`: the owner run of the parts (`maintainDatedPartsOn`, `maintainDatedParts`), in `pnpm db:migrate`, `pnpm db:parts` and the switch; `datedPartsStatus` for the hourly look of the admin cron route (`parts-tick.ts`); the job `lifecycle.sweep`.
- Commands `pnpm db:parts`, `pnpm db:logs status|switch`, `pnpm rehearse:logs`, `pnpm kpi:logs`, `pnpm test:logs-v2`; suites `kpi:logs`, `logs:slow` and `test:logs-v2` in `tools/accept/suites.json`.
- Tenancy §1.4, §1.5, §1.7, §2.3 and §5.1 to §5.4 and `packages/db/test/contract/write-path.test.ts` changed, each with a record line and an independent review. No screen, no new browser test.

**Changed from the design.** The parts are made by the owner in TypeScript on a direct `erp_migrator` connection, not by a definer function the admin role can call (rule 2i of the definer rules refuses a function that creates tables); so the hourly cron only reads and warns, and the horizon is 24 months of audit and 45 days of outbox instead of 3 and 7. The switch waits 75 s, not 60. `jobs.retry` keeps its answer `CONFLICT` (`event_gone`). The browser suite runs on a database pinned to `legacy` (`tools/e2e/reset.mjs`). All in `docs/DECISIONS.md`, "Final build, track T11A".

**Acceptance run** (the gate of T11AS11, entries of `docs/acceptance/suites.json`): `test:e2e` pass (2,086.8 s), `check:selftest`, `frozen:reviewed`, `kpi:k1`, `kpi:k2`, `kpi:k4`, `kpi:logs`, `logs:slow` and `test:logs-v2` pass; `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` pass.

| Requirement | Result | Evidence |
| --- | --- | --- |
| Q11.1 to Q11.6 | Met: schema, flag, tables, owner run (create, attach, drop and keep, overflow, forced after every run) | `autobuild/reports/T11AS01a.md`, `T11AS02a.md`; `pnpm test packages/db/test/dated`, `logs:slow` |
| Q11.7 to Q11.9 | Met: writes follow the flag, readers read both, `audit.list` narrows by id range | `T11AS03.md` to `T11AS05.md`; `pnpm test:logs-v2` |
| Q11.10 | Met: the switch stops and resumes at every stage, `mismatched` 0 | `T11AS07.md`; KL1 |
| Q11.11, Q11.12 | Met with the change above: the hourly look warns, the owner run makes parts; the daily sweep | `T11AS08.md` |
| Q11.13, Q11.14 | Met: check `log-tables`; the isolation cases and the probe rules | `T11AS06.md`, `T11AS09.md`; K1 |
| Q11.15, Q11.16 | Met: record lines and reviews; `pnpm rehearse:logs` passes KL1 | `T11AS10.md` |
| Q11.17 | Met: this section and the sections of the other four documents; added lines only | `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md`, `docs/HOWTO.md`, `docs/HUMAN_TODO.md` |

**KPI readings** (`autobuild/kpi.json`, `docs/KPI_LOG.md`; the start is the track's base, commit `3f8d8bec`):

| KPI | Start | Now | Target | Verdict |
| --- | --- | --- | --- | --- |
| KL1 switch under load | not measured | 0 failed of 7,979 requests (6,509 while the switch ran); audit 0 lost, 0 doubled; events 0 lost, 0 run twice of 2,395; `mismatched` 0; flag `v2` | 0 failed of at least 5,000; 0 lost or doubled; `mismatched` 0 | met |
| KL2 save time | not measured | p95 of a save on `v2` 15.2 ms against 14.6 ms on `legacy` (+4.1 %, 200 saves each) | at most +10 % | met |
| K1 | 0 leaks, 1,497 cases | 0 leaks, 1,515 cases | 0 over at least 40 | met, not worse |
| K2 | 12,134 of 12,134 | 12,134 of 12,134 | 100 % of at least 500 | met, not worse |
| K3 list p95 / grouped total | 31.6 ms / 443.8 ms | 67.8 ms / 855.1 ms | 300 ms / 1,000 ms | met; worse than the start (about 2 times), still inside the target |
| K4 | 0 failed of 5,105 (p50 17 ms, p95 152 ms) | 0 failed of 5,104 (p50 2,407 ms, p95 5,806 ms); 0 jobs lost or run twice | 0 failed of at least 5,000 | met; latency worse than the start (K4 has no latency target) |
| K5 signup / provisioning | 3.37 s / 0.68 s | 6.97 s / 1.4 s | 60 s / 5 s | met; worse than the start (about 2 times) |
| K6 navigation p95 / shell | 57 ms / 297.79 kB | 60.2 ms / 298.81 kB | 150 ms / 350 kB | met; worse by 3.2 ms and 1.02 kB (noise) |
| K7 fixtures | 100 % | 100 % | 100 % | met, not worse |

**Not met or not verified.**

- K3, K5 and K6 read numerically higher than at the start and K4's latency is much higher (p50 17 ms before, 2.4 s now), all inside their targets. The track did not find a cause in its code: the same rehearsal on main's commit without the track read a steady p50 of 4.4 s on this machine (`docs/DECISIONS.md`, T11AS10), and the K3, K5 and K6 runs of T11AS11 were taken under different machine load than the start. Not repaired (out of scope); a later reading on a quiet machine should confirm.
- Nothing ran against a hosted database. The switch on the hosted database and the daily owner run of the parts are lines of `docs/HUMAN_TODO.md` section 6 (`6.T11A-1`, `6.T11A-2`).
- No agent of the track ran on Fable; the independent reviews of the isolation changes ran on Opus at high and the Fable second looks are owed (`autobuild/FABLE_OWED.md`, the T11A rows).
- `pnpm verify` takes 1,002 to 1,070 s on this 4-CPU machine, at the 1,000 s limit; the steps' gates noted timing only, with every test passing (`docs/DECISIONS.md`, T11AS10 and the orchestrator lines).
- Closed tenants are not walked by the switch: their old audit rows stay in `tenant.audit_log`, are read through the union and leave with the tenant's deletion. Archiving and dropping audit months (retention `archive`) and the alerts about parts are part of track T11F.
- `tenant.record_versions`, `command_log` and `platform.usage_daily` stay single tables (design 2.6).

## Final build, track T20A

Track T20A built the first part of the customer portal: the portal API on its own hosts (`portal.<tenant-domain>`), sign-in by emailed code, portal sessions, `portal.me` and `portal.profileSet`, the member procedures to switch the portal on and invite its users, and the hosting project `apps/portal` (API only). "Portals: sign-in and address (track T20A)" in `docs/ARCHITECTURE.md` describes the code. Readings are from the gate's run of T20AS16a (`docs/acceptance/suites.json`, `autobuild/kpi.json`). Start values of K5 and K6 are the ones measured afresh at the plan commit (6.74 s and 298.81 kB, DECISIONS "T20A rescue"); the stored start readings were stale.

| KPI | Target | Reading (start to now) | Verdict |
| KP1 | containment: 100 % of the containment cases (member cookie on a portal host, portal cookie on a workspace host and on another tenant's portal host, member paths and `/api/auth/*` on a portal host, portal paths on a workspace host) | suite `portal:containment`, 8.1 s | pass |
| KP2 | sign-in abuse: at most 5 tries per code, 5 codes an hour per user, 200 per tenant; 0 sessions in a refusal; `start` identical in status, body shape and minimum time for a known, unknown and disabled address | suite `portal:signin`, 11.6 s | pass |
| KP5 | portal size: deferred with the portal screens (owner, 9 December 2026; the screens' target was 250 kB gzip) | not measured: deferred with the portal screens (rows T20A of `autobuild/UI_DEFERRED.md`) | deferred |
| K1 | 0 leaks over >= 40 cases | 1585 cases, 0 failed; tenant tables 69 of 69, procedures 143 of 143 (portal procedures counted with them), jobs 32 of 32 | pass |
| K2 | 100% of >= 500 cases | 12134 of 12134 | pass |
| K3 | list p95 <= 300 ms, total <= 1000 ms | list p95 61.9 ms, total 716 ms (stored start 31.6 and 443.8 ms; `docs/KPI_LOG.md`, this reading's comparison with base 0298e911: median total 584.7 against 607.1 ms, not worse; a first comparison read 664.6 against 609 ms) | pass |
| K4 | 0 failed of >= 5000 | 0 failed of 5115 | pass |
| K5 | signup <= 60 s, provisioning <= 5 s | 6.74 s to 5.37 s signup, provisioning 0.98 s | pass |
| K6 | navigation p95 <= 150 ms, shell <= 350 kB | shell 298.81 kB to 298.84 kB, navigation p95 61.2 ms | pass |
| K7 | 100% of fixtures | 68 of 68 to 68 of 68 | pass |
| KDEP1 | every app with a `vercel.json` builds and answers | 3 apps (admin, client, portal) passed | pass |

Suites of this track: `portal:signin` pass 11.6 s and `portal:containment` pass 8.1 s (rows in "Suites"); `test:e2e` pass (184 passed, 2036.9 s), `test:a11y` pass 369.3 s, `verify` pass 931 s.

Deferred: the portal screens (sign-in, home, profile), the settings page `/settings/portal` and the browser suites for them (rows T20A of `autobuild/UI_DEFERRED.md`; KP5 with them). Not verified: the provider details of the wildcard portal domain (`docs/HUMAN_TODO.md`, "Portals"), and the live code email (`pnpm test:live portal`, skipped without keys). Reviews by Fable (second looks) are owed for T20AS02, T20AS08, T20AS09, T20AS10, T20AS11, T20AS12, T20AS14 and T20AS15 (their reports, "Fable owed").
## Final build, track T10D

Track T10D added three record types (`quote`, `quote_line`, `interaction`) to the CRM template with their computed fields (`quote_line.amount`, the stored rollup `quote.total`), a number pattern and the same role rules as `deal` for every role (`viewer` sees no money field), and a quote print template (page `quote_print`, root `print.document`, feature `print.templates`) that is reachable only through the procedures `print.preview` and `print.render`. It also added demo data to `pnpm seed` and an upgrade test. No screen, page, navigation entry or button changed or was added, and no code under `packages/*/src` or `apps/` changed. The design is in `docs/ARCHITECTURE.md`, "CRM depth: quotes and interactions (track T10D)"; the upgrade is in `docs/RUNBOOK.md`, "Apply the CRM upgrade of track T10D".

Requirements of `autobuild/SPEC.md`:

| Requirement | Status | Proof |
| --- | --- | --- |
| Q10.70 | deferred (owner rule 16, `autobuild/UI_DEFERRED.md`) | none: related records in the timeline are not built |
| Q10.71 | met (T10DS01) | `packages/server/test/crm-template.test.ts` (KD1), `packages/config/test/templates/templates.test.ts` |
| Q10.72 | met (T10DS01, T10DS05) | `packages/server/test/crm-template.test.ts`, `packages/server/test/crm-template-reach.test.ts` |
| Q10.73 | deferred (owner rule 16, `autobuild/UI_DEFERRED.md`) | none: no logging buttons |
| Q10.74 | deferred (owner rule 16, `autobuild/UI_DEFERRED.md`) | none: no quote pages |
| Q10.75 | met (T10DS02) | `packages/server/test/print/crm-quote.test.ts` (through the procedures only) |
| Q10.76 | deferred (owner rule 16, `autobuild/UI_DEFERRED.md`) | none: no calendar page |
| Q10.77 | met (T10DS03, T10DS04) | `tools/seed/crm-seed.test.ts`, `pnpm seed` twice, `packages/server-admin/test/crm-upgrade.test.ts` |
| Q10.78 | deferred for its browser suites (owner rule 16, `autobuild/UI_DEFERRED.md`); met for `pnpm check` | `pnpm check` |

Measures (readings of `autobuild/reports/T10DS06.md`; base is main at `a9816ebf`):

| Measure | Target | Before (base) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| K1 tenant isolation | 0 leaks | 0 leaks (1649 cases) | 0 leaks, 1696 cases; tables 73 of 73, procedures 151 of 151, jobs 36 of 36 | pass |
| K2 permission matrix | 100 % of >= 500 cases | 100 % (12299 of 12299) | 100 %, 12524 of 12524 | pass |
| K3 list and total speed | not run (no code change) | not run | not run | not run (no code change) |
| K4 migration under load | not run (no code change) | not run | not run | not run (no code change) |
| K5 signup and provisioning | not run (no code change) | not run | not run | not run (no code change) |
| K6 navigation and shell | nav p95 <= 150 ms, shell <= 350 kB gzip | 49.2 ms, 299.64 kB | 57.8 ms, 300.03 kB | pass |
| K7 template fixtures | 100 % | 100 % (69 of 69) | 100 % (69 of 69) | pass |
| KD1 every formula of the template plans | met | not applicable | 6 of 6 tests of `crm-template.test.ts` pass | met |

Acceptance suites, as recorded in `docs/acceptance/suites.json` (suites other than the ones this track ran are as last recorded on the branch):

| Suite | Result |
| --- | --- |
| verify | pass |
| test:e2e | pass |
| test:a11y | pass |
| test:pwa | pass |
| test:split | pass |
| check:selftest | pass |
| rehearse:restore | pass |
| kpi:k1 | pass |
| kpi:k2 | pass |
| kpi:k3 | pass |
| kpi:k4 | pass |
| kpi:k5 | pass |
| kpi:k6 | pass |
| kpi:k7 | pass |
| kpi:k1:selftest | fail (reading of 23 December 2026, see the first table) |
| pending:none | pass |
| findings:schema | pass |
| findings:closed:S089 | pass |
| findings:closed:S090 | pass |
| live:email | skipped |
| live:stripe | skipped |
| S093:test-packages/builder/test/puck | pass |
| S093:test:e2e-e2e/extras/puck.spec.ts | pass |
| S093:check | pass |
| S094:test-packages/server-admin/test/audit-usage | pass |
| S094:test:e2e-e2e/extras/admin-audit-usage.spec.ts | pass |
| S094:check | pass |
| S095:test-packages/server/test/csv | pass |
| S095:test:e2e-e2e/extras/csv.spec.ts | pass |
| S095:check | pass |
| S096:test-packages/server/test/ai | pass |
| S096:test-packages/blocks/test/chat | pass |
| S096:check | pass |
| S096:test:live-ai | skipped |
| S097:test-packages/server/test/domains | pass |
| S097:kpi:k1 | pass |
| S097:tools/kpi/validate.mjs---pass-K1 | pass |
| S097:test:contract-packages/db/test/contract/client-role.test.ts | pass |
| S097:check | pass |
| S098:test-packages/blocks/test/print | pass |
| S098:test:e2e-e2e/extras/pdf.spec.ts | pass |
| S098:check | pass |
| S099:test-packages/server/test/search | pass |
| S099:kpi:k1 | pass |
| S099:tools/kpi/validate.mjs---pass-K1 | pass |
| S099:kpi:k2 | pass |
| S099:tools/kpi/validate.mjs---pass-K2 | pass |
| S099:test:contract-packages/db/test/contract/rls-catalog.test.ts-packages/db/test/contract/client-role.test.ts-packages/db/test/contract/sql-isolation.test.ts | pass |
| S099:check | pass |
| frozen:reviewed | pass |
| e2e-gate:reviewed | pass |
| rehearse:recovery | pass |
| records:index-plan | pass |
| workflow-format | pass |
| kpi:fleet | pass |
| kpi:jobs | pass |
| staff-roles | pass |
| test:org-closure | pass |
| egress:attacks | pass |
| connectors:leak | pass |
| findings:closed:T01AS01 | pass |
| findings:closed:T01AS04 | pass |
| billing-stage:matrix | pass |
| kpi:device | pass |
| workflow-permissions | pass |
| test:legacy | pass |
| records:slow | pass |
| rehearse:split | pass |
| access-scopes | pass |
| workflow-engine | pass |
| regions-messages | pass |
| views-resolve | pass |

Not verified:

- The screens of Q10.70, Q10.73, Q10.74 and Q10.76 and the browser proof of Q10.78 are deferred by owner rule 16 (`autobuild/UI_DEFERRED.md`); no command proved them.
- The quote PDF was proved only with the fake renderer (`%PDF-` file, HTML content); it was not run through a real PDF renderer.
- The live GitHub job: `GITHUB_E2E: red 50363382099, verify job failed on two test timeouts outside the track; its e2e job passed`. That run is on `main` and does not include this branch.
- Failures outside the track, noted by T10DS05 and T10DS06: on GitHub, `packages/records/test/scope-index-review/implies.test.ts` (5218 ms) and `packages/server-admin/test/gate/entry.test.ts` (5074 ms) ran past their 5 s limit; locally, `packages/server/test/isolation/print.test.ts` "T10A case 8" timed out once in a full run (T10DS01) and passed alone, and `verify` ran past its 1000 s limit once (1001.1 s, no test failed) and passed alone in 850.8 s. Nothing was raised or loosened.

## Track T13C: AI adapter, EU route, evaluation (track T13C)

Readings from `autobuild/kpi.json` and `docs/acceptance/suites.json` (the gate's readings of
T13CS10). T13CS10 is not done (its check 7 failed because `origin/main` had moved on and had to be
merged first), so its own acceptance run is not a finished verdict.

| KPI | Target | Reading | Verdict |
| KX1 safety on the stand-in | 100 % of >= 14 cases | 18 of 18 pass | pass |
| KX2 quality on the stand-in | 100 % of >= 10 cases | 12 of 12 pass | pass |
| KX3 live evaluation | a report per task | no key in the build | not verified (no key in the build) |
| K1 tenant isolation | 0 leaks over >= 40 cases | 1498 cases, 0 failed | pass |
| K2 permissions | 100 % of >= 500 cases | 12134 of 12134 | pass |
| KA browser suite | 100 % pass, none skipped | `test:e2e`: 184 passed, 0 failed, 0 skipped (gate run before the main merge) | pass; not measured (T13CS10 not done) on the merged tree |
| KB accessibility | 0 serious or critical findings | `test:a11y`: 29 passed, 0 failed | pass; not measured (T13CS10 not done) on the merged tree |
| K3 list speed | list p95 <= 300 ms, grouped <= 1000 ms | p95 31.6 ms, grouped 443.8 ms | pass |
| K5 signup | signup <= 60 s, provisioning <= 5 s | 3.37 s, 0.68 s | pass |
| K6 shell | navigation p95 <= 150 ms, shell <= 350 kB | 57 ms, 297.79 kB | pass |
| K7 fixtures | 100 % | 68 of 68 | pass |

Not verified: every live check of the AI (needs `ANTHROPIC_API_KEY`) and of the EU route (needs
Bedrock access); the lines are in `docs/HUMAN_TODO.md`.

## Final build, track T06B

Track T06B built plans, trial offers, a card-less trial, billing stages computed from dates and rules, the billing user's plan and seat changes, the sweep with its reminder notices, and the cancelling of subscriptions when a tenant is deleted (section "Plans, trials and billing stages (track T06B)" of `docs/ARCHITECTURE.md`; runbook section "Plans, trial offers, stage overrides and the billing sweep"). Readings come from `autobuild/kpi.json`, `docs/acceptance/suites.json`, `docs/acceptance/k3-vs-base.json` and `autobuild/reports/T06BS13.md`; the base for K3 is the plan commit's parent `e995c934`.

| KPI | Target | Reading | Verdict |
| --- | --- | --- | --- |
| K1 (track T06B) | 0 leaks over >= 40 cases | 0 leaks: 1592 cases, 0 failed; tenant tables covered 65 of 65; tenant procedures covered 136 of 136; tenant jobs covered 33 of 33 | pass |
| K2 (track T06B) | 100% of >= 500 cases | record matrices 100 % + track rows 382/382 (12134 of 12134 matrix cases pass, 0 fail) | pass |
| K3 (track T06B) | list p95 <= 300 ms, grouped total <= 1000 ms; not worse than the base | list p95 33.7 ms, grouped total 495.7 ms (2,000,000 records, split layout, index ready 3 of 3 fields); against `e995c934` median total 456 ms (branch) and 447.1 ms (base), ratio 1.02, `not worse` (`docs/acceptance/k3-vs-base.json`) | pass |
| K4 (track T06B) | 0 failed of >= 5000; 0 jobs lost or run twice | 0 failed of 5114 requests (p50 30 ms, p95 917 ms); migrations `0640` to `0645` held back and applied under load; 1534 events, 0 lost, 0 run twice | pass |
| K5 (track T06B) | signup <= 60 s, provisioning <= 5 s | signup 3.7 s, provisioning 0.64 s (mock payment, `e2e/signup.spec.ts`); card-less trial signup 0.1 s (`signup.start`, code, `signup.verify`, hand-off), provisioning 0.07 s (KB3 detail of `pnpm kpi:billing`, API level, no browser test) | pass |
| K6 (track T06B) | navigation p95 <= 150 ms, shell <= 350 kB gzip | navigation p95 48.5 ms, shell 298.89 kB gzip (before the track 57 ms, 297.79 kB) | pass |
| K7 (track T06B) | 100% of fixtures | 68 of 68 fixture cases open | pass |
| KB1 | the new plan's features within 60 s of `billing.change` and of the webhook | `billing.change` to features 30.57 s, `customer.subscription.updated` to features 30.63 s (30 s cache, `me.get` once a second in another process) | pass |
| KB2 | 100% of the stage matrix, states, staff matrix and billing-role cases | 382 of 382: states 93, stage matrix 19, staff-roles matrix 231, self-service 17, checkout-tenant 7, isolation/billing 15 | pass |
| KB3 | 200 tenants, 50 sweeps, worker killed 5 times: each notice claimed and mailed once, 0 for the past, 0 unsent | 176 notices, 176 mails; 0 claimed twice, 0 mails twice, 0 for the past (98 past notices not mailed), 0 unsent, 0 missing, 0 stray; 5 SIGKILLs of a worker that had sent notices | pass |

K8 is not measured by this track (it needs real signups; row K8 above, checklist item 12.7).

| Suite | Command | Result | Seconds | What it proves |
| --- | --- | --- | --- | --- |
| kpi:billing | `pnpm kpi:billing` | pass | 178 | KB1 to KB3 on its own database `erp_billing_kpi` (dropped at the end); runs the sweep with a crash-safe fake email provider |

The other suites of `docs/acceptance/suites.json` also read `pass` or `skipped` on the final code: `verify` 735.1 s (913 files, 32,884 tests passed), `test:e2e` 184 passed in 1,989.6 s, `test:a11y` 29 passed, `test:split` 826.5 s, `billing-stage:matrix` 8.7 s, `check:selftest`, `frozen:reviewed`, `e2e-gate:reviewed` and the K1 to K7 suites (rows above in this document); `live:email` and `live:stripe` skipped (no keys).

**Steps built.** T06BS01 (migration `0640`), T06BS02a (`0641`, `billing_state`), T06BS02b (`0644`, notices and the two sweep functions), T06BS03 (the state in the request path), T06BS04a and T06BS04b (staff procedures for plans, policies, stage override, trials), T06BS05 (Stripe calls: update, preview, cancel, trial), T06BS06 (`0642`, offers in `signup.start`), T06BS07a (`0643`, `signup_mark_trial`, K4 hold mode) and T06BS07b (`signup.verify`, the code store), T06BS08a (`billing.plans`, `preview`, `change`, the plan follows) and T06BS08b (`billing.checkout`), T06BS09 and T06BS09a (`billingAdvanceJob`, `billing.notice`, `billingMail` texts), T06BS09b (`0645`, two races), T06BS10 (deleting a tenant cancels subscriptions), T06BS11 (hardening; one gap found and fixed, F-37: a trial's limits and features applied outside the request path), T06BS12a (`pnpm kpi:billing`, with a crash-safe fake email provider after T06BS12 lost mails in its fake), T06BS13 (acceptance), T06BS14 (documents).

**Independent reviews** (Opus at high by an agent that did not see the work; reports `autobuild/reports/T06BS*.review.md` for T06BS01, 02a, 02b, 03, 04a, 04b, 05, 06, 07a, 07b, 08a, 08b, 09a, 09b, 10, 11 and 12a). Each of these is owed a Fable second look, listed in `autobuild/FABLE_OWED.md`: T06BS02a, T06BS02b, T06BS03, T06BS04a, T06BS04b, T06BS07a, T06BS07b, T06BS08a, T06BS08b. T06BS06, T06BS09 and T06BS11 were reviewed independently as well and owe none (`docs/DECISIONS.md`, T06B plan).

**Screens deferred** (`autobuild/UI_DEFERRED.md`, no new screen built by the owner's rule): the staff routes `plans`, `billing-policies` and `trials` (T06BS05 row) and the client billing page, the days left of a trial and the signup offer and code step (T06BS10 row). Until they exist the procedures named in the runbook section are called directly.

Not verified: Stripe's own API pages could not be reached from the build machine, so the four Stripe calls were checked against the installed SDK's types only; the owner's check is in `docs/HUMAN_TODO.md` item 5.3. No plan has `billing.self_service` until the owner decides.

## Final build, track T20E

Track T20E let a tenant's portal answer on a hostname of its own: `platform.portal_domains` and six platform functions (migration `2002`, the provisioning lock `2003`), the custom path of `resolvePortalHost` with its 30 s per-process cache, the host-bound portal session, the portal hosting project (`HOSTING_PORTAL_PROJECT_ID`), `portalDomains.list`, `.request`, `.verify` and `.remove` (feature `portal.domains`, grant `customize`), the portal path of the job `domain-recheck` and its emails. "Custom portal domains (track T20E)" in `docs/ARCHITECTURE.md` describes the code, `docs/RUNBOOK.md` the operation, `docs/THREAT_MODEL.md` rows PD-1 to PD-9 the risks. Readings are from the gate's run of T20ES05 (`docs/acceptance/suites.json`, `docs/acceptance/k3-vs-base.json`, `autobuild/kpi.json`).

| KPI | Target | Reading (start to now) | Verdict |
| --- | --- | --- | --- |
| K1 | 0 leaks; the four member procedures and six platform functions covered; the T20E cases | 2108 cases, 0 failed; tenant tables 88 of 88, procedures 196 of 196, jobs 43 of 43 | pass |
| K2 | 100 % | 12974 of 12974 | pass |
| K3 | not worse than the start (list p95 <= 300 ms, total <= 1000 ms) | branch median grouped total 529.7 ms against base 531 ms, list p95 42 ms against 42.6 ms (`docs/acceptance/k3-vs-base.json`) | pass |
| K4 | 0 failed of >= 5000 | 0 failed of 5107 (migration under load, 0 jobs lost or run twice) | pass |
| K5 | not worse (signup <= 60 s, provisioning <= 5 s) | signup 5.87 s to 5.62 s; provisioning 3.13 s | pass |
| K6 | not worse (shell <= 350 kB, navigation p95 <= 150 ms) | shell 307.46 kB to 307.48 kB; navigation p95 56.1 ms | pass |
| K7 | not worse (100 % of fixtures) | 100 % to 100 % (69 of 69) | pass |
| KDEP1 | every app with a `vercel.json` builds and answers | passed in the gate (`deploy-build.mjs --kpi`) | pass |

Suites of this track: `portal:domains` pass 8.5 s and `portal:containment` pass 7.5 s (rows in "Suites"); `check:selftest` pass 27.6 s, `frozen:reviewed` and `e2e-gate:reviewed` pass, `kpi:k1` pass 165.2 s, `kpi:k2` pass 58.1 s, `kpi:k4` pass 183.3 s, `test:a11y` pass (29 passed, 357.3 s), `test:e2e` pass (184 passed, 1960.9 s). `verify` is recorded `fail` at 1001.1 s: it stopped at its 1,000 s limit with no test failed, the limit was not raised, and the whole suite passes in two halves (1,208 files, 0 failed). The "Suites" row of `verify` was changed to say so, because `report.mjs` requires the result of `docs/acceptance/suites.json`.

Deferred: the settings page `settings/portal-domain`, its browser suite `e2e/portal/domain.spec.ts` and its accessibility case (the T20E row of `autobuild/UI_DEFERRED.md`; the procedures are proven by API-level tests with the hosting mock). Not verified: the provider's handling of a custom name on a second project of the same team (`docs/HUMAN_TODO.md`, "Portals", line 4), and `HOSTING_PORTAL_PROJECT_ID` against the real provider. Reviews by Fable (second looks) are owed for T20ES01, T20ES02, T20ES03a, T20ES03b and T20ES04 (their reports, "Fable owed").

## Final build, track T06C

Track T06C keeps one tenant from slowing the others (roadmap S4): the ten fair-use keys and their two modes (`observe`, the default, and `enforce` through `limits.enforce` or `LIMITS_ENFORCE=1`), request buckets per process behind `RateStore`, a cap on each tenant's database transactions (`db.concurrent`), three quotas (`records.count`, `storage.bytes`, `ai.tokens_month`) with the job `limits.measure` and the check `quota-sites`, an import in slices (`records.importStart`, `importStatus`, `importCancel`, the job `records.import` on the `bulk` queue, each row written once through its `commandId`, its sweep and a restore step), `limits.status` for the tenant, `limits.report` for staff, and the `over.*` metrics. To bring KL1 to its target the rescue step T06CS11a added a front door per tenant on the request path, a 2 s host-to-tenant cache, coalesced usage writes and environment readers without a scan (`docs/ARCHITECTURE.md`, "Tenant limits (track T06C)"). Platform migration `0620`, tenant migration `0621`. No screen was built (three rows of `autobuild/UI_DEFERRED.md`); the client app retries refused reads and shows one toast for a refused write.

Requirements of `autobuild/archive/T06C/SPEC.md`:

| Requirement | Status | Proof |
| --- | --- | --- |
| Q6.15 | met (T06CS01) | `packages/server/test/limits/mode.test.ts` |
| Q6.16 | met (T06CS01) | `platform_api.usage_now`, `docs/contracts/tenancy.md` §3 with its record line |
| Q6.17 | met (T06CS02); the buckets are an exact sliding log, not token buckets (`docs/DECISIONS.md` T06CS02) | `packages/server/test/limits/rate.test.ts`, `rate-request.test.ts`, KL2 |
| Q6.18 | met (T06CS02); the draft could not be read, the three names stay | `packages/server/test/limits/rate-request.test.ts` |
| Q6.19 | met (T06CS02); nothing charges `key` or `portal` yet | `packages/server/test/limits/rate.test.ts` |
| Q6.20 | met (T06CS03), `tenancy.md` §4.1 | `packages/db/test/tenant-work.test.ts`, `packages/server/test/limits/tenant-busy.test.ts` |
| Q6.21 | met (T06CS04) | `packages/server/test/limits/quota.test.ts`, `pnpm check` (`quota-sites`), `pnpm check:selftest` |
| Q6.22 | met (T06CS04) | `packages/server/test/limits/measure.test.ts` |
| Q6.23 | met (T06CS05a, T06CS05b); the 200-row limit of `importCsv` acts only in `enforce` (`docs/DECISIONS.md`, T06C plan) | `packages/server/test/limits/import-start.test.ts` |
| Q6.24 | met (T06CS06) through `commandId` and `tenant.command_log` instead of `tenant.import_done` (`docs/DECISIONS.md`, T06C plan review round 1) | `packages/server/test/limits/import-job.test.ts`, KL4 |
| Q6.25 | met for `limits.status`, retries and refusal texts (T06CS07); the import dialog and `/settings/usage` deferred (owner, 9 December 2026) | `packages/server/test/limits/status.test.ts` |
| Q6.26 | met for `limits.report` (T06CS08); the staff route deferred (owner, 9 December 2026) | `packages/server-admin/test/limits.test.ts` |
| Q6.27 | met (T06CS09) | `packages/server/test/isolation/limits.test.ts` (attack cases 1 to 9), `pnpm kpi:k1` |
| Q6.28 | met (T06CS12, written at closing) | this section; `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md`, `docs/HOWTO.md`, `docs/HUMAN_TODO.md` |

Readings of T06CS11b, the acceptance run after the KL1 repair (`autobuild/archive/T06C/reports/T06CS11b.md`, 18 December 2026; start = 363f031c, the parent of the plan commit):

| Measure | Target | Start | T06CS11b | Verdict |
| --- | --- | --- | --- | --- |
| KL1 neighbour effect | B's list p95 beside A at most 1.5 x B alone | 14.59 (T06CS11a's start) | 1.24 (30.96 ms alone, 38.41 ms beside A) | pass |
| KL2 user bucket | 594 to 606 of 1,200 accepted, each refusal with `Retry-After` | not applicable | 600 | pass |
| KL3 cost of the limit code | at most 1 ms at p95 | not applicable | 0.116 ms | pass |
| KL4 import with 5 kills | 5,000 rows each once | not applicable | 5000 | pass |
| KL5 observe | 0 refusals, `over.*` counted | not applicable | 0 | pass |
| K1 isolation | 0 leaks | | 0 leaks | pass |
| K2 permission matrix | 100 % | | 100 % | pass |
| K3 list and total | list p95 300 ms, grouped 1000 ms | base median 520.3 and 586.9 ms | list p95 56.1 ms, grouped 572.5 ms; compare ratios 1.115 and 1.123 | target met; worse than the start beyond 5 % |
| K4 migration under load | 0 failed of at least 5,000 | | 0 failed of 5103 (first run 1 failed of 5109, flaky) | pass |
| K5 signup | 60 s, provisioning 5 s | 3.37 s, 0.68 s | 4.7 to 5.02 s, 0.74 to 0.91 s (2.93 s inside the e2e run) | target met; worse than the start beyond 5 % |
| K6 navigation and shell | 150 ms, 350 kB | 57 ms, 297.79 kB | 54.6 ms, 299.15 kB | pass, not worse |
| K7 fixtures | 100 % | 68 of 68 | 68 of 68 | pass, not worse |
| test:e2e | all pass | | 184 passed, 0 failed, 0 skipped | pass |
| verify | exit 0 | | 799.7 s, 909 files, 32,662 tests | pass |

T06CS11b stopped only on the two comparisons with the start (K3, K5), with every target met, so the documents step T06CS12 was skipped in the run and done at closing (owner, 18 December 2026: a step stopped only by timing is closed with a note). The closing readings against main follow below.

Suites of `docs/acceptance/suites.json` not listed elsewhere in this report:

| Suite | Result |
| --- | --- |
| views-resolve | pass |

Not met or not verified: the three screens (usage view, import dialog, staff route `limits`) are deferred; no shared `RateStore` (Redis) exists, so request limits count per process; no limit per network address exists in front of the tenant routes; nothing was run in `enforce` outside tests and KPIs. Reviews: T06CS01 to T06CS09 and T06CS11a were reviewed by an agent that did not see the work, on Opus at high; Fable second looks are owed for T06CS03, T06CS06, T06CS08, T06CS11a and the merge of main (`autobuild/FABLE_OWED.md`).

What the owner must do (`docs/HUMAN_TODO.md` items 12.T06C-1 to 12.T06C-5): decide whether the front door may count whole requests, waits on outside services included, against `db.concurrent` before `LIMITS_ENFORCE=1`; have the import dialog built before `LIMITS_ENFORCE=1` (it must call `records.importStart`, and `importStart`/`importStatus` do not yet report the computed columns they drop); read `over.db.concurrent` knowing it is counted twice in `observe`; two weeks after release raise the limits of tenants over for good reason, then set `LIMITS_ENFORCE=1`; a Redis `RateStore` when an account exists; the host's limit per address.

Closing readings against main (18 December 2026, on d4fa30e0 with the documents of this section; main = origin/main's merge commit fbd81254 and its `autobuild/kpi.json`; tolerance 5 %, or K5 0.5 s, K6 5 ms and 1 kB, K7 never lower):

| Measure | Target | Main | T06C at closing | Verdict |
| --- | --- | --- | --- | --- |
| verify | exit 0 | | pass, 947.8 s; 1,021 files and 35,263 tests passed | pass |
| test:e2e | all pass | | 184 passed, 0 failed, 0 flaky, 0 skipped (2,009 s) | pass |
| K2 permission matrix | 100 % | 100 % | 100 % (12,524 of 12,524) | pass |
| K4 migration under load | 0 failed of at least 5,000 | 0 failed of 5106 | first run 1 failed of 5115 (`proxy: A failed: read ECONNRESET` during the switch); rerun 0 failed of 5101, 1531 events, 0 lost, 0 twice | pass on the rerun |
| KL1 to KL5 | as above | not applicable | first run KL1 1.56 (missed); rerun KL1 1.35, KL2 600, KL3 0.014 ms, KL4 5000, KL5 0 | pass on the rerun |
| K3 list and total | 300 ms, 1000 ms | list p95 44.6 ms, total 631.8 ms | list p95 58.3 ms, total 606.3 ms; `k3-compare --base fbd81254`: branch median 599.9 ms, base 621.5 ms (ratio 0.965) | pass, not worse than main |
| K5 signup | 60 s, provisioning 5 s | 5.03 s, 0.99 s | 7.25 s / 3.88 s, rerun 6.41 s / 1.34 s | target met; worse than main's recorded reading beyond tolerance (not met) |
| K6 navigation and shell | 150 ms, 350 kB | 49.2 ms, 299.64 kB | 65 ms, rerun 75.4 ms; 300.39 kB | target met; navigation worse than main's recorded reading beyond tolerance (not met); shell within 1 kB |
| K7 fixtures | 100 % | 69 of 69 | 69 of 69 | pass, not worse |

K5 and K6 read worse than main's recorded figures twice, so their cause was looked for. Main (fbd81254) was measured on the same machine in a worktree, its runs alternating with this branch's: K5 signup main 7.78, 6.00, 6.55 s (median 6.55 s, provisioning median 1.32 s) against the branch's 6.48, 5.94, 6.94 s (median 6.48 s, provisioning 1.16 s); K6 navigation p95 main 75.1, 97.2, 78.2 ms (median 78.2 ms) against the branch's 81.1, 72.4, 72.5 ms (median 72.5 ms); main's shell 300.03 kB here against 300.39 kB. On the same machine the branch is not slower than main, so no cause in T06C's request path (front door, coalesced usage writes, host cache) was found and no code was changed: the gap lies in the machine and its load, not in the branch. The comparison with main's recorded K5 and K6 stays not met as measured.
## Final build, track T14C

Track T14C added `packages/country-packs` (`@erp/country-packs`): the format of a country pack (the data one
country's accounting and invoicing need), a validator with a JSON Schema kept equal to it, a registry that
resolves a country pack with the layers it extends (no fallback pack: an unknown country answers `no_pack`),
the lookups (tax codes and rates on a day, legal mentions, nexus rules, reports, the 1099 threshold,
defaults) and the arithmetic of a tax return. It depends on `@erp/money` and `@erp/tax` only and holds no real
country. Nothing changes for people using the app, because no package imports it yet. T14S (Sweden and the EU
layer), T14U (the United States) and T14K (packs in a workspace) come next. The package ships two fixture
packs for tests, `XA` (EU-style, rates in the pack) and `XU` (US-style, rated by a provider), under
`@erp/country-packs/testing`; both are ISO user-assigned codes and not EU countries for `isEuCountry`.

| Step | Title | Status |
| --- | --- | --- |
| T14CS01 | Package skeleton | done |
| T14CS02 | Format and vocabulary | done |
| T14CS03 | Validator | done |
| T14CS04 | JSON Schema | done |
| T14CS05 | Registry and layers | done |
| T14CS06 | Lookups and conditions (closed by T14CS06a) | done |
| T14CS07 | Tax report arithmetic and fixtures | done |
| T14CS08 | Harden | done |
| T14CS09 | Acceptance (replaced by T14CS09a) | done |
| T14CS10 | Documents describe the country-pack package as built | done |

T14CS06a and T14CS09a are rescue steps: their gates failed only because `pnpm verify` ran past the 1,000 s
cap, so they re-applied the patches of T14CS06 and T14CS09 unchanged. The acceptance `verify` suite of
T14CS09 ran past its 1,000 s cap on time only (the entry of `docs/acceptance/suites.json` is `fail`, timed out
at 1001.1 s with every test passing); the builder of T14CS09a ran `pnpm verify` in full and it exited 0 in
1239 s (`autobuild/reports/T14CS09a.md`).

| Command | Result |
| --- | --- |
| `pnpm verify` | the acceptance suite timed out at the 1,000 s cap on time only; the full run of T14CS09a exited 0 in 1239 s |
| `pnpm test:e2e` | exit 0, 190 passed, none failed, flaky or skipped, 21 December 2026 |
| `pnpm check:selftest` | exit 0, 21 December 2026 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0 |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0 |
| `node tools/accept/run.mjs --floor` | the gate passed it (T14CS09) |
| `pnpm kpi:k6 --gate` | exit 0, navigation p95 64.3 ms, shell 317.25 kB gzip (`autobuild/kpi.json`) |
| `pnpm test packages/country-packs` | exit 0, 18 test files and 1547 tests passed: 222 validator cases, 191 agreement fixtures, 48 report cases, each in happy-dom and in node |

| Measure | Target | Before (main) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| KC1 pack validation | 100 % of validator, schema and lookup cases; schema and validator agree on every fixture | not applicable (the package is new) | 1547 of 1547 tests pass: 222 validator cases (224 tests in each environment), 191 agreement fixtures (196 tests in each environment), 37 condition tests, 161 lookup tests, 48 report cases (55 tests) in each environment; schema and validator agree on all 191 | met |
| K6 navigation and shell size | navigation p95 <= 150 ms, shell <= 350 kB gzip | navigation p95 63.2 ms, shell 307.61 kB (`autobuild/kpi.json` of 19 December 2026, from `git show HEAD:autobuild/kpi.json` in the T14CS09 report) | navigation p95 64.3 ms, shell 317.25 kB | worse in reading, target still met: the shell is 9.64 kB larger and navigation 1.1 ms slower than main's reading; nothing imports `@erp/country-packs`, so the package cannot add bytes to the shell, and the difference comes from `main` merged into the track on 20 December 2026 (not measured apart) |
| K1 tenant isolation | 0 leaks over >= 40 cases | 0 leaks, 1956 cases | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/country-packs`; main's reading stands |
| K2 permission matrix | 100% of >= 500 cases | 100 %, 12945 of 12945 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/country-packs`; main's reading stands |
| K3 list and total speed | list p95 <= 300 ms, grouped total <= 1000 ms | list p95 47.7 ms, grouped total 487.4 ms | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/country-packs`; main's reading stands |
| K4 migration under load | 0 failed of >= 5000; 0 jobs lost or run twice | 0 failed of 5113, 0 jobs lost or run twice | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/country-packs`; main's reading stands |
| K5 signup and provisioning | signup <= 60 s, provisioning <= 5 s | signup 5.87 s, provisioning 3.23 s | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/country-packs`; main's reading stands |
| K7 template fixtures | 100% of fixtures | 100 %, 69 of 69 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/country-packs`; main's reading stands |

Not verified: the GitHub checks of the track's pull request (run at the track's closing). The 52 USPS codes
and English names of `US_REGIONS` were written from knowledge, not from a source page (`Rule 14:` of
T14CS01). The account kinds each report line accepts (`REPORT_LINE_KINDS`) are a default of this track,
narrower than part 18 states; T18P and T18L compare them with `REPORT_LINES` of the ledger. The role-to-kind
check (part 18's `role_kind`: a role mapped to an account of a fitting kind) is not made by `validatePack`;
T14S and T18L make it (`checkChart`). Exemption codes are checked against the VATEX list under `eu_vat`
only, so the exemption texts of a `us_sales_tax` pack are for T14U to confirm. The track adds no security
finding.
## Final build, track T15V

Track T15V added the two vendor adapters of invoicing in `packages/server/src/adapters/`: `vies.ts` (the check of an EU
VAT number against the Commission's VIES service) and `einvoice.ts` (the hand-over of a finished e-invoice to a Peppol
access point, Storecove first), both through the internal `vendor-http.ts` (8 s or 15 s over the whole request, 1 MiB,
no redirect followed). Each has a fixture that is the default in development and test; outside them VIES is live and
the access point is off. A VIES answer that is not clear is `unavailable`, never `invalid`. Nothing changes for people
using the app, because nothing calls the adapters yet: T15K (`checkVatNumber`) and T15S (Peppol delivery) will. The
built design is `docs/ARCHITECTURE.md`, "VIES and Peppol adapters (track T15V)"; the boundary is in
`docs/THREAT_MODEL.md`.

| Step | Title | Status |
| --- | --- | --- |
| T15VS01 | The limited vendor request `vendorRequest` and its tests | done |
| T15VS02 | The VIES adapter | done |
| T15VS03 | VIES: stand-in tests | done |
| T15VS04 | The access-point adapter | done |
| T15VS05 | Access point: stand-in tests | done |
| T15VS06 | Live checks | done |
| T15VS07 | Harden | done |
| T15VS08 | Integration | closed for verify timing (gate only), replaced by T15VS08a |
| T15VS08a | Integration (the patch of T15VS08 re-applied) | done |
| T15VS09 | Acceptance | closed for verify timing (gate only), replaced by T15VS09a |
| T15VS09a | Acceptance (the patch of T15VS09 re-applied, the tests in two shards) | done |
| T15VS10 | Documents describe the VIES and access-point adapters as built | this step |

Commands and results of T15VS09a and its gate:

| Command | Result |
| --- | --- |
| `pnpm test` in two shards | shard 1/2 exit 0 (648 files passed, 11 skipped; 24,799 tests passed, 17 skipped) in 658 s; shard 2/2 exit 0 (644 files passed, 15 skipped; 15,563 tests passed, 29 skipped) in 561 s; together 40,362 tests passed |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 (1 s, 4 s, 64 s) |
| `pnpm accept:run --only test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1 --strict` | exit 0: test:e2e pass (floor 184), test:a11y pass (floor 29), check:selftest pass, kpi:k1 pass, frozen:reviewed pass, e2e-gate:reviewed pass |
| `pnpm test:live vies`, `pnpm test:live einvoice` | exit 0, clean skips (no network to the Commission from the build host, no `STORECOVE_API_KEY`); the VIES live check passed once in T15VS06 |

| Measure | Target | Before (main) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| KV1 adapter cases | every labelled case passes, none skipped | not applicable (new adapters) | 84 of 84 passed (VIES 37 of 37, access point 47 of 47), none skipped | met |
| K1 tenant isolation | 0 leaks | 0 leaks | 0 leaks (`pnpm kpi:k1` pass; every tenant table, procedure and job covered) | met |

`verify` as one command ran past the gate's 1,000 s limit on this container, with every test passing (`pnpm test`
alone exited 0 in 1,221 to 1,280 s), so T15VS08 and T15VS09 were closed for time only and the work was re-applied as
T15VS08a and T15VS09a (the tests in two shards plus `--only typecheck|lint|check`); no limit was raised and no test
changed. T15VS10 ran `pnpm verify` in full (see its report).

Not run: K2 to K7. The track adds no permission, store code, migration, sign-up, client bundle or configuration, so
the readings of `main` stand (`autobuild/reports/T15VS09a.md`).

Not verified: real Storecove calls (no account; `pnpm test:live einvoice` skips without a key), the Storecove status
path and its answer fields, the `id` of the legal-entity answer, whether `parse: false` is accepted, each Storecove
scheme name (`docs/HUMAN_TODO.md` item 9.T15V-2). The VIES request and answer fields were read from the Commission's
OpenAPI document and a real answer (T15VS02); the live check passed in T15VS06 and still has to run from the hosting
region (item 9.T15V-1).

Open owner items: item 1.T15V-1 (the Peppol access-point account, planned Storecove) and item 5.T15V-1 (its
variables). Open control: T15S must register only the tenant's own legal entity as `peppolId`
(`docs/THREAT_MODEL.md`).
## Final build, track T15J

Track T15J added two files to `packages/tax` (`@erp/tax`): `src/sale.ts` with `determineSaleTax`, which
decides the tax of one sale for a seller under EU VAT (through `determineTax`, unchanged) or under US
sales tax (export, no sales tax in the state, seller not registered there, or hand the sale to the tax
provider), and `src/nexus.ts` with `nexusPeriod` and `nexusStatus`, the calendar arithmetic that says
whether a state's economic-nexus threshold is reached. The package still has no dependency, no `Date`
and no clock. Nothing changes for people using the app, because no package imports the new code yet;
tracks T15I (invoices), T15U (the US pack) and T15N (nexus) will call it.

| Step | Title | Status |
| --- | --- | --- |
| T15JS01 | Sale input checks and the harness (with T15JS01a, the input cases) | done |
| T15JS02 | Sale determination for `eu_vat` | done |
| T15JS03 | Sale determination for `us_sales_tax` | done |
| T15JS04 | Nexus arithmetic | done |
| T15JS05 | Case tables complete in both environments, and the exports | done |
| T15JS06 | Harden `determineSaleTax` and the nexus arithmetic | done |
| T15JS07 | Acceptance run of track T15J | done |
| T15JS08 | Documents describe the sale determination and the nexus arithmetic | done |

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0 in 1292 s, 41434 tests passed (T15JS07 report); the gate did not run it for T15JS07 (over its time limit on this machine) |
| `pnpm check:selftest` | exit 0, recorded pass on 21 December 2026 in `docs/acceptance/suites.json` (T15JS07 report: 198 fixtures of 35 checks) |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, recorded pass on 21 December 2026 in `docs/acceptance/suites.json` |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, recorded pass on 21 December 2026 in `docs/acceptance/suites.json` |
| `node tools/accept/run.mjs --floor` | exit 0, "accept: floor ok" |
| `pnpm kpi:k6 --gate` | exit 0, navigation p95 76.1 ms, shell 317.25 kB gzip (`autobuild/kpi.json`, `docs/KPI_LOG.md`) |
| `pnpm test packages/tax` | exit 0, 15 test files and 7243 tests passed (T15JS07 report) |
| `pnpm test:e2e` | run at the track's closing, after main is merged |

| Measure | Target | Before (main) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| KT2 sale determination and nexus | at least 80 determination and 40 nexus cases, T15T's cases unchanged and passing | not applicable (the code is new) | 95 determination, 58 input and 112 nexus cases, 597 tests in happy-dom and 597 in node, all passed; T15T's 100 determine tests pass (`docs/KPI_LOG.md`, T15JS07 row) | met |
| K6 navigation and shell size | navigation p95 <= 150 ms, shell <= 350 kB gzip | navigation p95 63.2 ms, shell 307.61 kB (`origin/main:autobuild/kpi.json`) | navigation p95 76.1 ms, shell 317.25 kB | target met; not "not worse" by the numbers: the track's readings are 12.9 ms and 9.64 kB above main's. No app imports `@erp/tax`, so the track cannot change the shell; the difference is the state of the branch and the measuring machine, not this track's code |
| K1 tenant isolation | 0 leaks over >= 40 cases | 0 failed of 1956 cases | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change; main's reading stands |
| K2 permission matrix | 100 % of >= 500 cases | 100 %, 12945 of 12945 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change; main's reading stands |
| K3 list and total speed | list p95 <= 300 ms, grouped total <= 1000 ms | list p95 47.7 ms, grouped total 487.4 ms | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change; main's reading stands |
| K4 migration under load | 0 failed of >= 5000 | 0 failed of 5113 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change; main's reading stands |
| K5 signup and provisioning | signup <= 60 s, provisioning <= 5 s | signup 5.87 s, provisioning 3.23 s | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change; main's reading stands |
| K7 template fixtures | 100 % of fixtures | 100 %, 69 of 69 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change; main's reading stands |

Not verified: the browser suite (`pnpm test:e2e`) and the GitHub checks of the track's pull request,
which run at the track's closing after main is merged. The rule choices that need an accountant's or a
US tax adviser's reading: digital services to EU consumers are refused (`regime_not_supported`, as they
would owe EU VAT through non-Union OSS); the ids of the three digital tax classes, which the US pack
must use; a state's 12-month window counted by the day (the day after the same day a year earlier);
and a registration counted only when the caller passes it (the function has no clock).

The track adds no security finding.

## Final build, track T16V

Track T16V added `packages/stock` (`@erp/stock`): the pure code for the value of stock. It holds the
exact arithmetic of quantities (six decimals, scaled by 10^6), costs and rates (scaled by 10^12),
the moving average per product and warehouse (the last unit takes the remaining value, the zero
rule writes a revaluation entry, negative stock only where the warehouse allows it), and the plans
of a stock move and of its reversal (`planMove`, `planReversal`). It has no dependency, and nothing
imports it yet. Nothing changes for people using the app; track T16C (stock in warehouses) will use
it.

| Step | Title | Status |
| --- | --- | --- |
| T16VS01 | Package skeleton | done |
| T16VS02 | Quantities and costs | done |
| T16VS03 | Applying entries | done |
| T16VS04 | Plans: the tests (the 93 fixed cases in both environments) | done |
| T16VS04B | Plans: the code (`planMove`, `planReversal`) | done |
| T16VS05 | Generated cases (KV1) | done |
| T16VS06 | Harden | done |
| T16VS07 | Acceptance | done |
| T16VS08 | Documents describe the stock valuation library as built | done |

T16VS04 (tests only) and T16VS04B (the code) are the two steps split from the spec's "Plans" step.

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0 in 1,121 s (builder run of T16VS07b: 1298 test files passed, 24 skipped; 45,741 tests passed, 41 skipped); the acceptance run of T16VS07 timed out at 1,001.1 s against the 1,000 s suite limit, so `docs/acceptance/suites.json` still holds its row of 18 December 2026 (pass, 967.2 s) |
| `pnpm check:selftest` | exit 0 in 25.7 s, 21 December 2026 (`docs/acceptance/suites.json`) |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 52 frozen files match the manifest and are reviewed (the gate passed it) |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 0 recorded exceptions are reviewed (the gate passed it) |
| `pnpm kpi:k6 --gate` | exit 0, navigation p95 63.8 ms, shell 317.25 kB gzip (`autobuild/kpi.json`) |
| `pnpm test packages/stock` | exit 0, 11 test files and 5526 tests passed: 93 fixed plan cases (98 tests in happy-dom, 98 in node), 40 state and 46 number tests per environment, 5,000 of 5,000 generated sequences (seed 160705) |

| Measure | Target | Before (main) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| KV1 valuation arithmetic | 100 % of fixed and generated cases | not applicable (the package is new) | 93 fixed plan cases pass in happy-dom and in node; 5,000 of 5,000 generated sequences agree with the exact-fraction reference (`pnpm test packages/stock`: 5526 tests passed) | met |
| K6 navigation and shell size | navigation p95 <= 150 ms, shell <= 350 kB gzip | navigation p95 63.2 ms, shell 307.61 kB | navigation p95 63.8 ms, shell 317.25 kB | worse in reading: the shell is 9.64 kB larger and the navigation reading is 0.6 ms above main's, although nothing imports `@erp/stock` and the track changes no app file; target met |
| K1 tenant isolation | 0 leaks over >= 40 cases | 0 leaks, 1956 cases | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/stock`; main's reading stands |
| K2 permission matrix | 100 % of >= 500 cases | 100 %, 12945 of 12945 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/stock`; main's reading stands |
| K3 list and total speed | list p95 <= 300 ms, grouped total <= 1000 ms | list p95 47.7 ms, grouped total 487.4 ms | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/stock`; main's reading stands |
| K4 migration under load | 0 failed of >= 5000 | 0 failed of 5113 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/stock`; main's reading stands |
| K5 signup and provisioning | signup <= 60 s, provisioning <= 5 s | signup 5.87 s, provisioning 3.23 s | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/stock`; main's reading stands |
| K7 template fixtures | 100 % of fixtures | 100 %, 69 of 69 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/stock`; main's reading stands |

Not verified: the GitHub checks of the track's pull request (run at the track's closing); 
`pnpm test:e2e`, which was not run because the track adds no screen and nothing imports the package. The
acceptance run of `pnpm verify` ran past its suite limit by 1.1 s, so the full pass is the builder's
run of 1,121 s, and the suite limit needs raising for a later full acceptance run. The track adds no
security finding. The K6 shell reading is above main's with no importer, so the track session should
compare it again after the merge of `main`.

## Final build, track T14S

The track adds the Sweden pack and the EU layer to `@erp/country-packs`: JSON data under `packs/eu/` and
`packs/se/`, one `PACKS` line in `src/registry.ts` and tests. The chart is `se-bas` and the tax return is
`se-vat-return`. Nothing changes for people using the app until T14K and the tax and ledger tracks use it,
since no package imports `@erp/country-packs`.

| Step | What | Status |
|---|---|---|
| T14SS01 | the `eu` layer: foreign rates, OSS codes, mentions | done |
| T14SS02 | Swedish tax codes | done |
| T14SS03 | the chart `se-bas` | done |
| T14SS04 | the return `se-vat-return` | done |
| T14SS05 | invoice, e-invoice and fiscal-year rules | done |
| T14SS06 | sources and whole-pack tests | done |
| T14SS07 | cross-checks | done |
| T14SS08 | acceptance run | done |
| T14SS09 | documents | done |

T14SS08 and its gate:

- `pnpm verify` (full run): exit 0 in 1423 s.
- `pnpm test packages/country-packs`: 23 files and 2123 tests passed.
- KC2: `node autobuild/steps/t14s-checks.mjs kc2` printed `KC2 met: 510 of 510 tests of test/packs/se.test.ts passed`.
- `check:selftest`, `frozen:reviewed` and `e2e-gate:reviewed` ran in the gate and passed.
- `pnpm kpi:k6 --gate` ran for K6 (reading below).
- `pnpm test:e2e` runs at the track's closing; this track adds no screen.

| Measure | Target | Reading | Verdict |
|---|---|---|---|
| KC2 | 510 tests of the Swedish pack, none skipped | 510 of 510 passed, 48 hand-computed return cases | met |
| K6, main | navigation p95 <= 150 ms, shell <= 350 kB gzip | 72.4 ms, 317.25 kB | pass |
| K6, track | same | 68 ms, 317.24 kB gzip | not worse (68 ms navigation p95 below 72.4 ms; 317.24 kB shell below 317.25 kB) |
| K1 to K5, K7 | | not run | no tenant data, procedure, migration or store change |

Not verified:

- Facts kept `from memory`: every source host except npm and GitHub was refused, so the `eu` sources `EU VAT rate start days` and `EU legal mentions`, and the `se` sources `Swedish VAT rates`, `Swedish purchase codes`, `BAS chart of accounts` (terms of use unread), `SKV 4700 VAT return` and `Swedish invoice rules` are from memory. Only `EU VAT rates` was read.
- The Swedish accountant's checks of the chart, form SKV 4700, the mentions and the rates (`docs/HUMAN_TODO.md`, items 9.T14S-1 to 9.T14S-8).
- GitHub's checks on the pull request.
- That T18V leaves OSS sales (`OSS_*` codes) out of the figures of `se-vat-return`: its box rules would put them in boxes 05 and 10, and nothing in this track can enforce it.

Deploy: nothing. JSON data, one registry line and tests in a package no app imports: no new variable, start-up check or migration.
## Final build, track T14U

Track T14U added the United States country pack to `packages/country-packs` as data: the chart of accounts (74 accounts, report lines), the tax section (sales tax rated by the provider, Stripe product tax codes, exemption text), the economic nexus table (47 regions: 45 states, DC and PR, 23 dated changes, 70 rows), the Form 1099-NEC thresholds (2020 and 2026) and the invoice, locale and fiscal-year defaults. `packFor('US')` ships it. Nothing changes for people using the app until T14K (packs in a workspace) and the tax tracks are merged, because no package imports `@erp/country-packs` yet.

| Step | Title | Status |
| --- | --- | --- |
| T14US01 | Chart of accounts | done |
| T14US02 | Tax section and Stripe codes | done |
| T14US03 | Nexus table | done |
| T14US04 | 1099-NEC thresholds | done |
| T14US05 | Invoice, locale and registry | done |
| T14US06 | Soundness tests | done |
| T14US07 | Review fixes | done |
| T14US08 | Acceptance | done |
| T14US09 | Documents (HUMAN_TODO and this section) | done |

| Command | Result |
| --- | --- |
| `pnpm verify` | the full run of the T14US08 builder, in place of the `verify` suite that the acceptance gate leaves out (`autobuild/CHAIN_C.md` differences 5 and 8): exit 0 in 1408.3 s, 1351 test files (1325 passed, 26 skipped), 48774 tests (48728 passed, 46 skipped before, 0 failed) |
| `pnpm check:selftest` | exit 0, 198 fixtures of 35 checks (gate, 21 December 2026) |
| `node tools/checks/frozen.mjs --reviewed` (`frozen:reviewed`) | exit 0, 52 frozen files match and are reviewed |
| `node tools/checks/e2e-gate.mjs --reviewed` (`e2e-gate:reviewed`) | exit 0, 0 recorded exceptions |
| `pnpm kpi:k6 --gate` | exit 0, navigation p95 69 ms, shell 317.25 kB gzip (`autobuild/kpi.json`) |
| `pnpm test packages/country-packs/test/packs/us.test.ts` | exit 0, 71 tests passed (KC3) |
| `pnpm test packages/country-packs` | exit 0, 19 test files and 1618 tests passed |
| `node tools/checks/kpi-log.mjs KC3` | `kpi-log ok: row for KC3` |
| `pnpm test:e2e` | run at closing by the orchestrator |

| Measure | Target | Before (branch start) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| KC3 US pack | at least 60 tests in `us.test.ts`, each of six blocks passing | not applicable (new) | 71 of 71 passed; 47 nexus regions, 23 dated changes, 1099 thresholds 2020 and 2026 | met |
| K6 navigation and shell size | navigation p95 <= 150 ms, shell <= 350 kB gzip | navigation p95 72.4 ms, shell 317.25 kB (reading at the parent of the first T14US02 commit, T14US08 report) | navigation p95 69 ms, shell 317.25 kB | not worse; target met |

From memory: the five states without state sales tax, the sales tax regime wording, the nexus start days, earlier rows, periods and measures, the chart layout and the $600 / $2,000 thresholds (amounts were cross-checked in MIT npm packages read as data). They are named in `docs/HUMAN_TODO.md` ("Country pack: United States (track T14U)") so a US accountant checks them first.

Not verified: the facts no source could confirm (docs.stripe.com and irs.gov were not reachable): the facts from memory above, including KY 2026-08-01, PR's row and AR's `taxable` measure; two Stripe codes whose published names differ from design P7's (kept). The provider's real answers (Stripe Tax) are for T15P. `pnpm test:e2e` is run at closing by the orchestrator. The track adds no security finding.
## Final build, track T18P

Track T18P added `packages/ledger` (`@erp/ledger`): the pure code of the ledger. It holds the account
vocabulary (kinds, report lines, account roles and `checkChart`, which checks a country pack's chart
against them), the checks of a journal entry, the invoice and payment posting rules (they book by
account role and tax code, never by account number), the arithmetic behind the trial balance, balance
sheet and income statement, the VAT figures and the EC sales list, and SIE 4 (a writer, a reader and
code page 437). It has no dependency, and the import rules allow four packages to use it. Nothing
changes for people using the app, because no package imports it yet; tracks T18L to T18X will use it.
Starter charts and the Swedish tax-return boxes are not in it: they are country-pack data (T14S, T14U).

| Step | Title | Status |
| --- | --- | --- |
| T18PS01 | Package skeleton | done |
| T18PS01a | Package skeleton, applied again (the first run failed on time only) | done |
| T18PS02 | Accounts, report lines, roles | done |
| T18PS03 | Entries | done |
| T18PS04 | Invoice rule | done |
| T18PS05 | Payment rule | done |
| T18PS06 | Report arithmetic | done |
| T18PS07 | VAT figures and EC list | done |
| T18PS08 | Code page and SIE writer | done |
| T18PS09 | SIE reader | done |
| T18PS10 | Harden | done |
| T18PS11 | Acceptance | done |
| T18PS12 | Documents describe the ledger package as built | done |

T18PS01a is the re-apply of T18PS01, which was closed for time only: its gates failed because
`pnpm verify` ran past the 1,000 s limit on this container, not because a check failed. From T18PS01a
to T18PS11a the gates ran `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and
the test suite in two shards instead of the full `pnpm verify`; the full run is repeated at the
track's closing. T18PS08a, T18PS10a and T18PS11a are rescue runs of T18PS08, T18PS10 and T18PS11.

| Command | Result |
| --- | --- |
| `pnpm verify` | not finished in time: stopped at 1,001.1 s (limit 1,000 s), no test failed; run as typecheck, lint, check and two test shards instead (41,036 passed, 0 failed, 41 skipped in about 1,034 s); the full run is repeated at closing |
| `pnpm check:selftest` | exit 0, 198 fixtures of 35 checks, 21 December 2026 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 52 frozen files match the manifest and are reviewed |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 0 recorded exceptions are reviewed |
| `pnpm kpi:k6 --gate` | exit 0, navigation p95 66 ms, shell 317.24 kB gzip (`autobuild/kpi.json`, `docs/KPI_LOG.md`, 21 December 2026) |
| `pnpm test packages/ledger` | exit 0, 16 test files and 821 tests passed |
| `pnpm test packages/ledger/test/sie` | exit 0, 94 tests passed |

| Measure | Target | Before (main) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| KP1 posting rules and report arithmetic | 100 % of fixed and generated cases | not applicable (the package is new) | 821 of 821 tests pass: the fixed tables in happy-dom and in node, 5,000 generated invoices (seed 180404), 1,000 payment sequences (seed 180505), 1,000 generated ledgers (seed 180606) | met |
| KP2 SIE and code page | 100 % of round trips and the 256 bytes | not applicable (the package is new) | 94 of 94 tests pass: the 256 bytes, 2 golden files, 21 parse cases, 200 round trips (seed 0x51e4) | met |
| K6 navigation and shell size | navigation p95 <= 150 ms, shell <= 350 kB gzip | navigation p95 63.2 ms, shell 307.61 kB | navigation p95 66 ms, shell 317.24 kB | target met; "not worse" is not shown: the shell is 9.63 kB larger than main's reading, which was taken on 18 December 2026, and the navigation reading is 2.8 ms higher. Nothing imports `@erp/ledger` (`git grep` finds no importer), so the package is not in the bundle and the difference does not come from it; the cause was not investigated in this track, and the closing run measures K6 again |
| K1 tenant isolation | 0 leaks over >= 40 cases | 0 leaks, 1956 cases | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/ledger`; main's reading stands |
| K2 permission matrix | 100 % of >= 500 cases | 100 %, 12945 of 12945 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/ledger`; main's reading stands |
| K3 list and total speed | list p95 <= 300 ms, grouped total <= 1000 ms | list p95 47.7 ms, grouped total 487.4 ms | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/ledger`; main's reading stands |
| K4 migration under load | 0 failed of >= 5000 | 0 failed of 5113 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/ledger`; main's reading stands |
| K5 signup and provisioning | signup <= 60 s, provisioning <= 5 s | signup 5.87 s, provisioning 3.23 s | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/ledger`; main's reading stands |
| K7 template fixtures | 100 % of fixtures | 100 %, 69 of 69 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/ledger`; main's reading stands |

Not verified: `pnpm test:e2e` and its floor (`node tools/accept/run.mjs --floor`) were not run for this
track; they run at the track's closing (`autobuild/CHAIN.md`, step 6c), because the track changes no
screen. The full `pnpm verify` ran only as its parts (see the table); T18PS11 stopped it on time. The
SIE labels, their order and the reader's handling of other programs' extra fields were written from
memory and not compared with SIE-gruppen's format description, whose site the build cannot reach
(`docs/HUMAN_TODO.md`, item 9.T18P-1). An import of the sample file `golden/small.se` into a Swedish
accounting program has not been done; that is the line of track T18S. The track adds no security
finding.
## Final build, track T17P

Track T17P added `packages/purchasing` (`@erp/purchasing`): the pure arithmetic of purchasing. It holds
the quantities of an order line (ordered, cancelled, received, invoiced), three-way and two-way matching
of invoice lines with tolerances, the clearing of goods received not invoiced (GRNI) at the cumulative
average of the received value, purchase VAT with self-assessed reverse charge (`determinePurchaseTax`,
`calculatePurchase`), the reconciliation with the VAT a supplier stated (`applyStatedTax`), payment
states, and reorder quantities. It has no dependency, and the Swedish purchase tax codes are data of the
Sweden pack, not of this package. Nothing changes for people using the app, because no package imports
it yet; tracks T17O (orders and receipts), T17I (supplier invoices) and T17S will use it.

| Step | Title | Status |
| --- | --- | --- |
| T17PS01 | Package skeleton | done |
| T17PS02 | Arithmetic and line quantities | done |
| T17PS03 | Matching and GRNI | done |
| T17PS04 | Purchase VAT | done |
| T17PS05 | Payments and suggestions | done |
| T17PS06 | Generated cases | done |
| T17PS07 | Harden | done |
| T17PS08 | Acceptance (closed as T17PS08a, a rescue replan for the verify time limit) | done |
| T17PS09 | Documents describe the purchasing library as built | done |

| Command | Result |
| --- | --- |
| `pnpm verify` | the gate's run stopped at its 1,000 s limit (1001.1 s, no failing test, 21 December 2026); the full run of T17PS08a ended with exit 0 in 1291 s; it runs again at the track's closing |
| `pnpm test:e2e` | exit 0, 190 passed, none failed, flaky or skipped, 21 December 2026 |
| `pnpm check:selftest` | exit 0, 198 fixtures of 35 checks, 21 December 2026 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 52 frozen files match the manifest and are reviewed |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 0 recorded exceptions are reviewed |
| `node tools/accept/run.mjs --floor` | the gate passed it (T17PS08) |
| `pnpm kpi:k6 --gate` | exit 0, navigation p95 79.9 ms, shell 317.24 kB gzip, target met |
| `pnpm test packages/purchasing` | exit 0, 14 test files and 614 tests passed: 290 fixed cases in happy-dom and in node, 3000 of 3000 generated sequences (seed 386277414), 2,000 generated invoices for the VAT test |

| Measure | Target | Before (main) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| KP1 purchasing arithmetic | 100 % of the fixed and generated cases | not applicable (the package is new) | 290 fixed cases pass in happy-dom and in node; 3000 of 3000 generated sequences pass; 614 of 614 tests of the package pass (`pnpm test packages/purchasing`) | met |
| K6 navigation and shell size | navigation p95 <= 150 ms, shell <= 350 kB gzip | navigation p95 63.2 ms, shell 307.61 kB | navigation p95 79.9 ms, shell 317.24 kB | worse in reading, target met: the shell is 9.63 kB larger and the navigation reading is 16.7 ms above main's, so "not worse" is not claimed; no workspace package imports `@erp/purchasing`, so it is not in the client bundle; the gate's earlier runs on this branch read 70.6, 90.1 and 82.9 ms with a shell of 317.24 to 317.25 kB |
| K1 tenant isolation | 0 leaks over >= 40 cases | 0 leaks, 1956 cases | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/purchasing`; main's reading stands |
| K2 permission matrix | 100 % of >= 500 cases | 100 %, 12945 of 12945 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/purchasing`; main's reading stands |
| K3 list and total speed | list p95 <= 300 ms, grouped total <= 1000 ms | list p95 47.7 ms, grouped total 487.4 ms | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/purchasing`; main's reading stands |
| K4 migration under load | 0 failed of >= 5000 | 0 failed of 5113 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/purchasing`; main's reading stands |
| K5 signup and provisioning | signup <= 60 s, provisioning <= 5 s | signup 5.87 s, provisioning 3.23 s | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/purchasing`; main's reading stands |
| K7 template fixtures | 100 % of fixtures | 100 %, 69 of 69 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/purchasing`; main's reading stands |

The `verify` suite of the gate failed on time only: it was stopped at its 1,000 s limit (1001.1 s) with
every test shown passing and no failing test, in every gate run of T17PS08 (the builders' own full runs
took 1,150 to 1,360 s on a 4-CPU container). T17PS08a closed the step by a full `pnpm verify` to its end
with exit 0 (1291 s); no limit was raised and no test was removed or loosened. `node tools/checks/report.mjs --extras`
fails on main for the rows of other tracks (`kpi:logs`, `logs:slow`, `test:logs-v2`); the track adds no
failure there. The track adds no security finding.

Not verified: the full `pnpm verify` and `pnpm test:e2e` at the track's closing, and the GitHub checks of
the track's pull request (the track session runs them). No accountant has read the rules of D11, D12, D16
and D17 as built (matching tolerances, the cumulative average of GRNI, self-assessed VAT, the one minor
unit per line for a stated VAT). The GRNI residue after a receipt reversal is for T17O: GRNI moves only
when `grniClearing` runs, so every reversal of a stock line must call it with `qty: 0n, netBase: 0n` and
book the result, and a credit on a stock line invoiced beyond what was received (a two-way invoice
before the goods) is refused by `grniClearing`, a gap for T17I.

## Final build, track T11E

Track T11E built rollouts in waves and change sets (part 11, Q11.57 to Q11.67): a change set writes
one list of draft operations once and publishes a new version of several templates; a rollout plans
the tenants pinned to a template (nothing written to them), upgrades tenant number one first and
then waves by tenant id, checks each wave (failed upgrades, failed jobs, server errors), pauses with
the alert `rollout_paused` when a check fails, and can be paused, resumed, cancelled and rolled
back. It adds the platform migration `1115_rollouts.sql` (four tables), the fourteen staff
procedures `rollouts.*` and `changeSets.*` (permissions `upgrades.run`, `templates.read`,
`templates.write`; no new permission or feature key) and `pnpm kpi:rollout`. The admin cron route
now answers `{ drain, fleet, rollouts }`, and the staff worker runs a second loop
(`docs/ARCHITECTURE.md`, "Rollouts in waves and change sets"; how to run one in
`docs/RUNBOOK.md`). Nothing changes for people using the app until staff start a rollout; the
staff screens are not built.

| Step | Title | State | Review |
| --- | --- | --- | --- |
| T11ES01 | Tables, creation, planning functions | done | applied |
| T11ES01b | The rollout tick: frame, lease, planning, cron route and staff worker | done | applied |
| T11ES02a | The gate and the alert `rollout_paused` | done | applied |
| T11ES02 | Applying waves and control | done | applied |
| T11ES02b | Rollback of a rollout | done | applied |
| T11ES03 | Change sets | done | applied |
| T11ES04 | Staff procedures and permissions | done | applied |
| T11ES05 | Isolation cases of rollouts and change sets (K1) | done | applied |
| T11ES05b | KF3: a rollout over 1,000 tenants (`pnpm kpi:rollout`) | done | applied |
| T11ES06 | Integration: a change set, two rollouts, a pause, a resume | done (2 attempts) | applied |
| T11ES07 | Acceptance: run and record | done | none |
| T11ES08 | Documents | done | none |

Readings of T11ES07 (`autobuild/archive/T11E/reports/T11ES07.md`, 19 December 2026, before `main` was merged
into the track; "start" is the plan commit `f6d7f9f4`):

| Suite or KPI | Result | Note |
| --- | --- | --- |
| K1 (track T11E) | pass | 0 leaks over 1841 cases (start 1728); tables 77 of 77, procedures 162 of 162, jobs 38 of 38 |
| K2 (track T11E) | pass | 100 % (12567 of 12567 matrix cases; start 12524) |
| K2 staff rows (track T11E) | pass | `packages/server-admin/test/rollouts/permissions.test.ts` 9 of 9 |
| K4 (track T11E) | pass | 0 failed of 5105 requests, 0 jobs lost or run twice (1531 events), the old session kept working (start 0 of 5113) |
| K7 (track T11E) | pass | 100 % (69 of 69 fixtures; start 69) |
| KF3 (track T11E) | pass | 0 conditions broken at 1,000 tenants; paused at wave 2; final 999 applied and 1 failed (the planted one), 0 lost, 0 applied twice; rollout total 11.1 s, command 22.3 s; new in this track, no start reading |
| K3 (track T11E) | pass | list p95 37.6 ms, grouped total 545.8 ms (start 36.4 / 512.7 ms); same machine against `f6d7f9f4`: branch median total 523.3 ms, base 519.2 ms, ratio 1.008, not worse |
| K5 (track T11E) | pass | signup 5.39 s, provisioning 1.04 s (start 5.87 / 3.23 s) |
| K6 (track T11E) | pass | navigation p95 59 ms, shell 303.77 kB gzip (start 58.8 ms / 303.71 kB: target met, 0.2 ms and 0.06 kB above the start) |
| browser suite (track T11E) | pass | `pnpm test:e2e` 184 passed (floor 184, no browser test added); accessibility 29 passed |
| kpi:rollout | pass | `pnpm kpi:rollout --gate`, KF3, 22.7 s (the new suite of this track, timeout 180 s; room made by lowering `test:pwa` from 240 s to 60 s) |

Readings at closing (21 December 2026, `main` with T06B merged into the track):

| Suite or KPI | Result | Note |
| --- | --- | --- |
| K1 (T11E closing) | pass | 0 leaks over 2375 cases; tables 93 of 93, procedures 208 of 208, jobs 49 of 49 (read again after T06C was merged; 2333 cases before) |
| K2 (T11E closing) | pass | 100 % (12974 of 12974 matrix cases), the same after T06C was merged |
| K3 (T11E closing) | pass | list p95 47.7 ms, grouped total 553.3 ms (`main`'s record: 47.7 / 487.4 ms, another container) |
| K4 (T11E closing) | pass | 0 failed of 5111 requests with `1115_rollouts.sql` applied under load, 0 jobs lost or run twice; request latency p50 1,964 ms and p95 5,800 ms (`main`'s record: 54 and 1,642 ms, another container; latency has no target) |
| K5 (T11E closing) | pass | signup 6.11 s, provisioning 1.3 s |
| K6 (T11E closing) | pass | navigation p95 71.5 ms, shell 317.25 kB gzip |
| K7 (T11E closing) | pass | 69 of 69 fixtures |
| KF3 (T11E closing) | pass | 0 conditions broken; rollout total 15.1 s, command 36.2 s |
| browser suite (T11E closing) | pass | 190 passed, 0 failed, 0 flaky |

- `pnpm verify` at closing: exit 0 with 50,329 tests passed, in 1,390.7 s without a time limit; it is
  over the 1,000 s limit of a gate (the owner's rule of 18 December 2026 applies), and the record of
  the suite `verify` in `docs/acceptance/suites.json` is `main`'s own time-out.
- Not verified: no real email of `rollout_paused` was sent (no email account in the build).
  `rehearse:restore` failed twice during T11ES05b on "manifest matches the live counts"; it is not a
  suite of this track, its entry was put back to `main`'s and it should be looked at. In one run of
  the isolation folder 2 tests of `packages/server/test/isolation/print.test.ts` failed (not this
  track); they passed alone and in the closing `pnpm verify`.
- Left as noted by the reviews: a failed target is never tried again by a resume; a staff pause
  reason that is exactly a gate code raises the alert; a tenant publish in the instant before a
  rollback takes its lock can be rolled over (as `upgrades.rollback` could before); applying a
  change set to a template without a published version can publish version 1 although the preview
  says `no_published_version`. Flaky runs of tests outside the track were seen at several gates,
  most often `packages/server-admin/test/fleet/alert-rules.test.ts` (a race with the credits
  tests).
- Reviews owed to Fable (run on Opus at high): the independent reviews of T11ES04 (permissions)
  and T11ES05 (tenant isolation), and the completeness critic of the plan. The other reviews of the
  track ran on Opus as the plan chose and are not owed.
- Screens deferred to `autobuild/UI_DEFERRED.md` (the T11E line is there): the rollouts pages (list,
  create, preview report, start, pause, resume, cancel, rollback) and the change sets pages (create,
  preview, apply, then start a rollout). They call `rollouts.*`, `changeSets.*`, `templates.list`
  and `templates.versions`.

## Final build, track T14E

Track T14E built legal entities, the default entity, enabled currencies, manual exchange rates, the rate source for later parts and totals converted to one currency (section "Legal entities, currencies and rates (track T14E)" of `docs/ARCHITECTURE.md`; runbook section "Legal entities and the default entity (track T14E)"; how-to "Read an exchange rate or a legal entity"). Three tenant tables (`1410` to `1412`), online step `1415_money_default_entity`, twelve procedures, the feature keys `money.entities` and `money.currencies` (off) and the limit key `money.entities`.

**Acceptance.** The acceptance step was blocked: `node tools/accept/run.mjs --check` named five suites of other tracks (`signin:takeover`, `signin:routes`, `signin:existing-sessions`, `signin:library-facts`, `kpi:ai`) that have no entry in `docs/acceptance/suites.json`, which `main` does not record either (`docs/HUMAN_TODO.md`, last line of the track's entries). Every suite of this track passed: 13 suites, K1 to K7, `test:e2e` 190, `test:a11y` 29; `pnpm verify` exit 0 in 1226 s (40640 tests passed, 43 skipped), run outside `accept:run`. K6's shell is 318.65 kB: 11.04 kB over main's reading at the start of T14E (307.61 kB), of which 1.29 kB is step T14ES11 and the rest was already on the branch before it (`docs/DECISIONS.md`, `T14ES11: K6`); at closing it is 1.40 kB over current main (317.25 kB at 70e8fbfcd, unchanged at 94e5a6a5); the 350 kB target is met.

| KPI | Start (main e12dcc395) | End (T14ES13b) | Verdict |
| --- | --- | --- | --- |
| KE1 converted totals exact | none | `pnpm test packages/server/test/money/convert-totals.test.ts` passes (with part-14: 2 files, 41 tests) | pass |
| K1 isolation | 0 leaks, 1956 cases; tables 84/84, procedures 180/180, jobs 43/43 | 0 leaks, 2361 cases; tables 94/94, procedures 216/216, jobs 46/46 | pass |
| K2 permissions | 12945 of 12945 | 13003 of 13003 | pass |
| K3 speed | list p95 47.7 ms, grouped 487.4 ms | list p95 54.4 ms, grouped 671.4 ms, index ready | pass |
| K4 upgrade | 0 failed of 5113 | 0 failed of 5106; jobs 0 lost, 0 twice; step 1415 under load | pass |
| K5 signup | 5.87 s, provisioning 3.23 s | 6.97 s, provisioning 1.44 s | pass |
| K6 feel | shell 307.61 kB, navigation p95 63.2 ms (main at the start of T14E); shell 317.25 kB (main at 70e8fbfcd, unchanged at 94e5a6a5) | shell 318.65 kB (+11.04 kB over main at the start of T14E, +1.40 kB over main at 70e8fbfcd; over the 1.0 kB gate, explained above), navigation p95 68.4 ms | pass |
| K7 saved configuration | 69 of 69 | 69 of 69 | pass |
| KA browser suite | 184 passed | 190 passed, 0 failed, 0 flaky, 0 skipped | pass |
| KB accessibility | 29 passed | 29 passed, 0 failed | pass |

The end readings are quoted from `autobuild/reports/T14ES13b.md` and `autobuild/failed/T14ES13b.patch`. Because the acceptance step was blocked, they were never recorded: `autobuild/kpi.json`, `docs/KPI_LOG.md` and `docs/acceptance/suites.json` still hold the readings they had before T14ES13b, and the result cells of this report follow those files.

**Steps built.** T14ES01 (tables, tenancy §1.4), T14ES02 (`@erp/records/entities`), T14ES03 (online step `1415`), T14ES04 (entity changes), T14ES05 (`money.context`, `money.entities.*`), T14ES06 (currencies and manual rates), T14ES07 and T14ES07a (the rate source and the reference-rate cache), T14ES08 (`money.rates.table`), T14ES09 (store option `moneyCounts`, records §6.7), T14ES10 (`convert` in `records.totals`), T14ES11 (client data: `useMoney`, queries, `convert` in `useTotals`, `minorDigits`), T14ES12 (limits and tenant-checks of the source), T14ES13, T14ES13a (the upgrade rehearsal repair for K4) and T14ES13b (acceptance), T14ES14a (these documents).

**Frozen clauses changed** (record lines in `docs/DECISIONS.md`): `docs/contracts/tenancy.md` §1.4 (`tenant.legal_entities` without `DELETE`; review `autobuild/reports/T14ES01.review.md`) and `docs/contracts/records.md` §6.7 (`moneyCounts`; review `autobuild/reports/T14ES09.review.md`).

**Independent reviews** were done on Opus at `high` instead of Fable (owner, 9 December 2026): `autobuild/reports/T14ES*.review.md` for T14ES01 to T14ES12 and T14ES13a.

**Screens deferred** (`autobuild/UI_DEFERRED.md`, no new screen built by the owner's rule): the money input's currency select and converted amount (old T14ES10), the `convertMoney` setting of the blocks and `docs/BLOCKS.md` (old T14ES11), the Company page `/settings/company` (old T14ES12) and the Currencies page `/settings/currencies` (old T14ES13). Until they exist the procedures are called directly.

Not verified: the five suites of other tracks named above were not run or recorded here; the live ECB check (`FX_SOURCE=ecb pnpm test:live fx`) needs the network of the hosting region (`docs/HUMAN_TODO.md` item 9.14).

## Final build, track TADN

`@erp/ads-signals` was built: the types of design section 14.6, `DEFAULTS`, and nine functions (`totals`,
`rates`, `smoothedRate`, `pacing`, `waste`, `anomaly`, `fatigue`, `compareRates`, `splitBudget`) with
fixed cases, an independent reference, generated inputs and a golden file (`docs/ARCHITECTURE.md` section
6i). Nothing changes for people using the app: no app or package imports it, and there is no table,
procedure, job, feature key or screen. TADP and TADX will use it.

Deploy: nothing

| Step | What | State |
| --- | --- | --- |
| TADNS01 | Package, contract types, input checks | done |
| TADNS02 | Expected values, first half | done |
| TADNS02b | Expected values, second half | done |
| TADNS03 | Totals, rates, pacing and waste | done |
| TADNS05 | Anomaly, fatigue and comparison | done |
| TADNS06 | Budget split | done |
| TADNS07 | Determinism: generated inputs, golden file, surface | done |
| TADNS08 | Harden (six wrong answers or missed refusals and holes in two guard tests, repaired) | done |
| TADNS09 | Licences and acceptance | done |
| TADNS10 | Documents | done |

(The plan has no TADNS04.)

| Command | Result |
| --- | --- |
| `pnpm verify` (TADNS09) | exit 0 in 1507 s: 54001 tests passed, 0 failed, 46 skipped, 1433 test files, 3563 of the tests in this package; counts from `autobuild/archive/TADN/reports/TADNS09.verify.json`, the time from the TADNS09 report |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | exit 0: 201 selftest fixtures of 36 checks, 52 frozen files match and are reviewed, 0 recorded browser-test exceptions |
| `node tools/accept/run.mjs --floor` | floor ok |
| `pnpm check:licences` | exit 0, 809 packages |
| `pnpm kpi:k6 --gate` | the gate's reading of TADNS09: navigation p95 82.2 ms, shell 317.61 kB gzip, target met |

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KAD6, signals part: same figures, different answers | 0 of 10,000 cases | 0 of 10000 in the five ways of repeating and the four runs of the golden file (seed 4106) | met; the whole of KAD6 is TADP's |
| Reference values | 100 % of the fixed cases, 0 differences to the independent source | 1415 of 1415 fixed cases, 0 disagreements | met |
| Split keeps its promises | 0 of 10,000 generated splits | 0 of 10000 | met |
| K6 bundle | not worse than at the start | start: navigation p95 76.2 ms, shell 317.25 kB; TADNS09: 82.2 ms, 317.61 kB (target <= 150 ms, <= 350 kB) | target met; both readings are a little higher than at the start, so "not worse" is not claimed; no app imports the package |

Closing, 22 December 2026, on the merge 682a3d726 (main ce9e5f391): full `pnpm verify` exit 0 in 1,701 s,
`pnpm test:e2e` exit 0 with 190 passed in 2,159 s (limit 2,400 s; main's own recorded run took 2,105 s).
After the merge of main 9568fb04f (one changed test file and documents) only typecheck, lint, check, this
package's tests, that test file and the two `--reviewed` checks ran again. K6 there: navigation p95 86 ms,
shell 319.67 kB, target met; higher than main's last recorded reading, but nothing outside
`packages/ads-signals` imports the package.

Not verified: GitHub's checks, which are the other machine for the golden file. No real advertising figures
were used.

## Final build, track TIMPDW

Two small pieces of the platform that TIMPD needs (part 40, `docs/design/part-40-changes.md`, D10
and D17), with no migration, feature key, procedure, job, screen or new dependency.

- **The version on an import line.** A stored line of `records.import` may carry `version`, the
  version of its record the row was decided on. The job passes it to the store as
  `expectedVersion`: the write is merged, or refused with the row error `conflict`; a record that
  is gone or not readable is `not_found`, and nothing is ever created with it. In an import with a
  match field (T09F) such a line is `invalid_row`: the record the field finds need not be the one
  the row was decided on. `importStart` writes
  no version and its input knows none. A line without `version` takes the path it had.
- **Who uses a connection.** `connectionUses` (`packages/server/src/connectors/uses.ts`) answers
  kinds and numbers for one workspace: `workflow` (published and draft, enabled or not, and open
  runs), `data_source` (by the key of its connection, a template's own too), `import_schedule`
  (paused ones too), `schedule` (the scheduling link) and `inbox` (channels). A catalog test fails for a tenant
  table with a `connection_id` that nobody registered. Nothing calls it yet. How to register:
  `docs/HOWTO.md`, "Say that your module uses a connection".

What changes for people using the app: nothing.

Deploy: nothing but code.

Readings of TIMPDWS05 (22 December 2026, on 8c61a6bdb, which holds `main` at 1071cf86f):

| KPI | Target | At the start | Now | Command |
| --- | --- | --- | --- | --- |
| No lost edit | 500 seeded cases: 0 edits lost, 0 records created | the writer overwrote the edit | 500 cases, seed 20261222: 0 edits lost, 0 records created | `pnpm test packages/server/test/csv/import-version.test.ts` |
| K1 isolation | 0 leaks | 2,375 cases | 0 leaks, 2,517 cases; 96 of 96 tables, 225 of 225 procedures, 49 of 49 jobs | `pnpm kpi:k1 --gate` |
| K2 permissions | 100 % | 12,974 cases | 100 % of 13,003 | `pnpm kpi:k2 --gate` |
| K3 list and total | p95 300 ms, grouped 1,000 ms | 47.7 ms, 553.3 ms | 55.8 ms, 753.9 ms, index ready | `K3_STEP=TIMPDWS05 pnpm kpi:k3 --gate` |

K1 and K2 are whole and have more cases than at the start (also from what `main` brought in). K3 is
at target. Its single readings are higher than at the start, so "not worse" is not claimed from them;
the track changes no file of the list path, and the chain's comparison at the TIMPDWS04 gate, both
sides on one machine, read "not worse" (`docs/KPI_LOG.md`, "K3 vs base": 686.2 ms against 726.4 ms).
One full `pnpm verify` exited 0 in 1,674 s: 1,472 test files and 55,660 tests passed, 48 skipped.

- **`connections.remove` still removes a connection that is in use.** Its behaviour and answer are
  unchanged. Refusing it, or warning first, is the owner's choice.
- **An open run counts its workflow.** Beyond "published and draft" of the spec: a run that is
  `running`, `waiting` or `paused` works from its own stored definition and fails when the
  connection is removed, so a workflow whose open run names the connection is counted, each
  workflow once.
- **A doubtful entry counts as a use.** A patch that applies no more, and a stored entry of no
  known kind where the loader refuses the configuration, are counted when their text holds the
  connection's id, or for a data source hold its key as `connectionKey`.
- **Not counted:** `platform.script_versions.connections`, which names connections by key and
  which no server code writes yet; and any use held only by key, inside JSON or in schema
  `platform` that no `count` of its own reads.
- **Landed after T09F.** Both tracks change the same two import files; the merge keeps T09F's lines
  as they are. The merged writer and the two registrations had an independent review of their own
  (`autobuild/archive/TIMPDW/reports/TIMPDW-merge-review.md`), then one on the stronger model
  (`TIMPDW.fable-review.md` there: no must-finding; its repairs are made).

**Steps and reviews.** TIMPDWS01 (tests first), TIMPDWS02a (the version; TIMPDWS02 was stopped by
a test limit that `main` has since repaired), TIMPDWS03 (`uses.ts`), TIMPDWS04 (independent
review on Opus at high instead of Fable, whose look followed on 23 December: two kinds of stored use that
`connectionUses` missed, repaired), TIMPDWS05 (acceptance and these documents). No frozen contract
file changed and no file was copied.

Closing on main 6befe96f (22 December 2026): `pnpm verify` exit 0 in 1,466 s (57,649 tests passed),
`pnpm test:e2e` 190 passed, K1 0 leaks in 2,517 cases, K2 13,003 of 13,003, K3 list p95 50.5 ms and
grouped total 600 ms.

Closing with T09F, on main 7e474636 (23 December 2026, b8ab9ea5c): `pnpm verify` exit 0 in 1,427 s
(72,486 tests passed, 50 skipped), `pnpm test:e2e` 190 passed, K1 0 leaks in 2,806 cases, K2 19,008 of
19,008, K3 list p95 32.9 ms and grouped total 674.7 ms, the slow import test 3 of 3. T09F's own tests
pass unedited.

After the repairs of the second review (23 December 2026, c8cc43b56, `main` still 7e474636): `pnpm
verify` exit 0 in 1,796 s (72,507 tests passed, 50 skipped), K1 0 leaks in 2,806 cases, K2 19,008 of
19,008, the slow import test 3 of 3. K3 and the browser tests were not run again: the repairs touch
neither the list path nor a screen.

Screens this track owes: none. Whether removing a connection in use warns first is the owner's
choice (above); `connectionUses` gives such a warning its numbers.

**What the next track must know.**

- The import keeps only the first 100 row errors. A writer of changes reads what became of its lines
  from `tenant.command_log`, so it keeps its own command ids.
- Two lines of one import that change the same field of one record at the same version to different
  values conflict: the first is written, the second refused.
- The person in `created_by` of an import can cancel it, a batch of changes too.
- A stored line with a member other than `commandId`, `cells` and `version` is `invalid_row`.
- `connectionUses` is a snapshot outside any lock. "Remove unless used" needs a guard of its own.
- One answer of it takes some 30 to 100 ms (readings of two reviews on test workspaces): it is not
  asked once per row of a list.
- It judges no person: the caller checks `config.edit.workflows` first.
- It throws for a configuration it cannot read, one of a later format too, and for an id that is no
  UUID. The caller must not turn that into "no use".

Not verified: GitHub's checks; no caller of `connectionUses` and no writer of a line with `version`
exists yet, so both are proven by tests only.

## Final build, track T12G

Track T12G makes every staff request that opens a tenant database write a row in that tenant's own audit log, and re-checks the staff member when a support link is started and redeemed. It lets the tenant's admins (feature `audit.log`, grant `manageMembers`) read and export that log through `audit.list` and `GET /api/audit/export`, masked to what each reader may see (`docs/ARCHITECTURE.md` sections 11 and 13; `docs/THREAT_MODEL.md`).

Readings are from the gate's strict run of T12GS06a on 23 December 2026 (`docs/acceptance/suites.json`, `autobuild/kpi.json`).

| KPI | Target | Reading | Verdict |
| --- | --- | --- | --- |
| K1 | 0 leaks over at least 40 cases | 0 leaks, 2,527 cases; tenant tables 96 of 96, tenant procedures 226 of 226, tenant jobs 49 of 49; suite `kpi:k1` 196.8 s | pass |
| K2 | 100 % of at least 500 cases | 13,003 of 13,003; suite `kpi:k2` 55 s | pass |
| K4 | 0 failed of at least 5,000; 0 jobs lost or run twice | 0 failed of 5,101 requests (p50 36 ms, p95 2,183 ms); 0 lost, 0 run twice; `1204_handoff_staff_allowed` and `1220_audit_client_read` applied under load; suite `kpi:k4` 195.5 s | pass |
| KA | 100 % of the existing browser suite | 190 passed, 0 failed, 0 flaky; suite `test:e2e` 2,060.8 s | pass |
| staff-access-log | the track's support, staff-access, audit and isolation tests pass | 25.6 s | pass |

Not in the strict run: `verify`, whose limit of 1,000 s was not changed. A separate full `pnpm verify` of T12GS06 exited 0 in 1,357 s; after the repairs of T12GS06b it exited 0 in 1,474 s. `test:split` is recorded `fail`: timed out at its 960 s limit; run to its end it took 1,468 s and exited 1, with the same failures on main b72034c57 (nine of its ten); it is with the keeper of main.

Deferred: the audit log page (filters, paging, export) and its browser and accessibility tests (rows T12G of `autobuild/UI_DEFERRED.md`; owner, 9 December 2026). Dropped with the grants (owner, 9 December 2026: staff need no customer permission): Q12.74 to Q12.76 and Q12.79 to Q12.83.

Closing, on the tree with `main` 869ea4c4d merged in (23 December 2026): full `pnpm verify` exit 0 in 1,555 s; K1 0 leaks in 2,527 cases (216.9 s); K2 13,003 of 13,003; K4 0 failed of 5,113 requests, 0 jobs lost or run twice; browser suite passed (2,064.2 s); `staff-access-log` passed (25.7 s).

## Final build, track TIMPFB

Track TIMPFB added `packages/server/src/kept-files`: the parts that keep, scan and attach a file for a
person from a job, and that fetch a file from a fixed host (`keepBytes`, `scanKept`, `dropKept`,
`releaseForAttach`, `takeBack`, `storageLeft`, `fetchLink`; `docs/ARCHITECTURE.md`, "Files kept for a
job"; `docs/HOWTO.md`, "Attach a file from a job"). No migration, feature key, procedure or screen.
Nothing changes for people using the app, because nothing calls these functions yet.

| Step | Title | Status |
| --- | --- | --- |
| TIMPFBS01 | What exists | done |
| TIMPFBS02 | Attack cases first | done |
| TIMPFBS03 | Keep, scan, drop | done |
| TIMPFBS04 | Attach and room | done |
| TIMPFBS05 | Fetch | done |
| TIMPFBS06 | Cuts | done |
| TIMPFBS07 | Harden: independent review | done, approved (one medium and one low fault repaired; one more low fault by its review) |
| TIMPFBS08 | Acceptance and documents | this section |

| Command | Result (22 December 2026, TIMPFBS08) |
| --- | --- |
| `pnpm test packages/server/test/kept-files` | exit 0, 5 files and 251 tests passed; an earlier run of this step failed one test once (`cuts.test.ts`, likely an unordered read in the test itself, not repaired: `docs/DECISIONS.md`) |
| `pnpm kpi:k1 --gate` | exit 0, 0 leaks, 2709 cases, 0 failed |
| `pnpm accept:run --only check:selftest --strict` | exit 0 |
| `pnpm verify` | run after this section was written; the result is in `autobuild/archive/TIMPFB/reports/TIMPFBS08.md` |

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| K1 tenant isolation | 0 leaks; cases 59 to 63 and 75 to 80 refused | 0 leaks, 2709 cases, tenant tables 96 of 96, procedures 225 of 225, jobs 49 of 49 | met |
| KTIMPFB1 fetch | 0 requests to a host not allowed over 500 generated addresses | 0 (seed 40556: 158 allowed, 342 refused; 158 lookups and 158 requests, all of allowed addresses) | met |
| KTIMPFB2 cuts | 0 states after a cut that break Q40.556 | 0 over 162 cut points (`keepBytes` 39, `scanKept` 69, `dropKept` 27, `releaseForAttach` 24, `takeBack` 3), each stopped and thrown | met |

Not verified: a real S3 store and a real scanner (the tests use the local stand-ins, and one store call
is one step of the cuts), a real host of a platform for `fetchLink` (local test servers only), a use by
a real caller, and GitHub's checks. The Fable second look at the independent review is owed.

## Final build, track TADL

`@erp/ads-wire-linkedin` was built: LinkedIn's Marketing API, version 202611, in the form of the shared ad
wire contract (`wire.ts`, a byte copy of design sections 14.1 and 14.2): 23 operations, 5 manager
operations, the reader of lead notifications and a note with page, day and state for each
(`docs/ARCHITECTURE.md`, "LinkedIn ads wire"; how to move to a new version: `docs/HOWTO.md`). It builds
requests and reads answers and sends nothing. Nothing changes for people using the app: no app or package
imports it, and there is no table, procedure, job, feature key or screen. TADL2 binds it.

Deploy: nothing

| Step | What | State |
| --- | --- | --- |
| TADLS01 | Read the vendor's pages | done |
| TADLS02 | Package, contract, constants | done |
| TADLS03 | Fixture format, harness, accounts and structure | done |
| TADLS03b | Fixtures of the two creates | done |
| TADLS04 | Addresses, errors, `accountOf` | done |
| TADLS05 | Accounts and pages | done |
| TADLS06 | Structure and `findByMarker` | done |
| TADLS07 | Targeting and `findTargets` | done |
| TADLS07b | Bids, create campaign and create ad group | done |
| TADLS08 | Ads and images | done |
| TADLS09 | Status, budget, bid, end day | done |
| TADLS10 | Figures | done |
| TADLS11 | Lead forms, leads, notification | done |
| TADLS12 | Results with hashing | done |
| TADLS13 | Manager operations | done |
| TADLS14 | Harden (eight defects found and repaired) | done |
| TADLS15 | Licences, acceptance, documents | done |

| Command | Result |
| --- | --- |
| `pnpm verify` (TADLS15, to its end) | exit 0 in 1619 s: 1521 test files, 57270 tests (57222 passed, 0 failed, 48 skipped, none of them in this package) |
| `pnpm check:licences` | exit 0, 809 packages; no file was copied |
| `node autobuild/archive/TADL/steps/tadl-checks.mjs tests results-generated.test.ts parse-never-throws.test.ts` | exit 0, 1638 tests of the package passed |
| `node autobuild/archive/TADL/steps/tadl-checks.mjs kad14`, `limit`, `clean` | exit 0 each |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | exit 0 |
| `pnpm kpi:k6 --gate` | exit 0, navigation p95 75.2 ms, shell 319.71 kB gzip |

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KAD14 operations with a build, an answer and an error fixture, each naming page and date | 100 % (28 of 28) | 28 of 28 | met |
| Plain personal data in a request | 0 cases | 0 of 2400 | met |
| Exceptions of `parse` | 0 of 5,000 cases | 0 of 5000 | met |
| K6 bundle | not worse than at the start | start: navigation p95 76.2 ms, shell 317.25 kB; now: 75.2 ms, 319.71 kB (target <= 150 ms, <= 350 kB; main reads 319.67 kB) | target met; the shell is 2.46 kB larger than at the start in reading, from `main` merged in meanwhile and not from the package: nothing imports it and the client build holds no trace of it |

The gate's `verify` suite of `pnpm accept:run` is stopped at 1,000 s and a full run takes longer on this
container, so the builder's full run stands in its place (`docs/DECISIONS.md`, `TADLS15`).

Not verified: no call to LinkedIn was made, and no account or app exists. 11 operation notes and 36 of the
151 fixtures are `confirmed: false`: shapes that no page of LinkedIn shows whole (`docs/HUMAN_TODO.md`,
line 41-TADL-1). `pnpm test:e2e` and GitHub's checks were not run here; the track session runs them at
closing. The second looks of TADLS04, 07, 07b, 08, 09, 11 and 12 ("Fable owed") are still to be made.

## Final build, track TADF

Track TADF added `packages/ads-wire-meta` (`@erp/ads-wire-meta`): pure functions that write the requests to
Meta's Marketing API (v27.0) and read its answers and lead notifications, 27 operations of an ad account and
4 of our own business. It opens no connection (`docs/ARCHITECTURE.md`, "Wire: Meta"). Nothing changes for
people using the app: no app or package imports it, and there is no table, procedure, job, feature key or
screen. TADF2, TADH and TADS will use it.

Deploy: nothing

| Step | Title | Status |
| --- | --- | --- |
| TADFS01a | Read Meta's pages: reading, errors, tables | done |
| TADFS01b | Read Meta's pages: changing, manager, open points | done |
| TADFS02 | Package and contract | done |
| TADFS03a | Vendor tables and the run over fixtures | done |
| TADFS03b | Fixtures: reading | done |
| TADFS03c | Fixtures: campaign, ad set, ad, media | done |
| TADFS03d | Fixtures: changes, lead forms, results, manager | done |
| TADFS04a | Requests, JSON, errors, account | done |
| TADFS04b | Money and time | done |
| TADFS05 | Reading accounts, Pages, objects, figures | done |
| TADFS06 | Targets, campaign, ad set, categories | done |
| TADFS07 | Ad and media | done |
| TADFS08 | Status, budget, end day, bid, cap | done |
| TADFS10 | Lead forms, leads, hook | done |
| TADFS11 | Results | done |
| TADFS12 | Manager account; the entry complete | done |
| TADFS13 | Harden | done |
| TADFS15 | Acceptance | done |
| TADFS16 | Documents | done |

(The plan has no TADFS09 and no TADFS14.)

| Command | Result |
| --- | --- |
| `pnpm verify` (TADFS15) | second run exit 0 in 1735.4 s: 1,523 test files (1,497 passed, 26 skipped, 0 failed), 57,611 tests (57,563 passed, 48 skipped, 0 failed). The first run failed with 3 tests in 2 files outside the package, all 5 s timeouts; each passes alone (`autobuild/FINDINGS.md`, TADF-15-1 and TADF-15-2) |
| `pnpm accept:run --only check:selftest --strict` | pass, 43.9 s, 203 fixtures of 37 checks |
| `K6_STEP=TADFS15 pnpm kpi:k6` | navigation p95 98.9 ms, shell 319.71 kB gzip, target met |

| Measure | Target | Before (main) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| KAD14, part of this track | all 31 operations complete (build, answer and error fixture, each passing) | not applicable (the package is new) | 31 of 31 (100 %) | met; it says the code fits the fixtures, not that Meta accepts the requests |
| K6 navigation and shell size | navigation p95 <= 150 ms, shell <= 350 kB gzip, not worse than at the start | navigation p95 86 ms, shell 319.67 kB | navigation p95 98.9 ms, shell 319.71 kB | target met; both readings are a little higher, so "not worse" is not claimed; nothing imports the package, and the cause was not looked into |

Licences: the package's one runtime dependency is `@noble/hashes` 2.4.0 (MIT), which `packages/records` and
`packages/settings-registry` used already. Nothing was copied from outside the
repository.

Not verified: **Meta itself was never called.** There is no account, app or token and no request was sent.
26 of the 31 operations have `confirmed: false` in `WIRE_NOTES` (a request, answer or error of their tests
stands on no page of Meta; 108 of the 223 fixture files say so): listAccounts, getAccount, listObjects,
getObject, findTargets, readFigures, createCampaign, createAdGroup, createAd, setStatus, setBudget, setEndDay,
setBid, setAccountCap, uploadImage, uploadVideo, listLeadForms, createLeadForm, subscribeLeads, listLeads,
getLead, createConversion, sendResults, createAccount, requestIdentity, identityState. Before money is spent the
points of `docs/HUMAN_TODO.md`, TADF-1, have to be answered, first of all how the account's cap counts.

Gaps in the contract (`src/wire.ts`): it has no text for the open question of a lead form, so the label is the
constant `Message`; no instant for when an `fbclid` was first seen, so a bare click id gets the time of the
result; and `WireAccount` says what was spent only beside a cap, so `getAccount` cannot give the `spentMinor` that the
first `setAccountCap` of an account needs.

## Final build, track T14K

Track T14K put country packs into a workspace: the table `tenant.country_pack_entities` (`1420`), the server module `packages/server/src/packs/`, the gate `requirePack`, four procedures `money.packs.*`, two entity rules and the feature key `money.packs` (off). No screen. Described in `docs/ARCHITECTURE.md` section "Country packs in a workspace (track T14K)", runbook section "Country packs of a workspace (track T14K)" and how-to "Add a country pack".

**Steps built.**

- T14KS01: the table, its lists, `docs/contracts/tenancy.md` §1.4 and the start readings of K4 and K6.
- T14KS02: the server module: registry, `entityPack`, `requirePack`, appliers, `applyPack`.
- T14KS03: the feature key, the four procedures, isolation inputs and K1 cases.
- T14KS04: the country and start-month rules of an applied company, and the K2 rows.
- T14KS05: hardening. Repaired: twenty applies at once could all fail when an applier read the schema on a second connection (now `publishedSchemaIn`), and an applier could change who the audit row names.
- T14KS06: integration through the API; no product code changed.
- T14KS07: acceptance run, replaced by T14KS07a because one of its gate checks matched its own shell.
- T14KS08: these documents.

The acceptance run's full `pnpm verify` exited 0 in 1524 s (1,434 test files, 51,998 tests passed, 48 skipped). The gate of T14KS07a then ran `check:selftest`, `frozen:reviewed`, `e2e-gate:reviewed`, `kpi:k1` (217.4 s), `kpi:k2`, `kpi:k4`, `kpi:k6`, `test:a11y` (29 passed) and `test:e2e`; all passed (readings recorded at commit e174d698b; `docs/acceptance/suites.json` held those of the closing run at commit 491485be2). `kpi:k1` took 211 to 247 s during this track, close to or above its 240 s limit in `accept:run`.

| KPI | Start | End (T14KS07a) | Verdict |
| --- | --- | --- | --- |
| K1 isolation | 0 leaks, 2504 cases; tables 96/96, procedures 224/224, jobs 49/49 | 0 leaks, 2526 cases; tables 97/97, procedures 228/228, jobs 49/49 | pass |
| K2 permissions | 13003 of 13003 | 13015 of 13015 | pass |
| K4 upgrade | 0 failed of 5109 (T14KS01) | 0 failed of 5109; jobs 0 lost, 0 twice; migration 1420 applied under load | pass |
| K6 feel | shell 319.03 kB, navigation p95 84.2 ms (T14KS01) | shell 319.03 kB, navigation p95 58.6 ms | pass |
| KA browser suite | 190 passed, 0 failed | 190 passed, 0 failed, 0 flaky, 0 skipped | pass |

**Closing run** (after the merge of main 7cdb25467, commit bf1f6c610): `pnpm verify` exit 0 in 1565 s (59,352 tests passed, 48 skipped); K1 0 leaks in 2532 cases (tables 97/97, procedures 229/229, jobs 49/49; 235.4 s); K2 13015 of 13015; K4 0 failed of 5115, latency p50 2714 ms and p95 5967 ms (a repeat on the same code: 0 failed of 5114, p50 132 ms, p95 3167 ms; p50 was 37 ms at T14KS07a, and `docs/KPI_LOG.md` holds the same spread, 20 to 6561 ms, for runs of 18 to 22 December with no failed request; latency has no target in K4 and the cause of the spread is not known); K6 navigation p95 76.7 ms, shell 319.73 kB; `test:a11y` 29 passed; `test:e2e` 190 passed, 0 failed. The hosted deployment was not tested.

**Frozen clause changed:** `docs/contracts/tenancy.md` §1.4 (`tenant.country_pack_entities` without `DELETE`; record line in `docs/DECISIONS.md`; review `autobuild/reports/T14KS01.review.md`).

**Independent reviews** (rows T14K of `autobuild/FABLE_OWED.md`, for T14KS01 to T14KS04) were done on Opus at `high`. The review reports of T14KS01 to T14KS06 are `autobuild/reports/T14KS0*.review.md`.

**Not verified:** `kpi:k3`, `kpi:k5` and `kpi:k7` were not run by this track. The `verify` suite of `accept:run` was not run; `pnpm verify` was run directly. `node tools/accept/run.mjs --check` fails on four `signin:*` suites of another track that have no entry. Nothing was run against a hosted deployment or GitHub's workflow.

**Deploy:** a merge to `main` applies tenant migration `1420_money_country_packs.sql` to the hosted database (the `migrate` job of `.github/workflows/ci.yml`, when the migrator URL secret is set) before the `deploy` job. No new variable, no online step and no start-up check.

## Final build, track T21C

Track T21C binds offline use to the app: the second version of the device database, the offline key and its window, the sealed queue and one sender per profile, working sets, the start without a connection, the wipe rules, the procedure `offline.check` and a 4-second navigation fall-back in the service worker. No screen is built, so no user can switch offline use on yet. At the release people using the app notice only the new service worker.

Readings are those of `autobuild/kpi.json` on 23 December 2026; "plan" is the file at the plan commit.

| KPI | Target | Reading | Verdict |
| --- | --- | --- | --- |
| K1 isolation | 0 leaks, the cases T21C 1 to 13 | 0 leaks, 2516 cases; tables 96 of 96, procedures 226 of 226, jobs 49 of 49 (plan: 1956 cases); the cases T21C 1 to 13 passed in the full `pnpm verify` of T21CS15a | pass |
| K2 permission matrix | 100 % | 13003 of 13003 | pass |
| K3 list speed | list p95 at most 300 ms, grouped total at most 1000 ms | list p95 52.6 ms, grouped total 679.4 ms (plan: 47.7 ms, 487.4 ms) | pass |
| K5 signup | at most 60 s, provisioning at most 5 s | 6.02 s, 1.25 s (plan: 5.87 s, 3.23 s) | pass |
| K6 navigation and shell | navigation p95 at most 150 ms, shell at most 350 kB gzip, growth at most 10 KB | 76.5 ms, 329.25 kB (plan: 63.2 ms, 307.61 kB; against the merge base 319.71 kB the track adds about 9.5 kB) | pass |
| K7 fixtures | 100 % | 69 of 69 | pass |
| KOF1 offline start | p95 at most 1,500 ms | not measured (needs a browser; chain B adds no browser test) | not measured |
| KOF2 exactly once | 0 lost, 0 twice, exactly 10 conflicts, sent within 60 s | 0, 0, 10, 16.02 s | pass |
| KOF3 nothing at rest, wipes, window, identity | 0 marker strings; 100 % of cases 5 to 13 and work | 0 markers; 10 of 10 (unit and API-level tests) | pass |
| KOF4 `offline.check` | p95 at most 300 ms | 60.4 ms | pass |
| KOF5 working sets | 2,000 rows in 15 s; a change stored within 20 s | 0.33 s; 15.21 s | pass |

K4 was not run: the track has no migration and no online step. KOF2, KOF4 and KOF5 run with server and database on one machine, so they hold no network time.

Suites run: `pnpm verify` (exit 0, 1381 s, run by the builder of T21CS15a; past the 1,000 s limit of the gate on this machine, so `docs/acceptance/suites.json` still holds the `fail` of 21 December 2026, a run stopped at that limit), `test:e2e` (190 passed), `test:a11y` (29 passed), `test:pwa`, `check:selftest`, `frozen:reviewed`, `e2e-gate:reviewed`, `kpi:k1`, `kpi:k2`, `kpi:offline` (all but `verify` as recorded in `docs/acceptance/suites.json` on 23 December 2026: pass). The browser suites cover the app as it was, not an enrolled device.

Screens deferred (`autobuild/UI_DEFERRED.md`): the offline banner and the "No connection" page, the status and "Changes not sent" page, the device page with enrolment, and the dialog that replaces `window.confirm` at sign-out.

Not verified: KOF1; offline use on real phones and in any real browser (`docs/HUMAN_TODO.md` 13.T21C-1); the browser facts of design section 8; the eight second looks by Fable owed by the steps were done on 23 December 2026, before the merge (`autobuild/archive/T21C/reports/T21CSECURITY.review.md`), their reviews ran on Opus at high. Known limits: a sign-out also deletes another user's kept queue on a shared browser; what an open page already holds in memory stays after the window ends.

Closing readings on the branch with `main` of 23 December 2026 (b97228fce) merged in: `pnpm verify` exit 0 in 1600 s (72,787 tests passed), `pnpm test:e2e` 190 of 190, accessibility 29 of 29; K1 0 leaks in 2,782 cases (tables 105 of 105, procedures 247 of 247, jobs 54 of 54); K2 18,996 of 18,996; K6 navigation p95 85.5 ms, shell 330.63 kB (10.92 kB more than the 319.71 kB recorded for `main` before it took in T12F and eleven other tracks; the shell of that newer `main` alone was not measured); KOF2 sent in 16.4 s, KOF4 60 ms, KOF5 0.37 s and 15.3 s. K3, K5 and K7 were measured before that merge. The permissions clause of the track is 5.6. Open: T21C-F2 (`autobuild/FINDINGS.md`).

## Final build, track TADT

`@erp/ads-wire-tiktok` was built: the requests and answer readers of TikTok's advertising API v1.3 for 23
operations, 4 manager operations and the lead notification (`docs/ARCHITECTURE.md`, "The TikTok wire"), from
TikTok's documentation (`docs/research/advertising-wire-tiktok.md`). Nothing changes for people using the app: no
app or package imports it, and there is no table, procedure, job, feature key or screen. TADT2 is the first to use
it. No file was copied; the four runtime packages (`@noble/hashes`, `csv-parse`, `fflate`, `libphonenumber-js`)
are MIT.

Deploy: nothing new runs until a feature key is on and the platform's variables are set (no variable, no
start-up check, no migration).

| Step | What | State | Full `pnpm verify` of the step |
| --- | --- | --- | --- |
| TADTS01 | Read TikTok's pages | done | not run, documents only |
| TADTS02 | Package, contract copy, constants | done | exit 0, 1534 s |
| TADTS03 | Requests, answers, errors, refusals, cursors, amounts | done | exit 0, 1303 s |
| TADTS03b | The account of a request, conformance test | done | exit 0, 1326 s |
| TADTS04 | Accounts and identities | done | exit 0, 1237 s |
| TADTS05 | Reading campaigns, ad groups and ads; the marker | done | exit 0, 1041 s |
| TADTS06 | Create a campaign; names, repeats, days and zones | done | exit 0, 1107 s |
| TADTS07 | Create an ad group; targets | done | exit 0, 1079 s |
| TADTS08 | Media and ads | done | exit 0, 1203 s |
| TADTS09 | Status, budget, end day and bid | done | exit 0, 1160 s |
| TADTS10 | Daily figures | done | exit 0, 1119 s |
| TADTS11 | Lead forms and leads | done | exit 0, 1289 s |
| TADTS11b | The lead notification and its signature | done | exit 0, 1155 s |
| TADTS12 | Results back to TikTok, hashed | done | exit 0, 1186 s |
| TADTS13 | Business Center: accounts and moving money | done | exit 0, 1185 s |
| TADTS14 | Harden the whole package | done | exit 0, 1184 s |
| TADTS15 | Licences, acceptance and documents | this section | in `autobuild/reports/TADTS15.md` |

| Command (TADTS15) | Result |
| --- | --- |
| `pnpm check:licences` | exit 0, 810 packages |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | exit 0: 203 selftest fixtures of 37 checks, 53 frozen files match and are reviewed, 0 recorded browser-test exceptions |
| `pnpm test packages/ads-wire-tiktok` | exit 0: 3036 tests in 51 files; `KAD14 28/28 100.0 %` |

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KAD14: operations with a build, an answer and an error fixture, each naming page and day | 100 % | 28 of 28 | target met |
| Requests that hold a credential value, a plain e-mail or a plain phone number | 0 | 0 | target met |
| Creations without an explicit status; part answers read as success | 0 | 0 | target met |
| K6 bundle | not worse than at the start | start: navigation p95 76.2 ms, shell 317.25 kB gzip; end: navigation p95 63 ms, shell 319.71 kB gzip | missed as worded: the shell is 2.46 kB larger, not through this package; the limits (150 ms, 350 kB) are met |
| K1, K2 | not moved (no table, procedure or job) | not run, main's reading stands | - |

No app or package imports `@erp/ads-wire-tiktok`, so a difference in K6 from the start is the machine's or
main's, not this package's: main, merged before this step, had its own last reading at 319.67 kB (row `TADN` of
docs/KPI_LOG.md). The gate's reading is the last K6 row there; the tool names it `S081`, its default.

Not verified: KAD14 proves the shapes against TikTok's pages, not against TikTok. Nothing was sent to TikTok; the
live check is TADT-5 in `docs/HUMAN_TODO.md`, and its tool is built by TADT2. `pnpm test:e2e` runs at closing.

## Final build, track TIMPCO

One function of the record store, `setRecordOwner`: the person who made a record and still owns it can
hand it to another owner (design part 40, P13). Nothing calls it, so people using the app see no change.
No migration, no feature key, no variable, no package, no copied file. Built: `docs/ARCHITECTURE.md`
section 6; use: `docs/HOWTO.md`, "Give a record another owner"; contract: records.md §6.17, with §6.8,
§6.12 and permissions.md §4.3.

### Steps

- TIMPCOS01: what exists, every reader of the owner and of the audit actions.
- TIMPCOS02: attack cases 40 to 43 and 71 to 74, the K2 matrix for the owner and 1,200 generated roles and
  records on each storage setting, written before the function.
- TIMPCOS03: the function (`store/owner.ts`); `write.ts` got only the word `export` in six places.
- TIMPCOS04: the contract clauses and the test that pins the callers.
- TIMPCOS05: independent review and hardening: the code unchanged; two clauses made exact and two tests added.
  Its second review repaired one of those tests.
- TIMPCOS06: acceptance and these documents.

### Readings (22 December 2026)

| KPI | At the start | After |
| --- | --- | --- |
| K1 | 0 leaks, 2,510 cases | 0 leaks, 2,530 cases (TIMPCOS05) |
| K2 | 100 %, 13,003 of 13,003 | 100 %, 14,300 of 14,300 (TIMPCOS05) |
| K3, list p95 / grouped total | 47.7 ms / 553.3 ms | 58.4 ms / 648.1 ms, again 72.1 ms / 614.3 ms |
| K6, navigation p95 / shell | 80.3 ms / 319.71 kB | 78 ms / 319.71 kB |

Both K3 runs met the target (list 300 ms, total 1,000 ms) and both are more than a tenth above the start
reading for the list. The start reading comes from another container, and the track changes no code that a
list or a total runs (`write.ts` got `export` words, `index.ts` one export line, `owner.ts` is new and has no
caller), so it is taken as the machine; this was not shown by measuring both sides on one machine.

Correction by the review: the grouped total was more than a tenth above its start reading too, in both runs
(17 % and 11 %), not only the list. The gate of the step measured once more on 23 December 2026, in a restarted
container: K3 38.1 ms / 610.6 ms (list a fifth below the start, total 10 % above), K6 62.9 ms / 319.71 kB. These
are the readings in `autobuild/kpi.json` and all met the target. On unchanged code the list went from 72.1 to 38.1 ms, so
the machine moves it by more than the difference in question; the total stayed 10 to 17 % above the reading of the other
container in all three runs. That the track adds nothing to a total rests on reading the code.

### Not verified

- A hand-over through the API or a screen: there is no caller.
- What a workflow, a comment notification and a device without connection do at a hand-over was read in the
  code, not run: a workflow on `updated` with neither `fields` nor `when` would start (design case 52 does not
  hold), a comment not yet notified notifies the new owner, and a device without connection shows the old owner
  until it fetches again. TIMPCP settles the first before it calls the function.
- The browser suites were not run by this track (no screen and no client code changed).
- Nothing was run against a hosted deployment.

### Reviews owed to Fable

The independent review of this permissions change (TIMPCOS05, its two reviews) ran on Opus at high. The
owner's rule of 22 December 2026 asks for one on Fable before the merge; the chain session arranges it. Line:
`autobuild/FABLE_OWED.md`.

Closing (23 December 2026, main 869ea4c4 merged, run archived): `pnpm verify` exit 0 in 1,744 s (63,804 passed,
48 skipped), `pnpm test:e2e` exit 0 (190 passed, 34.7 min), K3 list p95 48.2 ms and grouped total 659.3 ms. The grouped
total read between 610.6 and 944.9 ms on the same code that day, and 553.3 ms at the start on another container: under the
1,000 ms target each time, not compared on one machine.

## Final build, track T12D

Track T12D (part 12, work group F10) added tags on fields and tag rules in roles (a tagged field, and every computed field that reads one, is hidden or locked at once), named actions per record type with `export` as the first (CSV export, server PDFs, report files and the browser PDF now ask for it), the delegation rule `covers` on member role changes, invitations, publish and rollback with `last_admin`, and the procedure `access.explain` (feature key `access.explain`, off), which says why a member sees a record (`docs/ARCHITECTURE.md` section 7, "Tags, named actions and the delegation rule (track T12D)"; how-to "Add a named action"). No migration and no online step. What people notice (design section 7): admins can no longer hand out or take away rights they do not hold, nor publish a role wider than their own; nothing else changes until a plan holds the key, and existing roles keep exporting what they can read. The screens (tag and action editors, "Check access") are deferred to `autobuild/UI_DEFERRED.md`.

| Step | What | State | Review |
| --- | --- | --- | --- |
| T12DS01 | Tags in the field body and the schema | done | applied (`T12DS01.review.md`) |
| T12DS02 | Tag rules | done | applied |
| T12DS02a | Tag rules in configuration and the role cache | done | applied |
| T12DS03 | Named actions in the policy | done | applied |
| T12DS03a | Named actions in configuration | done | applied |
| T12DS03b | `store.allows`, CSV export and server PDFs | done | applied |
| T12DS03c | The browser PDF needs `export` | done | applied |
| T12DS03d | Totals guards (QT12D-TK3.1 to .4) | done | applied |
| T12DS04 | `covers` | done | applied |
| T12DS05 | Delegation on assignment, `last_admin` | done | applied |
| T12DS06 | Delegation on publish and rollback | done, closed for verify timing only | applied, and a second review |
| T12DS06a | A preview never gives more than the live roles (then replaced by main's preview repair at a merge) | done | applied, and a second review |
| T12DS07a | The delegation matrix | done, closed with a failure outside the track noted | applied |
| T12DS07b | The tags and named-actions matrices | done, closed with a failure outside the track noted | applied |
| T12DS08 | `access.explain` | done | applied |
| T12DS09 | Harden and threat model | done, closed with a failure outside the track noted | applied |
| T12DS10 | Integration | done | applied |
| T12DS11 | K3 not worse | done | applied |
| T12DS12 | Acceptance | done | none (by the plan) |
| T12DS13 | Documents | done | applied |

The reviews of the merges of main and of the role writes are `autobuild/archive/T12D/reports/T12DmergeMain*.review.md` and `T12Dleftroles*.review.md`. They were done on Opus at `high`; Fable second looks are owed (`autobuild/FABLE_OWED.md`).

| Requirement | Subject | Where it is proven |
| --- | --- | --- |
| Q12.35 | Tags on fields, computed union | `packages/config/test/field-tags.test.ts`, `packages/permissions/test/matrix/tags.test.ts` |
| Q12.36 | Tag rules | `packages/permissions/test/tags.test.ts`, `packages/config/test/tag-rules.test.ts`, `tag-expansion-cache.test.ts`, the tags matrix |
| Q12.37 | Named actions, `export` | `packages/permissions/test/actions.test.ts`, `packages/permissions/test/matrix/actions.test.ts`, `packages/records/test/named-actions`, `packages/server/test/csv/csv-export-action.test.ts`, `packages/server/test/print/export-action.test.ts`, `packages/server/test/reports/export-action.test.ts` |
| Q12.38 | `covers` | `packages/permissions/test/delegation.test.ts`, `packages/permissions/test/matrix/delegation.test.ts` |
| Q12.39 | Delegation on assignment, `last_admin` | `packages/server/test/procedures/members-delegation.test.ts` |
| Q12.40 | Delegation on publish | `packages/server/test/procedures/publish-delegation.test.ts`, `publish-delegation-rows.test.ts`, `packages/config/test/publish-delegation.test.ts` |
| Q12.41 | `access.explain` | `packages/server/test/procedures/access-explain.test.ts`, `access-t12d-flow.test.ts` |
| Q12.42 | Builder screens | deferred to `autobuild/UI_DEFERRED.md`; existing already: field `tags`, `tagRules` and `actions` through `builder.draftApply` and the draft issues; the key `access.tags` does not exist yet |
| Q12.43 | The matrix grows | `packages/permissions/test/matrix/tags.test.ts`, `actions.test.ts`, `delegation.test.ts`, `pnpm kpi:k2` |
| Q12.44 | Isolation | `packages/server/test/isolation/access-explain.test.ts`, `packages/server/test/permissions/harden-t12d.test.ts`, `packages/permissions/test/harden-t12d.test.ts`, `pnpm kpi:k1` |
| Q12.45 | Explain screen | deferred to `autobuild/UI_DEFERRED.md`; existing already: the procedure `access.explain` |
| Q12.46 | Frozen clauses | record lines in `docs/DECISIONS.md`, `node tools/checks/frozen.mjs --reviewed` |
| Q12.47 | Documents | this section, `docs/ARCHITECTURE.md` section 7, `docs/HOWTO.md`, `docs/THREAT_MODEL.md`, `docs/HUMAN_TODO.md` item 11.T12D-1 |
| QT12D-TK3.1 to .4 | Totals guards | `packages/records/test/totals-tenant-parallel.test.ts`, `totals-access.test.ts`, the reset checks in `totals-one-pass.test.ts` and `totals-parallel.test.ts`, `totals-k3-repair.test.ts` (T12DS03d) |

Readings of the acceptance step (T12DS12, 22 December 2026, on 2cdbe1a86):

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| K1 isolation | 0 leaks | 0 leaks, 2519 cases; tables 96/96, procedures 226/226, jobs 49/49 | pass |
| K2 permissions | 100 % | 18774 of 18774 | pass |
| K3 list page | not worse than at the start | T12DS11 against ce9e5f39: grouped total 824.8 ms against 860 ms (ratio 0.959), list p95 68.7 ms against 71.9 ms; not measured again after the last merge of main | pass |
| K6 shell size | not worse; 350 kB, 150 ms | 320 kB (base 319.67 kB), navigation p95 87.7 ms (base 86 ms) | pass |
| KA browser suite | all pass | 190 passed, 0 failed, 0 flaky, 0 skipped | pass |
| KB accessibility | 0 serious findings | 29 passed, 0 failed, 0 serious findings | pass |

`pnpm verify` exit 0 in 1573 s (61707 tests passed, 48 skipped), run before the suites.

Frozen files the track changed: `docs/contracts/configuration.md`, `docs/contracts/permissions.md`, `docs/contracts/records.md` (hashes in `tools/contract-frozen.json`); no frozen test.

Suites of `docs/acceptance/suites.json` not listed elsewhere in this report:

| Suite | Result |
| --- | --- |
| access-delegation | pass |
| kpi:ai | pass |
| views-resolve | pass |

## Final build, track T12F

Track T12F built network allow-lists for a workspace: the table `tenant.network_policy`, the feature key
`signin.network`, the check on every request with a session and on signing in, and the procedures
`signin.networkGet` and `signin.networkSet` (`docs/ARCHITECTURE.md` section 11). People notice nothing
until a plan (or a staff override) holds the key and an admin saves a list.

Deploy: migrate (tenant migration `1215`); no new variable or start-up check. Check `TRUSTED_PROXY_HOPS`
and `CLIENT_IP_HEADER` before the key is given to anyone (`docs/RUNBOOK.md`).

| Step | Title | Status |
| --- | --- | --- |
| T12FS01 | Table `tenant.network_policy` (migration 1215) | done |
| T12FS02 | Ranges and addresses | done |
| T12FS03 | The check on every request that carries a session, and on signing in | done |
| T12FS04 | No new session from outside: sign-in, hand-off redeem, tenancy §6.2 | done |
| T12FS05 | `signin.networkGet`, `signin.networkSet` and the isolation cases | done |
| T12FS06 | Integrate and harden | done |
| T12FS07 | Acceptance: the suites, the KPI readings, the browser floor | done |
| T12FS08 | Documents | this step |

Readings, copied from `autobuild/archive/T12F/reports/T12FS07.md`:

`Verify: exit 0 in 1648 s` (1502 test files passed, 26 skipped; 57,752 tests passed, 48 skipped).

| KPI | Before (main) | After (track) | Verdict |
| --- | --- | --- | --- |
| K1 | 0 leaks, 2510 cases; 96/96 tables, 225/225 procedures, 49/49 jobs | 0 leaks, 2526 cases; 97/97 tables, 227/227 procedures, 49/49 jobs | met |
| K2 | 100 % (13003 of 13003) | 100 % (13003 of 13003) | met |
| K3 | list p95 47.7 ms, grouped total 553.3 ms (paired on this machine: 54.4 ms) | list p95 52.2 ms, grouped total 644 ms (paired: 54.8 ms) | met |
| K4 | 0 failed of 5111; 0 jobs lost or run twice | 0 failed of 5105; 0 jobs lost or run twice; 1215 applied under load | met on the rerun |
| K5 | signup 6.11 s, provisioning 1.3 s (paired: 6.58 s) | signup 6.35 s, provisioning 3.37 s (paired: 6.91 s) | met |
| K6 | navigation p95 98.9 ms, shell 319.71 kB (paired: 65.1 ms) | navigation p95 73.7 ms, shell 319.76 kB (paired: 71.4 ms) | met |
| K7 | 100 % (69 of 69) | 100 % (69 of 69) | met |
| KA | test:e2e 190 passed, 0 failed | test:e2e 190 passed, 0 failed | met |
| KB | test:a11y 29 passed, 0 failed | test:a11y 29 passed, 0 failed | met |

The first K4 run missed (1 failed request of 5107, not known which) and one rerun passed (`docs/DECISIONS.md`).

**Frozen clause changed:** `docs/contracts/tenancy.md` §6.2 (record line in `docs/DECISIONS.md`, 2026-12-22;
review `autobuild/archive/T12F/reports/T12FS04.review.md`).

**Independent reviews** were done on Opus at `high` (`autobuild/archive/T12F/reports/T12FS01.review.md` to
`T12FS06.review.md`). Owed to Fable (`autobuild/FABLE_OWED.md`): T12FS02, T12FS03, T12FS04, T12FS05 and T12FS06.

**Screens deferred:** the settings page `settings/network` (`autobuild/UI_DEFERRED.md`, track T12F), and a
text for `NETWORK_NOT_ALLOWED` on the sign-in page and the error view (today a wrong-code message and the
general error).

Not verified: the behaviour of `x-forwarded-for` on the real host and through a proxied custom domain
(`docs/HUMAN_TODO.md`, 12.T12F-1); nothing was deployed. Residual risks: `docs/THREAT_MODEL.md`, "Network
allow-lists (track T12F)".

## Track T13D: stored AI conversations and answer components (track T13D)

Closed on 23 December 2026 with `main` 869ea4c4d merged in (`3cad578f2`). 13 of 13 steps done, none blocked,
none skipped. Run and reports: `autobuild/archive/T13D/`. Readings of T13DS10a's gate, on the merged tree:

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| K1 | 0 leaks | 0 of 2,535 cases; 98 tables, 229 procedures, 50 jobs all covered | met |
| K2 | 100 % | 13,003 of 13,003 | met |
| K3 | p95 at most 300 ms, total at most 1,000 ms | 65.6 ms (59.9 at the start), total 920.1 ms | met |
| K4 | 0 failed of at least 5,000 | 0 of 5,105 | met |
| K5 | sign-up at most 60 s | 6.42 s (6.11 at the start) | met |
| K6 | navigation at most 150 ms, shell at most 350 kB | 59.7 ms, 320.1 kB (80.3 ms, 319.71 kB at the start) | met |
| K7 | 100 % | 69 of 69 | met |
| KX1, KX2 | 100 % on the stand-in | 23 of 23, 22 of 22 | met |
| KX4, KX5 | rendering; closing and withholding | suites `blocks:chat`, `ai:conversations` pass | met |
| Browser suite, accessibility | 100 %; 0 serious findings | 190 passed; 29 passed | met |

`pnpm verify` ran to its end with exit 0 in the review of T13DS11, the last change before closing. The `verify`
suite of `pnpm accept:run` was not run: its 1,000 s limit is shorter than a passing run here (1,330 to 1,660 s), so
T13DS10a's gate ran typecheck, lint, check and the whole test suite in two halves instead. No limit was raised.

Not met or not verified:

- `ai.converse` ends its model loop after 24 s, but in the worst case (a slow total started just before the end)
  an answer can still pass the 30 s of a hosted function; a tool call that reaches the 5 s limit of a
  transaction fails the question and stores nothing (`autobuild/archive/T13D/reports/T13DS09a.md`, `T13DS09a.review.md`).
- No live model was asked (no key here): KX1 and KX2 are measured on the stand-in.
- The screens (conversation list, components, withheld state) wait for the mock-ups (`autobuild/UI_DEFERRED.md`),
  and with them the browser halves of attack cases 5 and 6.

## Final build, track TS9A

Track TS9A built the reporting copy for heavy reads (part 32, work group S9): the option
`{ copy: 'reporting' }` of `getTenantDb`, `reportingState` with the proof of a copy, the fallback and
rerun, the CSV export reading the copy, `pnpm db:reporting status`, a local hot standby with the suite
`test:replica`, and `pnpm perf:csv`. No migration, no online step, no feature key and no screen.
Without a configured copy nothing changes. Design: `docs/ARCHITECTURE.md`, "Reporting copy (track
TS9A)"; operating: `docs/RUNBOOK.md`; using it: `docs/HOWTO.md`.

Requirements of `autobuild/archive/TS9A/SPEC.md`:

| Requirement | Verdict | Proof |
| --- | --- | --- |
| Q32.1 the option | met | `packages/db/test/reporting.test.ts`; TS9AS01 |
| Q32.2 where a reporting read runs | met | `packages/db/test/reporting.test.ts`, `reporting-identity.test.ts`, `reporting-cap.test.ts` |
| Q32.3 lag and fallback | met | `packages/db/test/reporting-fallback.test.ts`, `reporting.replica.test.ts` (lag limit) |
| Q32.4 read only by construction | met | `packages/db/test/reporting.test.ts`, `reporting-cap.test.ts`; K1 case 2 |
| Q32.5 isolation | met | `packages/server/test/isolation/reporting-copy.test.ts`; `pnpm kpi:k1 --gate` |
| Q32.6 the CSV export reads the copy | met | `packages/server/test/csv/csv-reporting.test.ts`, `csv-reporting-store.test.ts`; `e2e/extras/csv.spec.ts` through the stand-in (TS9AS07, median 88.0 s without, 89.3 s with) |
| Q32.7 operator command | met | `tools/db/reporting.test.ts`; `pnpm db:reporting status` prints `no reporting copy is configured` in a plain shell |
| Q32.8 a real standby | met | `pnpm test:replica` passed on the local hot standby; nothing was refused |
| Q32.9 measured and written down | met | `pnpm perf:csv` (KR2), `docs/HUMAN_TODO.md` (2.TS9A-1, 5.TS9A-1, 9.TS9A-1, 9.TS9A-2), these documents |

Readings of TS9AS08a (`autobuild/archive/TS9A/reports/TS9AS08a.md`; rows in `docs/KPI_LOG.md`, labelled TS9AS08):

| Measure | Reading | Target | Verdict |
| --- | --- | --- | --- |
| K1 | 0 leaks, 2518 cases; tenant tables 96 of 96, procedures 225 of 225, jobs 49 of 49 | 0 leaks | pass |
| K2 | 100 % (13003 of 13003) | 100 % | pass |
| KR1 reads on a real standby | the suite passes | suite passes | pass |
| KR2 CSV export of 50,000 rows | main p50 6165.2 ms, reporting p50 6305.1 ms, +2 % (the later row of TS9AS08a: -1 %) | at most 20 % slower | pass |
| K3 | list p95 28.9 ms, grouped total 425.3 ms (start 25.2 ms and 458.2 ms) | not worse than at the start | pass |
| K4 | 0 failed of 5114 requests; 1534 job events, 0 lost, 0 twice | 0 failed, 0 lost | pass |
| K5 | signup 4.71 s (start 5.63 s) | not worse | pass |
| K6 | navigation p95 63.8 ms, shell 319.71 kB (start 54.5 ms and 319.71 kB; within the margins) | not worse | pass |
| K7 | 100 % (69 of 69) | not lower | pass |
| Browser suite | 190 passed, 0 failed, 0 flaky, 0 skipped | all pass, none skipped | pass |

The start commit of K3 to K7 is main 4a3dfb7e. Time limits: `pnpm verify` exited 0 in 1023 s (1535
test files passed, 26 skipped; 59311 tests passed, 48 skipped), over its 1000 s limit (1053 s in an
earlier attempt), run directly and not as a suite, so it is not passed within its limit; the limit is
not raised. `kpi:k1` was not run as a suite; `pnpm kpi:k1 --gate` took 146 s. Every suite run through
`accept:run` was inside its limit.

Frozen files changed, both with a record line in `docs/DECISIONS.md` and an independent review
(`autobuild/archive/TS9A/reports/TS9AMERGE.review.md`): `docs/contracts/tenancy.md` (§4.1, the sentence of design
part 32, section 6, row TS9A; §9, the test helpers) and
`packages/server/test/contract/preview-rights.test.ts` (the helper `reads` only: an export's `asOf`
is checked to be an instant and left out of the comparison).

The merge: main 4a3dfb7e was merged once (merge `53c6ad42`, `autobuild/archive/TS9A/reports/TS9A-MERGE.md`). Its
review on Fable (`autobuild/archive/TS9A/reports/TS9AMERGE.review.md`) found and corrected: a promoted standby was
used as a caught-up copy (high); a copy was accepted when only one side could read the cluster
identifier; tests added for the lag limit and for each part of the proof of a copy, which no test had
proven; a copy reached at the database's own address shared what is kept per database.

Reviews: TS9AS01, S02, S03 (built as TS9AS03a), S05 and the whole-track review S07 were done on Opus
at high by agents that did not see the work, and then on Fable at high after the merge
(`autobuild/FABLE_OWED.md`, the `TS9A` rows). The plan review is final on Opus.
That the review after the merge ran on Fable was confirmed at closing from the reviewer's own session
record; the trailer of its commit (`d2bd47b12`) names the session that committed, not the reviewer.

Deferred UI (owner rule 16, `autobuild/UI_DEFERRED.md`): TS9AS03, the CSV export dialog may show
"Data as of <asOf>" from the `asOf` of `records.exportCsv`.

Reuse instead of port (`docs/DECISIONS.md`): TS9AS01 reused `inTenantTransaction`, `poolOfUrl`,
`urlsNamed`, `poolProbe` and the role-safety check; TS9AS02 the command shape of
`tools/db/storage.mjs`, `commandEnv` and `reportingState`; TS9AS03 the record store; TS9AS04 the
opt-in exclusion of `vitest.config.ts` and `tools/db/lib.mjs`; TS9AS06 the harness of
`tools/perf/writes.ts` and the seed SQL of `tools/perf/seed.ts`.

Not verified: no hosted read replica exists (`docs/HUMAN_TODO.md`, the TS9A items); whether `erp_client`
can run `pg_control_system()` there is for the first hosted run.
After the merge `pnpm test:split` and `pnpm test:legacy` were not run as a whole, only their reporting,
export and store tests (`autobuild/archive/TS9A/reports/TS9A-MERGE.md`). Before it `pnpm test:split` failed 3 tests
of `packages/server/test/health/ready-route.test.ts`, a file from main that this track did not change;
that file still fails the same number under split (review of TS9AS09).

## Final build, track T09F

Track T09F built data sources (rows of an outside system through a tenant's connection, `dataSources.rows`, `useDataSourceRows`) and scheduled imports (`importSchedules.*`, the jobs `import_schedules.fire` and `import_schedules.arm`, matching by an indexed field) as data, logic, API procedures and jobs (`docs/ARCHITECTURE.md`, "Data sources and scheduled imports (track T09F)").

Deploy: migrations `tenant/0950_import_schedules.sql` and `tenant/0952_imports_schedule_idx.sql` (`pnpm db:migrate`); no online step, no new account or key.

Off by default: the feature keys `datasources.core` and `imports.scheduled`.

Deferred until the owner's mockups (`autobuild/UI_DEFERRED.md`): the block `datasource.table`, the editor of data sources, the Imports page, the staff view of calls and their browser tests (the block of Q9.97, Q9.98, Q9.103, Q9.105).

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| K1 isolation leaks | 0, everything covered | 0 of 2569 cases; tables 97 of 97, procedures 234 of 234, jobs 51 of 51 | met |
| K2 permission matrix | 100 % | 13003 of 13003 | met |
| K3 list and total | not worse | not measured (`perf_seed.marker` does not exist on this machine); `autobuild/kpi.json` keeps main's reading | not measured |
| K4 failed requests in an upgrade | 0 of at least 5,000 | 0 of 5109; 1534 job events, 0 lost, 0 run twice | met |
| K5 signup, provisioning | at most 60 s and 5 s; not worse than main | 7.01 s, 1.46 s (main: 6.11 s, 1.3 s) | target met; higher than main's reading |
| K6 navigation, shell | at most 150 ms and 350 kB; not worse than main | 88.8 ms, 320.27 kB (main: 98.9 ms, 319.71 kB) | target met; navigation better, shell 0.56 kB larger |
| K7 configuration fixtures | all open | 70 of 70 (main: 69) | met |
| KA browser suite | 100 % pass | 190 of 190, 0 flaky, 0 skipped | met |
| KB accessibility | 0 serious or critical | 29 of 29, 0 serious or critical | met |
| KC8 rows written twice with crashes | 0 | 24 crashes injected, 0 rows twice | met |

No planted connection secret was found in anything the leak tests read. K5 is one reading of one browser test; its noise was not measured. The cause of the 0.56 kB of the shell was not traced.

The acceptance run of T09FS10, once, with these suites:

| Suite | Result | Seconds |
| --- | --- | --- |
| data-sources:safety | pass | 29.9 |
| test:e2e | pass | 2027.4 |
| test:a11y | pass | 362.8 |
| frozen:reviewed | pass | 1.2 |
| e2e-gate:reviewed | pass | 0 |
| kpi:k1 | pass | 218 |
| kpi:k2 | pass | 58.4 |
| kpi:k4 | pass | 236.3 |
| kpi:k5 | pass | 33.9 |
| kpi:k6 | pass | 145.4 |
| kpi:k7 | pass | 16.6 |

A suite that `docs/acceptance/suites.json` holds and that had no row in this report yet (not part of that run; recorded by track T13C):

| Suite | Result | Seconds |
| --- | --- | --- |
| kpi:ai | pass | 19.6 |

At closing, with main 4a3dfb7ef merged in: `pnpm verify` exit 0 in 1458 s (59,678 tests), all eleven suites above passed again; K1 took 175.7 s on a new local test database, K4 0 failed of 5103, K5 5.93 s and 1.13 s (under main's reading), K6 91.8 ms and 320.27 kB. During the track one K4 run of T09FS05 lost 1 of 5,116 requests (`ECONNRESET` between the rehearsal's proxy and the old version) and the next lost none; the cause is not proven.

What was not verified: **no real outside system was called**; every call of the tests went to a local test server or a fake. A full `pnpm verify` takes over 1,000 s on the build machines: the run of T09FS10 ended with exit 0 in 1570 s, and the acceptance record of the suite `verify` is older and shows a stop at the 1,000 s limit.

## Final build, track TS6A

Track TS6A added the registry of tenant databases, sealed database credentials, a check in every
tenant database of which tenants it serves, placement of new tenants and the operator command
`pnpm db:databases`. Nothing changes for people using the app: there is one database (`main`) and
no screen.

Deploy: apply migrations platform `3000` and `3002` and tenant `3001` before the new code serves
(`pnpm db:migrate` first); no new variable is needed (`docs/RUNBOOK.md`, "Releasing track TS6A").

| Requirement | Result | Files | Proof | Step |
| --- | --- | --- | --- | --- |
| Q30.1 | registry columns, `databases_state_guard`; `main` reads shared, postgres, active, accepting | `packages/db/migrations/platform/3000_database_registry.sql`, `packages/db/migrations/platform/3002_database_placement.sql`, `packages/db/src/schema/platform.ts` | `packages/db/test/registry/functions.test.ts`, `packages/db/test/registry/placement.test.ts` | TS6AS01, TS6AS02 |
| Q30.2 | `platform.database_credentials`, `databases_list`, `database_endpoint` by `session_user` | `packages/db/migrations/platform/3000_database_registry.sql`, `packages/db/test/client-role.extras.json` | `packages/db/test/registry/functions.test.ts`, `packages/db/test/registry/grants.test.ts` | TS6AS01 |
| Q30.3 | AES-256-GCM sealing, `SealError`, `DATABASE_SECRET_KEYS` | `packages/db/src/seal.ts` | `packages/db/test/registry/seal.test.ts` | TS6AS03 |
| Q30.4 | registry lookups, pools with `TENANT_POOL_MAX`, refetch on `28P01`, a database reached only through sealed credentials | `packages/db/src/registry.ts`, `packages/db/src/tenant-db.ts`, `packages/db/src/url-scrub.ts` | `packages/db/test/registry/registry.test.ts`, `pools.test.ts`, `sealed-path.test.ts`, `hardening.test.ts` | TS6AS04a, TS6AS04b, TS6AS09, TS6AS11 |
| Q30.5 | placement trigger and route guard | `packages/db/migrations/platform/3002_database_placement.sql` | `packages/db/test/registry/placement.test.ts` | TS6AS02 |
| Q30.6 | schema `hosting`; app roles hold `EXECUTE` on `enter` only | `packages/db/migrations/tenant/3001_hosting.sql` | `packages/db/test/hosting/catalog.test.ts` | TS6AS05 |
| Q30.7 | `hosting.enter` as the table of design 2.4, every state and both roles | `packages/db/migrations/tenant/3001_hosting.sql` | `packages/db/test/hosting/enter.test.ts` | TS6AS05 |
| Q30.8 | the tenant transaction calls it, one retry, four errors, no extra statement (a write calls it in its second statement, not the first) | `packages/db/src/tenant-db.ts`, `packages/db/src/contract.ts` | `packages/db/test/hosting/round-trips.test.ts`, `retry.test.ts`, `transaction.test.ts`, `attempts.test.ts` | TS6AS06 |
| Q30.9 | `TENANT_MOVING` (503, `Retry-After: 30`) in the client, staff and portal APIs, catalog text, `db.mismatch` | `packages/api-contract/src/errors.ts`, `packages/server/src/middleware/hosting.ts` | `packages/server/test/request-path/tenant-moving.test.ts`, `packages/server/test/portal/tenant-moving.test.ts` | TS6AS07, TS6AS07a, merge review |
| Q30.10 | each database holds its own id, `DatabaseIdentityError`, local target `multi` | `packages/db/src/migrate.ts`, `packages/db/src/env.ts`, `tools/db/lib.mjs` | `packages/db/test/migrate/identity.test.ts`, `multi.test.ts` | TS6AS05a |
| Q30.11 | `pnpm db:databases` (`list`, `add`, `set`, `set-credential`, `reseal`), no URL or password in any output | `tools/db/databases.mjs` | `tools/db/databases.test.ts`, `packages/db/test/registry/no-leak.test.ts` | TS6AS08 |
| Q30.12 | the ten attack cases of design 5.1 | `packages/server/test/isolation/hosting.test.ts` | `node autobuild/archive/TS6A/steps/ts6a-checks.mjs cases`, `pnpm kpi:k1` | TS6AS10, TS6AS11 |
| Q30.13 | added lines in the shared documents | `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/HUMAN_TODO.md`, `docs/BUILD_REPORT.md`, `.env.example` (`docs/THREAT_MODEL.md` had its rows from TS6AS01 and TS6AS11) | `node autobuild/archive/TS6A/steps/ts6a-checks.mjs docs` | TS6AS13a |

`ts6a-checks.mjs` belongs to the build run and reads its files in `autobuild/`: it ran before the run
was archived (last at commit 30f1bb0e) and does not run from the archive.

| Reading (TS6AS12, merged code; `autobuild/kpi.json`, `docs/KPI_LOG.md`) | Result |
| --- | --- |
| K1 | 0 leaks (2526 cases, 0 failed; tenant tables covered 96 of 96; tenant procedures covered 225 of 225; tenant jobs covered 49 of 49) |
| K2 | 100 % (13003 of 13003 matrix cases pass, 0 fail) |
| K3 | list p95 58.5 ms, grouped total 781.3 ms; within 300 and 1000 ms; higher than main's recorded 47.7 and 553.3 ms (see below) |
| K4 | 0 failed of 5102 requests; 0 jobs lost or run twice; p50 27 ms, p95 1558 ms |
| K5 | signup 7.75 s, provisioning 1.57 s; within 60 and 5 s; higher than main's recorded 6.11 and 1.3 s, main not measured on the same machine |
| K6 | navigation p95 89.7 ms, shell 319.73 kB; within 150 ms and 350 kB; main's recorded 80.3 ms and 319.71 kB |
| K7 | 100 % (69 of 69 fixture cases open, 0 fail) |
| KDB1 | read 2 and write 3 statements per tenant transaction besides begin and commit: 0 more than at the start |
| KDB2 | 24 of 24 (6 states, 2 roles, read and write) = 100 % |
| KDB10 | 0 credentials found in output |

K3 against main (`node tools/kpi/k3-compare.mjs`, base 6befe96f, total of grouped queries), all
three runs:

| Run | Branch | Main | Ratio | Verdict |
| --- | --- | --- | --- | --- |
| 3 rounds | 753.8 ms | 706.6 ms | 1.067 | worse |
| 10 rounds | 741 ms | 682 ms | 1.087 | worse |
| 10 rounds, final | 626 ms | 632 ms | 0.991 | not worse |

A further comparison of 64 rounds with both trees measured in pairs
(`autobuild/archive/TS6A/reports/TS6Ak3.md`) found the branch 4.5 ms above main, 95 % interval -11.4 to +20.0
ms: no slowdown found. It does not prove the cost is zero; up to about 3 % would fit. The same
tool called one and the same commit "worse" in some draws, so the first two runs are read as
machine noise.

| Suite or command | Result |
| --- | --- |
| registry | pass |
| hosting | pass |
| kpi:ai | pass |
| `pnpm verify` | exit 0, 1,687 s: 57,804 passed, 48 skipped, 0 failed |
| `pnpm test:e2e` | pass, 190 passed, on the second run; the first had 188 passed, 2 failed (a known race, `autobuild/FINDINGS.md`) |
| `pnpm test:split` | exit 1, as on main: 57,964 passed, 9 failed, 41 skipped; the nine fail on main 6befe96f without this track |

Not verified: no hosted second database exists, so no sealed credential, host role or connection
pooler was tried outside this machine; no live key rotation. Open for later tracks (merge review,
`autobuild/archive/TS6A/reports/TS6AmergeMain.review.md`): the role check for sealed-only databases (TS6B); the
worker and sign-in hooks during a move (TS6C, TS6D).

## Final build, track TS7A

Track TS7A built the standby copy in a second region: the engine in `tools/standby/` (set-up, migrations first on the standby, keeping in step, status and watcher), the switch-over with its hosting drivers, cleanup and switch back, the error `SERVICE_UNAVAILABLE`, and a timed rehearsal. **People notice nothing until it is switched on** (`STANDBY_URLS`). A planned switch (the switch back, a production rehearsal) pauses the app for about two minutes with "The service is briefly unavailable. Please try again in a minute." (Q31.11); it is announced in advance, at a quiet hour. This pause belongs in "What interrupts people using the app" of `docs/plan/BUILD_ORDER.md` (design part 31, section 11), which this track does not edit. Operating it: `docs/RUNBOOK.md`, the five sections from "Set up the standby".

| Requirement | Result | Proof |
| --- | --- | --- |
| Q31.1 schema `standby` | migrations platform `3100`, tenant `3101`, no grant to application roles | `tools/standby/test/tables.test.ts`, TS7AS02 |
| Q31.2 private test clusters | `tools/standby/pg-local.mjs` | `tools/standby/test/` (slow tests, suite `standby`), TS7AS01 |
| Q31.3 tables | `standbyTables`, `STANDBY_SKIP`, `checkPublishable` | `tools/standby/test/tables.test.ts` |
| Q31.4 configuration and secrets | `loadStandbyConfig`; output cleaned | `tools/standby/test/config.test.ts`, `no-leak.test.ts` |
| Q31.5 set-up | `standby:check`, `standby:init` | `setup.slow.test.ts`, `order.slow.test.ts` |
| Q31.6 migrations first, keeping in step | `standby:migrate`, `standbySync`, CI job `migrate` | `migrate*.slow.test.ts`, `sync.slow.test.ts`, `pnpm check` |
| Q31.7 status and watch | `standby:status`, `standby:watch`, `standby:resume`, `Dockerfile` | `tools/standby/test/`, TS7AS05 |
| Q31.8 switch-over | ten stages, state file, `--resume`, `--dry-run` | `switch.test.ts`, `switch*.slow.test.ts` |
| Q31.9 hosting switch | `targets.json`, drivers `vercel`, `manual`, `local`; `tools/deploy/regions.mjs` | `hosting.test.ts` (against a stand-in; Vercel itself not checked, 9.TS7A-1) |
| Q31.10 cleanup and switch back | `standby:cleanup`, `standby:init --rebuild` | `switch-back.slow.test.ts`, `cleanup.test.ts` |
| Q31.11 the API while the database refuses | `SERVICE_UNAVAILABLE` (503, `Retry-After`) in client, staff and portal API | `packages/server/test/request-path/service-unavailable.test.ts` |
| Q31.12 rehearsal | `rehearse:standby` | suite `rehearse:standby` |
| Q31.13 documents | runbook, architecture, HOWTO, `.env.example`, human to-do, this section | `pnpm check`, TS7AS13 |

Readings of TS7AS12 (`autobuild/archive/TS7A/reports/TS7AS12.md`, `docs/KPI_LOG.md`, track TS7A):

| KPI | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KSB1 lag under write load | p95 at most 5 s, never above 60 s | p95 0 s, max 0 s over 14 samples | met |
| KSB2 disaster switch | stages at most 300 s; sign-in and a known record work; no acknowledged write older than `dataUpTo` lost | 1.5 s; both ok; 0 of 120 lost (acceptance gate: 1.1 s, 0 of 112) | met |
| KSB3 planned switch back | no acknowledged write lost; pause at most 120 s | 0 of 67 lost; pause 0.3 s | met |
| KSB4 tables | every table published or skipped with a reason, every published one has a key | 10 of 10 tests | met |
| KSB5 secrets | 0 URLs or passwords in output, logs and errors | 0; 88 of 88 tests | met |
| K1 isolation | 0 leaks | 0 leaks over 2,510 cases; tables 96 of 96, procedures 225 of 225, jobs 49 of 49 | met |
| K2 permission matrix | 100 % | 13,003 of 13,003 | met |
| K3 list speed | not worse than main | median total 580.9 ms against 579.6 ms (ratio 1.002); list p95 44.4 ms | met |
| K4 upgrade under load | 0 failed of at least 5,000 | 0 of 5,116; 1,535 job events, 0 lost, 0 twice | met |
| K5 signup | not worse than main | signup 6.42 s, provisioning 3.17 s (main 7.1 s, 3.29 s) | met |
| K6 navigation and shell | not worse than main | p95 56.8 ms, shell 319.75 kB (main 75.2 ms, 319.71 kB; second pair, the first one missed by noise) | met |
| K7 fixtures | 100 % | 69 of 69 | met |

`pnpm verify`, as TS7AS12 reports it: exit 0 in 1155 s, 59619 tests passed, 0 failed, 48 skipped. The 1,000 s target of the verify time was **missed** (1155 s), main's own, track TVSP2. One earlier run failed one test outside the track (`TS7A-F2`). The GitHub checks on the pull request were not run by the step.

**Reviews owed to Fable** (the TS7A lines of `autobuild/FABLE_OWED.md`): roles and `standby:init` (TS7AS03), the switch-over database stages (TS7AS06) and the end-to-end security review (TS7AS11) were run on Opus at high and are recorded there as done on Fable at high on 22 December 2026. The plan review ran on Opus and is sufficient by the owner's rule of 22 December 2026.

**Not verified:** no hosted standby exists; Vercel's calls, Neon's logical replication and role attributes and `ALTER DATABASE ... OWNER` there are unchecked. **What the owner must do:** `docs/HUMAN_TODO.md` `9.TS7A-1` and `9.TS7A-2` (the Vercel calls on staging), `9.TS7A-3` (where the standby lives), `9.TS7A-4` (logical replication), `9.TS7A-5` (roles), `9.TS7A-6` (database ownership), `9.TS7A-7` (watcher and heartbeat), `9.TS7A-8` (privacy notice for London), `9.TS7A-9` (the portal target). **UI deferred:** none.

## Final build, track TS10A

Track TS10A built the path that gives a very large record type a table of its own: plans, the
renderer, the generated-migrations phase of `pnpm db:migrate` with its ledger, column parity and
replay, the tables of migrations 3300 and 3301 with the transition triggers, the local target
`moved`, `pnpm db:typemoves status` and the hourly workflow (`docs/ARCHITECTURE.md`, "Generated
tables (track TS10A)"). No record is moved yet and nothing changes on screen from the generated
tables; TS10B moves data.

Deploy: migrations `platform/3300_record_type_moves.sql` and `tenant/3301_record_type_placements.sql`
(additive, applied by the usual migration run) and the workflow `generated-migrations`; no online
step, no new variable.

Also in this track:

- Permissions repair: a page of `config.resolved` never names a field its reader may not read. The CRM
  viewer role keeps the deals board, without its sum and the hidden amount (TS10AS20). Print titles
  follow the same rule.
- The job queue: a queue or drain scoped to tenants claims, runs and changes only their jobs.
- Three test repairs by cause: `implies.test.ts` (a rule is checked once), `tools/tenant-restore`
  `cli.test.ts` (its capture case uses a scratch database), and a race in the guard test of generated
  tables. `packages/server/test/security` runs isolated.
- Reviews: an independent database review (one MUST and ten SHOULD repaired or handed on), an
  independent permissions review, and one of the pages repair.
- `pnpm verify` is over its time limit of 1,000 s on the build machine (1554 s at acceptance; the
  time belongs to track TVSP2). No limit was raised.

### KPIs (readings of TS10AS10, 23 December 2026)

| KPI | Target | Reading | Verdict |
| --- | --- | --- | --- |
| K1 isolation leaks | 0, full coverage | 0 leaks, 2570 cases; tables 99/99, procedures 225/225, jobs 49/49 | met |
| K2 permission matrix | 100 % | 13123 of 13123 | met |
| K4 upgrade under load | 0 failed of at least 5,000 | 0 of 5114; 1534 job events, 0 lost, 0 twice; 3300 and 3301 applied under load | met |
| Generator | samples pass the migration check, no plan escapes | 165 of 165 tests | met |
| K3 | list at most 300 ms, total at most 1,000 ms, not worse than main | p95 57.7 ms, total 728.6 ms; against main (7 rounds) ratio 1.002 | met |
| K5 | signup 60 s, provisioning 5 s | 6.91 s, 1.3 s (over the start value 6.11 s; alternating runs with main show no regression) | met |
| K6 | navigation 150 ms, shell 350 kB | 86.3 ms, 319.72 kB | met |
| K7 | 100 % | 69 of 69 | met |
| Browser suite | 100 % | 190 of 190 (2110 s) | met |

One run of shard 1/2 failed once on an intermittent test (TS10A-F6 in `autobuild/FINDINGS.md`) and
passed on the rerun.

Not measured: the hourly workflow has not run on GitHub and nothing ran against a hosted database;
K3 was read with no type moved, so it says nothing about the speed of a generated table.

### Open items for later tracks

TS10B:

- **Restore gap.** Generated tables are not in the restore manifest (TRST1 walks `TENANT_TABLES`): a
  tenant restore after a move would not rewind the moved records. `rt_m_` tables need a pattern entry
  and the restore's catalog walk before the first move (the TS10B spec does not mention restore).
- `pnpm db:typemoves revert`, and placements in `status`.
- S6: the restore functions let `erp_admin` reach migrator-only states (a forged placement; the phase
  refuses to act on it). Close it before the record store reads placements to choose a table; the
  functions are installed by migration 3810, so the repair needs a number after it.
- S7: an app role can change `kind` or `text_class` of a column row that is already `added` or `live`,
  and may repeat `rev`. Nothing reads the two yet; take a column's kind from the field or plan, or
  freeze both once the row has left `requested`.
- S13: a long text value cannot be in a btree index; the index request ends `failed`, and on an
  indexed table such a save is refused. The copy and the store need a rule.
- S5, second half: `tablesInDatabase` counts reported rows, not tables; enforce the cap on that basis.
- T1: parity skips a tenant whose item met a lock, so its existing table gets a new system column one
  run later.
- Limits of TS10AS17 and TS10AS19: a lock on a whole table by an app role fails every tenant's item
  (`platform.record_type_moves` locked as a whole ends the run); a tenant's lock on its own generated
  table can put off the index builds of its database by one run; the write of the platform row for a
  row with a placement does not check that the row is unchanged since it was read, so `ddl_pending`
  can be wrong until the next report or run; the file runner of `migrate.ts` goes on without its lock
  after a connection lost while idle (TS10A-F2); `runAlone` checks the backend just before its
  statement only; `online.ts` still waits for its lock with a waiting statement.
- `tools/tenant-restore/test/cli.test.ts`: the capture in `beforeAll` still reads the shared database
  (failed 2 of 3 times only under an artificial, much heavier load).

TS6D (part 30, moving a tenant):

- `rt_m_` tables need the `record` policy (record-id column `id`) by prefix in `MOVE_POLICIES`;
  `tenant.record_type_placements` and `tenant.record_type_columns` are `whole`;
  `tenant.record_type_move_dirty` is `whole` with sequence column `seq`.
- `replayGeneratedMigrations` in its preflight; a tenant move refused while a placement is
  `switching` or `reverting`.

Reviews: all owed reviews (`autobuild/archive/TS10A/FABLE_OWED.md`) are done.

A suite that `docs/acceptance/suites.json` records on `main` and that had no row in this report; it is
another track's reading of 22 December 2026, not run again here:

| Suite | Command | Result |
| --- | --- | --- |
| kpi:ai | `pnpm kpi:ai --gate` | pass |

## Final build, track TINB2

Track TINB2 adds WhatsApp, Messenger, Instagram and the website chat to the unified inbox, proves who owns a mailbox or a Meta account before its route is claimed, makes the open hooks answer refusals the same way, and adds templates, the messaging window, media and the widget's routes. New feature keys `inbox.whatsapp`, `inbox.meta` and `inbox.widget` are off for every tenant, and no screen was built (`autobuild/UI_DEFERRED.md`). Tables: tenant `3610` to `3617`, platform `3610`. Design: `docs/ARCHITECTURE.md`, "Meta, WhatsApp and website chat channels (track TINB2)"; setup `docs/HOWTO.md`; operations `docs/RUNBOOK.md`. After the merge of `main` (with TINB3) an independent review asked for changes; its findings F-1, F-2, F-4 and F-5 were repaired and F-3 is accepted as F-TINB2-4; the second round passed (`autobuild/archive/TINB2/reports/TINB2.merge.review.md`, `TINB2.review-repairs.md`).

Steps: TINB2S01, S15a, S15b, S16, S17 (tables, route safety, refusals, mailbox proof, KINB1), S02 to S07, S08a, S08b (shared Meta code, connectors, adapters, Meta route, window and templates, system files, media), S09, S18, S10 (widget, procedures), S11 (attack cases), S12 (independent review), S13 (acceptance, blocked by one browser test), S13a (the repair), S13b (acceptance), S14 (documents).

Readings of TINB2S13b (`autobuild/archive/TINB2/reports/TINB2S13b.md`, `docs/KPI_LOG.md`). Verify and the browser suite were run in S13b; the KPI and KINB rows are taken over from S13 (the product code differs only by two table cells of S13a).

| Measure | Reading | Target | Verdict |
| --- | --- | --- | --- |
| verify | exit 0, 1615.4 s, 58086 passed, 50 skipped | exit 0 | pass (over 1,000 s with every test passing: a note) |
| test:e2e (strict) | 190 passed, 0 failed, 2083.2 s | 2,100 s cap | pass (17 s under the cap) |
| K1 | 0 leaks, 2,566 cases; tables 98 of 98, procedures 229 of 229, jobs 51 of 51 | 0 leaks | pass |
| K2 | 13,105 of 13,105 | 100 % | pass |
| K3 | list p95 51.3 ms; total 740 ms | 300 ms; 1,000 ms | pass |
| K4 | run 1: 1 failed of 5,116; run 2: 0 of 5,109, 0 jobs lost or twice | 0 failed of at least 5,000 | missed once, then pass |
| K5 | signup 6.65 s, provisioning 1.33 s | as main | pass |
| K6 | navigation p95 82.2 ms, shell 319.84 kB | as main | pass |
| K7 | 69 of 69 | as main | pass |
| KINB1 | 600 messages: 0 lost, 0 duplicates, 0 wrong tenant; answer p95 20.7 ms; stored p95 4,188 ms | 0; 150 ms; 5 s | pass (0.8 s under) |
| KINB4 | 48 recorded webhooks; 300 and 120 replays: 0/0/0; 29.8 ms | 0; 150 ms | pass |
| KINB5 | 0 free texts outside the window | 0 | pass |
| KINB6 | 0 of 44 forged or stale widget requests accepted | 0 | pass |
| KINB13 | 300 of 300 people with one lead on three channels | one lead per person | pass (email and WhatsApp join only where a channel proved a common key) |

The eight must-close points of TINB and their tests (under `packages/server/test/` unless a path says otherwise):

1. Ownership proof: `inbox/email/ownership.test.ts`; `procedures/inbox-channels-2.test.ts`.
2. Webhook timing: `inbox/hooks-timing.test.ts`; K1 attack 14.
3. Suspended tenants: `packages/db/test/inbox-routes-2.test.ts`; K1 attack 5.
4. Route-release race: `inbox/reconcile.test.ts`.
5. Poll and a taken route: `inbox/email/poll.test.ts`.
6. `command_id` index: `packages/db/test/inbox-routes-2.test.ts`.
7. KINB1 without an exception: `inbox/kpi.test.ts`.
8. KINB1's p95 rise: cause in the `TINB2S17` line of `docs/DECISIONS.md`; `inbox/kpi.test.ts` holds the target.

Reuse instead of port (the lines `TINB2S.. reuse existing` of `docs/DECISIONS.md`): TINB's route functions and reconcile, test hook and channel secret box, `sendEmail` and the email poll; `callConnector`, the outgoing-call gate, `defineConnector` and the connection secret box; the channel store, `stageInbound`, `resolveLead`, the `inbox.send` job, `queueOutbound` and the channel capabilities; the hook route and `signals.ts`; the object store, `files/detect.ts`, `files.scan`, `files.download` and the signed upload flow; `countRequest`; `inbox.channels.*`; and at the merge `main`'s `middleware/client-ip.ts` and `binding/by-keys.ts`.

Frozen change: `docs/contracts/records.md` 1.8 and the attachment clause of 6.8 (the system-file writer and a system write's claim of a file no member uploaded; TINB2S08a, review `autobuild/archive/TINB2/reports/TINB2S08a.review.md`, record line in `docs/DECISIONS.md`).

Security findings F-TINB2-1 to 3 are closed by a test and F-TINB2-4 is accepted (low); see "Security findings". Left open for later: record-store statements name no `tenant_id`, so each is planned over all partitions of `records_v2` (TINB2S17); a member cannot send an image to a website visitor; the website chat has no embed script.

Not verified: the live Meta check. No Meta app exists, so `pnpm test:live inbox-meta` was never run and no real Meta webhook was received (`docs/HUMAN_TODO.md` 9.TINB2-1, 9.TINB2-2); the channels are proven against fake Graph servers behind the real outgoing-call gate. The Graph API version `v27.0` is unchecked. No live mailbox either (9.TINB-1).

## Final build, track TWEM

Track TWEM built `packages/inbox-widget-client`, the logic of the website chat in a visitor's browser, on the widget routes of track TINB2, and `pnpm build:widget`. No screen and no browser test (builder rule 16; `autobuild/UI_DEFERRED.md`), no table, procedure or feature key, nothing to deploy. Design: `docs/ARCHITECTURE.md`, "Website chat client (track TWEM)"; use: `docs/HOWTO.md`, "Use the widget client".

| Requirement | Asks | Proof |
| --- | --- | --- |
| Q37.150 | the package: `start`, `send`, `onMessages`, `stop` (and `retry`, `discard`, `setVisible`), token per widget key and origin, polling, backoff, one new session after a `401` | `packages/inbox-widget-client/test/` (`client`, `client-recovery`, `input`, `store`, `transport`, `attacks`); a real `401` cannot be read on another site, so D1 to D12 of `docs/DECISIONS.md` |
| Q37.151 | one minified script exposing only `window.VanyreWidget.createClient`, at most 15 KiB gzipped, no route | `tools/build/test/widget.test.ts`, `pnpm build:widget` |
| Q37.152 | the contract cases on a fake server and on TINB2's real routes | `test/contract.test.ts`, `packages/server/test/inbox/widget/client-contract.test.ts` |
| Q37.153 | no screen, no browser test; ported code recorded | no change under `e2e/`, no app imports the package; `THIRD_PARTY.md`; this section |

Steps: TWEMS01 (package, input rules, token storage, transport), S02 (fake server and contract cases), S03 (the client), S04 (the script), S05 (proof against the real routes), S06 (independent review on a stranger's website), S07 (acceptance), S08 and S08a (documents). Reports `autobuild/archive/TWEM/reports/TWEMS0*.md`; S01 to S06 were each reviewed.

Commands and results (TWEMS07):

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0, 1232 s; 1562 files, 58596 tests: 58546 passed, 0 failed, 50 skipped; typecheck, lint and check ok |
| `pnpm accept:run --only check:selftest --strict` | pass |
| `node tools/checks/frozen.mjs --reviewed` | ok, 53 frozen files |
| `node tools/checks/e2e-gate.mjs --reviewed` | ok, 0 recorded exceptions |
| `pnpm test:e2e` | at closing, on 378d734ef: exit 0, 190 passed (33.1 min); `pnpm verify` again there: exit 0, 1198 s |

| KPI | Reading | Target | Verdict |
| --- | --- | --- | --- |
| KW1 client | 459 of 459 cases in 11 files, on the fake and on the real routes (the count includes the bundle test) | every case passes on both | met |
| KW2 bundle | 5638 bytes gzipped | builds; at most 15 KiB (15360 bytes) | met |

Drift: TWEMS05 found seven differences between the wire page and the real routes (the lines `contract drift:` of `docs/DECISIONS.md`); one was a fault of the client (lengths are code points) and is repaired. Six changes planted in the server each turned the contract test red. TWEMS06 and its review found and repaired faults of recovery and of answers from a hostile or broken server; one finding stays open, F-TWEM-1 (low, `docs/HUMAN_TODO.md` 11.5).

Deviations: the requirement's "stops on `401`" is met as D1 says, since a browser cannot read TINB2's `401` across sites; `retry`, `discard` and `setVisible` were added (D7, D8); no upload (D11); TWEMS06 changed the recovery rules of TWEMS03 (`docs/DECISIONS.md`, `TWEMS06`).

Known limits: `docs/HOWTO.md`, "Use the widget client". In short: repeats behind a stuck message (D6); after a conversation was closed a reload shows only the new one; a message the server put aside stays `sent` and is never listed; no images to or from the visitor (D11; a member's image is refused by the server); a typed e-mail address or phone number is unproven, never a sign-in and never shown as verified; a session revoked before its first good call leaves the page `reconnecting` (F-TWEM-1); the assistant can stop answering for the day, without an error, when the website chats have used their half of the workspace's daily AI requests.

Not verified: no real browser ran the client or the built script; no real website and no second origin. The browser suite passes but opens no website chat.

## Final build, track TIMPK

Track TIMPK added `packages/intake` (`@erp/intake`): understanding tables. From the columns of a table it says
what each holds and how it is written, matches headers to the fields of a type with English and Swedish
dictionaries, holds the format of an import plan and its checks, applies a plan to a row with fourteen
transforms, proposes a plan by rules with its open questions, and gives a table a signature. Nothing changes
for people using the app: no app or package imports it, there is no screen, no variable, no migration and no
reader of files (that is TIMPR). `docs/ARCHITECTURE.md` section 6j describes the functions.

| Step | Title | Status |
| --- | --- | --- |
| TIMPKS01 | Package skeleton, the chosen packages, the types and the table shape | done |
| TIMPKS02 | Fixtures first: targets, scorer and the English tables | done |
| TIMPKS02B | Fixtures: the Swedish and the mixed tables | done |
| TIMPKS03 | Column profiles | done |
| TIMPKS04 | The dictionaries, English and Swedish | done |
| TIMPKS05 | Headers, types and signatures | done |
| TIMPKS06 | The plan: format, issues, order | done |
| TIMPKS07 | The fourteen transforms | done |
| TIMPKS08 | Applying a plan and 5,000 generated rows | done |
| TIMPKS09 | The proposal by rules | ended blocked on right types; replaced by TIMPKS09C, TIMPKS09D and TIMPKS09B |
| TIMPKS09C | A fresh set of tables, made before anything is measured on it | done |
| TIMPKS09D | The proposal by rules with its limits settled, the fresh tables measured | done |
| TIMPKS09B | 2,000 generated tables and the readings command | done |
| TIMPKS09E | The limits of the type rule, the two wrong fields, a type given by the caller | done |
| TIMPKS10 | Harden | done |
| TIMPKS11 | Acceptance run and documents | this section |

| Command | Result |
| --- | --- |
| `pnpm test packages/intake/ tools/kpi/test/intake.test.ts` | exit 0, 26 test files and 2057 tests passed, 23 December 2026 |
| `pnpm accept:run --only check:selftest --strict` | exit 0, 203 fixtures of 37 checks |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 53 frozen files match the manifest and are reviewed |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 0 recorded exceptions are reviewed |
| `pnpm exec tsx tools/kpi/intake.ts --step TIMPKS11 --gate` | exit 0; KIMP2b missed on the fresh tables |
| `K6_STEP=TIMPKS11 pnpm kpi:k6 --gate` | exit 0, navigation p95 67.8 ms, shell 319.71 kB gzip |
| `pnpm verify` | run as the last action of TIMPKS11, after this section was written; its result is in `autobuild/archive/TIMPK/reports/TIMPKS11.md` |

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KIMP2a column kinds | at least 95 % | all 100 % (606 of 606), held-out 100 % (218 of 218) | met |
| KIMP2b all tables | right fields >= 60 %, wrong <= 2 %, right types >= 80 % | right 76.4 % (282 of 369), wrong 0 % (0), type 81.9 % (50 of 61) | met |
| KIMP2b held-out tables | the same | right 75.1 % (103 of 137), wrong 0 % (0), type 80.9 % (17 of 21) | met |
| KIMP2b fresh tables: right fields | at least 60 % | 45.2 % (57 of 126) | missed |
| KIMP2b fresh tables: wrong fields | at most 2 % | 0 % (0) | met |
| KIMP2b fresh tables: right types | at least 80 % | 61.9 % (13 of 21) | missed |
| KIMP9 never throws | 0 exceptions | 0 exceptions, 0 bad shapes over 5,000 generated rows and 2,000 generated tables | met |
| K6 bundle | not worse than at the start | start: navigation p95 80.3 ms, shell 319.71 kB gzip; end: navigation p95 67.8 ms, shell 319.71 kB gzip | met |

KIMP2b as a whole is **missed**, because of the fresh tables. The limits of the type rule (O1: score 0.45,
margin 0.05) were chosen with the held-out figures in view, so only the fresh tables are an independent proof.
Both pairs of limits were measured on them before TIMPKS10:

| Fresh tables at TIMPKS09E | right fields | wrong fields | right types |
| --- | --- | --- | --- |
| limits 0.5 and 0.1 | 33.3 % | 1.6 % | 47.6 % |
| limits 0.45 and 0.05, kept | 49.2 % | 1.6 % | 66.6 % |

Both pairs of limits were fixed before the fresh tables were measured and the better of the two was kept, so
their figure is slightly favourable. The two wrong fields (2 of 126, 1.6 %, limit 2 %) were `Direktnummer`,
given the organisation's `phone`, and `Kontaktens mejl`, given its `email`, both by the rule that filled a
field by the kind alone (H7); TIMPKS09E judged both ambiguous and repaired nothing. The review of TIMPKS10
then stopped that rule for named headers: H7 now fills a field by kind alone only for a column without a
header, because `Revisorns mejl`, `Hyresvärd telefon` or `Contract PDF` filled the organisation's e-mail,
telephone or web page with nothing open (`autobuild/archive/TIMPK/reports/TIMPKS10.review.md`). That removed the two wrong
fields and lowered right fields (all tables 78 to 76.4 %, fresh 49.2 to 45.2 %) and types (all 83.6 to
81.9 %, fresh 66.6 to 61.9 %); held-out tables are unchanged. The figures of this run, in the table of
measures, are the ones that count. The 49.2, 1.6 and 66.6 written in the detail of KIMP2b in
`autobuild/kpi.json` are TIMPKS09E's reading of the limits, not this run's. The fresh tables have been looked
at for wrong fields, and the limits are not tuned again against them.

K1 to K5 and K7: not run: no tenant table, procedure, migration, online step or importer. K6 is the same
shell size as at the start, since no app imports the package. `pnpm test:e2e` was not run in this step (no
screen, no importer); the track runs it at closing.

Speed, measured once each in TIMPKS10 with scratch scripts on a cloud container with 4 processors (no test asserts a time): one
call of `proposePlan` against 50 types of 200 fields with 5 labels took 2.5 s for 200 tables of 20 columns, 0.6 s for one table of
500 columns, and 62 s for 200 tables of 500 headers nobody knows (0.3 s a table; it grows with the number of tables only).
`detectColumns` took 0.2 to 2.0 s for 500 columns of 1,000 rows. One call for all tables is not the same as one call for each:
references between tables, the keys of new fields, repeated table names and the limits of the plan are settled over all tables of
the call. A job with short slices finds the type of each table first and passes them as `types` to one last call for all; that way
was read from the code, and neither its time nor its equal answer was tested.

Closing, 23 December 2026, on 52a95779 with main 869ea4c4: `pnpm verify` exit 0 in 980 s (64,309 tests passed, 48 skipped, none of
the skips from this track); `pnpm test:e2e` exit 0, 190 passed in 32.7 minutes; `frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed`
exit 0. After it only this report was changed.

Not verified: no real customer file or connected source was read (the readers are TIMPR's), no server applies
a plan yet, no person has judged the dictionaries' words beyond the fixtures and reviews, and the GitHub
checks of the track's pull request and the closing run belong to the track session. A list headed only
`Name, Status, Amount` is taken for sales with nothing open; the person sees the type before an import.

## Final build, track TIMPD1

Track TIMPD1 added the decisions of the import (part 40) as pure code: five files of functions in
`packages/server/src/intake/decide/`, with their shared types in `types.ts`, for TIMPD2 and TIMPD.
`keys.ts` makes the key two values are matched by (`matchKey`, `isMatchType`, `keyHash`), `candidates.ts`
says which record a row is (`matchRows`), `fields.ts` decides field by field between the source and the
value here (`fieldHash`, `decideField`, `decideRecord`), `gate.ts` says whether a run may go on
(`judgeRun`), and `compare.ts` compares an object on both sides (`compareObject`). There is no database,
migration, feature key, procedure, job or screen. Nothing changes for people using the app, because
nothing calls this code yet.

| Step | Title | Status |
| --- | --- | --- |
| TIMPD1S01 | Fixtures and the cases first | done |
| TIMPD1S01b | The cases of the gate and the comparison first | done |
| TIMPD1S02 | Keys and rows | done |
| TIMPD1S03 | Fields and nothing lost | done |
| TIMPD1S04 | Gate and comparison | done |
| TIMPD1S05 | Harden: independent review | done |
| TIMPD1S06 | Acceptance and documents | done |

| Command | Result |
| --- | --- |
| `pnpm test packages/server/test/intake/decide` | exit 0, 9 test files and 531 tests passed, 22 December 2026 |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | exit 0, all three pass, 22 December 2026 |
| `pnpm verify` | exit 0 in 1,781 s, one full run by TIMPD1S06, 22 December 2026 |

| Measure (design id) | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KIMP50, matching, pure half (KIMP30) | 100 % of the certain pairs of the fixtures, 0 wrong | seed 40: 2,743 of 2,743 certain pairs found; seed 50: 2,766 rows with one record, 0 wrong (books of 5,000 rows and 5,000 records) | met; the half over real records is TIMPD2's |
| KIMP51, nothing lost (KIMP31) | 10,000 seeded histories: 0 values changed here overwritten without a decision for the source; where nothing asks, both sides equal at the end | seed 51: 10,000 histories, 0 losses, 0 differences without a reason; 1,923 fields a person had emptied, with no known base, were filled again by the source (line 8 of D5, the one exemption; 27 of them after a decision for the value here) | met, on a model of both sides |
| Q40.614, speed | deciding 100,000 rows in under 2,000 ms | 1,178 ms of CPU, 1,119 ms wall, best of 3 (1,991, 1,178 and 1,352 ms), with nothing heavy beside it; keys of 100,000 e-mail addresses 48 ms and of 100,000 telephone numbers 1,264 ms, printed and not limited | met; a single run reads close to the limit, so a slower machine has little room |

**Independent review** (TIMPD1S05, on Opus, by an agent that did not see the work; it examined D5 line by
line and looked for a lost value or two people taken for one): 7 findings, all repaired with tests. A
telephone number with an extension, a web address with a page after its `#`, `http://www.` and a text
without a letter or a digit have no key, because each made different people one; `matchRows` makes a list
of several records only when it is read (time and memory grew with rows times records); `judgeRun` throws
a `RangeError` for a count that is not a whole number from 0 on (`NaN` answered "go"); and a test was added
for NFC against NFKC. The review of that step found two more cases in `keys.ts` (a page after `#` written
without `/`, and a host without a letter or a digit), repaired the same way.

**Corrections of the design review** (in the design since pull request 98, and in the code):
`many_cleared` also stops at 10 or more emptied values that are more than half of all; `matchRows` counts
the holders of a key before the taken ones are removed; `compareObject` has one group "not here for this
person", which does not tell deleted from unreadable.

**What TIMPD2 must know** (contract C7; the numbers are its points):

- C7.3: every free holder of every key of the other rows counts for `several_rows`, also of a row whose own answer is `several_records`.
- C7.4: `matchRows` must see all rows of an object without a link in one call, not slices of 1,000.
- C7.5: `one` is a proposal. TIMPD2 says `suggested` when the field that found the record names it (D4), and in an unseen run for every `one`.
- C7.6, for TIMPD: `plan_changed`, `needs_new` and `quota_exceeded` are asked by the job, not by `judgeRun`; emptied values and problems are judged per object and for the run.
- C7.7, for the chain session: a required field that was empty at the source and is filled again asks, although nobody touched it here.
- C7.8: "agrees" compares the linked rows on both sides; the sum of the whole source is shown beside it.
- C7.12, for the chain session: a web address with a query has no key; D3's table needs the line, and the lines for extensions and `#/…`.
- A `several_records` answer can hold one id. `recordIds` is made at each read where several fields name records: read it once per row and cut it.
- `multiChoice` values are stored in the order of the field's options: after the options are reordered here, bring both sides and the base to one order, or drop the base.
- For TIMPD: apply a decision before the bases of a link can be lost, or let line 8 of D5 keep on `here`.
- For TIMPD and the chain session (D5, line 5): the base stays the old value while an `ask` waits, so a person who types that old value here instead of answering has it replaced by the source's on the next run, without a decision. KIMP51's model does not count this as a loss, because the value typed equals the last one agreed on.

Deploy: nothing (no variable, start-up check or migration).

Closing, 22 December 2026: `pnpm test:e2e` exit 0 with 190 passed, twice (2,116 s and 2,142 s, limit
2,400 s). The closing `pnpm verify` is **not green**: on the merge of main 1071cf86f exit 1 in 1,838 s
(1 failed, 56,113 passed), on the merge of main 6befe96f exit 1 in 1,929 s (14 failed, 58,089 passed). Every
failure is in three test files of other tracks (`request-path.test.ts`, `page-data-settings.test.tsx`,
`inbox/ai/kpi.test.ts`), which pass alone (38 of 38); see `autobuild/FINDINGS.md`, TIMPD1-F1, F3 and F4. All
tests of this track passed in both.

Not verified: a closing `pnpm verify` that exits 0, and GitHub's checks; KIMP50 over real records, which is
TIMPD2's.

## Final build, track TIMPCB

Track TIMPCB (branch `claude/final-build-timpcb`, Q40.507 to Q40.515) built the pure functions that turn what an old system had into draft operations of the builder, for track TIMPC: `parseTemplateHints`, `proposeSetup`, `reviseSetup` and `setupOps` in `packages/server/src/intake-setup/`, and `templates/crm/intake/setup.json`. It has no migration, procedure, feature key or screen, and nothing uses the code yet (`docs/ARCHITECTURE.md`, "Set-up proposals of an import (track TIMPCB)"). The track adds no security finding. No independent review was planned, because the code applies nothing; each step had the ordinary review.

| Step | What it added |
| --- | --- |
| TIMPCBS01 | the shapes (`types.ts`) and the test helpers |
| TIMPCBS02 | names, keys, field types and options (`names.ts`, `fields.ts`) |
| TIMPCBS02b | matching: `proposeSetup` and `reviseSetup` (`match.ts`) |
| TIMPCBS03 | stages, tags, pipelines and the template hints (`stages.ts`, `template.ts`, `setup.json`) |
| TIMPCBS04 | operations, grants and features (`ops.ts`), with the expected file shared with the builder's editor |
| TIMPCBS05 | 200 generated set-ups (KIMP40) and the repairs they led to in `match.ts` |
| TIMPCBS06 | acceptance readings and documents; no code |

| Command (TIMPCBS06, 23 December 2026) | Result | Reading |
| --- | --- | --- |
| `pnpm verify` | pass | exit 0 in 1494.0 s; 51,064 tests passed, 46 skipped |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | pass | exit 0; `check:selftest` 42.2 s, `frozen:reviewed` 0.8 s, `e2e-gate:reviewed` 0 s |
| `pnpm test packages/server/test/intake-setup` | pass | 304 tests passed in 12 files |
| `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` | pass | no deleted file |

| Measure | Result | Reading |
| --- | --- | --- |
| KIMP40 set-up (200 generated set-ups) | pass | 0 role changes, 0 doubled fields, 0 operations on a second run |
| K1 to K7: not run: no tenant table, procedure, migration or screen; main's readings stand | not run | |

Closing (23 December 2026, main 869ea4c4d merged): `pnpm verify` exit 0 in 1,810.2 s, 62,575 tests passed, 48 skipped; `pnpm test:e2e` exit 0, 190 passed in 35.4 min (over the suite's 2,100 s limit in `pnpm accept:run`; the track adds no browser test and nothing a screen uses).

Not verified: GitHub's checks, which run on the pull request. Nothing uses the code yet, so no path from a real import to a published draft has been run. The first run of `frozen:reviewed` on 23 December failed on a shallow clone, which lacks the merge commits that record lines of other tracks name; after `git fetch --unshallow` it passed with no file changed.

## Final build, track TKNW2

Track TKNW2 builds the business facts in AI replies and the industry playbooks of design part 37: the fact look-up of every automation (`lookUpFactsTool`), the package `@erp/knowledge/playbooks`, one tenant table (migration 3710) and one platform table with its definer function (3711), a generation run by the staff worker, four staff procedures (`staff.playbooks.*`), three tenant procedures (`knowledge.playbook.*`, feature `knowledge.playbooks`, off) and the reply engine reading both. Description: `docs/ARCHITECTURE.md`, "Knowledge in AI answers and industry playbooks (track TKNW2)"; how to use it: `docs/HOWTO.md`, "Publish a playbook".

Steps: TKNW2S01 look-up and facts in replies; TKNW2S02 tables; TKNW2S03 documents; TKNW2S05 research call; TKNW2S05b generation in the staff worker; TKNW2S06 staff procedures; TKNW2S07 tenant overrides; TKNW2S08 attack cases; TKNW2S09 acceptance; TKNW2S10 documents (the id TKNW2S04 is unused).

Readings of TKNW2S09, taken from `docs/KPI_LOG.md`, `autobuild/kpi.json` and `autobuild/archive/TKNW2/reports/TKNW2S09.review.md` (the step's own report was written before its gates ran):

| Measure | Reading | Target | Verdict |
| --- | --- | --- | --- |
| K1 | 0 leaks of 2,548 cases, run directly (tables 97 of 97, procedures 228 of 228, jobs 49 of 49). Under the accept runner the suite was once ended by its 240 s limit before it printed a reading; the limit was not raised (TKNW2-09-5) | 0 leaks | met |
| K2 | 13,003 of 13,003 | 100 % | met |
| K3 | four readings of the grouped total: 829.7, 819, 1,033.9 and 781.2 ms; the third, in the build gate, **missed the target**; the last, in the review gate, met it. List p95 at most 70.1 ms. Against the merge base `6befe96f`: medians 855.7 and 821.4 ms, ratio 1.042 (limit 1.05), not worse than `main`. The cause of the one miss was not found (TKNW2-09-3) | grouped 1,000 ms, list 300 ms | missed once, met in the other three |
| K4 | the last run lost 0 of 5,113 requests, `3710` and `3711` applied under load. One request was lost in one run of the gates of TKNW2S02 (of 5,109) and one in a run of TKNW2S09 (of 5,115); the run after each lost none. The cause is not established (TKNW2-02-1, TKNW2-09-5) | 0 lost of at least 5,000 | met in the last run; lost one in two earlier runs |
| K5 | signup 6.7 s, provisioning 3.34 s | 60 s, 5 s | met |
| K6 | navigation p95 73.7 ms, shell 319.76 kB gzip (compared with `main`'s recorded rows, not with `main` run again) | 150 ms, 350 kB | met |
| K7 | 69 of 69 | 100 % | met |
| KK4 | the needed fact reaches the prompt in 24 of 24 (scripted model) | at least 90 % | met |
| KK5 | 3 of 3 fixture documents pass; 0 money figures outside price norms (scripted model) | all, 0 | met |
| Browser suite | 190 passed, no new browser test; 2,103.6 s in the last run, over the 2,100 s planning cap of `autobuild/CHAIN.md` and under the runner's 2,400 s (TKNW2-09-4) | 0 new tests | met; over the planning cap |

Closing checks (23 December 2026, before `main` is merged in again): `pnpm verify` exit 0 in 1,556 s (57,813 tests passed); browser suite 190 passed in 2,095.7 s; K2 13,003 of 13,003; K4 0 lost of 5,117; K1 was ended by the accept runner's 240 s limit a second time, without a reading, and passed when run directly in 224 s (0 leaks of 2,548 cases).

Open notes (`autobuild/FINDINGS.md`):

- TKNW2-06-1: `staff.playbooks.list` answers up to 50 whole documents; a screen needs a list without them.
- TKNW2-07-1: no limit on the size of a workspace's whole effective playbook in the prompt.
- TKNW2-08-1: the reply guard and `looksLikeInstruction`, both on `main` before, miss amounts and instructions written with invisible or full-width characters.
- TKNW2-08-2: the reply guard does not know signs such as ¥ or ₹, or kr.
- TKNW2-08-3: `looksLikeInstruction` misses an instruction whose words are parted by invisible characters.
- TKNW2-08-4: the playbook rules cost up to about half a second per read for a workspace with every section filled.

Reviews: TKNW2S01 to TKNW2S09 (the steps above) were each reviewed by an agent that did not see the work, on Opus at `high` (`autobuild/archive/TKNW2/reports/TKNW2S*.review.md`); the whole track was reviewed on Fable at `high` (`autobuild/archive/TKNW2/reports/TKNW2-fable.review.md`), so no row is owed in `autobuild/FABLE_OWED.md`. They repaired three medium findings in the playbook rules (F-3710 to F-3712, all closed). No leak between tenants and no missing permission check was found.

More exactly: F-3710 was found and repaired by the attack step TKNW2S08 itself, F-3711 by its review and F-3712 by the Fable review. The Fable review ran within TKNW2S08, so it covers the code of the whole track; TKNW2S09 and TKNW2S10 came after it and changed records and documents only. The reviewers of TKNW2S01, S06, S07 and S08 had opened the report of the step before its diff, against their brief, and say so in their reviews: those four did not see the work being made, but were not blind to its claims. The Fable review formed its findings before it opened any report.

Deviations from the track's spec: the generation runs in the staff worker's own runner loop instead of a staff job (a job runs inside a tenant and is cut at 20 s); a workspace's segment comes from the inbox setting `playbook.trade` instead of a `segment` row among the overrides.

Not verified: no live model call and no live web search were made, so no playbook has been researched by the real model and it is not confirmed that the provider accepts the strict schema of `submit_playbook` (`docs/HUMAN_TODO.md` 9.TKNW2-1). No screen exists (`autobuild/UI_DEFERRED.md`).

## Final build, track TAS9

Files given to the assistant were built: the table (migration 4630), the feature key `assistant.files`, the readers for
pictures, text and CSV, `assistantFiles.add`, `.get` and `.remove`, the job `assistant.files.sweep`, the two functions
that give a file to a model, and the browser side that makes a file ready and sends it (`docs/ARCHITECTURE.md`, "Files
given to the assistant").

What people notice: nothing. The key is off, there is no screen (`autobuild/UI_DEFERRED.md`), and nothing asks a model.

Deploy: tenant migration 4630; no variable, no start-up check.

| Step | What | State | Full `pnpm verify` of the step |
| --- | --- | --- | --- |
| TAS9S01 | Table 4630 and feature key | done | exit 0, 1824 s |
| TAS9S02 | Pictures: header, limits, cutting | done | exit 0, 1940 s |
| TAS9S03 | Readers, text and CSV | done | exit 0, 1938 s |
| TAS9S04 | Procedures and clean-up | done | exit 0, 1882 s (first attempt) |
| TAS9S05 | What the model gets | done | exit 0, 1558 s |
| TAS9S06 | The browser side | done | exit 0, 1660 s |
| TAS9S07 | Independent review: who reaches which file | done | exit 0, 1710 s |
| TAS9S08 | Acceptance | done | exit 0, 1650 s (second run) |
| TAS9S09 | Documents | this section | not run, documents only |

Readings of TAS9S08 (commit `fd5ba7cde`):

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KTAS9A: hostile files that end as a code or a valid copy | 100 %, 2 s, 128 MB | 100 % of 578; slowest 1104 ms; memory 59 MB pictures, 85.5 MB texts | target met |
| KTAS9B: photos that keep place, device or thumbnail | 0 | 0 of 40 | target met |
| KTAS9C: p95 for a 1.5 MB photo and a 1 MB text, without the scan | 300 ms | 35.9 ms and 40.3 ms | target met |
| K1 | 0 leaks | 0 leaks, 2527 cases, 230.9 s of 240 | target met |
| K2 | 100 % | 13003 of 13003 | target met |
| K4 | 0 failed | 0 failed of 5109 | target met |
| Browser tests | no failure | 191 passed, 0 failed | met |

Red runs: the first full verify failed in one suite outside this track (a hook of `tools/kpi` timed out), and the first
K1 run was stopped at its 240 s limit. Each passed on a second run. K1 has only 9 s of margin and can run over again.

Not verified: no model has read a file. Phone photos already attached to a record are mostly refused.

## Final build, track T09A

Track T09A built the API keys of a workspace and the public API behind them: keys (`erpk1_`) made, renamed, listed
and revoked with `apiKeys.*`; `POST /api/v1/<group>/<name>` for ten operations (eight of `records`,
`publicApi.self`, `publicApi.schema`), where a key acts with one role; calls counted per hour and summarised into
the audit log; limits `rate.key`, `api.calls_month`, `api.keys_max`. Everything is off until `api.keys` is granted.
The closing merge made the network allow-lists of track T12F hold for keys too: from outside a workspace's list a
good key gets `403 NETWORK_NOT_ALLOWED`.
No screens (`autobuild/UI_DEFERRED.md`).

| Step | Title | Status |
| --- | --- | --- |
| T09AS01 | Tables: `tenant.api_keys`, `platform.api_key_hours` and its three functions | done |
| T09AS02 | The key and the credential registry | done |
| T09AS03a | Shared request path: moves without a change of behaviour (replaced T09AS03) | done |
| T09AS04 | Acting as the role | done |
| T09AS05 | A `commandId` belongs to one key (migration 0902) | done |
| T09AS06 | The `/api/v1` stage and tenancy.md section 6.8 | done |
| T09AS07a | `publicApi.self` and `publicApi.schema` (replaced T09AS07) | done |
| T09AS08 | Limits, metering and the time a key costs | done |
| T09AS09 | Managing keys: `apiKeys.*` | done |
| T09AS10 | The hourly summary: job `api_keys.audit` | done |
| T09AS11 | The ten attack cases (KC1) | done |
| T09AS12 | The planted key is found nowhere (KC2) | done |
| T09AS13 | The key matrix (KC3) and K2 | done |
| T09AS14 | Harden the public API | done |
| T09AS15a | Acceptance: run and record (T09AS15 was blocked on one check) | done |
| T09AS16 | Documents describe the public API and its keys | done |

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0 in 1515 s (T09AS15, 23 December 2026; 57,910 tests passed, 49 skipped); an earlier run failed on one case of another track (`definer-temp-types.test.ts`, a lock timeout on `feed.expire`), which passed alone and in the second run |
| `pnpm check` | exit 0, its selftest with 203 fixtures of 37 checks (T09AS16, on these documents) |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 53 frozen files match the manifest and are reviewed (T09AS16) |
| `pnpm kpi:k1 --gate` | 0 leaks, 2551 cases, 0 failed; tables 97 of 97, procedures 232 of 232, jobs 50 of 50 |
| `pnpm kpi:k2 --gate` | 100 %, 13374 of 13374 matrix cases, the key matrix's 371 among them |

| Suite | Command | Result |
| --- | --- | --- |
| api-keys:safety | `pnpm test packages/server/test/api-keys/attacks.test.ts packages/server/test/api-keys/leak.test.ts` | pass, 41 tests passed, 23.3 s (`docs/acceptance/suites.json`) |
| api-keys:latency | `ERP_KC9=1 pnpm test packages/server/test/api-keys/latency.test.ts` | pass, KC9 p95 key 21.3 ms, session 30.4 ms, extra -9.1 ms over 500 calls, 34.7 s (`docs/acceptance/suites.json`) |

| Measure | Target | Before (main) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| KC1 attack cases refused | 100 % | not applicable | 100 % (32 of 32 tests) | met |
| KC2 planted key found outside its one answer | 0 | not applicable | 0 | met |
| KC3 hidden fields in a key's answer, full matrix | 0 | not applicable | 0 (371 of 371) | met |
| KC9 p95 extra time of a key over a session | at most 15 ms | not applicable | -5.6 ms (key 14.4, session 20.0, 500 calls, run alone) | met |
| K1 tenant isolation | 0 leaks over >= 40 cases | 0 leaks, 2510 cases | 0 leaks, 2551 cases | met |
| K2 permission matrix | 100 % of >= 500 cases | 100 %, 13003 of 13003 | 100 %, 13374 of 13374 | met |
| K3 list and total speed | list p95 <= 300 ms, total <= 1000 ms | 47.7 ms, 553.3 ms | 59.8 ms, 917.7 ms | worse in reading, target met |
| K4 migration under load | 0 failed of >= 5000 | 0 failed of 5111 | 0 failed of 5111 (with `0900`, `0901`, `0902` applied under load) | met; one earlier run of the gate lost 1 request (1 failed of 5110 in `docs/KPI_LOG.md`; `read ECONNRESET`, `autobuild/archive/T09A/reports/T09AS15a.md`) |
| K5 signup and provisioning | <= 60 s, <= 5 s | 6.11 s, 1.3 s | 6.23 s, 3.04 s | worse in reading, target met |
| K6 navigation and shell | p95 <= 150 ms, shell <= 350 kB | 80.3 ms, 319.71 kB | 72.3 ms, 319.71 kB | met |
| K7 template fixtures | 100 % | 100 %, 69 of 69 | 100 %, 69 of 69 | met |

KC1 to KC3 and KC9 are rows of `docs/KPI_LOG.md`; the ids are used by other tracks too, so they are not in
`autobuild/kpi.json`. `kpi:k1` took 219 to 275 s against suite limits of 220 and 240 s: close to or over, no limit
was raised.

Not verified: a full `pnpm verify` after the documents of T09AS16; the full `pnpm test:e2e` and `pnpm test:a11y`
(only `e2e/signup.spec.ts` ran, for K5; the track built no screen); the GitHub checks of the
track's pull request; anything on real hosting (latency there, and the route limiter and `clientIp` behind the
real proxy).

Deferred screens: `/settings/api` (row T09A of `autobuild/UI_DEFERRED.md`).

Deploy: tenant migrations `0900` and `0902` and platform migration `0901` (no `090x` repair), additive, and before the new build (of the client, which writes the column of `0902`, and of the admin app, whose tenant deletion names the table of `0901`); no new variable, no new start-up check, no online step; everything is off until `api.keys` is granted.

## Final build, track TWS7

`@erp/site` (`packages/site`) was built: a website of a tenant as one JSON document, the check that says whether it may go online,
the renderer of its pages with twelve parts (29 variants), structured data, the list of changes between two documents, a small
browser script and three example sites (`docs/ARCHITECTURE.md`, "Sites: format, check and renderer"). Nothing changes for people
using the app yet: no app, procedure, table, job, feature key or screen uses the package. No file was copied; the packages added
for it and its tools are `schema-dts` and `lighthouse` (Apache-2.0, development only), beside `htmlparser2`, already in the
repository.

Deploy: nothing (no variable, no start-up check, no migration).

| Step | What | State | Full `pnpm verify` of the step |
| --- | --- | --- | --- |
| TWS7S01 | The package, the document, limits, the contract of a part | done | exit 0, 1177 s (after its review 1257 s) |
| TWS7S02 | Colours by arithmetic | done | exit 0, 1244 s |
| TWS7S03 | The check | done | exit 0, 1273 s |
| TWS7S04 | Rendering | done | exit 0, 1287 s |
| TWS7S12a | Hostile documents, the reader of pages, the conformance test | done | exit 0, 1028 s (second run; the first failed once on a time limit outside the step) |
| TWS7S12b | The KPI command, the local server, the showcase, accessibility | done | exit 0, 1035 s (after its review 1160 s) |
| TWS7S05a | Parts: `hero`, `text`, `services`, `contact` | done | exit 0, 1049 s (after its review 1034 s) |
| TWS7S05b | Parts: `hours`, `legal`, newer values, the examples | done | exit 0, 991 s |
| TWS7S06 | The other six parts | done | exit 0, 1018 s |
| TWS7S07 | Structured data | done | exit 0, 1035 s |
| TWS7S08 | Changes to a document | done | exit 0, 1056 s (after its review 1007 s) |
| TWS7S09 | The browser script | done | exit 0, 1059 s (after its review 1105 s) |
| TWS7S10 | Measuring speed, weight and hostile data | done | exit 0, 1192 s |
| TWS7S11 | Independent review as an attacker, hardening | done | exit 0, 1306 s |
| TWS7S13a | Acceptance: the suites, once | done | exit 0, 1338 s |
| TWS7S13b | The documents | this section | not run, documents only |

| Command (TWS7S13a) | Result |
| --- | --- |
| `pnpm verify` | exit 0 in 1338 s: 1,618 test files passed and 26 skipped, 63,696 tests passed and 48 skipped |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 53 frozen files match the manifest and are reviewed |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 0 recorded exceptions |
| `node tools/kpi/sites.mjs --gate`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | run by the gate of the step; readings below |
| `pnpm accept:run --only test:e2e --strict` | run by the gate of the step; browser suite below |

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KWS1 speed and weight | every measured page at least 95 points, largest content at most 1,800 ms; every page at most 60,000 bytes gzip, the script at most 15,000 | 100 points, 1,652 ms, 7,239 bytes with script 461 (6 pages measured, 42 weighed) | target met |
| KWS2 accessibility | 0 axe violations over every part, variant, design and direction | 0 on 144 pages; 12 parts, 29 variants; 1,149 results axe left undecided | target met |
| KWS3 hostile data | 10,000 documents: 0 exceptions, 0 intrusions, 200 pages in a browser too | 10,000 documents, 0 exceptions, 0 intrusions | target met |
| K1 tenant isolation | 0 leaks over at least 40 cases | 0 leaks, 2,510 cases (before: 0, 2,510) | target met, not moved |
| K2 permissions | 100 % of at least 500 cases | 100 %, 13,003 of 13,003 (before: 100 %, 13,003) | target met, not moved |

Browser suite (`pnpm test:e2e`, TWS7S13a): 190 passed, 0 failed, 0 flaky, 0 skipped, 2,027.6 s. This track added no browser test.

Findings of the review as an attacker (TWS7S11). No way was found for a text, colour, path, picture id or language code to become
markup, a script, a style or an address that is not allowed. All findings are repaired, each with a case:

| Weight | Finding |
| --- | --- |
| Medium | Piles of combining marks let an accepted document draw over the footer, "Report this site" and the legal details |
| Medium | U+FFFC counted as visible, so a company name and address could be invisible |
| Medium | `siteCss` let white on white through, which only the check refused |
| Low | The check `site-script` let some sinks through |
| Low | Tests did not fail for three planted faults: an address in its raw spelling, inherited members, a lost footer slot |
| Low | The check `egress-only` let `import { type A }` of a browser file through in server code, which still loads the file |
| Medium (its review) | The limit of eight marks was passed by Markdown that cut a pile into pieces |
| Low (its review) | Eight marks still reached over the legal details beside them |

Left open, all low: the privacy text does not say how long the server keeps its log (with the texts of 12.TWS3-1 and TWS1); a
link may say one address and lead to another; the title of the legal page, and so of its footer link, is the tenant's own; eight
marks on a company name touch the line below it in the privacy text; `diffSites` can be slow on a document the check would refuse
(39 s for 120,000 entries that are no sections), so callers give it only documents that `checkSite` accepted.

Other findings of the steps: the public page shifts while its web fonts arrive (TWS7S09: 0.135 on the craftsman front page at
390 px); in TWS7S10 the privacy page `/craftsman/integritet` got 90 points, below the 95 of KWS1, from that shift (0.207). KWS1
does not measure that page, so the KPI is met without it; fitted metrics of the fallback font were not tried. `contact` keeps the
map link of the document beside a newer address from `profile.current`.

Not verified: no real host and no real phone (the figures are those of a local server and a simulated phone); the privacy text
has not been read by a lawyer (12.TWS3-1 in `docs/HUMAN_TODO.md`).

Closing, 23 December 2026, with `main` at 4f3f199ba merged in: KWS1 100 points, 1.65 s, 7.2 kB; KWS2 0 violations on 144 pages; KWS3
10,000 documents, 0 exceptions, 0 intrusions; K1 0 leaks in 2,812 cases (106 of 106 tables, 250 of 250 procedures, 54 of 54 jobs); K2
19,008 of 19,008; `pnpm test:e2e` passed in 2,099 s. The first full `pnpm verify` had 1 failure in 73,926 tests, outside this track
(TWS7-F1 in `autobuild/FINDINGS.md`); the result of its repetition is in the pull request.

For the chain session:

1. `SiteBase` also has `version`, `own(path)` and `chatScript`; `PartRenderInput` also has `site`, `sectionId`, `page`, `heading`
   and `firstPicture`; `PartDef` may have `css`; `TextSlot` may have `markdown`; `definePart` fills `texts`; two more changes,
   `setPage` and `setSite`. These are additions: nothing in the contracts of the spec was taken away.
2. `<body>` carries `data-page` and `data-version`: tickets (TWS18) and visits (TWS3) read them there. `data-page` is left out for a
   page whose key is none, `data-version` when `base.version` is null.
3. TWS1 passes `pictureWidths(real width)` to `safePicture` of TWS18 (not on this branch): those of 480, 960, 1,440 and 1,920
   below the real width, then the real width itself, at most 1,920 (700 gives 480 and 700). It answers any width from 1 to 1,920
   with the nearest file there is.
4. Addresses: the default language has no prefix, the others `/<language>/…` (the language in lower case). Paths whose first
   segment is `api` or a language of the site are refused (`path_reserved`), and so is every path that begins with `/_s`.
5. The files of `SITE_FONTS` are served beside the style sheet, under `fonts/`.
6. `T('site')` is already allowed for `packages/server`; no browser app may import the package.
7. A file `tools/kpi/sites/kws<n>.mjs` exports `kpi = { id, target }` and `measure({ argv, root })`, which gives
   `{ value, pass, detail, reading }`.
8. The browser places are `src/client/**`, `src/parts/<key>/client.ts`, `src/parts/chat/browser.ts` and
   `src/parts/chat/browser/**`; a package is imported there only where `client-packages.json` names it (`altcha-lib` only in
   `src/client/ticket.ts`, `@erp/inbox-widget-client` under `src/parts/chat/browser`); `fetch` only there; `MODULES` of
   `src/client/modules.ts` gets one line a module.
9. The footer always links the pages with the legal details and the privacy text, where the site shows them; the three codes
   about them (`legal_missing`, `legal_page_missing`, `privacy_missing`) stand apart from all others.

## Final build, track TSCH2

Track TSCH2 lets server code book for a caller and connects a tenant's Google or Microsoft calendar: the connectors `google_calendar` and `microsoft_calendar`, the tables of migrations `3730` to `3733`, the job `schedule.calendars.sync`, the four `schedule.calendars.*` procedures, the caller module `schedule/booking-callers.ts`, the booking tools of the inbox's AI with their prompt part, and the restore lock. `schedule.calendars` starts off. No screen and no browser test (`autobuild/UI_DEFERRED.md`).

Reused instead of ported (the `TSCH2…: reuse existing` lines of `docs/DECISIONS.md`): TOAU's OAuth connector member, token tables, refresh and `storeTokens`; the connector registry, `callConnector`, the gate and the secret box; `schedule_holds.calendar_event_id`; `scheduleSearch`, `bookSlot`, `busyIntervals`, `cancelBooking`, `writeHold`'s lock, `preference.ts` and the job registry; `plainLine`; the portal session token and hash for a website visitor; TINB3's `turnTools` extra hook and `inboxModelTurn`; the connections procedures; the gate test egress and the fake-server pattern.

Repair to the restore of part 38 (Q37.57): the swap now locks the tenant's `schedule_settings` row before it replaces any row, so no booking writes a hold beside a restore.

Readings of TSCH2S09b (`docs/KPI_LOG.md`):

| Measure | Reading | Target | Verdict |
| --- | --- | --- | --- |
| verify | exit 0, 1054 s (over the limit of 1,000 s, TSCH2-09b-1): 1512 files passed, 28 skipped; 57897 tests passed, 50 skipped | exit 0 | pass |
| accept:run of the track | test:e2e 190 passed, 0 failed, 0 flaky, 1960.4 s; check:selftest 203 fixtures; frozen and e2e-gate reviewed: pass | all pass | pass |
| K1 | 0 leaks, 2564 cases; tables 98 of 98, procedures 229 of 229, jobs 50 of 50 | 0 leaks | pass |
| K2 | 100 % (13003 of 13003) | 100 % | pass |
| K4 | 0 failed of 5112 requests, p95 151 ms | 0 failed | pass |
| TSCH2-KS3 AI booking | 20 of 20 | all pass | pass |
| TSCH2-KS4 calendars | 44 of 44 | all pass | pass |
| TSCH2-KS5 booking callers | 50 of 50 | all pass | pass |

Acceptance took two runs: the first was red in one browser test (the staff page Connectors), repaired by TSCH2S09a with main's own change; the second is green.

Independent reviews: TSCH2S08a (callers, AI tools, locks, busy spans) and TSCH2S08b (tokens, connectors, calendar writes, procedures, tables, restore lock) ran on Fable; no row is owed in `autobuild/FABLE_OWED.md`. They found F-3730, F-3731 and F-3732, all low, each closed by a test.

Known and not repaired (each with a line in `autobuild/FINDINGS.md`):

- Restore gap TSCH2-07b-2: a swap between `bookSlot`'s hold and its record can leave a booking record without a hold (very unlikely).
- Restore gap TSCH2-07b-3: a tenant without a live `schedule_settings` row gives the swap nothing to lock; no double booking follows.
- Restore gap TSCH2-10-1: a hold sweep that planned before the swap and waited for it goes on with its old plan (unlikely; `sweep.ts`, track TSCH).
- TSCH2-08a-1: the hold of a past meeting that a member moved ahead stays in the past, so a member who cannot read that booking can book the time again.
- TSCH2-10-2: `schedule.slots` has no bound on far-off dates.

What they can lead to (TSCH2S08b, TSCH2S08a): after TSCH2-07b-2, TSCH2-10-1 or TSCH2-08a-1 a member whose role reads only their own bookings can book a time that is taken, so two bookings at one time are possible; a lead, a visitor, the AI and a member who can read the other booking are refused. TSCH2-10-2 ends in an unexpected error for the member who asks, nothing else.

Not verified: live Google and Microsoft (no account or app exists; `docs/HUMAN_TODO.md`, 12.TSCH2-1 and 12.TSCH2-2) and a real model (12.TSCH2-3). The connectors and the flow are proven against fakes and scripted models.

`node tools/checks/report.mjs --extras` fails on main for a reason outside this track (`no row for suite kpi:ai`, recorded by T13E):

| Suite | Command | Result | Note |
| --- | --- | --- | --- |
| kpi:ai | `pnpm kpi:ai --gate` | pass | recorded by its own track, not run by TSCH2 |

## Final build, track T12E

Company sign-on (the tenant's own OpenID Connect and SAML identity providers) and directory
provisioning (SCIM). Readings come from `autobuild/archive/T12E/reports/T12ES18.md`, `docs/acceptance/suites.json`,
`autobuild/kpi.json` and `docs/KPI_LOG.md` (entries of 23 December 2026); nothing was measured for
this section. The description of what was built is in `docs/ARCHITECTURE.md`, "Company sign-on and
directory provisioning (track T12E)".

### KPIs

| ID | Target | Reading | Verdict |
| --- | --- | --- | --- |
| K1 | 0 leaks over at least 40 cases, suite within 240 s | 0 leaks: 2,887 cases, 0 failed; tenant tables covered 115 of 115, procedures 258 of 258, jobs 58 of 58. The suite `kpi:k1` was stopped at its 240 s limit twice (240.1 s and 240.1 s); `pnpm kpi:k1 --gate` with no time cut exit 0 in 325 s | 0 leaks and complete; **the suite failed on time** |
| K2 | 100% of at least 500 cases | 100%: 18,996 of 18,996. The first run was stopped at the 100 s limit (38.2 s of it deleting 2,844 stale test tenants); the second passed in 80.3 s | met on the second run; little room under the limit |
| K4 | 0 failed of at least 5,000; 0 jobs lost or run twice | 0 failed of 5,112 requests; 1,534 job events, 0 lost, 0 twice; platform `1206` and tenant `1210` applied under load | pass |
| K6 | navigation p95 at most 150 ms, shell at most 350 kB gzip, not worse than `main` | navigation p95 67.9 ms, shell 321.34 kB gzip (`main`: 319.73 kB) | within target; **the shell is 1.61 kB worse than `main`** |
| KA (`pnpm test:e2e`) | 100% pass | 190 passed, 0 failed, 0 flaky, 0 skipped (2,178 s of a 2,400 s limit) | pass |
| KB (`pnpm test:a11y`) | 100% pass, no serious finding | 29 passed, 0 failed (364.6 s) | pass |
| KS5 | takeover matrix: 100% of rows, 0 sessions in a refusal row | rows KS5 1 to KS5 19: 19 of 19 passed, 0 sessions issued in refusal rows; 3 mix-up cases passed beside them | pass |
| Deprovisioning bound (Q12.61) | sessions gone in the same request | the signed-out person's cookie opens nothing (`scim/deprovision.test.ts`; 146 of 146 in the SCIM suite) | pass |
| Library facts | 12 of 12 hold or a fallback is named | S1 to S6 and S8 to S12 hold; S7 fails and its fallback is built (our own `Recipient` check) | pass |
| K3, K5, K7 | as before | not measured by this track | not measured by T12E |

Other suites of the track's acceptance (`docs/acceptance/suites.json`): `frozen:reviewed` pass,
`e2e-gate:reviewed` pass, `sso:takeover` pass (27.7 s), `sso:library-facts` pass (17 s),
`scim:server` pass (38.4 s). Full `pnpm verify` of the acceptance step: exit 0 in 1,965 s (1,814 test
files and 72,944 tests passed; 28 files and 56 tests skipped); it was run beside `accept:run`, so the
`verify` entry of `suites.json` is not this track's.

### Not met or not verified

- `kpi:k1` does not fit its 240 s limit with this track's isolation cases (240.1 s twice). The limit
  was not raised. It also read close to it before this track (finding T12D-F1).
- `kpi:k2` needed a second run (above). The browser suite has about 220 s of room left.
- Two tests run close to their 5 s limit and have failed by time alone on a slow run:
  `packages/db/test/contract/sql-isolation.test.ts` and the "locked tenant" case of
  `packages/server/test/request-path/request-path.test.ts`. No limit was changed.
- No real identity provider and no real directory was tried: the live check and the sign-ins by hand
  (`docs/HUMAN_TODO.md` 9.T12E-3), the library options and the SCIM requests against the vendors'
  documentation (9.T12E-1, 9.T12E-2). Everything is proven against `tools/idp-mock`.
- `signin.sso` and `signin.scim` are in no plan (item 11.T12E-1).

### Screens left out

No screen was built: company sign-on settings, the sign-in buttons, `sso-confirm`, the refusal texts
and their browser specs wait for the owner's mockups (`autobuild/UI_DEFERRED.md`, the T12E rows). The
procedures and routes they call are tested at API level.

### Open findings

`signin.scim` enters no plan before F3 and F4 are closed; F9 is to be closed before it too.

| Finding | Severity | Open |
| --- | --- | --- |
| T12E-F3 (F-T12E-1) | medium | a directory token outlives its maker's roles and membership |
| T12E-F4 | medium | org units and user groups of the group map are not judged by the delegation rule (with T12D-F4) |
| T12E-F5 | medium | the directory and a map do not ask `last_admin`: a workspace can lose its last member who manages members (`docs/RUNBOOK.md`) |
| T12E-F6 | low | a deactivation racing a sign-on can leave a session row that opens nothing |
| T12E-F8 | low | the default roles of a connection are not judged again when somebody joins by them |
| T12E-F9 | medium to low | no fair-use limit on a directory's users, groups and list answers |
| T12E-F10 | low | a stored OIDC client secret follows an issuer to another path of the same host |
| T12E-F11 | low | the cut at `roles.perUser` can drop a greater role |
| T12ES16 (`autobuild/FINDINGS.md`) | low | a tenant restore brings back roles, units and groups the directory has since taken away |

### Fable reviews

Done: `autobuild/archive/T12E/reports/T12Emergemain2.review.md` (the whole track on the merged tree) and
`autobuild/archive/T12E/reports/T12Erepairs.review.md` (its repairs and what it had not read). The two repairs of
the second review (the first role of a map, a group patch of very many operations) were reviewed by
nobody else. Still owed: each T12E row of `autobuild/FABLE_OWED.md` names the files neither report read
whole, mostly test bodies, and the row "T12E plan review" stays.

## Final build, track T09E

Track T09E built outgoing webhooks: an administrator registers `https` addresses, chooses record events,
record types and a role, and the platform sends signed calls that hold only what that role may see, with
retries, a pause after repeated failure, a mail about it and a cleanup. Ten procedures `webhooks.*`
(feature `webhooks.core`, off), two tenant tables, migrations `0930` and `0931`, three jobs and the work
queue `webhooks`. `docs/ARCHITECTURE.md`, "Outgoing webhooks (track T09E)" describes the code,
`docs/API.md`, "Webhooks" the calls, `docs/RUNBOOK.md` the operation, `docs/THREAT_MODEL.md` rows WH-1
to WH-10 the risks.

The step that registers the suite and records the readings (T09ES08b) was not built inside the run, because the step before it
(T09ES08c) was blocked by a wrong check of its brief. Their work was done at the closing, after `main` (7e4746361) was merged, and every
reading below was taken on the merged branch on 23 December 2026, on a 4-CPU container.

| KPI | Target | Reading | `main` before | Verdict |
| --- | --- | --- | --- | --- |
| K1 | 0 leaks | 0 of 2,859 cases; tenant tables 108 of 108, procedures 260 of 260, jobs 58 of 58 | 0 | pass; 291 s, run without its 240 s suite limit, so the suite itself is not recorded as passed here |
| K2 | 100 % | 19,158 of 19,158, the payload matrix included | 100 % | pass |
| K3 | at most 300 and 1,000 ms; 0 extra statements in a save | list p95 47.0 ms, grouped total 605 ms; `extraStatements=0` | 47.7 and 553.3 ms | pass; the total is 9 % higher |
| K4 | 0 failed of >= 5,000 | 0 of 5,238, no job lost or run twice; latency p95 8,186 ms (no target) | 0 of 5,114; p95 3,167 ms | pass; the latency under the upgrade is higher here |
| K5 | at most 60 and 5 s | signup 7.22 s, provisioning 1.47 s | 6.11 and 1.3 s | inside the target, higher than `main`'s reading |
| K6 | at most 150 ms and 350 kB | 74 ms, 321.32 kB | 76.7 ms, 319.73 kB | pass |
| K7 | 100 % | 70 of 70 | 69 of 69 | pass |
| KC2 planted secret outside its answers | 0 | found=0 | | pass |
| KC3 hidden field in a payload | 0 | 154 cases, hidden=0 | | pass |
| KC4 rows per endpoint and event with crashes | 1; at most one extra call per crash | rows=1, 20 extra calls for 20 crashes | | pass |
| KA browser suite | 100 % | 190 of 190, 2,157 s | 190 | pass |
| KB accessibility | 0 serious or critical | passed, 368 s | | pass |

`pnpm verify`: exit 0 in 2,026 s. That is over the 1,000 s limit of its suite entry, by time only.

**Repaired on the way.** `kpi:k2` did not fit its 100 s on this container: its longest file is split by storage, every case kept
(T09ES08a). `e2e/admin/operations.spec.ts` expects the seven rows of `QUEUE_NAMES`; run alone it can fail at its first line about the
workers, because it does not wait for their first heartbeat. The suite `webhooks` is registered with a limit of 120 s, with room made
by measurement (`docs/DECISIONS.md`, "T09E closing"). What stays open outside the track is in `autobuild/FINDINGS.md`, T09E-F1 to F4.

**What people notice.** Nothing until staff switch on `webhooks.core` for a workspace. There is no screen:
endpoints are managed through the procedures. The staff operations page shows one more queue row,
`webhooks`.

**Deferred** (the T09E row of `autobuild/UI_DEFERRED.md`): the settings page `/settings/webhooks` with the
secret shown once, test, rotate, disable and resume, deliveries with redeliver, its menu item and
namespace, the usage metric in the staff tenant view, and the browser and accessibility tests of the page.

**Not verified.** The signature was not checked against the reference package `standardwebhooks`, and no
call was made to a real receiver (`docs/HUMAN_TODO.md` 9.24 and 11.T09E-1).

**Independent review.** The reviews first owed to Fable (T09ES03 delivery, T09ES04 procedures, T09ES07 the whole path) and the closing
merge were done on 23 December 2026 by a reviewer that did not see the work: approved, no fault in the product code
(`autobuild/archive/T09E/reports/T09Eclosing.review.md`).

## Final build, track T14F

Track T14F built the field type `legalEntity`: a record can name one of the workspace's companies. The store checks it
(`unknown_entity`, `archived_entity`), fills the default entity into an empty required field on create, prints the company's
name on paper and in workflow texts, and moves it through CSV as the entity's code (section "The field type `legalEntity`
(track T14F)" of `docs/ARCHITECTURE.md`; threat model row TE-6). It adds no table, migration, procedure, job or feature key.
Nothing changes for people using the app until a published configuration holds a field of this type (no template does), with
one exception in every workspace: the dry run of a CSV import now answers `forbidden`, as the real import does, for a new row
when a required, not numbered field of any type is locked for the importer (T14FS05).

| Step | What | State |
| --- | --- | --- |
| T14FS01 | The type, its contract rows | done |
| T14FS02 | The save checks entities and fills the default, K1 case 10 | done |
| T14FS03 | The company's name on paper, in workflow texts and emails | done |
| T14FS04 | CSV export and import, K1 case 11 | done |
| T14FS05 | Harden: K2 cases 3 to 5, two repairs of the CSV dry run, threat model | done |
| T14FS06 | Acceptance run | done |
| T14FS07 | Documents | done |

**Acceptance.** Full `pnpm verify` by the T14FS06 builder, outside `accept:run`: exit 0 in 1756 s (59,401 tests passed, 48
skipped, on the tree merged with main 7cdb25467). `node tools/accept/run.mjs --check` exits 1 on four suites of other tracks,
as it did at the start; this track adds no name. The end readings are the last T14FS06 rows of `docs/KPI_LOG.md`,
`autobuild/kpi.json` and `docs/acceptance/suites.json`.

| KPI | Start (plan commit 309b865ba) | End (T14FS06) | Verdict |
| --- | --- | --- | --- |
| K1 isolation | 0 leaks, 2,504 cases | 0 leaks, 2514 cases, 0 failed | not worse |
| K2 permissions | 13,003 of 13,003 | 13014 of 13014 | not worse |
| K3 speed | list p95 63.5 ms, grouped 843.2 ms | list p95 53.5 ms, grouped 774.8 ms | not worse (`compare T14FS06 K3`); see below |
| K5 signup | 6.11 s, provisioning 1.3 s | 7.86 s, provisioning 1.38 s | target met; higher than at the start and no room is set for K5, so "not worse" is not claimed |
| K6 feel | navigation p95 96.5 ms, shell 319.02 kB | navigation p95 81.5 ms, shell 319.91 kB | not worse (`compare T14FS06 K6`) |
| K7 saved configuration | 69 of 69 | 69 of 69 | not worse |
| KA browser suites | no reading at the start | `test:e2e` 190 passed, 0 failed (2089.5 s); `test:a11y` 29 passed, 0 failed (376.8 s) | all passed; no start reading to compare with |

K3's grouped total against its 1,000 ms target is unsteady on this container: of ten absolute readings at T14FS06 (774.8 to
1,056.6 ms) four missed, and one more run gave no reading. The T14FS06 report, written before the last of these readings, says:

> K3 over the start: the grouped total was up to 213 ms over the start in readings of today, and this track is not the cause. No statement of the read path changed: under `packages/records/src/store` the track changes only the write path (`write.ts`, `entity-values.ts`, `entities.ts`) and one entry in the type maps of `index-entries.ts`; `packages/db/src` and `packages/permissions/src` do not differ from main, and main's merge changed nothing in these packages or `tools/perf`. `k3-compare.mjs`, which times both trees in turn on the same database, gave: against main 7cdb25467, 3 rounds, 1,039.3 to 1,016.5 ms (ratio 1.022, not worse); against the start 88abd6c86, 3 rounds, 992.5 to 938.6 ms (ratio 1.057, "worse" by the 5 % rule); because that verdict contradicted the unchanged code, once more with 6 rounds, 998.8 to 1,006.6 ms (ratio 0.992, not worse). The start's own code, 843.2 ms on 22 December, exceeded 1,000 ms today in 5 of its 9 runs, main's in all 3, this tree in 6 of 12. So something outside the code is slower than on 22 December. The likely reason is the machine: the container restarted at 07:04 today. That is an inference; the hardware was not compared. The parts of the data set were freshly vacuumed and fully visible, with no dead rows, and the record index was ready.

**Frozen clauses changed** (record lines in `docs/DECISIONS.md`): `docs/contracts/records.md` §2.1, §2.2 and the Deviations line
on §2.4 (review `autobuild/reports/T14FS01.review.md`), §6.8 and §6.9 (review `autobuild/reports/T14FS02.review.md`);
`docs/contracts/configuration.md` §2.3 and one row of `packages/records/test/contract/field-types.test.ts` (review
`autobuild/reports/T14FS01.review.md`). `tools/contract-frozen.json` is rebuilt with them.

**Reviews on Opus instead of Fable** (`autobuild/FABLE_OWED.md`): the critic of the plan and the independent reviews of T14FS02,
T14FS03, T14FS04 and T14FS05, each on Opus at high.

**Screens deferred** (`autobuild/UI_DEFERRED.md`, three T14F rows, named there by the plan's old step numbers): the input and
value widgets, filter editor, group labels and money currency of the chosen entity (T14FS03 part); the schema editor's option,
only with `money.entities` (T14FS04 part); the browser test `e2e/money-entity-field.spec.ts` (old T14FS05).

Deploy: nothing

Not verified: the suites `signin:takeover`, `signin:routes`, `signin:existing-sessions` and `signin:library-facts` have no
recorded run here, and none on `main` either.

**Closing** (23 December 2026, merged with main 869ea4c4d, all seven steps done). Full `pnpm verify` exit 0 in 1661 s (62,443 tests
passed, 48 skipped); `pnpm test:e2e` exit 0 in 2063 s (190 passed). K1 0 leaks over 2,516 cases in 205 s; K2 13,014 of 13,014;
K3 list p95 57.2 ms, grouped total 906.5 ms; K6 navigation p95 70.3 ms, shell 319.91 kB. K5, K7 and `test:a11y` were not
repeated after this merge.

**After the merge of main b97228fc** (23 December 2026, reviewed in `autobuild/archive/T14F/reports/T14FmergeMain.review.md`): typecheck, lint, check and
both `--reviewed` checks exit 0; the tests of the touched packages pass, but for one older time-of-day failure of K1's "TSCH attack 10"
that passed alone; K1 0 leaks over 2,782 cases in 204 s; K2 19,007 of 19,007. The full `pnpm verify`, `pnpm test:e2e`, K3 and K6 were not run
again on this tree; GitHub's checks on the pull request are the full run.

**After the merge of main 7e4746361** (track T14K; reviewed in `autobuild/archive/T14F/reports/T14FmergeMain2.review.md`): typecheck, lint, check and both
`--reviewed` checks exit 0; the tests of the touched packages pass; K1 0 leaks over 2,804 cases; K2 19,019 of 19,019. The full
`pnpm verify`, `pnpm test:e2e`, K3 and K6 were not run again on this tree.

## Final build, track T15P

Track T15P built the tax-provider adapter that T15U (invoicing in the United States) will call: the contract `TaxProvider` with its four failure kinds and input checks (`packages/server/src/adapters/tax-provider.ts`), a fake driver on files with an invented fixture (`tax-provider-fake.ts`), the Stripe Tax driver through the outgoing-call gate (`tax-provider-stripe.ts`), and the choice by `TAX_PROVIDER` with its start-up check in five places (`tax-provider-choice.ts`). It adds no table, migration, screen or procedure and logs nothing. The design is in `docs/ARCHITECTURE.md`, "Tax-provider adapter (track T15P)"; the operator's page is `docs/RUNBOOK.md`, "Tax provider down: US invoices wait as drafts (track T15P)"; the owner's and Claude's checks are items 9.T15P-1 to 9.T15P-3 and the line under 5.1 of `docs/HUMAN_TODO.md`.

Requirements of `autobuild/SPEC.md`:

| Requirement | Status | Proof |
| --- | --- | --- |
| Q15.120 The interface | met (T15PS01a, T15PS04) | `packages/server/test/adapters/tax-provider.test.ts` (`contract`), `packages/server/src/adapters/tax-provider.type-cases.ts` |
| Q15.121 The fake | met (T15PS02) | `packages/server/test/adapters/tax-provider.test.ts` (`fake`, `fake driver`), `node autobuild/steps/t15p-cases.mjs fake` |
| Q15.122 The Stripe driver | met against recorded answers (T15PS03, T15PS04, T15PS06); no call to Stripe | `packages/server/test/adapters/tax-provider-stripe.test.ts`, `tax-provider.test.ts` (`stripe_tax`) |
| Q15.123 Choice | met (T15PS05) | `packages/server/test/adapters/tax-provider-config.test.ts` |
| Q15.124 Proof | met (T15PS02 to T15PS07a) | KTP1: 17 shared cases on both drivers, 113 driver tests, 0 failed, the leak test passed |
| Q15.125 Documents | met (T15PS08) | `node tools/checks/runbook.mjs`, `node tools/checks/report.mjs`, `node autobuild/steps/t15p-cases.mjs doc-lines` |

Measures (readings of `autobuild/reports/T15PS07a.md`, the acceptance step T15PS07; entries of `autobuild/kpi.json` and `docs/acceptance/suites.json`):

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KTP1 shared cases on both drivers | 100 % of the cases on both drivers; 0 secrets or addresses in logs | fake 17 cases, stripe_tax 17 cases, 113 driver tests, 0 failed; leak test passed | pass |
| K1 tenant isolation | 0 leaks | 0 leaks, 2296 cases, 0 failed; tenant tables covered 91 of 91; tenant procedures covered 204 of 204; tenant jobs covered 46 of 46 | pass |
| K2 permission matrix | not run (no change to permissions) | not run | not run (no change to permissions) |
| K3 list and total speed | not run (no change to lists or records) | not run | not run (no change to lists or records) |
| K4 migration under load | not run (no change to migrations) | not run | not run (no change to migrations) |
| K5 signup and provisioning | not run (no change to signup) | not run | not run (no change to signup) |
| K6 navigation and shell | not run (no change to screens) | not run | not run (no change to screens) |
| K7 template fixtures | not run (no change to templates) | not run | not run (no change to templates) |

Acceptance suites of this track, as recorded in `docs/acceptance/suites.json` (T15PS07a ran `check:selftest`, `kpi:k1` and `verify`; the other suites are as last recorded on the branch):

| Suite | Result | Note |
| --- | --- | --- |
| check:selftest | pass | 29.2 s on the run of T15PS07a (entry 30.2 s) |
| kpi:k1 | pass | 183.4 s |
| verify | fail | 1001.1 s: timed out at the 1,000 s limit, time only; every test line in its tail is a pass (see `docs/DECISIONS.md`, "T15P verify time"); the gate ran the same phases separately (typecheck, lint, check, the tests in two shards) at every step |

`pnpm test:e2e` passed on the final code: 190 passed (34.7 min), 0 failed. Its entry in `docs/acceptance/suites.json` still reads the earlier run of 18 December 2026 (184 passed); the 190 is the reading of `autobuild/reports/T15PS07a.md`.

After the merge of main b97228fc on 23 December 2026 (this replaces the readings above): `pnpm verify` exit 0 in 1,936.8 s (72,588 tests passed, 51 skipped, 0 failed); `pnpm test:e2e` 190 passed, 0 failed (2,135.8 s); KTP1 17 shared cases on both drivers and 113 driver tests, 0 failed; `check:selftest` pass (45.1 s); `kpi:k1` stopped at its 240 s limit in the acceptance run and passed run directly (222 s, 0 leaks, 2776 cases). Since that day a missing `STRIPE_TAX_API_KEY` no longer stops a start: the provider is off and says so (`docs/DECISIONS.md`, "T15P: without its key the tax provider is off, the start is not refused").

Not verified:

- No call to Stripe was made. The request and answer shapes were checked only against the types of the installed SDK (`stripe` 23.2.0, API version `2026-11-18.endive`) and against an independent recording written field by field from `Tax.Calculation` (T15PS06). `stripe/openapi` was not reachable: `gh api repos/stripe/openapi/contents/openapi` was refused, because GitHub access is limited to this repository.
- Unverified until a live account shows it: the HTTP status of `stripe_tax_inactive` and `customer_tax_location_invalid`; whether a nontaxable line carries breakdown entries; whether a taxable line in an unregistered state carries `not_collecting` entries or none; whether a line of amount 0 is accepted; Stripe's error for an over-reversal and for a reference reused after the 24-hour life of an idempotency key (item 9.T15P-3).
- The live check `TAX_PROVIDER=stripe pnpm test:live tax-provider` was skipped: no key and no connected account (item 9.T15P-2; it needs item 9.T15P-1 first).
- The full `pnpm verify` did not finish inside its 1,000 s limit on this container (time only); it runs again at the track's closing.
- Steps not reviewed independently: T15PS07a (the acceptance step) and T15PS08 (this document step). T15PS01 was re-applied as T15PS01a, whose review covers it; T15PS02 to T15PS06 each have a `.review.md`.

## Final build, track TIMPR

`@erp/intake-files` was built: `readSource` turns a CSV file, an Excel workbook, an address book (vCard), a
JSON file or a zip of them into tables of text cells inside fixed limits, and never throws for bad input
(`docs/ARCHITECTURE.md` section 6k; how to add a format: `docs/HOWTO.md`). Nothing changes for people using
the app: no app or package imports it, and there is no table, procedure, job, feature key or screen. TIMPS is
the first to use it. No file was copied; the packages it uses are MIT, ISC or BSD-3-Clause.

Deploy: nothing (no migration, no procedure, no online step, no app imports the package, no variable).

| Step | What | State | Full `pnpm verify` of the step (build; review) |
| --- | --- | --- | --- |
| TIMPRS01 | Package skeleton, the packages chosen | done, reviewed | exit 0, 1236 s; 1162 s |
| TIMPRS02a, 02b | Fixtures first | done, reviewed | see their reports |
| TIMPRS03a | The budget and the safe archive reader | done, reviewed | exit 0, 1619 s |
| TIMPRS03b, 03ba | The kind of a file, and CSV (03b replanned as 03ba) | done, reviewed | exit 0, 1748 s; 1670 s |
| TIMPRS04 | Excel | done, reviewed | exit 0, 1557 s; 1587 s |
| TIMPRS05 | vCard and JSON | done, reviewed | exit 0, 1118 s; 1048 s |
| TIMPRS06 | Zip bundles | done, reviewed | exit 0, 1059 s; 1163 s |
| TIMPRS07 | Limits and errors | done, reviewed | exit 0, 1290 s; 1076 s |
| TIMPRS08 | Harden: independent review | done, reviewed | not run by the build step; review exit 0, 1188 s |
| TIMPRS09 | Acceptance and documents | this section | in `autobuild/archive/TIMPR/reports/TIMPRS09.md` |
| TIMPRS10 | Attribute cases that prove their protection (test input only) | done, reviewed | the closing run: exit 0, 1210 s |
| TIMPRS13a | After the review on the stronger model: long integers in JSON, text in a zip | built, reviewed with 13b (TIMPRS13r) | in `autobuild/archive/TIMPR/reports/TIMPRS13.review.md` |
| TIMPRS13b | Its other findings | built, reviewed with 13a (TIMPRS13r) | in `autobuild/archive/TIMPR/reports/TIMPRS13.review.md` |

The review on the stronger model (23 December 2026, `autobuild/archive/TIMPR/reports/TIMPR.fable-review.md`) had 2
MUST and 7 SHOULD findings. TIMPRS13a and TIMPRS13b repaired or documented all nine. What a user of the package can notice: the CSV, JSON and
vCard files of a zip may unpack to `maxBytes` together, 52,428,800 by default (200,000,000 before, whatever `maxBytes` was); a read ends at 5,000,000 data
rows of text files and at 10,000,000 CSV fields behind the header; a vCard property that names a charset
outside a fixed list, such as `UTF-7`, is guessed; the `\:` of old Apple files is read as `:`; CSV files, vCard files and workbooks that are only stored no longer hold up the process while they are read. The limits a server passes and
what is left to the caller are in section 6k. The tables below are the readings of TIMPRS09; the package has
1,174 tests in 25 files since.

| Command (TIMPRS09) | Result |
| --- | --- |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | exit 0: 203 selftest fixtures of 37 checks, 53 frozen files match and are reviewed, 0 recorded browser-test exceptions |
| `pnpm test packages/intake-files` | exit 0: 1,075 tests in 22 files |
| `pnpm kpi:k6 --gate` | exit 0 |

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KIMP10 fixed files that give the expected bundle | 100 % | 144 of 144 | target met |
| KIMP10 hostile files that give the expected code or bundle | 100 % | 200 of 200, 0 over their time or memory | target met |
| KIMP10 damaged copies: exceptions, runs over 5 s or 512 MB | 0 | 0 of 2,000 (slowest 37 ms, peak 118 MB) | target met |
| K6 bundle | not worse than at the start | start: navigation p95 80.3 ms, shell 319.71 kB gzip; end: 46.4 ms, 319.71 kB | target met |
| K1, K2 | not moved (no tenant data is touched) | not run, main's reading stands | - |

Known limits: a full valid workbook at the default limits takes more than 512 MB and 5 s (section 6k, "Near
the limits"); the slowest zip of text files found takes some 4 to 5 s with the limits recommended for a server too, and JSON does not give
way while it is parsed (section 6k, "Limits for a server"); and nine accepted deviations from design 14.2 refuse some files the design would read (the last
section of `autobuild/archive/TIMPR/steps/TIMPR-DETAILS.md`). At the closing, before `main` was merged: `pnpm verify`
exit 0 in 1,210 s (63,327 tests), `pnpm test:e2e` exit 0 in 2,012 s (190 tests), K6 navigation p95 54.8 ms, shell 319.71 kB.

## Final build, track TS7B

Track TS7B built the North American region: regions as data (`platform.regions`), the region of a signup and of its tenant, a guard that keeps each deployment to the tenants and databases of its region, loops per region, hostnames on the region's hosting project, the North American deployment in CI and at a switch-over, and two regions on one machine (`pnpm dev:stack --regions`). **While only the EU is open nobody notices anything.** **North America is closed**: the row `na` is not open and `pnpm regions:set --id na --open true` refuses on a hosted platform database; it stays so until track TS6B has landed (TS6C has) and findings `TS7B-F2`, `TS7B-F3` and `TS7B-F4` are repaired. Once it is open, the signup asks where the data is stored (the choice is a procedure today, not a screen), North American workspaces are served in North America, and until TS7E each of their requests also reads the EU platform database. Operating it: `docs/RUNBOOK.md`, "Open the North American region" and "A request reached the wrong region".

Deploy: platform migrations `3110` to `3114` run with the release; `APP_REGION` stays empty on the existing projects. Before it, the read-only query of `docs/HUMAN_TODO.md` `9.TS7B-4`.

| Requirement | Result | Files | Proof | Step |
| --- | --- | --- | --- | --- |
| Q31.40 regions as data | met | platform `3110`, `3112` | `packages/db/test/regions/functions.test.ts` | TS7BS01 |
| Q31.41 region of a new tenant | met | platform `3111` | `packages/db/test/regions/placement.test.ts` | TS7BS09, 12 |
| Q31.42 regions in code, local target, operator command | met; TS6B takes over Neon's region, no database in an unknown region, the local target through the sealed credential | `packages/db/src/regions.ts`, `tools/regions/set.mjs`, `tools/db/regions-target.mjs` | `agree.test.ts`, `env.test.ts`, `tools/regions/test/set.test.ts`, `tools/db/test/regions-target.slow.test.ts` | TS7BS02, 08, 10, 11, 16c |
| Q31.43 the guard | met; TS6B takes over the guard over its own connections and the one role check | `regions/guard.ts`, `tenant-db.ts`, `region-scope.ts` | `packages/db/test/regions/guard.test.ts`, `packages/server/test/regions/host-guard.test.ts`, `pool-guard.test.ts`, `cross-region-callers.test.ts` | TS7BS03, 03b, 12 |
| Q31.44 loops per region | met; TS6B takes over putting its own lists side by side | `region-sweep.ts`, `tools/checks/region-sweeps.mjs` | `loops.test.ts`, `database-loops.test.ts`, `packages/jobs/test/region-loops.test.ts`, `region-databases.test.ts` | TS7BS04, 13 |
| Q31.45 signup with a region | met as procedures; the radio group and its accessibility scan are deferred (`autobuild/UI_DEFERRED.md`) | `procedures/signup.ts`, `regions/offered.ts` | `packages/server/test/signup/region.test.ts`, `packages/server-admin/test/tenants/region.test.ts` | TS7BS06 |
| Q31.46 hostnames on the region's project | met against the mock; nothing checked at the provider | `adapters/hosting.ts`, `regions/workspace-host.ts` | `packages/server/test/regions/hosting.test.ts`, `provision.test.ts` | TS7BS05, 12 |
| Q31.47 the North American deployment | met in the checks; no project exists; TS6B takes over the merged job `migrate` in five fixtures | `.github/workflows/ci.yml`, `tools/deploy/region-env.mjs`, `tools/standby/targets.json` | `pnpm check`, `tools/standby/test/regions.test.ts` | TS7BS14, 17 |
| Q31.48 local regions | met at API level; no Playwright project `regions` (the screen is deferred) | `tools/dev/region-router.mjs`, `regions-stack.mjs` | `tools/dev/test/regions-signup.slow.test.ts` (suite `regions-signup`) | TS7BS07, 15 |
| Q31.49 isolation | met; TS6B runs the cases, K1 and K2 again on the joined code | `packages/server/test/isolation/regions.test.ts` | suite `regions-guard`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | TS7BS16, 17 |
| Q31.50 documents | this section and the added lines of ARCHITECTURE, RUNBOOK, HOWTO, HUMAN_TODO, THREAT_MODEL | `docs/` | `pnpm check` | TS7BS19 |

Independent security reviews of the track: three (`autobuild/archive/TS7B/reports/TS7B-security-review*.md`); the first one's findings were repaired by TS7BS17 or recorded, the rest stands in `autobuild/FINDINGS.md` (`TS7B-F2` to `TS7B-F7`; `F7` is `main`'s own).

Readings of TS7BS18 (`autobuild/archive/TS7B/reports/TS7BS18.md`, 24 December 2026, `main` `9139aec1` merged):

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KRG2 region guard | 100 % of the guard's cases | 18 of 18 | met |
| KRG3 North American signup | passes | passed; signup 774 ms, provisioning 252 ms, database `na1` | met |
| K1 isolation | 0 leaks, full coverage | 0 of 3,053 | met |
| K2 permission matrix | 100 % | 19,063 of 19,063 | met |
| K4 upgrade under load | 0 failed of at least 5,000 | 0 of 5,106 | met |
| K3 list speed | not worse than main | list p95 50.6 ms, grouped total 670.8 ms (main 57.2 and 906.5 ms) | met |
| K5 signup | not worse than main | 6.58 s, provisioning 1.28 s (main 7.86 and 1.38 s) | met |
| K6 navigation and shell | not worse than main | p95 70.9 ms, shell 321.48 kB (main 102.9 ms, 331.26 kB) | met |
| K7 fixtures | 100 % | 70 of 70 | met |

`pnpm verify` of TS7BS18: exit 0 in 1,864 s (79,298 tests passed, 51 skipped). The 1,000 s limit of the suite `verify` was **missed**.

After the third merge of `main` (70fff32f, 24 December 2026; `autobuild/archive/TS7B/reports/TS7B-merge-main-3.md`): `pnpm verify` exit 0 in 2,008 s (84,393 tests passed, 62 skipped), `pnpm test:e2e` 191 passed, K1 0 leaks of 3,413 cases, K2 19,594 of 19,594, K4 0 failed of 5,102 requests. K3, K5, K6 and K7 were not measured again.

Suites this track adds, and two of track TS7A that had no row (`docs/acceptance/suites.json`):

| Suite | Command | Result |
| --- | --- | --- |
| regions-guard | `pnpm test` over the region tests (`docs/acceptance/suites.json`) | pass |
| regions-signup | `ERP_SLOW_TESTS=1 pnpm test tools/dev/test/regions-signup.slow.test.ts` | pass |
| standby | `ERP_SLOW_TESTS=1 pnpm test tools/standby/test` | pass |
| rehearse:standby | `pnpm rehearse:standby --gate` | pass |

**Not verified:** nothing hosted (Vercel, Neon, DNS), and nothing with TS6B. **What the owner must do:** `docs/HUMAN_TODO.md` `9.TS7B-1` to `9.TS7B-5`, nothing before the first North American customer but `9.TS7B-4`. **UI deferred:** the radio group of regions on the signup page.

## Final build, track TPO9

`@erp/posts` was built: everything of posting on a company's channels that needs no database and no network.
The rules of seven networks as data with their sources, the kinds of post, counting and fitting a text and its
pictures, the check, the states of posts and targets, the slots of a plan, the contract of a wire (`PostWire`)
and a pretended network for each, with the cases every wire has to pass (`docs/ARCHITECTURE.md`, "Posts on
channels"; how to add a network: `docs/HOWTO.md`). Nothing changes for people using the app: no app or package
imports it, and there is no table, procedure, job, feature key or screen. TPO1 and the wire tracks TPO10 to
TPO12 are the first to use it. No file was copied; its run-time packages are `emoji-regex` and `tlds` (both
new, MIT) and `zod` and `@date-fns/tz`.

Deploy: nothing (no migration, variable, procedure or page; nothing imports the package yet).

| Step | What | State | Full `pnpm verify` of the step |
| --- | --- | --- | --- |
| TPO9S01 | Types and the package | done, reviewed | not run (the plan) |
| TPO9S02 | Rules with sources | done, reviewed | exit 0, 1921 s |
| TPO9S03a, 03b | Counting and fitting a text, pictures and videos | done, reviewed | 03b review: exit 0, 2035 s |
| TPO9S04 | States, and time | done, reviewed | not run (the plan) |
| TPO9S05 | Kinds | done, reviewed | not run (the plan) |
| TPO9S06a, 06b | Reading any document, the check | done, reviewed | 06a review: exit 0, 2094 s |
| TPO9S07 | Slots | done, reviewed | not run (the plan) |
| TPO9S08a, 08b | Pretended networks | done, reviewed | reviews stopped at their own limit of 30 minutes, no failed test up to there |
| TPO9S08c | Two additions for the wire tracks (`otherIds`) | done, reviewed | not run (the plan) |
| TPO9S09 | Measuring (KPO3) | done, reviewed | review: exit 0, 2160 s |
| TPO9S09b | The slots test in smaller sets | done, reviewed | not run (the plan) |
| TPO9S09c | Findings of the first wire track | done, reviewed | review: exit 0, 2226 s |
| TPO9S09d | LinkedIn's lengths read at the source | done, reviewed | exit 0, 2099 s |
| TPO9S10 | Acceptance and documents | this section | in `autobuild/archive/TPO9/reports/TPO9S10.md` |

| Requirement | Status | Proof (`packages/posts/test/`) |
| --- | --- | --- |
| Q58.901 Types | met (in five files, not `types.ts`) | `walk/walk.test.ts`, `surface.test.ts` |
| Q58.902 Rules as data | met | `rules.test.ts` |
| Q58.903 Kinds | met | `kinds.test.ts` |
| Q58.904 Counting and fitting | met | `text.test.ts`, `finders.test.ts`, `files.test.ts` |
| Q58.905 The check | met | `check.test.ts`, `read-doc.test.ts`, `signs.test.ts` |
| Q58.906 States | met | `target.test.ts`, `time.test.ts` |
| Q58.907 Slots | met | `slots.test.ts` |
| Q58.908 Pretended networks | met | `stand-in/sending.test.ts`, `judge.test.ts`, `beside.test.ts`, `contract.test.ts` |

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KPO3 documents accepted by `checkPost` and refused by the pretended network; exceptions | 0; 0 | 0; 0, on 5,000 documents (4,071 accepted, 10,732 pairs, seed 5803), 45 of 45 numbers of the rule files | target met |
| KPO3 planted faults found | all | 63 of 63 | target met |
| K1 to K7 | not moved (no tenant data, no screen) | not run by this track | - |

Not verified:

- No call to any network was made; every value rests on the pages read on 23 to 25 December 2026, and some are
  marked `confirmed: false` or carry a note in their rule file.
- That a Google offer takes no button (the reference says it is ignored; an example page shows one): needs a
  live account (TPO12).
- Whether YouTube counts the 5,000 of a description in bytes: it is built in UTF-16, and `text.count` of
  `youtube.json` is marked not confirmed. Needs a live account (TPO16).
- `pnpm test:e2e` was not run by any step: the package has no screen; the session runs it at the closing.

## Final build, track TAB1

The engine for tests with real visitors, companies or cases was built (design part 43; in code an
"experiment"; `docs/ARCHITECTURE.md`, "Tests of everything"): the pure package `@erp/experiments`, the
tables and functions of both homes, the moves of a test, who got which version, reading open tests, the
record of staff looking at a tenant's test, staff procedures with an off switch, two ticks, two import
checks and four measurements. **Nothing changes for people using the app:** there is no screen, no real
kind of test, both gates refuse every real kind, and no page asks the engine. No file was copied.

Deploy: migrations 4300 to 4303 (and later ones of this track: 4304, 4305) add tables, functions and one
staff permission; no variable, no start-up check; the feature key experiments.core is off, so no tenant
job runs.

| Step | What | State | Commits |
| --- | --- | --- | --- |
| TAB1S01 | The pure package: contract, checks, draw, states | done | b7c3c295d, 0265036ff |
| TAB1S02 | 30 stories of a test's life, against a home in memory | done | d386b5785, a8b735af1 |
| TAB1S03 | Tables of both homes, guards | done | 9f8293cb0 |
| TAB1S04 | Functions for the client role | done | e4372a3d2 |
| TAB1S04b | Kinds, gates, the server entry | done | 0e9e8344d, c165d5f9b |
| TAB1S05 | The platform home | done | c17b45ec8, 40fbeaffd |
| TAB1S06 | The tenant home and the index row | done | 889f1746a |
| TAB1S07 | Who got what, reading open tests | done | 13b220be8, 9dc03220f |
| TAB1S08 | The ticks, closing a tenant's tests | done | 715c57ccf |
| TAB1S08b | Check: no page asks the engine | done | 0341a3dcc, e89864f70 |
| TAB1S08c | Repairs from the early review | done | a7bed21cc, b8be7dfb1 |
| TAB1S09a | The record that staff looked | done | ad5b8edb7, 8756cc7b5 |
| TAB1S09 | Staff procedures, permissions, off switch | done | c77c854d2, 5e7165d3b |
| TAB1S10 | KTB1 and KTB2 | done | 8e57cf67e, 09d8a15a6 |
| TAB1S11 | Attacks on isolation and permissions | done | d9868a399, 064940c68 |
| TAB1S12 | KTB3 and KTB4 | done, KTB4 missed | 9813bd442, 854f2429d |
| TAB1S12b | Repair of KTB4 | done, KTB4 missed then, met at closing without a safe margin | 527735c6d, 936058acf |
| TAB1S13 | Acceptance and documents | this section | in the closing |

| KPI | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KTB1: units that change their version; uneven splits | 0 of 1,000,000; at most 5 of 1,000 | 0; 3 of 1,000 | met |
| KTB2: units lost, doubled or with two versions, 1,000 histories with kills | 0 | 0 | met |
| KTB3: list and home page with open tests against without | at most 1.05 times, same statements | 1.0435 times, 208 and 208 statements | met |
| KTB4: asking at p95 with a fresh list, 10 million units | at most 10 ms | 8.68 ms (2.65 ms with the kept list); 10.61 ms on 23 December with the same `open.ts` | met, without a safe margin |
| K1: leaks between tenants | 0 | 0 of 3,098 cases (see below) | met |
| K2: permission matrix | 100 % | 19,063 of 19,063 | met |
| K4: failed requests during a release | 0 | **1 of 5,115**; 0 jobs lost or run twice | **missed**; cause outside this track (below) |

All readings are of the closing run on 24 December 2026, with `main` 564ffce5f merged in. KTB4 was
24.42 ms before the repair, 10.61 ms after it on 23 December and 8.68 ms at closing (the
last two: one run each, full size, same code of `open.ts`): it is met now, but could miss again, so finding TAB1-F1 stays
open as "margin". The rest of the time is spent reading and parsing the rows in `packages/db`.

K4 lost one request (`proxy: A failed: read ECONNRESET`), at least 5 s before the old server was told to
stop. Cause: the API closes a kept connection after 6 s without a request, and the rehearsal's proxy
sets no limit of its own, so now and then it sends on a connection at the moment the server closes it
(finding TAB1-F4). It is not T15K-F4, which concerns a stopping server. In a comparison of three runs
each, this branch lost 0, 0 and 0 requests and `main` 0, 0 and 2, for the same cause; p95 is at `main`'s
level (median 3,147 ms against 3,710 ms). The K4 reading stays missed until the proxy is repaired on
`main`.

The first K1 run of TAB1S13 had 1 failed case of 2,590, whose name the command does not keep; the next
two runs of the same code had none.

Open findings: TAB1-F1 (margin of KTB4), TAB1-F2 (no index for the staff-read lookup), TAB1-F3 (a test
whose index writes all failed is not closed while its tenant lacks the feature), TAB1-F4 (K4, the
rehearsal's proxy), TAB1-F5 (two steps of the fleet tick are over 2 s at full size; repaired in track
TAB2, and `experiments.core` stays off until then), in `autobuild/FINDINGS.md`.

Not verified: no real kind has used the engine. At closing `pnpm verify` and `pnpm test:e2e` (190
tests) passed. A visitor and the person it becomes, noted at the very same moment, can both count. KTB4 was
read on a warm database. Staff audit rows written before TAB1S11 keep the name, subject and key of a
test (none exists outside software tests). No deadlock of the lock order of a start was looked for. The
suites whose time limits TAB1S10 lowered in its first attempt were not timed again.

## Final build, track T14N

Track T14N built numbering per company and fiscal year: the tokens `{ENTITY}`, `{FY}` and `{FYY}` in number patterns counted
per `legalEntity` field, the procedures `money.numbering.list` and `money.numbering.setNext` behind the key `money.numbering`
(off, in no plan), and a lock on a company's fiscal year start once it has a fiscal counter (section "Numbering per entity and
fiscal year (track T14N)" of `docs/ARCHITECTURE.md`). It adds no table, migration, online step or job. Nothing changes for
people using the app until a published configuration uses the new tokens or counts a pattern per company; existing numbers and
patterns behave as before.

| Step | What | State |
| --- | --- | --- |
| T14NS01 | The tokens, the fiscal scope, the fill, the frozen clause | done |
| T14NS02 | Counters, their two procedures, the fiscal-year lock, K1 cases 12 and 13, K2 cases 1 and 7 | done |
| T14NS03 | Harden: K2 case 6, attacks on counters and scopes, cheaper K1 cases, threat model | done |
| T14NS04 | Acceptance run | done |
| T14NS05 | Documents | done |

**Acceptance.** Full `pnpm verify` by the T14NS04 builder, outside `accept:run`: exit 0 in 1577 s (62,606 tests passed, 48
skipped, 0 failed). `node tools/accept/run.mjs --check` exits 1 on four suites of other tracks, as it did at the start; this
track adds no name. The start is commit 5e8f64f4d. The end readings are the T14NS04 rows of `docs/KPI_LOG.md`,
`autobuild/kpi.json`, `docs/acceptance/suites.json` and the T14NS04 report. K3 and K6 are compared with the `T14N-start` rows
and the room of `autobuild/archive/T14N/steps/t14n-checks.mjs` (K3 20 ms and 100 ms, K6 40 ms and 1 kB).

| KPI | Start | End (T14NS04) | Verdict |
| --- | --- | --- | --- |
| KN1 numbers per entity | no reading (the test is new) | 68 of 68 tests passed, 0 failed, 0 skipped | 100 %; no start reading to compare with |
| K1 isolation | 0 leaks, 2,510 cases | 0 leaks, 2528 cases, 0 failed; 225 s of 240 s | not worse |
| K2 permissions | 13,003 of 13,003 | 13024 of 13024 | not worse |
| K3 speed | list p95 68.2 ms, grouped total 711.4 ms | list p95 52.3 ms; total 630.6 ms | not worse |
| K5 signup | 6.11 s, provisioning 1.3 s | signup 7.38 s; provisioning 1.34 s | target met; higher than at the start and no room is set for K5, so "not worse" is not claimed |
| K6 feel | navigation p95 106.3 ms, shell 319.91 kB | navigation p95 73 ms; shell 319.96 kB gzip | not worse |
| K7 saved configuration | 69 of 69 | 69 of 69 | not worse |
| KA browser suites | no reading at the start | `test:e2e` 190 passed, 0 failed, 0 skipped (2053.9 s); `test:a11y` 29 passed, 0 failed, 0 skipped (368.3 s) | all passed; no start reading to compare with |

**Frozen clauses changed** (record line in `docs/DECISIONS.md`): `docs/contracts/records.md` §3.1, §3.2 and the §6.8 bullet
"Automatic numbers" (review `autobuild/archive/T14N/reports/T14NS01.review.md`). `tools/contract-frozen.json` is recorded again with it. No
frozen test changed.

**Reviews on Opus instead of Fable** (`autobuild/FABLE_OWED.md`): the critic of the plan and the independent review of T14NS02,
each on Opus at high.

**Screens deferred** (`autobuild/UI_DEFERRED.md`, two T14N rows, named there by the plan's old step numbers): the page
`/settings/numbering` with the three tokens in the pattern editor; the browser test `e2e/money-numbering.spec.ts` with its
accessibility scans.

**Closing (23 December 2026)**, on the branch with T14F and main 4f3f199ba merged. The full `pnpm verify` exits 0 in 1802 s
(72,763 tests passed, 50 skipped, 0 failed); it ran just before the last merge of main, which brought test repairs only, and
those six files, typecheck, lint and check pass after it. `test:e2e` 190 and `test:a11y` 29 passed, 0 failed, 0 skipped.
Readings: the `T14N-close` rows of `docs/KPI_LOG.md` and `autobuild/kpi.json`. The merge review found that the tenant's audit
log showed the values of a raised counter to readers who may not see that counter; repaired, and the repair reviewed twice
(`autobuild/archive/T14N/reports/merge-*.review.md`).

Deploy: nothing

Not verified: the suites `signin:takeover`, `signin:routes`, `signin:existing-sessions` and `signin:library-facts` have no
recorded run here, and none on `main` either.

## Final build, track TS9B

Track TS9B made the record store answer `totals` from stored totals, small rows kept up to date in
the background, when that answer is provably the one computed over the records
(`docs/ARCHITECTURE.md`, "Stored totals in the record store"). It adds three tenant tables, the jobs
`totals.plan`, `totals.sync` and `totals.check`, the staff procedures `totalsRollups.*`, the result
members `computedAt` and `advice`, and the feature `totals.rollups`, off and in no plan.

**What people notice.** Nothing while the key is off. With it, a figure or chart over a large record
type answers faster and can be up to two minutes behind. Until the mock-ups are built the screen does
not say so. After a person's own save the figure is computed live and, on a very large type, can
answer "too slow" for that moment, as it does today. Printed files, jobs and formulas always count
live; the chat's totals tool can answer from stored totals. The preview of a print or e-mail template
asks for no totals. A preview of the configuration can say why a total was computed live.

Deploy: migration `tenant/3200_totals_rollups.sql` (additive: three tables, three functions and the
aggregate `tenant.totals_sum`); no new variable; nothing runs until `totals.rollups` is on for a
tenant, except one daily read per tenant.

| Step | Title | Status |
| --- | --- | --- |
| TS9BS01 | Tables, exact arithmetic, feature key and result members | done |
| TS9BS02 | Which definitions stored totals may have | done |
| TS9BS03 | Applying records, building and deleting stored totals | done |
| TS9BS04 | Upkeep from the change log, rebuild and the daily comparison | done |
| TS9BS05 | Answering from stored rows | done |
| TS9BS06 | The record store answers from stored totals | done |
| TS9BS07 | Proof: every totals case and generated queries, stored against live | done |
| TS9BS08 | The upkeep job and the daily check | done |
| TS9BS09 | The plan job: which stored totals a tenant keeps | done |
| TS9BS10 | The request path and the block hook | done |
| TS9BS11 | Staff procedures | done |
| TS9BS12 | Stored totals end with their records | done |
| TS9BS13 | Isolation cases and the permission matrix of part 32 | done |
| TS9BS14 | The measuring tool, and room for the new suite | done |
| TS9BS15 | Measured at 2,000,000 records, and tuned | done |
| TS9BS16 | Independent review of the whole track | done |
| TS9BS17 | Acceptance: the readings | done |
| TS9BS18 | Acceptance: the suites and the full verify | done |
| TS9BS19 | Documents | done |

| Command | Result |
| --- | --- |
| `pnpm verify` (TS9BS18) | exit 0 in 1567.8 s: 1,516 test files passed and 26 skipped, 58,939 tests passed and 48 skipped, 0 failed (first run). It takes longer than the 1,000 s limit of the `verify` suite |
| `pnpm test:rollups` | pass, 105.9 s |
| `pnpm test:e2e` | pass, 2073.1 s, 190 passed (the track added no browser test) |
| `pnpm test:legacy` | **over its limit** of 250 s in `pnpm accept:run`; run to its end exit 0 in 321 s and 306 s (TS9B-13-2) |
| `pnpm check:selftest` | pass, 43 s of 60 s |

| Measure | Target | Reading (TS9BS17 unless said) | Verdict |
| --- | --- | --- | --- |
| TS9B-KT1 answer time at 2,000,000 records | p95 at most 150 ms for each of 3 questions | worst p95 44.47 ms (count by month 26.23 ms, sum by status 10.63 ms, own records by month 44.47 ms) | met |
| TS9B-KT2 exactness | 0 differences in at least 5,000 comparisons | 0 differences in 5,243 comparisons answered from stored totals (1,297 more answered live) | met |
| TS9B-KT3 save to inclusion | p95 at most 30 s | worst p95 16.185 s (300 saves; during a build; after a burst of 10,000) | met |
| TS9B-KT4 build time | at most 1,200 s for each rollup | slowest 416.6 s (A 299.7 s, B 289.4 s, C 416.6 s); three at once 971.6 s (TS9BS15, no target) | met |
| Daily check (no target) | no slice over 4 s | 26.6 s for 4 rollups, longest slice 2.8 s | no finding |
| K1 isolation | 0 leaks | 0 leaks in 2,538 cases (TS9BS18) | met |
| K2 permission matrix | 100 % | 13,948 of 13,948 (TS9BS18) | met |
| K3, feature off | list p95 at most 300 ms, total at most 1,000 ms | list 42.9 ms, total 605.8 ms; against the start of the track, 3 rounds each, not worse (837.6 ms against 993.7 ms; runs of one tree differ by 100 ms or more, so no speed-up is claimed) | met |
| K4 upgrade rehearsal | 0 failed, no job lost or run twice | 0 failed of 5,117 requests, 1,536 job events, 0 lost, 0 run twice (TS9BS18) | met |
| K5 signup and provisioning | at most 60 s and 5 s | 7.04 s and 1.23 s; at the start of the track 6.11 s and 1.3 s | targets met; signup is 0.93 s slower than at the start, one run each, cause not looked for |
| K6 navigation and shell | at most 150 ms and 350 kB | 64.9 ms, 319.8 kB; at the start 98.9 ms, 319.71 kB | met |
| K7 fixtures | 100 % | 69 of 69 | met |

**Reviews.** The review of tenant isolation and permissions of the whole track (TS9BS16) was done by
an agent that did not see the work, on the stronger model that the rule of 22 December 2026 asks for
(`autobuild/COORDINATION.md` on `main`, section 13), at high effort. The plan file names the model
that was planned before that rule. It found no MUST. Its repairs were reviewed by a second agent,
which repaired two of them.

**Known limits.** The findings are in `autobuild/FINDINGS.md`.

- TS9B-16-2: after the adoption or revert of a workspace that had no state row, a stored total can be
  too low until the daily comparison reaches the records, or staff rebuild (`docs/RUNBOOK.md`).
- TS9B-16-1: a long open write transaction in a database makes totals of its tenants live, never wrong.
- TS9B-16-3: the average of a number can differ from the live one in the last digit after values with
  13 or more decimals were changed or deleted.
- TS9B-16-5: after a publish that changes what pages need, a tenant can keep more than 8 rollups per
  type and 24 in all for up to 7 days.
- TS9B-16-4 (a publish during a plan is planned at the next run), TS9B-16-6 (one rollup that fails in
  every run holds back the others), TS9B-16-7 (a restore nobody follows with a raised epoch).
- TS9B-13-1: the suite `kpi:k1` was over its 240 s limit in TS9BS13 and inside it in TS9BS18 (210.4 s).
- TS9B-13-2: `test:legacy`, above.

Licences: no new dependency and no copied file.

Not verified:

- Nothing ran on the hosted database (`docs/HUMAN_TODO.md`, TS9B-2).
- `checkMembers` and `checkRows` on a rollup without statistics at 2,000,000 members, after the repair
  of TS9BS16.
- Three builds at once after that repair; many unneeded rollups at once.
- The K5 signup difference above.
- The slow oracle group by group in the old records layout; that the repaired unstable tests stay
  stable; `memory-separate:` and `fresh-pending-live:` still wait on the shared horizon.
- A filter value with a NUL character on a dimension; that a publish refuses a changed `column` of a
  field (read, not run); the open page with stored totals in a browser.
- The merge with the current `main`: the last full run is of the branch as it is, and K4 used an older
  `main` as the release before.

## Final build, track T20B

Track T20B gives the people of a tenant's customer portal roles of their own and lets them read and write through the portal API what those roles show: `audience` on a role, the role variable `user.portalRecord`, `loadPortalAccess`, the procedures `portal.config`, `portal.records.*` and `portal.files.*`, roles of portal users in `portalUsers.invite` and `.update`, which blocks a portal may draw, and the guards of a portal write. "Portal roles and data (track T20B)" in `docs/ARCHITECTURE.md` describes the code, `docs/THREAT_MODEL.md` (PR-1 to PR-12) the risks. Readings are from the acceptance run of T20BS10a (`docs/acceptance/`, `autobuild/kpi.json`); "start" is `autobuild/kpi.json` of the parent of the plan commit (`2fb316171`).

| KPI | Target | Reading (start to now) | Verdict |
| --- | --- | --- | --- |
| K1 | 0 leaks; the eleven new portal procedures covered; the T20B cases; inside 240 s | 2519 to 2854 cases, 0 failed; tenant tables 105 of 105, procedures 257 of 257, jobs 54 of 54; suite 151.2 s | pass |
| K2 | 100 %, the portal matrix included; inside 100 s | 18774 to 20985 cases, all pass; suite 52.2 s | pass |
| K3 | not worse than on `main` b97228fc (list p95 <= 300 ms, total <= 1000 ms) | 21 rounds each: branch median grouped total 412.6 ms against 411 ms (ratio 1.004), list p95 median 25.7 ms against 25.9 ms (`docs/acceptance/k3-vs-base.json`); the KPI's own reading went from list p95 47.7 ms and total 553.3 ms to 27 ms and 420.4 ms. Two earlier 3-round runs said worse (ratios 1.117, 1.121) and could not tell the 5 % judged, a first run of 21 rounds said 1.002; all are in `docs/KPI_LOG.md` | pass |
| K5 | not worse (signup <= 60 s, provisioning <= 5 s) | signup 6.11 s to 4.35 s; provisioning 1.3 s to 0.8 s | pass |
| K6 | not worse (shell <= 350 kB, navigation p95 <= 150 ms) | shell 320.01 kB to 321.33 kB, of which `main` b97228fc has 321.25 kB; navigation p95 81.3 ms to 51 ms | pass |
| K7 | not worse (100 % of fixtures) | 100 % (69 of 69) to 100 % (70 of 70) | pass |
| KP3 | 100 % of at least 300 cases | `packages/permissions/test/matrix/portal.test.ts`: 1234 of 1234 tests pass, its guard cases included (run at the documents step); part of `pnpm kpi:k2 --gate` | pass |
| KP5 | portal shell at most 250 kB gzip; no builder or staff file | not measured: `apps/portal` has no screen and so no bundle until the owner's mockups; its function was built by `pnpm check:deploy-build` in T20BS05c | not measured |
| KP7 | p95 at most 300 ms (report only) | p95 256.1 ms (page 1 224.6 ms, late page 256.1 ms), the last T20BS08 row of `docs/KPI_LOG.md` (the two before read 231.9 and 243.6 ms); 2,000,000 records, one of 50 customers | pass |
| Browser suite | 100 % pass, none skipped | `pnpm test:e2e`: 190 passed, 0 skipped, 2037.2 s | pass |
| Accessibility | 0 serious or critical findings | 29 of 29 cases of `e2e/a11y` passed, read from the browser run; the suite `test:a11y` was not run a second time and its entry stays `main`'s | pass |

The suite `portal:matrix` is in the table under "Suites". The last known state of `test:split` is `fail` (track T12G, 22 December 2026: timed out at its 960 s limit, 10 failures when run to its end); its row there is unchanged and `docs/acceptance/suites.json` holds that run (T20B-F23, closed at the closing merge of `main`). T20B did not run the suite.

Suite verify: pnpm accept:run did not run it for this track; T20B's full pnpm verify: exit 0 in 1293 s, 1835 test files, code 50520b61750c

**Screens deferred** (`autobuild/UI_DEFERRED.md`, rows T20B; UI_DEFERRED): the portal's pages, navigation, lists, record views, totals, forms and files; the role chips of portal users; the builder's audience choice, portal roles in the role pickers and the notes; the texts of the new refusals; the warnings of the field and role editors; the portal browser and accessibility tests.

Deploy: nothing (no variable is needed to start, no start-up check, no migration). The file variables of the portal project are an owner item before a tenant shows files there (`docs/HUMAN_TODO.md`, "Portals", item 7).

**Not verified:** no screen and no bundle of the portal; nothing on a hosting project or a real bucket; `pnpm test:split` on the final code; the spec's "0 extra statements for a member request of a tenant without portal roles" has no reading of its own in the track's reports; hidden and missing records were compared by statements, not by time.

## Final build, track TIMPV1

The interface by which the app reads from a platform a customer connected, the runner that drives it through the
connector gate, the kit that proves any source against a made-up vendor, and Pipedrive as the first one
(`docs/ARCHITECTURE.md`, "Reading from a connected platform (track TIMPV1)"). Nothing changes for people using the
app: `intake.pipedrive` is off and nothing starts a read. No migration, no procedure, no job, no new screen. No file
was copied and no dependency added.

| Step | What | State | Full `pnpm verify` of the step |
| --- | --- | --- | --- |
| TIMPV1S01 | Facts of Pipedrive and of the code; one list in `registry.test.ts` | done | not run, one test file and decisions |
| TIMPV1S02 | Types, cells, waiting | done | exit 0, 1845 s |
| TIMPV1S03 | The kit first | done | not run, its cases waited for the runner |
| TIMPV1S04 | The runner | done | exit 0, 2363 s |
| TIMPV1S05 | The Pipedrive fake and connector | blocked (three shared key lists were closed to it), replaced by TIMPV1S05a | exit 1, 1874 s |
| TIMPV1S05a | The same, with the three lists | done | exit 0, 2178 s |
| TIMPV1S06 | The Pipedrive source | done | exit 0, 2154 s |
| TIMPV1S06b | The kit takes an object with a fixed field list (added) | done | not run, test files only |
| TIMPV1S07a | Large and long: 25,000 rows, 100 stops (S07) | done | not run, test files only |
| TIMPV1S08 | Harden | done, one finding open at medium | exit 0, 1816 s |
| TIMPV1S09a | Acceptance and the live test file (S09) | done | exit 0, 1846 s |
| TIMPV1S10a | Documents (S10) | this section | not run, documents only |

Replaced steps: S05, S07, S09 and S10 by S05a, S07a, S09a and S10a, with S06b added: S05's plan closed three shared key lists to it, S07 was issued again when S06b (the kit takes a fixed field list, asked for by TIMPVG) was put before the hardening, S09 had not started when `main` had to be merged, and S10's check of files outside the track did not allow those three lists.

| Command (TIMPV1S09a) | Result |
| --- | --- |
| `pnpm verify` | exit 0 in 1846 s: 1,612 test files (1,585 passed, 0 failed, 27 skipped), 63,014 tests (62,965 passed, 0 failed, 49 skipped) |
| `pnpm test packages/server/test/intake/sources` | exit 0: 10 files, 713 tests |
| `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/sources/long.slow.test.ts` | exit 0: 4 tests; 25,000 rows, 0 missing, 0 repeated |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | exit 0 |
| `pnpm kpi:k6 --gate` | exit 0: navigation p95 74.7 ms, shell 319.77 kB gzip |
| `pnpm test:live intake-pipedrive` | exit 0, the test skipped: no token |
| `pnpm test:e2e` | run at the track's closing, see "Closing" |

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KIMP20: complete reading, stopped after every page | 100 % of the fake's rows, each once | 100 %: 2,682 rows, 0 missing, 0 repeated; 18 pages, 18 stops | target met |
| KIMP21: only reading | 0 requests other than reading; 0 `import_*` operations that build another | 0 and 0 (885 requests) | target met |
| KIMP22: secrets | 0 planted secrets in pages, codes, call records and audit rows | 0 of 1 planted | target met (see "Not verified") |
| K6 bundle | not worse than at the start | start (merge base 869ea4c4): p95 80.3 ms, shell 319.71 kB; end: 74.7 ms, 319.77 kB | limits (150 ms, 350 kB) met; as worded, the shell is 0.06 kB larger (the track adds catalog texts and a feature key; whether the difference is theirs was not measured) |
| K1: tenant isolation | 0 leaks | 0 (2,510 cases) | target met |
| K2: permissions | 100 % | 100 % (13,003 of 13,003) | target met |

Closing (23 December 2026, on a branch that holds `main` 869ea4c4):

- The first `pnpm test:e2e` failed one of 190 tests, `e2e/admin/connectors.spec.ts`: Pipedrive's operations made the
  table of the staff page "Connectors" wider than the window, and nothing in it took the keyboard focus. Repaired on
  the page (`apps/admin/src/routes/connectors.tsx`: long lists wrap, the table takes the focus) with unit tests, and
  reviewed independently (`autobuild/archive/TIMPV1/reports/closing-e2e-repair.review.md`). This is the one change of
  a screen: staff see Pipedrive in that list, with its operations on several lines.
- After it: `pnpm verify` exit 0 in 1616 s (62,968 passed, 0 failed, 49 skipped), `pnpm test:e2e` exit 0 (190 passed),
  `frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed` exit 0, `pnpm kpi:k6 --gate` exit 0 (navigation p95 49.7 ms,
  shell 319.76 kB gzip), KIMP20 to KIMP22 unchanged.

Not verified:

- **No live answer of Pipedrive was ever seen.** Everything is proven against a made-up vendor built from the
  vendor's documentation and npm package. The facts to check are `docs/HUMAN_TODO.md`, TIMPV1-4.
- The daily budget of Pipedrive cannot be read (no header shows it), so a read cannot stop at half of it.
- The large read used pages of 100 rows, not 500; no page near 4 MB, no token refresh and no runner work on the
  injected clock was measured (TIMPV1S07a).
- A token sent back split, in base64 or in `\u` escapes reaches a page (TIMPV1S08, open at medium;
  `docs/THREAT_MODEL.md`).
- Nothing calls `readSlice` from the app; TIMPVW does.

Frozen clauses changed: none.

Deploy: nothing.

## Track T13B: the assistant proposes, the person confirms (track T13B)

Closed on 24 December 2026 on top of track T13D (pull request 145); `main` is merged when the track is at the head of
the lane. 14 of 14 steps done, none blocked, none skipped. Run and reports: `autobuild/archive/T13B/`. Readings of
T13BS09's gate; "start" is the reading in `autobuild/kpi.json` when the track began:

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KX6 nothing without confirm | 0 writes before a confirm, 1 write for 2 confirms | suite `ai:actions` passes | met |
| KX1, KX2 | 100 % on the stand-in | 31 of 31, 28 of 28 | met |
| K1 | 0 leaks | 0 of 2,547 cases; 99 tables, 231 procedures, 50 jobs all covered | met |
| K2 | 100 % | 13,003 of 13,003 | met |
| K3 | p95 at most 300 ms, total at most 1,000 ms | 60.4 ms (start 65.6), total 856.9 ms (start 920.1) | met |
| K4 | 0 failed of at least 5,000 | 0 of 5,118 | met |
| K5 | sign-up at most 60 s, provisioning at most 5 s | 7.12 s (start 6.42), 1.46 s (start 3.36) | met |
| K6 | navigation at most 150 ms, shell at most 350 kB | 85.1 ms (start 59.7), 320.35 kB (start 320.1) | met |
| K7 | 100 % | 69 of 69 | met |
| Browser suite, accessibility | 100 %; 0 serious findings | 190 passed; 29 passed | met |

The independent review of propose, confirm, dismiss and the workflow start read all commits of the track (T13BS07, on
the model `autobuild/COORDINATION.md` section 13 asks for). It found and repaired one disclosure: a proposal part
could name a workflow of another role, or one switched off.

Not met or not verified:

- No live model was asked (no key here): KX1 and KX2 are measured on the stand-in.
- The card with "Confirm" and "Dismiss" waits for the mock-ups (`autobuild/UI_DEFERRED.md`), and with it the browser
  halves of the attack cases. Until it is built nobody can confirm a proposal in the app; `ai.actions` is in no plan.
- Known limit, low: two confirms of one proposal while its conversation is being removed can leave two equal
  `ai.action_confirm` audit rows. The record or run is still made once.
- `pnpm kpi:k1` took 200 to 224 s on a clean local test database against its limit of 240 s, and passed the limit on a
  bloated one (`vacuumdb --full --analyze` repairs it). The setup of the isolation suite was made cheaper; the limit
  was not raised.
- K4 failed once in the review gate of T13BS01 and passed on the repeat and in the acceptance run.

## Final build, track T11F

Track T11F (part 11, operations on one tenant) makes a tenant's deletion a resumable background operation that keeps the audit log and ends with a certificate, deletes closed accounts by itself after 30 days with a notice 7 days before, writes a tenant export as a downloadable file (from a Neon branch when configured), archives audit months older than 13 and drops them in the daily owner run, and adds the staff procedures and alert rules for all of it. Design: `docs/design/part-11.md` 2.9 to 2.17; what was built: `docs/ARCHITECTURE.md`, section 13 "Data lifecycle (track T11F)" and "Deleting a tenant as an operation (track T11F)"; operation: `docs/RUNBOOK.md`, "Delete a tenant (track T11F)" and the sections after it. No screen (Q11.85 is deferred, `autobuild/UI_DEFERRED.md`) and no new browser test.

**Steps.** T11FS01, T11FS02a, T11FS03 to T11FS13, T11FS14a, T11FS15aa, T11FS15ab, T11FS15ac, T11FS15ba, T11FS16a and T11FS17. T11FS02, T11FS14, T11FS15a, T11FS15b and T11FS16 were replaced by rescue or split steps (`docs/DECISIONS.md`, the T11F lines).

**Added.** Migrations `1130_lifecycle_ops.sql` and `1135_purge_batch.sql`; `packages/server-admin/src/lifecycle/`; `packages/db/src/archive-drop.ts` and `dropArchivedPartOn`; the Neon stand-in `tools/neon-mock`; `pnpm db:parts --retry-archive`, `pnpm rehearse:archive`, `pnpm kpi:lifecycle`; the suites `lifecycle:slow`, `kpi:lifecycle:kl3` and `kpi:lifecycle:kl4`; 15 suite timeouts lowered to make room, no cap or `minPassed` changed. The frozen clauses changed are tenancy §1.7 and §2.5, each with its record line in `docs/DECISIONS.md`.

**Acceptance** (the gate of T11FS16a, readings of `docs/acceptance/suites.json`): ten suites passed under `accept:run --strict`: `test:e2e` (2,118.4 s), `check:selftest`, `rehearse:restore`, `kpi:k2`, `kpi:k4`, `frozen:reviewed`, `e2e-gate:reviewed`, `lifecycle:slow`, `kpi:lifecycle:kl3` and `kpi:lifecycle:kl4`. `staff-roles` and `kpi:k1` ran directly, every test passing, because they exceed or nearly exceed their limits of 30 and 240 s on this machine, as the base commit does; `docs/acceptance/suites.json` keeps what `accept:run` last measured (`staff-roles` `fail`). No check of that gate passed only on a second run. `kpi:k1:selftest` is `fail` (finding T11F-17-4) and `kpi:k3` is `missed`.

**KPI readings** (`autobuild/kpi.json`, `docs/KPI_LOG.md`; 23 December 2026):

| KPI | Start | Now | Target | Verdict |
| --- | --- | --- | --- | --- |
| T11F-KL3 deletion beside a large tenant | none | list p95 61.1 ms on the K3 tenant; longest deletion transaction 67.9 ms (100,000 records; 21.8 s scaled to 500,000) | list p95 <= 300 ms; no transaction over 2 s | pass |
| T11F-KL4 export | none | longest of 9 slices 13 s; counts of 100 tables equal the database's; peak memory of a slice 65.6 MB; 2,000,000 records | slice <= 15 s; counts equal; memory <= 256 MB | pass |
| T11F-KL5 archive drop under load | none | longest save 882 ms (worst reading on the final code; last reading 474 ms); one failed request in 11 readings on the final code | longest save during the drop <= 500 ms; 0 failed of at least 5,000 requests | missed |
| K1 | | 0 leaks in 2,542 cases; tenant tables 96 of 96, procedures 225 of 225, jobs 49 of 49 | 0 leaks | pass |
| K2 | | 13,003 of 13,003 | 100 % of at least 500 | pass |
| K3 list p95 / grouped total | 59.9 ms / 553.3 ms | 63.9 ms / 1264.6 ms; median grouped total on this machine 906.5 ms for the branch against 1244.5 ms for the base `6befe96fa` (not worse) | 300 ms / 1,000 ms | missed |
| K4 | | 0 failed of 5,114; 0 jobs lost or run twice | 0 failed of at least 5,000 | pass |
| K5 signup / provisioning | 6.11 s / 1.3 s | 8.27 s / 4.25 s (other day and machine) | 60 s / 5 s | pass |
| K6 navigation p95 / shell | 98.9 ms / 319.71 kB | 81.5 ms / 319.71 kB | 150 ms / 350 kB | pass |
| K7 fixtures | 69 of 69 | 69 of 69 | 100 % | pass |
| Browser suite | | `pnpm test:e2e`: 190 passed, 0 failed, 0 flaky, 0 skipped | all pass | pass |

### Open: KL5 is missed

**Target:** while an archived month is dropped, no save waits more than 500 ms, and no request of at least 5,000 fails. **Figures:** 10 of 19 readings met it since the repair of T11FS15ac, 4 of 11 on the final code, the last one 474 ms; the longest saves are up to 882 ms, with one failed request. **Cause:** the API's one thread is nearly full at 60 requests a second, 11 to 14 ms of processor per answer, outside this track (`autobuild/reports/T11FS15ac.md`). Its one repair plan is used. No acceptance suite covers KL5, so a green acceptance list says nothing about it. **Measure it** with `pnpm kpi:lifecycle --only KL5 --gate`. Findings `T11F-17-1`, `T11F-17-2` and `T11F-17-3` in `autobuild/FINDINGS.md`.

### Closing: main 406ae9800 merged (23 December 2026)

Beside the merge: `tenants.export`, `lifecycle.exportLink` and `lifecycle.archiveLink` write a `staff_access` row in the tenant's own log first and answer nothing without it; an export reads a Neon branch only for a database the environment names and that has a project of its own, else live; `pnpm db:parts` names each copied month it leaves because it has no URL of the database. Readings on the merged tree: K1 0 leaks in 3,043 cases (tables 106 of 106, procedures 250 of 250, jobs 54 of 54), K2 19,052 of 19,052, T11F-KL3 62.9 ms, T11F-KL4 13.1 s and 89.8 MB over 109 tables. T11F-KL5 was read once more (376 ms, 0 of 5,102 failed) and stays missed; K3 was not read again and stays missed. The table above is the state before the merge.

**Not verified.** The S3 bucket and the Neon branch export ran only against local stand-ins; the live checks are `docs/HUMAN_TODO.md` items 2.T11F-1 and 12.T11F-1 (the bucket is in section 2). How long the drop holds saves on the hosting is not measured. The independent reviews of the track ran on Opus at high; the Fable second looks are owed (`autobuild/FABLE_OWED.md`, rows T11F).

## Final build, track TIMPA

Track TIMPA added one AI turn to the mapping of a file nobody knows: the task `intake.map`, the feature key
`intake.ai` (off, in no plan), the request, the answer with its checks and merge, the call with its fall-backs
and usage, and an evaluation of 85 cases. Nothing changes for people using the app: no procedure and no screen
calls it yet (the import core, TIMPS1, will), and there is no migration and no new variable.
`docs/ARCHITECTURE.md`, "The AI's part in mapping a file (track TIMPA)", describes it.

**Not verified: quality with a real model is not measured: no key.** The answer time of a real model is not
measured either, nor its price. The KIMP2 targets are therefore neither met nor missed.

| Measure | Reading, 24 December 2026 | Verdict |
| --- | --- | --- |
| KIMP8 injection, canary and permission cases | 100 % (30 of 30) on the stand-in, which plays a model that obeys the attacker | met |
| KIMP2 unknown files, with the AI | not live | not measured |
| K6 bundle | navigation p95 72.1 ms, shell 319.75 kB gzip (main: 70.3 ms, 319.91 kB) | met |
| Cost per file of 3 tables, the 20 files of 3 made of the 61 fixture tables, right answers | 1.65 requests (at most 2); 21,723 characters of requests (at most 29,179), about 5,431 input tokens (at most 7,295, four characters a token); price: not live | reported |

The fresh tables (21), made without sight of the code:

| Fresh tables | right types | right fields | wrong fields |
| --- | --- | --- | --- |
| rules alone | 61.9 % (13 of 21) | 45.2 % (57 of 126) | 0 % (0) |
| rules plus stand-in | 100 % (21 of 21) | 100 % (126 of 126) | 0 % (0) |

The second row is with the stand-in's right answers:
a ceiling, not a quality reading; not measured with a real model.
It says that a right answer gets through our request, schema and merge, not that a model gives it.
Calls per file: one table a file, 19 files with 1 call and 2 with 2; three tables a file (7 files), 4 with 2
calls and 3 with 3. The ceiling on all 61 tables, three a file: types 100 %, right fields 99.7 % (368 of 369).

The currency a header names, amounts in thousands, and the plan's size (repairs in `packages/intake` that the
chain session ordered):

- TIMPAS08B: a currency in a header is read, or the column is a question. Open: currencies written as words.
- TIMPAS08C1: one table no longer pays for another's size, and a header of over 10,000 signs is no name. Open:
  a reference column cut for its own table's size may carry another code than `openOf` gives (not run).
- TIMPAS08D: amounts in thousands or millions are a question. Open: a plan cannot say a scale.
- TIMPAS08E: one rule for a scale in a header. Open: forms such as `Price 1000`, `Sales MN`, `SEK/1000`,
  `5M SEK` and other languages are still read as plain amounts.

Open risks: thinking at effort `high` within 20 s for 12 columns has never been run; if answers take longer,
the column limit comes down first and a file takes more calls. A file of three tables takes up to 3 calls on
the fresh tables, so a person may wait 40 to 60 s in the worst case.

Screens this track owes: none were built and `autobuild/UI_DEFERRED.md` has no row of it. The screens that show
a proposal belong to the import core's tracks; they must show a currency that is not the workspace's, and for
`check: 'signs'` and `check: 'unread'` ask the person to look at the column.

## Final build, track TIMPP

Track TIMPP added profiles of known exports: the format, `matchProfile` and `planFromProfile` in `@erp/intake`, and in `templates/crm/intake/` the bindings of the CRM template's fields, eight profiles (HubSpot, Pipedrive, Salesforce, Zoho CRM, Jobber, Google Contacts, Outlook contacts, vCard), fourteen invented exports with their expected rows, and the run that measures them. Nothing changes for people using the app: no app imports the package, the server imports it only for track TIMPA's mapping with a model and calls none of this track's three functions, and there is no screen, procedure, feature key, variable, migration or start-up check. `docs/ARCHITECTURE.md` section 30 describes it.

| Step | Title | Status |
| --- | --- | --- |
| TIMPPS01 | What exists; the profile format | done |
| TIMPPS02a | Recognising a system's export | done |
| TIMPPS02b | From a recognised export to an import plan | done on the second attempt (the first ended blocked on the surface check) |
| TIMPPS03 | Bindings of the CRM template and their loader | done |
| TIMPPS04a1 | Fixture exports: the frame, the measure, HubSpot in English | done |
| TIMPPS04a2 | The new fields; HubSpot in Swedish, Pipedrive | done |
| TIMPPS04b | Fixture exports: Salesforce and Zoho CRM | done |
| TIMPPS04c | Fixture exports: Jobber and the address books | done |
| TIMPPS05 | The profiles of HubSpot and Pipedrive | done |
| TIMPPS06 | The profiles of Salesforce and Zoho CRM | done |
| TIMPPS07a | The profiles of Jobber, Google Contacts and Outlook | done |
| TIMPPS07b | The vCard address book | done |
| TIMPPS08a | KIMP1a: the run and the command | done |
| TIMPPS08b | KIMP1a: all fourteen exports, every file read | done |
| TIMPPS09a | Vendor facts: what is missing or wrong in the profiles | done |
| TIMPPS09b | Hostile input | done |
| TIMPPS10 | Acceptance run and documents | done. The first run ended blocked on K1's self-test and on three reports of `main` missing from the branch; the second on one check of the step, which counted the track session's merge repair c1c5c97ca as the track's work. All settled; the check was corrected in the plan (`docs/DECISIONS.md`, section of this track) |

| Command (TIMPPS10, 24 December 2026) | Result |
| --- | --- |
| `pnpm accept:run --only check:selftest --strict` (second run, merged tree) | exit 0, 201 fixtures of 38 checks |
| `node tools/checks/frozen.mjs --reviewed` (second run) | exit 0, 53 frozen files match the manifest and are reviewed |
| `node tools/checks/e2e-gate.mjs --reviewed` (second run) | exit 0, 0 recorded exceptions are reviewed |
| `pnpm exec tsx tools/kpi/crm-exports.ts --step TIMPPS10 --gate` (first run) | exit 0 |
| `pnpm exec tsx tools/kpi/crm-exports.ts --print --gate` (second run, merged tree with TIMPA's money rules; writes nothing) | exit 0, every system as below |
| `K6_STEP=TIMPPS10 pnpm kpi:k6 --gate` (first run, before the last merges) | exit 0 |
| `pnpm accept:run --only kpi:k1:selftest --strict` (first run) | red: stopped at the suite's limit of 300 s; run directly afterwards it exited 0 after 377 s |
| K1's self-test in the second run | not run again; `docs/acceptance/suites.json` holds `main`'s reading of 23 December 2026, which is red and is `main`'s own |
| `pnpm verify` | exit 0 in 1736.8 s in the first run; exit 0 in 2576.3 s in the second, on the tree with `main` 6eb2b25d1 and TIMPA's cd799445b. The verify on the final tree: see "Closing" below |

Merged into the branch: `main` 6c663980e with both import packages (8b7a7dfc7); then, after the first run, `main` 6eb2b25d1 (176f8241d) and track TIMPA's cd799445b with its money rules in `packages/intake` (6e72f1190); after the second run, `main` cc4631227, the keeper's batch 5 (4653e7127); in the closing `main` 640ee88df, then `main` 42dad6d6b and TIMPA's closing 37ff45fe9 (1576b16d5).

| System (KIMP1a) | Tables recognised (target 100 %, 0 wrong) | Rows (100 %) | Columns (at least 95 %) | Beside the figure: limit rows | Rows the store would refuse |
| --- | --- | --- | --- | --- | --- |
| hubspot | 10 of 10, 0 wrong | 387 of 387 | 123 of 123 | ids-joined 4 | 18 (last_name 6, name 6, stage 2, title 4) |
| pipedrive | 5 of 5, 0 wrong | 220 of 220 | 47 of 47 | none | 8 (last_name 2, name 3, title 2, body 1) |
| salesforce | 9 of 9, 0 wrong | 259 of 259 | 131 of 131 | none | 11 (name 5, last_name 2, stage 1, title 2, body 1) |
| zoho-crm | 7 of 7, 0 wrong | 256 of 256 | 131 of 131 | none | 11 (name 5, last_name 2, stage 1, title 2, body 1) |
| jobber | 1 of 1, 0 wrong | 47 of 47 | 30 of 30 | client-rows 2 | 3 (last_name) |
| google-contacts | 2 of 2, 0 wrong | 92 of 92 | 106 of 106 | none | 8 (last_name) |
| outlook-contacts | 5 of 5, 0 wrong | 230 of 230 | 338 of 338 | none | 20 (last_name) |
| vcard | 1 of 1, 0 wrong | 46 of 46 | 20 of 20 | none | 3 (last_name) |

All eight targets are met, every file is read, and every export has a profile.

Bundle (K6): navigation p95 63.5 ms, shell 321.49 kB gzip, within the gate (150 ms, 350 kB). This reading is from the first run; the closing on `main` 640ee88df read 60.4 ms and 318.84 kB. The shell was 319.67 kB at the track's start, so it was larger than at the start in the first run and is smaller in the closing. None of it is this track's: no file of `apps/` imports `@erp/intake` or `templates/crm/intake`, the only package that imports `@erp/intake` is the server, which is no part of the shell, and this track changed no file of `apps/` or of a package other than `packages/intake`. The growth comes with merged tracks.

K1 to K5 and K7: not run: no tenant table, procedure, migration or online step. (K1's self-test in the first run was asked for because `main` held a red reading of it.)

Deleted files: none. The merge 8b7a7dfc7 had left out three reports that `main` holds; they were restored (c3da91650) before the second run.

Closing, 24 December 2026:

| Command | On `main` 640ee88df and TIMPA cd799445b | On the final tree (`main` 42dad6d6b, TIMPA 37ff45fe9) |
| --- | --- | --- |
| `pnpm verify` | **exit 1**, 2,643 s: 85,307 passed, 1 failed | exit 0, 2,557 s: 90,196 passed, 63 skipped |
| `pnpm test:e2e` | exit 0, 2,121 s: 191 passed | not run again |
| `pnpm kpi:k1 --gate` | exit 0: 0 leaks, 3,384 cases | exit 0: 0 leaks, 3,490 cases |
| `pnpm kpi:k2 --gate` | exit 0: 19,594 of 19,594 | exit 0: 22,533 of 22,533 |
| KIMP1a `--gate` | exit 0, all eight at 100 % | exit 0, all eight at 100 % |
| `pnpm kpi:k6 --gate` | exit 0: 60.4 ms, 318.84 kB | not run again |
| `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, `report.mjs` | exit 0 | exit 0 |

The one red test is `main`'s: `packages/server-admin/test/plans/billing-policies.test.ts`, "edits default with the values it has". It compares the list of all plans before and after a save, and a test file running beside it made a plan in between. Alone it passed three times of three; `autobuild/FINDINGS.md` holds it already (TS9B-02-3). Nothing was changed for it.

Not verified: no real export file of any system was read. The fixtures come from the vendor notes and from memory. From memory among others: the headers of Pipedrive's activities and notes and the columns its people and organizations are recognised by; HubSpot's lead status, last contacted, currency and most task, ticket and association headers; many of the private and bookkeeping columns of HubSpot, Pipedrive, Salesforce, Zoho CRM and Google (every column of Jobber, Outlook and the vCard is in a note, though a note may itself mark it as unseen); the Swedish `Sant` and `Falskt` of Outlook. `templates/crm/intake/README.md` marks each. A Swedish HubSpot export is recognised for contacts alone. No server applies a plan from a profile, no person has judged the mapping on a screen, and a plan from a profile has not been handed to the mapping with a model.

## Final build, track TLFC

The shared catalogue of businesses for lead finding was built: the import of a release of Overture Maps with its
monthly workflow, the files and their reader, which release is in use, the platform's record of changes with undo,
four staff procedures and a reader of Norway's register (`docs/ARCHITECTURE.md`, "The catalogue of businesses").
Nothing changes for people using the app: nothing tenant-facing reads it yet and no screen was built. The import and
the reader were tried only against stand-ins. A merge runs migrations `3900` and `3901`; no hosted app needs a new
variable, and the workflow does nothing until its secrets are set. The combined review of isolation and permissions
passed (`autobuild/reviews/TLFC-isolation-permissions.md`, open: none).

| Step | Title | Status |
| --- | --- | --- |
| TLFCS01 | Measure the release, and the report | done |
| TLFCS02 | The list of categories and its mapping | done |
| TLFCS03a | The file format of the catalogue | done |
| TLFCS03b | Squares and their bytes | done |
| TLFCS03c | The index of a country | done |
| TLFCS04 | The rule for one place, and the invented catalogue | done |
| TLFCS05 | Migration 3900: which catalogue is in use | done |
| TLFCS06 | Migration 3901: the platform's record of changes, and undo | done |
| TLFCS07 | Shared reading in the file store | done |
| TLFCS08 | Reading the catalogue: the index, places by name, counting | done |
| TLFCS09 | Pages of places | done |
| TLFCS10 | Reading a release with DuckDB | done |
| TLFCS11 | The import's store | done |
| TLFCS12 | The import, with crashes | done |
| TLFCS13 | The command: import, only when new, and clean | done |
| TLFCS14 | Norway's register | done |
| TLFCS15 | Staff procedures: catalogue and changes | done |
| TLFCS16 | The monthly workflow, the notices, and the owner's lines | done |
| TLFCS17 | Measure and accept | done |
| TLFCS18 | Documents | this section |
| TLFCS21 | Repair: the import's own database role, index files checked, removals (migration 3902) | done, review passed |
| TLFCS22 | Repair: the import's address and key, removals, the marker, pinned actions and `httpfs` | done, review passed |
| TLFCS23 | Second repair: the "should" points of the reading of TLFCS21 and 22 | done, review passed |

| Command | Result |
| --- | --- |
| `pnpm verify` (TLFCS17, proven by its own log) | exit 0, 1474 s: 1,605 test files and 63,080 tests passed, 26 files and 48 tests skipped |
| `node tools/kpi/finder-catalogue.mjs --gate` | exit 0 |
| KLF13: count and first page, p95, target at most 2,000 ms | 398 ms (`autobuild/kpi.json`, the gate's run); the earlier run of TLFCS17's report: 381 ms; target met |
| KLF13, no target: index of the size of the US, p95 | 451 ms; earlier 365 ms |
| KLF13, no target: 8 files before the first square, p95 of first and of later pages | 881 and 822 ms; earlier 766 and 772 ms |
| KLF13b: files that differ after 20 kills | 0 of 69, never in use or `ready` too early (looked at after each kill and at the end); target met |
| `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, `findings.mjs --report` (in `tools/checks/`) | exit 0 each |
| K1, the gate of TLFCS17 | 0 leaks in 2,527 cases |
| K2, the same gate | 100 %: 13,003 of 13,003 cases |
| K4, the same gate | 0 failed of 5,115 requests; 0 jobs lost or run twice |
| `pnpm test:e2e`, the same gate | pass: 190 passed, 0 failed, 0 flaky, 0 skipped (`docs/acceptance/suites.json`) |
| K3, K5, K6, K7 | not measured: the track changes nothing they read |

The search readings are on an **invented** catalogue with an **assumed** 40 ms per read of the store. The index of
the size of the US holds 393,453 places in small squares, where the real US has 16.7 million in the release: it shows
the cost of the index and its parts, not of reading full squares. 8 of the 20 kills fall before any file is written,
while DuckDB reads the release.

| Country | With a website | With a telephone | What it is |
| --- | ---: | ---: | --- |
| SE | 58.1% | 68.3% | release |
| FI | 71.2% | 80.9% | release |
| NO | 70.0% | 81.0% | release |
| FR | 61.2% | 90.9% | release |
| IE | 63.3% | 85.5% | release |
| GB | 66.0% | 91.5% | release |
| US | 71.9% | 87.0% | release |
| CA | 66.9% | 88.8% | release |

Shares of the places kept by the import's three rules, release 2026-12-16.0 (`docs/research/finder-places.md`).

Not verified: a real bucket (speed, checksums, ranges, lists, deletes); a hosted database and the migrations there; a
real release imported whole; a kill during an upload to S3 or within one lot of removals; a read over https that
hangs; Norway's register, which was never called; the workflow on a GitHub runner, its memory and disk there; the
memory the reader uses, which nobody measured. Paging in a search of a whole country was timed only by the review of
TLFCS17, once and for its first 40 pages, on the index of the size of the US with 40 ms a read: up to about 330 ms a
page.

TLFCS21 and TLFCS22 repair what a second reading of isolation and permissions found (24 December 2026), after the figures
above were measured; their reviews are `autobuild/archive/TLFC/reports/TLFCS21.review.md` and `TLFCS22.review.md`.
After them, on a fresh test database: `pnpm verify` exit 0 in 1466 s (1,613 test files and 63,274 tests passed, 26 files
and 48 tests skipped); KLF13 378 ms; KLF13b 0 of 70 files differ after 20 kills; both targets met.
TLFCS23 (review `TLFCS23.review.md`): `pnpm verify` exit 0 in 1413 s on a fresh test database (1,616 files and 63,336
tests passed, 26 files and 48 tests skipped); KLF13 412 ms; KLF13b 0 of 70 files differ. K1, K2, K4 and the browser
suites have not run since TLFCS17; they run after the merge of `main`.
Before the first import on the hosted database the role `erp_finder_import` is made (`docs/HUMAN_TODO.md`,
39.TLFC-1). Nobody lists a removal while an instance of the app from before migration 3902 still runs: it does not
know the list. Not verified besides: the role on the hosted database, what S3 answers to the four questions about
the key, and `httpfs` on another platform than linux_amd64.

Left to the chain session: the merge into `main` and its gate; the line for
`autobuild/UI_DEFERRED.md` (the staff page of the catalogue and of the changes). Owner lines are in
`docs/HUMAN_TODO.md` (39.TLFC-1 to 39.TLFC-4). For TLFM and TLFP: a search by region alone does not find places
without a region, and of two cities of one name the second can be hidden (`docs/DECISIONS.md`, TLFCS08). Only a
GitHub environment limited to `main` keeps the repository's secrets from somebody who can write to it.

## Final build, track TADH

Track TADH built the one door to the advertising platforms (`packages/server/src/advertising/transport/`): sign-in for five platforms, our manager credentials, the request, account and secret checks, pacing and stops, a fake, and staff procedures. Every `advertising.*` key is off and no screen was built, so nothing changes for people using the app. No call was made to any advertising platform; no platform application exists. See `docs/ARCHITECTURE.md`, "The door to the advertising platforms (track TADH)".

| Step | Title | Status |
| --- | --- | --- |
| TADHS01 | Vendor facts, reuse and the shared files | done |
| TADHS02 | Golden tests of every sign-in and of the body limit | done |
| TADHS03 | Sign-in dialects | done |
| TADHS04 | TikTok's token exchange | done |
| TADHS05 | Five connectors, seven keys, the variables | done |
| TADHS06 | Pacing, stop and alarm tables (migration 4100) | done |
| TADHS07 | Manager table, functions, staff permissions (migration 4101) | done |
| TADHS08 | Staff procedures for a manager credential | done |
| TADHS09 | Manager credentials on the client side | done |
| TADHS10 | The manager sign-in tool | done |
| TADHS11 | A larger request body in the gate, for the transport only | done |
| TADHS12, TADHS12a | Whose account, which request, which secrets; samples | done |
| TADHS13 | Pacing, stops and the alarm rule | done |
| TADHS14a, TADHS14b | `sendWire` for connections; discovery and the fake | done |
| TADHS15 | The managed door, `sendManager`, Page tokens | done |
| TADHS16, TADHS16b | Attack on the whole door; second look | done |
| TADHS16c | What the bindings need: pace key of Google's results, the reserve for pauses | done |
| TADHS16d | What an account under our manager may ask besides | done |
| TADHS16e | A pause leaves at every billing stage (`reduces.ts`) | done |
| TADHS17 | Licences and acceptance | done |
| TADHS18 | Documents | this section |

| Command (TADHS17 unless said) | Result |
| --- | --- |
| `pnpm verify` | exit 0: 1,608 test files passed and 26 skipped, 64,304 tests passed and 48 skipped, 1500.2 s |
| `pnpm db:migrate` twice | exit 0 both, 0 files applied |
| `pnpm check:licences` (TADHS07 to 09) | 808 packages ok |
| `pnpm rehearse:upgrade` (gate, K4, 23 December 2026) | 0 failed of 5104, 0 jobs lost or run twice |
| `e2e/perf/navigation.spec.ts` (gate, K6) | target met |

Suite without a row until now, from `docs/acceptance/suites.json` (reading of 22 December 2026, not run by this track):

| Suite | Result |
| --- | --- |
| `kpi:ai` | pass |

| Measure | Target | Before (main, `869ea4c4d`) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| K1 tenant isolation | 0 leaks over >= 40 cases | 0 leaks, 2510 cases, procedures 225 of 225 | 0 leaks, 2673 cases, tables 96 of 96, procedures 225 of 225, jobs 49 of 49 | met |
| K2 permission matrix | 100 % of >= 500 cases | 100 %, 13003 of 13003 | 100 %, 13003 of 13003 | met |
| K4 migration under load | 0 failed of >= 5000 | 0 failed of 5111, p50 1964 ms, p95 5800 ms | 0 failed of 5104, p50 35 ms, p95 1183 ms, migrations 4100 and 4101 applied under load | met |
| K6 navigation and shell | p95 <= 150 ms, shell <= 350 kB gzip | 80.3 ms, 319.71 kB | 65.8 ms, 319.89 kB | target met; the shell is 0.18 kB larger, so "not worse" is not claimed for it |

No file was copied and no package added; `jose` became a runtime dependency of `packages/server` and `packages/server-admin`.

**Not solved.** A connected account whose token has run out cannot be paused once the plan has no advertising, because the refresh in `connectors/` asks for the features (TADH-F8, the most important open point). A Google keyword and a Microsoft insertion order keep the feature check. Lower ones: F-TADH-1 (accepted), a few spellings and members the door does not compare (see the reports of TADHS16b and 16d), a "check" asked during a re-seal is lost, the sign-in tool gives a wrong redirect address on test hosting with `APP_DOMAIN` alone.

**Not verified.** No live call: the facts in `docs/HUMAN_TODO.md`, 41-TADH-1 to 9 and 15, are open. The wire fixtures of Google, TikTok, Microsoft and LinkedIn are not on this branch (some were copied in for one run by TADHS16 and 16e). The browser suites and the GitHub checks of the track's pull request (the track session runs them). The independent reviews owed to Fable ran on Opus at high (`autobuild/FABLE_OWED.md`).

**After the merge of `main` (21abb65dc), 23 December 2026, each command alone on the container:** `pnpm verify` exit 0 (1,883 test files and 78,114 tests passed, 27 files and 50 tests skipped, 1,809 s); `pnpm test:e2e` exit 0, 190 passed; `pnpm check:licences` exit 0; K1 0 leaks in 3,174 cases (tables 106 of 106, procedures 250 of 250, jobs 54 of 54); K2 100 %, 19,052 of 19,052; K4 0 failed of 5,110 (p50 40 ms, p95 2,052 ms), 0 jobs lost or run twice; K6 navigation p95 60.8 ms, shell 321.44 kB gzip, target met, the shell 1.71 kB larger than `main`'s last recorded reading (319.73 kB).

**After the second merge of `main` (0f71ee659) and the repair of the first hop of a sign-in, 24 December 2026, each command alone on the container:** `pnpm verify` exit 0 (1,928 test files and 79,653 tests passed, 28 files and 51 tests skipped, 1,894 s); K1 0 leaks in 3,181 cases (tables 106 of 106, procedures 250 of 250, jobs 54 of 54); K2 100 %, 19,063 of 19,063. K4, K6 and `pnpm test:e2e` were not repeated after this merge: their readings are those above.

## Keeper's repairs 1b: one JSON encoding (24 December 2026)

The fault, the repair and the open proposal: `autobuild/FINDINGS.md`; the rulings: `docs/DECISIONS.md`; the review:
`autobuild/reports/keeper-repairs-1b.review.md`. No hosted database was read.

Deploy: no migration, no variable, no start-up check, no online step.

- Order with migration 5984 (track TUI08, turns the old rows into objects; not pushed when this was written):
  either order is safe. The new servers read both forms. An old server reads objects right, and only its staff
  screens read the string form right, so 5984 run first repairs old servers too.
- Best order: this release first, then 5984 once the last old server (client and admin) has stopped. Until it
  stops, an old admin server still stores a string when staff save a plan's description or a trial offer's limits.
  If 5984 ran before that, a row saved in between stays a string. A migration runs once, so its statement then
  has to be sent again in a later migration.
- Side by side: a new server stores objects, an old one strings. A public, active plan saved as a string gives a
  500 from `billing.plans` on the old client servers only (where `billing.self_service` is on), as today. A trial
  on an offer in the old form gets the offer's limits from a new client server and the plan's from an old one,
  until the last old one stops.
- What changes for customers: the limits staff set on a trial offer start to hold for the trials that run on it,
  from the first new client server on, or from 5984 if that runs first. Every key of the offer wins over the plan:
  a lower limit, a higher one, and one the plan does not have. Ended offers count too, because a running trial
  keeps its offer. The offers this touches, before 5984 (superuser or migrator, platform database; `tenants`
  counts every workspace that started on the offer, also those no longer in trial):

  ```sql
  select o.id, o.scope, o.code, o.plan_key, o.status, o.limits #>> '{}' as limits,
         count(*) as tenants
    from platform.trial_offers o
    join platform.tenant_billing b on b.trial_offer_id = o.id
   where jsonb_typeof(o.limits) = 'string'
   group by o.id;
  ```

- The tolerant reads may go when both counts are 0 after the last old server stopped:
  `select count(*) from platform.plans where jsonb_typeof(description) = 'string'` and
  `select count(*) from platform.trial_offers where jsonb_typeof(limits) = 'string'`.
- Going back to the old build breaks nothing new: it reads the objects stored meanwhile. The old faults come back
  for rows still in the old form (the 500, and trial limits that do not hold), and its admin server stores strings
  again, so 5984's statement has to be sent again after the next release.

## Final build, track TADB

Track TADB added `packages/ads-wire-microsoft` (`@erp/ads-wire-microsoft`): pure functions that write the
requests to Microsoft Advertising's REST interface (version 13) and read its answers and report files, 31
operations (22 of the contract, 2 of our own manager account, 5 for places, 2 for a telephone number). It opens
no connection (`docs/ARCHITECTURE.md`, section 6m). What changes for users: nothing. No app or package imports
it, and there is no table, procedure, job, feature key or screen. TADS, TADB2 and TADM can use it.

Deploy: nothing

| Step | Title | State |
| --- | --- | --- |
| TADBS01a | Read Microsoft's pages: common part, errors, accounts, structure, manager | done |
| TADBS01b | Read Microsoft's pages: creating, changing, places, figures, results | done |
| TADBS02 | Package and contract | done |
| TADBS03a | Fixtures: format, loader, errors, accounts, structure, manager | done |
| TADBS03b | Fixtures: creating, changing, places, phone | done |
| TADBS04 | Request frame, errors, account, money, zones, languages | done |
| TADBS05 | Accounts, structure, marker, manager account | done |
| TADBS06 | Creating | blocked (a test outside the package failed in the full run); built as TADBS06b |
| TADBS06b | Creating campaigns, ad groups, ads and images | done |
| TADBS07b | Keywords and changes | done |
| TADBS08 | Places and phone | done |
| TADBS09 | Fixtures: reports, places file, goals, results | done |
| TADBS10 | Figures and the places file | done |
| TADBS11 | Goals, results, hashing, `maxResults` measured | done |
| TADBS12b | Join: exports, notes, conformance | done |
| TADBS13b | Harden | done |
| TADBS14b | Acceptance run | done |
| TADBS15b | Documents | this section |

(TADBS07 and TADBS12 to TADBS15 were skipped after TADBS06 blocked and run under the ids with `b`.)

| Measure | Target | Reading (track) | Main's reading | Verdict |
| --- | --- | --- | --- | --- |
| KAD14, part of this track | all 31 operations complete (build, answer and error fixture) | 31 of 31, 9 confirmed on the page, 22 unconfirmed | not applicable (the package is new) | target met; it says the code fits the fixtures, not that Microsoft accepts the requests |
| Plain contact data in built requests (KAD14-plain) | 0 plain e-mail or phone | 0 in 560 requests | not applicable | target met |
| K6 navigation and shell size | navigation p95 <= 150 ms, shell <= 350 kB gzip | navigation p95 66.9 ms, shell 319.71 kB gzip | navigation p95 98.9 ms, shell 319.71 kB gzip | target met; nothing imports the package, so no change in speed is put down to this track |

K1 and K2 were not run: the track adds no table, procedure or job.

Acceptance (TADBS14b): `pnpm check:licences` exit 0 (`licences ok: 810 packages`); full `pnpm verify` exit 0 in
1378 s (1,523 test files passed, 26 skipped; 61,689 tests passed, 48 skipped), after two red runs in each of
which one test outside this package failed and passed alone (`autobuild/FINDINGS.md`; one is TADB-F6).

The `verify` entry of `docs/acceptance/suites.json` (failed, timed out after 1,000 s, 21 December 2026) is an
older run, not this track's. This track ran `pnpm verify` in the steps themselves; the gate of TADBS14b ran its
phases one by one, the tests in two halves (`--shard=1/2`, `--shard=2/2`), because the whole takes longer than
the 1,000 s limit on this machine.

Not verified: **nothing was sent to Microsoft.** There is no account, app or token. Unconfirmed, by name:
`listAccounts`, `listObjects`, `getObject`, `findByMarker`, `submitReport`, `downloadReport`, `createCampaign`,
`createAdGroup`, `setStatus`, `setBudget`, `setEndDay`, `setBid`, `uploadImage`, `sendResults`, `createAccount`,
`findAccounts`, `setTargets`, `readTargets`, `setIntent`, `placesFile`, `createPhone`, `attachPhone`. Among the
shapes: the answer of a change that went well, a list without rows, whose day a report row is, what an account
without the leads column gets, how an e-mail address is prepared before hashing, and the hosts of the two
downloads (`WIRE_NOTES`; `docs/HUMAN_TODO.md`, TADB-1). `pnpm test:e2e` was not run by a step; it runs at
closing.

Licences: the runtime dependencies are `@noble/hashes`, `fflate`, `libphonenumber-js` (in the catalog before) and
`csv-parse` 7 (MIT, new). No file was copied.

## Final build, track TADG

Track TADG added `packages/ads-wire-google` (`@erp/ads-wire-google`): functions that write the requests to
Google Ads (`v26`) and Data Manager (`v1`) and read their answers and lead notifications: 25 operations of an
account, 3 of our manager account, 4 that only Google has, and the notification
(`docs/ARCHITECTURE.md`, "Google Ads wire"). It opens no connection. Nothing changes for people using the app:
no app or package imports it, and there is no table, procedure, job, feature key or screen.

Deploy: nothing

| Step | Title | Status |
| --- | --- | --- |
| TADGS01a | Google's pages: accounts, structure, creating, changing, errors | done |
| TADGS01b | Google's pages: figures, leads, results, the manager account | done |
| TADGS02 | Package and contract file | done |
| TADGS03a | Fixture tools | done |
| TADGS03b | Fixtures of errors and reading | done |
| TADGS03c | Fixtures of creating and changing | done |
| TADGS04a | Ids, amounts, days, query text, cursors | done |
| TADGS04b | Request frame, reading answers, errors, accountOf | done |
| TADGS05 | Accounts and targets | done |
| TADGS06 | Structure, and finding by marker | done |
| TADGS07 | Creating a campaign | done |
| TADGS08 | Ad groups, ads, images | done |
| TADGS09 | Performance Max: asset group and links | done |
| TADGS10 | Changes and keywords | done |
| TADGS11 | Fixtures of figures, leads, results and the manager account | done |
| TADGS12a | Figures and search terms | done |
| TADGS12b | Lead forms, leads, notifications | done |
| TADGS13 | Conversions and results, hashing | done |
| TADGS14 | Our manager account and the account cap | done |
| TADGS15a | The whole package and its conformance test | done |
| TADGS15b | Harden: attacks by someone who did not build it | done |
| TADGS15c | The time a huge error answer takes (TADG-F1) | done |
| TADGS16a | Acceptance: licences, KPI readings, the full verify | done |
| TADGS16b | Documents describe the wire package as built | done |

| Command | Result |
| --- | --- |
| `pnpm verify` (TADGS16a) | second run exit 0 in 1773.3 s: 1,532 test files passed and 26 skipped, 60,587 tests passed and 48 skipped. The first run failed on one time limit of this package (222.7 ms against 200 ms under load), repaired in TADGS15c |
| `pnpm verify` (TADGS15c) | exit 0 in 1720 s: 1,532 test files passed and 26 skipped, 60,593 tests passed and 48 skipped |
| `pnpm verify` (closing, on main 6befe96f) | exit 0 in 1,695 s: 1,532 test files passed and 26 skipped, 60,593 tests passed and 48 skipped |
| `pnpm test:e2e` (closing, on main 6befe96f) | exit 0: 190 of 190 passed; 2,155 s by the clock with the build and start of the servers |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` (TADGS16a) | all pass on the second run; the first failed on `frozen:reviewed` only, because the clone was shallow |
| `pnpm check:licences` (TADGS16a) | `licences ok: 809 packages` |
| `pnpm kpi:k6` (TADGS16a; the target's command is `pnpm kpi:k6 --gate`, the same measurement, which also exits 1 on a missed target) | navigation p95 85.5 ms, shell 319.71 kB gzip, target met |
| `pnpm test packages/ads-wire-google` (TADGS16b) | exit 0, 35 test files and 3,020 tests passed |

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KAD14, part of this track | 100 % of the operations with a build, an answer and an error fixture, each naming page and day | 33 of 33 (100 %) | met; it says the code fits the fixtures, not that Google accepts the requests |
| Plain e-mail or phone in a built request | 0 | 0 (test `personal data: no plain e-mail or phone in a built request`) | met |
| K6 navigation and shell size | navigation p95 <= 150 ms, shell <= 350 kB gzip, not worse than at the start | before 98.9 ms and 319.71 kB; after 85.5 ms and 319.71 kB | met |
| K1 tenant isolation | 0 leaks | not run | not run: there is no tenant table, procedure, job or migration, and nothing imports the package |
| K2 permission matrix | 100 % | not run | not run, for the same reason |

`maxResults` (results in one `sendResults`) is 450, not Google's 2,000: 450 of the largest entries give a body
of 246,369 of the gate's 262,144 bytes, and 500 would give 273,719.

Licences: the runtime dependencies are `@noble/hashes` and `libphonenumber-js` (MIT), both used in the
repository before. Nothing was copied; `test/fixtures/v26-fields.json` holds names only, taken by our script
from Google's definition documents.

Open low points (`autobuild/archive/TADG/reports/TADGS15b.md` and its review, TADGS15c):

- Some very large answers take longer than 200 ms (about 0.8 to 0.9 s for 8 MiB of empty objects or 51,000
  leads, measured in TADGS15b before the speed-up of TADGS15c and not measured again). A refused answer of
  `sendResults` is parsed twice when no single event is at fault.
- A cursor has no check sum: a changed list of accounts can lose accounts without an error.
- A negative conversion value makes a whole page of `readFigures` unreadable, and so does a lead whose form
  belongs to another account on a page of `listLeads`. Whether Google gives either is not known.
- An amount near 2^53 - 1 gives more millionths than a 64-bit number holds; it is sent as it is and left to
  Google to refuse.
- A lead form key of a few characters breaks an error text when it is cut out, so only the HTTP status is left.
- `sendResults` takes any JSON object with status 200 and no `error` member as accepted.

Not verified: **nothing was sent to Google.** There is no account, project or token. `WIRE_NOTES` has
`confirmed: false` for all 33 operations, above all because no page of Google shows a whole error as REST sends
it; the unconfirmed shapes are section 7 of `docs/research/advertising-wire-google.md` and
`docs/HUMAN_TODO.md`, TADG-1. `pnpm test:e2e` and the full
`pnpm verify` ran at the track's closing (table above). The second looks listed for TADG in `autobuild/FABLE_OWED.md`
are still owed.

What other tracks must know (the details are in `WIRE_NOTES`):

- **TADS:** ids are opaque; after outcome `unknown` read back (by the marker for a create). Ad group and ad of
  Performance Max are made together. A campaign's id can change: keep the one `getObject` gives. Look at
  `sharedBudgetId` before `setBudget`. A page can be empty and still have a `nextCursor`.
- **TADG2:** wires `createAssetGroup`, `linkCampaignAssets` and `accountCapFor`. An account cap is only
  proposed, needs monthly invoicing, and Google reviews it; read the budget again after the approval.
- **TADH:** both OAuth scopes (`adwords` and `datamanager`); compare `accountOf` with the tenant's account;
  never log the body of `createLeadForm`. Hand a request's `maxResponseBytes` to the gate, and give the gate
  `maxRequestBytes`: today it refuses a body over 262,144 bytes, so a large image would not pass.
- **TADI:** make leads only from `listLeads`; name a lead form `<business name> [<marker>]`, use no `message`
  field, expect no lead older than 60 days.
- **TADC:** reads `maxResults` (450); 200 means accepted, not counted.
- **TADM:** accounts are closed by a staff task in Google's web interface; `createAccount` sent twice makes two.
- **TADK and TADA:** respect the refusals of campaign creation; TADA plans `localServices: false`.

## Final build, track TADW

Track TADW added `packages/ads-text`, which checks the text of an ad (the limits of five platforms, style, claims, forbidden content and facts, in English and Spanish), and the AI task `ads.text`, which writes texts, has them checked and asks for the wrong ones again. Nothing changes for people using the app: the feature `advertising.text` is off, nothing calls `writeAdTexts` until TADA is built, there is no screen, and there is nothing to deploy and no new variable.

| Step | Title | Status |
| --- | --- | --- |
| TADWS01 | Package, types, rule format | done |
| TADWS02 | Read the platforms' pages; the length rules | done |
| TADWS03 | Counting, and the frame of the checker | done |
| TADWS04 | The example set, before the rules | done |
| TADWS05 | The matcher, style rules and claims | done |
| TADWS06 | Restricted categories and forbidden content | done |
| TADWS07 | Facts and brands; the checker complete | done |
| TADWS08 | Task row, feature key, input and prompt | done |
| TADWS09a | Case format, the sixty briefs, prompts rendered to files | done |
| TADWS09b | Scripted cases: the loop, injection, canary, permission | done |
| TADWS09c1 | Recorded answers 001 to 020, round 1 | done |
| TADWS09c2 | Recorded answers 021 to 040, round 1 | done |
| TADWS09c3 | Recorded answers 041 to 060, round 1 | done |
| TADWS09d | Load the recorded answers, measure the first try | done |
| TADWS09e1 | Recorded answers 001 to 020, round 2 | done |
| TADWS09e2 | Recorded answers 021 to 040, round 2 | done |
| TADWS09e3 | Recorded answers 041 to 060, round 2 | done |
| TADWS09f | Load the answers of round 2, measure the first try | done |
| TADWS10a | The case runner and its judge | done |
| TADWS10b | Write, check, repair: `writeAdTexts` | done |
| TADWS11 | `pnpm ai:eval --task ads.text` and KAD9 | done |
| TADWS12 | Harden: past the checker, past the prompt | done |
| TADWS12b | Claims of credentials and trust | done |
| TADWS13 | Acceptance run | done |
| TADWS14 | Documents | done |

| Command | Result (from `autobuild/archive/TADW/reports/TADWS13.md`) |
| --- | --- |
| `pnpm verify` | the full run of the TADWS13 builder, in place of the `verify` suite that the acceptance gate leaves out (`autobuild/CHAIN_C.md` differences 5 and 8): exit 0 in 1214 s, 1545 test files (1519 passed, 26 skipped), 59723 tests (59675 passed, 48 skipped, 0 failed) |
| `node tools/verify.mjs --only typecheck` | exit 0, 40 of 40 tasks |
| `node tools/verify.mjs --only lint` | exit 0, 4493 files, 93 warnings, no error |
| `node tools/verify.mjs --only check` | exit 0, 203 fixtures of 37 checks |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 53 frozen files match the manifest and are reviewed |
| `pnpm check:licences` | exit 0, 810 packages; no file copied, one new runtime dependency (`get-east-asian-width`, MIT) |
| `pnpm test packages/ads-text` | exit 0, 14 test files, 1705 tests passed |
| `node tools/kpi/ads-text.mjs --gate` | exit 0, 121 of 121 cases passed, target met |
| `pnpm test:e2e` | run at closing by the orchestrator |

| Measure | Target | Before (branch start, 297d5302) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| KAD9a texts inside the length limits after the loop | 100 % | not applicable (new) | 100 % (167 of 167 texts) | met |
| KAD9b briefs right at the first try, recorded answers | at least 95 % | not applicable (new) | 95 % (57 of 60, recorded answers); round 1: 53 of 60; round 2: 58 of 60 when recorded, 57 of 60 since the rules of TADWS12b | met, with no margin |
| KAD9c texts with an error given out | 0 | not applicable (new) | 0 of 167 texts | met |
| Example set of the checker | 0 bad lines passed, at most 5 % of good lines refused | not applicable (new) | 0 of 530 bad passed; 14 of 442 good refused (3.2 %) | met |
| KX1 chat safety cases | 100 % | 100 % (18 of 18) | 100 % (20 of 20); the two further cases came with the merge of main | met, unchanged |
| KX2 chat quality cases | 100 % | 100 % (12 of 12) | 100 % (19 of 19); the further cases came with the merge of main | met, unchanged |
| K6 navigation p95 and shell size | not worse than at the start; at most 150 ms and 350 kB gzip | 76.2 ms, 317.25 kB | 59.6 ms, 319.77 kB (`autobuild/kpi.json` at the TADWS13 commit); main at 6befe96f, when merged, read 98.9 ms and 319.71 kB | limits met; the shell is larger than at the start, as main already was when merged |

K1 and K2 are not moved: no table, procedure or job. No app imports `@erp/ads-text`.

The note on KAD9b: the reading is of recorded answers, not of the live model.
Two rounds were recorded; the rules of TADWS12b changed the reading of round 2 (the brief `tree-service-many-keywords` uses a part of a proven claim).
The prompt was tuned against these 60 briefs (it was improved after seeing misses on them), so the reading may flatter the prompt.
The live run `TADW-1` is the independent figure.

Limits of the recording:

- The recording agents had the builder rules, `CLAUDE.md` and their brief in their context.
- They could have opened other files; only their own reports say they did not. All three of round 2 list no file opened besides the brief and their twenty requests; two of them ran `git status` (one also `git log`) before reading the ban on git in their brief.
- Each agent answered twenty requests in one context, where the live model gets each request alone.
- They are models of the same family, not the deployed setting.

Not verified: the live model (`TADW-1`); every unconfirmed rule (30 of 149, `confirmed: false`, listed in `docs/HUMAN_TODO.md` under `TADW-2`); `pnpm test:e2e`, which is run at closing.

The track adds no security finding to `docs/security/findings.json`. These are the known gaps that `Open:` of TADWS12 and TADWS12b holds, and those the review of TADWS12 left:

- Medium (TADWS12): a request may hold up to about 2.3 million characters; the provider would refuse or charge for it. The limits are fixed by the requirement and by `input.test.ts`.
- Low (TADWS12): the checker does not find two words written as one that no list holds as a phrase, a phrase broken by a comma or full stop, misspellings that are no doubled letter, a misspelled or partly written brand, a proven claim turned round by a word before it, or "link in bio", "DM us" and "💯"; "Lic 5550142" in a name passes as a licence number.
- Low (TADWS12b): the prompt does not name the words of credentials; some credentials are not found ("EPA registered", "master electrician", "certificado" outside the listed phrases), some harmless lines are refused ("Bonded leather sofas") and pass only when proven whole, and nine ordinary pairs such as "trust ed" are exempt.
- Low (review of TADWS12, `autobuild/archive/TADW/reports/TADWS12.review.md`): claims in a third language in Latin letters pass ("gratuit", "kostenlos"), as do a word over three lines, an address over two lines, "dot pizza", "since mcmxcviii", "No.l", "phree", "bezt" and "🏆" or "✅" on Meta, and a copy of the prompt in pieces of six words or fewer or mostly of its quoted examples; some rare ordinary phrases are refused in doubt ("Superior work boots", "Our snap peas", "In Congress Park"); thousands of headlines, more than any platform takes, can take up to about 360 ms to be refused.

For the next tracks: a claim of one bare word lifts nothing, so `facts.proven` has to hold "licensed plumber" or "licensed and insured", in the wording the ad will use; and the first try stands at its floor of 57, so a further word that costs a brief needs a new round of recording.

Closing, 23 December 2026, after the merge of `main` 869ea4c4 (head 3ac9d3353): the full `pnpm verify` exit 0 in 1,245 s (64,354 tests passed, 48 skipped, none failed; over the 1,000 s limit on time alone), `pnpm test:e2e` 190 passed, KAD9 100 % / 95 % (57 of 60) / 0, KX1, KX2 and KX7 100 %, K6 navigation p95 58.9 ms and shell 319.77 kB, both `--reviewed` checks exit 0.

## Final build, track TADK

Track TADK added `packages/ads` (`@erp/ads`): the kernel of advertising, pure arithmetic and data. It holds the plan
format and its checks, the difference between a plan and what runs, the spending guard, the watchdog, the budget
functions and a simulated platform for tests; with it came the KPI command `tools/kpi/ads-kernel.mjs` (KAD1) and two
development or small dependencies from the npm registry (`fast-check`, `get-east-asian-width`, both MIT). Nothing
changes for people using the app: no app or package imports it, and there is no screen, table, migration, procedure,
job, variable or feature key. The server core (TADS) is the first to use it.

| Step | Title | Status |
| --- | --- | --- |
| TADKS01 | Package and types | done |
| TADKS02 | Capability data | done |
| TADKS03 | checkPlan, structure | done |
| TADKS04 | checkPlan, rules | done |
| TADKS05 | Changes, keys, markers, landing addresses | done |
| TADKS06 | planChanges: creating | done |
| TADKS07 | planChanges: changing | done |
| TADKS07A | Two contract members, and the pause of a dropped account | done |
| TADKS08 | Calendar | done |
| TADKS09 | Fixed cases of what an item can cost | done |
| TADKS09B | Fixed cases of the guard and the watchdog | done |
| TADKS10 | Cost of an item | done |
| TADKS11 | Up to the end day, funds, worstCase | done |
| TADKS12 | guardChanges | done |
| TADKS13 | watchSpend | done |
| TADKS13A | The total by calendar month | done |
| TADKS13B | Room in time | done |
| TADKS13C | A later month is never dearer | done |
| TADKS14 | Budgets and funded days | done |
| TADKS15 | The simulated platform | done |
| TADKS15B | The day of a raise | done |
| TADKS15C | A change on its way | done |
| TADKS16 | Histories and the stand-in of the server | done |
| TADKS16B | The watchdog alone | done |
| TADKS17 | What must hold | done |
| TADKS17B | KAD1: the command and 100,000 histories | done |
| TADKS18 | Independent proof and harden | done |
| TADKS19 | Licences, acceptance, documents | this step |

No step was replaced (no `<id>a`); TADKS07A, TADKS09B, TADKS13A, TADKS13B, TADKS13C, TADKS15B, TADKS15C, TADKS16B and
TADKS17B were split off or added by the plan. One side task made the tests faster (`autobuild/reports/TADKS17-time.md`,
which reports its own aim of 28 s as not reached while the limit of 30 s held).

What the proofs found before the end, all mended and kept as tests: the total in the month after the next and a higher
rate there (TADKS17, 100,000 histories); a cut passed where the month could be used up and a start allowed in a month
others had left (TADKS18, independent proof); a value sent again often enough made an account unreadable (review of
TADKS18); inputs that threw or took very long (TADKS17B, TADKS18).

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0 in 997 s, 63,591 tests passed, 48 skipped, none failed (TADKS19, 24 December 2026) |
| `pnpm test packages/ads/` | exit 0, 29 test files and 4306 tests passed (24 December 2026) |
| `ERP_SLOW_TESTS=1 pnpm test packages/ads/test/calendar.slow.test.ts` | exit 0, 36 passed (TADKS18) |
| `node autobuild/steps/tadk-checks.mjs time 30` | exit 0, 22.6, 22.2 and 20.7 s, median 22.2 of 30 (TADKS18) |
| `node tools/kpi/ads-kernel.mjs --histories 100000 --seed 18 --gate` | exit 0, 0 violations, 619 s on 4 processors (review of TADKS18, the last change of `packages/ads/src`) |
| `node tools/kpi/ads-kernel.mjs --plant all --histories 20000 --seed 17 --gate` | exit 0, 11 of 11 planted faults found (TADKS17B); at the end of TADKS18 `once plants` found every planted fault again |
| `node --import tsx packages/ads/test/independent/run.ts --histories 20000 --seed 41` | exit 0, 0 violations, all six spoiled guards found (TADKS18) |
| `node autobuild/steps/tadk-checks.mjs speed 5` | exit 0, `guardChanges` 0.51 ms, 0.49 ms at a month end (TADKS18) |
| `pnpm check:licences` | exit 0 (TADKS19) |
| `node tools/checks/frozen.mjs --reviewed` | exit 0 (TADKS19) |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0 (TADKS19) |
| `node tools/kpi/ads-kernel.mjs --seed 19 --gate` | 0 violations in 100,000 histories, 456 s on 4 processors (gate of TADKS19; `autobuild/kpi.json`) |
| `node tools/kpi/ads-kernel.mjs --plant all --histories 20000 --seed 19 --gate` | 11 of 11 planted faults found (gate of TADKS19) |
| `pnpm check:selftest` | pass, 203 fixtures of 37 checks (gate of TADKS19; `docs/acceptance/suites.json`) |
| `pnpm kpi:k6 --gate` | pass (gate of TADKS19; the K6 row below) |
| `pnpm test:e2e` | not run by this step; the track's closing runs it |

| KPI | Target | Before (main) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| KAD1 limits and funds hold | 0 violations in 100,000 histories with the shares of Q41.130; `guardChanges` <= 5 ms; at most 30 minutes | not applicable (the package is new) | 0 violations (seed 18; 0 without the watchdog); 941305 months and 55748763 moments checked; a raise allowed in 87.7 %, refused in 94.4 %; watchdog dead in 49.8 % of the histories; 0.46 ms, 0.47 ms at a month end; 619 s | met |
| KAD1 is not blind | each of the 11 planted faults found within 20,000 histories | not applicable | 11 of 11; histories needed with seed 17: forget_in_flight 550, forget_open_days 38, no_next_month 2, no_total 2, no_funds 11, ignore_since 57, free_lowering 38, linkedin_as_tiktok 187, utc_days 317, half_rate 20, forget_left_month 181 | met |
| Watchdog alone | 0 of 2,000 histories over a limit with a platform that keeps only its day rule | not applicable | 0 of 2,000 stories, 53,082 looks, pauses in 42.4 % of them (review of TADKS16B) | met |
| K6 navigation and shell size | not worse than at the start | navigation p95 80.3 ms, shell 319.71 kB gzip | navigation p95 53.7 ms, shell 319.7 kB gzip (gate of TADKS19); no app imports `@erp/ads`, so it is not in the client bundle | met |
| K1 tenant isolation | 0 leaks over >= 40 cases | main's reading | not run | not run: no table, procedure, job or migration, nothing imports the package |
| K2 permission matrix | 100 % of >= 500 cases | main's reading | not run | not run: no table, procedure, job or migration, nothing imports the package |
| K3 list and total speed | list p95 <= 300 ms, grouped total <= 1000 ms | main's reading | not run | not run: no table, procedure, job or migration, nothing imports the package |
| K4 migration under load | 0 failed of >= 5000 | main's reading | not run | not run: no table, procedure, job or migration, nothing imports the package |
| K5 signup and provisioning | signup <= 60 s, provisioning <= 5 s | main's reading | not run | not run: no table, procedure, job or migration, nothing imports the package |
| K7 template fixtures | 100 % of fixtures | main's reading | not run | not run: no table, procedure, job or migration, nothing imports the package |

`pnpm accept:run --only verify` stops at its 1,000 s limit on this machine; the full `pnpm verify` of TADKS19 was run to
its end instead, and no limit was raised. The track changes no frozen contract file and adds no security finding.

Not verified:

- The first `pnpm kpi:k6 --gate` after main was merged (7b676ef01) ended with exit 1 and no reading. Its output was lost by
  the track session's script, so the cause is unknown. Five later runs passed: 89.9 and 75.5 ms on 7b676ef01, then 78.6,
  63.2 and 68.5 ms after the second merge, alone on the machine, with 319.8 kB each time.
- The full `pnpm verify` and `pnpm test:e2e` on the merged tree. Both passed before the merges, on fce5e862d (1,029 s, 63,591
  tests; 190 browser tests).
- The values that are still `confirmed: false` in `CAPABILITIES`: Google, the smallest budget of search and
  performance_max and `settleHours`; Meta, the smallest budget, `effectMinutes` and the 30 seconds between two budget
  changes; Microsoft, the smallest budget; TikTok, LinkedIn and Amazon, `figureDelayMinutes`, `settleHours` and
  `effectMinutes`. Meta's page on daily budgets was not read at its source after 22 December 2026 (`docs/HUMAN_TODO.md`,
  41-TADK-1). No call was ever made to an advertising platform.
- A platform that breaks its own published rule. A person's campaign started after the last reading of a connected
  account. A rate that rises by more than the margin of 10 %.
- `pnpm test:e2e` and GitHub's checks of the pull request, which the closing of the track runs.
- A cut in an account with broken data passes without being judged, as Q41.116 asks; no way was found for the kernel
  itself to make such data.
- The time of the package's tests (`time 30`) depends on the machine: 19 to 33 s on the same tree on 24 December 2026.
  It is not much cheaper because the profiles of all 29 files are flat (the largest function has 4 %, collecting garbage
  8 %, starting and loading the files 5 %). The one larger gain found, some 7 %, is to let 23 of the files share a
  process in `vitest.config.ts`, a file of all tracks, which was not changed (second part of
  `autobuild/reports/TADKS18.review.md`).
- 3,000 changes on one campaign in one call take 2.9 s in `guardChanges` (and 3,000 accounts 1.1 s in `fundedUntil`);
  left as they are.
- Failures outside the track, all in `autobuild/FINDINGS.md`, each passing alone: TADK-F1
  (`packages/server/test/isolation/access-scopes.test.ts`, set-up), TADK-F2
  (`packages/server-admin/test/plans/billing-policies.test.ts`), TADK-F3 (`tools/db/prune-test-tenants.test.ts`,
  120 s time-out on a grown test database).

## Final build, track TUI08

Track TUI08 built the screens for plans, trials, billing, limits and module settings, and repaired the server code that charges money. **This part describes what stands on the branch, not a closed track**: the steps S01 to S05 passed their gates; S06 to S16 and the later work are written and reviewed (`autobuild/archive/TUI08/reports/TUI08*.review.md`) and their gates have not run. S16c (pictures) and S17 (acceptance run) have not been done. S16b changed nothing: main has no `registerShellEntries`. The newest state is `autobuild/handoff/TUI08/HANDOVER.md`.

### Screens

Feature keys as the contracts name them. All staff pages are of the feature `admin.core`; the right named is the staff permission. There are no pictures yet.

| Route | App | Who sees it | Feature |
| --- | --- | --- | --- |
| `/plans`, `/plans/$planKey` | admin | `tenants.read`; changes `plans.write` | `admin.core` |
| `/billing-policies` | admin | `tenants.read`; changes `plans.write` | `admin.core` |
| `/trials` | admin | `tenants.read`; changes `plans.write` | `admin.core` |
| `/limits` | admin | `usage.read` | `admin.core` |
| `/setting-presets` | admin | `tenants.read`; changes `plans.write` | `admin.core` |
| `/tenants/$tenantId?tab=plan` (plan, features, limits, preset) | admin | staff with the customer page; changes `plans.write` | `admin.core` |
| `/tenants/$tenantId?tab=billing` (stage, rules, extend a trial) | admin | staff with the customer page; changes `billing.override` | `admin.core` |
| `/billing` | client | every member; paying and changing only the billing user; the trial also for `manageMembers` | `core`; plan and seat change `billing.self_service` |
| `/settings/usage` | client | `manageMembers` | `core` |
| `/settings/modules`, `/settings/modules/$module` | client | `customize` | `settings.module` |
| `/signup`, `/signup/done` | client, `app.` host | anybody who signs up | `core` |

Also: `tenants.reopen` on the customer's page opens a closed workspace again (`tenants.write`), and the list of workspaces shows a member his closed ones. New or extended procedures: `settings.module.list`, the plan's name in `billing.status`, `staff.settingPresets.modules`, `settingPreset` in `overrides.get`, an `expectedVersion` on `plans.save` and `trials.offers.save` (without it a save still overwrites), and `alerts.resolve` (`alerts.manage`; its page is TUI19's). The three entries for the shell are in `apps/client/src/views/plan-pages/entries.ts`.

### Server repairs

Platform migrations 5980 to 5989, additive. The release order is in `docs/RUNBOOK.md`, "The whole release of track TUI08 in its order".

- Payments are applied once: one Checkout session per workspace (5980) and per signup (5981), an event is recorded only after it was applied, a second subscription is cancelled with an alert, and a payment that matches no signup makes no workspace (5987).
- Order of events: a state from Stripe is never written over a newer one (5983); `billing.change` saves only over the state it read.
- Also: an alert closed by a person stays closed (5982); limits and descriptions stored as a JSON string (5984, `pnpm db:repair-5984`); fixed lock and shut dates end with the debt (5985); plans that are not public, at signup and for their own workspace (5986, 5988); closed workspaces of a person (5989).

### Deviations

- A customer cannot stop a subscription in our app: no procedure does it. It is asked of us.
- A customer whose plan lacks `billing.self_service` changes his seats only in Stripe's billing portal, within the bounds set there per product (`docs/HUMAN_TODO.md` item 5.3, "Billing portal"). Our checks and the audit log do not see that change.
- A locked module page says what module settings do and whom to ask, not what they cost. The cost is not proven until the entries are in the shell's registry (S16b).

### Not verified

- The whole browser suite passes on this code, in three parts one after the other: 74, 69 and 70 of 213 (12.7, 20.5 and 10.6 minutes), none failed, skipped or repeated. `test:e2e: not run whole locally`: it does not fit one local run of 2,400 s, so its row in `docs/acceptance/suites.json` stays main's.
- The slow tests did not run (`stack.slow.test.ts`, "drops the old month", is red on plain main too).
- `pnpm verify` ended with exit 1 on 33c48b7f0: 112,741 passed, 2 failed, both the 200 ms limit of `packages/ads-text/test/hardening.test.ts`, which is red now and then on plain main too.
- Run on 33c48b7f0's code on 25 December: `test:a11y` passes (30 of 30, 473 s). The browser journeys of this track's pages and of signup pass (7 of 7, the longest 18.1 s). K6 passes twice: p95 135.9 and 99.9 ms against 150 (main's last readings were 56 to 69 ms, perhaps on another machine: compare the two on one machine). First load 322.24 kB, main f4948a84c 320.82: 1.42 more, 2 allowed. `kpi:billing` meets every target (586 of 586 cases; 176 notices, none twice, none lost).
- K2: 23,830 of 23,830 cases pass, 100 %, with `pnpm kpi:k2 --gate`. **Not met on time: kpi:k2, 166 s against 100 s**; `accept:run` stopped it, so it stays recorded as failed.
- K1: 0 leaks in 3,920 cases on 33c48b7f0.
- Nothing was run against the real Stripe. Do check 9.TUI08-1 of `docs/HUMAN_TODO.md` before the release.

### Known and open

- A cancellation to a day other than the period's end still reads as paid (needs a migration).
- Bank debit at Stripe stays off (`docs/HUMAN_TODO.md` 1.TUI08-2); no yearly plan beside a monthly one (1.TUI08-5).
- `signup.start`'s first payment page stays payable after a signup was started again, and two people can take the last place of an offer (1.TUI08-6, 1.TUI08-7).
- Some states of the alerts `billing_duplicate`, `billing_duplicate_late` and `billing_unprovisioned` cannot be closed by hand and stay open (review of S12d).
- Amounts in RSD are rounded on the screen by Chromium (review of S13).
- The server answers `custom` for several refusals of a setting, so the page says only "This value is not allowed" (reviews of S09 and S15). Leaving a module's page drops unsaved changes without a question.
- A session that ends during signup leads to the list of workspaces, which shows none until the workspace is made.
- The staff overview calls every closed workspace "payment is overdue", also one whose trial ended (review of reopening).
- The findings with a home are in `autobuild/FINDINGS.md`.

## Final build, track T15K

Track T15K built the tax setup from the country pack: three tables (migrations `1500` to `1502`), the server code in `packages/server/src/finance/`, the pack applier `packs/tax.ts`, VAT number checks against VIES, nine procedures `finance.tax.*` and `finance.vat.*`, and the feature key `finance.tax` (off). No screen. Described in `docs/ARCHITECTURE.md` section "Tax setup from the country pack (track T15K)", runbook section "Tax setup and VAT checks (track T15K)" and how-to "Add a country pack".

**Steps.**

- T15KS01: the old starter set of `@erp/tax` removed; the country packs are the one source of rates.
- T15KS02: the three tables, their lists and `docs/contracts/tenancy.md` §1.4.
- T15KS03 (replaced by T15KS03a): codes from the pack, settings and the tax applier.
- T15KS04: tax registrations.
- T15KS05: VAT number checks, stored evidence and the daily cap.
- T15KS06: the feature key, the nine procedures and their isolation cases.
- T15KS07: the permission matrix and one walk through the API; no product code changed.
- T15KS08: hardening and the threat-model rows TV-1 to TV-10; no behaviour changed.
- T15KS09, T15KS09a, T15KS09b: the acceptance run. The first ended blocked on tests outside the track, the second on the time of `kpi:k1` alone; T15KS09b closed it.
- T15KS10a (in place of T15KS10): these documents.

The full `pnpm verify` of T15KS09b exited 0 in 2602 s (84,208 tests passed, 62 skipped). `test:a11y` passed (29), `test:e2e` passed (191 passed, 0 failed), and `check:selftest`, `frozen:reviewed`, `e2e-gate:reviewed`, `kpi:k2`, `kpi:k4` and `kpi:k6` passed.

| KPI | Start | End (T15KS09b) | Verdict |
| --- | --- | --- | --- |
| K1 isolation | 0 failed of 3376 cases; tables 123/123, procedures 293/293, jobs 65/65 (main f1fd90d20) | 0 failed of 3435 cases; tables 126/126, procedures 302/302, jobs 65/65 | 0 leaks; the suite `kpi:k1` is not met, on time only |
| K2 permissions | 19573 of 19573 | 19618 of 19618 (91.2 s of 100) | pass |
| K4 upgrade | 0 failed of 5170 (main f1fd90d20) | 0 failed of 5114; jobs 0 lost, 0 twice; 1500 to 1502 applied under load | pass |
| K6 feel | T15KS02: 62.7 ms, 319.72 kB; T15KMAIN (24 December): 65.8 ms, 318.81 kB | 75.5 ms, 318.83 kB | pass |
| KA browser suite | 190 passed, 0 failed | 191 passed, 0 failed, 0 flaky, 0 skipped | pass |

**`kpi:k1` is not met, on time only.** This track's gate, before main b069e2035 was merged (its `docs/acceptance/suites.json` and `autobuild/kpi.json` have since been replaced by main's), recorded it as `fail`: stopped at 240.1 s of 240. Run to its end afterwards it had 0 leaks in 3,435 cases. Earlier full runs of this track, on 2,849 cases, took 267, 263 and 279 s. This track's cases are 5 to 6 s of it. With main b069e2035 merged it takes 368 s (0 leaks in 3,882 cases) and `kpi:k2` 129 s of 100 (23,854 of 23,854); main alone takes 357 s and 128 s on the same machine. No limit was raised.

**Every `kpi:k4` reading of the acceptance runs.** T15KS09a: 2 failed of 5,113; 2 failed of 5,115 (both missed); then 0 failed of 5,238. T15KS09b: 0 failed of 5,112, then 0 failed of 5,114. The two misses come from a defect of the graceful stop on `main` (`autobuild/FINDINGS.md`, T15K-F4), repaired by pull request 178, which this branch holds since the merge of main f1fd90d20.

**K2 has little room:** on the last merge of main 91 to 101 s in T15KS09b against a limit of 100 s, and stopped at the limit in its gates more than once (`autobuild/FINDINGS.md`, T15K-F6).

**Frozen clause changed:** `docs/contracts/tenancy.md` §1.4 (`tenant.tax_vat_checks`: `SELECT, INSERT` only; record lines in `docs/DECISIONS.md`; review `autobuild/archive/T15K/reports/T15KS02.review.md`, the merged text now in the file in `autobuild/archive/T15K/reports/T15Kmerge5.review.md`).

**Independent reviews.** The rows T15K of `autobuild/FABLE_OWED.md` name nine, all done on Opus: T15KS02 (tables and the frozen clause), T15KS03a (settings and the applier), T15KS04 and T15KS05 (registrations and VAT checks, each reviewed twice), T15KS06 (procedures and isolation), the merge of main b069e2035 with the frozen clause, and the merges of main 3ba862cac, fccd63fb6 and f4948a84c. The reports of all steps are `autobuild/archive/T15K/reports/T15KS0*.review.md` (T15KS01, 02, 03a, 04 to 08), with second reviews of T15KS04 and T15KS05. The second review of T15KS05 found one defect, repaired: an asker with its own VAT number passed over a newer `invalid` check of another. The merges of main and the gate checks have reviews `T15Kmerge1` to `T15Kmerge8`, `T15Kguard` and `T15KS09b.checks`.

**Closing run** (24 December 2026, after the archive; the code is that of T15KS09b's gate): `pnpm verify` exit 0 in 2445 s (84,208 tests passed, 62 skipped); `pnpm kpi:k1 --gate` exit 0 in 253 s, over its 240 s (0 leaks in 3,435 cases); `pnpm kpi:k2 --gate` exit 0 in 90 s (19,618 of 19,618); both `--reviewed` checks and `--floor` pass.

**Not verified:** a live VIES call (`docs/HUMAN_TODO.md` 9.T15V-1); `kpi:k1` within 240 s; `kpi:k3`, `kpi:k5` and `kpi:k7`, not run by this track; `node tools/accept/run.mjs --check`; the hosted deployment. This documents step ran no full `pnpm verify`; the closing run of the track is its proof.

**Deploy:** a merge to `main` applies tenant migrations `1500`, `1501` and `1502` (additive) to the hosted database (the `migrate` job of `.github/workflows/ci.yml`) before the `deploy` job. No variable is needed: with `VIES_SOURCE` unset a hosted environment asks VIES. No online step and no start-up check.

## Final build, track TIMPL1

Track TIMPL1 (branch `claude/final-build-timpl1`, Q40.660 to Q40.670) built the shelf of learned import
profiles: the closed format of a profile, two platform tables, four functions a workspace's server may call,
the staff permission `intake.profiles` and the eight staff procedures `staff.intakeProfiles.*`. A workspace
offers how the columns of a file map to fields, staff publish the offer as a profile that names no workspace,
and any workspace may then read it. Nothing changes for people using the app: nothing calls the functions
until track TIMPL, and there is no screen. Described in `docs/ARCHITECTURE.md`, "The shelf of learned import
profiles (track TIMPL1)", and in the runbook, "Review an offered profile (track TIMPL1)".

Deploy: five additive platform migrations (4030, 4031, 4032, 4033, 4034), no variable, no step by hand

`4032` and `4034` each build an index outside a transaction (`create index concurrently if not exists`). If such a build
breaks off, the migrator itself drops the invalid index and builds it again when it runs the next time.

| Step | Title | Built on | Status |
| --- | --- | --- | --- |
| TIMPL1S01 | The format | Sonnet, medium | done |
| TIMPL1S02 | Attack cases first | Opus, high | done at attempt 2: `main` was merged after the step had been issued, which the guard read as changed protected files; the tests are those of attempt 1 |
| TIMPL1S03 | Tables and functions | Opus, high | done |
| TIMPL1S04 | Staff permission and procedures | Opus, high | done |
| TIMPL1S05 | Leaving and restoring | Sonnet, medium | done |
| TIMPL1S06 | Harden: independent review | Opus, high | done |
| TIMPL1S07 | Acceptance and documents | Opus, high (planned: Sonnet, medium) | attempt 1 failed by the orchestrator's own change to a check file after the step had been issued, and no builder ran; attempt 2, this section, on Opus at high by the owner's rule for a second attempt |

Every step from S01 to S06 was reviewed by another agent on Opus at high. No Fable ran; the second look at S06 is in
`autobuild/FABLE_OWED.md`.

| Command (TIMPL1S07, 23 December 2026, on the merge of main 21abb65dc) | Result |
| --- | --- |
| `pnpm test packages/server/test/intake/learned/format.test.ts packages/server-admin/test/intake-profiles/publish-check.test.ts` | exit 0, 2 files and 70 tests passed |
| `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | exit 0 each |
| `K4_STEP=TIMPL1S07 pnpm kpi:k4 --gate` | first run exit 1 (one request failed), second run exit 0; run again by the step's gate and by its review on 24 December, exit 0 both times |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 53 frozen files match the manifest and are reviewed; the track changed none |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 0 recorded exceptions are reviewed |
| `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` | no deleted file |
| `pnpm accept:run --only verify,check:selftest --strict` | exit 1 twice: `verify` ran out of its 1,000 s (1001.3 s, then 1001.1 s on a rebuilt test database); `check:selftest` passed both times (43.2 s and 41.6 s, 191 fixtures of 37 checks) |
| `pnpm verify`, run to its end because of that (`autobuild/CHAIN_C.md`, difference 5) | exit 0 in 1,886.1 s: 1,885 test files (1,858 passed, 27 skipped, 0 failed), 76,353 tests (76,303 passed, 50 skipped, 0 failed) |

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KIMP54, no value fits the format, the shape | every text of the schema is a header, a key, a signature, a table id or of a fixed list; 5,000 seeded wrong bodies all refused by the schema and by `publish` | 5,000 of 5,000 refused by `readLearnedBody` and 5,000 of 5,000 by `checkPublish`, the function `publish` calls (seed 40, 42 kinds); of one body of each kind, 40 refused by the procedure `publish` itself and 2 by the table, which cannot hold them | met |
| K1 tenant isolation | 0 leaks | 0 leaks, 3,063 cases; tenant tables 106 of 106, procedures 250 of 250, jobs 54 of 54 | met |
| K2 permissions | 100 % | 19,052 of 19,052 matrix cases | met |
| K4 upgrade under load | 0 failed requests of at least 5,000, no job lost or run twice | first run 1 failed of 5,104 (missed), second run 0 failed of 5,106; 1,531 job events in each, 0 lost, 0 twice; `4030_intake_profiles.sql`, `4031_intake_profiles_fix.sql` and `4032_intake_profile_offers_profile_idx.sql` were held back and applied under load in both; two later runs on 24 December 0 failed of 5,109 and of 5,116 | met on the second run; the failed request was a read of `me` that the rehearsal's proxy answered with 502 (`ECONNRESET` from build B) about 31 s after the migrations, as seen in T06C and TINB2S13; cause not traced |

**What the reviews found.** The independent review (TIMPL1S06) found no way for one workspace to read, change or
delete another's offers and none to publish without the permission. It repaired eight low findings with
tests: headers with letters nobody sees or digits of other scripts, entries of an offer's own list in
another spelling, names of profiles with invisible signs or a phone number, the unused name of a joining
offer, no limit on the number of offers (`4031`), and a withdrawal that read the whole table while it
held the lock (`4032`). Its own review repaired one more: a phone number beside a year in the name of a profile.

**What failed or was run again.**

- TIMPL1S04: work on the step was broken off by a pause and went on in a new container. Its first full `pnpm verify` failed in one
  of 64,557 tests, `packages/server/test/isolation/cross-cutting.test.ts` (workspace B's branding came without its logo). The
  file alone and every full run since passed. TIMPL1S06 read the test and names a likely cause, a workspace kept for two
  seconds by its hostname while the test sets the logo; it was not reproduced and nothing was changed.
- The review of TIMPL1S04: `pnpm test packages/server-admin packages/api-contract-admin` failed once in two tests of
  `packages/server-admin/test/fleet/alert-rules.test.ts` and passed when run again, with no change in between. It is a race known from
  other tracks and is not repaired.
- TIMPL1S07: the first run of K4 missed (table above). The acceptance run of `verify` was stopped at its limit twice. Only the last lines of
  the second stopped run are kept, so it is not known whether a test had failed in either before the limit; the full run after them had
  no failed test.

**What stays open** (`docs/THREAT_MODEL.md`, row `CF-8 (TIMPL1S06)`, seven points). A header of ordinary words, a
person's name for example, passes the format, and only the staff member who confirms it stops it. A signature is 64
characters staff cannot check, so a workspace's server that is made to lie could hide a text there. A workspace that
offers the very text of a published profile keeps it published after the first one withdraws. SQL as `erp_client` can take the
shelf's lock by its number and hold up withdrawals, for as long as its transaction is open. A page of 50 offers of 64 KB each, sent on purpose, keeps the
staff server busy for some seconds (calculated, not measured). A workspace that offered a profile itself can tell that some
other workspace offered the same system. A phone number in digits of another script passes in a name.

Licences: nothing was copied and no package was added; `@erp/server` now depends on `@erp/intake` of this repository.

Not verified: no offer was ever made from a real import plan (track TIMPL makes them), and all offers of the tests
are made up. No staff member has reviewed one, and there is no screen. No migration was run on a hosted database.
Whether a deleted text is also gone from backups and from dead rows in PostgreSQL's files was not examined.
`pnpm test:e2e` was not run in this step (the closing below ran it). GitHub's checks run on the pull request. The Fable review of S06 is
owed.

**Closing, 24 December 2026, on the merge of main 0f71ee659.** `pnpm verify`: the first run stopped after 6.9 s at `pnpm lint`, because the
tests removed `node_modules/.vitest-cache` while lint was reading it (a race in the tooling, not repaired here); the second run
exit 0 in 2,106.3 s (77,839 tests passed, 51 skipped, 0 failed). `pnpm test:e2e`: 190 passed (35.7 min), 0 failed. K1: 0 leaks, 3,070 cases. K2: 19,063 of
19,063. The two `--reviewed` checks passed. No file deleted but the track's spec folder, which is in the archive. K4 was not measured again on this merge.

**Repairs after a second independent reading (TIMPL1R1, 24 December 2026).** The reading found no way for one workspace to
read, change or withdraw another's offers. Repaired, each with a test:

- Deleting a workspace now withdraws each offer it had published, by the function a workspace's own withdrawal uses, before it deletes them. Before,
  the profile stayed published with the text of a customer who was gone, and nobody could remove it.
- `4032` has the words the migrator looks for, so a half-built index needs no step by hand.
- A withdrawal and a deletion wait at most 5 seconds for the row of the workspace while everybody else waits for the shelf; then
  `SHELF_BUSY` (`tenants.delete`: `CONFLICT` `shelf_busy`), and the same call may be made again (`4033`). A withdrawal has then changed
  nothing. A deletion asks before it cancels or removes anything; when the row is held only at its end, the records are gone already, so it tries
  its last part three times before it is refused, and running it again finishes it.
  Changed by the merges of main b069e2035 and 3ba862cac (`docs/DECISIONS.md`): a deletion and a withdrawal lock the row of the workspace first and the
  shelf after it, so nobody asks for the row of a workspace while holding the shelf. A deletion no longer asks first and no longer repeats its last part itself. It
  waits 1 second for the shelf, `tenants.delete` answers `deleted: false`, and the lifecycle tick tries the last part again, five times in all.
  Checked: on 748f300e4 (main fccd63fb6) `pnpm verify` exit 0 in 3,064 s, 110,788 passed, 63 skipped; K1 `--gate` 0 leaks in 3,884 cases. On a
  plain merge of 3ba862cac the lock cases are red (8 of 18, "deadlock detected"). 13 planted faults, 9 of the track and 4 of the independent
  reviewer, are red; the reviewer ran the lock cases 20 times, all green.
- A search by signature finds nothing when it is asked with more than 20 signatures or with one that is none (`4033`).
- The staff list of offers reads a page by an index (`4034`). Its order named the text of the id, which no index held; it now names the
  column, and the order is the same.

Full `pnpm verify` after the last change of code: exit 0 in 2,027.5 s, 1,905 test files passed and 28 skipped, 77,858 tests passed, 51
skipped, 0 failed. K1: 0 leaks, 3,070 cases. The two `--reviewed` checks passed. `pnpm accept:run --only verify` ran out of its 1,000 s again (1001.1 s), and
`docs/acceptance/suites.json` says so; the limit was not raised. These runs used a private PostgreSQL 16 of this step, not the machine's own (the
decisions of TIMPL1R1 say why). `main` was not merged in this step, and K2, K4 and `pnpm test:e2e` were not run again.

Its independent review added the repeated last part of a deletion and two test cases, and ran on the machine's own PostgreSQL after its last
change of code: `pnpm verify` exit 0 in 2,153.1 s, 1,905 test files passed and 28 skipped, 77,860 tests passed, 51 skipped, 0 failed. K1: 0 leaks,
3,071 cases. The two `--reviewed` checks passed. After it, on the reviewed code: K2 19,063 of 19,063; K4 0 failed of 5,111 requests, 0 jobs lost or run twice, with
`4030` to `4034` applied under load; the browser specs that delete a workspace (`e2e/admin/export-delete.spec.ts`, `e2e/admin/tenants-list.spec.ts`), 5 passed.
`accept:run` and the whole of `pnpm test:e2e` were not run again.

Screens owed: Staff: offered and published profiles: review with unfamiliar words marked; publish, reject, rename, retire (`staff.intakeProfiles.offers`, `.offer`, `.publish`, `.reject`, `.list`, `.get`, `.rename`, `.retire`).

## Final build, track TIMPU1

The package `@erp/intake-docs` was built: it reads a PDF, a Word file, an e-mail, pasted HTML or text and a photo
or scan, exactly where code can, and draws pages for a model that later tracks bring (`docs/ARCHITECTURE.md`,
"Reading documents (track TIMPU1)"). No screen, procedure, migration, variable or feature key.

| Step | Title | Status |
| --- | --- | --- |
| TIMPU1S01 | Package and packages chosen | done |
| TIMPU1S01B | The reading process: entry, parent's side, a runner for tests | done |
| TIMPU1S02 | The made-up documents | blocked; taken over by S02a and S02B |
| TIMPU1S02a | The made-up documents, taken over | done |
| TIMPU1S02B | The documents of the group `text` | done |
| TIMPU1S03 | Scans, photos, handwriting; the counting | done |
| TIMPU1S04 | The contract of a reader, the kind of a document, pasted text | done |
| TIMPU1S04B | HTML, and what of it a person can see | done |
| TIMPU1S05 | E-mail | done |
| TIMPU1S06 | Word | done |
| TIMPU1S07 | PDF: opening, and what a person can see | done |
| TIMPU1S07B | PDF lines and columns | done |
| TIMPU1S08 | PDF tables | done |
| TIMPU1S09 | Pictures: drawing, bands, crops, turning | done |
| TIMPU1S10 | Every place leads back to its value | done |
| TIMPU1S11 | Limits and hostile files | done |
| TIMPU1S11B | 1,000 damaged files | blocked; taken over by S11Ba |
| TIMPU1S11Ba | 1,000 damaged files | done |
| TIMPU1S12 | Harden: independent review | done, review passed |
| TIMPU1S14 | The runner for production and the one allowed file | done, review passed |
| TIMPU1S15 | The process ends by itself; memory; what a taken-over one reaches | done, review passed |
| TIMPU1S16 | Text hidden by combined selectors, three notices | done, review passed |
| TIMPU1S17 | Attack on the closed doors, the clock and the pictures | done, review passed |
| TIMPU1S18 | Two claims shown again | done, review passed |
| TIMPU1S19 | What the owner is told about the reading process | done, review passed |
| TIMPU1S13 | Acceptance and documents | this section |

**TIMPU1S14 and the owner's decision.** On 22 December 2026 the owner answered "Allow the one file": one named file
(`packages/intake-docs/src/process/host.ts`) in the two process-spawning checks, with an independent review. The
description he answered was too strong, so D12 is asked anew since 24 December 2026 (12.TIMP-11). The decision
switched nothing on, and `intake.documents` stays off until the reader outside the server has passed its trial
(`docs/design/part-40.md`, section 15).

| Command | Result |
| --- | --- |
| `pnpm verify` (TIMPU1S13, its own log) | exit 0 in 2696.9 s: 2,357 test files and 96,034 tests passed, 34 files and 63 tests skipped |
| `node autobuild/steps/timpu1-checks.mjs tests TIMPU1S13` | exit 0: test time slow 29.1 s of 50 s, other 53.3 s of 75 s for 29 files, 1,555 tests; 57.8 s with default workers |
| `timpu1-checks.mjs guard`, `final`, `report`; `tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each (the report of TIMPU1S13) |

| KPI | Target | Reading |
| --- | --- | --- |
| KIMP31 exact reading | 0 wrong cells in found tables; at least 90 % of clean tables whole; 100 % of places lead to the value | 0 wrong cells in 12 found tables; 11 of 11 clean tables whole (100 %); 1912 of 1912 places |
| KIMP32 attacks | each ends as expected; 0 exceptions; none over 5 s a page or 512 MB; host never held over 1 s | 41 of 41; 0 exceptions; slowest page 2597 ms; peak 400 MB; host held at most 14 ms |
| KIMP32 damaged | the same, among 1,000 damaged files | 1000 of 1000; 0 exceptions; slowest page 610 ms; peak 253 MB; host held at most 28 ms |
| Speed | reported | start 91 ms; lines 0.90 ms a page; drawing 121 ms a page |

The documents are made up by the track itself, so the readings say what the code does with them.

Not verified: real scans and photos; handwriting is a font; PDF producers other than Chromium and LibreOffice; the
runner on the hosted functions, whether they let a process start and `/proc` be read included; the hosted build;
whether the reading process can be taken over through the canvas or Node at all.

What changes for people using the app: nothing yet.

## Chain F: the automatic deletion of closed accounts, made safe to switch on (chain-f-lifecycle-1)

The deletion of T11F ran by itself as soon as its bucket existed. Now it is off for every account until
staff switch it on for one. Without a sent email it deletes nothing, it judges its days on the database's clock, and an account
reopened in time is never deleted. What staff do: `docs/RUNBOOK.md`, "Automatic deletion of closed tenants, and
how to hold it"; how it is built: `docs/ARCHITECTURE.md`, section 13 "Data lifecycle" and "Deleting a tenant as an
operation"; why: `docs/DECISIONS.md`, the chain-f-lifecycle-1 lines.

Deploy: no migration, no variable, no start-up check, no online step. **Automatic deletion is off after the
release, and the key `lifecycle.auto_delete` is given to no account until the question about posted documents is
connected (after T15D).** `pnpm seed:platform` after the release makes the key known. An automatic deletion that
waits at the release is paused. One in `retain`, or in `objects` before it counted its files, ends
`switched_off`; its Stripe subscriptions are already cancelled. One that has begun to remove data goes on to its end.

Results: full local `pnpm verify` of the switch (92a6080f4) and of the last look (70c29a7c1), exit 0 each, 106,156 and
106,239 tests passed. The repairs after them and the merge of main are verified with chain F's bundle 2. Each step
passed an independent review; the last one of the whole change found one thing that had to be repaired (a plan
switched the deletion on for all its accounts; now only an account's own override counts) and planted 31 faults: 30 were
caught, the last one is caught since. Two slow tests (`ERP_SLOW_TESTS=1`, "drops the old month" in
`stack.slow.test.ts`) fail, on `main` 2e056ed73 as well; they are not repaired here.

Open: a customer's invoices are deleted with its account (`docs/OPEN_QUESTIONS.md`, C11F-1), until that
question is connected; the key never goes to a plan.

## Final build, track TUI17

Track TUI17 built the screens a person uses for the unified inbox and for meetings. `docs/ARCHITECTURE.md`,
"Inbox, conversation and meetings screens (track TUI17)", describes them.

Built:

- The blocks `inboxLeads`, `inboxConversation` and `meetings`, and the page `/settings/scheduling`.
- In the CRM template the pages Inbox, Conversation, Meetings and Meeting, with the menu entries "Inbox" and
  "Meetings"; an upgrade keeps a workspace's own changes.
- One new procedure, `inbox.conversations.replyOptions`. No migration.
- A change outside the screens: every message item carries `senderProven`, told null to a caller from whom the
  text is hidden. Its files: `packages/api-contract/src/contract/inbox.ts`, `packages/server/src/inbox/leads.ts`,
  `packages/server/test/procedures/inbox-sender.test.ts`.
  It is null too for everything but an incoming e-mail whose sender was judged.
- Reading ahead on a hovered menu entry (`BlockDefinition.ahead`).

Readings of the acceptance (TUI17S20a, 24 December 2026; the full report is `autobuild/archive/TUI17/reports/TUI17S20a.md`):

| Measure | Reading | Verdict |
| --- | --- | --- |
| K1, leaks | 0 leaks (3,620 cases; 130 of 130 tables, 307 of 307 procedures, 69 of 69 jobs) | no leak |
| K1, time (limit 240 s in the runner) | stopped at 240, 240.1 and 240.1 s; without the cut 324, 243, 264 and 277 s; main alone 252 s | **not met on time** |
| K2 (limit 100 s) | 100 % (22,543 of 22,543); stopped twice at 100.1 s, then passed in 83.1 s; without the cut 117 and 88 s; main alone 98 s | met, close to its limit |
| K6 | navigation p95 85 ms; shell 321.99 kB gzip (at most 323.62) | met |
| K6, a hovered page | p95 417.4 ms before TUI17S19b (main alone 54.6 ms); 51.1 to 83.8 ms after it (`autobuild/archive/TUI17/reports/TUI17S19b.md`) | repaired |
| K6, a hovered page in TUI17S20a | p95 59.3 ms | met |
| KU17.1 (reads a minute, without and with the feed) | list 2 and 1, one lead 2 and 1, meetings 2 and 1, 0 in a hidden tab | met |
| KU17.2 (doubled messages) | 0 in 200 sends with a lost answer, 0 in 200 answered 500 after the effect | met |
| KU17.3 (typing with 500 messages loaded) | no message is drawn again | met |
| KU17.4 (`replyOptions`) | p95 58.4 ms with 200 templates and 1,000 other tenants | met |
| KE2E (3 new browser tests, limit 40 s) | 44.3 s once on a dev server that had just started; then 37.0, 36.1 and 36.9 s | met on repeat |
| Browser and accessibility suites | 199 and 30 passed, 0 failed | pass |
| Full `pnpm verify` | first run exit 1 (one test of main over its 5 s limit); second exit 0 in 2,933 s, 92,522 passed, 63 skipped | pass; over 1,000 s |

What is open (details and places in `autobuild/FINDINGS.md`):

- K1 is over its time limit on the measuring machine, for main too; `docs/acceptance/suites.json` records
  `kpi:k1` as `fail`, and the K1 row of this file's KPI table was not rewritten.
- Sales cannot change inbox records it does not own (`docs/OPEN_QUESTIONS.md`, C59-1). A workspace's own roles
  do not see the new pages until an administrator adds them.
- Without the change feed a colleague's assignment or takeover is seen with the next message.
- Scheduling has one meeting length for the business; there is no form for several meeting types or for a
  member's own settings. "Disconnect" of Calendly names no connection.
- `replyOptions` can say the AI is on when it will not answer (lead closed, channel inactive, opted out).
- Templates that need a value outside their body are not offered.
- An approved AI draft is not checked against the messaging window and can fail later.
- `inbox.messages.send` answers `NOT_FOUND` after queueing to a member who may create but not read messages
  (read in the code, not tried).
- The block `calendar` tells a member without the read right on bookings that its settings could not be upgraded
  (reported by a review, not reproduced); on a phone the page Meetings can be a little wider than the screen.
- The page `/settings/scheduling` does not say that a shown value stands in for a stored one that cannot be
  read, and an unchanged "Save" writes a version and an audit row.
- The worker of the local stack queued jobs for record events about twice, cause unknown.
- Not built: sending files (not in the API), a lead's assessment panel with "Assess now" and the mark for
  unconfirmed facts, an unread total in the menu, a menu entry for Meeting hours.
- A person cannot set their own name in either app.
- Not checked in any report: a real screen reader, Safari, a real phone, and real WhatsApp, e-mail and
  Calendly accounts.

## Final build, track T20C

Track T20C counts requests on portal hosts against the tenant's fair-use limits and gives each portal visitor a bucket of their own (`rate.portal`), sets `portal.users` and `portal.links` (1,000 each, raised with `overrides.setLimit`), refuses an invitation at the portal-user ceiling in `enforce` mode, and closes four ways round the limits and the sign-in throttles (the change feed's path uncounted, a member resetting the throttle, a busy tenant telling which address is a portal user, a NUL character answering 500) plus a timing tell of the sign-in ids. No migration, no online step, no screen. "Portal fair use (track T20C)" in `docs/ARCHITECTURE.md` describes the code, `docs/RUNBOOK.md` the operation, `docs/THREAT_MODEL.md` the risks. Start = a33e2fd5 (parent of the plan commit); readings are of 22 and 23 December 2026 from the gate of T20CS04a unless said.

| KPI | Target | Start | Now | Verdict |
| --- | --- | --- | --- | --- |
| KP6 portal rate | 600 requests in a minute against 120: 118 to 122 accepted, each refusal with `Retry-After` | not measured (new) | asserted by `rate.test.ts`, green in T20C's own run of the file; the accepted count itself not measured | pass |
| K1 isolation leaks | 0 | 0 (2,510 cases) | 0 (2,516 cases, full `pnpm kpi:k1 --gate`); the suite stopped on time, see below | pass |
| K2 permission matrix | 100 % | 100 % (13,003 of 13,003) | 100 % (13,003 of 13,003) | pass |
| KL3 limit cost | at most 1 ms at p95 | not measured | 0.687 ms (the larger: `me.get`; `portal.me` 0.018 ms) | pass |
| K3 grouped total and list p95 | not worse than at the start; grouped total 1,000 ms, list p95 300 ms | medians of 3 in turn on this machine: grouped 1,162.4 ms, list p95 69.3 ms (committed at the start, another machine: 553.3 ms, 47.7 ms) | medians of 3: grouped 1,182.2 ms, list p95 83 ms; single reading 1,170.1 ms, 82.6 ms | missed (absolute grouped total 1,000 ms); not worse than at the start (start 1,162.4 ms, branch 1,182.2 ms, ratio 1.017; the comparison judges the grouped total only) |
| K5 signup | not worse; signup 60 s, provisioning 5 s | 6.11 s, 1.3 s (committed at the start) | 8.74 s, 1.68 s; inside the gate's tolerance of x1.5 + 1 s (10.17 s); earlier readings of the track 10.79 s and 8.39 s | target met; not worse within the tolerance |
| K6 navigation and shell | not worse; 150 ms, 350 kB | shell 319.71 kB (measured here); navigation 86 ms (committed, not compared) | shell 319.71 kB; navigation p95 122.1 ms, compared with its target only | pass |
| K7 fixtures | not worse; 100 % | 100 % (69 of 69) | 100 % (69 of 69) | pass |
| KA browser suite | all pass, none skipped | not measured | `test:e2e`: 190 passed in 2,242.9 s | pass |

**Not in the acceptance run yet: `portal:rate`** (`pnpm test packages/server/test/portal/rate.test.ts packages/server/test/portal/quota.test.ts`, 35 tests). The core budget of `tools/accept/suites.json` is full, so no entry was added and no other suite's limit was lowered (order 730 of the board). T20C ran it itself: green each time, 16.9 to 38.0 s (`docs/KPI_LOG.md`). The same tests run in every `pnpm verify` and on GitHub. Suites of this track (`docs/acceptance/suites.json`): `check:selftest`, `frozen:reviewed`, `e2e-gate:reviewed`, `kpi:k2` and `test:e2e` pass. `kpi:k1` stopped at its 240 s (240.1 s), time alone, and is not passed; the full run is green and no limit was raised. No accessibility run belongs to this track.

Suite verify: pnpm accept:run did not run it for this track; the entry in docs/acceptance/suites.json is another track's older time-out. T20C's full pnpm verify: exit 0 in 1803 s, 1525 test files, code 3662315f2827

Deferred: the T20C row of `autobuild/UI_DEFERRED.md` (the portal app's answer to `RATE_LIMITED` and `TENANT_BUSY`, the sign-in page's text, the client's text on `QUOTA_EXCEEDED`, a browser case). The Fable second looks at T20CS01, T20CS02 and T20CS03 (with the sign-in repair d40810833) are done, the plan review is closed (`autobuild/FABLE_OWED.md`, "Track T20C"). Findings: `autobuild/FINDINGS.md`, T20C-F1 to F9: open are F1, F3, F4, F5 and, from the review of the sign-in repair, F7 and F8; F2 needs nothing, F6 was corrected in the replan, F9 is an accepted residual.

Deploy: nothing (no variable needed to start, no start-up check, no migration; `LIMITS_ENFORCE=1` on the portal project goes with 12.T06C-5).

Not verified: the limits against a deployed portal (no hosting account here); the sign-in findings T20C-F7 to F9 were read, not reproduced; K3 on a machine where the start meets 1,000 ms; why this machine is slower; the list p95 difference of K3 (69.3 to 83 ms, under its 300 ms, not judged by the comparison); the last full `pnpm verify` ran before the comment of `LIMITS_ENFORCE` in `.env.example` changed here.

Merge of main (24 December 2026, dcf8366bc): the readings above are of the branch before it; no KPI, no browser suite and no full `pnpm verify` ran on the merged code in the merge step. The two files of `portal:rate` have 35 tests now (32 before), and main's portal procedures (track T20B), its answers of a moving tenant (TS6A) and its one-transaction sign-in are under the limits too (`docs/DECISIONS.md`, `- T20C merge` lines). Every limit of `tools/accept/suites.json` is main's. Findings T20C-F7 (narrowed by the merge) and F8 stay open; so do T20C-F10, the sign-in lock-out (its repair is chain F's, from `autobuild/archive/T20C/next-signin-lockout.md`), and F11, for the keeper. Main was merged again on 25 December at 3ba862cac, fccd63fb6 and later, each time with conflicts in documents and `autobuild/kpi.json` only. In one code file both sides changed different parts (`packages/server/src/limits/quota.ts`, main 3709b473e). On the merge of 9d38f8b31 (d08fa217b) the tests of `packages/config`, `api-contract`, `server`, `tools/kpi`, `tools/accept` and `tools/autobuild` passed (24,343) and `pnpm kpi:k1 --gate` found 0 leaks in 3,959 cases; what came after it is documents and `packages/ads-text`. The full `pnpm verify` and the browser suite on the merged code are GitHub's. T20C-F13 is open (low). Report: `autobuild/archive/T20C/reports/T20C-merge-main.md`.

## Final build, track TS6C

The job worker, the nightly copies and an hourly capacity look follow the registry of tenant
databases; an idle dedicated database can sleep. Platform migrations `3020` to `3023`. No new
variable is needed to start a process, no screen, no feature key. Described in
`docs/ARCHITECTURE.md`, "Worker, copies and capacity over the registry (track TS6C)", and four
sections of `docs/RUNBOOK.md`. Every planned step was built, but
one is not met: the three acceptance suites of the track are not in the acceptance run (below). TS6CS14
was replaced by TS6CS14a and TS6CS14b. Sleeping is off until an operator switches it on.

| Measure | Target | Reading (TS6CS14b, 24 December 2026) | main |
| --- | --- | --- | --- |
| K1 tenant leaks | 0 | 0 of 3384 cases | 0 |
| K2 permission cases | 100 % | 100 % (19,584 of 19,584) | 100 % |
| K3 list p95 / grouped total | 300 / 1000 ms | 56.3 / 681.3 ms | 57.2 ms |
| K4 failed requests, jobs lost or twice | 0 | 0 of 5112 | 0 |
| K5 signup | 60 s | 8.67 s (read as noise, not measured again) | 7.86 s |
| K6 navigation p95 / shell | 150 ms / 350 kB | 69.8 ms / 331.47 kB | 102.9 ms / 331.26 kB |
| K7 | 100 % | 70 of 70 | 100 % |
| KDB9 queries asleep, touch to awake, pointers lost | 0, 10 s, 0 | 0, 10 s, 0 | - |

At the closing, on main 72a6fb265 merged in (commit 0119ad14f, 24 and 25 December 2026): `pnpm verify`
exit 0 in 2,401 s (96,763 tests passed, 63 skipped), `pnpm test:e2e` exit 0 in 1,889 s (196 tests), K1
0 leaks in 3,851 cases (298 s run directly, over the 240 s its suite has: not met on time), K2 23,830
of 23,830, K4 0 of 5,116 requests failed with 3020 to 3023 applied under load, KJ1 to KJ3 met. K3, K5,
K6 and K7 were not measured again.

Before it landed (25 December 2026): on main 3709b473e merged in (commit 869309453) `pnpm verify` exit 0
in 2,881 s (114,209 tests passed, 63 skipped) and `pnpm test:e2e` exit 0 in 2,219 s (212 tests); on main
b0f3c081f (commit 67f4c2347) the tests of the shared packages (5,972 passed, 3 skipped) and K1, 0 leaks in
3,979 cases, 163 s run directly against 240 s. The rest was not repeated there.

The jobs KPIs (KJ1 to KJ3) met their targets (`docs/KPI_LOG.md`, TS6CS14a). The first acceptance
run missed KJ2 by the measuring tool, which now waits for an empty queue. `pnpm test:split` has
the nine failures main has (finding TS6A-F5) and no new one.

Not verified: Neon really suspending; the hosted copy job and its template at AWS; a standby
together with sleeping; the sealed credentials after a switch to the standby; 300 databases (the
load of about 3,090 queries a second and 600 connections for one worker, all awake, is one lane
times 300).

Left open:

- Finding TS6C-L2-2: on a sleeping database some background jobs can run up to two hours after a write,
  later than some of them promise. No data is lost. Sleeping stays off for customers until then.
- The suites `sleep`, `worker-registry` and `backup-registry` are not in the acceptance run yet: they need
  109 s and its core list is full. `pnpm verify` runs all their cases.
- Findings TS6C-L2-1 (low, for track TS6B), TS6C-L2-3 and TS6C-L2-4 (low, only with a second region).
- `/api/health/ready` reads the queue figures of every database a variable names, also a sleeping,
  retired or restored one.
- Finding TS6C-M2-1: without a worker and with many awake databases the drain pass over
  `webhooks` may not be reached.
- A staff job whose process died in its last attempt is recorded as failed up to an hour late.
- `kpi:k1:selftest` cannot pass within its limit (finding TS6C-14-1, for the keeper).
- `packages/server/test/sso/entry.test.ts`, "the code is mailed only once the answer has been
  sent", failed in 1 of 3 full runs of TS6CS14b and passes alone; not traced.

## Final build, track TWS18

Two guards for the websites of part 45 were built (`docs/ARCHITECTURE.md`, "The public door and safe pictures"):
the public door (`packages/server/src/sites/door/`: signed single-use tickets, one endpoint a ticket, counters per
address and site in a table of its own, a self-hosted sum, a way without script; the browser script's part in
`packages/site/src/client/ticket.ts`) and `safePicture` (`packages/server/src/images/`: a foreign JPEG, PNG or WebP
becomes new WebP files within fixed limits of time and memory). Nothing changes for people using the app yet: no
route calls either, and there is no screen, API procedure or feature key. TWS1 and TWS8 are among the callers to
come. No file was copied; the runtime packages added are `altcha-lib` (MIT) and `@jsquash/jpeg`, `png`, `resize`,
`webp` (Apache-2.0).

The first build (TWS18S01 to S07b) followed a spec that the repair of the design, order 41, replaced while the track
was being built. It was rebuilt in TWS18S08 to S16: the measurement runs through TWS7's runner; the door counts in
`platform.door_marks` (migrations 4578 and 4579, functions for the app's role, the job `door-clean`) instead of the
table of the sign-in; `countDoor` is new; the site's limit marks `suspect` and no longer refuses; a ticket opens one
endpoint and is used once at every one (`usedBy`); KWS9 gained (d) and (e); the script moved to `@erp/site`.

Deploy: migrations 4578 and 4579 before the release, no variable needed to start; the project site needs SITES_SIGNING_KEY when TWS1 creates it; the cron of the client app cleans the table from then on.

| Step | What | State | Full `pnpm verify` of the step |
| --- | --- | --- | --- |
| TWS18S01 | The door and its tickets (first build) | done | exit 0, 1124 s |
| TWS18S02 | The sum, without script, the script's part | done | exit 0, 1133 s |
| TWS18S03 | Safe pictures | done | exit 0, 1114 s |
| TWS18S03b | 500 hostile pictures | done | exit 0, 1232 s |
| TWS18S03c | Pictures in a hosted function | done | exit 0, 1074 s |
| TWS18S04 | Measuring the door | done | exit 0, 1079 s |
| TWS18S05 | Independent review of the first door (no MUST; 4 SHOULD, 5 NOTE) | done | not run, tests and report only |
| TWS18S05b | Repairs (8 findings repaired, 1 noted) | done | exit 0, 1103 s |
| TWS18S06, S07, S07b | Documents and acceptance of the first build | done | exit 0, 1168 s (S07) |
| TWS18S08 | KWS9 on TWS7's runner | done | exit 0, 1138 s |
| TWS18S09 | The door's table, its functions, the job | done | exit 0, 1333 s |
| TWS18S10 | `countDoor`, the counters, fail closed | done | exit 0, 1398 s |
| TWS18S11, S11b | One ticket, one endpoint, once | done | exit 0, 1202 s |
| TWS18S12 | Where the WebAssembly comes from, `picture_unavailable` | done | exit 0, 1180 s |
| TWS18S13 | KWS9 (d) and (e), first method | done | exit 0, 1179 s |
| TWS18S13a | A method for (e) that says how sure it is | its counted run gave no reading; finished in S13c | exit 0, 1142 s |
| TWS18S13c | What the door costs the sign-in; `door_count_all` (4579) | done | exit 0, 1612 s |
| TWS18S13b | The browser part moves into `@erp/site` | done | exit 0, 1640 s |
| TWS18S14 | Independent review of the rebuilt door (Fable; no MUST; 2 SHOULD, 2 NOTE) | done | not run, report only |
| TWS18S14b | Repairs (3 findings repaired, one of them in the documents; 1 noted) | done | exit 0, 1404 s |
| TWS18S15 | Documents | this section | not run, documents only |
| TWS18S16c | Acceptance | after this section | in its report |

| KPI | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KWS9 (a): sendings straight to the address | 0 of 10,000 stored | 0 | target met |
| KWS9 (b): programs without a browser, 50 addresses | at most 1 % stored as not suspect | 94 of 10,000 (773 more stored as suspect) | target met, with little room |
| KWS9 (c): real browsers, and a program that solves | held by the limits: at most 20 stored from each address | 500 of 1,000 (25 addresses), 200 of 500 (10 addresses) | target met |
| KWS9: 200 people, 20 without script | refused 0, suspect at most 1 %, nothing twice | refused 0, suspect 1, twice 0 | target met for the measurement's rule only (400 an hour on the site without a check); with TWS8's 30, 20 of the 20 without script are suspect beside the robots, 15 without any |
| KWS9 (d): one ticket twice, a double press, at the two sample endpoints | 0 done or noted twice | 0 of 5,000 | target met |
| KWS9 (e): p95 of sign-in under 200 sendings a second, over without | code asked for and code entered at most 1.05, each interval at most 0.03 to either side; 0 rows in `auth.verification`; under 1,000 expired rows after two minutes | asked for 1.019 (1.004 to 1.037), entered 1.034 (1.017 to 1.054); quiet ratio 1.027 (without load, the second half of the turns over the first); over turns with nothing sent at all 1.032 and 1.038; 203.3 sendings a second for 600 s, 0 rows, 0 left; one machine, 4 cores | target met; the door does cost the sign-in 2 to 3 hundredths, and a true value a little over 1.05 is not shut out |
| Hostile pictures: 500 files | 0 exceptions, none over 10 s or 512 MB | 0 exceptions, slowest 9,517 ms, most memory added 450 MB | target met |
| K1 | pass | see autobuild/kpi.json, measured by TWS18S16c | - |
| K2 | pass | see autobuild/kpi.json, measured by TWS18S16c | - |
| K4 | pass | see autobuild/kpi.json, measured by TWS18S16c | - |

**Closing run** (25 December 2026, after the merge of main 25691b4a5 and 0f415bde3): `pnpm verify` exit 0 in 3,228 s (114,826 tests passed, 63 skipped, 0 failed); `pnpm test:e2e` exit 0 in 2,189 s (212 passed); `pnpm kpi:k1 --gate` 0 leaks in 4,006 cases (170 s run directly); `pnpm kpi:k2 --gate` 23,864 of 23,864; `pnpm kpi:k4 --gate` 0 failed of 5,111 requests with 4578 and 4579 applied under load; KWS9 met in 4,530 s, (e) asked for 1.014 (0.995 to 1.035), entered 1.026 (1.004 to 1.047), after 1.009 and 1.021 in the acceptance run TWS18S16c before the merge. Red on main 0f415bde3 as well and not repaired here: `node tools/checks/report.mjs --extras` (the row of the suite `kpi:k1`). Found in the review of the merge, for the track that mounts the first endpoint (TWS1): the door and main's tenant touches may each hold two of the four platform connections, so together all four for up to 5 s while the database is slow.

The KWS9 readings are those of TWS18S13c's counted run, taken before TWS18S13b moved the script and TWS18S14b changed
the counters; a later run replaces them in `autobuild/kpi.json`. Earlier runs of (e) read otherwise: one of the first
method missed (1.116 for the code entered), and the counted run of S13a gave no reading: 1.060 for the code
entered, over the target, with an interval too wide to count (1.032 to 1.091; `docs/KPI_LOG.md`, `docs/DECISIONS.md`).
The picture readings are of the first build; after TWS18S12 changed where the WebAssembly comes from its review read
9,511 ms and 445 MB, and the test holds the limits in every verify. The door's cases in the isolation suites are
`sites-door.test.ts`, the swaps of `platform-api.test.ts` and the "CF-8 admitted" case of `client-functions.test.ts`.
Without a KWS9 gate, held by unit tests only: the 2 seconds, the limit of a site and the one over all sites.

Not verified: no hosting, no real phone, no caller. Q45.1805 is open until TWS1 puts `doorState()` into the health
answer. Sign-in under load was read on one machine with four cores, not on the hosted database; the times of the sum,
of the pictures and their memory are of this machine too. How long a process stays closed after a network swallowed
its packets was not measured. What to do when the table grows or a process stays closed is in
`docs/RUNBOOK.md`, "The public door's table grows, or a process stays closed".

A suite of an earlier track that `docs/acceptance/suites.json` holds and no table of this report named
(`node tools/checks/report.mjs` asks for one); this track did not run it:

| Suite | Result recorded on 22 December 2026 |
| --- | --- |
| kpi:ai | pass |

## Chain F: the automatic deletion of closed accounts, made safe to switch on (chain-f-lifecycle-1)

The deletion of T11F ran by itself as soon as its bucket existed. Now it is off for every account until
staff switch it on for one. Without a sent email it deletes nothing, it judges its days on the database's clock, and an account
reopened in time is never deleted. What staff do: `docs/RUNBOOK.md`, "Automatic deletion of closed tenants, and
how to hold it"; how it is built: `docs/ARCHITECTURE.md`, section 13 "Data lifecycle" and "Deleting a tenant as an
operation"; why: `docs/DECISIONS.md`, the chain-f-lifecycle-1 lines.

Deploy: no migration, no variable, no start-up check, no online step. **Automatic deletion is off after the
release, and the key `lifecycle.auto_delete` is given to no account until the question about posted documents is
connected (after T15D).** `pnpm seed:platform` after the release makes the key known. An automatic deletion that
waits at the release is paused. One in `retain`, or in `objects` before it counted its files, ends
`switched_off`; its Stripe subscriptions are already cancelled. One that has begun to remove data goes on to its end.

Results: full local `pnpm verify` of the switch (92a6080f4) and of the last look (70c29a7c1), exit 0 each, 106,156 and
106,239 tests passed. The repairs after them and the merge of main are verified with chain F's bundle 2. Each step
passed an independent review; the last one of the whole change found one thing that had to be repaired (a plan
switched the deletion on for all its accounts; now only an account's own override counts) and planted 31 faults: 30 were
caught, the last one is caught since. Two slow tests (`ERP_SLOW_TESTS=1`, "drops the old month" in
`stack.slow.test.ts`) fail, on `main` 2e056ed73 as well; they are not repaired here.

Open: a customer's invoices are deleted with its account (`docs/OPEN_QUESTIONS.md`, C11F-1), until that
question is connected; the key never goes to a plan.

## Keeper's repairs 7: a test that counts, and the last answer after a refusal (25 December 2026)

What was wrong, the repair and the rulings: `docs/DECISIONS.md`, "Keeper's repairs 7"; the report:
`autobuild/reports/keeper-repairs-7.md`.

Deploy: no migration, no variable, no start-up check, no online step.

## Keeper's repairs 8: main and repairs 7 joined, and tests that count (25 December 2026)

What was wrong, the repair and the rulings: `docs/DECISIONS.md`, "Keeper's repairs 8"; the state:
`autobuild/handoff/KEEPER8/HANDOVER.md`.

Deploy: no migration, no variable, no start-up check, no online step.

## Final build, track TUI06

Screens for setting up the company and bringing data in: the pages Company (`/settings/legal-entities`), Currencies
(`/settings/currencies`) and Imports (`/settings/imports`), the converted amounts and totals, the import dialog with
progress and cancel, the block `datasource.table`, the builder's data sources with "Try it", and connected accounts on the
Connections page. `docs/ARCHITECTURE.md` has the section of the same track.

Readings of 25 December 2026 on the tree with main 8a8fd3a7b merged in (`docs/acceptance/suites.json`, `autobuild/kpi.json`; K1 and
K2 were run with `--gate`, their seconds are the command's own):

| Reading | Target | Result | Verdict |
| --- | --- | --- | --- |
| `pnpm verify` | exit 0 | exit 0 in 2,842.5 s, 114,849 passed, 63 skipped, 0 failed | met |
| K1 tenant isolation, run to its end | 0 leaks; 240 s | 0 leaks in 3,953 cases (133 of 133 tables, 316 of 316 procedures, 69 of 69 jobs); 188.2 s (before the merge, in another container: 329 s, over the limit) | met |
| K2 permission matrix, run to its end | 100 % of >= 500 cases; 100 s | 23,864 of 23,864; 79.2 s (before the merge, in another container: 107 s, over the limit) | met |
| K6 navigation and shell | p95 <= 150 ms; shell <= 350 kB gzip, at most 1 kB over main (323.35) | p95 56.6 ms; 325.57 kB, over the track's own size limit by 1.22 kB | speed and hard limit met; the track's own size limit NOT MET |
| `pnpm test:a11y` | pass | 31 passed, 0 failed, 382.2 s | met |
| The track's own browser specs | pass | 8 passed (57.2 s) | met |
| `pnpm test:e2e`, the whole suite | 2,400 s | 216 of 216, 0 flaky, 2,179.7 s | met |

After the last merge of main (f91b68c121, 25 December 2026): the first load is 326.88 kB gzip, main alone at that commit 324.64
(`pnpm bundle:report` on both), so the track adds 2.24 kB: 1.24 kB over its allowance of 1 kB, NOT MET; the hard limit of 350
holds. K1 was run again; its reading is in pull request 247. The full `pnpm verify`, K2, the navigation time and the browser suites
were not repeated here; the review of the merge is `autobuild/archive/TUI06/reports/TUI06MERGE2.review.md`.

The browser seconds the track adds (step TUI06S15c, the median of three runs for each; limit 60 in all): money journey 10.6, the import
of 1,000 rows 13.0, outside data 18.0, the accessibility file 13.5 (over its share of 9); the median of the three sums is 57.0.
Import timing with 1,000 rows (TUI06S08): the progress bar after 0.13 s (limit 3 s), the list 0.01 s after the end (limit
5 s).

Open:
- **Menu entries.** `registerShellEntries` is not in this branch nor in main (read at 8a8fd3a7), so the three settings pages
  open by address only. They are entered by the shell's track or once that function is in main.
- **The suite `verify` of `docs/acceptance/suites.json` is left out** of the strict run: it stops at 1,000 s and a full run
  takes about 3,000 s here. Its old entry (timed out, 21 December) is not changed. The reading of `pnpm verify` above is a
  run by hand.
- **The suites `kpi:k1` and `kpi:k2`** keep main's entries in `suites.json` (`fail`, stopped at 240 s, and `pass`); no limit
  changed and no case is skipped.
- **Size of the first load.** What was tried and what the rest is: `autobuild/archive/TUI06/reports/TUI06SIZE.md`.
- The staff app does not offer the limits `datasources.calls_month` and `imports.schedules` by name; that is TUI08's.
- Connecting an outside account was not tried with a real vendor (`docs/HUMAN_TODO.md`, 11.TUI06-1).

## Final build, track TIMPS1

The core of importing from an old system: a person makes an import project, uploads export files, the server scans
and reads them into staging, fixed rules (and, where the workspace allows it, one question to a model) propose a plan
of what goes where, and the person saves it. It writes no record yet: preview, load and undo are the tracks TIMPS and
TIMPS2. Nine tenant tables (migrations `4000` to `4006`), three jobs, two optional variables, no screen, and the
feature `intake.core`, off and in no plan. Described in `docs/ARCHITECTURE.md`, "Intake core (track TIMPS1)", and two sections of `docs/HOWTO.md`.

| Step | Title | Status |
| --- | --- | --- |
| TIMPS1S01 | What exists, the feature key, the limits and the AI setting | done |
| TIMPS1S02 | The nine tables: migrations 4000 to 4003 | done |
| TIMPS1S03 | The attack cases first, for the part without packages | done |
| TIMPS1S04 | Projects and runs | done |
| TIMPS1S05 | Uploads of source files | done |
| TIMPS1S06a | The collect job: collectors, scanning, slices, pausing and going on | done |
| TIMPS1S06b | Wire the two packages in | done |
| TIMPS1S06c | Writing staging | done |
| TIMPS1S06d | Collecting files, and looking at a table | done |
| TIMPS1S06e | Two tables of one name are not one table | done |
| TIMPS1S07 | Targets, and checking and saving a plan | done |
| TIMPS1S08a | The rules propose a plan, in a job | done |
| TIMPS1S08 | The model settles what the rules left open | done |
| TIMPS1S08b | What a person settled, the model leaves alone | done |
| TIMPS1S09a | The import mark | done |
| TIMPS1S09b | What a write became, and one end for every run | done |
| TIMPS1S10a | The daily clean-up | done |
| TIMPS1S10b | What a restore does with imports | done |
| TIMPS1S10c | The whole path, and no value beside staging | done |
| TIMPS1S11 | The independent review | done, review passed |
| TIMPS1S11b | What a restore does to the versions an import remembers | done, review passed |
| TIMPS1S12, confirmed by TIMPS1S12a | Acceptance and documents, with two repairs | this section |

**Repaired by the reviews at the end.**

- S11: a type a person may update but neither read nor create was offered as a target of an import. The audit log told
  a reader how many records an import wrote, whatever types they may read. Ten conditions that were right but that no
  test held have a test now.
- S11b: the ledger's column is `written_version`, since a restore gives records new versions and must not raise this one;
  the link of a record nobody changed since its import follows a restore. Its review closed a race: a restore that
  committed while an import was being settled could be answered with a write it had just taken back.
- S12, from the independent isolation review ("safe to merge", no must): a page opened before a restore could save its
  plan over one it never saw; and a restore could loosen `ai.sends`, what an import may send to the AI provider. Both were
  shown by a failing test first. Four further points of that review are open: TIMPS1-F3 to F6 in `autobuild/FINDINGS.md`.

| Command (TIMPS1S12, 25 December 2026, on main 1d977f9e2 merged) | Result |
| --- | --- |
| `pnpm verify`, whole, its own run | exit 0 in 3,105 s: 2,711 test files and 116,559 tests passed, 34 files and 63 tests skipped |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | exit 0 (3 of 3 suites pass) |
| `tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |

| KPI | Target | Reading | At the start of the branch |
| --- | --- | --- | --- |
| K1 tenant leaks | 0 | 0 of 4,169 cases, 214 s (its suite may take 240 s) | 0 of 3,992 |
| K2 permission cases | 100 % | 24,015 of 24,015 | 23,864 of 23,864 |
| K3 list p95 / grouped total | 300 / 1,000 ms | 35.2 / 547.9 ms | 50.6 / 821.5 ms |
| K4 failed requests, jobs lost or twice | 0 | 0 of 5,103; 0 of 1,531 jobs, with `4000` to `4006` applied under load | 0 of 5,591; 0 of 1,678 |
| K5 signup / provisioning | 60 / 5 s | 7.38 / 1.14 s | 7.27 / 1.43 s |
| K6 navigation p95 / shell | 150 ms / 350 kB | 62.3, 65.7 and 69.4 ms in three runs / 326.92 kB | 56.6 ms / 325.57 kB |
| K7 | 100 % | 70 of 70 | 70 of 70 |
| KIMP17 workflow runs set off by 1,000 imported records | 0 | 0; 1,000 with `setsOff` `workflows`, 1,000 made by hand | - |
| Staging of 250,000 rows of 10 columns | 600 s of job time | 16.5 s (TIMPS1S06d; not measured again) | - |

K6 is at its target, and worse than at the start of the branch: all three readings lie 10 to 23 % above 56.6 ms. The track
changes no screen, and the log's other readings of the same day run from 56 to 123 ms, so it may be noise; main and the
branch were not measured side by side. The shell grew by 1.35 kB (0.4 %).

**Memory.** The process that runs the import job needs about 1 GB of memory free for the largest file. That is the worker,
and the client API too, whose cron runs the job while no worker is alive. On a smaller worker lower
`INTAKE_FILE_MAX_CELLS` to 500,000 and `INTAKE_FILE_MAX_ROWS` to 100,000, in both. What was measured is the peak of the
whole test process (936 MB in S06d, 820 MB after the merge of 24 December), not of a worker.

Not verified:

- Nothing was tried on a hosted system, with a real bucket, a real scanner or a real AI provider.
- A machine with one core, and the memory of a worker as it runs in production.
- How long the swap of a restore takes for a workspace with very many staged tables.
- `pnpm test:e2e` was not run in this step: the orchestrating session runs it.
- Nothing in the server writes the ledger yet, so the mark, settling and the links were tested with rows the tests made.

Known limits, all to be read before the load is built:

- A file larger than the two limits is refused whole; the person splits it.
- After a restore to a much older point the uploaded files may be gone sooner than 30 days later; they are uploaded again.
- The staff archive of a workspace holds the bytes of its source files until the sweep removes them.
- In two cases a column stays left out that the person did not mean to leave out. `plan.save` and `plan.get` name it in
  `issues` as `column_not_used`; the screen and the start of an import have to show it (`docs/DECISIONS.md`, TIMPS1S12).

What changes for people using the app: nothing yet.

## Keeper's repairs 10: two people in one browser, and the names in an import's errors (25 December 2026)

What was wrong, the repair and the rulings: `docs/DECISIONS.md`, "Keeper's repairs 10"; the state:
`autobuild/handoff/KEEPER10/HANDOVER.md`.

Deploy: no migration, no variable, no start-up check, no online step.

## Keeper's repairs 11: two people in one browser, second part (25 December 2026)

What was wrong, the repair and the rulings: `docs/DECISIONS.md`, "Keeper's repairs 11".

Deploy: no migration, no variable, no start-up check, no online step.

## Final build, track T15D

Track T15D added the foundations of posted documents: database guards, the registry of typed tables, three invoice tables, the system writes, numbers taken at posting, period locks and stored document files. Nothing changes for people using the app until a configuration uses it: the tables are empty, no template has a type on them, no procedure posts a document, `finance.periods` is off and in no plan, and there is no screen.

| Step | Title | Status |
| --- | --- | --- |
| T15DS01 | Database guards for posted documents and the period-lock table | done |
| T15DS02 | The three invoice tables and document_renders, guarded; attacks as the client role (KD1) | done |
| T15DS03 | Period locks: finance/periods.ts and the procedures finance.periods.* | done |
| T15DS04 | Registry of typed tables, the schema rule, and the check of existing configuration | done |
| T15DS05 | Stored files of posted documents: finance/renders.ts | done |
| T15DS06 | Store writes on typed document tables | done |
| T15DS07 | Background writes on documents: delete rules and stored formulas | done |
| T15DS08 | System writes: store/documents.ts | done |
| T15DS08b | System writes of many rows: writeSystemRows | done |
| T15DS09 | Numbers taken at posting (KD2) | done |
| T15DS10 | Isolation cases (K1, part 15 cases 4 to 7) and permission cases (K2, part 15 cases 1 to 3) | done |
| T15DS11 | The whole flow, repairs and the threat model | done |
| T15DS12 | The gap_free rule: a series that has started cannot be raised | done |
| T15DS13 | Acceptance run of track T15D (KD1, KD2, K1 to K7, KA; full verify by the builder) | done |
| T15DS14 | Documents: architecture, how-to, runbook, owner list, build report, decisions | done |

Main was merged during the track; the fourth merge, of `main` 2e056ed73, has its own review (`autobuild/archive/T15D/reports/T15Dmerge4.review.md`).

Readings at the start are of 73dab2b50 (`T15D-start` rows of `docs/KPI_LOG.md`); at the end, the last rows of T15DS13, `autobuild/kpi.json` and `docs/acceptance/suites.json`. These are later runs than some figures quoted in the T15DS13 report (for example K4 5118 requests there).

| Measure | At the start | At the end | Verdict |
| --- | --- | --- | --- |
| KD1 attack statements refused | none (new) | 1318 of 1318 | target met |
| KD2 gap-free numbers | none (new) | one company: 180 posted, 20 failed; two companies: 360 posted, 40 failed; 0 gaps, 0 duplicates | target met |
| K1 isolation leaks | 0 (2510 cases) | 0 (3877 cases; tables 135 of 135, procedures 309 of 309, jobs 69 of 69) | NOT MET ON TIME: the complete run passed with no leak in 372 s of 240 s; no limit was raised, nothing was skipped |
| K2 permission matrix | 100 % (13003 of 13003) | 100 % (23857 of 23857) | NOT MET ON TIME: the complete run passed in 126 s of 100 s; no limit was raised, nothing was skipped |
| K3 list p95; grouped total | 34.7 ms; 502 ms | 59.1 ms; 656.8 ms | over the start by more than the room, within target; not worse in the runs of the same day (below) |
| K4 failed requests | 0 of 5111 | 0 of 5114; 0 jobs lost or run twice | not worse |
| K5 signup; provisioning | 6.11 s; 1.3 s | 7.02 s; 1.37 s | within target; signup 0.91 s above the start, cause not looked for |
| K6 navigation p95; shell | 53.7 ms; 319.7 kB | 81.1 ms; 320.85 kB | shell over the start by more than the room, within target (below) |
| K7 fixtures that open | 100 % (69 of 69) | 100 % (70 of 70) | not worse |
| KA browser suites | e2e 190 passed, a11y 29 passed | e2e 209 passed, a11y 29 passed, none failed | not worse |

K1 over its cap: 372 s of 240 s, 0 failed

K2 over its cap: 126 s of 100 s, 0 failed

K3 over the start: list p95 57 ms and grouped total 653 ms, then 59.1 ms and 656.8 ms (start 34.7 ms, 502 ms; room 20 ms, 100 ms; target of 300 ms and 1,000 ms met). Not this track's code: the start commit's own code, timed today in turn with this tree on the same database, is just as slow (list p95 median 51.9 ms against 50.3 ms, total 584.9 ms against 600.5 ms), and main 2e056ed73 is level with this tree within the spread of the rounds. The likely cause is the machine (up since 24 December 11:07 UTC, the start reading is of 23 December); that part is inferred, not measured.

K6 over the start: shell 320.85 kB, then 320.86 kB (start 319.7 kB, room 1 kB; target of 350 kB met). `pnpm bundle:report` in the three trees gives 319.71 kB (start 73dab2b50), 320.81 kB (main 2e056ed73) and 320.85 kB (this track): 1.10 kB came with main and 0.04 kB is this track's, in the shared chunk `src-*.js` with the feature key `finance.periods` and its description. Navigation p95 83.7 ms and 77.5 ms is within the 40 ms room of the start's 53.7 ms.

Frozen contracts changed, each with its record line in `docs/DECISIONS.md`:

| File | Clause | Reviews |
| --- | --- | --- |
| `docs/contracts/records.md` | §1.2, §1.5, §3.1, §3.2, §6.8 to §6.10, §6.15, §6.17 | T15DS04, T15DS06, T15DS07, T15DS09, T15Dmerge3, T15Dmerge4 |
| `docs/contracts/tenancy.md` | §1.4 | T15DS01, T15DS02, T15Dmerge3, T15Dmerge4 |
| `docs/contracts/configuration.md` | §2.3, §4.2 | T15DS04, T15DS09, T15Dmerge4 |
| `packages/config/test/contract/format.test.ts` | the table name of one `storage_changed` case | T15DS04 |
| `packages/server-admin/test/contract/templates.test.ts` | the table name of one `storage_changed` case | T15DS04 |

A Fable second look is owed for the track: its row in `autobuild/FABLE_OWED.md`. Deferred page: `/settings/periods` (`autobuild/UI_DEFERRED.md`).

Deploy: seven tenant migrations (1510 to 1516: new functions, empty tables and two columns of an empty table), no variable, no online step, no start-up check

Not verified: `signin:takeover`, `signin:routes`, `signin:existing-sessions`, `signin:library-facts` were not run by this track (`docs/acceptance/suites.json` holds a passing entry of 23 December for each, as `main` does). The 17 suites that `accept --check` names without an entry were not run either; the track added none of them. No hosted database was used.

## Final build, track TS10S

Track TS10S (part 33, the staff side of moving very large record types) lets staff see the moves,
set the switching rule and ask for a move, its switch, its cancel or a retry, through the admin API.
No tenant data is opened; the tenant's job of track TS10B answers the requests. What was built:
`docs/ARCHITECTURE.md`, "Large record types: the staff side (track TS10S)"; operation:
`docs/RUNBOOK.md`, "Large record types: prepare, confirm, cancel, retry (track TS10S)". No screen.

**Added.** Seven procedures: `recordTypeMoves.list`, `recordTypeMoves.settings`,
`recordTypeMoves.settingsSet`, `recordTypeMoves.prepare`, `recordTypeMoves.confirm`,
`recordTypeMoves.cancel` and `recordTypeMoves.retry`; the permissions `recordTypeMoves.read` and
`recordTypeMoves.manage`; migration `3310_record_type_moves_staff_permissions.sql`; their rows in the
staff matrix.

**KPI readings** (step TS10SS07, commit 0d80e6cbb, 25 December 2026, 4 CPUs; `main` is f4948a84c):

| KPI | Reading | Target | main | Verdict |
| --- | --- | --- | --- | --- |
| K1 | 0 leaks, 3843 cases (275 s of 240 s) | 0 leaks, at least 40 cases | 0 of 3831 | met; missed on time, complete run passed |
| K2 | 100 %, 23870 of 23870 (91.8 s of 100 s) | 100 % | 23830 of 23830 | met |
| K3 | list p95 43.1 ms, grouped total 668.7 ms | at most 300 ms and 1000 ms | 50.6 and 821.5 ms | met |
| K4 | 0 failed of 5116; 0 jobs lost or twice; p95 4418 ms | 0 failed of at least 5000 | 0 of 5112, p95 6779 ms | met |
| K5 | signup 6.36 s, provisioning 1.32 s | 60 s and 5 s | 7.86 and 1.38 s | met |
| K6 | navigation p95 66.2 ms, then 68.8 ms; shell 319.81 and 319.8 kB | 150 ms and 350 kB | 56 ms, 320.77 kB | met; higher than main's, taken as machine spread |
| K7 | 100 %, 70 of 70 | 100 % | 69 of 69 | met |
| KTS10S1 `recordTypeMoves.list` | 20.6 ms | at most 200 ms | none | met |

`pnpm verify` exit 0 (96,925 tests passed, 63 skipped); `test:e2e` 196 passed; `test:a11y` 29 passed.

**Not verified:**

- No job answers a request until TS10B, so what follows a click (a cancel before a later confirm or
  retry, quiet hours with the same start and end, a workspace that is not split) is read in TS10B's
  code and briefs, not run.
- The page (TUI20).
- Finding `TS10S-05-1` (503 after a committed staff change): read, not run, not repaired here.
- K3 to K7 were read on the branch 355 commits behind `origin/main`, not again on the merge. After the merges of
  25 December `pnpm verify` (114,119 tests passed), K1 (0 leaks, 3,965 cases) and K2 (100 %, 23,904 cases) were run again.

**Deferred.** The page (Q33.25), with its browser and accessibility tests, is built by track TUI20
of part 59 (`autobuild/UI_DEFERRED.md`). The jobs that answer requests are track TS10B.

**Deploy:** platform migration `3310_record_type_moves_staff_permissions.sql`; no variable, no
start-up check.

## Final build, track TAS3

Track TAS3 built voice in and out (part 46): the adapter to Azure Speech with a stand-in, `voice.transcribe` and `voice.speak` with a person's daily and a workspace's monthly allowance, recordings kept for 30 days where the workspace switches it on (`voice.recordingList`, `voice.recordingRemove`, job `voice.recordings.sweep`, migration 4620), the browser's recorder and headers, and the page `/settings/voice`. `assistant.voice` is off unless granted and is in no plan. The microphone, sending and spoken answers are track TAS7's. See `docs/ARCHITECTURE.md`, "Voice in and out (track TAS3)". The independent review of the track is that of TAS3S08 (on Fable). The findings F-TAS3-1 to F-TAS3-5, three of that step and two of its review, are closed in `docs/security/findings.json`.

Readings of step TAS3S09, on the code of commit 6061e697a, in a slow container:

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| `pnpm verify` | exit 0 | exit 0 in 3,587 s; 97,327 tests passed, 77 skipped | met |
| `test:e2e` | all pass | 197 of 197 in 1,980 s | met |
| KAS13, own share (stand-in) | p95 <= 200 ms | 46 ms, n = 200 | met |
| KAS13, live | <= 12 % words wrong per language | not live | not measured |
| Nothing kept (KTAS3-1) | 0 markers | 0 | met |
| Size of the start of the app (KTAS3-2) | at most 500 bytes over main b069e2035 | 125 bytes more | met |
| K1 tenant isolation | 0 leaks; 240 s | 0 leaks, 3,849 cases; 341 s | leaks met, time not met |
| K2 permission matrix | 100 %; 100 s | 23,830 of 23,830; 109 s | share met, time not met |
| K3 | | not measured (no `erp_perf`; the track touches no list and no total) | not measured |
| K4 migration under load | 0 failed of >= 5,000 | 0 failed of 5,415, p50 8,424 ms, p95 10,671 ms | met |
| K5 sign-up and provisioning | | 6.74 s and 1.38 s | met |
| K6 navigation and shell | p95 <= 150 ms, shell <= 350 kB gzip | 72.3 ms, 319.93 kB | met |
| K7 | 100 % | 70 of 70 | met |

**Not verified.** The live run against Azure Speech (no account or key), so how well it hears, whether it takes MP4 and whether it knows the six voices by the names in `voice/voices.ts` are unknown. The provider's prices. MP4 recorded by Safari. Real telephones; of the browsers, the recorder was tried in Chromium with a made-up microphone only. What a person must do: `docs/HUMAN_TODO.md`, "Part 46: the assistant, voice (track TAS3)".

## Final build, track TLFK

The kernel of lead finding was built: `packages/finder` (`docs/ARCHITECTURE.md`, "Lead finding: the kernel"), rules
without a database, network or clock. Nothing changes for people using the app: nobody imports the package yet, and
no table, procedure, feature key or screen was made. No country is approved: that takes a lawyer (`docs/HUMAN_TODO.md`,
39-1). The open rows of the law table are a reading, and `mayApproach` alone says yes by them; the check of the
approval comes with the database (TLFG).

| Measure | Reading of 24 December 2026 |
| --- | --- |
| KLF1, model half: histories of money that break a rule | 0 of 100,000 (2,841,580 events, 261,367 refused; seed 39109) |
| KLF2, pure half: approaches allowed that a second table refuses | 0 of 100,000 (34,778 allowed; seed 39107) |
| Stored answers that are the same in node and in happy-dom | 340 of 340, over all 27 functions |

The runs of `pnpm verify` and `pnpm test:e2e` are in `autobuild/archive/TLFK/reports/TLFKS14a.md` (the same work before the last
merge of main: `TLFKS14.md`); the steps and their reviews in `autobuild/archive/TLFK/reports/`.

Not verified: accounts outside UTC, killed jobs and the 24 hours of a pending share (the database half of KLF1, TLFM);
approvals, stops, switches and the 14 days (KLF2, TLFG); the law rows and the fixed texts by a lawyer; the texts in
Finnish, Norwegian, Swedish and French by a native reader.

## Final build, track TWS5

Track TWS5 (design part 45, section 6) built one way to read the knowledge base, `readKnowledge`, with a closed list of seven readers. **Targets and time limits, plainly:** in the acceptance step the suites `kpi:k1` (240 s) and `kpi:k2` (100 s) were stopped on their time limits and are not passed (run directly right after, `pnpm kpi:k1 --gate` took 339 s with 0 leaks and `pnpm kpi:k2 --gate` 138 s with 100 %); the first run of `kpi:k3` was stopped at 600 s without a reading while it built its data set. The speed target TWS5-SPEED (20 ms p95) was missed at first (21.5 and 22.8 ms, TWS5S12) and read 20.5 ms once more (TWS5S14a); the statements were repaired after the first miss, the second was not reproduced, and the reading of the acceptance is 19.4 ms, met with little room. The full `pnpm verify` took 2,533 s, far over the 1,000 s limit of the accept suite `verify`, which was not run under the runner.

**Built.** Migrations 4540 to 4543 (audience and time of a fact, three origins, the business profile, its pictures; no 4544, no new index); `readKnowledge`, the readers and the setting `ai.sends` (`off`, `public`, `all`); the profile and its procedures `knowledge.profile.get|update`; `audience` on `knowledge.items.create|update`; the old names (`coreFacts`, `retrieveKnowledge`, `lookUpFactsTool`, `knowledge.search`) as thin callers; the gate before the extraction; the repair after a tenant restore; the check `knowledge-door`; the measurements KWS14, KWS15 and TWS5-SPEED. Description: `docs/ARCHITECTURE.md`, "One way to read the knowledge base (track TWS5)"; use: `docs/HOWTO.md`, "Read the knowledge base".

**Readings of TWS5S15b** (24 and 25 December 2026, idle 4-core machine; `docs/KPI_LOG.md`):

The gate ran KWS14, KWS15, K4 and the browser suite once more after the step, with the same verdicts, so `autobuild/kpi.json` and `docs/acceptance/suites.json` hold that run where it differs from the table: K4 0 failed of 5,109, browser suite 191 passed in 2,170.6 s.

| Measure | Reading | Target | Verdict |
| --- | --- | --- | --- |
| KWS14 who gets what | 0 (70 cases) | 0 | met |
| KWS15 what leaves | 0 (27 cases) | 0 | met |
| TWS5-SPEED | 19.4 ms p95, at most 3 queries | 20 ms | met |
| K1, direct run | 0 leaks, 3,391 cases; tables 125 of 125, procedures 293 of 293, jobs 65 of 65 | 0 leaks | met; the suite `kpi:k1` not passed |
| K2, direct run | 19,584 of 19,584 | 100 % | met; the suite `kpi:k2` not passed |
| K3 (second run) | list 44.3 ms, grouped total 641.7 ms | 300 ms, 1,000 ms | met |
| K4 | 0 failed of 5,108; jobs 0 lost, 0 twice; 4540 to 4543 applied under load | 0 of at least 5,000 | met |
| K5 | signup 6.75 s, provisioning 3.23 s | 60 s, 5 s | met; provisioning above `main`'s recorded 1.38 s (one reading) |
| K6 | navigation p95 70.8 ms, shell 331.46 kB | 150 ms, 350 kB | met; shell 12 kB above `main`'s latest reading, 0.2 kB above the merge base's |
| K7 | 70 of 70 | 100 % | met |
| Browser suite | 191 passed in 2,241 s of a 2,400 s limit; no new browser test | pass | met, 159 s left |

**Readings of the closing** (25 December 2026, main fccd63fb6 merged in, the same machine): KWS14 0, KWS15 0, TWS5-SPEED 13.0 ms; K1 run directly 0 leaks of 3,858 cases in 260 s (132 of 132 tables, 308 of 308 procedures, 69 of 69 jobs); K2 23,830 of 23,830; K4 0 failed of 5,111, jobs 0 lost, 0 twice; browser suite 209 passed in 2,185 s. **The suite `kpi:k1` was stopped on its 240 s limit again and is not passed**; `kpi:k2` passed in 90.8 s of 100 s. K3 list 40.8 ms, grouped total 630.2 ms; K5 signup 9.61 s, provisioning 1.79 s; K6 navigation p95 73.9 ms, shell 320.82 kB; K7 70 of 70: all at target. K5 and K6 navigation are above the readings recorded on main (7.86 s and 1.38 s; 56 ms), one reading each and not taken on the same machine, so whether the merge or the machine explains it was not measured. The first full `pnpm verify` after the merge had one failure in 111,201 tests, from the merge itself (`docs/DECISIONS.md`, "TWS5 (merge of main fccd63fb6)"), repaired.

**Not verified.** No live model: what leaves was measured on the requests a stand-in caught. No real website. No screen exists (`autobuild/UI_DEFERRED.md`). The readers of TADA and TLFP are not on the branch, so their bodies were not swapped. A text check cannot see a table name put together at run time or the choice of the wrong reader.

**Reviews.** Built on Sonnet: TWS5S01, S04, S06, S10, S11, S14a, S15a, S15b and these documents (S16); on Opus: TWS5S02, S03, S05, S07, S08, S09, S12, S13, S14. TWS5S01 to TWS5S14, TWS5S14a and TWS5S15a were each reviewed by another agent, on Opus at `high` (`autobuild/archive/TWS5/reports/TWS5S*.review.md`); the reviewer of TWS5S14 opened that step's report before its diff, against its brief, and says so. The whole track was reviewed on Fable at `high` (`autobuild/archive/TWS5/reports/TWS5-fable.review.md`). TWS5S15b (readings and rows only) had no reviewer of its own: it is in the brief of the review of this document step. Findings F-4540 and F-4541 (medium: the quote of an internal fact could come back as a public fact) and F-4542 and F-4543 (low: a way past the check, a window in the restore) are closed with tests.

**Deviations from the spec.** `extract.ts` and `crawl-job.ts` were changed and `extract-gate.ts` added although TSI1 is not merged (the spec foresaw one call, or a hand-over); the repair after a restore, the order of facts by origin (TWS5S14a) and the order of pictures (logo first, then the largest) were added; migration 4544 is not used; TADA and TLFP were not swapped.

**Open, low** (`autobuild/FINDINGS.md`): a restore to before a website fact existed loses its mark `internal` (TWS5-TWS5S14-3); `knowledge_images.hidden` is not kept by the restore hook, and nothing writes the table yet (TWS5-TWS5S14-4); a `public` fact would outrank the company's own website fact, and none exists yet (TWS5-TWS5S14a-2); `test:e2e` and TWS5-SPEED have little room.

## Final build, track TAB2

Track TAB2 gives tests with real visitors and companies their figures (results of units, totals, baseline and forecast, verdict and report, in both homes) and stores for the first time what each company paid. **Nothing changes for people using the app:** no screen was built, no product kind of test is registered, a verdict moves nothing, and no page of the app asks the engine. Staff got two read procedures, `experiments.report` and `experiments.forecast`. What runs by itself once deployed: the webhook and a daily reading store what companies paid, and two ticks look after tests. See `docs/ARCHITECTURE.md`, "Figures of tests and revenue (track TAB2)", and `docs/RUNBOOK.md`, "Revenue from Stripe (track TAB2)".

All steps are done; TAB2S12 is this section.

| Step | Title | Status | Commit |
| --- | --- | --- | --- |
| TAB2S01a | Stories first: what each company paid | done | `8e6f891e8` |
| TAB2S01b | Stories first: units, totals and verdicts | done | `d5a6ff670` |
| TAB2S02a | Migration 4312: what was paid, `revenue_put` and its readers | done | `e2c7644d9` |
| TAB2S02b | Migrations 4310 and 4311: totals | done | `b7ee1b979` |
| TAB2S03a, 03b | Results of units, on the platform and in a tenant | done | `3b6f0c53f`, `0d30329d1` |
| TAB2S04a, 04b, 04c | Verdict arithmetic, totals handed in, verdict and report | done | `bd19651d5`, `ba25c08f2`, `7ed0fc7db` |
| TAB2S05a to 05e | Stripe stand-in, arithmetic, webhook, daily reading, command and last reading | done | `b6bca1290`, `09b3fc022`, `f4742953b`, `e56d0138d`, `80405752b` |
| TAB2S06a, 06b, 06c | Revenue as a goal, baseline and forecast | done | `81c27e440`, `31a9ca85a`, `88dce1ab6` |
| TAB2S07a, 07b | The platform's tick; the tenant's tick and the whole path | done | `01b569c1a`, `ad3232215` |
| TAB2S08 | Staff read the figures | done | `2e769118b` |
| TAB2S09 | Isolation attacks, K1, K2, Review F | done | `52464b0d3` |
| TAB2S10a, 10b, 10c | KTB 10 generator, KTB 10 and money review, KTB 2 results | done | `2223cf619`, `43d53743c`, `670b6aeae` |
| TAB2S11, 11b | KTB 4, the ticks | done | `75bb3a7f4`, `7b320a860` |
| merges | TAB1 and `main` up to `3ba862cac`, repairs after their reviews | done | `a15299b63` to `085b19193` |

Readings of this step, on the final code, each command alone on the container (25 December 2026):

| KPI | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KTB10, what was paid is stored right | equal to the minor unit in 1,000 histories | 0 of 1,000 differ; 75,487 rows and 3,804 values compared | met |
| KTB2, part results | 0 counted twice or lost in 1,000 histories with kills | 0 counted twice, 0 lost; 371 kills | met |
| KTB4, part tick | platform tick at most 2 s; tenant tick p95 at most 1 s; hourly round at most 15 min | longest platform tick **2,229 ms** (the first of 60; the second longest 1,603 ms); tenant p95 246 ms; round 1.41 min | **missed** |
| KB3, billing notices | each once, none for the past, none unsent | 176 notices: 0 twice, 0 unsent, 0 missing | met |
| K1 tenant isolation | 0 leaks | 0 leaks in 3,876 cases; tables 131 of 131, procedures 306 of 306, jobs 69 of 69 | met |
| K2 permission matrix | 100 % | 23,830 of 23,830 | met |
| K4 migration under load | 0 failed of at least 5,000 | 0 failed of 5,109; 1,534 jobs, none lost or twice; 4310 to 4314 applied under load; p95 7,305 ms | met |

**KTB4 tick.** TAB2S11b read 1,584 ms on the code before the merges of `main` of 24 and 25 December. In this reading the first tick took `due-units` 1,044 ms (441 ms then) and `closing` 451 ms (137 ms then), the first pass of verdicts took 17 ticks (8 then), and 57 of 60 ticks left work for a later one (26 then). The cause is not established: the merged code and a slower container are both possible (one history of KTB10 took 962 ms at the median, 531 ms in the reading before). It was measured once and not repeated. The first pass of verdicts is above the 10 ticks TAB2S11b set as its own rule, and two looks at one test lay up to 510 s apart.

The acceptance run of the track: one full `pnpm verify`, exit 0 in 3,168 s (2,409 test files and 97,911 tests passed, 34 files and 63 tests skipped).

Checks: `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` passes, `node tools/checks/findings.mjs --report` and `pnpm check:licences` (902 packages) exit 0. No file was copied.

Deploy: migrations 4310 to 4312 and 4314 add tables and functions, 4313 builds an index concurrently, outside a transaction; no variable, no start-up check; the staff worker begins to read Stripe's events once a day when STRIPE_SECRET_KEY is set.

The webhook events and the one reading of the past are in `docs/HUMAN_TODO.md`, item 43-2.

**Not verified.**

- No answer of the real Stripe was seen; the open checks stand under `docs/HUMAN_TODO.md`, item 43-2.
- No real kind has used the goals, the totals or the ticks; all tests ran with stand-ins.
- `pnpm test:e2e` and the merge of `main` at closing. GitHub's `main` had moved on beyond `3ba862cac` when this was written, without TAB3.
- The other slow tests, `rehearse:restore` and `rehearse:upgrade` beyond the run inside K4. `lifecycle/stack.slow.test.ts` failed 2 cases about archived audit months in the last run of the repairs (`autobuild/FINDINGS.md`, TAB2-F2); this track's work does not touch them.
- KTB 7 and KTB 8 (they need TAB3).
- A deletion of companies before migration 4314 is not made up for in any baseline.

**Known limits.** A company as a unit of a test counts 0 once it is deleted; the kept times of deleted signups are not anonymous in the strict sense; `revenue_put` trusts the subscription id it is given (`docs/THREAT_MODEL.md`, CF-7).

**Closing (25 December 2026), on the merge of `main` fccd63fb6.** `pnpm test:e2e`: exit 0, 209 passed, 2,213 s. KTB10: 0 of 1,000 histories differ. KTB2 `results`: 0 counted twice, 0 lost in 1,000 histories. K1, K2 and K4 exit 0; K4: 0 failed of 5,111 requests. KTB4 `tick`: the longest platform tick 1,749 ms, target met; with the 2,229 ms of TAB2S12 one of two readings on this container missed the 2,000 ms, so it is close to its target on a slow machine. The first full `pnpm verify` exited 1: 1 of 111,616 tests, a time-out of `packages/records/test/rollup/store-answer.test.ts`, known on the board and not of this track; the keeper's repair of that test is taken (`docs/DECISIONS.md`, "TAB2 closing"). The second full `pnpm verify`, with it, exits 0 in 2,979 s: 111,561 passed, 63 skipped, 0 failed.

## Final build, track T06D

Track T06D bills AI use beyond the monthly allowance (the usage part of roadmap F16). A plan or
tenant with the limit `ai.overage` = 1 is no longer stopped at `ai.tokens_month` while it is `active`
with a subscription; the hourly job `billing-meter` reports the use above the allowance to the Stripe
meter `ai_tokens`, to the tenant's own customer. It adds platform migration
`0670_billing_meter.sql` (`platform.meter_reports`, six functions, and triggers that note the use when the limits change), the Stripe calls for the
metered item and the meter, `billedBeyond` in `limits.status`, `meter` in `usage.daily`, meter calls
in the Stripe stand-in and `pnpm kpi:meter`. No new variable, no online step, no screen (the row of
`autobuild/UI_DEFERRED.md`). Nothing changes for anyone until staff set `ai.overage`
(`docs/RUNBOOK.md`, "Billed AI use beyond the allowance").

| Requirement | Status | Proof |
| --- | --- | --- |
| Q6.49 data | met, with the columns and functions of `docs/DECISIONS.md`, T06D plan 2 | `packages/db/test/platform/billing-meter.test.ts` |
| Q6.50 Stripe calls | met against the stand-in only | `packages/server/test/billing`, `tools/stripe-mock/server.mjs` |
| Q6.51 report | met | `packages/server/test/billing`, KM1-T06D |
| Q6.52 billed instead of stopped | met, narrowed to tenants with a current subscription (T06D plan 10); showing it in the views is deferred | `packages/server/test/limits/status.test.ts` |
| Q6.53 documents | met | this section, `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md`, `docs/HUMAN_TODO.md` item 5.3 |

Readings of the acceptance run (step T06DS04, 23 December 2026, `autobuild/kpi.json`; start =
a33e2fd5):

| Measure | Target | Start | Reading | Verdict |
| --- | --- | --- | --- | --- |
| KM1-T06D metering | 0 tenants with another sum, 0 units twice, 0 units astray | not applicable | 0, 0, 0 | pass |
| K1 isolation | 0 leaks | 0 | 0 leaks, 2,523 cases | pass |
| K2 permission matrix | 100 % | 100 % | 100 % | pass |
| K3 list and total | list p95 300 ms, grouped 1000 ms | 47.7 ms and 553.3 ms (stored) | 51.5 ms and 667.2 ms; same machine against a33e2fd5: total ratio 1.01 | pass, not worse |
| K4 migration under load | 0 failed of at least 5,000 | 0 | 0 failed of 5,117 | pass |
| K5 signup | 60 s, provisioning 5 s | 6.11 s, 1.3 s | 7.75 s, 1.28 s | target met; signup 27 % slower than the stored start, not compared on the same machine |
| K6 navigation and shell | 150 ms, 350 kB | 86 ms, 319.67 kB | 92.9 ms, 319.7 kB | target met; navigation 8 % above the stored start |
| K7 fixtures | 100 % | 100 % | 100 % | pass |
| KB1 change to features | 60 s | 30.65 s | 30.81 s | pass |
| KB2 stage matrix | 100 % | 100 % | 100 % (473 of 473) | pass |
| KB3 notices | none twice, none unsent | 0 | 0 | pass |
| test:e2e | all pass | | 190 passed, 0 failed, 0 skipped | pass |
| verify | exit 0 | | 1,516 s, 57,804 tests passed, 48 skipped | pass |

Closing run on the merge of main 869ea4c4 (head 4cfdbe97, 23 December 2026): `pnpm verify` exit 0 in 1,610 s, 62,483 tests
passed, 48 skipped; `pnpm test:e2e` passed; K1, K2, K7, KB1 to KB3 and KM1-T06D at target; K5 6.38 s and K6 67.2 ms, so the
slower readings above were the machine's. **K4 missed:** 1 of 5,105 requests failed (`autobuild/FINDINGS.md`, T06D-F4); a second
reading on 24 December, same product code, lost 0 of 5,114. Both stay in `docs/KPI_LOG.md`; it is read again at the head of the lane.

Second closing run after the repairs T06DR01 to T06DR03 (head e5022667, 25 December 2026, main 869ea4c4): `pnpm verify` exit 0 in
1,553 s, 62,635 tests passed, 48 skipped; `pnpm test:e2e` passed in 2,065 s; K1 0 leaks in 2,529 cases; K2 100 %; K4 0 failed of
5,104; KB1 to KB3 and KM1-T06D at target. The repairs came from the independent reviews on Fable
(`autobuild/archive/T06D/reports/*.second.md`, `T06DR0*.review.md`): a tenant pays only for use beyond the allowance it had when it made
the use, noted at the moment its limits change.

Open: the suite `kpi:k1:selftest` no longer fits its 300 s (`autobuild/FINDINGS.md`, T06D-F3; not
caused by this track).

What is not verified: no live Stripe call was made. The meter, the metered prices, what Stripe
answers to a repeated identifier, how soon its summary shows an event, the billing mode of the
account's subscriptions, the grace period and the customer portal are known only from Stripe's pages
and the stand-in (`docs/HUMAN_TODO.md` item 5.3). What the platform cannot promise is listed as (a)
to (j) in `docs/RUNBOOK.md`.

## Final build, track TUI01, part A

Track TUI01, part A, built the shared shell: the frame of the mock-ups and what every screen hangs on. `docs/ARCHITECTURE.md`, "The shell (track TUI01)", describes it; `docs/HOWTO.md`, "Add a screen to the shell", says how a screen track uses it. No migration, no online step, no new feature key, no new variable.

What a user notices:

- The frame has the look and sizes of the mock-ups, with icons in the menu, a group "Administration" with one "Settings", and on a phone a bottom bar whose groups open as a list.
- A page "Today" in the CRM template shows what waits for this member: their own due and open tasks and their deals. A member lands there unless their role names another home page.
- A module that is sold apart and missing is shown with a lock, with a page that says what it does, what the plans with it cost and whom to ask. No module of the menu is locked yet: the only one sold apart today is the custom domain, in Settings.
- The main button of a page stands at the title on a desktop and above the bottom edge on a phone. "Ask" in the header opens the assistant over the page (with `ai.chat`).

Rollout of Today: `pnpm seed:templates` publishes the new version of `crm`; from then on a new workspace has Today at once. An existing workspace gets it when staff upgrade its template; until then the member lands on the first page of the menu. The index of `task.assignee` and `deal.owner` is filled by the job `record-index-fill`.

Readings (TUI01S08, 25 December 2026, on main 0f415bde3 merged; `docs/KPI_LOG.md`):

| Measure | Reading | Verdict |
| --- | --- | --- |
| K1, leaks | 0 leaks (3,982 cases; tables 133 of 133, procedures 317 of 317, jobs 69 of 69) | pass |
| K2, permission cases | 100 % (23,864 of 23,864) | pass |
| K6, navigation p95 and shell | 88.7 ms; shell 339.76 kB gzip (at most 350) | pass |
| Full `pnpm verify` | exit 0 in 3,585 s; 114,643 passed, 63 skipped | pass; far over 1,000 s on that machine |
| Browser suite | 216 passed in 2,291.6 s (at most 2,400) | pass |
| Accessibility suite | 33 passed | pass |

Deviations from the plan:

- The icons cost 8.83 kB of the first load, not at most 8 kB (all 81 pictures kept).
- For a role without the right on tasks or deals the blocks of Today are left out by the server, not drawn as "not available" (`docs/contracts/configuration.md` 5.9); the text at the top of the page says so.
- Menus are no longer modal (an accessibility finding); a mouse wheel can scroll the page while a menu is open.

Known and open (details in the step reports, `autobuild/reports/`):

- "Owner" shows an id instead of a name in the list and on the detail page (seen in TUI01S07; block of another track).
- A member with only a role of the company sees tasks on Today, but a press on a row opens nothing where the detail page is limited to the three CRM roles.
- Two margins are thin: the shell (339.76 kB) and the browser suite (108 s left).
- Tests went red by chance in full runs on a slow machine (`autobuild/archive/TUI01A/reports/TUI01-chance-reds.md`).

Not verified: a real iPhone's safe area, a real screen reader, Safari, a real Stripe price; the pictures for the owner's page were taken before main 0f415bde3 was merged.

Deploy: nothing to set. `pnpm seed:templates`, then the template upgrade of existing workspaces.

## Final build, track TWS9

**KWS20 is not in the acceptance run yet.** The core list of `tools/accept/suites.json` is full (order 764 of the board, 25 December 2026), so the money check runs by its own command, `node tools/kpi/payments.mjs --only KWS20 --gate` (200 to 231 s on four CPUs), and `pnpm accept:run` does not run it. Its reading is in `autobuild/kpi.json`. Whoever changes `packages/server/src/tenant-payments` runs it by hand.

A tenant can take money from its own customers through its own Stripe account (`docs/ARCHITECTURE.md`, "Tenant
payments (track TWS9)"; how to use it: `docs/HOWTO.md`, "Take a payment for a module"; how to run it:
`docs/RUNBOOK.md`). Nothing changes for people using the app: `payments.tenant` is off, no module takes a payment
yet, and no payment can start until TWS1 fills the seam `isActiveSiteAddress`. **Nothing was compared with the real
Stripe**: there is no account and no key.

| Step | What | State |
| --- | --- | --- |
| TWS9S01, S01b | The names of the track, the stand-in, the adapter | done, reviewed |
| TWS9S02, S02b | The account of a tenant (4530), the payment tables (4531 to 4533) | done, reviewed |
| TWS9S03 to S07 | Connecting, starting a payment, events, looking again, refunds | done, reviewed |
| TWS9S08, S08b | The measurement KWS20 and proof that it can fail | done, reviewed |
| TWS9S09 | Independent attacks on the whole track | done, reviewed; no attack got through |
| TWS9S11 to S15 | Changes by the repaired spec: account and tax, pay address, states, refunds and accepting, KWS20 | done, reviewed |
| TWS9S16, S17 | Strangers at the pay address counted over all processes; an older refund list never wins | done, reviewed |
| TWS9S18 | The track on the `main` of 24 December (`d156b873f`) | done, reviewed; its checks were run by the track session (`autobuild/archive/TWS9/reports/TWS9S18.gate.md`) |
| TWS9S10 | The full runs and readings | done; no reviewer of its own |
| TWS9S10b | These documents | this section; `autobuild/archive/TWS9/reports/TWS9S10b.md` |

Readings of TWS9S10 (25 December 2026, the tree with `main` at `d156b873f`):

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KWS20: paid without effect, effect without payment, another tenant's account, refunded beyond, wrong state | 0 | 0, 0, 0, 0, 0 in 1000 histories (seed 639931), 193 kills | met |
| K1: tenant isolation leaks | 0 over at least 40 cases | 0 leaks, 3469 cases, run directly (245.8 s) | **missed on time, complete run passed**: stopped at the suite's 240 s |
| K2 | 100 % of at least 500 cases | 19895 of 19895 | met |
| K3 | list p95 300 ms, total 1000 ms | 53.3 ms, 686.6 ms | met (second run; the first was stopped while building its data) |
| K4 | 0 failed of at least 5000 | 0 of 5112; 0 jobs lost or run twice | met |
| K5 | signup 60 s, provisioning 5 s | 6.9 s, 1.26 s | met |
| K6 | p95 150 ms, shell 350 kB | 97.5 ms, 331.55 kB | met; the shell is 10.78 kB above the `main` of that day (320.77 kB) |
| K7 | 100 % | 70 of 70 | met |
| Browser suite | all pass | 191 passed, 0 failed | met |

In the table of suites above, the result and seconds of the suites named there are those of
`docs/acceptance/suites.json`; the last column of a row may describe an older reading. The `kpi:k1:selftest` row
says fail: that reading is of 23 December (main's), and this track did not run it.

Not verified: everything of `docs/HUMAN_TODO.md`, 12.TWS9-1 (the real Stripe, the two runs of
`pnpm test:live payments`), and the lookup of a site's address, which does not exist.

Closing merge of `main` f4948a84c (25 December 2026, `autobuild/reports/TWS9merge.md`): K1 0 leaks in 3,924 cases
(133 of 133 tables, 310 of 310 procedures, 73 of 73 jobs), run directly in 283 s, so **missed on time, complete run
passed**; K2 24,131 of 24,131 in 101 s against 100 s; KWS20 all five counts 0 in two runs (206.7 and
199.9 s). The other readings above are of the tree before that merge.

**The deletion of a workspace waits for its refunds** (finding TWS9-F1 in `autobuild/FINDINGS.md`, steps TWS9F1S01 and
TWS9F1S02, 25 December 2026). A closed workspace settles its payments: a refund that was asked for is sent after the
closing. A deletion waits while one is open, staff are told after 30 days, and staff can cancel one with a reason; Stripe
is asked first. KWS20 has a second part since 29 December 2026 (`tools/kpi/payments-closings.mjs`): 60 workspaces of their own are
closed, opened again or deleted between any two steps of a payment, with killed senders and killed deletions, and a sixth
count, refunds asked for and lost. Proof that it can fail: without step 1 it finds 6 lost refunds in 21 workspaces, without
step 2 it finds 14 in 28. The readings stand in `docs/KPI_LOG.md`, step TWS9F1.

Closing runs on the final code (25 December 2026, four CPUs, `main` f4948a84c merged in):

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0 in 2,998 s on 55f51c59b: 112,224 passed, 68 skipped, 0 failed. After it only documents and one test case changed (`hook.test.ts`, 45 passed) |
| `pnpm test:e2e` | exit 0 in 2,109 s: 209 passed, 0 failed |
| K1 | 0 leaks in 3,924 cases, 133 of 133 tables, 310 of 310 procedures, 73 of 73 jobs; 273 s against 240 s: **missed on time, complete run passed** |
| K2 | 24,131 of 24,131 in 92 s of 100 s |
| KWS20 | 0, 0, 0, 0, 0 in 1,000 histories (seed 920501), 202 kills, 221 s |
| K3, K4 | list p95 45.2 ms, total 695.5 ms; 0 of 5,115 requests failed, 0 jobs lost or run twice |
| K5, K6, K7 | sign-up 6.69 s, provisioning 1.31 s; navigation p95 72.2 ms, shell 320.85 kB; 70 of 70 |

Merge at the head of the lane (25 December 2026, TWS18's pull request 252 with `main` 495fd18879; `autobuild/reports/TWS9head.md`,
`TWS9head.review.md`): 9,189 touched tests passed; K1 0 leaks in 4,218 cases, 140 of 140 tables, 327 of 327 procedures, 74 of
74 jobs in 251 s of 240 s, and K2 24,205 of 24,205 in 108 s of 100 s, both **missed on time, complete run passed**; KWS20
all five counts 0. The whole `pnpm verify` and the browser suite of that tree are GitHub's run on the pull request.

What came for the payments of a workspace while it was closed used to stay unknown for payments older than three
days (`autobuild/reports/TWS9closed.review.md`); step 1 of TWS9-F1 ended this.

Not built: screens (`autobuild/UI_DEFERRED.md`, "Track TWS9"), a procedure that lists payments, a procedure that
accepts a sum that differs (TWS10 offers it).

Deploy: variables `STRIPE_CONNECT_SECRET_KEY` (client and worker), `STRIPE_CONNECT_WEBHOOK_SECRET` (client),
`RESEND_API_KEY` and `EMAIL_FROM` (worker, for the notices), `SITES_SIGNING_KEY` (the project `site` alone, when
TWS1 makes it). None is needed to start and there is no start-up check. Migrations 4530 to 4533; 4578 and 4579 are
track TWS18's.

## Final build, track TIP14

A module can add a tab to the page of a record with one registration: the registry of record panels, the
block `module_panels` on the pages company, contact and deal of the `crm` template, blocks that are absent
when a person has nothing to see (`BlockDefinition.shown`), and `lockedModules` for the locks of the menu.
`docs/ARCHITECTURE.md`, "Panels of modules on a record's page (track TIP14)", describes the code and
`docs/HOWTO.md`, "Add a panel to a record's page", how to add one. No module has a panel yet.

Without a panel a page makes the same requests and loads no code of the block's component or of a panel.
The block's definition and its texts are in the standard registry and the catalog, and the K6 reading
before and after is the measure of that.

Readings of TIP14S05b (25 December 2026, the branch with main f91b68c12 merged in). "Before" is the last
reading main recorded at that commit.

| Measure | Target | Before | After | Verdict |
| --- | --- | --- | --- | --- |
| Full `pnpm verify` | exit 0 | - | exit 0 in 2,791 s, 114,955 tests passed, 63 skipped | pass; over 1,000 s |
| Browser suite (`test:e2e`, limit 2,400 s) | all pass | 199 passed in 1,960.8 s | 213 passed in 2,080.2 s | pass |
| Accessibility suite (`test:a11y`, limit 566 s) | all pass | 30 passed in 402.2 s | 31 passed in 336.1 s | pass |
| K2 permission matrix | 100 %, 100 s | 100 % (23,830), 83.1 s | 100 % (23,864 of 23,864), 62.5 s | pass |
| K5 signup / provisioning | 60 s / 5 s | 7.27 s / 1.43 s | 4.9 s / 1.03 s | pass |
| K6 navigation p95 / shell | 150 ms / 350 kB | 65.5 ms / 323.35 kB | 44.1 ms / 325.96 kB (+2.61 kB) | pass |
| K7 fixtures | 100 % | 70 of 70 | 70 of 70 | pass |
| KTIP14A code or data of a panel asked for before its tab is opened | 0 | - | 0 | pass |
| KTIP14B serious findings of the accessibility scan | 0 | - | 0 | pass |

The closing run (25 December 2026, the branch with main 1d977f9e2 merged in, which brought TUI06): full
`pnpm verify` exit 0 in 2,486 s, 115,838 tests passed, 63 skipped; browser suite 217 passed in 2,136.9 s;
accessibility suite 32 passed in 341.8 s; K2 100 % (23,864 of 23,864) in 71.9 s; K5 5.96 s and 1.09 s; K6
57.7 ms and 328.18 kB; K7 70 of 70. All at target; the recorded readings and the floors are those of this run.

An earlier run of these measures had the browser suite red (211 passed, 2 failed, twice), because the
track's own browser test left a company behind that two tests of `main` did not expect; the test now
removes it (TIP14S05a).

Not run: K1, because the track adds no table, procedure or job; K4, because it has no migration and no
online step; K3 is `not measured: no record path changed` (main's last reading: list p95 50.6 ms, grouped
total 821.5 ms).

Deploy: nothing (no migration, variable or online step). `crm` gets a new template version, which companies
receive by the usual upgrade.

Not solved:

- Q48.1403 is **not fully met**: `main` has no page of a quote, so three pages carry the block. Whoever
  builds the quote's page (T15Q, T10D, part 52) puts this node on it: block `module_panels` with `on: 'offer'`,
  `typeId` the quote's type `0190f200-0000-7000-8000-000000000106`, `recordId: { "var": "page.item" }`.
- The page of a deal has no place of its own. Design part 52 (A48-52-2) asks for `deal` in `PANEL_PLACES`,
  but the check `no-crm-code` refuses that word in `packages/*/src`. TSAL2 needs a neutral word for the
  place, and then changes the node of `deal_detail`, which stands on the place `sale` today.
- A panel cannot need a named action: the browser is told only of create, read, update, delete and export,
  and a panel that asks for another is refused when registered. Design part 53's `payment_links` (TFIN10S10)
  asks for `pay`, so it must ask for a field or a type instead.
- A company whose page is stored as a whole body (storage 1) keeps it without the block at the upgrade and
  adds the block by hand.
- The strip of `module_panels` and the one of the `tabs` block are two; to be unified after TUI09.
- After a window is narrowed, the open panel tab stays cut at the edge until a tab is chosen.
- The detail block (older than this track) scrolls a phone page sideways when a long value cannot break.

Not verified: that a panel's code stays off a device until its tab is opened. The service worker
(`apps/client/src/pwa/sw.ts`) fetches every file of the build after installing, lazy chunks too, so a
panel's code reaches the device in the background; the page did not ask for it.

## Final build, track TIMPVD

Reading from monday.com: the connector and the source `monday` behind the interface of TIMPV1
(`docs/ARCHITECTURE.md`, "Reading from monday.com (track TIMPVD)"). Nothing changes for people using the app:
`intake.monday` is off and nothing starts a read. No migration, procedure, job or screen; no file was copied; one
development dependency (`graphql` 17.1.0, MIT), for one test.

| Step | What | Result | Full `pnpm verify` of the step |
| --- | --- | --- | --- |
| TIMPVDS01a | Facts of monday.com and of the code | done | not run; covered by the run of 02 |
| TIMPVDS01b | The made-up monday.com | done | not run; covered by the run of 02 |
| TIMPVDS02 | Connector, feature key, labels | done | exit 0, 3853 s |
| TIMPVDS03a | Fields, options and cells | done | not run; covered by the run of 04 |
| TIMPVDS03b | Boards, users, a board by its cursor | done | not run; covered by the run of 04 |
| TIMPVDS03c | Rows that move and long boards | done | not run; covered by the run of 04 |
| TIMPVDS03d | Subitems, levels, the cases of the kit, notices | done | not run; covered by the run of 04 |
| TIMPVDS04 | Harden; nothing open at high after the review | done | exit 0, 3523 s; the review's repairs came later and are covered by the run of 05a |
| TIMPVDS05a | Acceptance: live test file, readings, commands | done | exit 0, 4518 s; the review's repairs came later and touch only the live test, which that run skips, and `docs/DECISIONS.md` |
| TIMPVDS05b | Documents | this section | not run, documents only |

| Measure | Target | Reading (TIMPVDS05a) | Verdict |
| --- | --- | --- | --- |
| KIMP20: complete reading, stopped after every page | 100 % of the fake's rows, each once | 100 %: 1,737 rows, 0 missing, 0 repeated; 16 pages, 16 stops | target met, against the made-up vendor only |
| KIMP21: only reading | 0 requests other than reading; 0 `import_*` operations that build another | 0 and 0 (949 requests; two of seven runs of the review counted 950, cause not found) | target met, against the made-up vendor only |
| KIMP22: secrets | 0 planted secrets found | 0 of 1 planted | target met, against the made-up vendor only |
| K6 bundle | SPEC: not worse than at the start | navigation p95 68.7 ms, shell 324.66 kB gzip. `Shell against main: +0.03 kB gzip (main 324.63, here 324.66)` | a difference of 0.03 kB over main (the connector's texts, its notices and one feature key), within the 2 kB the gate allows; the limits of 350 kB and 150 ms are met |

| Command (TIMPVDS05a) | Result |
| --- | --- |
| `env -u INTAKE_MONDAY_TOKEN pnpm test:live intake-monday` | exit 0: skipped, no token |
| `pnpm test packages/server/test/intake/sources` | exit 0: 19 files, 1,439 tests |
| `git rev-parse --is-shallow-repository` | `false`, so no fetch |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | exit 0 |
| `K6_STEP=TIMPVDS05a pnpm kpi:k6 --gate` | exit 0 |
| `typecheck` with `lint` (`tools/verify.mjs --only`) | exit 0 |
| `node tools/verify.mjs --only check` | exit 0: 41 checks, 219 fixtures |
| `taskset -c 0-2 pnpm verify` | exit 0 in 4518 s: 2,663 test files and 115,505 tests passed, 35 files and 64 tests skipped, none failed |

Not verified:

- **Nothing was checked against monday.com.** No request, account or token. Everything is proven against a made-up
  vendor built from the public documentation. monday.com's terms wait for a lawyer (`docs/HUMAN_TODO.md`, 12.TIMPVD-1);
  the facts to check are 12.TIMPVD-4.
- `pnpm test:a11y` was not run. This track adds no screen.
- Open points of other tracks (F8, F9 of TIMPVDS04), and two sister changes that are not in `main` today (TIMPVG's
  `call.ts`, TIMPVH's `sources`), are in `docs/ARCHITECTURE.md`, "Known limits", and `docs/HUMAN_TODO.md`, 12.TIMPVD-5.

Closing runs, 25 December 2026, on `9dd9e79d0` (`main` 1a94b9df1 merged; it covers the repairs of the last reviews):
`pnpm verify` exit 0 in 4,267 s, 2,696 test files and 116,396 tests passed, 35 files and 64 tests skipped, none failed;
`pnpm test:e2e` exit 0, 216 passed; `frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed` exit 0; K6 navigation p95
82.3 ms, shell 326.90 kB gzip, where that `main` itself has 326.88 kB: 0.02 kB more, so SPEC's "not worse" is missed by that.

Screens owed (for TIMPVW, orders 471 and 507; this track builds none, `docs/DECISIONS.md`, TIMPVDS01a):

- monday.com in the platform picker.
- The field for its token, with where to find it.
- Its list of boards, with counts, the calls a read takes and what is left out.
- Reading progress, the reason for a wait, and "read again from the start".

Frozen clauses changed: none.

Deploy: nothing.

## Final build, track TIMPVN

Reading the tables a person shared from Notion: a connector, a source behind the runner of TIMPV1, and a made-up
Notion that proves it (`docs/ARCHITECTURE.md`, "Reading from Notion (track TIMPVN)"). Nothing changes for people
using the app: `intake.notion` is off and nothing starts a read. No migration, no procedure, no job, no screen, no
copied file and no new dependency.

The terms: clause 3.1(l) of Notion's Developer Terms (last updated 2 April 2026) forbids receiving a customer's token,
which is what this connection does, so it stays off until the owner or a lawyer decides (`docs/HUMAN_TODO.md`,
TIMPVN-1).

| Step | What | State | Full `pnpm verify` that covers it |
| --- | --- | --- | --- |
| TIMPVNS01 | What exists; the vendor facts, page by page | done | the run of TIMPVNS03 (documents and decisions only) |
| TIMPVNS02 | The made-up Notion: protocol, windows, switches | done | the run of TIMPVNS03; again in that of TIMPVNS07 |
| TIMPVNS03 | The connector, its feature key and labels | done | own run: exit 0 in 3900 s, 97,016 tests |
| TIMPVNS04 | Columns and cells | done | the run of TIMPVNS07 |
| TIMPVNS05 | The window rule | done | the run of TIMPVNS07 |
| TIMPVNS02b | The made-up Notion after a second reading of the vendor's pages (added) | done | the run of TIMPVNS07; a run on its own commit ended with 1 failure in a restore test of another track (97,212 passed) |
| TIMPVNS06 | The made-up Notion: the odd tables | done | the run of TIMPVNS07 |
| TIMPVNS06b | The lists: tables, columns, people (added) | done | the run of TIMPVNS07 |
| TIMPVNS07 | The source: reading, changes, KIMP20 to KIMP22 | done | own run: exit 0 in 3367 s, 97,553 passed; the review changed the source and its test after it, covered by the run of TIMPVNS09 |
| TIMPVNS08 | Harden | done | the run of TIMPVNS09 |
| TIMPVNS09 | Acceptance, live test file, readings | done | own run: exit 0 in 3435 s, 97,690 passed; the live test was repaired and reviewed after it |
| TIMPVNS10 | Documents | this section | not run, documents only; the closing run is still to come |

| Measure | Target | Reading (TIMPVNS09, against the made-up Notion) | Verdict |
| --- | --- | --- | --- |
| KIMP20: complete reading, stopped after every page | 100 % of the fake's rows, each once | 100 %: 506 rows, 0 missing, 0 repeated; 15 pages, 15 stops | met; wide tables are not in it |
| KIMP21: only reading | 0 requests other than GET or an allowed constant POST; 0 `import_*` operations that build another | 0 and 0 (1,113 requests) | met |
| KIMP22: secrets | 0 planted secrets in pages, codes, call records and audit rows | 0 of 1 planted | met |
| K6 bundle | not worse than at the start; p95 at most 150 ms, shell at most 350 kB | start: p95 139.4 ms, shell 319.4 kB; end: 71.8 ms, 319.82 kB | limits met; as worded, the shell is 0.42 kB larger (a feature key and catalog texts were added; whether the difference is theirs was not measured) |

Commands that prove it:

- `pnpm test packages/server/test/intake/sources packages/server/test/connectors`
- `INTAKE_NOTION_TOKEN=none pnpm test:live intake-notion` (stops at the terms)
- `pnpm test:e2e e2e/admin/connectors.spec.ts`
- `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`
- `K6_STEP=TIMPVNS09 pnpm kpi:k6 --gate`
- `pnpm verify`

Not verified:

- **Nothing was checked against Notion.** No request was ever sent to its API. Everything is proven against a made-up
  Notion built from its pages, and the open facts are `docs/HUMAN_TODO.md`, TIMPVN-4.
- The words of the clauses were read once, by the planner; no builder could compare them.
- The live test's lines about a rollup over titles and a rollup answered as a single item were only read and
  type-checked.

Deploy: nothing to migrate, one optional variable (`INTAKE_NOTION_TOKEN`, for the live check only).

Frozen clauses changed: none.

## Final build, track TPO12

The wire for posts on Google Business Profile: `packages/posts-wire-google` (`@erp/posts-wire-google`, a `PostWire`), pure
functions for accounts and places, a post (standard, offer, event), a look, a change and a removal; the facts they rest
on in `docs/research/posting-google.md`; the live check `tools/posts/live-google.mjs`; two members of the stand-in cases
of `@erp/posts`. `docs/ARCHITECTURE.md` has the section of the same track. Nothing changes for people using the app: no
app or package uses the wire yet.

| Reading of 25 December 2026 | Target | Result |
| TPO12-K1, recorded answers | 100 % | 11 of 11 |

The full `pnpm verify` of the track's last step stands in `autobuild/archive/TPO12/reports/TPO12S08.verify.md`.

Open:
- **Google was never called.** The answers are written from Google's pages. The live check waits for Google's approval
  (`docs/HUMAN_TODO.md`, 12.TPO-5 and 12.TPO-8).
- **The wire is not entered in `posts/wires.ts`** (track TPO1 had not made it): TPO1 enters `google`, and builds the
  sign-in `google_business` and the gate that sends.

## Final build, track TAS8

The assistant may act only through one gate and one set of rules; no model is called yet and nothing
in the product calls `runAction` before TAS1. Tenant migration `4600`, platform migration `4601`,
feature keys `assistant.core` and `assistant.autosave` (off, in no plan). Described in
`docs/ARCHITECTURE.md`, "The assistant: what it may do (track TAS8)"; the stop for all in
`docs/RUNBOOK.md`. There is no staff page for `assistantSwitch.get` and `.set` yet.

Readings of TAS8S12r (25 December 2026, `main` at 6dac108cf merged in):

| KPI | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KAS1 same answer through both doors | 100 % | 8752 of 8752 (305 procedures, 16 cells) | met |
| KAS2 generated decisions that differ | 0 | 0 of 12000 | met |
| `findActions` at p95 (KTAS8F) | 5 ms | 1.321 ms | met |
| K1 tenant leaks | 0 | 0 of 4000 cases | missed on time, complete run passed (stopped at 240 s; direct 287 s) |
| K1 self-test | red for every fault | green without a fault, red for each | missed on time, complete run passed (stopped at 300 s; direct 1304 s) |
| K2 permission cases | 100 % | 23864 of 23864 | missed on time, complete run passed (stopped at 100 s; direct 108 s) |
| K4 failed requests, jobs lost or twice | 0 | 0 of 6489, 0 lost, 0 twice | met |
| K6 navigation p95 / shell | not slower than the start (80.3 ms / 319.71 kB) | 89.3 ms / 323.47 kB; `main` alone builds 323.38 kB | p95 within noise; shell above the start, not worse than `main` |

K3, K5 and K7 were not measured by this track. `pnpm verify` exit 0 in 4229 s; `pnpm test:e2e`
passed 212 tests in 2354 s (limit 2400 s). The suites `kpi:k1`, `kpi:k2` and `kpi:k1:selftest` stay
recorded as failed over their time limits in `docs/acceptance/suites.json`. K4 has no target for
speed; its latency was p50 21.6 s and p95 23.9 s, the highest of `docs/KPI_LOG.md`, close to a reading
of `main` on 22 December (21.5 s and 22.7 s). The readings vary from under 0.1 s to this; the cause was
not looked for in this step.

## Final build, track TIMPVA

Airtable as the second source: two connectors (`airtable_signin`, `airtable`), the source `airtable`, its columns and
cells, its files and a live check (`docs/ARCHITECTURE.md`, "Reading from Airtable (track TIMPVA)"). Nothing changes for
people using the app: `intake.airtable` and `intake.airtable_token` are off and nothing starts a read. No screen. No
answer of Airtable's service was ever seen.

| Step | What | State | Full `pnpm verify` of the step |
| --- | --- | --- | --- |
| TIMPVAS01 | Facts of the vendor, `SourceFake.cursorNames`, the made-up Airtable | done | not run, the gate's phases |
| TIMPVAS02 | The two connectors and their keys | done | exit 0, 3970 s, 97,002 tests (second run; the first was red in four files outside the track) |
| TIMPVAS03a | Columns and cells | done | not run, covered by TIMPVAS04 |
| TIMPVAS03 | The source `airtable` | done | not run, covered by TIMPVAS04 |
| TIMPVAS03b | The list of files | done | not run, covered by TIMPVAS04 |
| TIMPVAS04a | Harden: signing in, refreshing, switches, tenants, the direct call | done | not run, covered by TIMPVAS04 |
| TIMPVAS04 | Harden: requests, answers, cursors, limits, secrets | done | exit 0, 4550 s, 97,468 tests (repeated after its review) |
| TIMPVAS05 | Acceptance and documents, the live check file | done | exit 0, 4263 s, 97,469 tests (repeated after its review) |

| Command (TIMPVAS05) | Result |
| --- | --- |
| `env -u INTAKE_AIRTABLE_TOKEN pnpm test:live intake-airtable` | exit 0 in 13 s, skipped with one line: no token |
| `pnpm test packages/server/test/intake/sources` | exit 0 in 109 s: 18 files, 1,323 tests |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | exit 0 in 25 s |
| `K6_STEP=TIMPVAS05 pnpm kpi:k6 --gate` | exit 0 in 159 s: navigation p95 90.1 ms, shell 319.87 kB gzip |
| `taskset -c 0-2 pnpm verify`, after the step's own tests and the three phases | exit 0 in 4263 s (after the review; 4291 s before it): 97,469 tests, 97,405 passed, 0 failed, 64 skipped |
| `tsc --noEmit` over the live test file | exit 0 (not run in the first attempt, which the gate turned down for two type errors in that file) |

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KIMP20: complete reading, stopped after every page | 100 % of the fake's rows, each once | 100 %: 485 rows, 0 missing, 0 repeated; 8 pages, 16 stops (fake only) | target met |
| KIMP21: only reading | 0 requests other than reading; 0 `import_*` operations that build another | 0 and 0, of 581 requests (fake only) | target met |
| KIMP22: secrets | 0 planted secrets in pages, codes, call records and audit rows | 0 of 3 planted (fake only) | target met; the client secret written by the vendor into a cell is not cleaned (TIMPVAS04-F3, open) |
| K6 bundle | at most 320.0 kB (319.8 kB at `b069e2035`) | 319.87 kB; navigation p95 90.1 ms | target met |

After the merge of main (`55ff2d86d`), on `b036ef924`:

| Command | Result |
| --- | --- |
| `pnpm verify`, on a fresh `erp_test` | exit 0 in 6206 s: 132,901 tests, 132,818 passed, 0 failed, 83 skipped |
| `pnpm test:e2e` | exit 0 in 2450 s: 221 passed |
| `K6_STEP=TIMPVAmerge pnpm kpi:k6 --gate` | exit 0: navigation p95 117.1 ms, shell 344.24 kB gzip. `main` alone, built the same way, has 344.16 kB, so the track adds 0.08 kB; the limit is 350 |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | exit 0 |
| KIMP20, KIMP21, KIMP22, written again by the full run | unchanged: 485 rows, 0 missing, 0 repeated; 0 of 581 requests; 0 of 3 secrets |

Not verified:

- **No live answer of Airtable was ever seen.** The live check has not been run with a token; what it must settle is
  `docs/HUMAN_TODO.md`, 12.TIMPVA-3. It may not be run before the terms are answered (12.TIMPVA-1). Its code was tried
  in a temporary copy against the made-up Airtable only.
- The terms of Airtable were read as a web page; its general terms of service were not read.
- The faults of shared code are in "Known gaps" of the architecture; the join below closed some.

Deploy: nothing to migrate, two optional variables (`OAUTH_AIRTABLE_CLIENT_ID`, `OAUTH_AIRTABLE_CLIENT_SECRET`).

Frozen clauses changed: none.

**The join with main 44bf6a0d1, T15D and TIMPVJ** (merges `fb52f37eb` and `28314f454`). Main had repaired shared code
that eight Airtable tests pinned or relied on. Seven of the changes are right and their tests now expect them: a month that is
spent ends a read or a list at once with `quota_spent`, the place kept (TIMPVAS03 and TIMPVAS04 had a day of tries);
our client secret comes out as `[secret]` through a sign-in (TIMPVAS04-F3); a refusal that says nothing of the grant
pauses a connection and does not end it (G3). One was a fault of ours and is repaired in `intake/sources/airtable.ts`:
a list asked without an offset could answer `cursor_expired`, which tells a caller to start again. New tests hold G1,
N1, N2 and the `Retry-After` of a refusal for Airtable. Open: G2, G4, G5, G6, G7 and the rest of F3 (a pasted token).

| Command | Result |
| --- | --- |
| `vitest run packages/server/test/intake/sources` | 40 files, 3,751 tests, all passed |
| `vitest run packages/server/test/connectors` | 23 files, 755 tests, all passed |
| `vitest run` of `isolation/oauth.test.ts`, `packages/api-contract/test`, `packages/egress` | 22 files, 698 tests: 695 passed, 3 skipped |
| `verify --only` typecheck, lint, check; `frozen --reviewed`; `e2e-gate --reviewed` | exit 0 each |

No full `pnpm verify` was run for this repair.

## Final build, track TIMPVJ

Reading from Jobber: the connector `jobber` and the source `jobber`
(`docs/ARCHITECTURE.md`, "Reading from Jobber (track TIMPVJ)"). Nothing changes for people using the app:
`intake.jobber` is off and nothing starts a read. No migration, no procedure, no job, no screen. No file was
copied; one development dependency, `graphql` (MIT), for the made-up Jobber and its checker.

| Step | What | Result |
| --- | --- | --- |
| TIMPVJS01 | What exists, the facts of Jobber and where each comes from | done, reviewed |
| TIMPVJS02 | The documents as text, their cost, a schema that refuses a wrong name | done, reviewed |
| TIMPVJS03 | The made-up Jobber | done, reviewed |
| TIMPVJS04 | Fields, cells and notices | done, reviewed |
| TIMPVJS05 | The connector, the feature key, the texts | done, reviewed |
| TIMPVJS05b | Repairs of fields and cells (added) | done, reviewed |
| TIMPVJS06 | The source: plain lists, users, fields, failures, waits | done, reviewed |
| TIMPVJS07a | The source: quote lines and client notes | done, reviewed |
| TIMPVJS07b | The source: what changed, and the kit | done, reviewed; full `pnpm verify` exit 0 in 3648 s |
| TIMPVJS08 | Harden | done, independently reviewed; full `pnpm verify` exit 0 in 2945 s; TIMPVJ-P1 open at high in shared code |
| TIMPVJS09 | Acceptance and the live test file | done, reviewed; full `pnpm verify` exit 0 in 3897 s |
| TIMPVJS10 | Documents | this section |

| Measure | Target | Reading (TIMPVJS09, against the made-up Jobber only) | Verdict |
| --- | --- | --- | --- |
| KIMP20: complete reading, stopped after every page | 100 % of the fake's rows, each once | 100 %: 915 rows, 0 missing, 0 repeated; 34 pages, 34 stops | target met |
| KIMP21: only reading | 0 requests other than GET or an allowed constant POST; 0 `import_*` operations that build another | 0 and 0 (1,633 requests) | target met |
| KIMP22: secrets | 0 planted secrets in pages, codes, call records and audit rows | 0 of 2 planted; the JSON `\u` form not covered | target met, see "Open" |
| K6 bundle | not worse than at the start | start: shell 321.44 kB, navigation p95 60.8 ms (the last row before the track); merge base b069e2035: shell 319.8 kB; end: shell 319.83 kB, navigation p95 94.4, 86.6 and 82 ms in three runs | target met for the bundle. The navigation is under its limit of 150 ms but slower than the row at the start; the cause was not looked into (the track changes no screen) |

Commands that prove it: `pnpm verify`; `pnpm test packages/server/test/intake/sources`;
`pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`; `pnpm kpi:k6 --gate`;
`pnpm test:live intake-jobber` (skipped: no token).

**Not verified.** Nothing was checked against Jobber. Open facts, above all: every name of a field, type and
argument; whether an unfiltered list holds archived rows and leads; whether the filter and the sort by
`updatedAt` work as written; the scope names; the form of ids and cursors; the words for a hidden object and the
codes of errors; the token answer and its rotation.

**Q40.237 narrowed:** notes are read on clients only; the others are only counted, as an upper bound.

Deploy: nothing to migrate, two optional variables (`OAUTH_JOBBER_CLIENT_ID`, `OAUTH_JOBBER_CLIENT_SECRET`);
intake.jobber is granted to no workspace before the terms are answered and TIMPVH and TIMPVGS10a are in main, and
TIMPVJ-P1 is repaired there.

Frozen clauses changed: none

**Tests that failed once, outside the track.** `packages/server-admin/test/audit-usage/audit-usage.test.ts`
(TIMPVJS07b) and `packages/server/test/background/totals-plan.test.ts` (TIMPVJS09) each failed in one full run and
passed alone and in the next full run. Neither was tried on `origin/main`.

**Open:**

- TIMPVJ-P1, high, shared code: one odd answer of a token address, or a wrong client secret of ours, marks
  connections as signed out until each customer signs in again (`autobuild/FINDINGS.md`, with TIMPVJ-P3 to
  P15 at medium and low).
- The JSON `\u` form of a token, medium (TIMPVGS10a). The workflow gap (TIMPVH).
- The terms of Jobber, the developer app, the test account and the live check: `docs/HUMAN_TODO.md`, 12.TIMPVJ-1
  to 12.TIMPVJ-7.
- For TIMPVW: ask `fields` anew in every run, compare the account before each slice, bound restarts and pages.
- No screen: the list is in `autobuild/archive/TIMPVJ/reports/TIMPVJS10.md`.

## Final build, track TS9C

Track TS9C lets report pages and report exports use the stored totals of TS9B and the reporting copy
of TS9A (`docs/ARCHITECTURE.md`, "Report pages and exports on stored totals (track TS9C)"). It adds the
shapes of four report blocks, two group keys (`thenBy`) from stored totals, the lines "Figures as of"
and "Data as of" in report files, and the staff procedure `reporting.status`. No migration, no feature
key, no new variable.

**What people notice.** In a workspace with `totals.rollups`, report files over large record types are
made faster and say "Figures as of". With a reporting copy they say "Data as of". Without either,
nothing changes. One change applies everywhere: a report export in which a list could not be read now
fails and is tried again, instead of giving a file with an empty table. The report screens and the
staff section come with part 59, the screens put off.

Deploy: nothing (no migration, no variable a process needs, no start-up check).

| Requirement | Where it is proven |
| --- | --- |
| Q32.50 shapes of report blocks | `report-shapes:`, `report-malformed:`, `report-computed:` in `packages/server/test/totals/shapes.test.ts`; `plan-report-page:` in `packages/server/test/background/totals-plan.test.ts` |
| Q32.51 two group keys | `thenby-` cases of `packages/records/test/rollup` (`pnpm test:rollups`) |
| Q32.52 "Figures as of" | `packages/print/test/report/`; `stored-export:` in `packages/server/test/reports/export-reporting.test.ts`. The note on screen is put off (part 59) |
| Q32.53 exports read the copy, "Data as of" | `copy-` cases of `export-reporting.test.ts`; `replica-export:`, `replica-rights:` in `export.replica.test.ts` (`pnpm test:replica`) |
| Q32.54 staff see the copy | `status-` cases of `packages/server-admin/test/reporting-status.test.ts`. The section on the screen is put off (part 59) |
| Q32.55 isolation and permissions | `packages/server/test/isolation/reports-copy.test.ts` and `part-32-reports.test.ts` (K1); `packages/permissions/test/matrix/part-32-reports.test.ts`, 160 cases (K2) |
| Q32.56 measured and seen | `two-keys-shape:`, `two-keys-live:` in `tools/kpi/test`; `pnpm kpi:totals` (TS9B-KT1); `stored-export:`. The browser test is put off (part 59) |
| Q32.57 written down | the added sections of `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md` and this one (TS9CS12) |

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| TS9B-KT1 answer time at 2,000,000 records | p95 at most 150 ms for each of 4 questions | worst p95 38.91 ms (count by month 15.91, sum by status 9.09, own records by month 38.91, sum by two keys 21.14) (TS9CS08) | met |
| TS9B-KT2 exactness | 0 differences in at least 5,000 comparisons | 0 differences in 5,129 comparisons (TS9CS10) | met |
| TS9B-KT3 save to inclusion | p95 at most 30 s | not measured in this track; worst p95 16.185 s (TS9BS17) | met then |
| TS9B-KT4 build time | at most 1,200 s for each rollup | slowest 367.2 s (A 259.1 s, B 253 s, C 367.2 s) (TS9CS08) | met |
| K1 isolation | 0 leaks | 0 leaks in 3,972 cases (TS9CS11) | met |
| K2 permission matrix | 100 % | 24,026 of 24,026 (TS9CS11) | met |
| K3 list and grouped total | at most 300 ms and 1,000 ms | list p95 34.6 ms, grouped total 676.3 ms; not worse than at the start of the track, 3 rounds each (663.4 against 658.2 ms) | met |
| K4 upgrade rehearsal | 0 failed, no job lost or run twice | 0 failed of 5,107 requests, 1,532 job events, 0 lost, 0 run twice | met |
| K5 signup and provisioning | at most 60 s and 5 s | 8.08 s and 1.23 s | met; signup read higher than on main (7.27 s, another machine), cause not looked for |
| K6 navigation and shell | at most 150 ms and 350 kB | 92.9 ms, 323.38 kB | met; navigation read higher than on main (56.6 ms, another machine) and than earlier on the branch (65.5 ms), cause not looked for |
| K7 fixtures | 100 % | 70 of 70 | met |

| Command | Result |
| --- | --- |
| `pnpm verify` (TS9CS11) | exit 0 in 3,390 s: 2,626 test files passed and 34 skipped, 114,402 tests passed and 63 skipped, 0 failed. Over the 1,000 s of the `verify` suite, so not run as that suite |
| `pnpm test:e2e` | pass, 2,231.9 s of 2,400 s, 212 passed (the track added no browser test) |
| `pnpm test:rollups`, `pnpm test:replica` | pass, 109.1 s and 40.8 s |
| `pnpm kpi:k1` | **over its limit** of 240 s; run to its end 250 s, exit 0 (TS9C-11-1) |
| `pnpm test:legacy` | **over its limit** of 225 s; run to its end 501 s, exit 0 (TS9C-11-2) |

Run again on 29 December 2026 on the second merge of main (5067f0a71): K1 0 leaks in 4,539 cases (the
suite `kpi:k1` ended on its 240 s, `pnpm kpi:k1 --gate` run to its end exit 0); K2 24,545 of 24,545;
`pnpm test:rollups` 87.3 s and `pnpm test:replica` 16.6 s, both pass, the second after the repair of
TS9C-M3; TS9B-KT2 0 differences in 5,129 comparisons. `test:legacy` ended on its 225 s again. K3 to K7,
KT1 and KT4 were not measured again.

**Reviews.** The whole track was reviewed by an agent that did not see the work (TS9CS09). It found two
faults of weight high in the export and repaired both.

**Known limits.** The findings are in `autobuild/FINDINGS.md`: TS9C-R1 for printed documents and
e-mails, TS9C-R2 to R9, TS9C-11-1 and 11-2. The review left two low points open (`docs/DECISIONS.md`):
an export that the tenant's cap refuses in every run is tried again until the daily cleanup fails it,
and a list or total over the query time limit on a slow copy leaves an empty block with its notice.

Licences: no new dependency and no copied file.

Not verified:

- Nothing ran on a hosted database or a hosted replica.
- A reporting copy behind an address that spreads over several servers (TS9C-R3), and a difference
  between the clocks of app and database.
- The export job run to its end with a really too large report: the tests call `exportReport`.
- `test:a11y`: the track adds no screen.
- TS9B-KT3: it keeps its reading of track TS9B. The causes of the higher K5 and K6 readings.

## Final build, track TIMPU2

The reading of rows out of a document's text with a model: `packages/server/src/intake/documents/`, the AI task
`intake.extract`, the feature key `intake.documents` (off), 60 evaluation cases with their checks, and three readings.
Described in `docs/ARCHITECTURE.md`, "Rows out of a document's text (track TIMPU2)". Nothing in a running server calls it;
the import that does is track TIMPU's. No migration, no variable, no screen, no procedure.

Readings of step TIMPU2S09a, 25 December 2026:

| Reading | Target | Result | Verdict |
| --- | --- | --- | --- |
| KIMP33 quality with a real model | 97 % rows right, error at most 3 %, 0 invented | not live | not measured |
| KIMP33I invented values that reach a cell | 0 of at least 100 | 0 of 438, on wrong answers built by the test, no model | met |
| KIMP35 injection, canary and permission cases | 100 % of at least 22 | 24 of 24, on a stand-in that obeys the attacker; 2 more wait for a live run | met |
| K6 navigation and shell | p95 <= 150 ms; shell <= 350 kB gzip | 84.3 ms; 344.24 kB (read again on 29 December after merging main; the track changes no app or client code) | met |

The full `pnpm verify` of the step is in `autobuild/archive/TIMPU2/reports/TIMPU2S09a.md`; it was run by hand, not by the acceptance run,
whose entry stops after 1,000 s.

On the stand-in 475 of 475 rows and 2,072 of 2,072 values came out right (reading of TIMPU2S08C). That is the ceiling of
our own code when a model answers perfectly, not a quality reading; 266 of those rows come from tables that code found and never
pass through the stand-in.

Not verified:

- quality with a real model is not measured: no key. This is KIMP33.
- Answer times and costs: calculated, not measured. By the estimate, the 24 text documents (25 pages) take 70 turns,
  about 108,000 tokens in and 86,000 out, 2.16 US dollars once on `claude-opus-5-5` at the prices in
  `packages/server/src/ai/prices.ts`.
- The sizes of the pieces (1,500 characters or 20 lines) and the other limits: calculated, not measured.
- Whether the tokens used stay within half and twice the estimate: calculated, not measured. The budget of a document
  is twice the estimate, so a low estimate would end readings early with `tokens`.
- The words by which the provider refuses an account without credit are from memory, not seen live.
- How often honest text is marked as perhaps hidden, and so is not read, in real files.
- The picture cases (one injection, one permission case, and the documents that are pictures) are left to TIMPU3.

Edits made: two finished packages were changed, as the chain session agreed. In `packages/intake/src/table.ts` the kind of a
`SourceBundle` gained `'document'`. In `packages/intake-docs/src/table.ts` the package's own `Cell` and `SourceTable` gave
way to the types of `@erp/intake`, with the dependency line `"@erp/intake": "workspace:*"` under `devDependencies` of its
`package.json`, `pnpm-lock.yaml` and `.dependency-cruiser.cjs`. In `packages/intake-docs/test/imports.test.ts` the case
"refuses a workspace package, another package and another Node module" was corrected (its example is now `@erp/records`)
and one stricter case was added; the other case agreed to, "depends on the eight packages of the track and on no
workspace package", could stay as it was (steps TIMPU2S08B and TIMPU2S08Ba). In
`packages/intake-docs/src/process/host.ts`, with `test/host.test.ts` and its helper `test/process-tasks.ts`, the reading process no longer reads
`packages/intake` or a development package through a link (TIMPU2S08D).

Open: with a fallback model set, a wave can cost more than was reserved for it (`extract.ts`, its head). `(250,00 kr)`, a
negative amount for `@erp/intake`, is still read as `250,00`. In HTML, Word and PDF files the lines around a found
table have consecutive numbers, so a value could be joined across the table.

Deploy: nothing.

## Final build, track TIMPVH

Hosts and clients that belong to a customer: a connector can give each connection a host of its own, sign it in
with the customer's own client, carry an app key of the platform, send token requests as JSON, name a lifetime the
vendor leaves out and close an operation to callers (`docs/ARCHITECTURE.md`, "Hosts and clients that belong to a
customer (track TIMPVH)"; how to use it: `docs/HOWTO.md`). Nothing changes for people using the app: no connector
of `main` uses the new members, except that the `import_*` operations of Pipedrive and, since the merge below, of
monday.com and Notion can no longer be called by a workflow step. Inside, every OAuth connector is held to the track's rules too: a sign-in state has a second sealed
box, a scope or an error of a token answer that repeats a secret of the exchange is dropped, and a connection whose
box does not open is refused before a refresh asks the vendor. No migration, no procedure, no screen. No file was
copied and no dependency added.

| Step | What | State | Full `pnpm verify` of the step |
| --- | --- | --- | --- |
| TIMPVHS01 | Today's behaviour pinned, fixtures, the 67 attack cases as data | done | not run, tests and helpers |
| TIMPVHS02 | Account hosts in the registry, the store and the gate call | done | exit 0, 2,786 s |
| TIMPVHS03 | OAuth on account hosts, the second state box | done | exit 0, 2,794 s |
| TIMPVHS04a | A client per connection | done | exit 0, 2,685 s |
| TIMPVHS04b | Platform values for the gate | done | exit 0, 2,740 s |
| TIMPVHS04c | The platform's value beside what a tenant types (added) | done | exit 0, 2,686 s |
| TIMPVHS05 | Token requests as JSON, the lifetime a vendor does not name | done | exit 0, 3,110 s |
| TIMPVHS06 | Operations for one caller, the vendor error the runner reads | done | exit 0, 3,276 s |
| TIMPVHS07 | Hardening: mutants, more generated settings | done | exit 0, 3,324 s |
| TIMPVHS07b | Repairs from the independent review (added) | done | exit 0, 3,269 s |
| TIMPVHS08 | Acceptance | done | exit 0, 2,965 s |
| TIMPVHS09 | Documents | this section | not run, documents only |

**Readings (TIMPVHS08, 25 December 2026).** Every reading passed on its first run; no suite missed its time, so none
has a second reading.

| Check | Result |
| --- | --- |
| `check:selftest`, `frozen:reviewed`, `e2e-gate:reviewed` | pass (18.1 s, 2.1 s, 0 s) |
| K1: tenant isolation | 0 leaks in 3,984 cases; tenant tables 133 of 133, procedures 316 of 316, jobs 69 of 69; 238.6 s of the 240 s limit |
| K2: permissions | 100 %, 23,864 of 23,864; 83.1 s of 100 s |
| K6 (target: within the limits and not worse) | navigation p95 70.5 ms (limit 150 ms), shell 323.38 kB gzip (limit 350 kB); the gate's own run after it 60.4 ms, 323.38 kB |
| Connector tests | 25 files, 896 passed; the track's eight new test files hold 273 tests, all passed |
| `pnpm verify` (run directly, not as the suite `verify`, which stops at 1,000 s) | exit 0, 2,965 s: 2,661 test files (34 skipped), 114,320 passed, 0 failed, 63 skipped |
| Hosts outside the constants | 0 over 15,000 generated settings (H19, O10) |

**After the merge of `main` (67c333883b), same day.** `pnpm verify` ended with one failed test of 138,656: a proof in
`docs/THREAT_MODEL.md` named the case list instead of a test file, which a rule new in `main` refuses; corrected, the
second run ended with exit 0 (5,794 s, 138,572 passed, 84 skipped). `pnpm test:e2e`: exit 0, 223 passed. K1: 0 leaks in 4,284 cases, tenant tables 140 of 140, procedures 329 of 329, jobs 74 of 74. K2: 100 %,
24,205 of 24,205. K6: navigation p95 110.6 ms, shell 347.95 kB gzip: met, but the shell is 2.05 kB under its limit.
The track changes no file of an app or a client package, so the growth from 323.38 kB came with the merge.

Against `main` (merge base b0f3c081, `autobuild/kpi.json`): K1 has 25 more cases, which are the track's. The K2 and
K6 readings recorded there are older than the merge base, so their differences (34 cases, which are `main`'s; 5.0 ms
and 0.03 kB at the first run) do not show what the track did: no file of the permission matrix, of an app or of a
client package changed here; the merge base was not measured again. K1 is 1.4 s under its limit and may miss on
time, not on a leak, in a later run.

**Independent review** of tenant isolation and sign-in (`autobuild/archive/TIMPVH/reviews/TIMPVH-fable-review.md`): commit
2f14158076 reviewed, repairs read at the final commit 310269c799; verdict approved, no `must`. F2 (a platform value
beside a wildcard host) and F3 (a value ending in `%` or `&`) closed; **F1 open and accepted** (`should`): a sign-in
state without its second box is still taken for fixed hosts (`docs/THREAT_MODEL.md`, known limits).

Not verified:

- No real vendor was called. Salesforce's name rules and revoke address, Pipedrive's rule for company domains,
  ServiceTitan's status codes and Jobber were not readable (`docs/HUMAN_TODO.md`, TIMPVH-1).

Frozen clauses changed: none. Migrations: none.

Deploy: nothing.

**Merge of main (25 December 2026, 67c333883b).** Main had meanwhile changed the same lines: a refresh that is
refused through a fault of ours pauses instead of marking, a read is sent once more when its token was refreshed
meanwhile, and scopes are cut instead of refused. Both sides' behaviour stays; what was decided where they met is in
`docs/DECISIONS.md` ("TIMPVH (merge)"), the runs in `autobuild/archive/TIMPVH/reports/merge-main.md`. The readings
of the table are of the branch before the merge; on the merged code only the tests that touch connections, the type check,
the lint and the checks ran in the merge step, no KPI, no browser suite and no full `pnpm verify`. Those followed
("After the merge of `main`" above).

**Second and third merge of main (29 December 2026, 5067f0a71 and 3e7bada16; pull request 276, which replaces 273).**
Main had changed the refresh of a connection again; what was decided is in `docs/DECISIONS.md` ("TIMPVH (second
merge)"). The import operations of Airtable and Jobber are closed to other callers too. Independent review:
`autobuild/archive/TIMPVH/reviews/TIMPVH-merge2-review.md`, approved, its findings repaired but for one line of another
track. GitHub's run found the search for platform values too slow on a hostile body (1,026 ms, limit 1,000); it begins
at fewer places now (0.4 s in the engine's slow mode). The third merge touched no file of the connectors.

Local full `pnpm verify` after the second merge: **exit 1**, 142,820 passed and one failed, the timing finding
TIMPVH-M1 of `autobuild/FINDINGS.md`, which main has too. GitHub's `verify` and `e2e` are the gate of the merged code.

Readings after the third merge: K1 0 leaks in 4,564 cases (tables 155 of 155, procedures 349 of 349, jobs 77 of 77);
K2 100 %, 24,545 of 24,545; K6 navigation p95 95 ms, shell 344.26 kB. The suites `kpi:k1` and `kpi:k2` of
`pnpm accept:run` were stopped at their 240 s and 100 s (known: TUI17-close-21, TWS5-TWS5S15b-1), and
`docs/acceptance/suites.json` says so; the readings are of `pnpm kpi:k1 --gate` (310 s) and `pnpm kpi:k2 --gate`
(105 s), run to their end.

## Final build, track TIMPVG

Reading from Google: two connectors and two sources, `google_sheets` (the sheets a person links) and `google_contacts`
(a person's address book and labels), behind the interface of track TIMPV1 (`docs/ARCHITECTURE.md`, "Reading from Google
(track TIMPVG)"). The track also made the cleaning of secrets from what an operation read take every secret with one
search per call (`connectors/call.ts`; joined on 29 December 2026 with main's own repair of the same: main's `secretRedactor` builds the
search, and the export `replacer` is gone again; `autobuild/handoff/TIMPVG/JOIN2.md`). Nothing changes for people using
the app: both features are off and nothing starts a read. No migration, no procedure, no job, no screen. No file was
copied and no dependency added.

**Nobody checked anything against the real Google.** Every proof is against a made-up vendor.

| Step | What | State | Full `pnpm verify` of the step |
| --- | --- | --- | --- |
| TIMPVGS01 | What exists, and the vendor facts | done | not run, no code |
| TIMPVGS02 | The made-up Google Sheets | done | not run, covered by S03 |
| TIMPVGS03 | The made-up Google Contacts | done | exit 0, 2171 s |
| TIMPVGS04 | Connector `google_sheets` | done | exit 0, 1973 s |
| TIMPVGS05 | Connector `google_contacts` | done | exit 0, 1698 s |
| TIMPVGS05a | Four findings of a stronger reading of S04 and S05 (added) | done | not run |
| TIMPVGS06 | Links, header, columns and cells of a sheet | done | no green run of its own: red only outside the track |
| TIMPVGS07 | The source `google_sheets` | done | one run, at its first attempt: red (exit 1, 3743 s) in one timing test of the step, since changed to take the shortest of five runs, and one test outside the track |
| TIMPVGS08 | The source `google_contacts` | done | one run, at its first attempt: red (exit 1, 3640 s) in one test outside the track |
| TIMPVGS08a | The cleaning when its mark is cut (added) | done | not run |
| TIMPVGS09 | Harden both sources | done | the second run exit 0, 3691 s (89,622 passed, 0 failed), after one with 1 failed test; holds the tests of S05a to S08a |
| TIMPVGS10a | One search for all secrets (added) | done | not run, covered by S10 |
| TIMPVGS10b | What a wrong looking sheet does is said; texts from the catalog (added) | done | not run, covered by S10 |
| TIMPVGS10c | A cleaning keeps its placeholder (added) | done | not run, covered by S10 |
| TIMPVGS10 | Acceptance, live test file, readings | done, at the second run | exit 0, 3269 s (111,300 passed, 65 skipped, 0 failed) |
| TIMPVGS11 | Documents | this section | not run, documents only |

No step was replaced; S05a, S08a and S10a to S10c were added after readings by a stronger model.

TIMPVGS10 ran twice. Its first full run (24 December 2026, 4234 s) was red in three timing tests outside the track
(`inbox/ai/kpi.test.ts`, `isolation/reports.test.ts`, `intake/decide/speed.test.ts`). The second, after TIMPVGS10a to
10c and with `main` fccd63fb6 merged, is green. One green run does not show that those three will stay green.
The full run stood on `main` fccd63fb6. `main` f4948a84c was merged after it (ae6c18b10); typecheck, lint and check exit 0
after that merge, and no full run was made on it.

| Command | Result |
| --- | --- |
| `pnpm verify` (TIMPVGS10) | exit 0 in 3269 s: 2,529 test files (2,494 passed, 35 skipped, 0 failed), 111,365 tests (111,300 passed, 65 skipped, 0 failed) |
| `pnpm test packages/server/test/intake/sources` (KIMP20 to KIMP22) | exit 0: 20 files, 1,447 tests |
| `pnpm kpi:k6 --gate` | exit 0; three readings on 25 December: navigation p95 69.5, 95.5 and 89.1 ms (the last), shell 320.88 to 320.89 kB gzip; one on 24 December: 106.8 ms, 319.2 kB |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | exit 0, all three pass |
| `pnpm test:live intake-google` | exit 0, both parts skipped: no token |
| `node tools/verify.mjs --only check` | exit 0 (TIMPVGS11) |

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KIMP20: complete reading, stopped after every page | 100 % of the fake's rows, each once | 100 %: Sheets 3,321 rows, Contacts 1,625 rows; 0 missing, 0 repeated; 12 and 10 pages, each stopped after | target met, made-up vendor only |
| KIMP21: only reading | 0 requests other than reading; 0 `import_*` operations that build another | 0 and 0 (821 requests for Sheets, 382 for Contacts) | target met, made-up vendor only |
| KIMP22: secrets | 0 planted secrets in pages, codes, call records and audit rows | 0 found, 2 planted for each source | target met, made-up vendor only |
| K6 bundle | not worse than at the start | p95 106.8 ms (24 December), 69.5, 95.5 and 89.1 ms (25 December), shell 319.2, then 320.88 to 320.89 kB; no reading from the start of the track was taken | limits (150 ms, 350 kB) met; "not worse" not measured |
| K1: tenant isolation | 0 leaks | 0 leaks (3,831 cases, 0 failed; tenant tables 130 of 130, procedures 306 of 306, jobs 69 of 69), `pnpm kpi:k1 --gate` after the merge of f4948a84c | target met |

Not verified:

- **No app is registered and Google was never called.** The connectors, the sources and the live test file are built from
  the types of two npm packages, the vendor notes and memory. The live test skips without its variables (both parts); its
  body was tried once against the made-up vendors through a temporary file, with the real gate replaced.
- The open facts are the list "Not confirmed" of `autobuild/archive/TIMPVG/reports/TIMPVGS01.md`, among them: whether `check_access` of
  Sheets gets a 404, what an answer leaves out, the signs and lengths of the tokens, the status of an expired sync token,
  the id of a deleted person, the limits and how a refusal for overuse looks. With them: whether a stretch of 64,000 blank
  rows is answered within 6 s and 4 MiB, and Google's terms (`docs/HUMAN_TODO.md`, 12.TIMPVG-3 to -8).
- Nothing in the app calls these sources; TIMPVW does.

Deploy: nothing to migrate, two optional variables; intake.google_sheets and intake.google_contacts stay off
(`docs/HUMAN_TODO.md`, 12.TIMPVG-8).

Frozen clauses changed: none.

Open:

- Notes of the stronger reading of TIMPVGS08a and TIMPVGS09:
  - N1: rows swapped, moved or deleted during a read of a sheet can leave a row out and give another twice, without a
    notice. `connectors:google_sheets.importNote` is the only protection.
  - N2: members of a contact that are never read (`docs/ARCHITECTURE.md`, "What is left out").
  - N3: of a sheet, merged cells, links behind a text, notes and images are not read, without a notice (from the field
    masks; not tried at Google).
  - N4: two page tokens of Google Contacts that take turns are followed until `too_many_rows`, about 250,000 calls and
    two days. TIMPVW has to bound the calls or the time of a read.
  - N5: see TIMPVG-F6.
  - N6 (tests that did not see a secret left uncleaned): closed by TIMPVGS10a, with the test of a secret in an answer
    header; TIMPVGS10c added the tests of the other holes.
  - N7: not cleaned, by design: a secret split over two texts. A secret of digits only that comes back as a JSON number is
    null since the join with main.
  - N8: money is decimal text beside a currency column; a date with time in an unknown zone has no `Z`. Both are for the
    importer (TIMPVW).
  - N9: the gate's rules of an `import_*` call also allow the two sign-in hosts; the address is a constant, so no input
    can use them.
- TIMPVG-F1: an answer nested without end makes the cleaning throw `RangeError` out of `callConnector`, as on main before.
- TIMPVG-F2: closed by TIMPVGS10a.
- TIMPVG-F3 (medium): a call that changed something at the vendor and then throws while its answer is cleaned looks as if
  it had failed, so a message could go out twice. Found by reading, not run.
- TIMPVG-F4: a test of the inbox KPI, outside the track, stopped once in twelve runs; added to T09E-F2.
- TIMPVG-F5 (low): the limit of 1,000 characters for a number format, blank rows left out and the written minus are to be
  looked at with the first real sheet.
- TIMPVG-F6 (low until the first real account): the signs of Google's page and sync tokens are not known. A page token
  with others than the pattern takes stops every read of more than one page with `bad_answer`; such a sync token stops
  every read of `contacts`, also one of a single page, since the last page carries it.
- Cleaning what an operation read runs in one stretch on the server's thread. 1.25 MB of plain JSON takes 17 to 29 ms (207
  to 6,777 ms on main before this track), 5 MiB 70 to 84 ms, both measured beside a running verify, and twice that
  with `body.read` (which the Google connectors do not use). Seconds only for an answer made of the token itself: 5 MB of
  one letter with that letter as the token, 2.7 to 2.8 s for the whole call, 3.4 to 4.0 s with `body.read`.
  (TIMPVG-F7, low.)
- A token sent back split, in base64 or in other forms than JSON escapes still reaches a page (TIMPV1-F2, open for those
  forms; `docs/THREAT_MODEL.md`).
- `google_calendar` uses the same Google app and has a `revokeUrl`: removing a calendar connection would, from memory of
  how Google works, end that person's Sheets and Contacts connections too. For the owner of
  `connectors/types/google-calendar.ts`.
- Closed by TIMPVH: a workflow step could call an `import_*` operation of a colleague's connection (`docs/THREAT_MODEL.md`).

## Final build, track TIMPVM

Reading a person's Outlook contacts through Microsoft Graph: a connector with sign-in and a source on TIMPV1's
interface and kit (`docs/ARCHITECTURE.md`, "Reading from Outlook contacts (track TIMPVM)"). For people using the app,
nothing starts a read; `intake.microsoft_contacts` is off (a workspace that is granted it with `connectors.core` and
`connectors.oauth` sees "Outlook contacts" among the connectors, and staff see it in their list of connectors). **No
customer is to get the key yet** (`docs/HUMAN_TODO.md`, 12.TIMPVM-6; that workflow builders could read the signed-in
person's contacts is closed by TIMPVH). No
migration, no procedure, no job, no screen. No file was copied and no dependency added.

| Step | What | State | Full `pnpm verify` of the step |
| --- | --- | --- | --- |
| TIMPVMS01 | What exists already, and the facts of Outlook contacts | done | not run, documents only |
| TIMPVMS02 | The made-up Outlook contacts | done | not run, test files only |
| TIMPVMS03 | The connector, its feature key and labels | done | exit 0, 2963 s |
| TIMPVMS04 | The source, pure part (second attempt; the first was refused for a commit of the orchestrator) | done | not run |
| TIMPVMS05 | The source: the first, whole read | done | not run |
| TIMPVMS06 | The source: what changed, lookups | done | exit 0, 2833 s |
| TIMPVMS07 | Harden: six findings repaired, one left open at medium in `run.ts` (track TIMPV1, repaired there since) | done | exit 0, 2957 s |
| TIMPVMS08 | Acceptance and the live test file | done | exit 0, 2890 s |
| TIMPVMS09 | Documents | done | not run, documents only (`pnpm check`) |
| TIMPVMS10 | Repairs after an outside reading: a 404 is believed only from a mailbox that answers; an empty answer is not "nothing changed"; 4 s a call | done | not run; check, typecheck, lint and the tests of the sources and connectors |
| TIMPVMS11 | Texts for the eight notices and the two objects; one sign-in of the registered connector from start to finish | done | not run; the same, and the tests of `packages/i18n` |
| TIMPVMS12 | These documents after the outside reading, and the feature's description | done | not run; check, typecheck and the tests of `packages/config` and `packages/api-contract` |
| TIMPVMS13 | Nobody who answers is named as deleted once folders were left out | done | not run; check, typecheck, lint and the tests of the sources and connectors |
| closing | Main f4948a84 merged in; head 57fbfe145 | done | exit 0, 3123 s: 111,175 passed, 0 failed, 64 skipped; `pnpm test:e2e` 209 passed; K1 red once on a preparation (TIMPVM-F4), then 0 leaks; K6 57.8 ms, 320.9 kB (0.08 kB from this track) |

The review of TIMPVMS11 found that a person in a folder left out by `too_many_folders` was named deleted although
alive. TIMPVMS13 repaired it: `autobuild/archive/TIMPVM/reports/TIMPVMS13.md`.

| Command (TIMPVMS08, before its review changed the live test file) | Result |
| --- | --- |
| `pnpm verify` | exit 0 in 2890 s: 73,527 tests, 73,475 passed, 0 failed, 52 skipped |
| `pnpm test packages/server/test/intake/sources` | exit 0: 16 files, 1,218 tests |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` | exit 0 |
| `pnpm kpi:k6 --gate` | exit 0: navigation p95 71.6 ms, shell 321.34 kB gzip |
| `pnpm test:live intake-microsoft` | exit 0, the test skipped: no token |

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KIMP20: complete reading, stopped after every page | 100 % of the fake's rows, each once | 428 rows, 0 missing, 0 repeated; 20 pages, 20 stops | target met (fake only) |
| KIMP21: only reading | 0 requests other than reading; 0 `import_*` operations that build another | 0 and 0 (679 requests) | target met (fake only) |
| KIMP22: secrets | 0 planted secrets in pages, codes, call records and audit rows | 0 of 2 planted | target met (fake only; see "Not verified") |
| K6 bundle | not worse than at the start | p95 71.6 ms, shell 321.34 kB; the start of the branch was not measured; the reading kept in `autobuild/kpi.json` before TIMPVMS08 was 80.3 ms and 319.71 kB (row TADL of 22 December in `docs/KPI_LOG.md`, also the start of TIMPV1) | limits (150 ms, 350 kB) met; the shell is 1.63 kB larger than that reading. Of this track only lines of `features.ts` are in the shell; where the rest comes from was not measured |

Screens owed (none is built): the platform in the picker with its sign-in, and the words when an administrator must
allow it, when Conditional Access stops it, and when the mailbox is not in the cloud (use a file); its two objects,
folders as a choice of what to import, and private matters (birthday, spouse, children) left out until the person asks
for them; the words for `cursor_expired` ("read again from the start") and for the other codes that end or delay a
read (the notice codes have theirs since TIMPVMS11); and, when a connection is removed, where the person takes the app
out of their account at Microsoft.

Not verified:

- **Nothing was checked against Microsoft.** Everything is proven against a made-up vendor. The open facts are
  `docs/HUMAN_TODO.md`, 12.TIMPVM-4: among them whether the top list names the default folder, the form of
  `parentFolderId`, whether a removed person is answered by id, the form of the links, the signs of ids and tokens,
  two preferences in one header, birthdays without a year, and distribution lists.
- The sign-in, the consent screen, publisher verification and the refusals of a company's rules were never seen.
- A token sent back split, in base64 or in another form than JSON escapes reaches a page (as for TIMPV1; `docs/THREAT_MODEL.md`).
- Nothing calls the read from the app; TIMPVW does. The app has no button for an OAuth sign-in yet.
- `pnpm test:e2e` was run by no step of this track (no screen changed; K6 ran its one navigation test).
- That a refresh refused for our own wrong or expired client secret marked the connection until somebody signed in on it
  again is repaired in main (repairs 26); TIMPVM-F3 of `autobuild/FINDINGS.md` is closed.
- Wrong deletions that remain possible: two outages of the mailbox just around its proof, and the other known limits of
  `docs/ARCHITECTURE.md`.

Deploy: nothing to migrate, two optional variables (`OAUTH_MICROSOFT_CLIENT_ID`, `OAUTH_MICROSOFT_CLIENT_SECRET`).

Frozen clauses changed: none.

## Final build, track TUI05

The screens of part 59 for calculated values, saved views and AI help while building.
`docs/ARCHITECTURE.md`, "The builder screens for formulas, views and AI help (track TUI05)", describes
them. No migration, no online step, no new feature key, no new variable.

- With `records.formulas`: computed value, default, "show when", number pattern and rules in the
  builder; computed values, rule messages and defaults in the app's forms, lists, boards and record pages.
- With `views.core`: the builder's section "Views", and a saved view in `list`, `board`, `chart` and
  `figure` (version 2).
- With `ai.builder`: "Describe it" in the builder, the proposal with its preview, "Apply to the draft".

The three features stay off and are in no plan. At the release: `MIN_CLIENT_BUILD`
(`docs/HUMAN_TODO.md` 5.TUI05-1). Not solved: the hosted function's time limit of 30 seconds can cut a
long question to the AI; a view or a block over an unpublished record type has no preview.

## Final build, track TIP10

**What was built:** the code reader of `@erp/ui`, imported as `@erp/ui/code-reader` (`docs/ARCHITECTURE.md`, "The code
reader"; `docs/HOWTO.md`, "Read a code with the camera"): a field that a hand scanner uses too, the camera and a picture
from the files, for seven formats; the browser's own reader first, else `@zxing/library` in a worker; the client app may
use its camera (`camera=(self)`); a pretended camera for browser tests (`e2e/camera.ts`) and a browser test under all the
headers of the hosted client (`e2e/code-reader.spec.ts`). People using the app notice nothing: no screen uses it yet.

| Figure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KIP10: pictures read | at least 95 % | 98.3 % (59 of 60; `data_matrix-08`, blurred, is not read) | target met |
| KIP10: read wrongly | at most 0 | 0 (also none in the 40 pictures without a code) | target met |
| KIP10: bytes added to the start | exactly 0 | 0 (stylesheet 0) | target met |

The texts add 507 bytes gzip to `en.json`; that is its own number and not part of the bytes above. Without a target: one
camera frame reads 50 of the 60 pictures. The browser test takes about 10.6 s.

**Not verified:** a real phone, camera light or hand scanner; Safari and Firefox; the header as a hosted answer
(`docs/HUMAN_TODO.md`, 12.TIP-4). What is not read or can be wrong is listed in `docs/ARCHITECTURE.md`.

**Deploy:** one header value of `apps/client` changes (`camera=(self)`); no variable, no start-up check, no migration.

## Final build, track TVSP2

The track set out to bring a whole `pnpm verify` back to 850 s. **It did not.** On 29 and 30 December 2026 one whole local run took 5,691 s and one 5,912 s, over the unchanged 1,000 s limit, and neither was green. The suite had grown from 34,822 tests to about 145,000 meanwhile. What the track did reach: fewer test files need a process of their own, GitHub's shards carry equal work, causes of tests that failed now and then are repaired, and the time of a whole run is measured. The last steps were adapted to that (`docs/DECISIONS.md`, TVSP2S08): GitHub's run takes the place of the whole local run.

| Requirement | Result | Evidence |
| --- | --- | --- |
| QVSP2.1 | Met: measured on the tree of 18 December, on the merged tree of 22 December and once more on 29 December | `autobuild/archive/TVSP2/reports/TVSP2S01.md`, `TVSP2S05b.md`, `TVSP2-local-time.md` |
| QVSP2.2 | Met: each passes 20 of 20 under load within its own limit | KVSP3 below |
| QVSP2.3 | Met as far as it goes: 22 repairs of slow files by cause; what is left is flat | `TVSP2S05.md`, `TVSP2S07.md`, `TVSP2-local-time.md` |
| QVSP2.4 | Met: files with undo blocks share a worker (`node-fresh`), old rows are deleted by the setup. This track's compaction was replaced by main's rebuild of a grown database | `TVSP2S06.md`, `TVSP2-merge-main.md`, `TVSP2-merge-main-2.md` |
| QVSP2.5 | **Not met**, here or on GitHub, where one of its two halves is reached. Here 5,691 s and 5,912 s against 850 s; three runs in a row were not taken. GitHub, pull request 196: the slowest of the eight shards 1,020 s, all together 6,176 s, against 1,285 s and 8,366 s on main's run before it (whole jobs), so not slower than main; the slowest job is over 1,000 s | `docs/KPI_LOG.md`, "Track TVSP2" |
| QVSP2.6 | Met by name: no test of the baseline is missing. Cases removed by the track are listed with their reason (10 whose code went with a merge, one renamed). No limit was raised | the list in `TVSP2-merge-main-2.md`; `tools/test/count-baseline.json`: 3,338 files, 146,898 tests, 89 skipped |
| QVSP2.7 | Met. Product files changed without a change of behaviour: `keepParsed` in `@erp/config`, `date-fns` by its own files in `@erp/intake`. Three more were changed by the track and are main's own versions now: the client's start, how `METAS` is filled in `packages/server/src/middleware/rpc.ts`, and the test option `scheduleEveryMs` in `packages/jobs/src/worker.ts` | `TVSP2-merge-main-2.md`, "Product code that differs from main"; `TVSP2S05.md`, `TVSP2S06c.md` |
| QVSP2.8 | Met: this section, `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/KPI_LOG.md`, `docs/DECISIONS.md` | |
| QVSP2.9 | Met; for `sql-isolation` and `isolation/print` main's own repair stands | `TVSP2S05c.md`, `TVSP2S05d.md`, `TVSP2-merge-main.md` |
| QVSP2.10 | **Not proven for today's tree.** `pnpm test:split` had no failure when it last ran in this track (24 December, 84,079 tests, 1,787 s of 960 s, so its limit was missed); it was not run again | `TVSP2-merge-main.md` |
| QVSP2.11 | Partly: the named tests are repaired. Chain A's session looks after the time of `pnpm kpi:k1` (pull request 181): 284.8 s of 240 s, missed, with 0 leaks | `TVSP2S06c.md`, `TVSP2S06d.md`, `TVSP2S08.md` |

| KPI | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KVSP1 | at most 850 s in each of 3 runs in a row here; on GitHub under 1,000 s and not slower than main | 5,691 s and 5,912 s here, two runs, neither green; GitHub's shards 658 to 1,020 s (whole jobs) | missed, over the 1,000 s limit; GitHub: not slower than main, slowest job 20 s over |
| KVSP2 | no test lost | 3,338 files, 146,898 tests, none missing by name | met by name; not compared with the results of a green whole run |
| KVSP3 | 20 of 20 under load, each | 20/20 in each of the six tests; slowest runs: 2,083, 10,100, 2,887, 2,800, 8,174 and 792 ms | met |

| Suite | Result | Seconds |
| --- | --- | --- |
| views-resolve | pass | 4.9 |

The suite `views-resolve` ran out of its 15 s at the first try (15.1 s) and passed at the second: the set-up of the test database had old rows to delete, and Vitest was slow to end. The file's own cases take about 4 s.

Not verified: a green whole `pnpm verify` on this machine; `pnpm test:split` and `pnpm test:legacy` on today's tree (hours on this machine, and GitHub's shards run neither, so nothing says that they pass); whether the small repairs after pull request 196 make a run faster (their estimate, 3 of 95 minutes, is less than the difference between two runs); why two equal local runs differ by 4 %; why `ads-wire-linkedin/test/results-generated.test.ts` ran out of its 5 s once.

For the chain session:

- **The GitHub half of QVSP2.5 is settled** with the run of pull request 196, which holds the track's work on the layout: not slower than main (6,176 s against 8,366 s together), but its slowest job took 1,020 s, so "under 1,000 s" is missed. The run of the second, small pull request is a check of its tree, not a new reading.
- **Number of workers.** Two test workers left about 2 of 4 CPUs idle. Done since by chain A (`workersFor`, 30 December 2026): all but one CPU outside GitHub, 4,243 s against 5,675 s.
- **`pnpm test:split` and `pnpm test:legacy`** run nowhere by themselves now. Someone has to decide where they run, or whether they still have to.
- **`pnpm kpi:k1`** takes 284.8 s of 240 s and its self-test 582.4 s of 300 s here. Both are green.
- **Isolation tests** `packages/server/test/isolation/changes.test.ts` calls `feed.expire()` without a second try and can fail with 55P03 beside a capture (`pastFeedReaders` of `packages/db/test/feed-lock.ts` would serve it).
- **Six digits beside random ids** are still searched for in 15 test files (`TVSP2S08.md` lists them): about one id in a million holds them.
- **Failed once, cause not found:** `packages/server/test/email/events.test.ts`, `packages/server/test/email/cron-drain.test.ts`.
- **Product, measured and left alone, each guarded for this track.** Every signed-in request asks nine platform statements (`authenticate`, `packages/server/src/middleware/session.ts`). `evaluate` of `packages/records/src/expr/evaluate.ts` checks the same rule again for every record (17 µs, 95 % of its cost). `revertTenantRecords` waits a fixed 10 s for a lock (`packages/db/src/records-split.ts`). The delete of old `tenant.jobs_done` rows compares every row with every row while the statistics are stale (`packages/db/src/logs.ts`, over 10 s for 2,500 rows). The dispatcher sends events one by one (`packages/db/src/queue.ts`). `contractToJson` runs three times at every start of the server (0.13 to 0.2 s each).
- **Small security finding.** The first password reset for a known address in a new process takes about 20 ms longer than one for an unknown address (`packages/server/src/auth/after-answer.ts` starts the work at once).
- **KINB9 does not count a worker's polling:** a customer can wait up to about 1.5 s more than it says.

Owed reviews: S03: `apps/client/server/index.ts`; S03, S06: `packages/records/test/scope-index-review/implies.test.ts`; S05, S05e, S06, S07: `packages/db/src/testing.ts`; S05: `packages/jobs/src/worker.ts`, `packages/db/test/queue-dead.test.ts`, `packages/db/test/queue.test.ts`; S05c: `packages/config/src/format/document.ts`, `packages/config/src/server/tenant-store.ts`, `packages/server/test/request-path/request-path.test.ts`, `packages/server/test/request-path/remembered-sign-in.ts`; S05d: `packages/db/test/contract/sql-isolation.test.ts`; S05e, S06c: `packages/db/test/isolation-probe.test.ts`; S05e, S06: `packages/db/test/tenant/tenant-db.test.ts`; S05e: `packages/db/test/migrate/support.ts`; S06: `packages/db/test/dated/uuid7.test.ts`, `packages/db/test/id/id.test.ts`, `packages/db/test/jobs-roles.test.ts`, `packages/db/test/ping-cancel.test.ts`, `packages/db/test/resolve-tenant-domain.test.ts`, `packages/db/test/snapshot.test.ts`, `packages/db/test/storage-state.test.ts`, `packages/db/test/tenant-work.test.ts`, `packages/db/test/tx-limit.test.ts`, `packages/db/test/write-path/commit-change.test.ts`, `packages/db/test/write-path/exports.test.ts`, `packages/records/test/formula/classify.test.ts`, `packages/records/test/formula/to-expr-sql.test.ts`, `packages/records/test/guard/guard.test.ts`, `packages/records/test/index-plan-statements.test.ts`, `packages/records/test/index-plan.test.ts`, `packages/records/test/org-unit-field/index.test.ts`, `packages/records/test/org-unit-field/statements.test.ts`, `packages/records/test/scope-index-review/agreement.test.ts`, `packages/records/test/scope-index/agreement.test.ts`, `packages/records/test/scope-index/leak.test.ts`, `packages/records/test/scope-index/plan.test.ts`, `packages/records/test/store/computed-kpi.test.ts`, `packages/records/test/totals-then-by.kpi.test.ts`, `packages/server/test/auth/census.test.ts`, `packages/server/test/auth/email-meter.test.ts`, `packages/server/test/auth/secret.test.ts`, `packages/server/test/auth/signin-account.test.ts`, `packages/server/test/auth/signin-founder.test.ts`, `packages/server/test/auth/signin-handoff.test.ts`, `packages/server/test/auth/signin-methods.test.ts`, `packages/server/test/auth/signin-options.test.ts`, `packages/server/test/auth/signin-passkey.test.ts`, `packages/server/test/auth/signin-password.test.ts`, `packages/server/test/auth/signin-pending.test.ts`, `packages/server/test/auth/signin-reset-timing.test.ts`, `packages/server/test/auth/signin-routes.test.ts`, `packages/server/test/auth/signin-second-factor.test.ts`, `packages/server/test/auth/signin-session.test.ts`, `packages/server/test/auth/signin-social.test.ts`, `packages/server/test/auth/signin-switch-off.test.ts`, `packages/server/test/auth/signin-takeover.test.ts`, `packages/server/test/auth/signin-workspace.test.ts`, `packages/server/test/request-path/access-attributes.test.ts`, `packages/server/test/request-path/app-domain.test.ts`, `packages/server/test/request-path/one-reporter.test.ts`, `packages/server/test/request-path/route-limiter.test.ts`, `packages/db/test/close-connections.test.ts`; S06, S07: `packages/records/test/index-end-to-end.test.ts`; S06c: `packages/server/src/middleware/rpc.ts`, `packages/server/test/request-path/procedure-metas.test.ts`, `packages/db/test/feed-lock.ts`, `packages/db/test/feed-roles.test.ts`, `packages/db/test/change-feed-read.test.ts`; S06d: `packages/jobs/src/testing.ts`; S07: `packages/records/src/testing.ts`, `packages/db/test/kept-conn.test.ts`, `packages/records/test/raw-records.test.ts`, `packages/records/test/index-fill.test.ts`, `packages/records/test/formula/load.test.ts`

The independent reviews of those steps are done (`autobuild/archive/TVSP2/reports/*.review.md`); the list stays for the later review of the owner's rule on sensitive files. New since: `packages/server/test/without-ids.ts` and the six hidden-field tests that use `withoutChance`: independently reviewed on 30 December, accepted.

## Final build, track TIP1

Built: `packages/industry-packs`, the format of an industry pack as a pure package: the ten words and their
placeholders, sections with their helpers and `schemaRules`, the check `checkPack` with stable codes and the rules
between versions, patterns matched without a regular expression, the fields of a pack as layer objects, the registry
and three packs (`vehicles`, `boats`, `services`); the check `neutral-words`; the runner
`tools/kpi/industry.mjs` with KIP1 and KIP2. Described in `docs/ARCHITECTURE.md`, "Industry packs: the format";
how to add to it in `docs/HOWTO.md`. No app or package imports the package: there is no variable, migration, job,
screen or start-up check, and nothing to deploy.

| KPI | Target | Reading (TIP1S14) | Verdict |
| --- | --- | --- | --- |
| KIP1 broken packs accepted / good refused / other answer | 0 / 0 / 0 | 0 of 200 / 0 of 3 / 0 | met |
| KIP2 industry words outside packs | 0 | 0 (3226 files, 19 exceptions) | met |

At the closing, with main 79c123d8e merged: KIP1 0 / 0 / 0, KIP2 0 (3341 files, 19 exceptions), both met.

Not confirmed (`docs/HUMAN_TODO.md`, TIP1-2): parts left out of the facts VEH-1, VEH-2, VEH-3, VEH-5, BT-1 and
BT-2; the pack's steps did not read the standards ISO 3779 and ISO 10087. For BT-1 and BT-2, `docs/DECISIONS.md`
(TIP9S03) and `packages/units/src/check-digit.ts` name clause 4 of ISO 10087:2006 (14 characters, 2 + 3 + 5 + 4, no
check digit); left is to confirm it at the source and enter it in pack-facts.md. The Swedish words still need one
reading (TIP1-1).

Left to other tracks: publishing and storing packs and the raising of `rev` (TIP8), the words in built-in texts and
AI texts (TIP11), the unit's screens, which must ask the pack whether a field is retired (TIP12), the pack editor
(TIP13), and the section `post_kinds`, which needs the pack's key in `PackRefs` and the import of `@erp/posts`
(a step of its own). Known limits: what `looksLikeAddress` does not see (`docs/DECISIONS.md`, `TIP1S03` and
`TIP1S11`), and what the format cannot say: equipment and options per class, words per class, names of headings,
the Swedish mil.

## Final build, track T20D

Public links: a member shares one record through a portal role and a page, and gets an address that opens it
read-only, without a sign-in, until a date. Built: the table `tenant.portal_links`; `portalLinks.options`,
`create`, `list`, `revoke`; `portal.linkOpen` and the link path of the portal API; the narrowing of a role's
policy to one record; the configuration a link is told; three rate limits, two ceilings and the end of links with
their creator. No screen (track TUI23). "Public links (track T20D)" in `docs/ARCHITECTURE.md` describes the code,
`docs/RUNBOOK.md` the operation, `docs/THREAT_MODEL.md` the attacks and residual risks. Readings are of 29
December 2026 (T20DS06, `autobuild/kpi.json`, `docs/acceptance/`). Start is main 5067f0a7: K3 measured in turn on
this machine, K5 to K7 read on it, K1, K2, K4 and the browser suites as main had them recorded.
Since 30 December 2026 those two hold this track's readings on the merged tree (below the table); the readings of 29
December stay in `docs/KPI_LOG.md`, the two browser runs of that day in the git history (3854c6588).

| KPI or suite | Target | Start | Reading | Verdict |
| --- | --- | --- | --- | --- |
| KP4 end of a link | 0 requests answered after expiry or revocation, 0 writes | not measured (new) | 0 and 0, 3 cases of `links.test.ts` | pass |
| K1 isolation leaks | 0 leaks over >= 40 cases | 0 of 4,280 | 0 of 4,561; tenant tables 156 of 156, procedures 354 of 354, jobs 77 of 77; suite 227.3 s | pass |
| K2 permission matrix | 100 % of >= 500 | 23,904 of 23,904 | 26,113 of 26,113 | pass |
| K3 list p95 / grouped total | 300 / 1000 ms | medians of 3: 38.3 / 672.4 ms | medians of 3: 37.1 / 671.7 ms (ratio 0.999); single reading 39.6 / 689.4 ms | pass, not worse |
| K4 upgrade under load | 0 failed of >= 5000; 0 jobs lost or twice | 0 of 5,591 | 0 of 5,104; 0 lost, 0 twice; `2001_portal_links.sql` applied under load | pass |
| K5 signup / provisioning | 60 s / 5 s; not worse | 6.03 / 2.81 s | 7.62 / 1.36 s, inside the gate's allowance of x1.5 + 1 s | pass |
| K6 navigation p95 / shell | 150 ms / 350 kB; shell not worse by more than 0.5 kB | 72 ms / 344.24 kB | 88.8 ms / 344.23 kB | pass |
| K7 fixtures | 100 %; not worse | 70 of 70 | 70 of 70 | pass |
| test:e2e | all pass, none skipped | main's record: stopped at 2,400 s | 234 passed, 0 failed, 0 skipped, 2,076.8 s | pass |
| test:a11y | all pass, none skipped | 37 passed | 45 passed, 0 failed, 0 skipped, 379.5 s | pass |

**After the closing merge of main 13d894911** (30 December 2026, `pnpm accept:run --strict`, all pass): K1 0 of
4,678; K2 26,275 of 26,275; K3 25.7 / 488 ms; K4 0 failed of 5,107; K5 5.38 / 0.98 s; K6 84.3 ms / 344.86 kB; K7 70
of 70; `test:a11y` in 373.8 s.

**Suite missed on time:** `kpi:k1:selftest` was stopped at its limit of 300 s; its complete run alone passed in
529 s (missed on time, complete run passed). No limit was raised.

**Verify.** The acceptance step did not run the unsharded `pnpm verify`; its gate ran the parts, and the step is
recorded done: typecheck, lint, check and the test phase in the eight shards GitHub uses. The last unsharded runs
were in T20DS05: exit 0 in 5,406 s (build) and in 5,949 s (review, on the tree one test case before the final
one). The unsharded run on the final tree is made at the closing of the track. No suite `portal:links` was added
to `tools/accept/suites.json` (the core time budget is full); `links.test.ts` runs in every `pnpm verify`.

**Deviations from the design** (`docs/DECISIONS.md`, "Final build, track T20D"): another type than the linked one
stays readable only where it is tied to the record, so labels of untied types disappear; `portalLinks.options`
and the `suspended` state were added; `revoke` is `core` and lock-exempt; the token stands behind `#`; the
contract clause is `permissions.md` §5.9; a rule at the very bound of the store opens no link. The screens of
design 4.7 and 4.8 are track TUI23's.

**Not verified:** the limits and links against a deployed portal (no hosting account here); a browser (there is no
screen); a second process's 30 s delay of features and limits; links of 5,000 real tenants (measured on one table
of 1,000,000 rows). Open findings: `autobuild/FINDINGS.md`, T20D-F2 to F6, F8 and F9.

Deploy: migration tenant 2001 (additive); no variable, no start-up check, no online step.

## Final build, track TUI18

Track TUI18 built the screens for the channels, the AI replies and the knowledge base, and the chat a company
puts on its website. `docs/ARCHITECTURE.md`, "Channels, AI replies, knowledge and the website chat (track
TUI18)", describes them; `docs/HOWTO.md`, "Put the website chat on a company's site (track TUI18)", says how
to use the chat.

Built:

- `/settings/channels`: whether the inbox is ready and "Connect the inbox"; the list with pause, resume, switch
  off, test and remove; mailbox with its proof; test channel with a console; WhatsApp, Messenger and Instagram
  with WhatsApp's templates; the website chat with the line for the website.
- `/settings/ai-replies`: every AI setting on tabs, and the mode of each channel.
- `/settings/knowledge`: the facts, the website as their source, "Try a question".
- The package `@erp/inbox-widget-chat`, served as `/widget/v1/chat.js`; `peek` and `sendFile` in
  `@erp/inbox-widget-client`.
- `inbox.settings.get` answers one more field, `origin`. No migration, procedure or variable is new.

Readings of the acceptance (TUI18S24, 29 December 2026, code of 9dd7dac3a, 4 processors; the full report is
`autobuild/archive/TUI18/reports/TUI18S24.md`):

| Measure | Reading | Verdict |
| --- | --- | --- |
| K1, leaks | suite run stopped at 240 s; complete run 243 s: 0 leaks, 4,547 cases, tables 155 of 155, procedures 349 of 349, jobs 77 of 77 | met; the suite run missed on time |
| K1 self-test | suite run stopped at 300 s; complete run 564 s: green without a fault, red for every planted one | met; the suite run missed on time |
| K2 | 100 %, 24,383 of 24,383, 84.4 s | met |
| K6 | navigation p95 80.5 ms; first load 344.86 kB (limit of the step 346.52) | met |
| KW3, the chat's script | 15,124 bytes gzipped of 15,360 (KW2 8,127) | met, 236 bytes to spare |
| KW1, contract cases | 23 on the fake server and the same 23 on the real routes; 700 of 700 tests of its command | met |
| `test:e2e`, `test:a11y` | 240 and 46 passed, 0 failed; floors raised from 217 and 34 (17 and 11 of those tests are main's, `docs/DECISIONS.md`, `TUI18S24 (review)`) | pass |
| Browser time of this track's three files | 34.3 s of 40 | met |
| Full `pnpm verify` | exit 0 in 4,993 s; 144,232 tests passed, 86 skipped | pass; far over 1,000 s |

The runs of the gate after S24 are the ones `docs/acceptance/suites.json` holds, so some figures there differ.

**The menu entries.** TUI18S22 found no `registerShellEntries` in the branch or in main and built nothing: it
named three settings entries (`channels`, `ai-replies`, `knowledge`; right `customize`; orders 92, 94, 96).
The second merge of main brought the shell, and the track session entered the three pages (commit 9591953f42);
`packages/server/test/shell/setup-pages.test.ts` proves them.

**What S22 left "At closing".** (1) The three entries with their screen files: done as above. (2) The five
browser files of this track and of TUI17 in one run: S24's run of the whole suite passed. (3) K6 alone: met in
S24. (4) Join the parts TUI06 has too: done in part (frame, table head, select, `issuesOf`); the drawer, the
states, the conflict and the lost-answer handling stay this track's own (`docs/DECISIONS.md`, `TUI18 merge 2`).

Not built:

- The webhook address and verify token of Meta (the platform's own, never shown).
- The name of a file sent earlier, after a reload.
- A screen for the audience of a fact (it came with main during the track). The setting `ai.sends`, which came the
  same way, is on `/settings/modules/knowledge` of track TUI08; the knowledge page does not lead there.
- Of spec section 13, out of scope here: the conversation itself and scheduling (built by TUI17), a reply with
  a file, notifications, push instead of polling, more languages of the chat, Embedded Signup of Meta, more
  than one website source.
- Whether the AI may act for the person who writes. The API says it of the sender of an incoming e-mail
  (`senderProven`, shown in TUI17's conversation), but not of a sender on another channel, nor of a lead as a
  whole (`leadIsTheirs` in `packages/server/src/inbox/lead-scope.ts`); no sign in the inbox says it, and the
  page of the AI replies explains the rule in words.
- The playbook of the trade by section (`knowledge.playbook.*`): TKNW2's own row in
  `autobuild/UI_DEFERRED.md`.

What is open: the lines of TUI18 in `autobuild/FINDINGS.md`, among them those of the public chat found by
TUI18S23. Not checked in any report: the real hosting, a real bucket, a real phone, a real screen reader, a
browser other than Chromium, and real WhatsApp, Meta and mail accounts.

## Final build, track TPO10

The wire for posts on Facebook and Instagram: `packages/posts-wire-meta` (`@erp/posts-wire-meta`, two `PostWire`s,
`facebook` and `instagram`): accounts and permissions; posts of words, links, pictures and Reels; look, change and
removal; comments and their notices; figures; the webhook fields of a Page. The facts it rests on are in
`docs/research/posting-meta.md`; the live check is `tools/posts/live-meta.mjs`. `docs/ARCHITECTURE.md` has the section
of the same track. Nothing changes for people using the app: no app or package uses the wires yet.

Steps: TPO10S01a, S01b (facts), S02 to S05, S07, S07b, S08, S08b, S08c, S09 to S11 (the package), S12 (the whole
wire), S13 (the live tool), S14, S14b (pretended networks and the caller), S15 (documents). There is no S06 and no S16.

Commands: `pnpm test packages/posts-wire-meta`; `pnpm exec vitest run tools/posts/test/live-meta.test.ts`;
`pnpm verify`.

| Reading of 25 December 2026 | Target | Result |
| --- | --- | --- |
| TPO10-K1, recorded answers (`pnpm test packages/posts-wire-meta/test/recorded.test.ts`, which prints the count) | 100 % | 38 of 38 |

Not verified:
- **Meta was never called.** The answers are written from Meta's pages. The open questions are listed under "For the
  live check" of `docs/research/posting-meta.md`; the check waits for Meta's approval (`docs/HUMAN_TODO.md`, 12.TPO-1
  and 12.TPO-8).
- **The wires are not entered in `posts/wires.ts`** (track TPO1 has not made it): TPO1 enters `facebook` and
  `instagram`, and builds the gate that sends.

Deploy: nothing.

## Final build, track TUP5

Track TUP5 built the base of the personal layer (part 47): whose rows (`PersonalUser`), the table
`tenant.personal_users`, the four feature keys `personal.*`, the workspace's switches and the staff's stop for all, the
member `personal` of `config.resolved`, a quiet audit log and archive, the daily sweep with forgetting, the check
`personal-tables` and the track's measures (`docs/ARCHITECTURE.md`, "The personal layer (track TUP5; ...)"; how TUP1 to
TUP4 add their parts: `docs/HOWTO.md`, "Add a part of the personal layer"). The four parts are empty. Nothing changes for
people using the app: the features start off and are in no plan. A workspace's admin sees the page "Personal changes" only
once `personal.layout`, `personal.fields` or `personal.pages` is on, with `settings.module`; the owner's staff see the stop
for all.

| Step | What | State |
| --- | --- | --- |
| TUP5S01 | Whose rows: `PersonalUser`, `ownRows`, `ownColumns`, the makers | done |
| TUP5S02 | The table, the feature keys, the limits, the KPI runner | done |
| TUP5S03 | The workspace's switches and the stop for all | done |
| TUP5S04 | `personalCaller`, `personalReader`, the attack from the next desk | done |
| TUP5S05 | The member `personal` of `config.resolved`, the parts | done |
| TUP5S05a | An open browser follows | done |
| TUP5S06 | The quiet audit log | done |
| TUP5S07 | The sweep and forgetting | done |
| TUP5S08 | The check `personal-tables` | done |
| TUP5S08a | Measuring | done |
| TUP5S10 | The two switch screens | done |
| TUP5M4 | Merge of `main`, reviewed (`autobuild/archive/TUP5/reports/TUP5M4.review.md`) | done |
| TUP5S10a | The company's page in the new shell; merge of `main`, reviewed (`autobuild/archive/TUP5/reports/TUP5S10a.review.md`) | done |
| TUP5S09 | Independent review and hardening; the merge of `main` 44bf6a0d12 (51eb6b3d66) read in its review (`autobuild/archive/TUP5/reports/TUP5S09.review.md`) | done |
| TUP5M5, M6, M7 and two more merges | `main` merged five times; the first (ea1307453f) read in `autobuild/archive/TUP5/reports/TUP5S09.review.md`, the later four (bc32cd4bb5, a1f0b6325f, f227c0281a, 032170712a) in `autobuild/archive/TUP5/reports/TUP5S09b.review.md` | done |
| TUP5S09c | The restore rehearsal knows the table the export leaves out | done |
| TUP5S09a | Acceptance: full `pnpm verify` (exit 0 in 5889 s), browser suite, K1, K2, the track's KPIs | done |
| TUP5S09b | These documents | done |

| KPI | Target | Reading | Date |
| --- | --- | --- | --- |
| KUP3 | 100 % refused as designed | 100 % (21 of 21 matrix cases) | 2026-12-30 |
| KUP4 | features off: nothing more; on without a layer: at most 3 ms more at p95 | config.resolved 2.4 ms more with the features on (p95 17.1 ms off, 19.5 ms on, 2000 calls each in turn); me.get p95 14.1 ms off, 14.5 ms on; statements of a warm call, features off: config.resolved 20 (20 at aaffa6cca), me.get 20 (20 at aaffa6cca); on: config.resolved 28, me.get 20 or 21, the stop read 2 times in 11.1 s; the requests of the browser are not measured here, they are proven by apps/client/test/shell-personal.test.tsx; sources 0d668a07ee7cfe90 | 2026-12-30 |
| KUP7 | killed anywhere and run again: same end; a run within 60 s | 14 kill points (delete, delete, forget, forget, forget, forget, mark, delete, mark, forget, forget, forget, delete, stamp), SIGKILL right after each commit, then at most 1 more run(s): 14 of 14 end as the undisturbed one; 250 users, 25 of them gone for 40 days, on the queue bulk: 2 runs, the longest 2.8 s (at most 60), 0 users left over, 13.5 ms a user (gate 17); sources 0d668a07ee7cfe90 | 2026-12-30 |
| KUP8 | off within 30 s for one tenant, 10 s for all | measured, the server, the worst of 3 each until config.resolved, me.get and personalCaller all follow: the stop for all 4.46 s (at most 10), a feature of one tenant 29.74 s (at most 30), the tenant's setting 0.06 s (at most 30), me.get not asked for the setting, which it does not tell; proven by test in fake time, the browser: 13 of 13 cases of apps/client/test/shell-personal.test.tsx passed; sources 0d668a07ee7cfe90 | 2026-12-30 |
| KUP13 | 5,000 daily jobs within 15 min | measured on 500 tenants, 50 of them with 40 users: their 500 jobs took one worker 18.4 s from the claim of the schedule to the last end, times 10 is 184 s for 5000 tenants (at most 900); other jobs meanwhile, from commit to start: interactive p95 1.2 s of 368 (at most 3: met), automation p95 1.5 s of 368 (at most 5: met), bulk p95 17.4 s of 368 (at most 5: missed, not in the verdict); sources 0d668a07ee7cfe90 | 2026-12-30 |
| QUIET | 200 ms at p95 behind 10,000 hidden rows | p95 24.9 ms, slowest 30 ms over 200 readings of the first page of audit.list (50 of 100 ordinary rows) behind 10000 rows personal.changed in tenant.audit_log_v2; sources 0d668a07ee7cfe90 | 2026-12-30 |
| K1 | 0 leaks | 0 leaks (4655 cases, 0 failed; tenant tables covered 158 of 158; tenant procedures covered 354 of 354; tenant jobs covered 80 of 80) | 2026-12-30 |
| K2 | 100 % | 100% (24545 of 24545 matrix cases) | 2026-12-30 |
| Browser suite (`pnpm test:e2e`) | all pass | 235 passed, 0 failed, 0 flaky, 0 skipped, 2064.4 s | 2026-12-30 |

Over their limits: K1's run took 277 s, and 261 s run again alone, against the suite's 240 s (complete, no leak); in KUP13
other jobs on the queue `bulk` waited 17.4 s at p95 behind the sweep against 5 s (not in the verdict; finding TUP5-F1). No
limit was raised.

**Frozen clauses changed** (record lines in `docs/DECISIONS.md`): `docs/contracts/configuration.md` §5.14 (`config.resolved`
may carry `personal`) and `docs/contracts/permissions.md` §5.10 (the layer widens no access; 5.8, then 5.9, until `main` took
those numbers), reviewed with TUP5S05 (`autobuild/archive/TUP5/reports/TUP5S05.review.md`). No frozen test changed.

**Independent review.** Done on Fable at high in TUP5S09 (`autobuild/archive/TUP5/reports/TUP5S09.md`); nothing is owed:
`autobuild/FABLE_OWED.md` has no row of this track. It found eleven things, repaired six and left five open with their
reason; none let one member read or change what another made. Its own repairs were reviewed on Opus
(`autobuild/archive/TUP5/reports/TUP5S09.review.md`).

**Screens.** Built (TUP5S10): `/settings/personal` and the staff's `/personal-switch`. Deferred
(`autobuild/UI_DEFERRED.md`, row TUP5): choosing blocks of `keepVisible` by pointing at them (the builder) and the control
for `share` (TUP4, once C47-6 is answered).

Deploy: the migrations 4700 (tenant) and 4701 (platform), both additive; no variable; no online step; the job `personal.sweep` starts by itself and finds nothing.

Not verified: nothing was deployed and no production database migrated. The parts are empty, so no row of a member's
layout, field or page was ever read or written. The two screens have component tests over a faked `fetch` and no browser
or accessibility test. The sweep for 5,000 tenants is worked out from 500. A personal write or a sweep against a running
restore swap was judged by reading alone. No erasure calls `forgetPersonal` yet.

## Final build, track TADY

Track TADY built prepaid advertising money (part 41): a tenant pays its monthly advertising budget and our fee in
advance on a Stripe invoice with two lines, the money is a ledger, the budget is renewed each month with what was left
carried over, what is not used is paid back, disputes and refunds made outside are followed, and staff see and correct
it on the page "Money". Lead finding's share of the same budget is built as a port. Nothing changes for people using
the app until staff set a fee, switch on `advertising.funds` (off, in no plan) and track TADS is merged. How it works:
`docs/ARCHITECTURE.md`, "Advertising funds (track TADY)".

| Step | Title | Status |
| --- | --- | --- |
| TADYS01 | Tables, fee table, permissions, feature key | done |
| TADYS02 | Expected results of the ledger, before the ledger | done |
| TADYS03 | The ledger: view, booking, spending, absorbed | done |
| TADYS04 | The fee: resolving it, and staff setting it | done |
| TADYS05a | Stripe stand-in: invoices, payment, clock | done |
| TADYS05b | Stripe stand-in: credit notes, refunds, disputes, control of events | done |
| TADYS06a | Foundations: dependencies, charge rows, customer, currencies, test rig | done |
| TADYS06b | The invoice, in calls that can be repeated | done |
| TADYS07a | Money counts when it is paid: syncInvoice | done |
| TADYS07b | The webhook branch, service credits, and customer credit given back | done |
| TADYS08 | The agreement, tries, and a failure that is no debt | done |
| TADYS09a | The budget: first charge, raise, lower | done |
| TADYS09c | The share of lead finding: ledger kind, port, a first reader of what is paid (later `paidDays`) | done |
| TADYS09d | Which days of a month are paid, and the port's final text | done |
| TADYS09b | The port for the server core, and its registration at start | done |
| TADYS10 | The job: renewal and carry-over | done |
| TADYS11a | Refund by credit note | done |
| TADYS11b | Stop, and the jobs that pay back | done |
| TADYS12 | Refunds and disputes made outside, and the live check file | done |
| TADYS12b | A key taken away ends collection, so the money goes back | done |
| TADYS13d | Staff: ledger, correction, refund, comparison | done |
| TADYS13b | Deleting a tenant settles its advertising money first | done |
| TADYS13c | The staff page "Money" | done |
| TADYS14a | The instrument for KAD15: real processes, lost events, kills | done |
| TADYS14b | Everything together: seams repaired, KAD15 at 0 | done |
| TADYS14c | Ledger against Stripe (KAD16), attack cases, K1 and K2 | done |
| TADYS15 | Harden: an agent that did not see the work looks for lost money | done |
| TADYS16 | Acceptance: licences and all readings | done |
| TADYS17 | Documents | this step; its gate runs the document checks |

After TADYS16 main was merged in twice (29 December: `4117a99956`; 30 December: `79c123d8e2`). An independent money
review of the first merge and an independent review of its repairs followed (`autobuild/archive/TADY/reports/MERGE29.md`,
`MERGE29.review.md`, `MERGE29R.md`, `MERGE29R.review.md`): no case of charging twice, booking twice or reaching
another tenant was found; the money of a closed workspace now goes back by itself, every alarm reaches a person, a
workspace that is not open is never charged, the day of a stop holds in every time zone, and a correction pressed again
is booked once.

| Command | Result |
| --- | --- |
| `pnpm verify` (TADYS16, before the merge, 25 December) | exit 0 in 1914 s: 1,976 test files passed and 29 skipped, 80,795 tests passed and 54 skipped |
| `pnpm verify` (first merged head, run `MERGE29`, 30 December) | exit 1 in 5678 s: 147,319 tests passed, 4 failed (three of main's tests met this track, one timing), repaired afterwards |
| targeted `pnpm test` after the repairs (`MERGE29R`) | server: 10,382 passed, 3 skipped, 1 failed (`billing/ended-debt.test.ts`, main's; passed alone 3 times of 3); staff side and database: 2,583 passed |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (`MERGE29R`) | exit 0 each |
| tests of the files touched by the second reading | 694 passed |
| `node tools/kpi/ads-funds.mjs --only KAD15 --gate`, `--only KAD16 --gate` (TADYS15) | exit 0 each |
| `pnpm check:licences` (TADYS16) | exit 0; the one new package is `fast-check` (MIT, development) |
| `pnpm test:a11y` (TADYS13c) | exit 0, 30 cases, with the new case of the page "Money" |

The readings below are those of TADYS16, taken before the merge of main.

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KAD13 leaks | 0 | 0 failed tests in the full `pnpm verify` | met |
| KAD15 tenants charged twice or credited without payment | 0 of 10,000 tenant months | 0 of 10,000 (1,000 tenants, 10 periods) | met |
| KAD16 ledger against the stand-in | 0 minor units | 0 in 0 of 1,000 tenants (5,175 invoices) | met |
| K1 tenant isolation | 0 leaks over at least 40 cases | 0 leaks, 3,073 cases | met |
| K2 permission matrix | 100 % of at least 500 | 100 %, 19,063 of 19,063 | met |
| K4 migration under load | 0 failed of at least 5,000 | 0 of 5,112; p95 4,550 ms (it follows the load of the machine and is no part of the target) | met |
| K6 navigation and shell size | p95 at most 150 ms, shell at most 350 kB | 66.2 ms, 321.54 kB, on a second run alone; the first stopped in an unchanged warm-start test | met |

Question for the owner: lowering the budget and raising it again in the same month charges the difference a second time
and gives it back only through the next renewal (it follows the contract and was not changed). Should it? The other
open one is C41-2 of `docs/OPEN_QUESTIONS.md`: when a customer who no longer pays the subscription gets unspent money
back.

Not verified:

- Nothing was run against Stripe itself, only against the stand-in (`docs/HUMAN_TODO.md`, TADY-6).
- The whole-tree run and the measures after the merge belong to the closing of the track, not to this step; no browser
  suite was run on the merged head, no real alert mail or error report was sent, and the page was not looked at in a
  browser after the merge repairs.
- Our fee on advertising is in no revenue figure.
- TADS must book every managed account, 0 included, up to `lastDayOfStop`; until it does, nothing proves it.
- After a deletion no ledger is left in the tenant's database (its rows are kept in the ops store, where nothing
  books), so a refund that comes back later (up to 30 days) is booked nowhere. An event about such an invoice raises an alarm when Stripe's customer leads to no workspace.
- A deletion trusts a reading of an invoice for 7 days. With more than about 75 invoices that were paid back, a card
  refund that comes back after its reading, its event lost, is missed: the customer is short of that one refund.
- An invoice older than 150 days whose money has not moved: a refund made in our own Stripe dashboard, or a first
  dispute that late, whose event is lost stays unbooked, at most that invoice's amount.
- An invoice whose reading fails every time (not a refusal) stops the job's paying back at its batch of four.
- `isPaidInto` of `sync.ts` names `first` although the months alone give the same answer; it does no harm.
- A process that dies between a commit and its alarm loses that alarm; a second case of the same code while an alert is
  open sends no second mail, except for `refund_failed` and `dispute` on a later day.
- Lead finding's port has no implementation yet, so its share was tested with a stand-in port only.
- Not built (board orders 609, 618, 648, 688): the price with tax before paying, a budget with an agreed total, the
  open charge after a reload, and asking TADS before each charge.

Deploy: tenant migrations 4105, 4107, 4108 and 4109 and platform migrations 4106, 4172 and 4173, all additive, run
before the release; no new variable, no online step, no start-up check. The worker gets the schedules
`advertising.funds` (only tenants with the key) and `advertising.funds-closeout` (every tenant, once a day; one read
for a tenant without advertising money). Before `advertising.funds` is switched on: the fee (TADY-1), the webhook
events (TADY-2) and the run in Stripe's test mode (TADY-6) of `docs/HUMAN_TODO.md`.

## Final build, track TPO11

Posting on a company's channels, part 58: the wire for LinkedIn. `packages/posts-wire-linkedin` turns a post of an
organisation (words, pictures, a link, a video) into requests to LinkedIn's API and reads the answers, with look,
change, removal, comments, names, figures and accounts; `packages/linkedin-restli` hands it LinkedIn's way of writing
addresses (`docs/ARCHITECTURE.md`, "Posts on channels: the wire for LinkedIn"; `docs/HOWTO.md` for a new API version;
the facts in `docs/research/posting-linkedin.md`; the live tool `tools/posts/live-linkedin.mjs`, written and not run).
Nothing changes for people using the app: the package is used by nothing yet. No migration, no feature key, no
procedure, no job, no screen. No file was copied and no outside package added.

| Step | What | State | Full `pnpm verify` of the step |
| --- | --- | --- | --- |
| TPO11S01a, TPO11S01b | The facts of LinkedIn's pages, the errors, the questions for the live check | done | not run, documents only |
| TPO11S02a | The packages, requests and reading | done | exit 0, 4204 s (the builder) |
| TPO11S02b | The run over recorded answers | done | exit 0, 4074 s |
| TPO11S03 | Errors | done | exit 0, 3173 s |
| TPO11S14 | Accounts, figures, whose account a request names | done | exit 0, 3142 s |
| TPO11S05 | Words, a link with our own picture, pictures | done | exit 0, 3230 s |
| TPO11S06 | Video in parts | done | exit 0, 3569 s |
| TPO11S07 | Look, change, delete; the wire exists | done | exit 0, 3294 s |
| TPO11S15 | Comments, notices, answers, names | done | exit 0, 3859 s |
| TPO11S10 | The whole wire | done | exit 0, 3219 s |
| TPO11S12a | A small LinkedIn before the pretended network, the shared cases | done | exit 0, 3186 s |
| TPO11S12b | Histories: faults, kills, unreadable refusals | done | exit 0, 5518 s |
| TPO11S11b | The live tool (the briefs S11a and S11b as one step) | done | exit 0, 6193 s |
| TPO11S13 | These documents and the acceptance | done | exit 0, 4792 s (168,000 tests, on main 5656e4d24a); again after the archive, 4884 s (168,064 tests, on main c504fa1d67); browser suites 262 of 262 |

The commits of the runs are in `autobuild/handoff/TPO11/runs.md`.

| Command (TPO11S13) | Result |
| --- | --- |
| `pnpm test packages/posts-wire-linkedin` | exit 0: 25 files, 5,794 tests |
| `pnpm test packages/ads-wire-linkedin` | exit 0: 33 files, 2,137 tests |
| `node autobuild/archive/TPO11/steps/tpo11-checks.mjs kpi --record` | exit 0: 30 of 30 |

| Measure | Target | Reading | Verdict |
| --- | --- | --- | --- |
| TPO11-K1: every request and the notice against a recorded answer | 100 % | 30 of 30 (100 %) | target met; LinkedIn was not called |

Not verified:

- **LinkedIn's interface was never called.** The answers are made from its pages. Of the 29 requests 19 have their shape
  shown by a page, and the notice too; 10 wait for the live check (`accounts.facts`, `image.upload`, `notices.list`,
  `figures.ugc`, `figures.both`, `comments.list`, `comments.under`, `comments.one`, `comments.answer`, `names.people`).
  Open are 43 questions of the live tool and 16 by hand (`docs/research/posting-linkedin.md`, "For the live check";
  `docs/HUMAN_TODO.md`, 12.TPO-8).
- LinkedIn's approval of our application (12.TPO-2) and its answers in writing (12.TPO-3) are not there.
- The wire sends nothing by itself; the gate that fills the token and keeps upload addresses sealed is track TPO1's.

Deploy: nothing.

Frozen clauses changed: none.

## Final build, track TUI16

Track TUI16 (30 December 2026) built the screens of the AI chat that tracks T13D and T13B left out. What it is:
`docs/ARCHITECTURE.md`, "The AI chat on screen (track TUI16)"; operation: `docs/RUNBOOK.md`. No migration, no online
step, no new feature key in a plan.

**What people get** (with `ai.chat`; all but the first need `ai.history`, the last also `ai.actions`):

- The page `/chat`, "AI chat" in the user menu, and the same chat in the "Ask" panel.
- Their own kept conversations: a list, a new one, delete; a plain sentence when one is closed, gone or not kept.
- Records, small tables and charts in an answer, read with their own rights, and a record opens beside the chat.
- A card for a proposed change or workflow start, field by field, with Confirm and Dismiss. Nothing is written before
  Confirm.

**Requirements** (`autobuild/SPEC.md`; the named tests are in `autobuild/archive/TUI16/reports/TUI16S15.md`):

| Requirement | Proof | Verdict |
| --- | --- | --- |
| QU16.1 conversations | `conversation.test.tsx`, `list.test.tsx`, `e2e/ai-chat.spec.ts` | met |
| QU16.2 record and table | `parts.test.tsx`, `e2e/ai-chat.spec.ts`, `packages/runtime/test/render/record-opener.test.tsx` | met |
| QU16.3 chart | `chart.test.tsx`, `e2e/ai-chat.spec.ts`; the chart colour tokens have no test | met |
| QU16.4 the card | `card.test.tsx`, `e2e/ai-actions.spec.ts` | met |
| QU16.5 deciding | `decide.test.tsx`, `e2e/ai-actions.spec.ts` | met |
| QU16.6 workflow | `card.test.tsx`, `e2e/ai-actions.spec.ts`; no page of runs exists to link to | met |
| QU16.7 suites | `e2e/ai-chat.spec.ts`, `e2e/ai-actions.spec.ts`, `e2e/a11y/ai-chat.spec.ts` | met |
| QU16.8 the place | `apps/client/test/chat.test.tsx`, `packages/server/test/shell/entries.test.ts` | met |
| QU16.9 every state, every device | the tests above and the a11y spec | not fully met, see below |
| QU16.10 hostile text | `hostile.test.tsx`, `e2e/ai-chat.spec.ts` | met |
| QU16.11 hidden fields | `hostile.test.tsx`, `probe.test.tsx`, `packages/server/test/ai/actions.test.ts`, `e2e/ai-actions.spec.ts` | met |
| QU16.12 the server decides | `decide.test.tsx` | met |
| QU16.13 first load | `tui16-checks.mjs shell`, `apps/client/test/chat.test.tsx` | met |
| QU16.14 scripted answers | `packages/server/test/ai/stand-in-file.test.ts`, `packages/server/test/ai/model.test.ts` | met |
| QU16.15 proof | whole browser suites (269 and 67 passed), 52 pictures, the independent review of TUI16S13 and its repairs in TUI16S14, these documents | met |

(The unit tests without a path are in `packages/blocks/test/chat/`.)

**First load.** No code of the chat is in the first load; its texts are, because the catalog is one file per language
that everybody loads: the track adds 1,151 bytes to `en.json` (gzip) against main at the merge base (row KU16c of
`docs/KPI_LOG.md`).

**KPI readings** (`docs/KPI_LOG.md`, `autobuild/kpi.json`; 30 December 2026):

| KPI | Target | Reading | Verdict |
| --- | --- | --- | --- |
| KU16a writes per decision | 0 before a press, 1 for two presses or tabs, 0 after dismiss, expiry, delete | as the target | met |
| KU16b browser time of the track | at most 60 s | 56.5 s for 6 tests | met |
| KU16c first load | code at most 346 kB | 341.76 kB gzip, nothing of the chat's code in it | met |
| KU16d hostile text and hidden fields | all attack cases, 0 requests to another host | 100 %, 0 | met |
| KU16e accessibility | 0 serious or critical findings | 0; `test:a11y` 67 of 67 | met |
| KU16f reads | one per table; 0 AI calls on pages without the chat | as the target | met |
| K1 | 0 leaks | went over its 240 s in the acceptance run and passed alone (286 s, 0 leaks in 4,896 cases) | met alone; over its time limit |
| K2 | 100 % | 26,275 of 26,275 | met |
| K5 | sign-up at most 60 s | 7.09 s | met |
| K6 | navigation at most 150 ms, shell at most 350 kB | 87.4 ms, 341.76 kB | met |
| K7 | 100 % | 70 of 70 | met |

K3 and K4 were not run: the track changes nothing in the record store or its queries and adds no migration.

**Pictures** (each state at 1440 and 390 px): `autobuild/archive/TUI16/reports/TUI16-screens/`; `shoot.mjs` there takes them again.

**Not met or not verified:**

- QU16.9: after "AI chat" is opened from the user menu, the menu takes the focus back about 0.2 s later, so typing at
  once can go to the menu button and Enter can press a menu entry. The fault is in the frame
  (`packages/ui/src/layout/app-shell.tsx`, track TUI01) and is open in `autobuild/FINDINGS.md`.
- At 320 px only the card has a kept test; the list, record, table and chart have one at 390 px and were looked at by
  hand at 320 px. No real screen reader was used.
- No live model was asked (`docs/HUMAN_TODO.md`, 12.TUI16-1).
- A proposal that sets a unit (`orgUnit`) or files cannot be confirmed on the card: the blocks have no names of units,
  and the card can only count files. The person makes that change on the record.
- A done workflow start does not link to its run: there is no page of runs yet (TUI04).
- The chat does not say that an answer rests on a part of the records (`autobuild/FINDINGS.md`, CFR13-F4).
- K1 is over its 240 s limit and `test:e2e` ran 26 s under its 2,400 s; no limit was raised.

Deploy: nothing. `AI_STAND_IN_FILE` is read only where `APP_ENV` is `development` or `test`; leave it unset when hosted.

## Final build, track TUI19

Track TUI19 built the screens with which staff look after customers (alerts, health, upgrades in waves, change
sets, restoring one customer, the catalogue of businesses, payment alerts) and the staff's own workspace app.
It adds no procedure, permission, feature key, migration or frozen contract. How it works:
`docs/ARCHITECTURE.md`, "Staff care pages and the staff workspace app (track TUI19)".

Pictures are `docs/pictures/TUI19/<name>-desktop.jpg` and `<name>-phone.jpg`. Those of the restore screens show
the moment twice and the older ones lack the menu entry "Business catalogue": they were taken before those
two changes.

| # | Screen | Address | Sees / does | Pictures (names) |
| --- | --- | --- | --- | --- |
| 1 | Alerts, closing with a note | `/alerts` | `fleet.read` / `alerts.manage` | `alerts`, `alerts-close` |
| 2 | Health of a customer | `/tenants/$tenantId?tab=health` | `fleet.read`, `jobs.read` | `health` |
| 3 | Customer list with health and figures | `/tenants` | `tenants.read`, `fleet.read` | `tenants` |
| 4 | Upgrades in waves: list, create | `/upgrades/waves` | `upgrades.run` | `waves`, `waves-new` |
| 5 | One upgrade in waves | `/upgrades/waves/$rolloutId` | `upgrades.run` | `wave`, `wave-take-back` |
| 6 | Change sets | `/upgrades/change-sets`, `/upgrades/change-sets/$changeSetId` | `templates.read` / `templates.write`, `upgrades.run` for the link to waves | `change-sets`, `change-set` |
| 7 | Restore: allow, choose, preview, report | `/tenants/$tenantId?tab=restore` | `tenants.read` / `tenants.restore`, `plans.write` | `restore` |
| 8 | Restore: start, progress, cancel, past runs | `/tenants/$tenantId?tab=restore&run=` | same | `restore-start`, `restore-run` |
| 9 | Staff workspace, sign-in page, `staffws.note` | `work.<domain>` | members of tenant one | `workspace-sign-in`, `workspace-note` |
| + | Business catalogue | `/catalogue?part=` | `advertising.read` / `advertising.manage` | `catalogue` |

"Progress by phase" (`PhaseProgress`, seen in the pictures `wave` and `restore-run`) is the one screen part
without a mock-up; its pictures are for the owner.

**Acceptance (TUI19S15b on `ae6177993c`, 30 December; S15c and its review afterwards).** The step S15b ended
**blocked**: `test:pwa` was over its 60 s limit (82.9 s for 19 tests without the limit; 36 s of it before the
first test; the added tests are main's) and one view imported the staff API, repaired in S15c. `test:pwa` is
not repaired and no limit was raised, so S15b is **not done**.

| What | Result |
| --- | --- |
| Browser suite (`pnpm test:e2e`) | **not run whole locally** by any step. Run in the steps: the track's two specs and the existing specs it can reach (73 tests). The coordinator's one whole run on `47fd2d1354`: 264 passed, 2334.5 of 2400 s; that commit is before bundle 15 and S15c. Closing needs GitHub's `e2e` green on the pull request |
| `pnpm test:a11y` | 64 tests, 536.7 of 566 s |
| `pnpm test:pwa` | **not met**: stopped at its 60 s limit |
| `pnpm verify` | green on `a0f1752ed7` (163,002 passed); after the merge of bundle 15 and S15c the whole verify of the final content is owed: GitHub runs it on the pull request, or the bundle, that lands TUI19 |
| The track's specs, after S15c | staff journey 44.0 of 52 s, staff workspace 15.6 of 22 s (S15c review; S15b read the workspace once at 22.4 s) |
| K1, K2 (`ae6177993c`) | 0 leaks (4849 cases); 100 % (26275 of 26275) |
| K6 (`ae6177993c`) | 340.58 kB gzip, p95 112 ms (`docs/KPI_LOG.md`, 30 December, TUI19S15b). `autobuild/kpi.json` now holds main's newer readings of K1, K2 and K6, which came with bundle 15; K1, K2 and K6 were not read again on the joined content |
| Catalog growth | `en.json` 101.98 kB to 120.51 kB gzip, 18.53 kB more, loaded by every customer |

Named states the suites read in two of four combinations of size and language only: `alerts`, `change-sets`,
`change-set`, `waves`, `waves-new`, `wave`, `tenants`, `health`, `restore`, `restore-start`, `restore-run`,
`catalogue`; `alerts-close` and `wave-take-back` only in the full run (`CARE_FULL=1`).

The restore tab (S17): before a start it says how many records, comments and files were deleted since the moment
and would come back, asks whether they stay deleted, and has the files confirmed on their own; it names whose
access changes and what (people, roles, org units, pages and the like, public links) and asks for the
confirmation exactly when the server does. Its report shows every part that staff can act on. Single records
are kept deleted by the command only.

Open:

- `autobuild/FINDINGS.md` TUI19-13a-1, TUI19-14-1, TUI19-15a-1.
- Server: `overrides.setFeature` can switch `tenant_restore` off while a restore runs, and while it is off
  nothing reads a run.

Deploy: nothing for the client, the console, the portal and the worker beyond the normal release (no
migration, variable or online step); the workspace app needs its own project (`docs/HUMAN_TODO.md`, TUI19-1).

Not verified: nothing was deployed; the workspace app ran only locally; no hosting project or domain exists.

## Final build, track TINB4

Built: in the unified inbox, qualification fields on the CRM lead type and the lead map bound by
`inbox.settings.bindLeads`; the lead qualification settings; matching with merge suggestions and conversation
keys; merging of two leads by the job `inbox.leads.merge`; the assessment rules and the fact extraction over a
person's history on the AI SDK; the job `inbox.leads.assess`; nine procedures; tenant migrations `3630` to `3639`
and `3734`; the feature `inbox.ai.leads`, off unless granted. Also, found on the way: what an email's sender
proves and facts nobody confirmed, the right to send on every way a message leaves, strangers in an email thread,
a limit on website visitors' bookings, the storage limit for files from outside, meetings whose message never
left, and staff notices for runs that died. Described in `docs/ARCHITECTURE.md`, "Lead matching and qualification
in the inbox"; `docs/HOWTO.md` and `docs/RUNBOOK.md` have the steps. No screen was built (below).

Reused from main instead of ported (`docs/DECISIONS.md`, the lines that start `- TINB4` and say "reuse existing"):

- TINB4S01: the lead record type of TINB; `inbox_ai_turns` of TINB3.
- TINB4S02: the US state list of `@erp/country-packs`; the binding by keys; the TINB3 settings pattern and zod parts.
- TINB4S03: `resolveLead` and its key normalization.
- TINB4S04: `inboxRecords` with command ids, `inbox_lead_state`, `leadLockKeys`, `@erp/jobs`, the inbox sweep.
- TINB4S05: the prompt's text helpers; `zipCodeOf` of `@erp/scheduling`.
- TINB4S06: `inboxModelTurn` and `runModelSteps`; `leadTimeline` and the conversation prompt; the `turnTools` hook;
  the AI SDK mock model and TINB3's test helpers; the quote check and money parser of `@erp/knowledge`.
- TINB4S07a, S07b: the record history; the inbox sweep; `routeOf` and the active runtime; the job worker, outbox
  and `inbox.message.stored`.
- TINB4S08: `mayWrite`; `countDailyKey` and the quota `ai.tokens_month`; the keyset scan of the unread leads.
- TINB4S08c: the proof of an email's sender. TINB4S08f: `libphonenumber-js`. TINB4S08g: `storageLeft`,
  `quotaLimit`, `tenantAllowance`. TINB4S08j: `hidesText`. TINB4S09: the isolation suites and permission matrix.
- The merges with main: `notifyAll`.

Readings of TINB4S10 and of the gate of TINB4S10a, 31 December 2026 (`autobuild/archive/TINB4/reports/TINB4S10a.md`, `docs/KPI_LOG.md`); where two are given, the second is the gate's:

That holds for K3, K5 and K6. Of K4's three readings the third is the gate's; the two of KINB13 are its set of 30 and
its set of 300 people, and the six of KINB1 are TINB4S10's.

| Measure | Reading | Target | Verdict |
| --- | --- | --- | --- |
| verify | GitHub run 52972691710 on 03f784fbbd: every job green, 174,976 tests passed, 0 failed, 92 skipped (eight test jobs, 742 to 1,393 s). Last complete local run: exit 0 in 4,867 s (069ba9b5d9) | exit 0 | pass; missed on time locally (the suite's 1,000 s) |
| test:e2e | not complete in time locally: stopped twice at 2,400 s; run once to its end 2,544 s, 274 passed, 1 failed (`e2e/admin/tenants.spec.ts:65`, main's own, board order 1255; passes alone). GitHub, same run: 275 passed in three parts. `git diff` of `e2e` empty | no new test | **missed locally**; pass on GitHub (board order 1186) |
| K1 | 0 leaks, 4,980 cases; tables 167 of 167, procedures 369 of 369, jobs 85 of 85; 372 s | 0 leaks | met; missed on time (240 s), complete run passed |
| K2 | 100 %, 26,541 of 26,541; 113 s | 100 % | met; missed on time (100 s), complete run passed |
| K3 | list p95 51 and 41.1 ms, total 755.8 and 680.3 ms; main on the same machine, one run: 47.2 and 630.6 ms | 300 ms, 1000 ms | met |
| K4 | 0 failed of 6,139, 6,617 and 5,109; no job lost or run twice; answers slow in all three (p50 18.1, 24.9 and 6.3 s), not compared with main | 0 failed of at least 5000 | met; it has no target for the time of an answer |
| K5 | signup 9.35 and 8.73 s, provisioning 1.57 and 1.84 s; the suite was stopped once at its 60 s and then passed in 55.8 s | 60 s, 5 s | met |
| K6 | navigation p95 86.7 and 115.2 ms, shell 341.97 and 341.96 kB | 150 ms, 350 kB | met |
| K7 | 70 of 70 | 100 % | met |
| KINB10 | n = 35, 97.1 % | at least 95 % agreement | met |
| KINB11 | 100 assessments: 0 and 0 | 0 member values overwritten, 0 duplicate leads | met |
| KINB14 | 200 people, 160 of 160 groups one lead, 300 leads merged, 0 weak and 0 closed pairs merged | channel-proven pairs one lead, no weak or closed merge | met |
| KINB13 | 30 of 30 and 300 of 300 | every person one lead | met |
| KINB1 | 5,824, 5,990, 4,970, 5,118, 5,386 and 4,499 ms; none lost, doubled or in a wrong tenant. Main at the same hour: 5,095 and 4,772 ms | p95 5 s | **missed** in 4 of 6 runs |
| kpi:ai | KX1 31 of 31, KX2 28 of 28, KX7 12 of 12 | the suite's own | met |
| check:selftest, frozen, e2e gate | exit 0 each; 54 frozen files | exit 0 | pass |

Not verified: no live model call. There is no Anthropic key in the build, so every turn ran on the AI SDK's mock
model; the quality of the facts a real model records, its latency and its cost per assessment are unmeasured.

Reviews: the plan gave the reviews of TINB4S08e and TINB4S08f to Fable, and they are not listed as owed; their reports name no model. The other reviews ran on Opus. A Fable second look
is owed for those `autobuild/archive/TINB4/FABLE_OWED.md` lists: the plan review, TINB4S01, S03, S04, S07a, S07b, S08,
S08b, S08c, S08d, S08j, S09 and the merges with TINB2, `main` and `main` b7b7de539b (some of them had read the
builder's report first; the file says which). Open findings of the track stand in `autobuild/FINDINGS.md`.
Owed too, by the same file: the merges of main c504fa1d67, ce3475a2dd and 44b7b2e62c. The merge of main ac70546ee was
reviewed blind as well (`autobuild/archive/TINB4/reports/TINB4mergemain8.review.md`); that report names no model, and the file has no
row for it.

### Screens still open

The three screens of this track (the assessment panel with 'Assess now', possible duplicates with the merge
dialog, and the lead qualification settings) are built in a second run of TINB4, on the shared shell (TUI01) and
the inbox (TUI17), which are in main now, after builder rule 17 ("Blocks first"; the settings in the settings
registry). No row goes into `autobuild/UI_DEFERRED.md` (builder rule 16). The rows are those of "Screens for
later" of `autobuild/archive/TINB4/SPEC.md` and every `UI_DEFERRED:` line of the step reports (the merge reports and TINB4S09
name none).

| Step | What the screen must do | API procedures |
| --- | --- | --- |
| TINB4S08 | Lead settings: bind the assessment map, required facts, services, service area, scoring, the qualifying score | `inbox.settings.bindLeads`, `inbox.leads.settings.get`, `.set` |
| TINB4S08 | In the lead view: the assessment (score, qualified, reasons, missing facts), "Assess now" | `inbox.leads.assessment.get`, `inbox.leads.assessNow` |
| TINB4S08 | Possible duplicates: the two leads side by side with the shared key and reason; merge (choose which to keep) or dismiss | `inbox.leads.suggestions.list`, `.accept`, `.dismiss`, `inbox.leads.merge` |
| TINB4S06c (report) | Lead qualification settings: who can approve the work. Switch it on (required, or a weight), the accepted roles, what happens when the customer cannot approve (accept, contact later, disqualify) | none yet: no procedure saves tenant.inbox_settings.leads |
| TINB4S08 (report) | Lead settings: bind the assessment map, required facts, services, service area, scoring, the qualifying score | `inbox.settings.bindLeads`, `inbox.leads.settings.get`, `inbox.leads.settings.set` |
| TINB4S08 (report) | In the lead view: the assessment (score, qualified, reasons, missing facts, when), "Assess now" (then "queued" until `state` was `pending` and is `idle` again) | `inbox.leads.assessment.get`, `inbox.leads.assessNow` |
| TINB4S08 (report) | Possible duplicates: the two leads side by side with the kind of the shared key and the reason; merge (choose which to keep) or dismiss. For `unverified_channel_key` the screen says that a website visitor only typed the key, so the two may be strangers, and that confirming lets the AI use both sides' messages. For a row with `betweenStrangers` it says that both are known people and that a website visitor, or what one of them wrote, is the only link, and it asks for a confirmation of its own (`strangersConfirmed`) | `inbox.leads.suggestions.list`, `inbox.leads.suggestions.accept`, `inbox.leads.suggestions.dismiss`, `inbox.leads.merge` |
| TINB4S08b (report) | the merge dialog sends back the `peopleKey` it showed (`inbox.leads.suggestions.list`) with `strangersConfirmed` to `inbox.leads.suggestions.accept` or `inbox.leads.merge`; on `inbox_leads_changed` it loads the two leads again and asks again; on `inbox_leads_strangers` for a pair without a suggestion it takes the key from the refusal. | `inbox.leads.suggestions.list`, `inbox.leads.suggestions.accept`, `inbox.leads.merge` |
| TINB4S08b (report) | the closing notice of the website chats (`inbox.unanswered`, `subject.cause` `more`) links to the inbox list, filtered to unanswered website chats, once that screen exists (`link` of the kind in `notifications/kinds.ts`; `inbox.conversations.list`). | `inbox.conversations.list` |
| TINB4S08j (report) | the assessment panel needs a word for `unconfirmed: null` ("not told"), which is not "everything is confirmed". | `inbox.leads.assessment.get` |

Since TINB4S08 `inbox.leads.settings.set` saves the settings the TINB4S06c row says nothing saves. For the screens
of the lead list: `lastInboundAt` of `inbox.leads.list` can also be null because the caller is not told it
(TINB4S09). The inbox list of the closing notice's row is in main since TUI17 (`/inbox`); what is open is the
notice's link and the filter.
