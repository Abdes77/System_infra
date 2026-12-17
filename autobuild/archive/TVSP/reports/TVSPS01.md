STATUS: DONE

# TVSPS01 · Measure `pnpm verify` per phase and per file; the test-count baseline and its compare tool

Readings: 3 runs, one after another, 15 December 2026, 16:57 to 19:03 UTC, nothing else running on
the machine. Each phase was run the way `tools/verify.mjs` runs it. Raw logs and reports are in
`.tmp/tvsp/` (`run-<n>.log`, `base-<n>.json`, `extras.log`, `split.log`, `legacy.log`,
`verify-whole.log`, `verify-clean.log`, `pgstat-1.log`, `gh-<job>.log`).

Machine: 4 CPUs (Intel Xeon @ 2.10 GHz), 15 GiB RAM, no swap, Linux 6.18 container, Node 22.23.5, pnpm 10.28.0, PostgreSQL 16.15 (max_connections 100), vitest 5.1.2 | there is no `/usr/bin/time`, so each phase was timed by `.tmp/tvsp/time.pl` (Perl: wall time from Time::HiRes; user and system CPU of the waited-for child processes from `times`, the same figures as `%e %U %S`; PostgreSQL's own CPU is not included); turbo cache warm (typecheck is a FULL TURBO replay locally)
Database: run 1 closed 1357, 309 MB; run 2 active 1057 + closed 288, 442 MB; run 3 active 1028 + closed 1375, 542 MB; verify (whole) active 259 + closed 1605, 575 MB; verify (clean database) none, 17 MB | tenants of `erp_test` (`platform.tenants` by status) and `pg_database_size('erp_test')` before each run; after run 3: active 1033 + closed 571, 546 MB; after the clean run: active 1081 + closed 263, 278 MB
Phase ensure: 0.17, 0.17, 0.18 | cpu 0.1, 0.2, 0.1
Phase typecheck: 0.74, 0.38, 0.49 | cpu 0.6, 0.5, 0.6; turbo cache hit (25 of 25 cached); GitHub has no cache: 31.1, 36.8, 29.9 there
Phase lint: 3.01, 2.58, 3.00 | cpu 10.4, 8.9, 10.6
Phase check: 175.1, 161.7, 145.9 | cpu 164.2, 162.4, 147.6; sum of the 29 entries of `tools/checks/index.json`, each run alone as `tools/checks/run.mjs` runs it (wall of the whole loop 175.4, 162.0, 146.1)
Phase check:licences: 129.54, 117.70, 106.50 | cpu 114.3, 114.0, 103.5; 74%, 73%, 73% of the check phase; `license-checker-rseidelsohn` walks the tree twice (all, production) for the root and each of 25 workspace folders
Phase check:selftest: 17.06, 17.70, 16.00 | cpu 18.5, 19.3, 17.6
Phase check:deploy-build: 7.88, 7.30, 6.40 | cpu 5.0, 4.5, 4.3
Phase test: 1094.90, 1097.20, 1084.78 | cpu 1927.42+257.86, 1955.76+262.22, 1907.03+259.03 = 2185.3, 2218.0, 2166.1 (2.0 of 4 CPUs on average); vitest `Duration 1093.84s (tests 76%, import 21%, environment 2%)`, `1096.03s (tests 77%, import 21%, environment 2%)`, `1083.73s (tests 77%, import 21%, environment 1%)`; 884 passed + 17 skipped files (901), 32347 passed + 30 skipped tests (32377), no failure in any run
Phase test:setup: 13.7, 14.3, 13.1 | cpu not separable (inside the test phase); start of `vitest run` to the first file result (a browser file); the global setup itself (`db ok` to `migrate: ok`) ends 1.3, 1.7, 1.6 s after the start, then closes old active tenants and deletes closed ones (up to 55 s, `SETUP_DELETE`), which prints nothing; the node project's first test starts at 102.0, 101.5, 95.0 s and its first file result comes at 159.0, 125.0, 146.0 s; the setup alone (`tools/db/global-setup.mjs` under tsx, nothing old enough to delete) took 1.2 and 1.9 s; run 1 started with 1,357 closed tenants and ended with 288 (about 1,069 deleted at 32 to 34 ms each, about 35 s)
Phase test node: 1918.1, 1915.3, 1920.4 | cpu 2185.3, 2218.0, 2166.1 for the whole test phase (per project not separable); summed file time (`endTime - startTime`) from the JSON; 677 files, 19,141 tests; 94% of the summed file time
Phase test browser: 132.4, 136.0, 124.4 | cpu 2185.3, 2218.0, 2166.1 for the whole test phase; summed file time from the JSON; 224 files, 13,236 tests; little test time but most of the import time (happy-dom, React)
Phase typecheck (cold): 42.98 | cpu 159.8; `pnpm typecheck --force` once in run 1
Phase test:split: 1248.54 | cpu 2336.6; exit 1: 2 files, 5 tests failed (named below); `Duration 1247.57s`, 885 passed + 16 skipped files (901), 32437 passed + 5 failed + 23 skipped (32465); the three split databases were empty, so the global setup migrated them first
Phase test:legacy: 210.54 | cpu 318.9; 100 files, 4320 passed + 1 skipped
Phase verify (whole): 1114.70 | cpu 2101.7; ensure 0.15, typecheck 0.37, lint 2.50, check 135.00, test 976.39 (`Duration 975.66s (tests 77%, import 21%, environment 2%)`); 901 files, 32377 tests, passed
Phase verify (clean database): 1115.66 | cpu 2180.5; after dropping `erp_test` as the superuser (1.33 s), `pnpm db:setup` (0.79 s) and `pnpm db:migrate --target test` (1.37 s, 93 files); ensure 0.15, typecheck 0.39, lint 2.48, check 133.09, test 979.25 (`Duration 978.49s`); passed
Limits: test:split 1248.5 of 960 s (over by 288.5 s, and 5 tests failed); test:legacy 210.5 of 250 s (within); check:selftest 16.3 of 60 s (within; the entry inside `pnpm check` 16.0 to 17.7 s); verify 1114.7 and 1115.7 of 1000 s (over by about 115 s; the phase sums of the 3 runs 1273.9, 1262.1, 1234.3 s) | limits from `tools/accept/suites.json`

Load during run 1 (test phase): `uptime` load average 4.00 at 150 s and 4.40 a minute later. `vmstat
-w 5` for a minute: run queue 2 to 6, us 49 to 59%, sy 11 to 17%, **id 22 to 33%**, wa 0%, st 2 to
3%, 14 GB free; the CPUs are not saturated during the tests. `pg_stat_activity` every 2 s (533
samples over the test phase): peak 37 client connections, average 10.7; active backends per sample:
on CPU 0.47, `Client:ClientRead` 0.39, `Lock:transactionid` 0.03, `IO:WALSync` 0.03,
`LWLock:WALWrite` 0.01, `Timeout:PgSleep` 0.01, `LWLock:LockManager` 0.01; the database is not the
bottleneck either (no lock queue, no I/O wait).

Slowest files: run 3 (`node tools/test/count.mjs --slowest 20 .tmp/tvsp/base-3.json`); summed file time 2044.8 s (node 1920.4, browser 124.4); the top 20 hold 689.2 s, 33.7%

| # | file | project | seconds | tests | share |
| --- | --- | --- | --- | --- | --- |
| 1 | tools/db/prune-test-tenants.test.ts | node | 92.0 | 36 | 4.5% |
| 2 | packages/server/test/isolation/procedures.test.ts | node | 74.8 | 503 | 3.7% |
| 3 | packages/server/test/permissions/builder-grants.test.ts | node | 53.3 | 27 | 2.6% |
| 4 | packages/records/test/index-plan.test.ts | node | 51.0 | 91 | 2.5% |
| 5 | packages/permissions/test/matrix/scopes.test.ts | node | 49.5 | 3604 | 2.4% |
| 6 | packages/server/test/isolation/platform-api.test.ts | node | 41.7 | 339 | 2.0% |
| 7 | packages/server/test/workflows/permissions.test.ts | node | 38.4 | 30 | 1.9% |
| 8 | packages/jobs/test/tenant-drain.test.ts | node | 33.3 | 1 | 1.6% |
| 9 | packages/permissions/test/matrix/part-03.test.ts | node | 32.9 | 602 | 1.6% |
| 10 | packages/server/test/isolation/jobs.test.ts | node | 31.9 | 35 | 1.6% |
| 11 | packages/jobs/test/worker.test.ts | node | 30.2 | 7 | 1.5% |
| 12 | packages/server-admin/test/restore/swap.test.ts | node | 23.7 | 13 | 1.2% |
| 13 | packages/records/test/index-fill.test.ts | node | 20.6 | 10 | 1.0% |
| 14 | packages/server/test/procedures/print.test.ts | node | 20.5 | 34 | 1.0% |
| 15 | packages/records/test/merge/merge.test.ts | node | 17.0 | 28 | 0.8% |
| 16 | tools/tenant-restore/test/cli.test.ts | node | 16.6 | 23 | 0.8% |
| 17 | packages/server/test/inbox/ingest.test.ts | node | 16.0 | 16 | 0.8% |
| 18 | packages/db/test/records-split.test.ts | node | 15.9 | 18 | 0.8% |
| 19 | packages/server/test/background/records-index-fill.test.ts | node | 15.1 | 7 | 0.7% |
| 20 | packages/jobs/test/schedules.test.ts | node | 14.8 | 8 | 0.7% |

The order moves between runs: `prune-test-tenants.test.ts` took 61.6, 23.5 and 92.0 s (its one long
test follows the number of closed tenants in `erp_test`); `isolation/procedures.test.ts` 87.6, 89.7,
78.2 s; `builder-grants.test.ts` 60.5, 63.0, 53.3 s; `index-plan.test.ts` 56.9, 56.3, 51.0 s.

The 20 slowest tests (run 3):

| # | file | test | seconds | status |
| --- | --- | --- | --- | --- |
| 1 | tools/db/prune-test-tenants.test.ts | deleteClosedTestTenants: cutoffs and the time limit > touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d) | 81.7 | passed |
| 2 | packages/jobs/test/tenant-drain.test.ts | a busy tenant is drained in time and the others are served (TK4) > drains a busy tenant within the window, serves the other within 3 s, and polls no more when idle | 33.3 | passed |
| 3 | packages/jobs/test/schedules.test.ts | schedules > two workers on one queue run a schedule once per tenant, and once more after the interval | 12.3 | passed |
| 4 | packages/db/test/records-revert.test.ts | db:storage revert > changes nothing when the revert fails halfway (one transaction) | 10.2 | passed |
| 5 | packages/jobs/test/worker.test.ts | startWorker > writes its heartbeat at once and every 10 seconds; without dispatch it claims no pointer | 10.1 | passed |
| 6 | packages/server/test/adapters/mail-socket.test.ts | IMAP > gives up on a server that never greets after the greeting timeout | 10.0 | passed |
| 7 | packages/server/test/workflows/exactly-once.test.ts | KW3 smoke: 5 runs through each crash point > creates one record and writes one update version per run | 9.8 | passed |
| 8 | packages/server/test/inbox/kpi.test.ts | inbox ingest (short form, 30 messages) > KINB1: messages over three tenants, one replayed twice: 0 lost, 0 duplicates, 0 in a wrong tenant; the webhook answer and the stored record in time | 9.5 | passed |
| 9 | packages/server/test/device/open.test.ts | device.open > answers 450 stored ids of one type as same with getMany called three times | 9.4 | passed |
| 10 | packages/records/test/index-end-to-end.test.ts | flag, fill and list on json storage > records written before the flag are filled, and list with the index equals list without | 8.0 | passed |
| 11 | packages/jobs/test/dead.test.ts | consumeDead > a job fetched and abandoned expires, is retried, and after its last expiry gives one row with code expired | 7.7 | passed |
| 12 | packages/records/test/index-plan.test.ts | plans agree on a seeded json type > generated cases agree with systemPolicy() | 7.7 | passed |
| 13 | packages/records/test/merge/merge.test.ts | merging concurrent saves on json storage > 200 pairs of concurrent saves: no accepted change is lost, each field ends with the last accepted value | 7.3 | passed |
| 14 | packages/jobs/test/drain.test.ts | drainOnce > a job fetched by a pass that then died runs in a later pass after its expiry | 7.3 | passed |
| 15 | packages/jobs/test/worker.test.ts | startWorker > SIGTERM during a job lets it finish, takes no further job, exits 0 within the grace; the next worker runs the waiting job | 7.3 | passed |
| 16 | packages/server/test/security/F-11-invitation-limit.test.ts | F-11: invitations per workspace and day > F-11: 50 invitations succeed, the 51st answers 422 rate_limited with no email, also after revoking | 7.0 | passed |
| 17 | packages/records/test/index-end-to-end.test.ts | flag, fill and list on table storage > records written before the flag are filled, and list with the index equals list without | 6.5 | passed |
| 18 | packages/server/test/workflows/latency.test.ts | KW4: save to first step finished, worker in the test process > smoke: three saves each reach their first step | 6.4 | passed |
| 19 | packages/server/test/permissions/builder-grants.test.ts | every operation against every object kind > judges each operation of none by the kind it touches | 6.3 | passed |
| 20 | packages/records/test/index-fill.test.ts | the fill on json storage > the entries equal what maintainIndex writes | 6.2 | passed |

