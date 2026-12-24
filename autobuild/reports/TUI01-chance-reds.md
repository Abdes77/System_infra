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
