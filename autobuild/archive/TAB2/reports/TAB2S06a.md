STATUS: DONE

TAB2S06a, revenue as a goal. Code: `packages/server/src/experiments/goals/revenue.ts`, exported from `packages/server/src/experiments/index.ts`. Tests: `packages/server/test/experiments/goals-revenue.test.ts` (34 cases).

Done when:

- `node autobuild/steps/tab2-checks.mjs named 'WS01..12|60 of 365 days|a company the person had before does not count|a refund leaves 0|no rate is null' packages/server/test/experiments/goals-revenue.test.ts` printed `tab2-checks: 34 tests passed, every asked name among them`. The file runs all 14 window stories with rows and rates in the database, 500 units in one call of `revenue_of`, a deleted company that still counts, and both shown goals at their limits.
- Each goal of the three makers passes `checkTest`: case `the goals > pass checkTest`.
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each exited 0. The full run (`tab2-verify.sh`, run `TAB2S06a`) printed `VERIFY-END exit 0 in 1339 s`.

Verify: exit 0 in 1339 s

Rule 14: nothing generic. The arithmetic is the existing `entriesOfUnit`, `countedMinor` and `referenceRateOn`; no package was searched for or added.

Settled details:
- The goal's time of `signed_up` and `paid` runs from `seenAt` to `seenAt + afterHours` as instants, both ends counted. Revenue keeps the UTC days of M10, so `paid` and a revenue value can differ for a payment on the last day.
- A unit is read only as a lowercase uuid (as the database writes it), with or without `user:`. Another spelling would find no row and answer a false 0, so it is left out.
- More than 500 units are read in groups of 500, one `revenue_of` call each. Each group counts only its own units, so no row is counted twice.
- All three goals have tolerance 0.1 unless given (`tolerance?` of `revenueGoal`). Keys: `revenue_<days>d`, `signed_up`, `paid`.
- `measureRevenue` throws a `TypeError` for a goal without a currency.

For later steps:
- TAB5: a person must be drawn before its signup is created, because only workspaces made at or after `seenAt` count (for `signed_up` and for the person's revenue).
- A kind's `measure` passes its `PlatformApi` to these functions and runs only in the platform's tick (`erp_admin`); another role gets the database's refusal (42501).
- A test holds one `paid` goal: the key is fixed, so `paidGoal` at 168 hours and at the revenue hours cannot both be in one test.
- A company unit counts every payment of its tenant inside the goal's time; a person unit only those of companies signed up at or after `seenAt`. In one test with units of one type no payment reaches two units (a row has one `user_id` and one `tenant_id`).
- A null stays null for good when the ECB publishes no rate for the row's currency or the goal's currency and the two differ. Such a unit never gets a value, so units that paid in that currency are missing from the test's figures while units that paid nothing count as 0. This lowers the mean of the version they are in. A kind or the tick should show or count these nulls.

Deviations:
- `packages/server/test/experiments/kinds.test.ts` (outside "Owns"): its list of the public names of `@erp/server/experiments` got one line for each of the six new exports. The first full run failed on exactly this case (exit 1 in 1236 s); nothing else in the test changed.
- The stories are stored by direct insert into `platform.revenue_entries` and `platform.fx_rates` as the migrator, with ids of this run, not through `revenue_put` and `fx_rates_put`: the latter refuses days older than 120 days. The test empties the stored rates of 1 June 2025 to 30 June 2026 around itself.
- The new test file is not in `tab2-types.json` (frozen for a builder). Its types were checked once with a temporary tsconfig, which passed.

Skipped: none.
