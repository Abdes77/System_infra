# TADQS07 · Check what was merged

- Covers the spec's section "Where the track starts". Needs TADS in `main` and `main` merged into this branch; TADA in `main` or not.
- **First command, before anything else:** `git fetch origin main && node autobuild/steps/tadq-checks.mjs needs tads`. When it fails, change nothing and report `STATUS: BLOCKED`, "TADS is not in main": the step was issued too early. The orchestrator must not let that happen:
  a BLOCKED here uses up the step's only rescue. It runs `resume` only after TADS is in `main` and merged here.
- Kind `integrate`, though the spec says `docs`: its corrections of the briefs of TADQS08 to TADQS15 are worked in before the next step is issued.

## Outcome

Every name, file and behaviour of TADS and TADA that the later briefs lean on was looked up in the merged code. The merge itself compiles and passes one full run. The briefs that come are right, and what differs from the specs is written down.

## Read

- `autobuild/steps/TADQ-common.md`; `autobuild/SPEC.md`, "Where the track starts", "Lines this track adds to files of others", Q41.1543, Q41.2304, Q41.2306
- the briefs of TADQS08 to TADQS15; `autobuild/archive/TADS/SPEC.md`, Q41.1106, Q41.1162, Q41.1185, Q41.1187, Q41.1188, and the last reports there
- the merged code, found with `git grep`, not by guessing. When TADA is there: `autobuild/archive/TADA/SPEC.md`, Q41.1401, Q41.1404, Q41.1405, Q41.1416, Q41.1433

## Owns

- `docs/DECISIONS.md`
- `packages/server/src/advertising/business-profile/copies.ts` (`COPY_EXCEPTIONS` only)
- `packages/server/src/advertising/business-profile/{jobs,read-job,clean-job}.ts` (the member `account` of the two `defineJob` only)

## What to do and to look up (each with file, line and the exact signature in the report)

1. `COPY_EXCEPTIONS`: each `tenant.ads_*` table that came with the merge gets its line with a reason somebody can check: which column could hold a text, and why none comes from a profile. The two planner tables: "TADQS09 moves it to PROFILE_COPIES; no port yet".
2. TADS's module: `packages/api-contract/src/contract/advertising/`, `packages/server/src/procedures/advertising/`: how a later track adds a file; the meta (feature, scope, grant, `effect`, `lockExempt`, no API key); the shape of refusals such as `not_listed`; how "admin" is asked and answered.
3. The staff router `admin.advertising` in `packages/api-contract-admin/src/advertising/` and `packages/server-admin/src/procedures/advertising/`; `advertising.manage`; how a staff procedure queues a job of the tenant; the two audit rows.
4. Where TADS wrote its procedures into the permission matrix (K2) and into `packages/server/test/isolation-inputs/`; which list fails when a row is missing.
5. The clock: `adsNow()` in `advertising/core/clock.ts`, its type, and TADS's test that forbids `new Date()` and SQL `now()` in the folders of advertising: does it read `P`?
6. What TADS changed in `tenants.close`, `jobs/index.ts`, `features.ts` and the tests with lists of keys; whether TADQS02's lines in `registry.ts`, `call.ts` and `connections.ts` are still whole; whether anything else closes a tenant now.
7. `savePlan`: which function says what the tenant's domains are; `tenant.ads_plan_versions.facts` (the proven claims): the profile must never reach it.
8. TADA there or not. If yes: `gatherBrief`, `AdBrief`, `PlanPlace`, `BusinessFact`, `factsFor(db)`, the function that saves staff's values; **every place in `tenant.ads_briefs` and `tenant.ads_planner_state` where a fact's words stand beside its id** (`brief`, `work`, `last`, `claims`; also `pending`, `values`,
   `refreshed`: say why not), who writes each, and where the profile's read time can stand beside `last` and `claims`; what a run does when its `work` was emptied; whether TADA already added what Q41.1543 point 6 asks.
9. Billing stages: does `defineJob` take `account` (`packages/jobs/src/registry.ts`)? If yes: `advertising.business-profile` gets `'waits'` and `advertising.business-profile.clean` gets `'records'` at their `defineJob`, where TADQS05 and TADQS06 did not name them already. If not: change nothing, and
   `Plan changes needed:` says that the step after the merge that brings it does so. Either way the report has a line `Account:` with file and line of what `main` does.
- The restore (board, order 810): in main a restore renumbers every restored tenant column named `version` (`packages/server-admin/src/restore/versions.ts`). Ours is a real save counter and the table's treatment is `keep`: look up whether a `keep` table must stand in one of its lists, and add the line when it must (then the file is under "Owns"). `packages/records/test/rollup/store-answer.test.ts` and `packages/records/test/owner/stored-totals.test.ts`: take main's files.

## Done when

- `node autobuild/steps/tadq-checks.mjs needs tads` exits 0
- `node autobuild/steps/tadq-checks.mjs tests - packages/server/test/advertising/business-profile packages/server/test/connectors` exits 0 on the merged code
- `docs/DECISIONS.md` has a line "TADQ: names that differ from the specs: ..." (or "none"), one line per difference
- the report has `Names:`, `TADA:` (in `main` or not, with the commit), `Clock:`, `Rule 14:` and `Plan changes needed:` with the exact correction for each brief, line by line, or "none". When TADA is in `main`, it proposes the split of TADQS09 that its brief describes
- `node autobuild/steps/tadq-checks.mjs scope TADQS07` exits 0; typecheck, lint and check pass
- the full run on the merged code ends with exit 0 and its line is in the report. Red through the merge: TADQ-common, rule 4

## Out of scope

- Any other code but the two members of point 9. A fault found in TADS or TADA: a line in the report for the chain session, not a repair.

## Review

Look ten of the names up again yourself, and every reason in `COPY_EXCEPTIONS`. A name called present that is not costs every step after it.
