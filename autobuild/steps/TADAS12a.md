# TADAS12a · Planning again

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1425, Q41.1412, Q41.1410. Print them in full:
  `node autobuild/steps/tada-checks.mjs req Q41.1425 Q41.1412 Q41.1410`

## Outcome

A later run changes only what must change: nothing new costs nothing, and a campaign that no longer says the truth stops within
a day.

## Read

- autobuild/steps/TADA-contract.md (all of it); autobuild/steps/TADA-budget.md
- packages/server/src/advertising/planner/{stages,assemble,budgets,causes,state,launch}.ts;
  packages/server/test/advertising/planner/money-runs.ts; tools/kpi/ads-planner.mjs
- packages/ads/src/diff.ts (`planVersionProblems`); docs/ARCHITECTURE.md, our section

## Owns

- packages/server/src/advertising/planner/again.ts, its call in packages/server/src/advertising/planner/stages.ts;
  packages/server/test/advertising/planner/again.test.ts
- packages/server/test/advertising/planner/money-runs.ts and tools/kpi/ads-planner.mjs (the counts of KAD8a that need a launch),
  tools/kpi/test/ads-planner.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/**.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- `again.ts`, pure: `whatChanged({ last, brief, accounts, budget, running, cause }): Again` with, per account, `keep`,
  `leaveOut` (with why), `replace`, `ask` (services, how many campaigns) and `nothing: true` when no AI request and no version
  is needed. Every bullet of Q41.1425 is a row of its table.
- `last` gets what the comparison needs: brief hash, goal, language, categories, places, accounts, budget, per campaign its
  facts, ideas that did not fit with their number of tries (point 4 of Q41.1412: three times, then `plan_waiting`).
- A changed place, goal, language or category: left out and made anew under a new key, always planned, with at most the old
  budget. None stays in the whole plan and the launch is refused: `endPlan` (point 5).
- A campaign somebody paused stays paused; its key is not used for another.
- No figure of a platform: `imports.test.ts` refuses `figuresOf` and `adsReport`.
- **KAD8a complete**: a rule that cuts between save and launch; a campaign with a wrong place still running a day after its
  correction; any `set_budget` of the planner; the 1.2 times with a campaign left out and made anew in each run, all through the
  real launch on the simulated platform.

## Done when

- `again.test.ts`: each bullet; the same facts again: no request, no version; 12 monthly runs without news: 0 requests; an
  archived service; a new account; a budget over an edge of A15 in both directions
- `node tools/kpi/ads-planner.mjs --only KAD8a --gate` passes with nothing left `not counted yet`
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/again.test.ts packages/server/test/advertising/planner/imports.test.ts
  tools/kpi/test/ads-planner.test.ts`, `node autobuild/steps/tada-checks.mjs proof KAD8a`,
  `pnpm test packages/server/test/advertising`, `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`,
  `node autobuild/steps/tada-checks.mjs scope`, and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS12a` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `KAD8a:`, `Size:`

## Out of scope

- Fresh texts (TADAS12b). Moving money by results (TADP).

## Review

By an agent that did not see the work, on Opus at high effort. Take a campaign with a wrong place through every refusal the
launch can give: does it stop within a day each time? A reviewer does not run the full `pnpm verify`.
