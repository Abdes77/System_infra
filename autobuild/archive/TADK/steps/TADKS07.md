# TADKS07 · `planChanges`: changing

## Outcome

`planChanges` is complete: applied to what exists it gives exactly the difference, and applied again
it gives nothing. What cannot be applied is named as a problem, never ignored.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 167 to 197 (Q41.108)
- docs/design/part-41.md lines 1864 to 1937
- packages/ads/src/diff.ts, src/change.ts, test/diff-create.test.ts, test/plans.ts;
  autobuild/reports/TADKS06.md, the line `Left to TADKS07:`

## Owns

- packages/ads/src/diff.ts, src/index.ts, test/diff-change.test.ts, test/apply.ts (applies a list of
  changes to a list of `LiveObject`; TADKS15 and TADKS16 may read it), test/exports.test.ts;
  docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/ads/package.json, tsconfig.json, test/imports.test.ts, test/diff-create.test.ts, any other
  package or tool

## Interfaces

- Every bullet of Q41.108, among them: the smallest `id` of several copies counts and the other active
  ones are paused; `set_budget`, `set_end_day` and a campaign's `set_status` always name the
  campaign's id, also at LinkedIn, where the budget is read from the one ad group;
  `gone_at_platform`, `changed_in_place`; a replaced ad is paused only when its successor is
  `approved`; what the plan paused is switched on again, not created twice; a campaign's pause gives
  one change.
- Order: creates; budgets, lowering first; switching ads, ad groups and keywords on again; pauses of
  what the plan no longer has; pauses of replaced ads; last the campaigns' `set_status active`.
- A paused campaign is switched on only when `pausedBy` is `plan` or null.
- `planVersionProblems(previous: AdPlan, next: AdPlan): PlanProblem[]` as the spec's addition says; the
  comment on it says that the caller runs it before saving a version.

## Done when

- at least one case per bullet of Q41.108 and per `reason.code`, and per value of `pausedBy`
- the combined diff of TADKS03 to TADKS06 was read once more for seams (paths, hashes, problem order)
- properties over 2,000 generated pairs (old plan applied and disturbed, new plan): applying the
  changes with `test/apply.ts` and calling again gives no change; no two changes of one answer have
  the same key; another order of `live` gives the same bytes; nothing that is not `ours` or of
  another plan is ever named
- the report has the line `Plan changes needed: ` (this step closes the plan half: which later brief no
  longer fits the code, or `none`)
- `planVersionProblems` has a case for each member that may and may not change
- `node autobuild/steps/tadk-checks.mjs exports TADKS07`, `pnpm test packages/ads/`, typecheck, lint and
  check pass; the report lines of TADK-common.md

## Out of scope

- Whether a change may be sent (the guard).
