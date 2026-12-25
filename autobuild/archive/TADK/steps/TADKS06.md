# TADKS06 · `planChanges`: creating

## Outcome

From a saved plan and the list of what exists, `planChanges` makes the ordered list of changes that
creates what is missing: forms, campaigns (always paused, always with an end day), ad groups,
keywords, ads, and last the starts.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 159 to 197 (Q41.107, Q41.108; this step does the creating half)
- docs/design/part-41.md lines 1864 to 1937
- packages/ads/src/change.ts, src/diff.ts, src/capabilities.ts, test/plans.ts

## Owns

- packages/ads/src/diff.ts, src/index.ts, test/diff-create.test.ts, test/exports.test.ts, test/plans.ts;
  docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/ads/package.json, tsconfig.json, test/imports.test.ts, src/change.ts, any other package

## Interfaces

- `planChanges(input): PlanDiff`, signature of design 14.5. Pure; never throws for a plan `checkPlan`
  accepted; the order of `live` does not matter.
- This step: matching by kind, `planId` and path among `ours` only; all creates in the order of the
  design; `endDay` of a new campaign and the problem `dates`; keywords in lists of at most 100;
  `set_status active` for a new campaign (`objectId: null`, its `planKey`); objects that already exist
  are not created again; `reason` codes `plan_create` and `plan_start`.
- Write the function so that TADKS07 adds the changing half between the creates and the starts. What
  this step meets and leaves to TADKS07 (a live object that differs, is removed, or is not in the plan)
  gives no change and no problem yet; the report lists these under `Left to TADKS07:`.

## Done when

- cases for: an empty list (the whole plan, in exact order, each key and marker checked); every single
  object already there; a stranger's object with the same `planKey` and `ours: false`; objects of
  another plan; 250 keywords; no entry in `endDays` (nothing of that campaign, the others stay); the
  earlier of the two end days; a lead form for two accounts; a LinkedIn and a Performance Max plan
- no created campaign lacks an end day and nothing but the last block switches anything on (property
  over at least 500 generated plans); no two changes of one answer have the same key
- `node autobuild/steps/tadk-checks.mjs signatures planChanges` and `... exports TADKS06` pass
- `pnpm test packages/ads/`, typecheck, lint and check pass; the report lines of TADK-common.md

## Out of scope

- Budgets, resuming, pauses, replaced ads, copies, `planVersionProblems` (TADKS07).
