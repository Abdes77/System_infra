# Review of TADOS05 · Quota

Changed after the full run: packages/server-admin/test/advertising/overview/quota.test.ts

## Found and changed

1. **Low, test only.** Nothing proved that the higher `peak` stays when two runs write the same slot: with `greatest(kept.peak, excluded.peak)` replaced by `excluded.peak`, all 22 tests passed. "of two runs at once the higher value stays, whichever is written last" now has a fourth slot, in which the second run brings a higher sum with a lower second. With the same change to the product code it now fails; with the real code it passes.

No problem found in the product code, and none changed.

## Can a slot be written too low for good?

- **Clean-up in the middle: no.** The lower limit is asked of `clock_timestamp()`, which is evaluated after the statement's view of `ads_pace` was taken. `ads_pace_take` deletes only windows older than an hour by the same clock, so every window of a slot that passes the 50 minutes was still in that view.
- **A window still being counted: only in one rare case.** The upper limit is asked of `now()`, never later than the view. `ads_pace_take` counts nothing after its window ended, and its clean-up skips locked rows, so it does not wait there. What is left is a take that counted in time and needs more than a minute to commit; it is missing for good. The builder's report says so, and the minute is the margin of Q41.1930. I left it.
- **Two clocks: no.** Windows and slots use the clock of the same database; the tick's `now` is not used for writing. `quotaOf` uses the caller's `now` to read, with 5 minutes of margin before a slot counts as a gap.

## Also checked

- The statement on `erp_test` in a transaction that was rolled back, with real clocks, 3,591 windows of `app` and 60,000 of single objects: three slots with 1,800 each, as expected, in 7 ms, reading `ads_pace` through its primary key.
- Five more changes to the product code, one at a time, each made a test fail: `now()` for `clock_timestamp()`, no minute after the end, no `greatest` for `used`, the test prefix counted, `<=` for `<` at 35 days. The file was put back after each.
- The bucket and the platforms against `pacing.ts`, the columns against `4180_ads_overview.sql`, the place after `sweep`, the budget stops, that no tenant database is opened, and the two lists of parts outside `test/fleet`.
- The deviation "a gap counts from 5 minutes after the end of the slot" is sensible and recorded in `docs/DECISIONS.md`.

For later steps, not a fault here: the part runs last, as the spec says. If earlier parts used up the budget of every tick for longer than about 40 minutes, slots would be lost; they would show as gaps, not as low numbers.

No frozen contract file and none of the protected paths changed. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Commands, after the change

- `node autobuild/steps/tado-checks.mjs tests packages/server-admin/test/advertising/overview/quota.test.ts packages/server-admin/test/fleet`: 14 files, 139 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `tado-checks.mjs protected TADOS05`, `needs tadh`, `scope`: exit 0 each.
- `tado-checks.mjs verified TADOS05`: exit 0 before the change. After it, exit 1, asking for the line "Changed after the full run" that now stands at the top; not run again, because this report is the last action.
- The full `pnpm verify` was not run again: only a test changed (contract, section 1).
