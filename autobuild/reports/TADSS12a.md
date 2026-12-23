STATUS: DONE

Verify: exit 0 in 1165 s (1567 test files, 59980 tests)

The step was prepared and reviewed in a second lane (docs/DECISIONS.md, "TADS orchestrator"); this full run was made afterwards in the main checkout, on the code with the reviewer's changes. Where the text below says that the full run is still to come, this line replaces it.

Built in the second lane on top of TADSS05a before its gate (`2a06c460b`). No full `pnpm verify` was run and no `tads-checks.mjs save`:
both follow when the step is brought into the main branch, so the line that `verified` asks for is missing here on purpose.

Size: 876 + 1,616 lines (code + tests), 13 lines of attack case, 7 lines of docs/DECISIONS.md.

## Done when

All commands ran in the lane's own namespace and database.

- `split.test.ts`, the share: `over_budget` one unit above the free total (also A8-19); up, down, all of the budget, five times the budget and
  back to the old shares; two `budgetShareChanged` at once; one beside two calls of `setAccountLimits`; twenty first callers of
  `lockSettings`: one row, never two inside; the same results without a port. Passed.
- `share.test.ts`: `shareMonths` in 12 cases (no account, Kiritimati, Pago Pago, both; ends of months and of a year); the order settings, months,
  funding, share, limits, read from the statements; a port that throws, answers -1, half a unit, more than a safe integer or nothing fails
  `budgetTotal`, `setAccountLimits` and `budgetShareChanged`, and nothing is written; the port's text; no file of `limits/`, `changes/`, `watch/`
  uses `look`, with four planted calls that are found. The text in the test was compared once with `git show 24c34d597:…/HANDOVER.md`: equal but for
  `look`. Passed.
- the attack case of my own: A8-19 in `others-money.json`. A2-20, A3-25, A7-12 and A8-7, which name this step, run too.
  `node autobuild/steps/tads-checks.mjs attacks --step TADSS12a`: `asked for 5`, ok, exit 0.
- `months.test.ts`: frozen, added currency, stale (10 days yes, 11 no), missing, two callers at once with and without the row, the higher of two
  months, JPY, KWD and EUR digits, ten amounts by hand in each direction. Passed.
- `split.test.ts`: 1,000 generated splits (ten seeds of 100, four currencies, amounts at the limit and one over it) and a rescale after each
  accepted one, checked by a second calculation in the test; another tenant's account, closed account, no budget row; the peak: lowered
  on the 10th, raised, lowered twice, two zones on the 1st. Passed.
- `ceiling.test.ts`, `funds.test.ts`: every null, no port, booked and unbooked days, a closed account, another tenant. Passed.
- `node autobuild/steps/tads-checks.mjs free`: ok, exit 0. `scope`: ok, exit 0.
- `node autobuild/steps/tads-checks.mjs tests <the five files>`: `Test Files 5 passed (5)`, `Tests 145 passed (145)`, 19 s, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. The test files, which `typecheck` leaves out, were
  type-checked once by hand: exit 0.
- All of `packages/server/test/advertising`: 11 files, 271 tests passed (before the generated splits were cut from 4 x 250 into 10 x 100).
- 15 planted mistakes (rounding, missing rate read as 0, share not taken off, each lock, order of the locks, closed accounts, age of rates,
  peak, booked day and more): each made at least one test fail. One, the lock on the month's row, was found only after the test was made
  stronger.

Rule 14: no search; the step is limits and locks of our own tables. Used what exists: `currencyDigits`, `isRate`, `normalizeRate`, `isCurrency` of `@erp/money`, `core/clock.ts`, `commitChange`, `platform_api.fx_rates_on`, `ads_due_put`. Only the rounding up and down is new, because `@erp/money` rounds to the nearest. No package added, no file copied.

