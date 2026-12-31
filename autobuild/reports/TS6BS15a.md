STATUS: BLOCKED

Blocked on 31 December 2026, before the gate, by no reading: the track moved from chain A's branch claude/final-build-ts6b-f-a to chain F's claude/final-build-ts6b-f, and the check `fullrun` takes GitHub's run only of the plan's branch. The green run 52764723614 is of the old one. Chain F's chain session decided the same day: no check is changed (order 1197); main is merged first, then the strict list is measured once more and one run of GitHub is made on this track's own draft pull request. The step is issued anew under the same id with that brief. Everything below is the record of the earlier readings (30 December 2026, before main ac70546eec) and is no reading of the merged tree.

---

Earlier verify: exit 0 by GitHub's run 52764723614 (head ba836a421aeac8aa89432b27b8eed3f66898e921, 30 December 2026)

That run's one red test job at first was tests (3), by packages/inbox-widget-client/test/attacks.test.ts "attack-storage" (5,005 of 5,000 ms, main's test; test name and time as the coordinator gave them); it was green on its one re-run.

DONE rests on the coordinator's decision of 30 December 2026, 15:09 UTC, about `test:e2e` (below). `test:e2e` did not pass here. The step's check in the gate is now `node autobuild/steps/ts6b-checks.mjs floor`, which is ok; `node tools/accept/run.mjs --floor` is unchanged and still exits 1 for `test:e2e` alone. `suites` is ok. The orchestrator changed the checks between the two attempts (docs/DECISIONS.md, last TS6BS15 line); this step changed none.

## Lines

registry: limit raised | from 36 s to 45 s | measured 29.7 s

kpi:k1: missed on time, complete run passed | stopped at 240 s | complete in 301 s | 4917 cases, 0 failed

kpi:k2: missed on time, complete run passed | stopped at 100 s | complete in 98.2 s | 26275 of 26275 matrix cases pass, 0 fail

test:e2e: missed on time, GitHub's browser jobs passed | stopped at 2400 s | reached test 255, no failure in the recorded end | GitHub's run 52764723614

`test:e2e` is never a pass. Its record keeps only the last lines (tests 249 to 255), so whether an earlier test failed cannot be seen from it; the proof that every test passes is GitHub's run (browser (1) to (3), first try). This morning it took 2,279.7 s for 262 tests here; main's own record is 2,331 s for 266 tests (figure from the coordinator). No limit raised, no second run.

migrate-all: outside the core list | ERP_SLOW_TESTS=1 pnpm test packages/db/test/migrate/targets.slow.test.ts packages/db/test/migrate/all.slow.test.ts packages/db/test/migrate/versions.slow.test.ts packages/db/test/migrate/owner-lists.slow.test.ts packages/db/test/generated/registry.slow.test.ts | 67.1 s, 83 passed | slowest recorded run (first attempt's strict run, 30 December, before main 37dc321c4c, 2f26226093 and 0a1f28e748 were joined), needs 101 s; today's run of 30 December took 65.1 s (83 passed), needing 98 s; the list is 12554 s core and 15809 s with the extras; lowering every limit as far as allowed leaves 12505 s, so it is over by 6 s with api-keys:safety at its slowest run 29.5 s, by 2 s with the check's older 27.1 s; registry's raise takes 9 s of the room

hosts: outside the core list | ERP_SLOW_TESTS=1 pnpm test packages/db/test/hosts tools/neon-mock tools/db/create.test.ts tools/db/create.slow.test.ts packages/db/test/registry/no-leak.test.ts packages/db/test/registry/no-leak-commands.slow.test.ts | 100.5 s, 378 passed | slowest run, today 30 December (first attempt 94.8 s), needs 151 s; the list is 12554 s core and 15809 s with the extras, and the limits can free at most 49 s

registry's 29.7 s came from the clean-up after a stopped K1, but the suite was really stopped at 36 s there; today it took 13.8 s alone. `hosts` and `migrate-all` are "not in the acceptance run yet" (for docs/BUILD_REPORT.md and the pull request's text).

