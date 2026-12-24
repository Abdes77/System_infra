STATUS: DONE

Done when:
- the guard under 4 ms, one month and two: `node autobuild/steps/tadk-checks.mjs speed 4`: `one month 0.73 ms, two months 0.78 ms` (3.57 and 3.70 ms before the step)
- the package's tests: `node autobuild/steps/tadk-checks.mjs time 15`: `3393 tests, 12.9, 12.7, 12.3 s; median 12.7 of 15`; two earlier runs of the same check gave medians of 12.6 and 12.3 s. Before the step, measured here the same way: 17.3, 15.7, 15.7 s
- `Same answers:` and `Tests:` below
- `... run spend item guard watch`: `533 cases answered as expected`; `... spot spend item guard watch turns`: ok; `... kept spend item guard watch`: `457 cases kept, 2 corrected with a reason`; `... exports TADKS13B`: `13 values and every type`; `... hardlimit`: ok; `... mended TADKS13B`: `spend.ts: 9580 answers as before`, `total.ts: 4006 answers as before`
- number of tests of the package: 3,393 before, 3,393 after
- `pnpm test packages/ads/`: 33 files, 3,393 tests pass; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0

Verify: exit 0
Verify time: 1572 s
Rule 14: nothing generic is built here, so nothing was searched. In use as before: `@erp/money`, `fast-check`.
Settled details: the lines of TADKS13B in docs/DECISIONS.md. In short: `readItem` reads one item more into an account that was read; after a change only the looks that are new are worked out; budgets and figures are lists in order of the day in place of maps; what is kept beyond a call has a bound and is found by a text or a number, never by an object of the caller.
Speed: `guardChanges` 3.57 and 3.70 ms before, 0.73 and 0.78 ms after (best median of five series, one month and two). Small inputs as the tests make them, best of eight rounds: 1,500 calls of the guard 300 to 320 ms before, 117 to 135 ms after; the watchdog 120 and 55 to 62 ms; `worstCase` 92 and 44 to 48 ms.
Same answers: old and new `src` side by side, equal byte for byte. Saved before the first change, with fixed seeds: 12,506 inputs each for `guardChanges`, `watchSpend` and `worstCase` (506 fixed cases and 12,000 generated: broken values, other orders, month ends, all platforms) and 74,615 calls of `itemAfter` (the 27 fixed cases among them). A second generator, wilder than those of the tests (up to 14 changes on a few items, starts of campaigns in flight, rows out of order or far ahead, amounts of 100,000,000,000, nine zones, month ends): 69,891 inputs each for the same three, 174,847 of `accountCost` and `tooOld`, 602,583 of `itemAfter`, 0 different. The scripts are not kept.
Same inputs: what every changed generator gives for the seeds of the tests, 38,080 values, compared with prototypes, `-0` and shared objects: 0 different. All inputs and answers of the 300 stories of `months-guard.test.ts` before and after the change of `shown`: one hash. `referenceWorstCase` on 12,400 inputs: 0 different.
Tests: seconds before > after (medians of 3 and of 5 runs of the whole package), tests, runs of each `fc.assert`; tests and runs are the same before and after
- calendar 1.36 > 1.40, 56 tests, 1,000 and 5,000; guard-broken 2.45 > 1.76, 5, 500 per seed and 300; guard-limits 2.61 > 1.58, 4, 500 per seed; months-guard 2.74 > 1.59, 10, no `fc.assert`, 30 stories per part; months-same 1.97 > 1.31, 8, 200 and 200 per seed; spend-properties 1.62 > 1.22, 32, 200, 100, 200, 150, 100 per platform and 300
- faster by what they use (`src`, `guard-inputs.ts`, `spend-items.ts`, `kept-hashes.ts`, `apply.ts`, `pairs.ts`, `reference/`), the test file itself as it was: guard-order 2.62 > 1.72, 4 tests; months 2.34 > 1.69, 8; months-watch 2.37 > 1.25, 10; worst-case 2.01 > 1.64, 232; spend-same 2.01 > 1.55, 12; watch 1.92 > 1.46, 122; watch-broken 1.86 > 1.41, 11; hard-limit 1.43 > 0.85, 14; diff-create 2.04 > 1.77, 59; diff-apply 1.93 > 1.53, 6; diff-apply-2 1.86 > 1.52, 5; diff-apply-3 1.54 > 1.16, 4 (200 pairs per seed in `pairs.ts`)
- calendar is not faster: what it does is ask the formatters, and it keeps its watch on `formatToParts`, so `src/calendar.ts` still reads the parts
- in all changed files the numbers of runs, the seeds and the `it.each` lines are the same text as before
For the reviewer: `git diff` does show lines with `expect` changed. In six files a comparison now stands before its `expect`, which is asked only when they differ: by `Object.is` or `!==` on texts (what `toBe` compares), by the length of a list of what is wrong, or by the same condition. Tried by breaking `src` (caps, starts on broken data, pauses, the watchdog at a month end, `addDays`, `isDay`, a budget in flight, `endDayMoved`) and the expected values in `pairs.ts` (a budget, a marker): each of these tests fails as it should.
Mended: packages/ads/test/guard-inputs.ts: slower than needed: the arbitraries of changes, items and the rest of an input are made once; `broken` copies only what holds the broken value
Mended: packages/ads/test/spend-items.ts: slower than needed: the arbitraries of an account are made once per platform and day
Mended: packages/ads/test/kept-hashes.ts: slower than needed: the keys of changes are kept by the text of what they are made of, and the hash of an ad by its text too
Mended: packages/ads/test/apply.ts: slower than needed: the ids that are taken were collected anew for every object that was made
Mended: packages/ads/test/pairs.ts: slower than needed: an `expect` for every ad that was equal
Mended: packages/ads/test/guard-limits.test.ts: slower than needed: an `expect` for every selection with nothing wrong in it
Mended: packages/ads/test/guard-broken.test.ts: slower than needed: an `expect` for every verdict that was right
Mended: packages/ads/test/months-same.test.ts: slower than needed: an `expect` for every verdict that was right
Mended: packages/ads/test/spend-properties.test.ts: slower than needed: an `expect` for every range that was right
Mended: packages/ads/test/months-guard.test.ts: slower than needed: the rows an account shows were made, filtered and added in three passes
Mended: packages/ads/test/calendar.test.ts: slower than needed: 15,000 `expect` for days that were right, and each day text made twice
Mended: packages/ads/test/calendar-zones.ts: slower than needed: the offset of a day was read from the parts of a formatter, not from its text
Reference faster: spend.ts: an account finds its first open day once, amounts are added as numbers inside a group, and weeks, months and the day a change works on are worked out once
Reference faster: total.ts: the month after a month is kept
Deviations: none in what is answered. Inside the package, not exported by `src/index.ts`: `ItemBook.rows` and `read` are lists, `marks` is gone, `tooOld` takes the day as a third argument that may be left out, `raisingReasons` takes the ledger, `accountCost` may be given the account as it was read.
Skipped: none
