# TADAS07b · Pace and limits

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1410 Q41.1411`

## Outcome

The limits of pace stand in one pure file shared with TADP; the accounts of a tenant get limits by rule, never above the budget
and never below what an account must still pay for, or a proposal when staff decide.

## Read

- autobuild/steps/TADA-contract.md
- autobuild/specs/TADP/SPEC.md: Q41.1302, Q41.1303 (the rules of pace, one case per line); packages/ads/src/budget.ts
  (`largestMovableDaily`)
- packages/server/src/advertising/limits/{split,months,guard-input,money}.ts; packages/ads/src/funds.ts (`worstCase`)
- autobuild/steps/TADA-budget.md; packages/server/test/advertising/planner/cases/money.ts;
  packages/server/src/advertising/planner/state.ts

## Owns

- packages/server/src/advertising/pace.ts, packages/server/src/advertising/planner/limits.ts
- packages/server/test/advertising/pace.test.ts, packages/server/test/advertising/planner/limits.test.ts,
  packages/server/test/advertising/planner/limits-rows.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/**; `advertising/limits/` (TADS). The text of the interfaces in Q41.1411: TADP
  writes the same file.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- **`pace.ts`.** TADP is in `main`: the file is there; change nothing in it, keep its tests, and say so. Else: the block of
  Q41.1411 with its comments, and the bodies by Q41.1303; it imports only `@erp/ads`; `PACE` is a frozen constant and no
  parameter of anything (part 44). The test keeps the block as a string and compares it with the file without white space,
  commas and semicolons. `splitLimits` works in whole numbers, never in fractions; largest remainder, ties by `id`.
- **`moneyForAds(tx, now): Promise<{ state: 'in_force' | 'wanted' | 'none' | 'unknown'; currency; budgetMinor; ceilingMinor;
  claimedMinor; freeMinor; freeUsdCents }>`**, the one place of the planner that reads a budget (TADA-budget.md, point 1). It
  locks `ads_settings` first, then `ads_months` and `ads_funding` (which may have no row: the first lock already lets one writer
  per tenant through), reads budget and ceiling through TADS's functions, the months from `shareMonths(tx, now)`, and the claim
  from `budgetShare()?.view`, 0 without a port. `freeMinor` = max(0, min(budget, ceiling) − claim). No budget in force yet:
  `wanted`, with the amount the tenant asked for. A rate that is missing: `unknown`, never 0 and never the whole budget. A port
  that throws: the error goes up, nothing is written.
- `splitFor(input): { limits: Record<string, number>; open: boolean } | null`, pure, over **all** open accounts of the tenant,
  by Q41.1410; shares by the order chosen; the total is `freeMinor`. `null` when `splitLimits` says so.
- `setSplit(tx, { …, allow: readonly Mode[], mayReplace: number | null, now }): 'set' | 'no_budget' | 'not_allowed' |
  'staff_plan' | 'open'`. In its transaction, under the lock on `ads_settings`, it reads the modes of the tenant **and** of
  every account, and who saved the last version: a mode outside `allow`, or a last version by staff other than `mayReplace` (the
  one a takeover was asked for), and nothing is written. A run passes `['automatic']`; only the launch by staff passes `approve`
  too (TADAS11b).
- Then `moneyForAds` anew, rates and floors (`worstCase(...).minor`, or in the `monthly` run on the 2nd to 6th the spent amount
  plus two days) in the same transaction, then `setAccountLimits` with `set_by` `planner`, which has the last word. Not
  `in_force`: `no_budget` (TADAS10d waits). Free amount 0: `open`, no limit is raised. Unknown rate or worst case: `open`,
  nothing is set.
- It answers the limits it replaced, so that a launch that is refused can put them back (TADAS11b).
- `needsSplit({ last, now, … })`: when it is made at all (Q41.1410, "When it is done"). `proposalOf(…)` for modes `approve` and
  `suggest`: the amounts, and nothing written. `splitOverRunning(…)` for a run that ends `failed` after the split.

## Done when

- `pace.test.ts`: every line of Q41.1303 with its numbers, at 47 h 59 min 59 s and 48 h; `fullDaily` for a limit of 60,000 at
  each platform; 2,000 generated splits: never above the total, no floor broken, `null` exactly when locked and floors pass the
  total
- `limits.test.ts` runs every case of `split.json`; 3,000 generated tenants: the sum converted up never above the free amount,
  no account below its floor, a limit of staff untouched, whole units
- `moneyForAds` with a port registered by the test: none, 0, a claim, a ceiling below the budget, a claim above what is left, a
  missing rate, a port that throws; the months it is asked with are those of `shareMonths`, also without an account and at a
  month's end; `setAccountLimits` accepts every split made from it
- `limits-rows.test.ts`: with real rows; a budget lowered, a claim changed, **a mode changed, a plan saved by staff, also a
  newer one during a takeover** between the read of the run and the write: nothing is set wrongly; two runs at once; mode
  `approve` writes nothing; `split_open` closes with the monthly run
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS07b` passes, last of all your `save TADAS07b` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- New campaigns' budgets (TADAS07c). `split_accounts` and the pace in the claim (TADP).

## Review

By an agent that did not see the work, on Fable at high effort. Money: is there a second place that reads a budget? Work out
five lines of Q41.1303 by hand; follow each rounding; try to get a sum above the budget with two currencies, a limit of staff
and a floor at once; try to move a limit in mode `suggest`.

Fable is required here (the owner's rule of 22 December 2026). While the account's Fable usage of the week is 70 % or more the
orchestrator gives this review to Opus and says so; then the reviewer, not the builder, adds this line at the end of
autobuild/FABLE_OWED.md:

```
| TADA | TADAS07b | second look at `pace.ts` and the split over the accounts (limits money) (independent review done on Opus at high) | `git log --oneline --grep '^TADAS07b'` |
```
