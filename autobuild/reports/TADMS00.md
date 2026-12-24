STATUS: DONE

# TADMS00 · The free half together

Built in lane 1: no `save` and no line about the full run; both are the orchestrator's (`/var/tmp/tadm-lanes/RULES.md`). The work is uncommitted, on the base `46b288215` with the reviewed steps 05a, 06a, 12a, 05b, 11a and 13b. The review of 05c was still going; 4126 here is the file that lane 5 had when I last compared them.

**Three migrations of earlier steps changed (the third, `4123_ads_daily_look.sql` of TADMS05b, by the review: see `TADMS00.review.md`): `packages/db/migrations/platform/4121_ads_slots.sql` (TADMS04) and `4122_ads_tasks.sql` (TADMS05a).** Every database that holds the earlier files refuses the new ones and must be made new, or have 4121 to 4126 undone. I did that only in lane 1's `erp_test` and `erp_dev`. 4123 was the reviewed file when I ended.

| File | sha256 now | before |
| --- | --- | --- |
| 4121 | `b770d2119d9c288f697435038e8f0b1a554b5491ea004603005ff4ee6967099c` | `2f2883bf5115…` |
| 4122 | `2eb5415675ca1b8feac61eb6916ed112f9a33422b2607b431dc3b817c19c8e7b` | `956b0b54107d…` |

The fault: a value that breaks a check of the table made PostgreSQL print the whole row in the error's detail ("Failing row contains ..."). Exactly these four functions changed; each now tests the form of its values before it looks for a row or a tenant, and refuses with `23514` and a message that names no row:

| Function | What it showed | Checked now |
| --- | --- | --- |
| `ads_slot_used` (4121) | the stored slot: its id, the tenant, the account, instants, needed money | account id, parent, currency, time zone |
| `ads_slot_extra` (4121) | only the new row with the caller's values and an unused id | the same four, and the platform; a null platform is `22004` (was `23502` with the row) |
| `ads_task_put` (4122) | only the new row, as above | platform, for whom, code, params, subject |
| `ads_task_end` (4122) | the stored task: its id, params, instants | the answer |

- No signature, table, right or lock changed, and calls with right values get the same answers.
- **Calls with a wrong value can now get another answer:** they are refused also where nothing would have been written. `ads_slot_used` said false for a tenant without a place and true where the stored currency stood already; `ads_task_end` said false without a task. This is meant: otherwise the error tells who has an account, as the review of TADMS05b found for `ads_need_put`.
- The other functions of 4121 and 4122 have no such fault: `ads_slot_take` tests the platform itself and writes only instants and a flag, `ads_slot_free` writes only an instant, the rest write nothing.

## Done when

All on the final code, in one background run (the last three commands side by side).

- `T`, fleet and deletion tests: `tadm-checks.mjs tests packages/server/test/advertising/managed packages/server-admin/test/fleet packages/server-admin/test/export-delete`: 37 files, 837 tests passed, exit 0.
- `pnpm test packages/db`: 112 files, 3226 tests passed, exit 0. Both `db:migrate` commands a second time on the new databases: `0 file(s) applied`.
- `pnpm kpi:k1 --gate`: exit 0. `pnpm kpi:k2 --gate`: exit 0. Beside the reading at the plan commit (`b6c322195`, its `autobuild/kpi.json`):

| | Plan commit | Now |
| --- | --- | --- |
| K1 | 0 leaks, 2510 cases, 0 failed; tenant tables 96 of 96, procedures 225 of 225, jobs 49 of 49 | 0 leaks, 2591 cases, 0 failed; tenant tables 100 of 100, procedures 225 of 225, jobs 49 of 49 |
| K2 | 100 %, 13003 of 13003 | 100 %, 13003 of 13003 |

