# TAB2S06c · The arithmetic of baseline and forecast

Needs in the tree: track TAB7 (merged at the head the chain session named). Prove it first: `node autobuild/steps/tab2-checks.mjs tree TAB7`.

## Outcome

One pure file turns a sample of values, or old totals, into the figures a goal needs (mean, spread, caps, units per day), and a goal with these figures into the forecast of `@erp/experiment-rules`. It reads no database and no clock.

This step needs nothing of track TAB1: do not import or name `@erp/experiments` or a file of TAB1. The folder packages/server/src/experiments does not exist yet; TAB1 brings it with an `index.ts` of its own, so make no `index.ts`. TAB2S06b exports and uses what you build.

## Read

- autobuild/steps/TAB2-common.md
- packages/experiment-rules/src/forecast.ts (whole: what it refuses, how it uses each member) and in src/contract.ts `ForecastInput`, `GoalRules`, `Key`, `Total`

## Owns

- packages/server/src/experiments/baseline.ts, packages/server/test/experiments/baseline.test.ts (new)
- `"@erp/experiment-rules": "workspace:*"` in packages/server/package.json, `T('experiment-rules')` as the last line of `'packages/server'` in `.dependency-cruiser.cjs`, and pnpm-lock.yaml (`pnpm install`)

## Interfaces

```ts
export interface BaselineFigures { n: number; mean: number; spread: number; hitShare: number | null; capMinor: number | null; uncutCapMinor: number | null; uncutBaseline: number | null; unitsPerDay: number; littleHistory: boolean }
/** Values of an amount before any cut, or of a share (0 or 1). */
export function figuresOfSample(measure: 'share' | 'amount', values: readonly number[], unitsPerDay: number): BaselineFigures;
/** Old totals of one goal: no percentile can be read from them, so the three members of the caps are null. */
export function figuresOfTotals(total: Total, unitsPerDay: number): BaselineFigures;
/** No paying company yet: one seat costs `seatMinor` a month, `payShare` of the units are expected to pay, over `days` days. */
export function figuresWithoutPayers(input: { seatMinor: number; payShare: number; days: number; unitsPerDay: number; n: number }): BaselineFigures;
/** A goal of a test as far as the forecast needs it. */
export type ForecastGoal = GoalRules & { afterHours: number };
export function forecastInputOf(goal: ForecastGoal, figures: BaselineFigures, shares: Partial<Record<Key, number>>): ForecastInput | null;
export interface StoredForecast { daysFor20: number | null; daysFor50: number | null; codes: readonly 'little_history'[]; at: string }
export function forecastOf(goal: ForecastGoal, figures: BaselineFigures, shares: Partial<Record<Key, number>>, now: Date): StoredForecast;
```

- **Sample.** `capMinor` is the 90th percentile (nearest rank: the value at place `ceil(0.9 × k)` of the `k` values that are not zero, in order), `uncutCapMinor` the 99th; a cap is at least 1 and `uncutCapMinor` at least `capMinor`. `mean` and `spread` are those of the values **after the cut at `capMinor`**, zeros included; `spread` is the standard deviation with `n` below the line. `uncutBaseline` is the mean of the values cut at `uncutCapMinor`. `hitShare` is the share of values that are not zero. For a `share` the caps and `uncutBaseline` are null. `littleHistory`: fewer than 50 values.
- **Worked example**, to be a test as it stands: 20 values, ten of them 0, the others 1000, 1200, 1500, 1500, 2000, 2400, 3000, 4500, 9000, 60000. `capMinor` 9000 (place 9 of 10), `uncutCapMinor` 60000 (place 10), sum after the cut 35,100, `mean` 1755, sum of squares 207,950,000, `spread` √(10,397,500 − 3,080,025) = 2705.08, `uncutBaseline` 86,100 / 20 = 4305, `hitShare` 0.5, `littleHistory`.
- **No payer** (every value 0, an amount): the seat costs `S = seatMinor × days / 30` in the goal's time; `capMinor` = 20 S, `uncutCapMinor` = 100 S, `mean` = `uncutBaseline` = `payShare` × S, `spread` = √(`payShare` × (1 − `payShare`)) × S, `hitShare` = `payShare`. With 1000, 0.1 and 60 days: 40000, 200000, 200, 600. Caps are whole numbers.
- **The forecast compares two versions.** Of the challengers with a share above 0 the one with the smallest share decides. `share` is its part of its own and `a`'s share together, `unitsPerDay` the units a day that get **one of these two**, `challengers` the number of all challengers, `hitShare` only for an `amount` (left out when null or 0), `spread` that of the figures, `goal` and `afterHours` those of the test. Shares 5000, 3000 and 2000 with 100 units a day give `share` 2000/7000, `unitsPerDay` 70, `challengers` 2.
- `forecastInputOf` is null, and both days are null, for a goal of measure `rate`, a baseline of 0, no units a day, no challenger with a share, or `a` without one: `forecast` would refuse some of these. Everything else goes to `forecast` unchecked; what it refuses is a fault of the caller and goes through.

## Done when

- `node autobuild/steps/tab2-checks.mjs named 'caps are the 90th and 99th percentile|without a paying company|fewer than 50|the smallest challenger decides|share and units of the two versions compared|hitShare and challengers reach the forecast' packages/server/test/experiments/baseline.test.ts` passes, with both worked examples; more: one value; equal values; 1,000 random samples (packages/ads-signals/test/random.ts, fixed seed) in which `uncutCapMinor` is at least `capMinor` and the figures of a `share` equal those `figuresOfTotals` gives for its totals; the same figures with a smaller `hitShare` never give fewer days; every null case
- `pnpm check:imports` exits 0
- the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- Reading signups, tests or totals; storing a forecast (TAB2S06b, whose review reads this file too).