sleep: not in the acceptance run yet (TS6C-3) | pnpm test packages/jobs/test/sleep.test.ts packages/jobs/test/sleep-others.test.ts | 26.4 s, 33 passed

worker-registry: not in the acceptance run yet (TS6C-3) | pnpm test packages/jobs/test/registry-databases.test.ts packages/server/test/isolation/registry-worker.test.ts | 17.8 s, 31 passed

backup-registry: not in the acceptance run yet (TS6C-3) | pnpm test tools/backup/test/registry.test.ts | 12.1 s, 9 passed

packages/db/test/contract/sql-isolation.test.ts: not verified in split mode (fails by time there on main too, TS6A-F5)

The split run leaves out packages/server-admin/test/fleet/stack.slow.test.ts as every `*.slow.test.ts`: it fails in split mode (TS6B-F29) and passes with one database (3 tests, 30 December 2026).

`node autobuild/steps/ts6b-checks.mjs split packages/server/test/health/ready-route.test.ts` printed "ts6b split: ok, 1 test files pass on three databases": no case red.

## Done when

- Line of item 8: above. GitHub's run read by `gh api`: conclusion success, head ba836a421a, every job success but `migrate` and `deploy` (skipped).
- `node autobuild/steps/ts6b-checks.mjs suites`: "ts6b suites: ok, every suite of the step is recorded as passed, migrate-all and hosts outside the core list by the report's line; 12554 s core, 15809 s with the extras" (the words "recorded as passed" are the check's; `test:e2e`, `kpi:k1` and `kpi:k2` stay `fail` in the record).
- `node autobuild/steps/ts6b-checks.mjs floor`: "ts6b floor: ok, every browser suite meets its floor, but test:e2e, missed on time as the report says"
- `ts6b-checks.mjs fullrun TS6BS15a`: "ts6b fullrun: ok, GitHub's run 52764723614 passed on this code (order 1031)".
- `pnpm kpi:k1 --gate`: exit 0, "K1: 0 leaks (4917 cases, 0 failed; 164/164 tables, 360/360 procedures, 83/83 jobs)". `pnpm kpi:k2 --gate`: exit 0, "K2: 100% (26275 of 26275)".
- `node tools/checks/kpi-log.mjs KDB3`, `KDB4`, `KDB10`: "kpi-log ok" each.
- `node tools/accept/run.mjs --floor` (unchanged): exit 1, "test:e2e: result is fail, not pass", nothing else (`test:a11y` 63 passed).
- Files of `migrate-all`: 5 files, 83 passed, none skipped. Files of `hosts`: 20 files, 378 passed, none skipped. Run by their commands of item 1, not through `ts6b-checks.mjs tests`.
- `ts6b-checks.mjs frozen`: "ok, every frozen contract file is reviewed"; `accept:run --only frozen:reviewed --strict`: pass.

## Suites measured anew (30 December 2026, UTC)

| Suite | Result | Seconds (limit) | At | Count |
| --- | --- | --- | --- | --- |
| test:e2e | fail, timedOut | 2400.2 (2400) | 14:38 | reached 255 |
| test:a11y | pass | 541.6 (566) | 14:47 | 63 passed |
| kpi:k1 | fail, timedOut | 240.1 (240) | 14:51 | |
| kpi:k2 | fail, timedOut | 100.1 (100) | 14:52 | |
| kpi:k4 | pass | 228.7 | 14:56 | |
| e2e-gate:reviewed | pass | 0 | 14:56 | |
| regions-guard | pass | 44.6 (88) | 14:58 | |
| regions-signup | pass | 22.1 (41) | 14:58 | |
| registry | pass | 12.3 (45) | 14:59 | |
| kpi:k3 | pass | 43.5 | 15:06 | |
| kpi:k5 | pass | 47.2 | 15:07 | |
| kpi:k6 | pass | 163.9 | 15:10 | |
| kpi:k7 | pass | 15 (40) | 15:11 | 70 of 70 |

Run a second time, by `--only`, because the clean-up of K1's and K2's tenants in the global setup used up the limit:
- `registry`: stopped at 45 s in the strict run (global setup 35.8 s, 266 stale tenants), then pass in 12.3 s.
- `kpi:k7`: stopped at 40 s after K1, K2, K3, K5 and K6 (global setup 18.9 s, 144 stale tenants), then pass in 15 s.

The strict run ended with exit 1 (`test:e2e`, `kpi:k1`, `kpi:k2`, `registry`). `node tools/checks/report.mjs` is expected red before TS6BS16 and was not run.

## Time budget

Sums before: 12,545 s core, 15,800 s with the extras. After: 12,554 and 15,809 (112 suites). Only `registry` changed (36 to 45). The coordinator accepted this list and committed it (ba836a421a); .tmp/ts6bs15/list-changed holds the reason it differs from the brief's expected list.

First runs today: `registry` 13.8 s, `regions-guard` 52.2 s (limit 88; 79 needed).

| Suite | Limit (unchanged) | Measured today (s) | 1.5 times the slowest on record |
| --- | --- | --- | --- |
| `blocks:chat` | 30 | 13.4 | 21 |
| `regions-messages` | 20 | 3.6 | 6 |
| `frozen:reviewed` | 15 | 3.6 | 6 |
| `hosting` | 45 | 33.6 | 51 (over its limit; only registry and regions-guard may be raised) |
| `portal:containment` | 25 | 13.4 | 21 |
| `api-keys:safety` | 50 | 23.5 | 45 (29.5 s, first attempt) |
| `sso:library-facts` | 30 | 5.1 | 26 (17.0 s) |
| `webhooks` | 120 | 46.7 | 116 (77.3 s) |
| `billing-stage:matrix` | 60 | 43.4 | 83 (55.3 s, first attempt, after K1) |

## KPIs

| KPI | Reading | Target | Verdict |
| --- | --- | --- | --- |
| K1 | 0 failed of 4917 | 0 leaks | met; not met on time in `accept:run` |
| K2 | 26275 of 26275 | 100 % | met; not met on time in `accept:run` |
| K3 | list p95 40.9 ms; grouped total 630.6 ms; index ready before and after | 300 ms; 1000 ms | met |
| K4 | 0 failed of 5113; 1534 jobs, 0 lost, 0 twice; latency p50 4649, p95 8560 ms | 0 of at least 5000 | met |
| K5 | signup 8.16 s; provisioning 1.54 s | 60 s; 5 s | met |
| K6 | navigation p95 127.5 ms; shell 341.16 kB | 150 ms; 350 kB | met |
| K7 | 70 of 70 | all fixtures | met |
| KDB3 | 12 of 12 ok; gate exit 1 with one behind; 19.3 s | all ok; exit 1 | met |
| KDB4 | local 1.7 s; Neon stand-in 2.4 s | under 60 s | met |
| KDB10 | 0 found; 203 command runs and 16 observed calls | 0 | met |
| Browser | stopped at 2400 s | 100 % | not met on time (GitHub's run passes) |
| Accessibility | 63 of 63 | 100 % | met |

Not worse than before (baselines b069e2035, 5067f0a71, 13d894911, 5656e4d24a; the step began with K3 25.7/488, K5 5.38/0.98, K6 81.9/348.3, main 37dc321c4c's K6):

- K3 list 40.9 against 86.5, 50.6, 50.6, 25.7: **worse than 25.7**. Grouped 630.6 against 912.9, 821.5, 821.5, 488: **worse than 488**.
- K5 signup 8.16 against 7.86, 7.27, 7.27, 5.38: **worse than all four**. Provisioning 1.54 against 1.38, 1.43, 1.43, 0.98: **worse than all four**.
- K6 navigation 127.5 against 139.4, 56.6, 104.1, 94 (and 81.9): **worse than 56.6, 104.1, 94 and 81.9**. Shell 341.16 kB against 319.4, 325.57, 344.85, 348.26 (and 348.3): more than the first two, less than the others. The shell's growth came with main, not with this track; the targets stand.
- K7 70 against 69, 70, 70, 70: not worse. K1 4917 cases (4905 before) and K2 26275: none missing.
- K3, K5 and K6 ran in one go right after the K1 and K2 gate runs (load average 8.5 at the start), which may have slowed them; the baselines of 5656e4d24a may be from another machine. All meet their targets.

## The join (from TS6BS13a and TS6BS13b)

The first five files were run again today: 5 files, 69 passed.

| Row | Proof: file | Case |
| --- | --- | --- |
| Q31.42, Neon serves `na` | packages/db/test/hosts/regions.test.ts | "answers Frankfurt for eu and Virginia for na, and knows no other" |
| Q31.42, refused region | packages/db/test/regions/add-database.test.ts | "%s is refused, not repeated, and leaves no row"; "is refused by the command too, in one line" |
| A tenant of `na` made and served in its region | packages/server/test/isolation/regions.test.ts | "regions: a na signup is provisioned in a na database and on the na project, and no table of main names its tenant"; "regions: every procedure on the address of an eu tenant is 404 in the na app, with its session too, and asks no database for it" |
| Q31.43, one role check | packages/db/test/regions/role-safety.test.ts | "checks the sealed credential of the databases it serves, and none of another region"; "refuses a table owner and a role that bypasses row security" |
| Q31.43, one way to a regional database | tools/db/test/regions-target.slow.test.ts | "pnpm db:migrate --target regions --all takes na1 too, through its sealed credential"; "the process of each region reaches its database: na1 by the sealed credential only" |
| Q31.44, the lists stay apart | packages/db/test/regions/local-databases.test.ts (in `regions-guard`) | "names the databases of the served regions, from the registry"; "leaves out a named one of another region; one without a row stays in the control plane" |
| Q31.47, CI fixtures | tools/checks/fixtures/ci-workflow/deploy-* (11 folders) | `node tools/checks/ci-workflow.mjs`: ok; the fixtures' own run (`check:selftest`) is in GitHub's run and the TS6BS13a report, not repeated here |
| Q31.49, isolation on the joined code | `kpi:k1`, `kpi:k2` | 0 leaks of 4917; 26275 of 26275 |

Deviations:
- TS6BS15 ended BLOCKED by a mistake in the plan's split command, not by a reading; this step (TS6BS15a) is the same step with the corrected command. Nothing was measured again and no long run was started. The four attempts of TS6BS15 and what stopped each: the check for `test:e2e`; main's packages/server/test/isolation/not-compared.test.ts (TS6B-F28); the slow file in the split command (formulas.slow.test.ts, which vitest leaves out without ERP_SLOW_TESTS=1, so "no test file ran"); and the attempt that was given back.
- Attempt 2: no reading was made again; only `ts6b-checks.mjs suites`, `floor` and `fullrun TS6BS15` were run (and `run.mjs --floor`, which runs no suite, to confirm what it still says).
- `test:e2e` stopped by its time is reported by the coordinator's line, not as BLOCKED (coordinator's decision, 30 December 2026, 15:09 UTC).
- The brief expects `migrate-all` in the list and lowered limits. Today's slower runs leave no room; nothing was lowered. The coordinator accepted the list.
- The `migrate-all` line carries the slowest recorded run (67.1 s, first attempt), not the wall time of today's run (65.1 s), on the coordinator's instruction; both are in the line.
- `kpi:k7` was run a second time (above). The first K3, K5, K6, K7 chain ran right after the gate runs.
- The KDB10 counts were taken with temporary copies of the two no-leak test files (a counter line in each helper) in packages/db/test/registry/, run once and deleted; `git status` shows no change under packages/ or tools/.

Skipped:
- The live check of Neon: `pnpm test:live neon` (no account here; `NEON_API_KEY` unset in every command). TS6BS16 writes the docs/HUMAN_TODO.md line.

Existing code: nothing to search for; this step writes no code.
