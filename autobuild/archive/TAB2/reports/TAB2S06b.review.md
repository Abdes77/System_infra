# Review of TAB2S06b, together with TAB2S06c

One problem found and repaired.

## Found and changed

1. **Medium: too few units a day from ended tests, so a forecast far too long.** The engine measures units only while a
   test is open (F8). A unit of the last `afterHours` before the end never gets a result and is in no total, but its
   days were counted. A test stopped after 20 days with a goal of 14 days gave 6 days of units over 20 days, less than a
   third of the real number. `forecast` adds the wait itself, so it was counted twice; TAB4 would refuse tests for it.
   - Now these days end `afterHours` (of the goal as that test stored it) before the test's end when the kind has
     `measure`. Where totals are handed in nothing changed: there a shorter time could make a forecast too short.
   - `unitDays` in packages/server/src/experiments/tenant-baseline.ts, used by both homes. Exported, so one name more in
     the list of packages/server/test/experiments/kinds.test.ts.
   - One new test in each home. One planted test in packages/server-admin/test/experiments/baseline.test.ts changed: the
     watched one now ends 8 instead of 10 days ago, so that its counted days are still 20; no expected value changed.
   - One line in docs/DECISIONS.md.

## Checked, no change needed

- The sample by hand: 35,100 / 20 = 1755, squares 207,950,000, spread 2705.08, caps 9000 and 60000, further mean 4305.
- `ForecastInput` for shares 5000, 3000, 2000 and 10 units a day: `share` 2/7, `unitsPerDay` 7, `challengers` 2, with
  `spread`, `hitShare`, `goal` and `afterHours` as the contract's comments say.
- `leadOf` takes `baseline` from values cut at `capMinor` and `uncutBaseline` from those cut at `uncutCapMinor`; `mean`
  and `uncutBaseline` of the figures are made the same way.
- Few payers: a small `hitShare` raises the least number of units. Nobody paid: spread 0 gives no forecast.
- The start: a failure or 5 seconds without an answer gives null and a report, and the start goes on. No savepoint: the
  same limit of the driver is already written at `subjectBusy`. The tenant's forecast is read before the change, for the
  same `rev`. The platform's start can hold its row and subject lock up to 5 seconds longer.
- The key check comes before the gate in both homes. The tenant query names its tenant; only numbers leave.

## Known limit, left as the brief says

- The spread is that of values cut at the cap of today's figures (or of the old tests), not at the test's own
  `capMinor`. When a goal keeps a much higher cap than the figures at its start, the forecast is somewhat too short.
  TAB4 and TAB5 avoid it by making goal and forecast from the same figures.

## Commands after the change

- `tab2-checks.mjs named …` of the brief: 17 tests passed, every asked name among them.
- `pnpm test packages/server-admin/test/experiments packages/server/test/experiments`: 18 files, 431 tests passed; 5,000
  signups in 96 ms.
- `pnpm test:split packages/server/test/experiments`: 11 files, 223 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The full `pnpm verify` was not run again: TAB2-common.md leaves it to the next step's run. The builder's record
  (TAB2S06b.verify.json) is of the code before this change.

No frozen contract file changed, by the step or by this review. No file was copied from elsewhere.
