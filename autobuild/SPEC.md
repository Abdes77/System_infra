# Spec of track TADN: signals (`@erp/ads-signals`)

Part 41 (advertising; owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16): the pure
arithmetic that turns dated advertising figures into answers such as "this wastes money" or "text
B is better". Design: `docs/design/part-41.md` section 14.6 (the contract; it wins over this
spec), section 5 (the row TADN and its outline), section 9 (KAD6), sections 13.2 and 13.3.
Step ids are `TADNS01` to `TADNS10` (`TADNS02b`; no `TADNS04`). No migration, no online step, no procedure, no job, no
feature key, no screen. Branch `claude/final-build-tadn`. Needs: nothing; the track starts on
`main` as it is. The chain rules of this track are `autobuild/CHAIN.md` with the differences of
`autobuild/CHAIN_E.md`.

Words:

- A **figure** is one number a platform reported: spending, impressions, clicks, leads, customers,
  value. A **day point** (`DayPoint`) holds the figures of one day. A **series** (`Series`) is the
  day points of one campaign, ad or keyword, under one `id`.
- **Minor units** are the smallest unit of a currency (cents). All money here is in them.
- A **share** is hits divided by tries (clicks per impression). The **two-share z** says how far
  two shares are apart, measured in their own random spread.
- **Poisson(λ)** is the usual model of a count of rare events when λ of them are expected.
- **MAD** is the median of the distances to the median: a spread that one odd day does not move.
- `round6` is the package's rounding (Q41.203). A **golden file** holds results saved once, which
  every later run must repeat.

## Where the track starts

- No package `packages/ads-signals` exists, on `main` or on any branch. A package without any
  import of the workspace is `packages/purchasing` or `packages/stock`: copy the shape of
  `package.json` (`"sideEffects": false`, `exports` with `.` only, `typecheck` script) and
  `tsconfig.json`. `packages/stock/test/imports.test.ts` and
  `packages/purchasing/test/surface.test.ts` are the patterns for the import and surface tests.
  `packages/stock/test/numbers-run.ts` with `numbers.test.ts` and `numbers.node.test.ts` shows how
  one test body runs under happy-dom and under node.
- `vitest.config.ts` puts every package it does not name into the `browser` project (happy-dom). It
  needs no change.
- `packages/tax/test/calc-generate.ts` and `packages/stock/test/generate.ts` hold `mulberry32`, the
  seeded generator this repository uses for generated cases.
- Shared files the track edits, one entry each: `tools/checks/layout.mjs` (`expected.packages`);
  `.dependency-cruiser.cjs` (`folders`, and `'packages/ads-signals': []` in `allowed`);
  `pnpm-workspace.yaml` (catalog, `simple-statistics`); `tools/checks/pins.mjs` (`allowedMajor`,
  `simple-statistics`: the check refuses a catalog entry without a line there); `pnpm-lock.yaml` (by
  `pnpm install`); and the documents of Q41.212. TADK, TADW, every wire track and part 40 add their own entries to the
  same lists: keep all lines when merging, and make `pnpm-lock.yaml` again with `pnpm install`.
- Beside this track run TADK, TADW, TADH, TADY, TADG, TADF, TADB, TADT and TADL. Do not create or
  edit `packages/ads`, `packages/ads-text`, `packages/ads-wire-*`, or anything under
  `packages/server`. The line `packages/server` of `.dependency-cruiser.cjs` gets `ads-signals`
  from TADP, not from here.
- Nothing uses the package yet. TADP (policies) and TADX (text tests) will.
- `pnpm verify` takes 1,150 to 1,370 s on a track's machine: the gates follow
  `autobuild/CHAIN_C.md` differences 5 and 8.

## Requirements

Together they are the signals half of the design's Q41.11; the policies half is TADP's.

### Q41.201 The package

`packages/ads-signals` (`@erp/ads-signals`), one entry `src/index.ts`. `src` imports nothing but its
own files: no workspace package, no npm package, no Node module; `test/imports.test.ts` proves it.
`dependencies` is absent. `devDependencies`: `typescript`, `vitest`, `simple-statistics`.

| File | Holds |
| --- | --- |
| `src/types.ts` | All types of the contract |
| `src/defaults.ts` | `DEFAULTS` |
| `src/check.ts`, `src/number.ts`, `src/day.ts` | Input checks; `round6`, id order, two-share z; day numbers |
| `src/rates.ts`, `src/pacing.ts`, `src/waste.ts`, `src/anomaly.ts`, `src/fatigue.ts`, `src/compare.ts`, `src/split.ts` | The functions |
| `src/index.ts` | Exports the names of Q41.202 and nothing else (`test/surface.test.ts` lists them) |

### Q41.202 The contract

Names, members and meanings word for word as design section 14.6:

