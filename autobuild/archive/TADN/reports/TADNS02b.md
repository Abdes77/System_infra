STATUS: DONE

The expected answers of `anomaly`, `fatigue`, `compareRates` and `splitBudget` are written down as 836
cases (285 results, 551 refusals) and checked by four new entries of `test/reference.ts`, which calculate
another way than the spec's formulas. With the 556 cases of S02 the case files are complete. No function
of `src` is called, and no test fails or is skipped.

## Done when

- `node autobuild/steps/tadn-checks.mjs cases totals rates smoothedRate pacing waste anomaly fatigue compareRates splitBudget`:
  exit 0, `tadn-checks cases: ok, 1392 cases hold every row and refusal path`
- `node autobuild/steps/tadn-checks.mjs tests cases.test.ts:9 cases.node.test.ts:9`: exit 0,
  `tadn-checks tests: ok, 418 tests of packages/ads-signals`. Each of the two files has 59 passed tests and
  takes about 0.4 s; the longest single test about 0.1 s.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (`verify: ok in 0.7 s`,
  `ok in 3.9 s`, `ok in 52.9 s`)
- The lines `Limits:`, `Corrected:` and `Rule 14:` are below.
- No full `pnpm verify` was run (contract section 6: S02b needs none).

The package's `tsconfig.json` covers `src` only, so `--only typecheck` does not look at the tests. I also
ran `tsc` over `src` and `test` with a temporary configuration outside the repository: no error.

Further proof, not in the repository:

- A throw-away implementation of the spec's formulas, on top of `src/check.ts` and `number.ts`, gives all
  836 cases exactly (deep strict equality, or a `TypeError` with exactly that message). I wrote it too, so
  it shares my reading of the spec.
- 60,000 generated inputs per function through that implementation and the reference: no disagreement.
- 80 single changes to that implementation (`>` for `>=`, a missing `round6`, a window one day off, …), each
  run against the cases. 76 fail at least one case; one never ends, because it hands out money that no
  item can take. The other three give the same answers by calculation: a floor above 1 / n without its
  cap (all shares end equal anyway), `floor(x)` for `floor(round6(x))` in step 7 (the unit comes back as
  the largest rest), and skipping a locked item whose amount is 0.
  This search found gaps in my first cases; six cases were added or changed for it.

## Limits

Limits: each limit of Q41.202 and Q41.203 that concerns these functions, with the cases that hold it. The
names stand in `test/cases/<function>.ts` with the function's name before them. A script checked that every
name exists and is a result or a refusal as the column says. The sum above `MAX_SAFE_INTEGER` is left out
(contract section 3).

`anomaly`

| Limit | Accepted, with its result | Refused, with its message |
| --- | --- | --- |
| money, `impressions`, `clicks`, `leads`, `customers`: from 0 | -0 in every figure | spendMinor of -1; impressions of -1; clicks of -1; valueMinor of -1; leads of the last number below 0; customers of the last number below 0 |
| the same: to 10^12 | 10^12 in every figure | spendMinor of 10^12 + 1; impressions of 10^12 + 1; clicks of 10^12 + 1; valueMinor of 10^12 + 1; leads of the next number above 10^12; customers of the next number above 10^12 |
| a row's day exists, 1970 to 9999 | the first day there is, in a window that begins before it; the last day there is; the day before 1 March of a leap year is 29 February | a row with 29 February of a common year as its day; a row with the last day of 1969 as its day; a row with a year of five digits as its day |
| two rows of one day | spec row 1 | the later of two equal days, by the order of the input |
| at most 4,000 rows | 4,000 rows | 4,001 rows |
| `id` of 1 to 200 characters | spec row 1; an id of 200 characters | an empty id; an id of 201 characters |
| `metric` is one of five words | spec row 1; clicks; parts of a lead; spec row 15; the click rate | a figure without a metric as metric; another case as metric; spec row 16 |
| `day` exists, 1970 to 9999 | the first day there is, in a window that begins before it; the last day there is | day is the last day of 1969; day is a year of five digits; day is 29 February of a common year; spec row 17 |
| `p.window` from 1 | a window of 1 day holds the day before alone | p.window of 0 |
| `p.window` to 400 | a window of 400 days holds the 400th day before | p.window of 401 |
| `p.minPoints` from 1 | a window of 1 day holds the day before alone | p.minPoints of 0 |
| `p.minPoints` to `window` | a window of 13 days leaves the 14th point out | p.minPoints one above p.window; spec row 18 |
| `p.threshold` from 0.1 | a threshold of 0.1, high | p.threshold of the last number below 0.1 |
| `p.threshold` to 1,000 | a threshold of 1,000, high | p.threshold of the next number above 1,000 |
| `p` absent or the whole set | spec row 4; the default written out | p without a member; an unknown member of p |

