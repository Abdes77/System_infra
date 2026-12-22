STATUS: DONE

# TADNS05: Anomaly, fatigue and comparison

`anomaly` (`packages/ads-signals/src/anomaly.ts`), `fatigue` (`src/fatigue.ts`) and `compareRates`
(`src/compare.ts`) are built and exported from `src/index.ts`. The last two share `twoShareZ` in
`src/number.ts`, which is not exported from the package. Every case of the three case files passes under
happy-dom and node. No frozen case, `types.ts`, `defaults.ts` or function of another step was changed.

## Done when

- `node autobuild/steps/tadn-checks.mjs tables anomaly fatigue compareRates`:
  `tadn-checks tables: ok, 40 rows of the spec`, exit 0.
- `node autobuild/steps/tadn-checks.mjs exports DEFAULTS anomaly fatigue compareRates`:
  `tadn-checks exports: ok, 9 runtime exports`, exit 0.
- `node autobuild/steps/tadn-checks.mjs tests anomaly.test.ts:25 anomaly.node.test.ts:25 fatigue.test.ts:20 fatigue.node.test.ts:20 compare.test.ts:25 compare.node.test.ts:25`:
  `tadn-checks tests: ok, 2878 tests of packages/ads-signals`, exit 0. Passed tests per file: anomaly 232
  and 232, fatigue 224 and 224, compare 197 and 197 (happy-dom and node).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0. The
  typecheck phase answers from turbo's cache, so I also ran `tsc --noEmit` in the package itself: exit 0.
- `docs/DECISIONS.md`: eight `- TADNS05:` lines (today left out; the drop judged on returned rates;
  difference against the pooled share; too few tries after `maxDays`; one lead after none is `high`;
  contract section 2, points 2, 3, 6 and 7).
- The report lines `Rule 14:` and `Corrected:` are below.
- Full `pnpm verify`, run once in the background to its end, then `proof TADNS05`:
  `tadn-checks proof: ok, 53316 tests in 1426 files, autobuild/reports/TADNS05.verify.json written`.

Verify: exit 0 in 973 s
53316 tests passed, 46 skipped, 0 failed; 1400 test files passed, 26 skipped (1426). None of the skipped
files belongs to this step; TADNS03 reported the same two numbers of skipped tests and files.

## Tests beyond the cases (both environments)

- The z column of both tables of Q41.208 through `twoShareZ`, rounded: 6 rows of `fatigue`, 7 of
  `compareRates`; the other rows name no z.
- 1,000 generated pairs (seed 4106): swapping a and b turns the signs of z and difference and the winner
  exactly, `0` stays `0`. Checked on `compareRates` (all five verdicts must appear) and on the unrounded
  `twoShareZ`.
- `anomaly`: for windows of 1, 2, 7, 28 and 400 days, each day from 2 before the window to 2 after the day
  is taken out in turn; exactly the days of the window and the day itself matter. The row of `day` is no point.
- `fatigue`: for five pairs of window lengths one single row walks over every day; it shows in the right
  rate or in none, and today and later days in none.
- z is 0 for a pooled share of 0 or 1 and when the root vanishes.
- Results are new objects; series, trials and `p` stay as they were.

Not kept as a test: a throw-away script compared 20,000 generated `compareRates` calls and 4,000 each of
`anomaly` and `fatigue`, all with the default parameters, with `test/reference.ts`: 0 disagreements, none left
unchecked. S07 adds the lasting version.

Rule 14: searched only as the brief says. `simple-statistics` (installed, ISC) has the median and the MAD and
stays the reference in the tests; `src` may import nothing, and no package gives this set of verdicts. So
own code in `src`. No further search, no copied file.

Corrected: none

Deviations: none.

Skipped: none. No live check, screen or key belongs to this step.
