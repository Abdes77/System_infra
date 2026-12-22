# TADAS11b · Save, launch, and the first whole

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1412, Q41.1413, Q41.1421. Print them in full:
  `node autobuild/steps/tada-checks.mjs req Q41.1412 Q41.1413 Q41.1421`

## Outcome

A tenant sets a budget and starts, and without a person a valid plan runs on the simulated platform; in modes `approve` and
`suggest` it waits for staff.

## Read

- autobuild/steps/TADA-contract.md (all of it); autobuild/steps/TADA-budget.md
- packages/server/src/advertising/plans/{launch,store}.ts and the test of the launch; packages/ads/src/diff.ts
- packages/server/src/advertising/planner/{stages,check,limits,budgets,causes}.ts; packages/server/test/advertising/sim/world.ts
  and its first whole
- autobuild/specs/TADP/SPEC.md: Q41.1304, "A launch passes the pace whole or is not begun"
- the lines `Provides:` and `Deviations:` of the reports since TADAS01 (one `grep`)

## Owns

- packages/server/src/advertising/planner/launch.ts, the seams `save` and `launch` of
  packages/server/src/advertising/planner/stages.ts; packages/server/test/advertising/planner/launch.test.ts,
  packages/server/test/advertising/planner/first-whole.test.ts
- packages/server/src/advertising/plans/launch.ts: the option `keepBudgets`, and its test
- packages/server/src/advertising/index.ts and packages/server/src/index.ts (exports); any file of the track, to mend a seam at
  its cause
- docs/ARCHITECTURE.md, our section

## Do not change

- packages/server/test/advertising/planner/cases/**; briefs and plan: `Plan changes needed:`.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- `launchPlan(db, actor, { planId, version, keepBudgets?: true })`: leaves out every `set_budget` of the difference, up and
  down, and nothing else; without it the launch is as before (its tests unchanged).
- `launch.ts` by Q41.1421: `savePlan` with `source: 'ai'` and the facts; launch only when tenant **and** every account of the
  plan are `automatic`, the state is `starting` or `on`, no error. Else `plan_waiting` and nothing else changed. A plan staff
  saved last: `staff_plan`. Read again inside the launch, not from `work`.
- `pace_too_large` (with TADP): point 5 of Q41.1412, once; then only the pauses, or `endPlan`.
- `planner.launch` of staff is TADAS13's and calls `launchProposed(db, actor, { runId, now })` built here: the proposed limits,
  the check again, the launch.
- `imports.test.ts` gets the paths of Q41.1413 as a table: every function through which the planner can change spending, and
  that it is called from one file.
- `first-whole.test.ts`: four businesses of both languages from `setBudget` and `start` to delivery on the simulated platforms
  over 3 simulated days; the simulator's own count of requests and spending is the witness.

## Done when

- `launch.test.ts`: a budget cut between save and launch is not raised; a budget raised by TADS in between is not lowered; each
  mode; a staff plan; a second launch of the same version makes nothing; a kill between save and launch
- `first-whole.test.ts` passes: one plan, no error, spending within every limit, nobody asked
- `T` and `node tools/kpi/ads-planner.mjs --only KAD8a --gate` pass
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/launch.test.ts packages/server/test/advertising/planner/first-whole.test.ts
  packages/server/test/advertising/planner/imports.test.ts packages/server/test/advertising/plans`,
  `pnpm test packages/server/test/advertising`, `node autobuild/steps/tada-checks.mjs proof KAD8a`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS11b` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Plan changes needed:`, `Size:`

## Out of scope

- Planning again (TADAS12a), staff procedures (TADAS13).

## Review

By an agent that did not see the work, on Fable at high effort (required: the owner's rule of 22 December 2026; contract file,
section 1, says what happens at 70 % of the week's usage). It starts spending. Follow every path to `launchPlan` and
`setAccountLimits`; try to launch in mode `suggest`, with an old version, with an account that turned `approve` a second ago. A
reviewer does not run the full `pnpm verify`.
