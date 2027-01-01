STATUS: BLOCKED

Verify: open, the orchestrator adds GitHub's run

## What blocks

`pnpm kpi:k1 --gate`, run alone to its end, is red: 1 failed case of 4858 (300 s), so `autobuild/kpi.json` says K1 = 1. It is a failed case, not only a miss on time, so the "missed on time" way out does not apply. K1 was not run a second time to get a green one.

- Suite: `kpi:k1`. File: packages/server/test/isolation/registry-worker.test.ts, line 184.
- Case: "s6c-2: as erp_client and erp_admin no row changes on a shared, a restore and an unknown id; on a dedicated one `touched_at` and nothing else; erp_dispatch cannot call it".
- Reading: `erp_client: expected Map{ …(6) } to deeply equal Map{ …(5) }`.
- The file alone passes (9 of 9, 10.4 s).
- Likely cause, from reading the test and not proven: it reads the whole of `platform.databases` twice inside its transaction (read committed), and another file of the K1 run committed a row between the two reads. That is a race in the test, not a change made by `database_touch`.
- Likely repair, for a step that may edit it: let `table()` read only the ids the case inserted (or the ids present at its first read).

Everything else of the step was run. `node autobuild/steps/ts6b-checks.mjs suites` on the final tree with a draft of this report: the only findings left are those of `kpi:k1`.

## Done when

- Line of item 8: above.
- `ts6b-checks.mjs suites`: not ok, because of `kpi:k1` alone.
- `pnpm kpi:k1 --gate`: exit 1 (above). `pnpm kpi:k2 --gate`: exit 0, 26275 of 26275.
- `node tools/checks/kpi-log.mjs KDB3`, `KDB4`, `KDB10`: "kpi-log ok" each.
- `node tools/accept/run.mjs --floor`: "accept: floor ok" (`test:e2e` 262 passed, `test:a11y` 62 passed).
- Files of `migrate-all`: passed in the strict run (5 files, 83 tests alone). Files of `hosts`: 20 files, 378 passed, 0 skipped, run alone.
- `ts6b-checks.mjs frozen`: "ok, every frozen contract file is reviewed"; `accept:run --only frozen:reviewed --strict`: pass. `pnpm test tools/accept/test`: exit 0.

## Lines

registry: limit raised | from 36 s to 45 s | measured 29.7 s

kpi:k2: missed on time, complete run passed | stopped at 100 s | complete in 96.3 s | 26275 of 26275 matrix cases pass, 0 fail

hosts: outside the core list | ERP_SLOW_TESTS=1 pnpm test packages/db/test/hosts tools/neon-mock tools/db/create.test.ts tools/db/create.slow.test.ts packages/db/test/registry/no-leak.test.ts packages/db/test/registry/no-leak-commands.slow.test.ts | 94.8 s, 378 passed | needs 143 s (1.5 times 94.8); the final list is 12600 s core and 15855 s with the extras, and the limits of the table can free only about 3 s more

sleep: not in the acceptance run yet (TS6C-3) | pnpm test packages/jobs/test/sleep.test.ts packages/jobs/test/sleep-others.test.ts | 22.4 s, 33 passed

worker-registry: not in the acceptance run yet (TS6C-3) | pnpm test packages/jobs/test/registry-databases.test.ts packages/server/test/isolation/registry-worker.test.ts | 16.1 s, 31 passed

backup-registry: not in the acceptance run yet (TS6C-3) | pnpm test tools/backup/test/registry.test.ts | 9.7 s, 9 passed

K1 (no "complete run passed" line, because it did not pass): stopped at 240 s by `accept:run`; complete run 300 s, 1 case failed.

packages/db/test/contract/sql-isolation.test.ts: not verified in split mode (fails by time there on main too, TS6A-F5)

`ts6b-checks.mjs split packages/server/test/health/ready-route.test.ts` printed "ts6b split: ok, 1 test files pass on three databases": no case red.

## Time budget

Sums before: 12,545 s core, 15,800 s with the extras. After: 12,600 and 15,855 (113 suites).

First run of the two grown suites: `registry` 11.4 s, `regions-guard` 40.8 s. New suites alone: `migrate-all` 60.6 s (83 tests), `hosts` 94.8 s (378 tests).