`fatigue`

| Limit | Accepted, with its result | Refused, with its message |
| --- | --- | --- |
| money, `impressions`, `clicks`, `leads`, `customers`: from 0 | -0 in every figure | spendMinor of -1; impressions of -1; clicks of -1; valueMinor of -1; leads of the last number below 0; customers of the last number below 0 |
| the same: to 10^12 | 10^12 in every figure | spendMinor of 10^12 + 1; impressions of 10^12 + 1; clicks of 10^12 + 1; valueMinor of 10^12 + 1; leads of the next number above 10^12; customers of the next number above 10^12 |
| a row's day exists, 1970 to 9999 | today is the first day there is; today is the last day there is; windows over the end of February in a leap year | a row with 29 February of a common year as its day; a row with the last day of 1969 as its day; a row with a year of five digits as its day |
| two rows of one day | spec row 1 | the later of two equal days, by the order of the input |
| at most 4,000 rows | 4,000 rows | 4,001 rows |
| `id` of 1 to 200 characters | spec row 1; an id of 200 characters | an empty id; an id of 201 characters |
| `today` exists, 1970 to 9999 | today is the first day there is; today is the last day there is | spec row 9; today is a year of five digits; today is 29 February of a common year |
| `p.recent`, `p.before` from 1 | recent of 1 day and before of 1 day | p.recent of 0; p.before of 0 |
| `p.recent`, `p.before` to 400 | recent of 400 days and before of 400 days | p.recent of 401; p.before of 401 |
| `p.drop` from 0 | a drop of 0 | p.drop of the last number below 0 |
| `p.drop` to 1 | a drop of 1 and no click | p.drop of the next number above 1 |
| `p.minImpressions` from 1 | a least of 1 impression | p.minImpressions of 0 |
| `p.minImpressions` to 10^12 | a least of 10^12 impressions | p.minImpressions of 10^12 + 1 |
| `p.z` from 0.1 | a z of 0.1 | p.z of the last number below 0.1 |
| `p.z` to 100 | a z of 100, passed | p.z of the next number above 100 |
| `p` absent or the whole set | spec row 1; the default written out | p without a member; spec row 10 |

`compareRates`

| Limit | Accepted, with its result | Refused, with its message |
| --- | --- | --- |
| `tries` from 0 | no tries at all | a.tries of -1; b.tries of -1 |
| `tries` to 10^12 | 10^12 tries and hits | a.tries of 10^12 + 1; b.tries of 10^12 + 1 |
| `hits` from 0 | minHits of 0 and no hit | a.hits of the last number below 0; b.hits of the last number below 0 |
| `hits` to 10^12 | 10^12 tries and hits | a.hits of the next number above 10^12; b.hits of the next number above 10^12 |
| `days` from 0 | minDays of 0 on day 0 | spec row 12 |
| `days` to 10^6 | 10^6 days | days of 10^6 + 1 |
| `p.minTries` from 1 | minTries of 1 | p.minTries of 0 |
| `p.minTries` to 10^12 | minTries and minHits of 10^12 | p.minTries of 10^12 + 1 |
| `p.minHits` from 0 | minHits of 0 and no hit | p.minHits of -1 |
| `p.minHits` to 10^12 | minTries and minHits of 10^12 | p.minHits of 10^12 + 1 |
| `p.minDays` from 0 | minDays of 0 on day 0 | p.minDays of -1 |
| `p.minDays`, `p.maxDays` to 3,650 | minDays and maxDays of 3,650 | p.minDays of 3,651; p.maxDays of 3,651 |
| `p.maxDays` from `minDays` | minDays and maxDays of 0 | p.maxDays one below p.minDays |
| `p.z` from 0.1 | a threshold of z of 0.1 | p.z of the last number below 0.1 |
| `p.z` to 100 | a threshold of z of 100, passed | p.z of the next number above 100 |
| `p.sameWithin` from 0 | sameWithin of 0: equal shares are not below it | p.sameWithin of the last number below 0 |
| `p.sameWithin` to 1 | sameWithin of 1 | p.sameWithin of the next number above 1 |
| `p` absent or the whole set | spec row 1; the default written out | p without a member; an unknown member of p |