- `free` (50 files read), `contract`, `clean`: exit 0 each. `clean` compares with `origin/main` as it is in this repository (`406ae9800`); I did not fetch.
- `verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The isolation tests of the changed functions (`platform-api.test.ts`, `client-functions.test.ts`): 642 passed, exit 0.
- `scope TADMS00`: exit 0, run on this report just before this line was filled in.
- **Attack cases run already: 17 of 143**, counted from the `managedCase('<id>')` calls in the test files; no case names TADMS00 as its step. TADMS04: M1-9, M1-10, M1-17, M6-2, M6-3. TADMS05a: M1-8, M7-2. TADMS05b: M7-9. TADMS05c: M1-18. TADMS11a: M1-12, M6-9, M6-10, M7-3. TADMS12a: M7-1, M8-8. TADMS13a: M1-11, M7-6. None of these seven steps has a case left over. The other 126 belong to later steps.

## The new tests

`packages/server/test/advertising/managed/free-half.test.ts` (20 tests, a scratch database): two tenants at once go from their details through the trade check, `waiting`, `ready`, `sending`, `unknown` and `made` to slots, tasks and three deposits each. The deposits are read back from the table and counted by `putIn`. Neither tenant sees the other. Then A is deleted with the real `deleteTenant`: its slot stays without a tenant, is given out once by `ads_watch_next`, and nothing of B changes. A second part compares 14 check constraints of the tables with the lists in the code.

`packages/db/test/ads-slots.test.ts` and `ads-tasks.test.ts`: 31 new cases for the four functions, called as `erp_client`. For each wrong value code, message, detail, hint and context are compared: the same with a row and without one, and nothing of the row in them; for `ads_slot_extra`, which finds no row of anybody, only that none is printed. The longest right values are still taken. With the old 4121 and 4122 in fresh databases 29 cases failed (28 new ones and the extended one); with the new files all pass.

`free-half.test.ts` does not test two things, because they do not exist yet: a job that carries a request on (the test makes the moves itself), and a store for deposits (it writes the rows by hand).

## The order of locks

The order is the tenant's row, its slots by id, its tasks. I read every function of 4121, 4122, 4123 and 4126 in their reviewed form, and `deleteTenant`: all keep it. The new checks take no lock.

- I had found that `ads_look_note` did not keep it. The review of TADMS05b found the same and mended it in 4123, so my change and my two tests for 4123 are gone; its own tests cover both.
- A temporary stress test beside the real `deleteTenant` gave no deadlock. It ran before this new base and was not run again; the race tests in `packages/server-admin/test/export-delete/` were, and pass.

## Seams mended in files of earlier steps

- **A real fault:** `missingFor` (TADMS11a) answers `legal_name`, `website_url`; the task `advertiser_data` (TADMS12a) took only `legalName`, `websiteUrl` and threw on that answer. Both now use one list, the new `members.ts`; `details.ts` and `tasks.ts` read it. `ADVERTISER_MEMBERS` is gone.
- `tasks.test.ts` (TADMS12a): the same names. This changes what a test expects, because it held the wrong names in place; no case was removed.
- The two conflicts that were resolved by hand are right: in `choose-rules.ts` the reviewer's rules stand whole, with the shared list of platforms; in `tasks.ts` the reviewer's `platformOnly` stands beside `PLATFORM_RULES`.
- One list of platforms, `MANAGED_PLATFORMS` in `rules.ts`, instead of a list each in `settings.ts`, `choose-rules.ts` and `tasks.ts`. `request.ts` takes its type from there.
- `look-times.ts` now has `instant`, `MIN_READS` and `isDayAfter`. `account-doubt.ts` and `deposit-match.ts` each had their own "three reads over a day"; `request.ts` had its own `instant`.
- **Stricter:** `millis` in `look-times.ts` takes only ISO 8601 in UTC with `Z` and throws a `RangeError` otherwise. Before, a text without a zone was read in the machine's own zone.
- `choose-rules.ts`: `state` and `wantedBy` have the types of the request row. `trades.ts` and `trade-check.ts`: a cast removed. `deposit-loss.ts` uses `max` and `min` of `deposit-amount.ts` instead of copies.

Rule 14: nothing generic to look for (this step joins our own parts and tests them), so no search was made and nothing was copied or added. Used what exists: the scratch databases of `packages/db/test/dated/scratch.ts`, the real `deleteTenant`, vitest.

Provides: `packages/server/src/advertising/managed/members.ts` (`DETAIL_MEMBERS`, `DetailMember`, `REQUIRED_MEMBERS`), `MANAGED_PLATFORMS` in `rules.ts`, `instant`, `MIN_READS` and `isDayAfter({ sentAt, at, pausedSeconds })` in `look-times.ts`, `max` and `min` in `deposit-amount.ts`, `free-half.test.ts`, and the section "Advertising: managed accounts (track TADM)" of `docs/ARCHITECTURE.md`.

Also changed: `packages/db/test/ads-daily-look.test.ts` (TADMS05b), by the review: one test corrected, one asks for more; `packages/db/test/ads-slots.test.ts` (TADMS04) and `packages/db/test/ads-tasks.test.ts` (TADMS05a): new cases that prove the change of 4121 and 4122; no older case was changed but one, "refuses a null and an unknown platform", which got more to prove.

`autobuild/kpi.json` was written by the K1 and K2 runs.

Plan changes needed: no brief is wrong any more (TADMS25 is corrected); the steps below need only a note. I compared the "Read" and "Interfaces" parts of the briefs of the steps that build on the free half with the code; what they expect of TADS, TADK, TADH and TADY I could not check here.
- **TADMS13c, TADMS14, TADMS15b, TADMS15c**: `ads_slot_used` and `ads_slot_extra` throw (`23514`) for an id, parent, currency or zone of a wrong form. Pass null for what the platform did not say, never an empty text.
- **TADMS26**: `ads_task_end` throws for an answer that is none, also when there is no such task.
- **TADMS11b, TADMS13c**: put the answer of `missingFor` into the task `advertiser_data` as it is; the names are those of the columns.
- **TADMS14, TADMS15b, TADMS18c, TADMS20c**: take `instant`, `MIN_READS` and `isDayAfter` from `look-times.ts`. An instant that comes from the database must be turned into ISO text with `Z` first, or `millis` throws.
- **TADMS18c**: `bigint` columns come as text through raw SQL; the store must turn them into numbers before `putIn`.
- **TADMS06b**: `rules.ts` now has `MANAGED_PLATFORMS`; add there, do not make a second list.
- **TADMS10, TADMS10r**: judge 4121, 4122 and 4123 in their new forms.
- **TADMS24**: `ads_need_sum` (4123) and the view of 4126 now ask for the same: a stored billing state `closed` that is still computed so (mended by the review).
- **TADMS23b**: `deleteTenant` still writes `closed_at = now()` for a tenant that billing closed earlier. TADMS05c found this and I left it to that step.

Merge notes: `main` and the branches were compared with this lane's commit by `git merge-tree`, as they stand in this repository (`main` 406ae9800, tads 4fc801ca0, tadk 6f06c656f, tadh 05f0172f7, tady 1cf944a71); nothing was merged. My uncommitted changes were not in that comparison; of their files, `main` and TADH also change `docs/ARCHITECTURE.md`. The orchestrator's own files under `autobuild/` conflict too (`FINDINGS.md`, `kpi.json`, `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`) and are not in the table.

| Branch | Files that conflict |
| --- | --- |
| `main` (with TADT) | `docs/DECISIONS.md`; `packages/db/src/{contract,platform-api}.ts`, `packages/db/src/schema/tenant.ts`; `packages/db/test/{client-role.extras.json,tenant-tables.test.ts}`; `export-delete.test.ts`; `isolation-inputs/platform-api.ts`; `tools/checks/pins.mjs` |
| TADS | those of `main` without `pins.mjs`, and `docs/THREAT_MODEL.md`, `schema/platform.ts`, `packages/db/test/tenant-rows.ts`, `procedures/delete.ts`, `packages/server/test/isolation/{client-functions.test,platform-api.test,world}.ts` |
| TADK | `pnpm-workspace.yaml`, `tools/checks/pins.mjs` |
| TADH | `docs/DECISIONS.md`, `contract.ts`, `platform-api.ts`, `schema/platform.ts`, `client-role.extras.json`, `fleet/alert-rules.ts` and its test, `isolation-inputs/platform-api.ts`, `pins.mjs` |
| TADY | `docs/THREAT_MODEL.md`, `schema/platform.ts`, `tenant-tables.ts` and its test, `client-functions.test.ts` |

How to join them:
- **Lists** (contract section 5): keep the lines of both sides. Numbers that a test counts (tenant tables, alert rules) are added up, not chosen.
- **`packages/server-admin/src/procedures/delete.ts`**: our block stays whole and in its order (tenant's row, slots by id, tasks, invoice lines). TADS's `ads_due` keeps its place. TADH's `ads_alarms` and `ads_pace_tenants` stay after the deletion of the tenant's row, because `ads_alarm_note` takes that lock.
- **`FLEET_RULES`** (section 6, point 8): ours directly after `ISOLATION_DEFECT_RULE`, TADH's `ads_wrong_account` last.
- **`ads_due`** (section 6, point 7): TADS's 4115 has it; no file of ours touches it.
- **`fast-check` 5.0.1** (section 6, point 9): one entry in the catalog and in `pins.mjs`. TADK, TADY and we add the same version. Then `pnpm install` writes `pnpm-lock.yaml` anew; do not join that file by hand.
- **`docs/ARCHITECTURE.md`**: sections added at the end; keep all, in any order.
- **`autobuild/kpi.json`**: take either side and run K1 and K2 again.
- **`tools/kpi/test/kpi.test.ts` and `sample.vitest.config.mjs`**: the same repair stands on TADS, TADK, TADH, TADY and here.
- **Migration numbers** do not collide: TADH 4100, 4101; TADY 4105 to 4108; TADS 4110 to 4115; ours 4120 to 4123 and 4126. After the join, run them in both orders (TADMS01).
- Run `export-delete.test.ts`, `ads-look-races.test.ts`, `ads-slots-races.test.ts` and `ads-tasks-races.test.ts` after `delete.ts` is joined.

Deviations:
- The review of TADMS05c was not finished. If it changes 4126, run `free-half.test.ts` and `ads-closed-accounts.test.ts` again.
- The threat model has no row changed: its rows for 4121 and 4122 do not speak of errors, and `docs/THREAT_MODEL.md` is not under "Owns".
- `docs/ARCHITECTURE.md` says "nothing calls them in production": there is no job, procedure or feature key yet.

Skipped: nothing. The step has no live check, so `docs/HUMAN_TODO.md` gets no line.

Lines for docs/DECISIONS.md:
- TADMS00: `ads_slot_used`, `ads_slot_extra` (4121), `ads_task_put` and `ads_task_end` (4122) test the form of their values before they look for a row and refuse a wrong one with 23514, whether or not there is a row: the table's own check would print the whole row to `erp_client`. A wrong value for a tenant without a place, or an unknown answer for a task that is not there, is therefore an error and no longer false.
- TADMS00: the members of the customer's data have one list, `managed/members.ts`, in the names of the columns; the task `advertiser_data` names the missing ones by the same words as `missingFor`.
- TADMS00: `millis` of `managed/look-times.ts` takes only ISO 8601 in UTC with `Z`; any other text throws instead of being read in the machine's zone.

Lines for autobuild/FINDINGS.md:
- TADMS00: the finding of the review of TADMS05b about `ads_slot_used` of 4121 is mended there, and the same in `ads_slot_extra`, `ads_task_put` and `ads_task_end`. Not looked at: definer functions of other tracks, which can print a row in the same way when a table's check refuses a caller's value.
- TADMS00 (TADMS11a and TADMS12a, mended): two steps named the same members differently (`legal_name`, `legalName`), and each had a test that held its own form in place; only a test across both found it.

Verify: exit 0 in 1555 s (1578 test files, 60311 tests)
