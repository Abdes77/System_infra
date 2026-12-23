# TAB2S06b · Baseline, spread, caps, and the forecast

Needs in the tree: branches `claude/final-build-tab1-engine` (up to its step TAB1S06 at least) and `claude/final-build-tab7`. Prove it first: `node autobuild/steps/tab2-checks.mjs tree TAB1S06 TAB7`. Names quoted from TAB1's unfinished steps are to be checked against the code first; the code wins.

## Outcome

Before a test starts the platform knows what is normal for its goal (mean, spread, where to cut very large amounts, how many units come a day) and how many days a test would need. The answer is stored with the test when it starts, and can be asked for a draft.

## Read

- autobuild/steps/TAB2-common.md; autobuild/steps/TAB2-figures.md, section "Totals"
- packages/experiment-rules/src/forecast.ts (whole: what it refuses, `hitShare`, `challengers`) and `ForecastInput` in contract.ts
- packages/server/src/experiments/{kinds,row,moves,tenant-store,index}.ts, goals/revenue.ts; packages/server-admin/src/experiments/store.ts (`startPlatformTest`)
- packages/db/migrations/platform/{4300_experiments,4312_revenue_entries}.sql

## Owns

- packages/server/src/experiments/baseline.ts (pure: a sample or totals → figures; a goal and figures → forecast), packages/server-admin/src/experiments/baseline.ts (reads the platform), packages/server/src/experiments/tenant-baseline.ts (reads one tenant), index lines; one line in each home's start; their tests

## Interfaces

```ts
export interface BaselineFigures { n: number; mean: number; spread: number; hitShare: number | null; capMinor: number | null; uncutCapMinor: number | null; uncutBaseline: number | null; unitsPerDay: number; littleHistory: boolean }
/** `fallback`: for a goal of revenue without any paying company. */
export interface BaselineOptions { now: Date; fallback?: { seatMinor: number; payShare: number; days: number } }
export function baselineOf(kind: string, subject: string, opts: BaselineOptions & { goal?: Goal }): Promise<BaselineFigures>;
export function tenantBaselineOf(db: TenantDb, kind: string, subject: string, opts: BaselineOptions): Promise<BaselineFigures>;
export type StoredForecast = { daysFor20: number | null; daysFor50: number | null; codes: readonly 'little_history'[]; at: string };
export function forecastOf(goal: Goal, figures: BaselineFigures, shares: Stage['shares'], now: Date): StoredForecast;
```

- **Where the numbers come from.** A unit's row keeps no value, and units are deleted 30 days after their test ended, so percentiles cannot be read back from old tests. Therefore: for a goal measured by `measureRevenue` the sample is made again: the signups of the last 180 days whose goal time is over (`platform.signups` with a user, and the workspaces of deleted companies from the entries), each as a unit `user:<id>` seen when it signed up, at most the newest 5,000, valued by `measureRevenue` before any cut. For every other goal, and for a tenant's test, mean and spread come from the totals of version `a` of tests of this kind that ended in the last 180 days (`n`, `sum`, `squares` of the goal of the same key).
- `spread` is the standard deviation of the values as the goal will count them: for an amount after the cut at `capMinor`. `mean` too. `capMinor` is the 90th percentile (nearest rank) of the values that are not zero, `uncutCapMinor` the 99th, `uncutBaseline` the mean of the values cut there; `hitShare` the share of values that are not zero. A cap is at least 1 and `uncutCapMinor` at least `capMinor`.
- `unitsPerDay`: for revenue goals the signups per day of the last 180 days (or since the first one, at least 1 day); else the units of those ended tests over their days.
- Fewer than 50 values: the mean of what there is, and `littleHistory`. **No paying company at all**: `capMinor` = 20 × and `uncutCapMinor` = 100 × `seatMinor` for `days` days (a month is 30 days), and with `payShare` of the units paying one seat both baselines and the spread follow from that. Without a `fallback` it answers what it has, zeros included, and the caller sees it.
- `forecastOf` turns figures into `forecast`: `share` = the challenger's part of its and `a`'s shares, `unitsPerDay` = the units of these two versions, `challengers` their number; it takes the smallest challenger's share. A baseline of 0 or no units gives nulls. A goal of measure `rate` gives nulls.
- **Stored at the start**: both homes write `forecast` in the transaction of the start, after the move succeeded, from the test's own winner goal (its `baseline`) and the figures' spread. A failure of the forecast never stops a start: it is reported and the column stays null. Use a savepoint. Nothing else in the stores changes; track TAB3 changes the gate, not this line.
- **Goal keys are checked at the same place, before the move**: a test with a key of more than 72 characters or with `:` (`badGoalKeys` of reading.ts) is refused with `ExperimentError` `invalid` and the path of the goal, in both homes; `checkTest` allows it, but its second totals would have no name (F2).
- Numbers only: no unit, person or company leaves these functions.

## Done when

- `node autobuild/steps/tab2-checks.mjs named 'caps are the 90th and 99th percentile|without a paying company|fewer than 50|a start whose forecast fails still starts|the smallest challenger decides|a goal key that cannot be measured' packages/server-admin/test/experiments/baseline.test.ts packages/server/test/experiments/baseline.test.ts` passes, with a sample of 20 amounts worked out by hand in a comment
- 5,000 signups with their entries are read in under 3 seconds (write the time in the report); the stories `platform life` and `tenant life` of TAB1 still pass (`pnpm test packages/server-admin/test/experiments packages/server/test/experiments`)
- a goal made with `revenueGoal` from these figures passes `checkTest`; `pnpm test:split packages/server/test/experiments` passes
- the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:` (for TAB4 and TAB5: how to ask, what `fallback` needs)

## For the reviewer

Compute the figures of a small sample yourself. Then: does the mean that goes into the goal match how `leadOf` uses `baseline` and `uncutBaseline`? Is a test forecast too short when few pay? Can the start of a test become slow or fail because of this?

## Out of scope

- The procedure (TAB2S08); refusing a test that would take too long (TAB4).