`registry` was stopped at its old 36 s in the strict run. Its global setup took 26.5 s there, deleting 327 stale test tenants left after the stopped K1 and K2. Run to its end with its own command it took 29.7 s, and again by `accept:run` 28.5 s (pass). Hence the raise.

`migrate-all` took 60.6 s alone and 67.1 s in the strict run, so its limit is 101 s.

| Suite | Limit | Run again today (s) | Slowest used | Least allowed |
| --- | --- | --- | --- | --- |
| `blocks:chat` | 30 to 19 | 12.1 | 12.1 | 19 |
| `regions-messages` | 20 to 5 | 3.3 | 3.3 | 5 |
| `frozen:reviewed` | 15 to 5 | 3.1, 3.2 | 3.3 | 5 |
| `hosting` | 45 to 43 | 26.4 | 28.6 | 43 |
| `portal:containment` | 25 to 18 | 10.6 | 11.8 | 18 |
| `api-keys:safety` | 50 to 45 | 29.5 | 29.5 | 45 |
| `sso:library-facts` | 30 to 26 | 4.7 | 17.0 | 26 |
| `webhooks` | 120 to 119 | 58 | 77.3 | 116 |

`billing-stage:matrix` (limit 60, unchanged): first run stopped at 60.1 s (global setup 29.2 s, 256 stale tenants, after the K1 run), second run 55.3 s, pass. By that run its limit is under 1.5 times (83 s).

Several limits now stand at 1.5 times with no spare. A short database suite that runs right after a stopped or complete K1 pays for the cleanup in its global setup (up to about 29 s here) and can pass its limit.

## Suites measured anew (30 December 2026, UTC)

| Suite | Result | Seconds | At (UTC) | Count |
| --- | --- | --- | --- | --- |
| test:e2e | pass | 2279.7 (limit 2400) | 10:53 | 262 passed |
| test:a11y | pass | 488.7 (limit 566) | 11:01 | 62 passed |
| kpi:k1 | fail (timedOut) | 240.1 | 11:05 | |
| kpi:k2 | fail (timedOut) | 100.1 | 11:06 | |
| kpi:k3 | pass | 33.6 | 11:48 | |
| kpi:k4 | pass | 248 | 11:27 | |
| kpi:k5 | pass | 45.9 | 11:37 | |
| kpi:k6 | pass | 166.8 | 11:40 | |
| kpi:k7 | pass | 31.4 | 11:41 | |
| registry | pass | 28.5 | 11:15 | |
| regions-guard | pass | 47.9 | 11:13 | |
| regions-signup | pass | 24.7 | 11:13 | |
| migrate-all | pass | 67.1 | 11:14 | |
| e2e-gate:reviewed | pass | 0 | 11:11 | |
| frozen:reviewed | pass | 3.2 | 10:14 | |
| hosting | pass | 26.4 | 10:13 | |
| blocks:chat | pass | 12.1 | 10:13 | |
| regions-messages | pass | 3.3 | 10:12 | |
| portal:containment | pass | 10.6 | 10:13 | |
| api-keys:safety | pass | 29.5 | 11:16 | |
| billing-stage:matrix | pass | 55.3 | 11:49 | |
| sso:library-facts | pass | 4.7 | 11:28 | |
| webhooks | pass | 58 | 11:54 | |

The strict run ended with exit 1: `kpi:k1`, `kpi:k2` (time) and `registry` (time, then raised and passed). It was run without `hosts`; a first start that named `hosts` stopped at once with "unknown suite".

`node tools/checks/report.mjs` is red, as expected before TS6BS16.

## KPIs

| KPI | Reading | Target | Verdict |
| --- | --- | --- | --- |
| K1 | 1 failed of 4858 (159 tables, 360 procedures, 80 jobs) | 0 leaks | **not met** |
| K2 | 26275 of 26275 | 100 % | met; not met on time in `accept:run` |
| K3 | list p95 47.3 ms; grouped total 665.9 ms; index ready before and after | targets of the KPI | met |
| K4 | 0 failed of 5536; 1661 jobs, 0 lost, 0 twice | 0 of at least 5000 | met |
| K5 | signup 7.85 s; provisioning 1.51 s | targets of the KPI | met |
| K6 | navigation p95 102.6 ms; shell 340.75 kB | 150 ms; 350 kB | met |
| K7 | 70 of 70 | all fixtures | met |
| KDB3 | 12 of 12 databases ok; gate exit 1 with one behind; 18.0 s | all ok; exit 1 | met |
| KDB4 | local 1.9 s; Neon stand-in 2.8 s | under 60 s | met |
| KDB10 | 0 found; 203 command runs and 16 observed calls searched | 0 | met |
| Browser and accessibility | 262 and 62 passed | 100 % | met |

