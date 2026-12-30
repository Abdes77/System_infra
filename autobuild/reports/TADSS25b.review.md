# Review of TADSS25b

Eight changes, all made with a test. No way was found for one tenant's figures, names or ids to reach another, and no staff-only value in
the tenant's forms. The brief has no line for FABLE_OWED.md, so none was added.

## Found and changed

1. **Serious: cleared days were missing unseen.** `clearOld` deletes figures older than 25 months and keeps only one total per account.
   A report over such days gave too low a sum in every view, with `figuresThrough` saying all was read. `adsReport` and `figuresOf` now
   refuse them: `DaysNotKeptError`, code `DAYS_NOT_KEPT`, with `firstKept`. Both take an optional `now`.
2. **Medium: a closed account's unread days were not told.** One closed before its last days were read counted for `figuresThrough` only
   when it had a figure in the span. It now counts when it ran and has an unread day there. One connected and never read holds
   nothing back, or a wrong connection would blank `figuresThrough` for a year.
3. **Medium: a cost of 0 that nobody knows.** A lead on a day or an ad without any stored figure showed a cost per lead of 0. It is
   null now; with a stored figure of 0 it stays 0.
4. **Medium: codes of 41 to 60 characters failed the answer.** `ads_accounts.needs` and `stop_cause` hold 60, the form took 40. It takes 60.
5. **Ordered:** `funds.nextChargeOn` in `budget.get` is nullable.
6. **Ordered:** `parentExternalId` in `accounts.discover` is nullable.
7. **Others of the kind:** `feeMinor` and `feePercent` of `budget.get` are nullable: without a funds port or a `summary` the fee is not known.
8. **And** `termsVersion` there, because it names the fee.

Lines for all of these are in `docs/DECISIONS.md`.

## Checked and left

- **Sums.** The generated 60 days, A6-15 (10,000 in each view) and the new case of kept days (70 + 600 = 670) added up by hand. By reading:
  what is shown of ads is never above the campaigns, and the rest is the day less exactly that.
- **Plans of the statements.** After `vacuum analyze` on almost empty tables, 72,000 figures over 400 days: the report's statement 134 ms,
  `figuresOf` 31 ms, the ids of ads under 1 ms. No part is worked out again per row, though the planner expected one row.
- **The builder's choices** stand: strict answers, `key` with `currency`, `convertedTotal` beside the report, leads without an origin in
  the currency with the most spending, a provider with a foreign id not believed (A2-21).

## Open, for later steps

- **TADSS25c:** make `DAYS_NOT_KEPT` an error of the input, and answer null for an unknown fee, never 0.
- **TADSS25c:** `ceilingMinor` has no currency of its own; without a budget the tenant cannot tell which it is.
- **TADC, TADSS25c:** when a provider of customers is not believed, `customers` is 0 and the answer of `results` cannot say that it is
  unknown (`outcomesOf` can, in `gives`). The contract of the row has no place for it. The same holds for `spendMinor` of a row that has
  only leads, and for `feeMinor` without a funds port, which the brief sets to 0.
- **TADSS26a:** `limits.setCeiling` has no currency in the table, while `setCeiling` wants one. As the builder reported.

## Run after the last change

- `tads-checks.mjs tests` with the four files: ok, 133 tests. `pnpm test packages/api-contract packages/api-contract-admin`: 171 passed.
- `phases.mjs`: typecheck, lint and check exit 0. `free`, `scope`, `attacks --step TADSS25b`: exit 0.
- `pnpm test packages/server/test/advertising`: 603 of 604. The red one is the known one of TADSS22a (`keep.test.ts`, "keeps the sum of
  archive and rows at every slice", over 5 s). The step cannot pass a full run before that repair is in.
- The full `pnpm verify` was not run, by order.

## Files changed

- /tmp/claude-0/s/666679346476/scratchpad/lane4/packages/server/src/advertising/report/figures.ts
- /tmp/claude-0/s/666679346476/scratchpad/lane4/packages/server/src/advertising/report/report.ts
- /tmp/claude-0/s/666679346476/scratchpad/lane4/packages/server/test/advertising/report/report.test.ts
- /tmp/claude-0/s/666679346476/scratchpad/lane4/packages/api-contract/src/schemas/advertising.ts
- /tmp/claude-0/s/666679346476/scratchpad/lane4/packages/api-contract/test/advertising-schemas.test.ts
- /tmp/claude-0/s/666679346476/scratchpad/lane4/packages/api-contract-admin/test/advertising-schemas.test.ts
- /tmp/claude-0/s/666679346476/scratchpad/lane4/docs/DECISIONS.md
- /tmp/claude-0/s/666679346476/scratchpad/lane4/autobuild/reports/TADSS25b.review.md

No frozen contract file was changed, and no file was copied from elsewhere.

## Orchestrator

The code of the step is the code this review left. The test this review calls red (`keep.test.ts`, TADSS22a) was repaired before the step came in. The full verify ran on all of it in the main checkout: exit 0, 60,556 tests.