`splitBudget`

| Limit | Accepted, with its result | Refused, with its message |
| --- | --- | --- |
| every figure from 0 | -0 in every figure and in the total | dailyMinor of -1; minMinor of -1; maxMinor of -1; clicks of -1; spendMinor of -1; leads of the last number below 0; customers of the last number below 0 |
| every figure to 10^12 | 10^12 in every figure | dailyMinor of 10^12 + 1; minMinor of 10^12 + 1; maxMinor of 10^12 + 1; clicks of 10^12 + 1; spendMinor of 10^12 + 1; leads of the next number above 10^12; customers of the next number above 10^12 |
| `minMinor` to `maxMinor` | a minimum equal to the maximum | minMinor one above maxMinor, also when the item is locked; spec row 19 |
| `id` of 1 to 200 characters | spec row 1; an id of 200 characters | id of an empty text; id of 201 characters |
| two items with one `id` | spec row 1 | the later of two equal ids, by the order of the input; spec row 18 |
| at most 1,000 items | no item and no money; 1,000 items | 1,001 items |
| `totalMinor` from 0 | no money at all | totalMinor of -1 |
| `totalMinor` to 10^12 | 10^12 in every figure | totalMinor of 10^12 + 1 |
| locked items to `totalMinor` | the locked items take all: a least amount has no room; only locked items | spec row 14; the locked items together one unit above the total |
| `p.maxShift` from 0 | maxShift of 0 keeps every amount | p.maxShift of the last number below 0 |
| `p.maxShift` to 1 | spec row 2 | p.maxShift of the next number above 1 |
| `p.customerWeight` from 0 | customers of no weight | p.customerWeight of the last number below 0 |
| `p.customerWeight` to 1,000 | customers of a weight of 1,000 | p.customerWeight of the next number above 1,000 |
| `p.weight` from 0 | no weight for the common rate | p.weight of the last number below 0 |
| `p.weight` to 10^12 | a weight of 10^12 | p.weight of the next number above 10^12 |
| `p.floor` from 0 | a floor of 0 | p.floor of the last number below 0 |
| `p.floor` to 1 | a floor of 1 makes the shares equal | p.floor of the next number above 1 |
| `p` absent or the whole set | spec row 17; the default written out | p without a member; an unknown member of p |

Values that are no number at all (`NaN`, infinite, `null`, `undefined`, a text) are refused in every numeric
member and argument, and parts in every whole-number member.

The verdict limits, both sides:

| Limit | One side | Other side |
| --- | --- | --- |
| `minPoints` | spec row 4 (14 of 14) | spec row 7 (13 of 14) |
| anomaly window | the first day of the window is a point | the day before the window is no point |
| `threshold` | a score equal to the threshold once rounded | a threshold one step above the score |
| fatigue windows | the first and the last day of both windows count, the days beside them do not | the same case: three rows beside them |
| `minImpressions` | just enough recent impressions; just enough impressions before | spec row 5; one impression too few before |
| `drop` | a drop of 0.25 | a drop of 0.26 |
| fatigue `z` | a z of 4.757; z comes from the unrounded shares | a z of 4.7571 |
| `minTries` | just enough tries in a; just enough tries in b | spec row 6; spec row 6, a and b swapped |
| `minHits` | spec row 4; hits together of 19.9999999 are 20 | spec row 5; hits together of 19.999999 are too few |
| `minDays` | just enough days | one day too few |
| `maxDays` | spec row 2 | one day before maxDays |
| compare `z` | just above z; just above z, a ahead | just below z; just below z, a ahead |
| `sameWithin` | a difference just below sameWithin | a difference of sameWithin is a difference |

## By hand

