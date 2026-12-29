# Review of TAB2S06a

One problem found and repaired; no frozen contract file was changed.

1. **Medium, repaired.** `measureRevenue` asked for the rate of every row in another currency, also of rows
   outside the goal's days, although `countedMinor` needs none for them (M10, M11). The rates are asked one after
   the other. A company unit brings all its rows, for years, so a slice of 500 companies that pay in dollars could
   ask for some hundred days it does not need, more than the shared cache keeps (300), inside a job of 20 seconds.
   Now `countedMinor` itself says which rate is missing, and only that one is read, once for each currency and
   day. The values are the same. File: `packages/server/src/experiments/goals/revenue.ts`.
   Test: `three companies of one person: one older, one refunded, one in dollars at the rates it needs` in
   `packages/server/test/experiments/goals-revenue.test.ts`; it failed before the repair (it also asked for
   2026-05-11) and passes now.

The questions of the brief:

- **A person with several companies:** the new test follows it from the table to the value. The older company is
  left out by `signedUpAt`, the refunded one adds up to 0, 5,000 US cents at 1.25 give 4,000.
- **Money counted for two units of one test:** no, while the units of a test are of one type: a row has one
  `user_id` and one `tenant_id`, `revenue_of` gives each row once, and each group of 500 counts only its own
  units. A test that mixed persons and companies would count a row twice; no code here stops a kind from doing
  so. TAB5 and TAB6 must use one type for each test.
- **A currency the ECB does not publish:** the value stays null for good, unless the goal has that currency.
  Payers are then missing while units that paid nothing count as 0, which lowers the mean of their version. The
  builder's report says so under `For later steps:`; the tick or the kind has to show these nulls. Not repaired
  here: M11 asks for null.

Also checked, no change needed: the refusal for other roles goes through; upper case and unknown units are left out;
the limits of `signed_up` and `paid`; the makers against `checkTest`; the added lines of `kinds.test.ts`
only list the new exports. The test's rows cannot be emptied by the 400-day clearing in `daily.test.ts`, whose clock is
in 2020, and its band of rates does not meet the bands of the other rate tests.

Commands after the repair: the `named` command of the brief (35 tests passed, every asked name among them);
`kinds.test.ts` and `revenue-window.test.ts` pass; `node tools/verify.mjs --only typecheck`, `--only lint` and
`--only check` each exit 0; the types of the test file were checked with a temporary tsconfig, now removed. The full
`pnpm verify` was not run again: `TAB2-common.md`, "For every reviewer", leaves it to the next step, so
`autobuild/reports/TAB2S06a.verify.json` is from before this repair.
