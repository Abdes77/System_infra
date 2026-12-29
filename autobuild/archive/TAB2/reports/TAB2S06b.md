STATUS: DONE

# TAB2S06b · The baseline read from history, and the forecast stored at the start

Built `baselineOf` (packages/server-admin/src/experiments/baseline.ts), `tenantBaselineOf`
(packages/server/src/experiments/tenant-baseline.ts) and `startForecast`
(packages/server/src/experiments/start-forecast.ts, shared by both homes). Both starts store `forecast`; both
refuse a goal key that cannot be measured.

## Done when

- `node autobuild/steps/tab2-checks.mjs tree TAB1S06 TAB7`: `tab2-checks: TAB1S06, TAB7 in the tree`.
- `node autobuild/steps/tab2-checks.mjs named 'the sample is made again from signups|a start whose forecast fails still starts|the stored forecast knows hitShare and challengers|a goal key that cannot be measured' packages/server-admin/test/experiments/baseline.test.ts packages/server/test/experiments/tenant-baseline.test.ts`:
  `tab2-checks: 15 tests passed, every asked name among them`. The 20 signups are worked out in a comment
  (mean 1755, spread 2705.08, caps 9000 and 60000); the test with three versions is compared with `forecast`
  called with written-down values, in both homes.
- 5,000 signups (the newest of 5,100) with their entries: 84 ms, 100 ms and, in the full verify, 79 ms. The test
  demands under 3,000 ms. One in five of the 5,000 has entries, two each.
- `pnpm test packages/server-admin/test/experiments packages/server/test/experiments`: 18 files, 429 tests passed,
  the stories `platform life` and `tenant life` among them.
- A goal made with `revenueGoal` from the figures passes `checkTest`: asserted in the sample test.
- `pnpm test:split packages/server/test/experiments`: 11 files, 222 tests passed. Vitest then printed once
  `close timed out after 10000ms` (its own servers were slow to exit). Two of the files, run alone in split mode
  afterwards, did not print it; the whole folder was not run in split mode a second time.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. After these runs one comment
  in tenant-store.ts changed; the full verify ran after that.
- Full `pnpm verify` through tab2-verify.sh: `VERIFY-END exit 0 in 1172 s` (63,862 passed, 48 skipped; this step
  skips none).

Verify: exit 0 in 1172 s

Rule 14: nothing generic. The arithmetic is TAB2S06c's, the values are `measureRevenue`, the forecast is TAB7's.
Looked for a time limit helper in this repository: `answerOf` (server-admin) and `withinDeadline` (health/facts.ts)
do the same few lines, but the first is in a package the server may not import and the second is private to its
file; `within` in start-forecast.ts is therefore a third small copy.

Settled details:
- A person counts once in the revenue sample, from the first signup of the last 180 days on; two signups of one
  person are one unit. `unitsPerDay` counts people too, also those whose goal time is not over.
- "A goal measured by `measureRevenue`" is one whose kind has `measure` and that has the shape `revenueGoal` makes:
  measure `amount`, a currency, key `revenue_<n>d` (`isRevenueGoal`, beside `revenueGoal`).
- A person whose value is null (no exchange rate) is left out of the sample, as a test leaves such a unit out.
- Ended tests count when they hold a goal of the same key, measure and currency. All sources and stages are summed.
  Their days run from the start to `intake_until` or the end, whichever is first; for a watched test to the end.
  Units are the `n` of every version, without `:missing`.
- A bad key is refused with path `goals[i].key` and code `format`, for every bad goal at once.
- A start waits at most 5 seconds for its forecast, then starts with null and reports the code `no_answer`.

Deviations:
- **No savepoint.** Tried against the database: with this driver a transaction that had a failed statement is
  rolled back at its end, also after `rollback to savepoint` (`REJECTED 22012`). So the figures are read on another
  connection, and nothing that can fail for the forecast's sake runs in the start's transaction. The forecast is
  written by the same update as the move, not by a second one after it.
- A tenant's start reads its figures before `commitChange` (an extra read of the draft, then the totals). The change
  is still decided on the locked row of the same `rev`.
- The key check stands in `startQuestion` (moves.ts), which both homes ask before the gate, not twice in the stores.
- `forecastInputOf` answers null for a spread of 0 (test added). Without it a history in which nobody paid gave the
  shortest forecast of all.
- `tenantBaselineOf` takes an optional `goal` as `baselineOf` does; the start needs the test's own goal.
- Outside "Owns": start-forecast.ts (new), one function in goals/revenue.ts, the check in moves.ts, and the list of
  public names in packages/server/test/experiments/kinds.test.ts (13 names added).

For later steps:
- Ask: `baselineOf(kind, subject, { now, goal?, fallback? })` from `@erp/server-admin`'s experiments index (process of
  role admin), `tenantBaselineOf(db, kind, subject, { now, goal? })` from `@erp/server/experiments`. Without `goal`
  the kind's own winner goal is used. For a draft: `forecastOf(goal, figures, shares, now)`.
- `fallback` is `{ seatMinor, payShare, days }`: the price of one seat for a month in minor units of the goal's
  currency, the share of people expected to pay, and the paid days of the goal (without the trial). It is used only
  for a revenue goal when nobody in the sample paid.
- A start has no `fallback`: while nobody has paid yet, the stored forecast has both days null, although the draft's
  forecast with a `fallback` had numbers. The first test of a kind that reads ended tests also has null days.
- TAB4: `daysFor20` or `daysFor50` null means "above 3,650 days" or "cannot be said"; the code `little_history` stands
  beside it only below 50 values. A `forecast` that is null as a whole means that it failed.
- TAB5: a revenue goal must keep the key `revenueGoal` gives, or its figures come from ended tests.
- Known limits: a goal time of 180 days or more leaves no sample. A deleted company that never paid leaves no trace,
  so the share that pays reads a little too high. A platform start holds its connection while it reads with a second
  one of a pool of 4: when starts hold all four at once, they wait the 5 seconds and start without a forecast
  (tested with six at once).

Skipped: none.
