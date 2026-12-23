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
- the hand-over of part 39, sections "The port" and "TADS" 1 to 4: `git show 24c34d597:autobuild/specs/part-39/HANDOVER.md`
- docs/design/part-41.md lines 158 to 174 (4.1)
- packages/server/src/money/rates.ts lines 1 to 60 and packages/db/src/contract.ts (`fx_rates_on`, `FxRateRow`);
  packages/money/src/{rates,convert,currencies}.ts
- packages/server/src/workflows/usage.ts (a locked row and an upsert)
- packages/server/src/advertising/funds-port.ts
- packages/db/migrations/tenant/4110_ads_accounts.sql, 4111_ads_limits.sql

## Owns

- packages/server/src/advertising/limits/{money,months,split,share,ceiling,funds}.ts, share-port.ts, core/settings.ts
- packages/server/test/advertising/limits/{months,split,share,ceiling,funds}.test.ts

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
  closed; amounts in the account's currency; sum converted **up** <= `freeMinor` of `budgetTotal` (below), else `over_budget` and
  nothing written; no budget row: `over_budget` for any amount over 0. It writes that total into `split_minor` of the budget row.
  `rescaleLimits(tx, { toMinor, now })` keeps shares: each limit times `toMinor` ÷ `split_minor`, rounded down, then `split_minor` =
  `toMinor`; one account gets all; `split_minor` null: no limit was ever set, only a single open account gets all. **`toMinor` 0
  writes nothing**: limits and `split_minor` stay, else the shares would be lost for good; nothing can be spent meanwhile, because
  the guard's total is 0. A new account gets 0 (`openLimit`).
- **The peak** (Q41.1137): `peakOf(row, month)` is `peak_minor` when `peak_month` is that month, else `amount_minor` (no change was
  made in it). Every change of a limit writes `peak_month` = the present month in the account's own zone and `peak_minor` = the
  higher of `peakOf` **before** the change and the new amount. Nobody else reads the two columns. Else a limit of 500 with 300
  spent, lowered to 100 on the 10th, would count as passed and stop the platform for everybody.
- `ceiling.ts`: `ceilingOf(tx, { currency, rates })`: own value or 5,000 US dollars converted down; no rate: 0, so nothing is
  allowed. `setCeiling(db, actor, { amountMinor | null, currency })`.
- `funds.ts`: `readFunds(tx, currency)` = `fundsPort()?.view(tx)`; no port, null, or another currency: null. `leftMinor(summaryLeft,
  figuresNotBooked)`, never below 0; "not booked" is every managed account's campaign figure on days after `booked_through`.
- Callers hold the lock on `ads_settings`; each function says so in its comment and none takes a lock in another order than
  settings, months, funding (through the port's `view`), `finder_shares` (through the share's `view`), limits, accounts.
- The alarm for a budget above the ceiling is the caller's (TADSS12b).
- **Settled: one step, not split; up to about 2,000 lines with tests is accepted.** The parts below lock and compute the same rows
  as the split, and a half of them could not be tested. Tests table-driven; never `STATUS: BLOCKED` for size.
- `core/settings.ts`: `lockSettings(tx)` first makes sure the row of `ads_settings` exists (`insert … on conflict do nothing`), then
  reads it `for update`. **Every later step takes the tenant's lock with it**, and no other way: without a row two first callers
  would both hold "nothing".
