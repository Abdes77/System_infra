# TADAS11a · Check and repair

- Mark: after TADK, TADS, TADW and the budget list of part 39 (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1420 Q41.1412`

## Outcome

No plan with an error leaves the planner: a fault goes back to the stage that made it at most twice, then it is cut out, or the
run ends and staff are told.

## Read

- autobuild/steps/TADA-contract.md, autobuild/steps/TADA-budget.md
- packages/server/src/advertising/planner/{stages,assemble,texts,ask,budgets}.ts;
  packages/server/test/advertising/planner/cases/bad.ts
- packages/server/src/advertising/plans/{store,preview,context,text}.ts; packages/ads/src/plan.ts (`PlanProblemCode`)
- TADAS01's answers under "Money and launch"

## Owns

- packages/server/src/advertising/planner/check.ts, the seams `check` and `guard` of
  packages/server/src/advertising/planner/stages.ts
- packages/server/test/advertising/planner/check.test.ts
- packages/server/src/advertising/plans/** only for `dates` or the preview, and only when TADAS01 says so

## Do not change

- packages/server/test/advertising/planner/cases/**.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- `checkOf(plan, ctx, facts, before): PlannerProblem[]`: `checkPlan` with the context TADS builds, then `checkAdText` for every
  ad: the same two calls as `savePlan`, so that they cannot disagree. `dates` is passed over for a campaign whose key and
  `startDay` stand in the version before, and for no other; TADAS01 says whether TADS does it in the save; if not, the exception
  is added there too (`advertising/plans/`, one place, its test).
- A table `code → 'ask' | 'texts' | 'assemble' | 'cut'` that names every `PlanProblemCode` and every text issue; a new code of
  the kernel fails its test.
- `repair`: at most twice in a run, counted in `work`, each AI request in a slice of its own; only the ad groups or campaigns
  named; then `cutOut`: what is left must be a whole plan.
- Stage `guard`, only in mode `automatic` and after the limits: `previewPlan`. A refusal for money: budgets once more from fresh
  rows, then the refused **new** campaigns are left out; the AI is never asked about money.
- **`previewPlan` takes a plan that is not saved** (the chain session asked TADS for it). When TADAS01 says it takes saved
  versions only, the order of the stages is `check`, `limits`, `save`, `guard`, `launch`: a version the guard refuses stays
  saved and is not launched, the corrected plan is saved as the next one, at most once more; one DECISIONS line, and the table
  of Q41.1423 in `stages.ts` is that order.
- `failed`: alarm `plan_invalid` with codes, no text.

## Done when

- `check.test.ts`: the entries of `cases/bad` for `guard` and all others through the run; each row of the table; twice repaired
  and no third time; a campaign that goes on with an old `startDay` passes, a new one with a past day does not
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS11a` passes, last of all your `save TADAS11a` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- Saving and launching (TADAS11b).

## Review

By an agent that did not see the work, on Opus at high effort. Is there a problem code that is neither repaired nor cut nor ends
the run?
