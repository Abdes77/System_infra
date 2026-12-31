STATUS: DONE

Acceptance of track TS6B, measured on 31 December 2026 (UTC) on commit aca7a329ef (main 833fdb67bb joined), one command at a time with nothing beside it. Nothing was repaired. Two suites did not pass on time here, `test:e2e` and `kpi:k1`; both are told below as missed, never as passed.

Verify: exit 0 by GitHub's run 53010338824 (head aca7a329ef, 31 December 2026)

Read by `gh api`: conclusion success, first attempt, every job success but `migrate` and `deploy` (skipped).

## Lines

registry: limit raised | from 40 s to 45 s | measured 29.7 s

The raise is the earlier one, measured on 30 December. Today the suite took 13.1 s.

kpi:k1: missed on time, complete run passed | stopped at 240 s | complete in 254.5 s | 4917 cases, 0 failed

test:e2e: missed on time, GitHub's browser jobs passed | stopped at 2400 s | reached test 268, no failure in the recorded end | GitHub's run 53010338824

The record of `test:e2e` keeps only the last lines (tests 261 to 268). Whether an earlier test failed here cannot be seen from it. The proof that every test passes is GitHub's run (browser (1) to (3), first attempt). In the first round of the same day, before main 833fdb67bb, the suite ran to its end in 2,345.8 s: 274 passed, 1 failed (`e2e/admin/tenants.spec.ts`, finding TS6B-F31, repaired since). By that count about 7 tests were not reached today.

migrate-all: outside the core list | ERP_SLOW_TESTS=1 pnpm test packages/db/test/migrate/targets.slow.test.ts packages/db/test/migrate/all.slow.test.ts packages/db/test/migrate/versions.slow.test.ts packages/db/test/migrate/owner-lists.slow.test.ts packages/db/test/generated/registry.slow.test.ts | 67.1 s, 83 passed | slowest run on record (30 December), needs 101 s; today 61.3 s, 83 passed, needs 92 s; the list is 12554 s core and 15809 s with the extras; lowering every limit as far as allowed frees 37 s and leaves 12517 s, so it is over 12,600 s by 18 s

hosts: outside the core list | ERP_SLOW_TESTS=1 pnpm test packages/db/test/hosts tools/neon-mock tools/db/create.test.ts tools/db/create.slow.test.ts packages/db/test/registry/no-leak.test.ts packages/db/test/registry/no-leak-commands.slow.test.ts | 100.5 s, 378 passed | slowest run on record (30 December), needs 151 s; today 94.9 s, 378 passed, needs 143 s; the list is 12554 s core and 15809 s with the extras; with 37 s freed it is over 12,600 s by 68 s

By today's run alone `migrate-all` would be over by 9 s (12,517 and 92 s), so it does not fit by that figure either. Both suites are "not in the acceptance run yet" (words for docs/BUILD_REPORT.md and the pull request).

sleep: not in the acceptance run yet (TS6C-3) | pnpm test packages/jobs/test/sleep.test.ts packages/jobs/test/sleep-others.test.ts | 22.5 s, 33 passed

worker-registry: not in the acceptance run yet (TS6C-3) | pnpm test packages/jobs/test/registry-databases.test.ts packages/server/test/isolation/registry-worker.test.ts | 15.5 s, 31 passed

backup-registry: not in the acceptance run yet (TS6C-3) | pnpm test tools/backup/test/registry.test.ts | 11.5 s, 9 passed

packages/db/test/contract/sql-isolation.test.ts: not verified in split mode (fails by time there on main too, TS6A-F5)

`node autobuild/steps/ts6b-checks.mjs split packages/server/test/health/ready-route.test.ts` printed "ts6b split: ok, 1 test files pass on three databases": no case red now (on main three were, TS6A-F5).

packages/server/test/isolation/not-compared.test.ts is not verified in split mode either: two of its cases cannot pass with databases apart, on main as here (TS6B-F28). It passes with one database.

## Done when

