# TADAS07b · Limits

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1410, Q41.1411. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1410 Q41.1411`

## Outcome

The accounts of a tenant get limits by rule, never above the budget and never below what an account must still pay for, or a
proposal when staff decide.

## Read

- autobuild/steps/TADA-contract.md (all of it)
- autobuild/steps/TADA-budget.md; packages/server/test/advertising/planner/cases/money.ts;
  packages/server/src/advertising/pace.ts
- packages/server/src/advertising/limits/{split,months,guard-input,money}.ts; packages/ads/src/funds.ts (`worstCase`)
- packages/server/src/advertising/planner/state.ts

## Owns

- packages/server/src/advertising/planner/limits.ts
- packages/server/test/advertising/planner/limits.test.ts, packages/server/test/advertising/planner/limits-rows.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/**; `advertising/limits/` (TADS).
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- `splitFor(input): { limits: Record<string, number>; open: boolean } | null`, pure, over **all** open accounts of the tenant,
  by Q41.1410; shares by the order chosen; the total is the budget in force less what TADA-budget.md takes off. `null` when
  `splitLimits` says so.
- `setSplit(tx, { …, setBy: 'planner', now })`: reads budget row, rates, floors (`worstCase(...).minor`, or in the `monthly` run
  on the 2nd to 6th the spent amount plus two days) **inside the transaction** under the lock order of TADS, then
  `setAccountLimits`, which has the last word.
- No budget row in force: `'no_budget'` and nothing written (TADAS10d waits). Unknown rate or worst case: nothing is set,
  `split_open`.
- `needsSplit({ last, now, … })`: when it is made at all (Q41.1410, "When it is done").
- `proposalOf(…)` for modes `approve` and `suggest`: the amounts, and nothing written.
- `splitOverRunning(…)` for a run that ends `failed` after the split.

## Done when

- `limits.test.ts` runs every case of `split.json`; 3,000 generated tenants: the sum converted up never above the budget, no
  account below its floor, a limit of staff untouched, whole units
- `limits-rows.test.ts`: with real rows; a budget lowered between reading and writing; two runs at once; mode `approve` writes
  nothing; `split_open` closes with the monthly run
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/limits.test.ts packages/server/test/advertising/planner/limits-rows.test.ts
  packages/server/test/advertising/planner/imports.test.ts`, `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`,
  `node autobuild/steps/tada-checks.mjs scope`, and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS07b` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Size:`

## Out of scope

- New campaigns' budgets (TADAS07c). `split_accounts` (TADP).

## Review

By an agent that did not see the work, on Fable at high effort (required: the owner's rule of 22 December 2026; contract file,
section 1, says what happens at 70 % of the week's usage). Money: follow each rounding; try to get a sum above the budget with
two currencies, a limit of staff and a floor at once. A reviewer does not run the full `pnpm verify`.
