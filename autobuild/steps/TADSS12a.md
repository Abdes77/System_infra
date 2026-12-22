# TADSS12a · Rates, split, ceiling, reading the funds

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Requirements: Q41.1131, Q41.1132, Q41.1133, Q41.1134. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1131
  Q41.1132 Q41.1133 Q41.1134`

## Outcome

A tenant's budget is split over its accounts and can never be split into more than itself; the exchange rates of a month are frozen
at their first use; the ceiling and the money received are read in one place.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/design/part-41.md lines 158 to 174 (4.1)
- packages/server/src/money/rates.ts lines 1 to 60 and packages/db/src/contract.ts (`fx_rates_on`, `FxRateRow`);
  packages/money/src/{rates,convert,currencies}.ts
- packages/server/src/workflows/usage.ts (a locked row and an upsert)
- packages/server/src/advertising/funds-port.ts
- packages/db/migrations/tenant/4110_ads_accounts.sql, 4111_ads_limits.sql

## Owns

- packages/server/src/advertising/limits/{money,months,split,ceiling,funds}.ts
- packages/server/test/advertising/limits/{months,split,ceiling,funds}.test.ts

## Do not change

- `limits/budget.ts` and `limits/guard-input.ts` (TADSS12b, TADSS13).
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `limits/money.ts`: `convertUp(minor, from, to, rate)` and `convertDown(…)` in `BigInt` with `currencyDigits`; `@erp/money` rounds
  half away from zero, which is not the safe side, and `@erp/ads` keeps its own function private. `rateUp(perEuroFrom, perEuroTo)`:
  12 digits, rounded up.
- `months.ts`: `monthRates(tx, { month, day, currencies, to })` locks the row of `ads_months` (insert, then `for update`), adds what
  is missing from `platform_api.fx_rates_on('ecb', day)`, never changes a stored rate, and gives per currency the rate or null.
  **The platform function is called before the caller's lock on the tenant's rows is held long**: `loadRates(day)` first (outside),
  `monthRates` takes its rows. Rates older than 10 days before `day`: none. The budget's own currency is `1`. `ratesForGuard(this,
  next)`: per currency the higher of both; null when both are null.
- `split.ts`: `setAccountLimits(tx, { limits: { accountId, amountMinor }[], setBy, now })`: accounts are this tenant's and not
  closed; amounts in the account's currency; sum converted **up** <= the budget row (`scope_id` = tenant id), else `over_budget` and
  nothing written; no budget row: `over_budget` for any amount over 0. `rescaleLimits(tx, { fromMinor, toMinor })` keeps shares,
  rounded down; one account gets all. A new account gets 0 (`openLimit`).
- **The peak** (Q41.1137): `peakOf(row, month)` is `peak_minor` when `peak_month` is that month, else `amount_minor` (no change was
  made in it). Every change of a limit writes `peak_month` = the present month in the account's own zone and `peak_minor` = the
  higher of `peakOf` **before** the change and the new amount. Nobody else reads the two columns. Else a limit of 500 with 300
  spent, lowered to 100 on the 10th, would count as passed and stop the platform for everybody.
- `ceiling.ts`: `ceilingOf(tx, { currency, rates })`: own value or 5,000 US dollars converted down; no rate: 0, so nothing is
  allowed. `setCeiling(db, actor, { amountMinor | null, currency })`.
- `funds.ts`: `readFunds(tx, currency)` = `fundsPort()?.view(tx)`; no port, null, or another currency: null. `leftMinor(summaryLeft,
  figuresNotBooked)`, never below 0; "not booked" is every managed account's campaign figure on days after `booked_through`.
- Callers hold the lock on `ads_settings`; each function says so in its comment and none takes a lock in another order than
  settings, months, funding, limits, accounts.
- The alarm for a budget above the ceiling is the caller's (TADSS12b).

## Done when

- `months.test.ts`: frozen, added currency, stale, missing, two callers at once store one rate; the higher of two months; JPY, KWD
  and EUR digits
- `split.test.ts`: generated splits (1,000, seeded) never pass the budget by one minor unit, also after a rescale; another tenant's
  account; closed account; no budget row; the peak: lowered on the 10th of a new month, raised, lowered twice, and two zones on the
  1st
- `ceiling.test.ts`, `funds.test.ts` with a fake port: every null, no port, a booked and an unbooked day
- `node autobuild/steps/tads-checks.mjs free` passes
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/limits/months.test.ts
  packages/server/test/advertising/limits/split.test.ts packages/server/test/advertising/limits/ceiling.test.ts
  packages/server/test/advertising/limits/funds.test.ts` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS12a` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS12a` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- `budget.set`, minimum budgets, alarms (TADSS12b); the guard's input (TADSS13).

## Review

By an agent that did not see the work, on Opus at high effort. Rounding: work five cases out by hand in each direction. Two callers
at once. A currency without a rate must never read as free to spend. A reviewer does not run the full `pnpm verify` (contract
section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS12a | second look at the split, the frozen rates, the ceiling and the reading of funds (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS12a'` |
```
