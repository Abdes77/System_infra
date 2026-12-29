STATUS: DONE

Verify: exit 0 in 5148 s

The rule about the account is in packages/server-admin/src/experiments/propose/tenants.ts (`tenantNow`, `routeNow`) and one condition in `askTenant` of propose/runner.ts. No repair for TAB2 or `main` was needed in our files. Attempt 2 changed no code: it checked the work of attempt 1 against the brief, ran the gate's commands again and wrote this report.

What happened to attempt 1: the gate refused it because autobuild/steps/tab4-checks.mjs and autobuild/steps/tab4-verify.sh were changed (the time limit of a full verify, 5,400 s to 10,800 s, and its comments). The track session says that it made that change, not the builder. Both files are restored and have no diff to HEAD. The gate also removed the report of attempt 1.

The full verify above:
- The track session ran it, not I. It is recorded in autobuild/reports/TAB4M2.verify.json; its log is .tmp/tab4/verify-TAB4M2.log: `Test Files 3224 passed | 39 skipped (3263)`, `Tests 144139 passed | 86 skipped (144225)`, `VERIFY-END exit 0 in 5148 s`.
- It ran while the longer limit was in place. 5,148 s is below the original 5,400 s, so the limit had no part in the result, and the limit is the only thing those two files differed in.
- It saw exactly this code: I worked out the id of the code anew and got the recorded one, 786ff421b8f8c021e5c250bfa8b44bcb1a0513da.
- An earlier full run, in attempt 1, was ended by the limit at 5,400 s (exit 124), without a failed test until then according to that attempt's report. Its record has been replaced.

TAB2 head: 44bf6a0d121e5c384ce113961b9c397b1ea07009

Condition: holds.
- In `main`: 44bf6a0d1 is an ancestor of `origin/main` and of 6e466b920. `node autobuild/steps/tab4-checks.mjs needs TAB2`: `TAB2 merged`; `… condition TAB2 44bf6a0d1…`: `TAB2 may be merged at 44bf6a0d1…`.
- No review of TAB2 was dropped, so nobody had to make up for one: all 14 steps with a planned review in autobuild/archive/TAB2/plan.json are `applied` in autobuild/archive/TAB2/state.json.
- The review of the merge c043bd9f1, autobuild/archive/TAB2/reports/TAB2-merge-main.review.md, ended "Changes needed" (finding 1: the baseline of revenue loses everybody who never paid). Commit f16dd8a2f repaired packages/server-admin/src/experiments/baseline.ts and is in `main`. It is the only non-merge change of that file since c043bd9f1.
- autobuild/archive/TAB2/reports/TAB2-merge-repairs.review.md names f16dd8a2f in its title and says "Passed. No high and no medium finding" (three low ones). It says of the medium finding that it is repaired.

Merged files: the conflicts were worked out again with `git merge-tree` on the parents of each merge. They are those of the two merge reports, plus autobuild/kpi.json in the first, which that report names below its table.
- c4d5f577a (TAB2), both sides kept unless said otherwise:
  - autobuild/kpi.json: main's
  - docs/DECISIONS.md, docs/KPI_LOG.md: main's, then ours
  - packages/api-contract-admin/src/contract.ts, packages/api-contract-admin/test/contract.test.ts: both lists, seven and seven procedures
  - packages/db/src/tenant-tables.ts, packages/db/test/client-role.extras.json, packages/db/test/tenant-rows.ts: `experiment_totals` and `experiment_proposals`
  - packages/db/test/tenant-tables.test.ts: `keep` 71 and 66
  - packages/server-admin/src/audit.ts, packages/server-admin/src/experiments/index.ts, packages/server/src/experiments/index.ts, packages/server/test/experiments/kinds.test.ts: unions
  - packages/server-admin/src/experiments/walk.ts: main's, with our `export` before `FEATURE`
  - packages/server/src/experiments/tenant-store.ts: main's code, our comment
  - packages/server-admin/src/fleet/alert-rules.ts, packages/server-admin/src/fleet/locales/en.json, packages/server-admin/test/fleet/alert-rules.test.ts, packages/server-admin/test/lifecycle/alert-rules.test.ts: all rules, 15 and 22
  - packages/server-admin/test/experiments/permissions.test.ts: main's file with our four procedures, fourteen in all
  - packages/server-admin/test/gate/gate.test.ts, packages/server-admin/test/tenant-access/logged.test.ts: unions
  - packages/server/test/isolation/experiments.test.ts: main's helpers, rows of both tables, five tables attacked
