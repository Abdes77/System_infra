# TADAS05 · What is missing, and the values staff may set

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1407 Q41.1422 Q41.1427`

## Outcome

A run knows what is missing and says it once to staff and once to the tenant, and what staff may set has one strict shape.

## Read

- autobuild/steps/TADA-contract.md
- packages/server/src/advertising/planner/{brief,runs,state,pictures}.ts (exports)
- packages/server/src/advertising/core/{alarm,needs}.ts; the lines "TADA: names that differ" for `registerNeeds`, `adsAlarm`

## Owns

- packages/server/src/advertising/planner/needs.ts, packages/server/src/advertising/planner/values.ts
- packages/server/test/advertising/planner/needs.test.ts, packages/server/test/advertising/planner/values.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/**; packages/server/src/advertising/planner/state.ts and
  packages/server/src/advertising/planner/runs.ts: the stores are finished (TADAS10a).
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- `needs.ts`: `missingIn(gathered, { hasAreaFact, areasAsked, textFeature, aiReady }): NeedCode[]`, pure, the codes of Q41.1407
  in its order. `place_missing` before any request only when there is neither an address with a country and a region or city,
  nor a country and a fact `service_area`. `tellNeeds(db, codes, { platform, runId })`: alarm `brief_incomplete`; the tenant's
  one need "tell us about your business" for the first three codes only; none for `ai_off`. `platform` is given by the caller
  (the first of the order: TADAS06).
- The provider given to `registerNeeds` reads the last run's codes, so the need goes away by itself when a run finds nothing
  missing.
- `values.ts`: `staffValues`, a strict zod shape of the parts of `AdBrief` staff may set (Q41.1405, Q41.1406: radius and
  coordinates here only); a null member gives it back to the rules;
  `setBrief(db, actor, { values, media, expectedVersion, now, also? })` → `{ version, media } | 'stale_version'` checks and
  calls `saveStaffValues`.
- `media` as Q41.1422, at most 20, each file `cleanFile` of this tenant; a picture's ratio from its bytes, a video's named by
  staff. **The answer names the ratio found for every picture**: a phone photo that is stored turned shows the wrong one, and
  staff see it before it is used (TADAS04a).
- A phone number of staff: `libphonenumber-js` is in `packages/server`.
- The 24 hours until the next try and the cause of a change by staff are TADAS10c's, through `also`.

## Done when

- `needs.test.ts` feeds each hole: its `missing` codes, one alarm, the need or none, and no request to a model; `ai_off` for a
  key that is off
- `values.test.ts`: null member, each refused shape, a file of tenant B refused as not found, the ratio in the answer, a stale
  version
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS05` passes, last of all your `save TADAS05` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- The staff procedures (TADAS13). Causes and due times (TADAS10c).

## Review

By an agent that did not see the work, on Opus at high effort. Is there a hole through which a run goes on? Can staff of one
tenant name a file of another?