Not worse than before (baselines in the order b069e2035, 5067f0a71, 13d894911, 5656e4d24a):

- K3 list 47.3 ms against 86.5, 50.6, 50.6, 25.7: **worse than 25.7** (also the reading this step began with). Grouped 665.9 against 912.9, 821.5, 821.5, 488: **worse than 488**. That baseline may be from another machine. A first K3 run today read 39.5 / 528.7 ms, but the ready check could not run before it (no `erp_perf` yet), so it counts as not measured.
- K5 signup 7.85 s against 7.86, 7.27, 7.27, 5.38: **worse than the last three**. Provisioning 1.51 s against 1.38, 1.43, 1.43, 0.98: **worse than all four**.
- K6 navigation 102.6 ms against 139.4, 56.6, 104.1, 94: **worse than 56.6 and 94**. Shell 340.75 kB against 319.4, 325.57, 344.85, 348.26: more than the first two, less than the last two. The growth of the shell came with main, not with this track; the targets stand.
- K7 70 against 69, 70, 70, 70: not worse. K1 4858 cases and K2 26275: none missing.
- K4 (no baseline rule): latency p50 10455 ms, p95 13790 ms. The first run today, right after the stopped K1 and K2, read p50 15844, p95 18374. The reading this step began with was p50 21, p95 876; main at 5067f0a71 read 10496 / 12304. Both runs met the target.

## The join (from TS6BS13a and TS6BS13b)

The first five files below were run again today: 69 tests, none skipped.

| Row | Proof: file | Case |
| --- | --- | --- |
| Q31.42, Neon serves `na` | packages/db/test/hosts/regions.test.ts | "answers Frankfurt for eu and Virginia for na, and knows no other" |
| Q31.42, refused region | packages/db/test/regions/add-database.test.ts | "%s is refused, not repeated, and leaves no row"; "is refused by the command too, in one line" |
| A tenant of `na` made and served in its region | packages/server/test/isolation/regions.test.ts | "regions: a na signup is provisioned in a na database and on the na project, and no table of main names its tenant"; "... every procedure on the address of an eu tenant is 404 in the na app ..." |
| Q31.43, one role check | packages/db/test/regions/role-safety.test.ts | "checks the sealed credential of the databases it serves, and none of another region"; "refuses a table owner and a role that bypasses row security" |
| Q31.43, one way to a regional database | tools/db/test/regions-target.slow.test.ts | "pnpm db:migrate --target regions --all takes na1 too, through its sealed credential"; "the process of each region reaches its database: na1 by the sealed credential only" |
| Q31.44, the lists stay apart | packages/db/test/regions/local-databases.test.ts (part of `regions-guard`) | the file's cases of `localDatabaseIds` and `localDispatchIds` |
| Q31.47, CI fixtures | tools/checks/fixtures/ci-workflow/deploy-* (11 folders today) | `node tools/checks/ci-workflow.mjs`: ok. The run of the fixtures (`check:selftest`) is the TS6BS13a report's, not repeated here |
| Q31.49, isolation on the joined code | `kpi:k1`, `kpi:k2` | K2 100 %; **K1 red today, see "What blocks"** |

## Deviations

- The KDB10 counts were taken with temporary copies of the two no-leak test files (a counter line in each helper) in packages/db/test/registry/, run once and deleted. No file under "Do not change" is different now.
- Suites run beyond the list of the brief: the lowered suites (required), K3 a second time (ready check), K4 a second time (latency), `billing-stage:matrix` a second time.
- The K4, K3, K5 and K6 rows in docs/KPI_LOG.md (and a KS2 row) were written by the commands themselves.

## Skipped

- The live check of Neon was not run: `pnpm test:live neon` (no account here; `NEON_API_KEY` unset in every command). TS6BS16 writes the docs/HUMAN_TODO.md line.

`hosts` is "not in the acceptance run yet" (for docs/BUILD_REPORT.md and the pull request's text).