- 631c1fa58 (`main`), both sides kept:
  - docs/ARCHITECTURE.md: main's two new rows, and our procedures in the rows `tests_read` and `tests_write`
  - docs/DECISIONS.md, docs/KPI_LOG.md: main's, then ours
  - packages/db/test/tenant-tables.test.ts: `keep` 73 and 68; the other counts are main's
  - packages/server-admin/test/fleet/alert-rules.test.ts 16, packages/server-admin/test/lifecycle/alert-rules.test.ts 26
  - packages/server/src/ai/tasks.ts, packages/server/test/ai/tasks.test.ts, packages/server/test/ai-eval/cli.ts: `intake.extract` and `experiments.propose`

No line lost: a script compared, for every file that both sides changed (33 and 31, not only the conflicts), the lines each side added since the merge base with what the merge holds. The lines missing from a merge are counts and titles that were added up, comments and lists that were joined or wrapped anew, one loop rewritten for both tables (packages/server/test/isolation/experiments.test.ts), and our K1 line of autobuild/kpi.json. For the three hand-merged test files of isolation, permissions and tenant access, and for walk.ts, tenant-store.ts, alert-rules.ts and index.ts of packages/server, I also read the diff to main's parent. No case, entry or rule is missing.

Merged by hand:
- c4d5f577a, isolation, permissions or the guard: packages/server/test/isolation/experiments.test.ts, packages/server-admin/test/experiments/permissions.test.ts, packages/server-admin/test/tenant-access/logged.test.ts, packages/server-admin/src/experiments/walk.ts, packages/server/src/experiments/tenant-store.ts, packages/server/src/experiments/index.ts, packages/server-admin/src/experiments/index.ts, packages/server-admin/src/audit.ts, packages/api-contract-admin/src/contract.ts, packages/server-admin/src/lifecycle/export-columns.ts, docs/ARCHITECTURE.md (the rows of `staff_access`), packages/db/src/tenant-tables.ts, packages/db/test/client-role.extras.json, packages/db/test/tenant-tables.test.ts, packages/server-admin/test/gate/gate.test.ts, packages/api-contract-admin/test/contract.test.ts
- 631c1fa58: packages/db/test/tenant-tables.test.ts, docs/ARCHITECTURE.md (the table logged.test.ts compares with)

Frozen: none

Plan changes needed: no name, parameter or member differs; one number of the plan does.
- Compared with the code: `reportOf`, `reportAndFigures`, `baselineOf`, `putPlatformTotals`, `draftForecast`, `startForecast`, `tenantReportOf`, `tenantReportAndFigures`, `tenantBaselineOf`, `putTenantTotals`, `TestReport`, `reportFrom`, `StoredFigures`, `storedReport`, `TestKind`; also `StoredForecast`, `ReadingInput`, `TotalRow`, `figuresOfTotals`, `figuresOfSample`, `forecastOf`, `isRevenueGoal` and `answerOf`, which TAB4S03c, TAB4S03d, TAB4S06a and TAB4S06b quote.
- Every later step with a full verify: autobuild/steps/TAB4-common.md says it takes about 60 minutes and is ended after 90. It takes about 86 now (5,148 s), 252 s below the limit in autobuild/steps/tab4-checks.mjs (`VERIFY_LIMIT_S`), and one of the two recorded runs of this step was cut off. The track session has to raise that limit between two steps, or good runs will be cut off again.