- **The share of lead finding** (part 39; the owner's budget pays for advertising and for finding customers). `share-port.ts` is the
  block of `git show 24c34d597:autobuild/specs/part-39/HANDOVER.md` ("The port"), word for word, comments too, with one more,
  **optional** member for display, asked by TADO: `look?(db: TenantDb, months: string[]): Promise<{ claimedMinor: number; openMinor:
  number }>`, comment "No lock. For display only: nothing may decide on it." None registered, now and until TLFM is in `main`: both
  amounts are 0 and everything is as without it.
- `months.ts`: `shareMonths(tx, now): Promise<string[]>`, sorted, each once: every **UTC** month that this month or the next month
  of any account of the tenant touches in the account's own zone, and always the present and the next UTC month, also without an
  account.
- `share.ts`: `budgetTotal(tx, { now, rates })` → `{ budgetMinor, ceilingMinor, claimedMinor, openMinor, freeMinor, currency }`:
  `freeMinor` = min(budget in force, ceiling) less `claimedMinor`, never below 0; no budget in force: 0. The caller holds settings
  and months; it calls `readFunds` first (the funds port's `view` locks `ads_funding`) and only then `budgetShare()?.view(tx, await
  shareMonths(tx, now))`. A port that throws or answers a negative or unsafe number: throw, never 0. The one place that reads the
  share: split, budget (TADSS12b), guard input and `adsNeeds` (TADSS13) all take it from here.
- `share.ts`: `budgetShareChanged(db): Promise<void>`, called by part 39 after its own commit: `now = adsNow()` in a variable; one
  `commitChange` (event `advertising.limits.changed`) whose `apply` takes the locks, `budgetTotal`, `rescaleLimits`, and nothing
  after the last statement, so that TADA can add one there; then `ads_due_put` for `watch` at `now`. No budget in force, or the same
  total: no limit written, the wake all the same. **It imports no planner.** TADSS23 adds the watchdog's run after the commit.
- `share-port.ts`, `shareMonths`, `budgetTotal` and `ceilingOf` can be imported anywhere below `advertising/`.
- That a stored rate never changes is a rule of `monthRates` alone; both app roles could update the column.

## Done when

- `split.test.ts`, the share: `over_budget` one minor unit above the free total; share up, down, above the whole budget (0, never
  negative: limits stay as they are) and back again: the old shares; two `budgetShareChanged` at once and one beside
  `setAccountLimits`; a tenant without a row of `ads_settings`, twenty callers at once: one row; without a port the results are
  those from before
- `share.test.ts`: `shareMonths` with no account, with Kiritimati and Pago Pago on the last and first day of a month and a year; the
  order of the locks; a port that throws, or answers -1, fails the caller; the port's text against the hand-over but for `look?`; no
  file of `limits/`, `changes/` or `watch/` calls `look` (a search, with a planted call)
- one attack case of your own (contract section 4) in group `others-money`: staff set limits up to the whole budget while lead
  finding holds a part of it
- `months.test.ts`: frozen, added currency, stale, missing, two callers at once store one rate; the higher of two months; JPY, KWD
  and EUR digits
- `split.test.ts`: generated splits (1,000, seeded) never pass the budget by one minor unit, also after a rescale; another tenant's
  account; closed account; no budget row; the peak: lowered on the 10th of a new month, raised, lowered twice, and two zones on the
  1st
- `ceiling.test.ts`, `funds.test.ts` with a fake port: every null, no port, a booked and an unbooked day
- `node autobuild/steps/tads-checks.mjs free` passes
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/limits/months.test.ts
  packages/server/test/advertising/limits/split.test.ts packages/server/test/advertising/limits/share.test.ts
  packages/server/test/advertising/limits/ceiling.test.ts packages/server/test/advertising/limits/funds.test.ts` passes, and so do
  the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS12a` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS12a` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- `budget.set`, minimum budgets, alarms (TADSS12b); the guard's input (TADSS13).

## Review

By an agent that did not see the work, on Opus at high effort. Rounding: work five cases out by hand in each direction. Two callers
at once. A currency without a rate must never read as free to spend. The share: can one euro be promised to advertising and to lead
finding at once? A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS12a | second look at the split, the frozen rates, the ceiling and the reading of funds (money); `budgetTotal` with the share of lead finding, `budgetShareChanged`, `lockSettings` (independent review done on Opus at high) | `git log --oneline --grep '^TADSS12a'` |
```
