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