```ts
export interface DayPoint { day: string; spendMinor: number; impressions: number; clicks: number; leads: number; customers: number; valueMinor: number }
export interface Series { id: string; days: DayPoint[] }
export interface Totals extends Omit<DayPoint, 'day'> { days: number }

export function totals(series: Series, from: string, to: string): Totals;
export interface Rates { clickRate: number | null; leadRate: number | null; customerRate: number | null; costPerClick: number | null; costPerLead: number | null; costPerCustomer: number | null; returnOnSpend: number | null }
export function rates(t: Totals): Rates;
/** (hits + weight × priorRate) / (tries + weight). */
export function smoothedRate(hits: number, tries: number, priorRate: number, weight: number): number;

export interface PacingInput { limitMinor: number; spentMinor: number; dayOfMonth: number; daysInMonth: number; currentDailyMinor: number }
export interface Pacing { expectedMinor: number; ratio: number; projectedMinor: number; dailyToFinishMinor: number; state: 'under' | 'on_course' | 'over' }
export function pacing(input: PacingInput, p?: { under: number; over: number }): Pacing;

export interface WasteInput { spendMinor: number; leads: number; targetCostMinor: number }
export function waste(input: WasteInput, p?: { alpha: number; tolerance: number; minSpendMinor: number }): { wasteful: boolean; probability: number; expected: number };

export type Metric = 'spend' | 'clicks' | 'leads' | 'costPerClick' | 'clickRate';
export function anomaly(series: Series, metric: Metric, day: string, p?: { window: number; minPoints: number; threshold: number }): { state: 'normal' | 'high' | 'low' | 'insufficient_data'; score: number | null; median: number | null };
export function fatigue(series: Series, today: string, p?: { recent: number; before: number; drop: number; minImpressions: number; z: number }): { tired: boolean; recentRate: number | null; beforeRate: number | null };

export type Verdict = 'insufficient_data' | 'a_better' | 'b_better' | 'no_difference' | 'inconclusive';
export interface Trial { tries: number; hits: number }
export function compareRates(a: Trial, b: Trial, days: number, p?: { minTries: number; minHits: number; minDays: number; maxDays: number; z: number; sameWithin: number }): { verdict: Verdict; z: number | null; difference: number | null };

export interface SplitItem { id: string; dailyMinor: number; minMinor: number; maxMinor: number; locked: boolean; clicks: number; leads: number; customers: number; spendMinor: number }
export function splitBudget(items: SplitItem[], totalMinor: number, p?: { maxShift: number; customerWeight: number; weight: number; floor: number }): { id: string; dailyMinor: number }[];
export const DEFAULTS: Readonly<Record<string, Readonly<Record<string, number>>>>;
```

`DEFAULTS` is frozen, inner objects too. Its keys are the function names:

| Key | Members and values | Allowed range |
| --- | --- | --- |
| `pacing` | `under` 0.85, `over` 1.1 | `under` 0 to 1; `over` 1 to 100 |
| `waste` | `alpha` 0.05, `tolerance` 1.5, `minSpendMinor` 2000 | `alpha` above 0 and below 1; `tolerance` 0.5 to 100; `minSpendMinor` whole, 0 to 10^12 |
| `anomaly` | `window` 28, `minPoints` 14, `threshold` 3.5 | `window` whole, 1 to 400; `minPoints` whole, 1 to `window`; `threshold` 0.1 to 1,000 |
| `fatigue` | `recent` 7, `before` 21, `drop` 0.3, `minImpressions` 2000, `z` 2.33 | `recent`, `before` whole, 1 to 400; `drop` 0 to 1; `minImpressions` whole, 1 to 10^12; `z` 0.1 to 100 |
| `compareRates` | `minTries` 200, `minHits` 20, `minDays` 7, `maxDays` 28, `z` 2.81, `sameWithin` 0.1 | `minTries` whole, 1 to 10^12; `minHits` whole, 0 to 10^12; `minDays` whole, 0 to 3,650; `maxDays` whole, `minDays` to 3,650; `z` 0.1 to 100; `sameWithin` 0 to 1 |
| `splitBudget` | `maxShift` 0.2, `customerWeight` 5, `weight` 50, `floor` 0.05 | `maxShift` 0 to 1; `customerWeight` 0 to 1,000; `weight` 0 to 10^12; `floor` 0 to 1 |

`p` is the whole set or absent. A set with a missing, an unknown or an out-of-range member throws.

### Q41.203 Input checks, rounding and order, the same for every function

1. **Input.** Bad input throws `TypeError`. The message starts with the function name, then the
   path of the first bad value, for example `anomaly: series.days[3].clicks`; it never holds the
   value. Input objects are never changed. Members the contract does not name are ignored in
   inputs and refused only in `p`.
   - Money (`…Minor`), `impressions`, `clicks`, `tries`: whole numbers, 0 to 10^12. In a `Totals`:
     0 to `Number.MAX_SAFE_INTEGER`, `days` too.
   - `leads`, `customers`, `hits`: finite, 0 to 10^12 (in a `Totals` also up to
     `MAX_SAFE_INTEGER`); parts are allowed, because platforms report 0.5 of a lead.
   - `smoothedRate`: all four finite, 0 to 10^12.
   - `targetCostMinor`: whole, 1 to 10^12. `daysInMonth` whole, 28 to 31; `dayOfMonth` whole, 1 to
     `daysInMonth`. `days` of `compareRates`: whole, 0 to 10^6.
   - A day matches `^\d{4}-\d{2}-\d{2}$`, exists in the calendar (`2026-02-29` does not) and has a
     year from 1970. Two rows of one day throw, also outside the days asked for. At most 4,000 rows.
     `from` after `to` throws.
   - An `id` is a text of 1 to 200 characters. Two split items with one `id` throw; so does
     `minMinor` above `maxMinor`. At most 1,000 items.
   - `metric` is one of the five words. `NaN`, infinite numbers, `null` and texts where a number
     belongs throw.
   - A sum of whole figures above `MAX_SAFE_INTEGER` throws.