Done when:
- The merges, the condition and the comparison: the lines above.
- tenants.test.ts, among the 6,447 tests below:
  - `restricted` (20 days) and `shut` (40 days) stand in `ENDS`, so each runs before the turn, while the figures are read and while the model is held. Each asserts what `billing_stage` says before it goes on.
  - `past_due` (5 days) and `ok` run through one case: asked, and the written proposal goes on.
  - `shut`: the lost question is closed as `lost` with its dollar, the written one is unchanged, and the kind is not even asked for its subjects. Paid again, the next turn asks and the written one goes on.
  - One case more: a stage that cannot be read ends the turn with one failure, no question and no row changed.
  - Attempt 1 reports that the cases see the fault: without the condition in `routeNow` 4 cases failed, without the one in `askTenant` 1. Not repeated in attempt 2.
- Run again in attempt 2, each exit 0:
  - `pnpm db:migrate`, `--target test`, `--target split`: `ok, 0 file(s) applied`
  - `node autobuild/steps/tab4-checks.mjs tests packages/server/test/experiments packages/server-admin/test/experiments packages/db/test packages/experiment-rules`: `6447 tests passed, with every story, attack and count asked for`
  - `pnpm kpi:k1 --gate`: `K1: 0 leaks (4563 cases, 0 failed; tenant tables covered 156 of 156; tenant procedures covered 349 of 349; tenant jobs covered 77 of 77)`; its line is in autobuild/kpi.json
  - `node tools/checks/frozen.mjs --reviewed`: `frozen ok: 54 frozen files match the manifest and are reviewed`
  - `node tools/verify.mjs --only typecheck` (from the cache), `--only lint`, `--only check`: `verify: ok` each
- One full `pnpm verify`: above. The gate's `verified` and `report` read this file, so they were not run after it was written.

Rule 14: nothing generic is implemented, so no package was searched for. Used from the repository: `accountOpen` of `@erp/jobs`, `platformApi('admin').billing_stage`. TAB3's 22f932ed8 was read for the form; nothing of it is imported.

Settled details:
- The runtime and the stage are read one after the other, the stage only for an active tenant. A tenant deleted between the two reads ends its turn as a failed read.
- A stage that cannot be read after the answer came back goes the way of any failed read there: tried once more, then the version is given up as `failed` with its true cost.
- The day's turn of a tenant whose account is not open is used up. After it has paid, it is asked for at its next turn, at most a day later.

For later steps:
- `TenantNow` is `{ hasTests, isAccountOpen, route }`; `tenantNow(tenantId)` is null for a tenant that is gone or not active; `routeNow(tenantId, kind)` is null too while the account is not open. TAB4S05c asks `isAccountOpen` before the draft and before the start.
- `tidy` runs in every stage, so `declineExpired` (TAB4S04a, TAB4S05c) needs nothing for it.
- Tests: `overdue(tenantId, days | null)` in propose/tenant-support.ts sets or clears the overdue payment; `tenantFaults.stage` in propose/tenant-faults.ts makes the billing stage of a tenant unreadable (a map from tenant to error).

Findings:
- packages/server-admin/test/experiments/baseline.test.ts:131 and :461 (TAB2) insert signups with the plan `testing`, which `createTestTenant` makes when it is missing (`TEST_PLAN`, packages/db/src/testing.ts). Attempt 1 saw 8 cases fail on `signups_plan_key_fkey` in a run of a part of the files right after erp_test had been rebuilt, before any file had made a tenant; alone, in the gate's run and in the full run the file is green. Not changed: it is TAB2's.
- Read in the code, not tried: `tenantNow` takes the features of `tenant_runtime` and does not take away what a running trial's offer switches off (`trialFeaturesOff`, see `jobFeatures` in packages/jobs/src/account.ts). A tenant on a trial whose offer switches off `experiments.core` would still be asked for. The brief does not ask for it. To be settled before TAB4S05c starts tests for tenants.

Deviations:
- The full `pnpm verify` was run by the track session and not repeated in attempt 2, on its word and because the code is the same.

Skipped: none. No request went to a real model.
