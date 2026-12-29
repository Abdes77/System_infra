# TAB2S06b · The baseline read from history, and the forecast stored at the start

Needs in the tree: tracks TAB1 (as far as the chain session named a commit) and TAB7, both merged at the commits the chain session named. Prove it first: `node autobuild/steps/tab2-checks.mjs tree TAB1S06 TAB7`. Names quoted from TAB1 come from its briefs, written before some of its steps were built; they are to be checked against the code first; the code wins.

## Outcome

Before a test starts the platform knows what is normal for its goal (mean, spread, where to cut very large amounts, how many units come a day) and how many days a test would need. The answer is stored with the test when it starts, and can be asked for a draft.

## Read

- autobuild/steps/TAB2-common.md; autobuild/steps/TAB2-figures.md, section "Totals"
- packages/server/src/experiments/baseline.ts and its test (TAB2S06c: the arithmetic); in packages/experiment-rules/src/contract.ts `ForecastInput`
- packages/server/src/experiments/{kinds,row,moves,tenant-store,index}.ts, goals/revenue.ts; packages/server-admin/src/experiments/store.ts (`startPlatformTest`)
- packages/db/migrations/platform/{4300_experiments,4312_revenue_entries}.sql

## Owns

- packages/server-admin/src/experiments/baseline.ts (reads the platform), packages/server/src/experiments/tenant-baseline.ts (reads one tenant); lines in both index files, among them the exports of packages/server/src/experiments/baseline.ts, which stands there since TAB2S06c without one; one line in each home's start; packages/server-admin/test/experiments/baseline.test.ts, packages/server/test/experiments/tenant-baseline.test.ts (new)
- small additions to packages/server/src/experiments/baseline.ts, with a test, when reading shows that something is missing

## Interfaces

```ts
// BaselineFigures, StoredForecast, figuresOfSample, figuresOfTotals, figuresWithoutPayers, forecastOf: baseline.ts of TAB2S06c
/** `fallback`: for a goal of revenue without any paying company. */
export interface BaselineOptions { now: Date; fallback?: { seatMinor: number; payShare: number; days: number } }
export function baselineOf(kind: string, subject: string, opts: BaselineOptions & { goal?: Goal }): Promise<BaselineFigures>;
export function tenantBaselineOf(db: TenantDb, kind: string, subject: string, opts: BaselineOptions): Promise<BaselineFigures>;
```

- **Where the numbers come from.** A unit's row keeps no value, and units are deleted 30 days after their test ended, so percentiles cannot be read back from old tests. Therefore: for a goal measured by `measureRevenue` the sample is made again: the signups of the last 180 days whose goal time is over (`platform.signups` with a user, and the workspaces of deleted companies from the entries), each as a unit `user:<id>` seen when it signed up, at most the newest 5,000, valued by `measureRevenue` before any cut. For every other goal, and for a tenant's test, mean and spread come from the totals of version `a` of tests of this kind that ended in the last 180 days (`n`, `sum`, `squares` of the goal of the same key).
- **No arithmetic is written here**: the sample goes to `figuresOfSample`, totals to `figuresOfTotals`.
- `unitsPerDay`: for revenue goals the signups per day of the last 180 days (or since the first one, at least 1 day); else the units of those ended tests over their days.
- No paying company in the sample and a `fallback`: `figuresWithoutPayers`. Without a `fallback` it answers what it has, zeros included, and the caller sees it.
- `unitsPerDay` of the figures is that of the whole kind; `forecastOf` takes from it the part of the two versions it compares, and hands `hitShare`, `challengers`, `share` and `unitsPerDay` to TAB7's `forecast`. Give it the shares of the test's newest stage.
- **Stored at the start**: both homes write `forecast` in the transaction of the start, after the move succeeded, from the test's own winner goal (its `baseline` and `afterHours`) and the figures' `spread`, `hitShare` and `unitsPerDay`. A failure of the forecast never stops a start: it is reported and the column stays null. Use a savepoint. Nothing else in the stores changes; track TAB3 changes the gate, not this line.
- **Goal keys are checked at the same place, before the move**: a test with a key of more than 72 characters or with `:` (`badGoalKeys` of reading.ts) is refused with `ExperimentError` `invalid` and the path of the goal, in both homes; `checkTest` allows it, but its second totals would have no name (F2).
- Numbers only: no unit, person or company leaves these functions.

## Done when

- `node autobuild/steps/tab2-checks.mjs named 'the sample is made again from signups|a start whose forecast fails still starts|the stored forecast knows hitShare and challengers|a goal key that cannot be measured' packages/server-admin/test/experiments/baseline.test.ts packages/server/test/experiments/tenant-baseline.test.ts` passes: a sample of 20 signups with entries whose figures are worked out by hand in a comment; a test with three versions whose stored forecast equals `forecast` called with values written down in the test
- 5,000 signups with their entries are read in under 3 seconds (write the time in the report); the stories `platform life` and `tenant life` of TAB1 still pass (`pnpm test packages/server-admin/test/experiments packages/server/test/experiments`)
- a goal made with `revenueGoal` from these figures passes `checkTest`; `pnpm test:split packages/server/test/experiments` passes
- the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:` (for TAB4 and TAB5: how to ask, what `fallback` needs)

## For the reviewer

You review TAB2S06c (the arithmetic, `git log --oneline -E --grep='^TAB2S06c: '`, brief autobuild/steps/TAB2S06c.md) and this step together. Compute the figures of a small sample yourself, and every member of `ForecastInput` for a test with three versions against the comments in TAB7's contract.ts. Then: does the mean that goes into the goal match how `leadOf` uses `baseline` and `uncutBaseline`? Is a test forecast too short when few pay? Can the start of a test become slow or fail because of this?

## Out of scope

- The procedure (TAB2S08); refusing a test that would take too long (TAB4).
