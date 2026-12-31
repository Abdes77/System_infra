# TAB2S06a · Revenue as a goal

Needs in the tree: track TAB1 (as far as the chain session named a commit), merged at the head the chain session named. Prove it first: `node autobuild/steps/tab2-checks.mjs tree TAB1S04b`. Names quoted from TAB1 come from its briefs, written before some of its steps were built; they are to be checked against the code first; the code wins.

## Outcome

A kind that sells something can use three goals: what the unit paid in the goal's time (`revenue_60d` and the like), whether it made a workspace within 7 days (`signed_up`), and whether it paid at all (`paid`). Tracks TAB5 and TAB6 use them.

## Read

- autobuild/steps/TAB2-common.md; autobuild/steps/TAB2-money.md, section "What counts for a unit"
- packages/server/src/billing/revenue-window.ts and packages/server/src/money/rates.ts (`referenceRateOn`), made by TAB2S05b; `revenue_of` and `revenue_workspaces_of` in packages/db/src/contract.ts
- packages/server/src/experiments/{kinds,index}.ts; packages/experiments/src/types.ts (`Goal`, `DueUnit`) and check.ts where it checks an `amount`
- packages/server/test/billing/revenue-stories/windows.ts (frozen)

## Owns

- packages/server/src/experiments/goals/revenue.ts, packages/server/test/experiments/goals-revenue.test.ts (new), its lines in packages/server/src/experiments/index.ts

## Interfaces

```ts
export function measureRevenue(platform: PlatformApi, goal: Goal, units: readonly DueUnit[]): Promise<ReadonlyMap<string, number | null>>;
export function measureSignedUp(platform: PlatformApi, goal: Goal, units: readonly DueUnit[]): Promise<ReadonlyMap<string, number | null>>;
export function measurePaid(platform: PlatformApi, goal: Goal, units: readonly DueUnit[]): Promise<ReadonlyMap<string, number | null>>;
/** The winner goal of days `days`: `amount`, `afterHours` = days × 24 + the longest trial among the versions × 24. Key `revenue_<days>d`. */
export function revenueGoal(input: { days: number; longestTrialDays: number; currency: string; baseline: number; capMinor: number; uncutCapMinor: number; uncutBaseline: number; tolerance?: number }): Goal;
/** Shown only: `share`, 168 hours, and `share` with the hours of the revenue goal. */
export function signedUpGoal(baseline: number): Goal; export function paidGoal(afterHours: number, baseline: number): Goal;
```

- A unit is `user:<uuid>` (M13, person) or a bare uuid (company, a tenant's id). `userId` of the unit is not used in place of its name. Any other unit is left out of the answer and so counts as null.
- One call of `revenue_of` for all units of a slice, rates asked once per currency and day. The arithmetic is `entriesOfUnit` and `countedMinor`: nothing is worked out a second time here. The cut at the caps is the engine's (F7), not the goal's.
- `measurePaid`: 1 when an entry above 0 that belongs to the unit has a `paidAt` inside the goal's time, else 0. `measureSignedUp`: 1 when a workspace was made at or after `seenAt` and within `afterHours`. For a company unit it is 1.
- `revenue_of` is for `erp_admin`: a process of another role gets the database's refusal, which goes through. Say in the head comment that a kind's `measure` runs only in the platform's tick.
- **For TAB5, write under `For later steps:`** that a person must be drawn before its signup is created, because only workspaces made at or after `seenAt` count.

## Done when

- `node autobuild/steps/tab2-checks.mjs named 'WS01..12|60 of 365 days|a company the person had before does not count|a refund leaves 0|no rate is null' packages/server/test/experiments/goals-revenue.test.ts` passes: each window story once more, with its rows and rates in the database; 500 units in one call of `revenue_of`; a deleted company still counts for its person; both shown goals at their limits (day 7, the last second)
- each goal of the three makers passes `checkTest` inside a test
- the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`

## For the reviewer

A person with two companies, one refunded, one in dollars, one older than the unit: follow it from the table to the value. Is any money counted for two units of one test? What does a null rate do to a test in a currency the ECB does not publish?

## Out of scope

- The kinds price, plan, offer and text (TAB5, TAB6); baselines (TAB2S06b).