- `node autobuild/steps/ts6b-checks.mjs frozen`: "ts6b frozen: ok, every frozen contract file is reviewed".
- `... suites`: "ts6b suites: ok, every suite of the step is recorded as passed, migrate-all and hosts outside the core list by the report's line; 12554 s core, 15809 s with the extras." The words "recorded as passed" are the check's; `test:e2e` and `kpi:k1` stay `fail` with `timedOut` in the record.
- `... fullrun TS6BS15a`: "ts6b fullrun: ok, GitHub's run 53010338824 passed on this code (order 1031)."
- `... floor`: "ts6b floor: ok, every browser suite meets its floor, but test:e2e, missed on time as the report says."
- `node tools/checks/e2e-gate.mjs --reviewed`: "e2e-gate ok: 0 recorded exceptions are reviewed."
- `node tools/accept/run.mjs --floor` (unchanged, runs no suite): exit 1, "test:e2e: result is fail, not pass", nothing else.
- `pnpm kpi:k1 --gate`: exit 0, "K1: 0 leaks (4917 cases, 0 failed; tenant tables covered 164 of 164; tenant procedures covered 360 of 360; tenant jobs covered 83 of 83)". `pnpm kpi:k2 --gate`: exit 0, 26275 of 26275.
- `node tools/checks/kpi-log.mjs KDB3`, `KDB4`, `KDB10`: "kpi-log ok" each.
- Files of `migrate-all`: 5 files, 83 passed. Files of `hosts`: 20 files, 378 passed. None skipped. Run by their own commands, not through `ts6b-checks.mjs tests`.
- `node tools/kpi/k3-ready.mjs` before and after the K3 run: ready, 3003 of 3003 index fields.
- `packages/server-admin/test/lifecycle/stack.slow.test.ts` and `delete-all.slow.test.ts` (the repair of TS6B-F18): 2 files, 15 of 15 passed, 70.8 s.
- `pnpm install`, `typecheck`, `lint`, `check` and a wide test list (313 files, 8,262 cases passed, 4 skipped) on the joined tree: autobuild/reports/TS6BmergeMain833fd.md. Not run again here.

## Suites measured (31 December 2026, UTC)

| Suite | Result | Seconds (limit) | At | Count |
| --- | --- | --- | --- | --- |
| registry | pass | 13.1 (45) | 17:41 | 197 passed |
| regions-guard | pass | 55.7 (88) | 17:42 | 425 passed |
| regions-signup | pass | 23.1 (41) | 17:43 | |
| frozen:reviewed | pass | 3.8 (15) | 17:43 | |
| billing-stage:matrix | pass | 29.1 (60) | 17:43 | |
| regions-messages | pass | 3.8 (20) | 17:43 | |
| portal:containment | pass | 11.2 (25) | 17:43 | |
| blocks:chat | pass | 14.8 (30) | 17:44 | |
| hosting | pass | 27.6 (45) | 17:44 | |
| api-keys:safety | pass | 18.3 (50) | 17:44 | |
| sso:library-facts | pass | 4.6 (30) | 17:45 | |
| webhooks | pass | 39.4 (120) | 17:45 | |
| kpi:k3 | pass | 30.8 (600) | 17:51 | |
| kpi:k5 | pass | 43.5 (60) | 17:51 | |
| kpi:k6 | pass | 158.7 (225) | 17:54 | |
| test:e2e | **fail, timedOut** | 2400 (2400) | 18:34 | reached 268 |
| test:a11y | pass | 552.7 (566) | 18:43 | 69 passed |
| kpi:k1 | **fail, timedOut** | 240.1 (240) | 18:47 | |
| kpi:k2 | pass | 94.3 (100) | 18:49 | |
| kpi:k4 | pass | 215.2 (340) | 18:52 | |
| e2e-gate:reviewed | pass | 0 (10) | 18:52 | |
| kpi:k7 | pass, second run | 10.2 (40) | 18:58 | 70 of 70 |

- **`kpi:k7` failed first.** In the first command of the day's second round it was stopped at 40 s. Its global setup had to clear left-over test tenants first, most likely those of the afternoon's K1 and K2 runs: "global setup: ok in 27.7 s (closed 1334, deleted 206 stale test tenants, 26347 old rows)". The orchestrator read that line in docs/acceptance/suites.json before the second run replaced the entry. After a clean-up it was run once more alone: pass, 10.2 s. The same stop came in the first round (40.1 s).
- The strict run ended with exit 1, for `test:e2e` and `kpi:k1` alone.
- `kpi:k2` passed inside its limit, with 5.7 s left. Its complete run afterwards took 74.1 s. `test:a11y` passed with 13.3 s left.
- `node tools/checks/report.mjs` is expected red until TS6BS16a has added its rows. It was not run.

## Time budget

12,554 s core (cap 12,600) and 15,809 s with the extras (cap 16,200), 112 suites. Floors: `test:e2e` 269, `test:a11y` 67. **No limit, floor or suite was changed in this step.** Against main the track holds these limits, all from earlier steps: `registry` 40 to 45 (raised), `access-delegation` 75 to 73, `logs:slow` 45 to 42, `test:replica` 120 to 95, `rehearse:standby` 130 to 116, `regions-signup` 42 to 41.

