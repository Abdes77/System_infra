# TADAS07c · Budgets of new campaigns, and the money measurement

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1412, Q41.1411. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1412 Q41.1411`

## Outcome

New campaigns get equal budgets out of what the account, the month and the pace leave, and a tool measures over thousands of
runs that no rule is broken.

## Read

- autobuild/steps/TADA-contract.md (all of it); autobuild/steps/TADA-budget.md
- packages/server/test/advertising/planner/cases/money.ts; packages/server/src/advertising/planner/limits.ts;
  packages/server/src/advertising/pace.ts; packages/ads/src/budget.ts
- tools/kpi/ads-text.mjs and its test (a small tool); tools/kpi/limits.mjs lines 1 to 120 (`--only`); tools/kpi/lib.mjs
  (`record`, `kpiVerdict`)
- `node autobuild/steps/tada-checks.mjs req kpis`

## Owns

- packages/server/src/advertising/planner/budgets.ts
- packages/server/test/advertising/planner/budgets.test.ts, packages/server/test/advertising/planner/money-runs.ts
- tools/kpi/ads-planner.mjs, tools/kpi/test/ads-planner.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/**.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- `budgetsFor(input): { daily: Record<string, number>; later: string[]; tooSmall: boolean }`, pure, by points 2 to 4 of
  Q41.1412: free amount as the smallest of its limits, `replaces` for a campaign made in place of one that is left out, the
  first ideas first. It never names an amount for a running campaign.
- `accountFacts(db, accountId, now)` reads what the input needs: running budgets, spent this month, first start, last raise or
  start (`ads_changes`), the sum 48 hours ago (`pace_sums` with TADP, else from `ads_changes`, the lower answer in doubt).
- `onPaceTooLarge(answer)`: the largest budgets the launch named, at least the platform's smallest (point 5; the launch is
  TADAS11b's).
- `tools/kpi/ads-planner.mjs`: `--only <KPI>[,…]`, `--gate`, `--plant <name>|all`, `--seed`, `--runs`; writes autobuild/kpi.json
  and docs/KPI_LOG.md with the seed. It begins with **KAD8a**, 2,000 runs of `money-runs.ts`: budgets from 100 to 10,000
  dollars, currencies, young and old accounts, a budget doubled and halved on each day of a month, limits of staff. Counted now:
  limits together above the budget; a limit below the floor; new campaigns above what is left; the 1.2 times over 48 hours, also
  with a campaign made anew in each run; a run without a campaign though one platform fits. The counts that need a launch come
  with TADAS12a; the tool prints them as `not counted yet`, never as 0.
- The counting uses arithmetic of its own, not `pace.ts`; three planted faults (a raised share, a forgotten rate, a skipped 48
  hours) are found.
- `pnpm test` runs 100 runs, in under 5 s.

## Done when

- `budgets.test.ts` runs every case of `budgets.json`
- `node tools/kpi/ads-planner.mjs --only KAD8a --gate` passes: 0 in 2,000
- the tool's test: verdicts, `--only`, a run that broke records `null` and exits 1, each planted fault is found
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/budgets.test.ts tools/kpi/test/ads-planner.test.ts
  packages/server/test/advertising/planner/imports.test.ts`, `node autobuild/steps/tada-checks.mjs proof KAD8a`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS07c` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `KAD8a:`, `Size:`

## Out of scope

- The launch with `keepBudgets` (TADAS11b).

## Review

By an agent that did not see the work, on Fable at high effort (required: the owner's rule of 22 December 2026; contract file,
section 1, says what happens at 70 % of the week's usage). Is the measurement independent of the code it measures? Plant a fault
of your own. A reviewer does not run the full `pnpm verify`.
