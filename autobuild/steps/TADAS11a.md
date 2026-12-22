# TADAS11a · Check and repair

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1420, Q41.1412. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1420 Q41.1412`

## Outcome

No plan with an error leaves the planner: a fault goes back to the stage that made it at most twice, then it is cut out, or the
run ends and staff are told.

## Read

- autobuild/steps/TADA-contract.md (all of it); autobuild/steps/TADA-budget.md
- packages/server/src/advertising/planner/{stages,assemble,texts,ask,budgets}.ts;
  packages/server/test/advertising/planner/cases/bad.ts
- packages/server/src/advertising/plans/{store,preview,context,text}.ts; packages/ads/src/plan.ts (`PlanProblemCode`)

## Owns

- packages/server/src/advertising/planner/check.ts, the seams `check` and `guard` of
  packages/server/src/advertising/planner/stages.ts
- packages/server/test/advertising/planner/check.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/**.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- `checkOf(plan, ctx, facts, before): PlannerProblem[]`: `checkPlan` with the context TADS builds, then `checkAdText` for every
  ad: the same two calls as `savePlan`, so that they cannot disagree. `dates` is passed over for a campaign whose key and
  `startDay` stand in the version before, and for no other; TADAS01 says whether TADS does it in the save; if not, the exception
  is added there too (`advertising/plans/`, one place, its test).
- A table `code → 'ask' | 'texts' | 'assemble' | 'cut'` that names every `PlanProblemCode` and every text issue; a new code of
  the kernel fails its test.
- `repair`: at most twice in a run, counted in `work`; only the ad groups or campaigns named; then `cutOut`: what is left must
  be a whole plan.
- Stage `guard`, only in mode `automatic` and after the limits: `previewPlan`. A refusal for money: budgets once more from fresh
  rows, then the refused **new** campaigns are left out; the AI is never asked about money.
- `failed`: alarm `plan_invalid` with codes, no text.

## Done when

- `check.test.ts`: the entries of `cases/bad` for `guard` and all others through the run; each row of the table; twice repaired
  and no third time; a campaign that goes on with an old `startDay` passes, a new one with a past day does not
- `T` passes
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/check.test.ts packages/server/test/advertising/planner/run.test.ts
  packages/server/test/advertising/planner/imports.test.ts`, `pnpm test packages/server/test/advertising`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS11a` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Size:`

## Out of scope

- Saving and launching (TADAS11b).

## Review

By an agent that did not see the work, on Opus at high effort. Is there a problem code that is neither repaired nor cut nor ends
the run? A reviewer does not run the full `pnpm verify`.
