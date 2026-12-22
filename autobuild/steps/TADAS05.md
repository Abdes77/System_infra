# TADAS05 · What is missing, and the values of staff

- Mark: after TADK, TADS and TADW. It does not start before TADK, TADS, TADW are in `origin/main` and `main` is merged in here.
  Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins over this brief. Run
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw` before anything else: when it fails, change nothing and report
  `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1407, Q41.1427, Q41.1401. Print them in full:
  `node autobuild/steps/tada-checks.mjs req Q41.1407 Q41.1427 Q41.1401`

## Outcome

A run knows what is missing and says it once to staff and once to the tenant, and what staff set is kept under a version.

## Read

- autobuild/steps/TADA-contract.md (all of it)
- packages/server/src/advertising/planner/brief.ts, packages/server/src/advertising/planner/runs.ts,
  packages/server/src/advertising/planner/pictures.ts (exports); packages/db/migrations/tenant/4140_ads_briefs.sql,
  `ads_planner_state`
- packages/server/src/advertising/core/{alarm,needs}.ts; the lines "TADA: names that differ" for `registerNeeds`, `adsAlarm`

## Owns

- packages/server/src/advertising/planner/needs.ts, packages/server/src/advertising/planner/state.ts
- packages/server/test/advertising/planner/needs.test.ts, packages/server/test/advertising/planner/state.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/**.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- `needs.ts`: `missingIn(gathered, { hasAreaFact, areasAsked, textFeature, aiReady }): NeedCode[]`, pure, the codes of Q41.1407
  in its order. `place_missing` before any request only when there is neither an address with a country and a region or city,
  nor a country and a fact `service_area`. `tellNeeds(db, codes, { platform, runId })`: alarm `brief_incomplete`; the tenant's
  one need "tell us about your business" for the first three codes only; none for `ai_off`. `platform` is given by the caller
  (the first of the order: TADAS06).
- The provider given to `registerNeeds` reads the last run's codes, so the need goes away by itself when a run finds nothing
  missing.
- `state.ts`: `readPlannerState(db)`, `savePlannerValues(db, actor, { values, media, expectedVersion, now })` → `{ version }`,
  else `stale_version`; a strict zod shape of the parts of `AdBrief` staff may set (Q41.1405, Q41.1406: radius and coordinates
  here only), at most 32 KiB; a null member gives it back to the rules; `media` as Q41.1422, at most 20, each file `cleanFile`
  of this tenant, a picture's ratio from its bytes, a video's named. `patchPlannerState(tx, …)` for later steps writes the other
  columns.
- A phone number of staff: `libphonenumber-js` is in `packages/server`.
- The 24 hours until the next try are a cause (Q41.1424) and TADAS10c's.

## Done when

- `needs.test.ts` feeds each hole: its codes, one alarm, the need or none, and no request to a model; `ai_off` for a key that is
  off
- `state.test.ts`: version, stale version, null member, each refused shape, file of tenant B refused as not found, two saves at
  once: one wins
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/needs.test.ts packages/server/test/advertising/planner/state.test.ts
  packages/server/test/advertising/planner/imports.test.ts`, `node autobuild/steps/tada-checks.mjs needs tadk tads tadw`,
  `node autobuild/steps/tada-checks.mjs scope`, and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS05` (the full `pnpm verify`; contract file, section 1)
  ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Size:`

## Out of scope

- The staff procedures (TADAS13). Causes and due times (TADAS10c).

## Review

By an agent that did not see the work, on Opus at high effort. Is there a hole through which a run goes on? Can staff of one
tenant name a file of another? A reviewer does not run the full `pnpm verify`.