2. **Rounding.** `round6(x)`: let `a = |x| × 1e6`. When `a ≥ 4503599627370496` (2^52), the result is
   `x`. Else it is `floor(a + 0.5) / 1e6` with the sign of `x`, and never `-0`. Every number a
   function returns has passed `round6`, except whole-number results.

   | `round6` of | 0.0000005 | −0.0000005 | 1.0000005 | −1.0000005 | 2/3 | −0.0000004 | 1234567.8901235 | 0.1 + 0.2 | 4503599627.4 |
   | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
   | is | 0.000001 | −0.000001 | 1.000001 | −1.000001 | 0.666667 | 0 | 1234567.890124 | 0.3 | 4503599627.4 |

3. **Rounded values decide.** Rounding happens at the end of a calculation, never in between
   (`splitBudget` names its own places). Where a calculated number is compared with a threshold,
   both sides pass `round6` first. So a decision always agrees with the figures that are shown and
   stored with it.
4. **Order.** Rows are sorted by `day`, items by `id`, before anything is added up, so that the
   order of the input cannot change a last digit. Ids and days are compared with `<` and `>` (code
   units), never with `localeCompare`.
5. **Days.** `dayNumber(day)` is `Date.UTC(year, month − 1, day) / 86400000`. "N days before" is
   arithmetic on that number. No time zone takes part.

### Q41.204 Rates

- `totals`: the sum of each figure over the rows with `from ≤ day ≤ to`, both included. `days` is
  the number of rows found, not of calendar days. No row: all 0.
- `rates`: `clickRate` = clicks / impressions; `leadRate` = leads / clicks; `customerRate` =
  customers / leads; `costPerClick`, `costPerLead`, `costPerCustomer` = spend / clicks, / leads,
  / customers; `returnOnSpend` = value / spend. `null` when the divisor is 0. A rate may pass 1.
- `smoothedRate` = (hits + weight × priorRate) / (tries + weight); `priorRate` when
  tries + weight is 0.

| Input | Result |
| --- | --- |
| `totals`, rows `2026-03-02` {500, 1000, 20, 0.1, 0, 0}, `2026-02-28` {1000, 2000, 31, 0.2, 1, 5000}, `2026-03-05` {9, 9, 9, 9, 9, 9} (members in the order of `DayPoint`), from `2026-02-28` to `2026-03-04` | days 2, spend 1500, impressions 3000, clicks 51, leads 0.3, customers 1, value 5000 |
| `rates`, spend 123456, impressions 48000, clicks 960, leads 37.5, customers 6, value 900000 | 0.02; 0.039063; 0.16; 128.6; 3292.16; 20576; 7.290047 |
| `rates`, all 0 | all `null` |
| `smoothedRate(3, 40, 0.05, 50)`; `(0, 0, 0.05, 50)`; `(0, 0, 0.05, 0)`; `(7.5, 210, 0.031, 50)` | 0.061111; 0.05; 0.05; 0.034808 |

### Q41.205 Pacing