- **The one answer the reference leaves open** (`null`, within one part in 10^6 of the threshold's square):
  `fatigue: a z equal to the threshold once rounded`, 2000 / 28 against 6000 / 120 with `z` 1.724511.
  p̂ = 148 / 8000 = 0.0185; p̂(1 − p̂) = 0.01815775; × (1/2000 + 1/6000) = 0.0000121051667; root 0.00347925;
  z = −0.006 / 0.00347925 = −1.7245106 (exact fractions: −1.7245105824). Rounded −1.724511, so it reaches
  the threshold, and 0.014 ≤ 0.7 × 0.02: tired. One step further, 1.724512, the reference does check.
- `anomaly: the smallest MAD that does not round to 0, high`: points 8 and 8 ± 2^-20, x = 8 + 8 × 2^-20.
  MAD 2^-20 = 0.00000095 rounds to 0.000001, not 0; score 0.6745 × 8 = 5.396.
- `compareRates: a common share so small that the root is 0 …`: hits h and 3h with h = 2^-1044, 2^20 tries
  each. p̂ = 4h / 2^21 = 2^-1063 is a double, p̂ × 2 / 2^20 = 2^-1082 is not, so the root and z are 0;
  difference = (2h / 2^20) / p̂ = 1, and at 28 days `inconclusive`.
- `splitBudget: an item with a least amount of 0 is not left out …`: hits 30, 8, 0; prior 38 / 1200, × 50 =
  1.58333; scores as 31.58333, 9.58333, 1.58333. c falls below 0.05 and is held there; a and b share 0.95:
  0.728846 and 0.221154. Σ lo 2400 > 700, minima 600 + 600 > 700: b goes (c has a lower bound of 0).
  700 × 0.728846 / 0.778846 = 655.06, c 44.94: 655 and 45.
- `splitBudget: a floor of 0`: prior 80 / 1000; scores as 62.727, 3.4286, 15.2. a would get 2313 and stops at
  2000; 1000 × 3.4286 / 18.6286 = 184.05 and 815.95: 184 and 816.

Corrected: none. No value of the spec was contradicted.

Rule 14: medians and MAD come from `simple-statistics` 8.0.0 (ISC, development only, installed by S01), the
package the brief names, so nothing was searched. It is imported in `test/reference.ts`; nothing was copied
from it or from anywhere else.

Deviations: each has a `- TADNS02b:` line in `docs/DECISIONS.md`.

- **`test/cases-run.ts` (S02's runner) is changed.** Its test "wrong by one unit or one state" now changes
  at most 12 entries of a longer list and tries at most 4 other texts per text. Without that the case of
  1,000 items needs about a million altered copies and the test does not end. States and verdicts have at
  most 5 values and S02's results hold no list, so S02's cases are tested as before. The file also got 9
  new tests of the split reference, because changing one number of a split only ever breaks its sum:
  units on the wrong item, a bound passed, the wrong item left out, an item left out without need.
- **A new file `test/cases/series.ts`** holds the builders and the refusals of `series`, the same for
  `anomaly` and `fatigue`. It is no case file.
- **The reference is wider than the contract in one place:** a returned z may differ, beyond the contract's
  tolerance, by the relative part 2^-53 / (1 − p̂). The spec's formula loses that much in doubles when
  nearly every try is a hit; generated inputs showed right code being reported. It passes one part in
  10^12 only from a common share of about 0.9999 on.
- **Elsewhere the reference is stricter than asked:** for up to 4 unlocked items it also checks items at
  their bounds and which items are left out.

For S07 and S08: when 1 − p̂ is near 2^-53 (hits a hair below about 10^12 tries), p̂ can round to 1 and z to
0. The reference does not model that, and no case lies there.

Note on the machine: my first run of the package's tests, before the runner was changed, hung on the
1,000-item case with about 8 GB of memory. The permission system refused the command that would have
stopped it, so I left it alone. It was a background command of this session (process 30663 and its
parents) and ends with the session or at its time limit of 30 minutes. If it still runs, a gate run may be
slower; its late report would go to `.tmp/tadn/package.json`, so run the `tests` check again if that file
looks wrong. It changes nothing in the tree.

Skipped: none. No live check, screen or key belongs to this step.
