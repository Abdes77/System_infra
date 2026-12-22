# TADNS05 · Anomaly, fatigue and comparison

## Outcome

`anomaly` says whether a day stands out from the days before it, `fatigue` whether an ad's click rate has
dropped for real, and `compareRates` which of two texts is better or that it is too early to say. The
last two share one two-share z, written once.

## Read

- autobuild/SPEC.md: Q41.203, Q41.207, Q41.208
- autobuild/steps/TADN-contract.md: sections 1, 2 (points 2, 3, 6 and 7), 3, 4 and 6
- packages/ads-signals/src/{types,defaults,check,number,day,index}.ts
- packages/ads-signals/test/cases-run.ts, test/cases/types.ts, and the `anomaly`, `fatigue`, `compareRates`
  parts of test/reference.ts

## Owns

- packages/ads-signals/src/anomaly.ts, src/fatigue.ts, src/compare.ts, `twoShareZ` added to src/number.ts,
  the three export lines in src/index.ts
- packages/ads-signals/test/{anomaly,fatigue,compare}.test.ts, the same three `.node.test.ts`, and
  `{anomaly,fatigue,compare}-run.ts`
- docs/DECISIONS.md (`- TADNS05:` lines in the track's section)

## Do not change

- packages/ads-signals/test/cases/**, test/cases-run.ts, test/random.ts: the specification of this step.
  What to do when something of an earlier step is wrong: the table in contract section 4.
- src/types.ts, src/defaults.ts, and the functions of other steps.

## Interfaces

- Signatures: Q41.202, word for word. `twoShareZ`: contract section 1, not exported from src/index.ts.
- `anomaly`: the points are the rows from `day − window` to `day − 1`; a row without a divisor has no value;
  sort numbers with a comparison function; `minPoints` counts points with a value.
- `fatigue`: recent is `today − recent` to `today − 1`, before is the `before` days ahead of that; the sums
  of clicks are cut to the sums of impressions; a = before, b = recent; z only when both windows have
  `minImpressions`.
- `compareRates`: the five checks in the order of the spec.
- Every comparison of a calculated number with a threshold has `round6` on both sides. The drop of `fatigue`
  is judged on the two returned rates: 13683 / 138 against 39909 / 575 is tired only because of that.
- Tests beyond the cases, in both environments:
  - the z column of both tables of Q41.208 through `twoShareZ`, rounded;
  - 1,000 generated pairs: swapping a and b turns the signs of z and difference and the winner exactly
    (`0` stays `0`, never `-0`);
  - rows on the first and last day of each window count, the day before and after do not; the row of
    `today` or `day` itself is no point.

Rule 14 (autobuild/RULES.md): known statistics, so the search is this: `simple-statistics` (installed, ISC)
has the median and the MAD, and serves as the reference; `src` may import nothing, and no package gives
this set of verdicts. So own code. Write this under `Rule 14:`; no further search.

## Done when

- `node autobuild/steps/tadn-checks.mjs tables anomaly fatigue compareRates` exits 0
- `node autobuild/steps/tadn-checks.mjs exports DEFAULTS anomaly fatigue compareRates` exits 0
- `node autobuild/steps/tadn-checks.mjs tests anomaly.test.ts:25 anomaly.node.test.ts:25 fatigue.test.ts:20 fatigue.node.test.ts:20 compare.test.ts:25 compare.node.test.ts:25`
  exits 0 (it looks up every case of the three files by name)
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- docs/DECISIONS.md has `- TADNS05:` lines (fatigue leaves today out; difference against the pooled share;
  too few tries stay `insufficient_data` after `maxDays`; one lead after none is `high`; contract
  section 2, points 2, 3, 6 and 7)
- the report has the lines `Rule 14:` and `Corrected:`
- last: a full `pnpm verify` exits 0, with its proof, as contract section 6 says

## Out of scope

- Ending a text test (TADX), filtering anomalies (TADP). Other functions.