With `left = daysInMonth − dayOfMonth` (today is not left; `spentMinor` holds today's spending):

- `expectedMinor` = limit × dayOfMonth / daysInMonth, rounded by `round6` (not to whole units: it is
  a figure to compare with, never an amount to pay).
- `ratio` = spent / expected.
- `projectedMinor` = spent + currentDaily × left.
- `dailyToFinishMinor` = floor((limit − spent) / left), at least 0; 0 when `left` is 0. Calculated
  as `(room − room % left) / left` on whole numbers, `room = max(0, limit − spent)`.
- `state`: `under` when ratio < `under`; `over` when ratio > `over`; else `on_course`. Equal to a
  threshold is `on_course`.
- A limit of 0: `ratio` = spent + 1 (never a division by 0), `state` is `on_course` when nothing was
  spent, else `over`.

| limit, spent, day, days, daily | expected | ratio | projected | to finish | state |
| --- | ---: | ---: | ---: | ---: | --- |
| 60000, 20000, 10, 30, 2000 | 20000 | 1 | 60000 | 2000 | on_course |
| 60000, 14000, 10, 30, 2000 | 20000 | 0.7 | 54000 | 2300 | under |
| 60000, 17000, 10, 30, 2000 | 20000 | 0.85 | 57000 | 2150 | on_course |
| 60000, 22000, 10, 30, 2000 | 20000 | 1.1 | 62000 | 1900 | on_course |
| 60000, 22001, 10, 30, 2000 | 20000 | 1.10005 | 62001 | 1899 | over |
| 60000, 30000, 10, 31, 1999 | 19354.83871 | 1.55 | 71979 | 1428 | over |
| 50000, 12345, 17, 31, 1613 | 27419.354839 | 0.450229 | 34927 | 2689 | under |
| 60000, 59000, 31, 31, 2000 | 60000 | 0.983333 | 59000 | 0 | on_course |
| 60000, 61000, 20, 30, 2000 | 40000 | 1.525 | 81000 | 0 | over |
| 0, 0, 5, 30, 0 | 0 | 1 | 0 | 0 | on_course |
| 0, 40, 5, 30, 10 | 0 | 41 | 290 | 0 | over |

### Q41.206 Waste

- λ = spend / (targetCost × tolerance); returned as `expected`.
- `probability` = P(Poisson(λ) ≤ n) = Σ over k = 0 … n of e^−λ λ^k / k!, with n = floor(leads).
- `wasteful` = spend ≥ `minSpendMinor` **and** probability < `alpha`. The probability is returned
  either way.

`Math.exp` may differ between machines, so it is not used. The sum is made from ratios of
neighbours, starting at the most likely count, and divided by the sum of all:

```
m = floor(λ); all = 1; low = (m ≤ n) ? 1 : 0
w = 1; for k = m down to 1:  w = w × k / λ; stop if w < 1e-30; all += w; if (k − 1 ≤ n) low += w
w = 1; for k = m + 1 upward: w = w × λ / k; stop if w < 1e-30; all += w; if (k ≤ n) low += w
probability = low / all
```

The order of operations is as written. The work grows with the square root of λ.

| spend, leads, target (defaults) | expected | probability | wasteful |
| --- | ---: | ---: | --- |
| 22500, 0, 5000 | 3 | 0.049787 | yes |
| 22468, 0, 5000 | 2.995733 | 0.05 | no (0.04999995 rounds to 0.05) |
| 22400, 0, 5000 | 2.986667 | 0.050455 | no |
| 37500, 1, 5000 | 5 | 0.040428 | yes |
| 35000, 1, 5000 | 4.666667 | 0.053287 | no |
| 60000, 3, 5000 | 8 | 0.04238 | yes |
| 60000, 3.9, 5000 | 8 | 0.04238 | yes |
| 60000, 4, 5000 | 8 | 0.099632 | no |
| 750000, 80, 5000 | 100 | 0.022649 | yes |
| 750000, 84, 5000 | 100 | 0.057545 | no |
| 1999, 0, 100 | 13.326667 | 0.000002 | no (below `minSpendMinor`) |
| 2000, 0, 100 | 13.333333 | 0.000002 | yes |
| 0, 0, 5000 | 0 | 1 | no |
| 100000000, 60000, 1000 | 66666.666667 | 0 | yes |

### Q41.207 Anomaly

- The value of a day: `spend`, `clicks`, `leads` as reported; `costPerClick` = spend / clicks;
  `clickRate` = clicks / impressions. A day whose divisor is 0 has no value.
- The points are the values of the rows from `day − window` to `day − 1`. Days without a row or
  without a value are left out. `x` is the value of `day`.
- No `x`, or fewer than `minPoints` points: `insufficient_data`, score and median `null`.
- The median of an even number of points is the mean of the middle two. MAD is the median of
  |point − median|.
- score = 0.6745 × (x − median) / MAD. When `round6(MAD)` is 0: the score is `threshold` with the
  sign of x − median when |x − median| > median / 2, else 0.
- `high` when score ≥ threshold, `low` when score ≤ −threshold, else `normal`.

Reference series R: 14 days from `2026-11-01`, spend 2010, 1980, 2050, 1900, 2100, 2000, 1950, 2040,
1990, 2020, 1970, 2060, 1930, 2080 (median 2005, MAD 40). `x` is the spend of `2026-11-15`.

| Points | x | score | state |
| --- | ---: | ---: | --- |
| R | 2005 | 0 | normal |
| R | 2200 | 3.288188 | normal |
| R | 2234 | 3.861513 | high |
| R | 2300 | 4.974438 | high |
| R | 1700 | −5.143063 | low |
| R | 0 | −33.809313 | low |
| R without its first day | 2300 | null | insufficient_data |
| 14 × 1000 | 1000; 1500; 500 | 0 | normal |
| 14 × 1000 | 1501; 499 | 3.5; −3.5 | high; low |
| `leads`, 14 × 0 | 0; 1 | 0; 3.5 | normal; high |

`costPerClick`: day i (0 to 13) has R's spend and 20 + i clicks, but day 3 has 0 clicks;
`2026-11-15` has spend 1000 and 21 clicks; on `2026-11-16`, spend 4000 and 20 clicks give score
9.857851, median 73.035714, `high`.

### Q41.208 Fatigue and comparing two shares

**Two-share z**, shared by both functions. Hits above tries count as tries (a platform may report
more clicks than impressions for a late day). pa = ha / na, pb = hb / nb,
p̂ = (ha + hb) / (na + nb), z = (pb − pa) / √(p̂(1 − p̂)(1/na + 1/nb)). When p̂ is 0 or 1, z is 0.

**`fatigue`.** Recent: `today − recent` to `today − 1`. Before: `today − recent − before` to
`today − recent − 1`. Today is left out, because its figures are not complete. `recentRate` and
`beforeRate` are the sum of clicks (at most the sum of impressions) / the sum of impressions, `null`
without impressions. `tired` when both windows have at least `minImpressions`, and recentRate ≤
round6((1 − drop) × beforeRate), and z ≤ −`z`, with a = before and b = recent. Both rates in this
comparison are the rounded ones that are returned; z is made from the unrounded shares.

| Recent impressions, clicks | Before impressions, clicks | recentRate | beforeRate | z | tired |
| --- | --- | ---: | ---: | ---: | --- |
| 5000, 50 | 20000, 400 | 0.01 | 0.02 | −4.757053 | yes |
| 5000, 70 | 20000, 400 | 0.014 | 0.02 | −2.793982 | yes (equal to the drop) |
| 5000, 71 | 20000, 400 | 0.0142 | 0.02 | −2.698035 | no |
| 2000, 28 | 6000, 120 | 0.014 | 0.02 | −1.724511 | no |
| 1999, 10 | 20000, 400 | 0.005003 | 0.02 | | no (too few) |
| 5000, 0 | 20000, 0 | 0 | 0 | 0 | no |
| 0, 0 | 20000, 400 | null | 0.02 | | no |
| 13683, 138 | 39909, 575 | 0.010086 | 0.014408 | −3.808041 | yes (0.7 × 0.014408 rounds to 0.010086) |

**`compareRates`**, in this order:

1. Fewer than `minTries` tries in either, fewer than `minHits` hits together, or fewer than
   `minDays` days: `insufficient_data`, z and difference `null`. This holds also after `maxDays`.
2. z as above; `difference` = (pb − pa) / p̂, 0 when p̂ is 0. Both are returned from here on.
3. z ≥ `z`: `b_better`. z ≤ −`z`: `a_better`.
4. days < `maxDays`: `insufficient_data`.
5. |difference| < `sameWithin`: `no_difference`; else `inconclusive`.

| a tries, hits | b tries, hits | days | z | difference | verdict |
| --- | --- | ---: | ---: | ---: | --- |
| 1000, 50 | 1000, 80 | 14 | 2.721095 | 0.461538 | insufficient_data |
| 1000, 50 | 1000, 70 | 28 | 1.883109 | 0.333333 | inconclusive |
| 1000, 50 | 1000, 52 | 28 | 0.203281 | 0.039216 | no_difference |
| 1000, 9 | 1000, 11 | 28 | 0.449467 | 0.2 | inconclusive |
| 1000, 9 | 1000, 10 | 28 | null | null | insufficient_data |
| 199, 50 | 1000, 70 | 28 | null | null | insufficient_data |
| 1000, 50 | 1000, 80 | 6 | null | null | insufficient_data |
| 400, 20 | 900, 81 | 21 | 2.486638 | 0.514851 | insufficient_data |
| 300, 300 | 300, 300 | 28 | 0 | 0 | no_difference |
| 1000, 1200 | 1000, 900 | 14 | −10.259784 | −0.105263 | a_better |

Swapping `a` and `b` turns the signs and the winner round, exactly.

### Q41.209 Splitting a budget

The amounts are daily budgets, or any other amounts of one kind (TADP also splits months). The
result has one entry per item, sorted by `id`.

1. **Pool.** `pool` = total − Σ dailyMinor of the locked items. Locked items keep their
   `dailyMinor`, whatever their min and max. When the locked items alone pass `totalMinor`, no
   answer can keep both promises: `TypeError` at `totalMinor`. Steps 2 to 7 see unlocked items only.
2. **Score.** hits = leads + customerWeight × customers. An item with a `spendMinor` above 0
   *has figures*. prior = Σ hits / Σ clicks over the items with figures (0 without clicks).
   rate = `(hits + weight × prior) / (clicks + weight)`, or prior when that divisor is 0.
   score = `rate × (clicks / spendMinor)`. No rounding here. An item without figures gets the
   mean score of those with figures.
3. **Share.** share = score / Σ score. When Σ score is 0 or no item has figures there is nothing to
   learn from: share = dailyMinor / Σ dailyMinor, or 1 / number of items when that sum is 0, and no
   floor is applied. Otherwise the floor is f = min(`floor`, 1 / number of items): repeat { items
   below f are fixed at f; the others share 1 − f × (number fixed) by score } until none falls
   below f.
4. **Bounds.** lo = ceil(round6(daily × (1 − maxShift))) and hi = floor(round6(daily ×
   (1 + maxShift))), each then brought inside `minMinor` to `maxMinor`. So min and max go before
   the shift, and a new item (daily 0) starts at its `minMinor`.
5. **Not enough money.** When Σ lo > pool: lo = `minMinor` for every item (lowering is never held
   back). While Σ lo is still > pool: the item with lo above 0 and the smallest share (equal shares:
   the larger `id`) gets 0 and leaves the calculation. A result of 0 means "no room: pause it".
6. **Divide.** Find the amounts in proportion to the shares inside the bounds, with the sum
   T = min(pool, Σ hi): R = pool, all items free; repeat until none is free: t = R × share / Σ share
   of the free items (R / their number when that sum is 0); x = t brought inside lo to hi;
   v = round6(Σ (x − t)); v = 0 fixes all free items at x, v > 0 fixes those with x > t, v < 0 those
   with x < t; R = max(0, R − Σ x of the fixed ones).
7. **Whole units.** base = floor(round6(x)). The T − Σ base units left go one each to the items with
   the largest rest `round6(round6(x) − base)`, equal rests by the smaller `id`, skipping an item
   already at hi, going round again while units are left.

Always true, and tested on generated input: Σ of the result ≤ `totalMinor`; locked items unchanged;
every other result is 0 or inside its min and max; when Σ lo of step 4 is at most the pool, every
unlocked result is inside its lo to hi, else it is 0 or inside its min to hi; the unlocked results add
up to T; the order of the input changes nothing. Empty input gives `[]`.

Items as (daily, min, max; clicks, leads, customers, spend). A = (1000, 100, 5000; 400, 20, 2,
30000), B = (1000, 100, 5000; 400, 8, 0, 30000), Z = figures 0, 0, 0, 0.

| Items | Total | `p` | Result |
| --- | ---: | --- | --- |
| a = A, b = B | 2000 | default | a 1200, b 800 |
| the same | 2000 | `maxShift` 1 | a 1515, b 485 |
| the same | 1000 | default | a 757, b 243 |
| the same | 9000 | default | a 1200, b 1200 |
| a = A, b = B, n = (0, 300, 5000; Z) | 2300 | default | a 1200, b 800, n 300 |
| a = A locked, b = B, c = (1000, 100, 5000; 100, 9, 1, 30000) | 3000 | default | a 1000, b 913, c 1087 |
| a, b = A, B with min 600 | 1000 | default | a 1000, b 0 |
| a, b = A, B with min 500, c = (1000, 500, 5000; 400, 1, 0, 30000) | 1200 | default | a 700, b 500, c 0 |
| a = A with min 0, max 1050; b = B with min 0; c = (1000, 0, 5000; 400, 0, 0, 30000) | 3000 | default | a 1050, b 1150, c 800 |
| a = (1000, 0, 5000; 500, 40, 5, 20000), b = (1000, 0, 5000; 300, 0, 0, 20000), c = (1000, 0, 5000; 200, 10, 1, 20000) | 3000 | `maxShift` 1 | a 2000, b 212, c 788 |
| a = (1000, 100, 5000; 400, 0, 0, 30000), b = (500, 100, 5000; 400, 0, 0, 30000) | 1500 | default | a 1000, b 500 |
| c, a, b = (100, 0, 5000; Z) each | 280 | default | a 94, b 93, c 93 |
| a, b, c = (0, 1, 5000; Z) each | 100 | default | a 1, b 1, c 1 |
| a = A locked, b = B | 999 | default | `TypeError` |

The shares of the first row are 0.75731 and 0.24269; of the row with `b` 212 they are 0.764699, 0.05
and 0.185301 (b is held at the floor).

### Q41.210 The same bytes on every machine

- **Allowed in `src`:** `+ − × ÷ %`, comparison, `Math.abs`, `floor`, `ceil`, `min`, `max`, `sqrt`,
  `Number.isInteger`, `isSafeInteger`, `isFinite`; in `src/day.ts` also `Date.UTC` and `new Date(n)`
  with one number. These give the same bits in every engine we run on (`sqrt` by the processors'
  standard, IEEE 754).
- **Refused in `src`:** every other `Math` member and `**` (their last digit may differ between
  engines), `Date.now`, `new Date()` without a value, `Intl`, `toLocale…`, `localeCompare`,
  `toFixed`, `toPrecision`, `.sort()` without a comparison function, `performance`, `process`,
  `globalThis`, `crypto`, module-level state that changes. `test/source.test.ts` reads every file
  under `src` with comments removed and fails on each; it has one failing example per rule
  (module-level state: a `let` or `var` at the top level of a file).
- **Generated cases.** `test/generate.ts`: `mulberry32`, seed 4106 printed by the run, 10,000 cases;
  each case holds one valid input for each of the nine functions (`totals`, `rates`,
  `smoothedRate`, `pacing`, `waste`, `anomaly`, `fatigue`, `compareRates`, `splitBudget`), a quarter
  of them with parameters other than the defaults. λ stays under 10^5. Every state, verdict and
  branch of Q41.204 to Q41.209 appears; the run prints how often and fails on 0.
- **Repeat (this track's part of KAD6).** For each case the canonical text of the results is equal
  when: called twice; rows and items shuffled; the members of every object in another order; the
  input deeply frozen; other functions called in between. 0 differences in 10,000.
- **Golden file.** `test/golden.json` holds the seed, the count and ten blocks of 1,000 cases with one
  SHA-256 per function each (90 in all) over the results, one JSON text per line. Blocks keep every
  test far below vitest's 5 s limit. `test/golden-run.ts` prints the same object, or one block with
  `--block <0 to 9>`, and writes the file with `--write`. The test compares it (a) under happy-dom, (b) under node, (c) in a
  child process `process.execPath --experimental-strip-types test/golden-run.ts` with
  `TZ=Pacific/Kiritimati`, `LC_ALL=sv_SE.UTF-8`, and (d) in one with `TZ=America/St_Johns`,
  `LC_ALL=tr_TR.UTF-8` and the flags `--no-opt --no-maglev --no-sparkplug` (the engine's slow path).
  All four equal the file. GitHub's `verify` is another machine, and must match it too.
- Results hold no `undefined`, `NaN`, infinite number or `-0`, and `JSON.parse(JSON.stringify(r))`
  equals `r`.
- **Changing the golden file** is a change of behaviour: it needs the changed formula in the same
  commit and a line in `docs/DECISIONS.md`. `docs/HOWTO.md` says so.

### Q41.211 Proof against an independent source

- Every row of every table above, and both sides of every limit of Q41.203, is a fixed case in
  `test/cases/<function>.ts`, written before the code that must pass it, and run under happy-dom
  and node.
- `test/reference.ts` calculates the expected values another way, without importing `src`, and
  checks the case files and 1,000 of the generated inputs per function: medians and MAD with
  `median` and `medianAbsoluteDeviation` of `simple-statistics`; the Poisson sum by adding
  `poissonDistribution(λ)` cells for λ from 0.1 to 10^5 (difference at most 1e-9 before rounding, for
  the counts its table reaches; past the end of the table, where its sum is 0.9999, the probability is
  at least 0.9999), and below 0.1 with exact `bigint` fractions of the first terms; rates, pacing and the square of
  z with exact `bigint` fractions. For `splitBudget` it checks the promises of Q41.209 and, for up
  to 4 items with small amounts, that amounts strictly inside their bounds keep the proportion of
  their shares to within 1 unit each.
- `simple-statistics` 8.0.0, ISC, is a development dependency. No file under `src` imports it.

### Q41.212 Documents

`docs/ARCHITECTURE.md` (the line `ads-signals -> (none)`, the import note, one section with files,
functions and tests); `docs/HOWTO.md` ("Change a formula or a default of the advertising signals":
case first, golden file, decision line); `docs/BUILD_REPORT.md`; `docs/KPI_LOG.md` (the reading of
KAD6's signals part); `docs/DECISIONS.md` (the decisions below that TADP and TADX rely on).
`docs/HUMAN_TODO.md`: no line, the track needs nothing from the owner.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD6, signals part: same figures, different answers | 0 of 10,000 cases, in all five ways of repeating and all four runs of the golden file | `pnpm test packages/ads-signals` (the run prints seed, count and differences) |
| Reference values | 100 % of the fixed cases; 0 differences to the independent source | the same command |
| Split keeps its promises | 0 of 10,000 generated splits above the total or outside the bounds | the same command |
| K6 bundle | not worse than at the start (no app imports the package yet) | `pnpm kpi:k6 --gate` |

The whole of KAD6 (`node tools/kpi/ads-policies.mjs`) is TADP's; this track does not create that
file. K1 and K2 cannot move: no table, no procedure, no job.

## What changes for people using the app

Nothing. The package is used by the policies (TADP) and the text tests (TADX) later.

## Frozen clauses changed

None.

## Out of scope

- Design decision A21 (a platform's figures steer only that platform; between platforms the caller
  gives `splitBudget` allotted money as `spendMinor` and `clicks`, and CRM outcomes) changes nothing
  here: the contract stays, and the package cannot know where a figure came from. TADP keeps the
  rule.
- Policies: their JSON, defaults, modes, `when` filters, the daily job, how often an item may change
  (TADP). The life of a text test (TADX). Turning stored figures into series (TADP).
- The spending guard, the watchdog, worst cases, months and time zones of accounts (`@erp/ads`,
  TADK). Nothing here says that spending is safe; every change still passes the guard.
- Currency conversion: all figures of one call are in one currency; the caller sees to it.
- Any screen (builder rule 16), any call to a platform, any AI.

## Decisions taken by default

Where the design left something open:

- **Requirement ids** are Q41.201 and up (the chain session: the track's row in design section 5,
  times 100).
- **Rounded values decide** (Q41.203, point 3). The design rounds results but does not say what is
  compared. A stored probability of 0.05 with "wasteful" beside it would look like a mistake.
- **Whole leads for the Poisson sum:** 3.9 leads count as 3, which is what "≤ leads" means for a
  count. Fractions stay in all rates.
- **A limit of 0** gives a ratio of spent + 1. A ratio of 0 would read `under`, and a policy would
  raise a budget nobody may spend.
- **`expectedMinor`** keeps 6 decimals, by the design's general rule.
- **`Totals.days`** counts rows, so that a missing day can be seen.
- **Fatigue leaves today out**, because today's figures are partial.
- **`difference` is measured against the pooled share**, so that swapping a and b only turns the
  sign.
- **Too few tries stay `insufficient_data` after `maxDays`**, as the design orders the checks. TADX
  must end such a test itself when `days ≥ maxDays`.
- **One lead after 14 days of none is `high`**, by the design's rule for a MAD of 0. TADP's default
  rule `notify_anomaly` should filter this out for `leads` (only `low`, or a median above 0).
- **Split, when wishes collide:** total, then locked, then min and max, then the largest shift, then
  the shares. The design names all five but no order. Too little money for every minimum gives the
  weakest items 0. Money left over goes to items that still have room, never above their hi.
- **Split, locked items above the total: `TypeError`.** "Locked items stay" and "never exceeds the
  total" cannot both hold. TADP adds up the locked items first and leaves the split out that day.
- **Split without any lead anywhere:** the present proportions stay.
- **Split, one unit too little:** when Σ lo is above the pool, step 5 lets every item fall to its
  minimum at once. So A and B of Q41.209 get 800 and 800 of 1600, but 1200 and 399 of 1599. This
  follows from "lowering is never held back" and stays; both are fixed cases. TADP should know that a
  small cut of a total can move much money, and can lower the total in steps when it does not want
  that.
- **A set of parameters is complete or absent.** TADP merges a policy's `params` over `DEFAULTS`
  before the call. An unknown member throws, so that a typing mistake is not silent.
- **Upper limits** (10^12, 4,000 rows, 1,000 items) keep whole-number arithmetic exact and calls
  short.

Where the code or the libraries differ from the design:

- **Own generator, not `fast-check`.** Design section 9 names `fast-check` for property tests, but
  its package list gives it to TADK and TADY only. The golden file needs inputs that a new version
  of a test library cannot change, so the repository's `mulberry32` pattern is used and the catalog
  gets one line fewer to merge.
- **`simple-statistics` 8.0.0**, not 8.0.1: 8.0.1 was published on 21 December 2026, the day this
  was written. The catalog holds exact versions. The library is not used in `src` because its
  Poisson uses `Math.exp` and stops at 0.9999, and `src` may import nothing.
- **Date arithmetic by `Date.UTC`:** `date-fns` is in the catalog but the design allows this package
  no import.
- `.dependency-cruiser.cjs` lets every folder import the types of `@erp/script-sdk`, by a loop. As
  for `packages/purchasing`, the loop stays as it is and `test/imports.test.ts` keeps `src` free of
  it.
- The reference values above were calculated on 21 December 2026 with a trial version of these
  formulas; most Poisson and z values were checked with 60-digit decimal arithmetic. If the code
  gives another value, look for the difference from the formula first. A wrong value in this spec is
  corrected in the case file with the calculation in the step report, never by changing a formula.

## Screens for later

None.

## Step outline

Tier and effort are suggestions. No step changes money limits, isolation, sign-in or permissions, so
no review is owed to Fable. Gates: `autobuild/CHAIN_C.md` difference 8: the step's tests
(`pnpm test packages/ads-signals`) with `node tools/verify.mjs --only typecheck`, `--only lint` and
`--only check`, and the report line `Verify: exit 0` (not in the steps that write only tests before the
functions, or only documents). No step leaves a failing or skipped test: a case file is run by the step
that writes its function. The plan's review (`autobuild/PLAN_REVIEW.md`) split TADNS02 in two and joined
TADNS04 to TADNS03.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADNS01 | Package, contract types, checks | build | `packages/ads-signals` with `package.json`, `tsconfig.json`; `src/types.ts`, `defaults.ts`, `check.ts`, `number.ts`, `day.ts`, `index.ts`; the lines in `layout.mjs`, `pins.mjs`, `.dependency-cruiser.cjs`, the catalog; `test/imports.test.ts`, `source.test.ts`, `basics` tests (rounding table, days, the shared refusals) | opus, medium | opus, high | Q41.201, Q41.202, Q41.203, Q41.210 (source rules) |
| TADNS02 | Expected values, first half | test | The case runner, `test/random.ts`, `test/reference.ts` and `test/cases/*.ts` for `totals`, `rates`, `smoothedRate`, `pacing`, `waste`, and `test/cases.test.ts` that checks the case files against the reference, without `src` | opus, high | opus, high | Q41.211 |
| TADNS02b | Expected values, second half | test | The same for `anomaly`, `fatigue`, `compareRates`, `splitBudget` | opus, high | opus, high | Q41.211 |
| TADNS03 | Totals, rates, pacing, waste | build | `src/rates.ts`, `src/pacing.ts`, `src/waste.ts`, their runs of the cases under happy-dom and node | sonnet, high | none (frozen cases; TADNS08 reads the files) | Q41.204, Q41.205, Q41.206 |
| TADNS05 | Anomaly, fatigue, comparison | build | `src/anomaly.ts`, `fatigue.ts`, `compare.ts`, the shared two-share z, their cases | opus, high | opus, high | Q41.207, Q41.208 |
| TADNS06 | Budget split | build | `src/split.ts` with its cases and 10,000 generated splits against the promises of Q41.209 | opus, high | opus, high | Q41.209 |
| TADNS07 | Determinism | test | `test/generate.ts`, `golden-run.ts`, `golden.json`, `determinism.test.ts`, `golden.test.ts`, `golden.node.test.ts`, `surface.test.ts`; the 1,000 generated inputs per function against the reference | opus, high | opus, high | Q41.202 (surface), Q41.210, Q41.211 |
| TADNS08 | Harden | harden | An agent that did not see the work looks for inputs that give a wrong answer, `NaN`, `-0`, a missed refusal, another order, or a call over 1 s at the limits of Q41.202 and Q41.203; each find becomes a case, then a fix | opus, high | opus, medium | Q41.201 to Q41.211 |
| TADNS09 | Licences and acceptance | accept | `pnpm check:licences`; "THIRD_PARTY.md: no copied file" in the report; the full `pnpm verify` by the builder with its proof; `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`; the readings of the KPI table; `Deploy: nothing` | sonnet, medium | none (the gate runs it all) | all |
| TADNS10 | Documents | docs | The lines of Q41.212 | sonnet, medium | opus, medium | Q41.212 |

Order: as listed. TADNS03 needs TADNS02, TADNS05 and TADNS06 need TADNS02b; the three write different
files (each also adds its export lines to `src/index.ts`). TADNS07 needs all functions. The design
estimated 8 steps; the two more are the expected values written before the code, and the documents
apart from the acceptance, both asked for by the brief.
