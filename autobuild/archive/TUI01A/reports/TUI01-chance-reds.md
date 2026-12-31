# TUI01S05: tests red in its full runs, 24 December 2026

One tree (S05 on 03c3a6f30), no source change between the runs, one container with 4 CPUs. Every file passed when run alone once after run 3 (from the builder's report). Durations and messages are read from the logs of the runs.

| Run | Test | Took | Limit | Failed on |
|---|---|---|---|---|
| 1 | server `assistant-files/procedures`: every file that is not the caller's own free upload is NOT_FOUND | 5,012 ms | 5 s | time |
| 1 | server `isolation/knowledge-playbooks`: TKNW2 attack 9 | 5,012 ms | 5 s | time |
| 1 | the same file: TKNW2 attack 10 | 329 ms | 30 s | **an answer**, right after attack 9 timed out: the state of all tenant tables changed while the runner ran (`jobs.due` 265 to 271 rows, `tenant.audit_log` 251 to 257, `tenant.inbox_lead_state` 14 to 15, and more) |
| 1 | server `isolation/reports`: T10B case 3 | 5,017 ms | 5 s | time |
| 1 | server `limits/import-job`: writes a file in several slices | 5,009 ms | 5 s | time |
| 1 | the same file, three cases after it: one slice stops at the time; a row the store refuses; an importer without the right to create deals | 848, 557, 593 ms | 5 s | **an answer**, right after the case above timed out: `[]` for `['done']` |
| 1 | server `procedures/access-t12d-flow`: 4. the member reads without the tagged field | 5,021 ms | 5 s | time |
| 1 | server `sso/connections`: the job ends the tenant's own single sign-on sessions | 5,022 ms | 5 s | time |
| 1, 2 | server `inbox/ai/kpi`: KINB9 | 25,524 and 24,652 ms in all | p95 8 s, not reached | **an answer**: 0 of 10 `again` outcomes, not the p95 |
| 2 | server-admin `plans/billing-policies`: edits default with the values it has | 70 ms | 5 s | **an answer**: the list of all plans changed between two reads |
| 3 | db `resolve-tenant-domain`: `beforeAll` (7 tests skipped) | over 10 s | 10 s | time |
| 3 | server `isolation/inbox`: TINB2 attack 12 | 5,055 ms | 5 s | time |

What the four failures on an answer mean (read from the logs, not proven by a run):

- **Attack 10, import-job:** each stands directly behind a case of its own file that was cut off by its time limit and whose work was probably still running. No row of another tenant was returned to anybody in them. That the cut-off case wrote the rows is likely, not shown.
- **billing-policies:** orders 343 and 360: a file beside it adds a plan.
- **KINB9:** the known open finding T09E-F2 ("0 of 10 expected `again` outcomes ... Cause not found"), TADF-close-1 and TIMPD1-F4. It is a missing result, so a slow machine alone does not explain it. Alone, on this tree and on an untouched HEAD, it was red for the p95 (8,113, 8,196, 8,521 ms) and once for the missing outcomes; after a vacuum 3 of 3 green, and 7,908 ms in run 3.

## Run 4 and the machine

- **Run 4:** `pnpm verify` started by the track session at 16:56:53 UTC, ended 17:52:57: **exit 0** in 3,363.9 s; 2,147 files and 84,270 tests passed, 62 skipped, 0 failed. Same code as runs 1 to 3 (compared file by file with the patch saved when it started). Before it all local databases were vacuumed and analyzed; nothing else ran on the machine.
- **The leftover tenants are not the reason here:** `erp_test` held 22 tenants and 1,854 outbox rows after run 3, before any clean-up, and the project's tool found nothing to delete.
- **The machine:** 4 CPUs, Intel Xeon 2.10 GHz; `node` adding 3e9 numbers in one loop, after run 4 with nothing of ours running: 23.1, 24.8 and 26.0 s (load average 2.0 and falling from the run). PostgreSQL's settings are those of the container; none was changed.
- In all: 1 green of 4 full runs on one tree. The step is closed on run 4; the three red ones stay on record.

## The review of S05: full run R1

- **R1**, by the reviewer on the final code of the review, 19:13 to 20:11 UTC: **exit 1**; 84,274 passed, 1 failed: `packages/server/test/inbox/ai/kpi.test.ts` KINB9, on **an answer**: 4 of 10 `again` outcomes (limit 5 s and p95 8 s not the reason). Alone, once, right after: green. The step touches nothing that test runs. Local databases vacuumed before the run.
- By the keeper's rule of 24 December (red only in untouched files, green alone: once more): R2, below.

## KINB9: what the logs show (for the keeper; read from the logs, no cause proven)

The test prints one line, `KINB9 p95 ...`, and only after its replies; in the three runs that failed at line 166 it printed nothing, so the ten conversations' own times are not known.

| Run | `again` | Test took | Finished as file no. (of 2,147) |
|---|---|---|---|
| 1 | 0 of 10 | 25.5 s | 1,449 |
| 2 | 0 of 10 | 24.7 s | 736 |
| R1 (19:13 to 20:11) | 4 of 10 | 21.2 s | 749 |
| 3 | all; p95 7,908 ms | file 34.5 s | 774 |
| 4 | all; p95 7,868 ms | file 39.3 s | 755 |
| alone, 14:42 to 14:45, before the vacuum | all; p95 8,196, 8,521, 8,113 ms | | |

- **Two different failures.** Alone it was over the p95 with nothing missing (these three logs). In full runs it was the missing `again`; there the p95 was never reached. S05's builder also reported one run alone with no `again` at all; no log of it is kept, so a neighbour is not shown to be needed.
- **How busy:** the suite uses all 4 CPUs the whole time. Vitest logs when a file ENDS, not when it starts, so who ran in the same minute is not known exactly. Of the files that took over 4 s and ended from 12 places before KINB9 to 39 after it, these were there in run 2 and R1 and in neither green run: server `isolation/jobs`, `isolation/schedule`, `import-schedules/match`, `workflows/permissions`, `kept-files/cuts`, server-admin `restore/swap`, records `index-plan`. No file was near in all three red runs and in neither green one. Run 1 had other neighbours (`domains/deactivation`, `isolation/connection-uses`, `sso/mix-up`).
- **A guess to test first:** `runJobsUntilIdle` (`packages/jobs/src/testing.ts`) returns when it claims no due pointer of its tenant. If something else claims that tenant's pointers (a pass without `tenantIds`, for example the fleet or cron passes several test files run), or holds their rows at that moment, it returns early with 0 or a few of the 10. 4 of 10 fits a batch taken away in between. To check: at line 166, on a miss, print the rows of `jobs.due` and `tenant.outbox` of the tenant (who claimed them, when).

## R2: the review's code once more

- **R2**, by the track session, 20:13:57 to 21:13:16 UTC, same code as R1 (no source file changed in between), databases vacuumed before it: **exit 1**; 84,274 passed, 1 failed: `packages/db/test/migrate/invalid-index.test.ts`, "a lock timeout during the drop itself is one more attempt, and nothing is recorded", on **time**: 5,043 ms against 5 s. Alone, once, right after: green, 15 of 15. New to this list. S05 changes nothing in `packages/db`.
- KINB9 passed in R2: p95 7,980 ms against 8,000 (nothing missing).
- So each test of the suite was green in R1 or in R2 on the same code, but **no run of the review's final code exited 0**. In all, S05 had 1 green of 6 full runs on this machine. No third run was started.

## Second machine (fresh container, from 21:16 UTC on 24 December)

- 4 CPUs, 15 GB of memory. The loop of 3e9 additions, three times each: at the start, before the set-up, 25.7, 32.2 and 34.5 s; at 21:24, set-up and the side tests done, nothing of ours running, 24.5, 35.3 and 30.5 s. Not faster than the first machine (23.1 to 26.0 s) and less even.
- Disk, `pg_test_fsync -s 2`, one 8 kB write: fdatasync 9,545 per second, open_datasync 14,475 per second. There is no reading of the first machine to compare with.
- **R3**, the review's code of S05 a third time, 21:53:01 to 22:34:03 UTC, alone on the machine, databases vacuumed, without the keeper's repair of KINB9: **exit 0** in 2,461.3 s (the first machine: 3,364 to 3,527 s where recorded); 2,147 files and 84,275 tests passed, 62 skipped, 0 failed; KINB9 p95 6,886 ms, 0 missing, 0 double. So the suite ran faster here although the loop reads slower: the loop does not foretell the suite's time.

## The review of S06 (second machine, 25 December)

- First full run: **exit 1**, one test: server-admin `plans/billing-policies.test.ts:219`, on **an answer**: a plan (`prv...`) made by another file appeared between two reads of the list of all plans (as in run 2 of S05; orders 343 and 360). Alone 3 of 3 green. S06 touches nothing it runs.
- Second full run, same tree: **exit 0** in 2,221.5 s; 2,149 files, 84,304 tests passed. The builder's own full run of S06 was green too.

## The review of S05b (second machine, 25 December)

- First full run: **exit 1**, one test, server-admin `plans/billing-policies.test.ts:219`, on **an answer**, as in the review of S06. Alone 3 of 3 green.
- Second full run, same tree: **exit 0** in 2,600.4 s; 84,318 passed. The builder's own full run was green.
- That test has now made three of this track's full runs red (S05 run 2, S06, S05b), about 40 minutes each time.