Named tests: `packages/server/test/custom-domains-safety.test.ts` "the outbox handlers > email the admins of the tenant, and nobody else, once per event" 3.01, 3.90, 3.26 s; `packages/permissions/test/service.test.ts` "buildServicePolicy rewrites a role variable like user.id (§2.11) > nor through the union of several roles, for a user the union is not refused (property)" 1.97, 2.62, 2.12 s (both within 5 s in all 3 runs and in both whole verify runs here) | failures seen: none in runs 1 to 3, test:legacy, verify (whole) or verify (clean database); in `pnpm test:split` 5: `packages/server/test/isolation/print.test.ts` "T10A: the print jobs across tenants (the isolation world) > T10A case 8: tenant job print.render: a run for A reads and writes nothing of B, and B's output id in A's payload finds nothing" (timed out at 5.0 s) and "… > T10A case 8: tenant job print.outputs.cleanup: the cleanup of A leaves B's expired, failed and stuck rows and their files untouched" (1.1 s, `expected [] to deeply equal [ 'done' ]`, after the first one timed out); `packages/db/test/contract/sql-isolation.test.ts` "plain SQL on schema tenant > with no tenant set, on a fresh connection, only rows of that tenant are reached (§2.4, R29)", "… > with tenant A set, …" and "… > with a tenant without rows set, …" (each timed out at 5.0 s)
GitHub: the last three completed `ci` runs on `main`, job `verify`, step `Verify`, GitHub-hosted `ubuntu-24.04` runner (the log does not print the CPU count): run 48975262326 (718ef6a, 12 Dec 12:39) 1036 s = ensure 0.1, typecheck 31.1, lint 2.4, check 89.2 (licences 58.7), test 913.1 (`Duration 912.45s (tests 72%, import 25%)`, 900 files, 32360 tests, 30 skipped); run 48941652800 (84f7ea7, 12 Dec 06:27) 1223 s = 0.2, 36.8, 2.6, 115.9 (licences 78.7), 1066.5 (889 files, 32082 tests); run 48935857273 (f810617, 12 Dec 05:22) 953 s = 0.1, 29.9, 2.0, 75.1 (licences 46.3), 844.9 (859 files, 31690 tests) | phases from the timestamps of the `verify: <label>` lines of `actions/jobs/<id>/logs`, the licence check from `pins ok` to `licences ok`; all three readable and passed; no newer run on main; GitHub's runner is about as slow as this machine (2 of 3 over 1,000 s) with no turbo cache; the track's pull request is to be compared against these readings when it exists
Count: baseline 901 files, 32377 tests (30 skipped), commit 4dda0556, from `.tmp/tvsp/base-3.json` (run 3, the latest run with no failure; runs 1 and 2 compare equal to it); main before this step: 900 files, 32360 tests (30 skipped), the same as GitHub run 48975262326; the 17 added tests are `tools/test/count.test.ts`
Causes: ranked by the seconds they cost in a verify of about 1,115 to 1,274 s, 1,000 s allowed
1. Vitest work and setup, 1085 to 1097 s of test phase with only 2.0 of 4 CPUs used (vmstat 22 to 33% idle, the database idle as well). Files queue behind each other: summed file time is 2045 s, about 511 s over 4 workers, so about 570 s of the wall time is imports (21% of vitest's Duration, mostly browser files: happy-dom, React), environments, the global setup and idle workers. The node project's first test starts only at 95 to 102 s, and the setup deletes up to 55 s of closed tenants depending on the database state (1,028 to 1,375 tenants per run here). Step: TVSPS04
2. The slowest files: the top 20 hold 689 s (34%) of the summed file time. The worst are `prune-test-tenants.test.ts` (23.5 to 92.0 s, one test grows with the closed tenants in `erp_test`), `isolation/procedures.test.ts` (78 to 90 s), `builder-grants.test.ts` (53 to 63 s), `index-plan.test.ts` (51 to 57 s), `matrix/scopes.test.ts` (46 to 50 s), `tenant-drain.test.ts` (33 s, one test waiting on real time) and `worker.test.ts` (30 s, real 10 s intervals). The longest file sets the end of the run once the queue drains. Step: TVSPS05
3. Phases run in series and the licence check: check 145.9 to 175.1 s (licences 106.5 to 129.5 s, selftest 16.0 to 17.7, deploy-build 6.4 to 7.9, imports 6.0 to 7.2), typecheck 0.4 to 0.7 s warm but 29.9 to 43.0 s cold (GitHub always cold), lint 2.6 to 3.0 s. All of it runs before the tests start, 150 to 180 s locally and 107 to 155 s on GitHub. Step: TVSPS03
4. The two 5 s tests: 3.0 to 3.9 s and 2.0 to 2.6 s here, so no seconds lost locally. They time out at 5 s under T07D's heavier load and fail the gate when they do. The same 5 s timeout failed 5 tests in `pnpm test:split` (1,248.5 s, over its 960 s limit). Step: TVSPS02

## Done when

- Verify is not this step's gate. Timed as part of the measurement: `pnpm verify` 1114.70 s
  (whole) and 1115.66 s (clean database), both exit 0 (`.tmp/tvsp/extras.log`: `TIME verify
  1114.70 1827.72 274.01 exit=0`, `TIME verify-clean 1115.66 1907.18 273.31 exit=0`).
- `pnpm exec vitest run tools/test/count.test.ts`: `Test Files  1 passed (1)`, `Tests  17 passed (17)`.
  `pnpm typecheck`: exit 0 (`25 cached, 25 total`). `pnpm lint`: exit 0 (`Found 86 warnings.`;
  the one added warning is the baseline's size, see Deviations). `pnpm check`: exit 0, `check ok:
  layout, pins, licences, …, deploy-build, selftest`. After the KPI_LOG and DECISIONS lines were
  added, the doc checks ran again (`findings --report`, `pending --none` and the rest of the fast
  checks), all ok.
- `node tools/test/count.mjs --show tools/test/count-baseline.json` exits 0: `baseline
  tools/test/count-baseline.json: 901 files, 32377 tests (30 skipped); commit 4dda0556, taken
  2026-12-15T19:04:08.327Z`. A node check of the file printed `901 32377 32377 30 30 4dda0556
  [".tmp/tvsp/base-3.json"] null bad 0`. That reads: `tests` equals the sum over files and over
  each file's names, every key is a repository-relative `*.test.ts(x)`, `commit` and `sources` are
  set. `--show` checks the same sums itself and exits 1 when they disagree.
- `node autobuild/checks/count-mutations.mjs`: one test removed, one marked skipped, one file
  removed and one test renamed in `apps/admin/test/page-data.test.tsx` are each `refused as
  expected`; `count-mutations ok`, exit 0.
- The report lines above, each with its prefix.
- `node tools/checks/kpi-log.mjs KVSP1` gives `kpi-log ok: row for KVSP1`, and `… KVSP2` gives `kpi-log ok:
  row for KVSP2`.

Compare semantics (review focus):
- Names are a multiset per file: a name has `[count, skippedCount]`.
- A baseline name fails when it has fewer occurrences now, or more skipped occurrences (`pending`,
  `skipped` and `todo` count as skipped). The message names file and test.
- A failed test, or a failed file with no failed test (hook or import error), fails and is named.
- No report given or found fails. So does a file named twice, within or across reports. So does a
  missing baseline file.
- `--moves` applies only listed moves. A moved file's names are looked up in the union of its new
  files; baseline files that share a new file are compared as one group, so a split or merge works.
  A renamed test is looked up under its `to`. A listed move whose old file or test is not in the
  baseline fails, so stale entries cannot hide anything.
- `--rerun` takes exactly the files that failed in the main reports. A rerun file that did not fail
  is refused. A failed file missing from the rerun fails, and so does one that fails again there.
  The rerun's names are then compared as usual.
- `--write` refuses the same failures, with `--rerun` taken the same way, and records `rerun` and
  `rerunFiles`.

Rule 14 search: installed packages first (vitest's own JSON reporter in `node_modules/vitest`, read
for the format: `testResults[].name/status/startTime/endTime/message`, `assertionResults[]` with
`ancestorTitles/title/status/duration`; it has no project field). Then `npm search "vitest json
report compare"`: istanbul report, vitest-evals, CTRF and Allure reporters, none of which compares
test multisets against a baseline. So the tool is new, plain Node with no dependency, and nothing
was copied.

Deviations:
- `/usr/bin/time` is not installed (no package source reachable), so `.tmp/tvsp/time.pl` gave
  the same three figures (recorded in `docs/DECISIONS.md`).
- Vitest's JSON has no project per file, so `--slowest` and the per-project sums name the project
  by the path rules of `vitest.config.ts`. The node packages and `tools/` are `node`, the rest is
  `browser`. These are the same rules `tools/test/vitest-projects.test.ts` checks.
- `tools/test/count-baseline.json` is 3.2 MiB, over Biome's 1 MiB file limit. `pnpm lint` skips
  it with one warning and exits 0. `biome.json` is outside this step's paths. Shrinking the file
  by hashing names would make a failing compare unable to name the test (in `docs/DECISIONS.md`).
- "The tree already holds `tools/test/count.test.ts`" was not true at the start; this step wrote
  it before measuring. So the baseline includes its 17 tests, and `Count:` gives main's count
  without them (900 files, 32360 tests), which matches GitHub's run on 718ef6a.
- The global setup prints nothing after `migrate: ok`. So `Phase test:setup:` is the brief's
  "start to first file result". The note adds the node project's first test start from the JSON,
  and a timing of the setup alone.
- After the measurement, `tools/db/global-setup.mjs` ran twice alone (once in plain Node, where
  its delete was refused for TypeScript, once under tsx) to time it. It closed 557 stale active
  test tenants of `erp_test` and deleted none. That is local test data, which the next test
  setup does anyway.

Skipped: none. Every reading was taken locally or through `gh api`. Nothing goes to `docs/HUMAN_TODO.md`.

UI deferred: none (no screen in this step).
