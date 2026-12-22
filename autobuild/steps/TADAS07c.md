# TADAS07c · Budgets of new campaigns, and the money measurement

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1412 Q41.1411`

## Outcome

New campaigns get equal budgets out of what the account, the month and the pace leave, and a tool measures over thousands of
runs that no rule is broken.

## Read

- autobuild/steps/TADA-contract.md, autobuild/steps/TADA-budget.md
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
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- `budgetsFor(input): { daily: Record<string, number>; later: string[]; tooSmall: boolean }`, pure, by points 2 to 4 of
  Q41.1412: free amount as the smallest of its limits, `replaces` for a campaign made in place of one that is left out, the
  first ideas first. It never names an amount for a running campaign.
- `accountFacts(db, accountId, now)` reads what the input needs: running budgets, spent this month, first start, last raise or
  start (`ads_changes`), the sum 48 hours ago (`pace_sums` with TADP, else from `ads_changes`, the lower answer in doubt).
- `campaignsFor(input): 1 | 2`: how many ideas an account is asked for (Q41.1415, "as the budget allows").
- `onPaceTooLarge(answer)`: the largest budgets the launch named, at least the platform's smallest (point 5; the launch is
  TADAS11b's).
- `tools/kpi/ads-planner.mjs`: `--only <KPI>[,…]`, `--gate`, `--plant <name>|all`, `--seed`, `--runs`; writes autobuild/kpi.json
  and docs/KPI_LOG.md with the seed. It begins with **KAD8a**, 2,000 runs of `money-runs.ts`: budgets from 100 to 10,000
  dollars, currencies, young and old accounts, a budget doubled and halved on each day of a month, limits of staff, a ceiling
  below the budget, **a claim of lead finding (none, up to 60 %, above what is left) that changes on any day, also in the middle
  of a run**. Counted now: limits together above the free amount; a limit below the floor; new campaigns above what is left; the
  1.2 times over 48 hours, also with a campaign made anew in each run; a run without a campaign though one platform fits. The
  counts that need a launch come with TADAS12a; the tool prints them as `not counted yet`, never as 0.
- The counting uses arithmetic of its own, not `pace.ts`; four planted faults (a raised share, a forgotten rate, a skipped 48
  hours, a claim not taken off) are found.
- `pnpm test` runs 100 runs, in under 5 s.

## Done when

- `budgets.test.ts` runs every case of `budgets.json`
- `node autobuild/steps/tada-checks.mjs proof KAD8a` passes: 0 in 2,000
- the tool's test: verdicts, `--only`, a run that broke records `null` and exits 1, each planted fault is found
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS07c` passes, last of all your `save TADAS07c` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `KAD8a:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- The launch with `keepBudgets` (TADAS11b).

## Review

By an agent that did not see the work, on Fable at high effort. Is the measurement independent of the code it measures? Plant a
fault of your own.

Fable is required here (the owner's rule of 22 December 2026). While the account's Fable usage of the week is 70 % or more the
orchestrator gives this review to Opus and says so; then the reviewer, not the builder, adds this line at the end of
autobuild/FABLE_OWED.md:

```
| TADA | TADAS07c | second look at the budgets of new campaigns and the measurement KAD8a (limits money) (independent review done on Opus at high) | `git log --oneline --grep '^TADAS07c'` |
```
