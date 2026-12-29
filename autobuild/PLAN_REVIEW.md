# Review of the plan of TIP8

29 December 2026, round 1. Three critics read the plan: architecture (A), step design (D), model and cost (C). Each finding was checked against the code. 43 findings: 41 applied, one applied but for one sentence (A1), one not applied (C4).

## Architecture

| Id | Finding | Result |
| --- | --- | --- |
| A1 | Jobs must be `records`, not `waits` | Applied in S09b, S10, S11 with the behaviour per stage. **Not taken**: a line for each in `packages/server/src/jobs/accounts.ts`. The head of that file and the check `job-account` say that a new job names its account at `defineJob`; the list is for older jobs. After a reopening nothing writes the pointer again by itself: `pnpm jobs:rebuild --tenant <id>`, a line for the runbook (S19) |
| A2 | Giving roles without `manageMembers` | Applied in S09, S09b; attack in S17 |
| A3 | An admins' role that the company changed | Applied: `adminsRoleFaults` (S03), `systemAdminRoles` (S09), every road (S10); attack in S17 |
| A4 | A lowered pin hides records | Applied: clause in S01, S07, S11, histories in S18 |
| A5 | The repair could fail or change the industry | Applied: S01 (pins cases), S09 (`upgrade`), S11 (six tests) |
| A6 | A base loses `when` in the staff editor | Applied in S14 (seven tests) |
| A7 | `widened` could not be judged as written | Applied in S09 (`installRoleIssues`). Added: roles named in the directory's map or as default roles of a connection count as held, since they are given later without a judgement |
| A8 | Old assignments wake up | Applied in S09. Taken off before the write for users, staff and signup, and listed; kept for a repair. The critic would only list them for staff; taking them off is the stricter rule and loses nothing that was in force |
| A9 | The look after a restore could not work | Applied, first way: `liveConfig` reads the pins before the swap and the restore's event carries `pinsBefore` (S01, S11) |
| A10 | Rollback between version and roles | Applied in S09 (`again:`), S09b (`kill:`), S18. No clause in S01: installing is in no frozen contract |
| A11 | The count could be about other pins | Applied: clause in S01, S07 |
| A12 | A new admins' role by an upgrade | Applied by the job `industry.admins` (S10), tested by upgrade (S10, S12) and rollout (S13). No row for it: the event is written with the version, so a stop loses nothing |
| A13 | A sixth road to becoming an admin | Applied, by the same job; no written limit is needed |
| A14 | Nobody turns rollouts of several layers on | Applied: `LAYER_ROLLOUTS=on` (S13), shown in S15b, lines in the runbook and `HUMAN_TODO.md` (S19) |
| A15 | Direct reads of the table | Applied in S05; three kinds of raw reader are allowed with a reason, `intake-profiles.ts` goes through the door |

## Step design

| Id | Finding | Result |
| --- | --- | --- |
| D1 | `node -e import(…contract.ts)` can never pass | Applied with `tsx` in S01 (it had the same fault), S04, S06; tried |
| D2 | S15 lacks data | Applied: `tenants.get` in S12, `templates.list` and `.get` in S14, with tests |
| D3 | `@erp/config` cannot make the sentence | Applied in S07 (`layerHasDataText`, four callers) |
| D4 | S06 is two steps | Applied: S06 and S07, S07 after S09 |
| D5 | S09 is too big | Applied: S09 and S09b |
| D6 | A stale verify log | Applied to every step, off once the review report exists; tried in a scratch repository |
| D7 | Three static checks in turn | Applied as one command with a log for each; tried: 96 s |
| D8 | The same files twice | Applied: one vitest run per step |
| D9 | Where the `reader:` tests go | Applied in S05 |
| D10 | The matrix cannot reach the server | Applied in S11: two files |
| D11 | Suites missing in the gates of S10 and S14 | Applied |
| D12 | "No line changed" is not checked | Applied by `protect` in S10, S11, S13. `rollouts/schema.test.ts` stays free: it lists all columns, and S13 adds two |
| D13 | S19 contradicts its own work | Applied |
| D14 | The number of refusals | Applied in S03: 20 codes written out, 26 cases |
| D15 | S15 is two steps | Applied: S15 and S15b |

## Model, effort and cost

| Id | Finding | Result |
| --- | --- | --- |
| C1 | KIP3 and KIP4 not measured on the reviewed code | Applied in S19, with a check of the rows |
| C2 | KIP3 breaks at a merge | Applied in S18 (`take-base.mjs`, a seeded company), S19 |
| C3 | A rollout page without resume and cancel | Applied in S15b (12 tests) |
| C4 | S04, S08, S15 on Sonnet | **Not applied.** The chain's rule of 29 December 2026 (Opus builds and reviews) is newer than the table of COORDINATION section 13; each `why` names it |
| C5 | S19 orders the verify first and last | Applied: one order of eight points |
| C6 | "Run them all before the full verify" | Applied in every brief |
| C7 | The same as D8 | Applied |
| C8 | KIP4 three times in S17 | Applied: `--quick` and `KIP4_SEED` while repairing |
| C9 | The reading list of S17 | Applied |
| C10 | The reading list of S19 | Applied with headings and lines of today |
| C11 | Rows that no command writes | Applied: by hand once, in S17, checked |
| C12 | The browser servers start twice | Applied: one call, the time read from Playwright's report |
| C13 | SPEC and plan differ on models | Applied: the outline is the plan's |

# Round 2, 29 December 2026

Two critics: rights, isolation and data (R), buildability and gates (B). 14 findings, all applied. Where round 1 says something else, round 2 holds.

| Id | Finding | Result |
| --- | --- | --- |
| R1 | `tenantAdmins` falls back to the person who pays | Applied in S09, with a test |
| R2 | Installing B gives A's admins' role again | Applied in S09 (`from_version`), two tests; attacks in S17 |
| R3 | Holders that are no members | Applied: `assignedRolesOf` (S09), judged in S09c. Found besides the four named: runs that have not ended (`workflow_runs.principal_role_id`). Left out with a reason in the code: `offline_settings.role_ids`, open invitations, `platform.script_versions.role_id`. A test reads the catalog, so that a new column is not forgotten |
| R4, B3 | A repair could be blocked for good | Applied as decided, in S09, S09b, S09c, S11, with tests in each |
| R5 | An upgrade wakes old assignments | Applied: two functions from S09c, used in S12 and S13; attack in S17 |
| R6 | `industry.admins` gives what the members' road refuses | Applied in S10; attack in S17 |
| R7 | The directory and the limit of roles | Applied in S10; attack in S17 |
| R8 | The table lacks columns | Applied in S09 |
| R9 | A repair after a restore | Applied in S09c (`restored`), S11 |
| B1 | `testing.ts` breaks the import rules | Applied: `src/server/testing.ts` (S04, S14, gate) |
| B2 | The samples are refused | Applied: `refs` in S04, S14, S15; `FEATURE_KEYS` in S03 |
| B4 | The default base after S14 | Applied in S04 |
| B5 | Pins suite 14 or 16 | Applied in S08 |

**S09 had grown past one sitting** and is split. S09 keeps the table, `installLayers`, the roles and the guards, and refuses wherever a changed role is held. The new S09c, right after it, brings the fine judgement, the taking off and the repair. The tests of S09 stay true after S09c. The waiting tracks still need only S09; until S09c they install by staff or signup when a base role changes.

## Warnings of `ab.mjs validate` that stay

S04, S06 and S08 protect files under `packages/config/test/contract/layers/` that do not exist now: S01 and S04 make them, and the later steps may not touch them. Right as they are.