Provides: below `packages/server/src/advertising/`; `Rates` is `Readonly<Record<string, Rate | null>>`, per currency the rate to the budget's.
- `core/settings.ts`: `lockSettings(tx): Promise<AdsSettings>` (`state`, `mode`, `onlyPlatform`, `termsVersion`, `wanted`, `ceiling`).
- `limits/money.ts`: `Amount`, `Rates`, `convertUp(minor, from, to, rate)`, `convertDown(…)`, `mostFor(total, from, to, rate)` (the most that `convertUp`
  keeps within a total), `sumUp(amounts, to, rates): bigint | null`, `rateUp(perEuroFrom, perEuroTo)`, `higherRate(a, b)`, `rateOrNull(value)`,
  `checkedMinor(minor, what)`, `amountOf(minor, currency)`.
- `limits/months.ts`: `loadRates(day, platform?): Promise<FxRateRow[]>` (before the transaction), `ratesOn(rows, { day, currencies, to }): Rates` (stores
  nothing), `monthRates(tx, { month, day, currencies, to, rows })`, `ratesForGuard(first, second)`, `limitRates(tx, { now, to, rows })`,
  `shareMonths(tx, now)`, `nextMonth(month)`, `CEILING_CURRENCY`.
- `limits/ceiling.ts`: `ceilingOf(tx, { currency, rates }): Promise<number>`, `setCeiling(db, actor, { amountMinor | null, currency })`.
- `limits/funds.ts`: `readFunds(tx, currency | null)`, `notBookedMinor(tx)`, `leftMinor(summaryLeft, figuresNotBooked)`.
- `limits/share.ts`: `budgetRow(tx)` (`amountMinor`, `currency`, `splitMinor`, or null), `budgetTotal(tx, { now, rates }): Promise<BudgetTotal>`,
  `budgetShareChanged(db)`.
- `limits/split.ts`: `setAccountLimits(tx, { limits, setBy, now, rates }): Promise<LimitChange[]>`, `rescaleLimits(tx, { toMinor, now, rates }):
  Promise<LimitChange[]>`, `openLimit(tx, { accountId, setBy, now })`, `peakOf(row, month)`, `LimitRow`, `LimitChange`, `LimitSetBy`.
- `share-port.ts`: `BudgetSharePort`, `registerBudgetShare(port)`, `budgetShare()`.
- How a caller goes: `rows = await loadRates(localDayOf(now, 'UTC'))` outside; inside `lockSettings`, `budgetRow`, `limitRates(tx, { now, to: budget.currency,
  rows })`, then the function.

Deviations: the four points below; the reasons stand in docs/DECISIONS.md.
- The functions take `rates` (or `rows`), which the short signatures of the brief leave out.
- `setAccountLimits` throws `ValidationError` with a code; `no_rate`, `not_found` and `account_closed` are codes beside `over_budget`.
- `setCeiling` also wakes the watchdog and refuses an actor who is no staff member.
- Two files the brief does not name: `packages/server/test/advertising/limits/setup.ts` (helpers of the five tests) and the attack case in
  `attacks/others-money.json`.

For the reviewer and the next steps:
- Every rescale rounds down, so many changes of the share lose a unit each, and a total of a few units leaves limits that no longer hold the
  shares. The brief keeps them for a total of 0 only; the tables have no place for a share.
- When the limits stand above the free total (the share took all of it), a call that lowers one account and still leaves the sum above it is
  refused, as the brief's rule says. Setting all to 0 always works.
- The ceiling is converted with the same rates as the costs, the higher of the months, as the brief's signature has it; so it can move a
  little with the exchange rate.
- TADSS12b: a change of the budget's currency leaves `split_minor` in the old currency, and the months already begun have no rates to the new
  one. Judge a wanted budget with `ratesOn`, which stores nothing, before a month is begun.
- TADSS11a: `openLimit` gives 0; for a first account call `rescaleLimits` with the `freeMinor` of `budgetTotal` after it.
- TADSS26a: `setCeiling` with `amountMinor` null ignores `currency`.

Skipped: nothing but the full run named at the top; the step needs no account or key.