| Suite | Limit (unchanged) | Today (s) | 1.5 times the slowest on record | Free |
| --- | --- | --- | --- | --- |
| registry | 45 | 13.1 | 45 (29.7) | 0 |
| regions-guard | 88 | 55.7 | 88 (58.4) | 0 |
| blocks:chat | 30 | 14.8 | 26 (16.8) | 4 |
| regions-messages | 20 | 3.8 | 6 (3.8, today) | 14 |
| frozen:reviewed | 15 | 3.8 | 9 (5.5) | 6 |
| api-keys:safety | 50 | 18.3 | 45 (29.5) | 5 |
| sso:library-facts | 30 | 4.6 | 26 (17.0) | 4 |
| webhooks | 120 | 39.4 | 116 (77.3) | 4 |
| hosting | 45 | 27.6 | 51 (33.6): over its limit | 0 |
| portal:containment | 25 | 11.2 | 29 (19.2): over its limit | 0 |
| billing-stage:matrix | 60 | 29.1 | 83 (55.3): over its limit | 0 |

Together 37 s, not enough for either new suite, so nothing was lowered. The other suites of the check's table have nothing to give.

## KPIs

| KPI | Reading | Target | Verdict |
| --- | --- | --- | --- |
| K1 | 0 failed of 4917; 164 of 164 tables, 360 of 360 procedures, 83 of 83 jobs | 0 leaks | met; **not met on time** in `accept:run` |
| K2 | 26275 of 26275 | 100 % | met, on time |
| K3 | list p95 39.5 ms; grouped total 664.6 ms; index ready before and after | 300 ms; 1000 ms | met |
| K4 | 0 failed of 5111; 1534 jobs, 0 lost, 0 twice; latency p50 3966, p95 9683 ms | 0 of at least 5000 | met |
| K5 | signup 8.08 s; provisioning 1.66 s | 60 s; 5 s | met |
| K6 | navigation p95 100.8 ms; shell 341.96 kB | 150 ms; 350 kB | met |
| K7 | 70 of 70 | all fixtures | met |
| KDB3 | 12 of 12 ok; gate exit 1 with one behind; 10 of 10 cases, 11.6 s | all ok; exit 1 | met |
| KDB4 | local 1.4 s; Neon stand-in 2.2 s | under 60 s | met |
| KDB10 | 0 found; 203 command runs and 16 observed calls (counts of 30 December) | 0 | met |
| Browser | stopped at 2400 s | 100 % | **not met on time** (GitHub's run passes) |
| Accessibility | 69 of 69 | 100 % | met |

- KDB3's 11.6 s is the sum of the ten cases of its `describe` in the log. The 19.3 s of 30 December may have been taken in another way, so the two are not compared.
- KDB10: the test files `no-leak.test.ts` and `no-leak-commands.slow.test.ts` are unchanged since the count of 30 December (`git diff` from ba836a421a and from d38361562e: empty), and all 30 cases passed today. The counts are taken over, not counted anew.

### Against earlier readings

Baselines in this order: main at b069e2035, 5067f0a71, 13d894911, 5656e4d24a. Then this track on 30 December (autobuild/reports/TS6BS15.md).

| Reading | Today | Four baselines | 30 December | Worse than |
| --- | --- | --- | --- | --- |
| K3 list p95, ms | 39.5 | 86.5, 50.6, 50.6, 25.7 | 40.9 | **25.7** |
| K3 grouped total, ms | 664.6 | 912.9, 821.5, 821.5, 488 | 630.6 | **488 and 630.6** |
| K5 signup, s | 8.08 | 7.86, 7.27, 7.27, 5.38 | 8.16 | **all four baselines** |
| K5 provisioning, s | 1.66 | 1.38, 1.43, 1.43, 0.98 | 1.54 | **all five** |
| K6 navigation p95, ms | 100.8 | 139.4, 56.6, 104.1, 94 | 127.5 | **56.6 and 94** |
| K6 shell, kB | 341.96 | 319.4, 325.57, 344.85, 348.26 | 341.16 | **319.4, 325.57 and 341.16** |
| K7 fixtures | 70 | 69, 70, 70, 70 | 70 | none |

- K6 of main 37dc321c4c was 81.9 ms and 348.3 kB: navigation is worse, the shell smaller. The shell's growth came with main, not with this track. The targets stand.
- The baselines of 5656e4d24a may be from another machine. All readings meet their targets.
- **Against the first round of the same day** (before main 833fdb67bb; K3 36.5 and 630.6 ms, K5 7.56 and 1.27 s, K6 96.3 ms and 341.96 kB) K3, K5 and K6's navigation are all worse; the shell is the same. Why was not looked into.
- K4 latency: p50 better than on 30 December (4649 ms), p95 **worse** (8560 ms then).
- K1 4917 and K2 26275 cases, as on 30 December: none missing. K1's complete run took 254.5 s (301 s then), K2's 74.1 s (98.2 s then).
- KDB4: 1.7 and 2.4 s on 30 December: not worse.
- Suites slower than on 30 December: `regions-guard` 55.7 s (52.2 s at most then), `regions-signup` 23.1 s (22.1 s), `test:a11y` 552.7 s for 69 tests (541.6 s for 63), `blocks:chat` 14.8 s (13.4 s), `regions-messages` and `frozen:reviewed` 3.8 s (3.6 s), `test:e2e` stopped again (test 268, 255 then).

## The join (from TS6BS13a and TS6BS13b)

Each file and case was looked up with `grep` in today's tree and is there. "Ran today" names the suite.

| Row | Proof: file | Case | Ran today |
| --- | --- | --- | --- |
| Q31.42, Neon serves `na` | packages/db/test/hosts/regions.test.ts | "answers Frankfurt for eu and Virginia for na, and knows no other" | `hosts` |
| Q31.42, refused region | packages/db/test/regions/add-database.test.ts | "%s is refused, not repeated, and leaves no row"; "is refused by the command too, in one line" | `regions-guard` |
| A tenant of `na` made and served in its region | packages/server/test/isolation/regions.test.ts | "regions: a na signup is provisioned in a na database and on the na project, and no table of main names its tenant"; "regions: every procedure on the address of an eu tenant is 404 in the na app, with its session too, and asks no database for it" | `regions-guard` |
| Q31.43, one role check | packages/db/test/regions/role-safety.test.ts | "checks the sealed credential of the databases it serves, and none of another region"; "refuses a table owner and a role that bypasses row security" | `regions-guard` |
| Q31.43, one way to a regional database | tools/db/test/regions-target.slow.test.ts | "pnpm db:migrate --target regions --all takes na1 too, through its sealed credential"; "the process of each region reaches its database: na1 by the sealed credential only" | yes: run after the rest, 9 of 9 in 17 s |
| Q31.44, the lists stay apart | packages/db/test/regions/local-databases.test.ts | "names the databases of the served regions, from the registry"; "leaves out a named one of another region; one without a row stays in the control plane" | `regions-guard` |
| Q31.47, CI fixtures | tools/checks/fixtures/ci-workflow/deploy-* (11 folders) | `node tools/checks/ci-workflow.mjs`: ok; the fixtures' own run is `check:selftest`, part of `pnpm check` | the check: yes; the fixtures: in the merge report's `pnpm check` |
| Q31.49, isolation on the joined code | `kpi:k1`, `kpi:k2` | 0 leaks of 4917; 26275 of 26275 | yes |

## For the keeper's list

- **TS6B-F30** (low, open, main's own): packages/server-admin/src/lifecycle/alert-rules.ts:500. The alert `deletion_stuck` (rule at line 470) asks for `o.state = 'queued'` only. A deletion that stays `running` because its slices keep answering `more` is told to nobody. Repair: look also at a running deletion whose checkpoint is old.
- **TS6B-F32** (low, open, autobuild/FINDINGS.md:988): four small points of the role check (packages/db/src/role-safety.ts:110, the one limit of 10 s; region-sweep.ts; registry.ts), each failing closed. Points (a) to (c) are in main as well.
- TS6B-F28 (autobuild/FINDINGS.md:954) and TS6B-F29 (:955): tests of main that cannot pass in split mode.
- `kpi:k7`, like `registry` on 30 December, can be stopped by its limit for no other reason than the clean-up after K1 and K2.
- `hosting`, `portal:containment` and `billing-stage:matrix` have limits under 1.5 times their slowest run.

## Not verified

- Whether a test before number 261 of `test:e2e` failed on this machine, and the tests after 268 here. GitHub's run passed them all.
- The split run over the track's folders: it is the gate's. Only ready-route was run in split mode. `sql-isolation.test.ts` and `not-compared.test.ts` are left out of it.
- packages/server-admin/test/fleet/stack.slow.test.ts, which fails in split mode (TS6B-F29), was not run today.
- The count of commands and calls behind KDB10 was not made again.
- Anything at a real Neon project or a real host.

Deviations:
- The report was written after GitHub's run had ended, so the `Verify:` line names it at once and was never "open".
- `kpi:k3`, `k5`, `k6` ran before the strict run and `kpi:k7` first with the short suites and then alone, not all four in one command. K1's and K2's left-over tenants are the reason to put them first.
- `frozen:reviewed` ran by `--only` without `--strict`; it passed.
- docs/KPI_LOG.md holds rows of the first round under the same step id (31 December: K4, KS2, two of K3, K5, K6). The last row of each KPI is the one that counts.

Skipped:
- The live check of Neon: `pnpm test:live neon` (no account here; `NEON_API_KEY` unset). TS6BS16a writes the docs/HUMAN_TODO.md line.

Existing code: nothing to search for; this step writes no code.
