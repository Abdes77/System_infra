# TAB1S08 · The empty ticks, and closing the tests of a tenant without the feature

## Outcome

Two ticks exist that later tracks fill by adding one file and one line each: a part of the fleet tick for the platform's tests and an hourly job per tenant for its own. Today they delete old units, repair index rows and close the open tests of a tenant that no longer has the feature.

## Read

- autobuild/steps/TAB1-common.md
- docs/HOWTO.md: "Add a feature key", "Add a job", "Add a schedule", "Do bulk work in slices"
- packages/server-admin/src/fleet/tick.ts lines 1 to 90 and 185 to 260 (`FleetPart`, `sweepPart`, `defaultFleetParts`), fleet/cursors.ts whole (`updateCursor`, `claimPage` and its `PageState`, `takeLease`, `releaseLease`), test/fleet/tick.test.ts lines 1 to 80
- packages/server/src/jobs/notifications-cleanup.ts (a scheduled job that deletes in slices), src/jobs/index.ts, packages/server/test/isolation-jobs/{README.md,schedule.ts}
- packages/server/src/experiments/{index,index-row,tenant-store}.ts; packages/server-admin/src/experiments/store.ts

## Owns

- packages/server-admin/src/experiments/{tick,close}.ts and `steps/{purge-units,upkeep}.ts`; packages/server/src/experiments/{tenant-tick}.ts and `steps/{resend-index,purge-units}.ts` (new); their index lines
- added lines: `'experiments'` in `FleetPartName` and one entry in `defaultFleetParts()` after `rulesPart()` (tick.ts of fleet); the register call in packages/server/src/jobs/index.ts; the feature key in packages/config/src/features.ts
- packages/server/test/isolation-jobs/experiments.ts; tests in packages/server-admin/test/experiments/tick.test.ts and packages/server/test/experiments/tenant-tick.test.ts; existing tests that list the fleet parts, jobs or features (added names only)

## Do not change

- packages/server-admin/test/experiments/stories/**, memory-home.ts, stories.test.ts, applied migrations, contract tests
- A fault you find in a table or function of TAB1S03 or TAB1S04 is repaired here, not reported: a new migration in 4304 to 4309 (`create or replace`, grants repeated; the next free number) with its test, and the wrapper in packages/db/src when it must follow. Name it under `For later steps:`. The applied files stay as they are.

## Interfaces

```ts
// packages/server-admin/src/experiments/tick.ts
export interface PlatformTickStep { name: string; run(ctx: { now: Date; left(): number; tenantIds?: readonly string[]; cursorPrefix: string }): Promise<{ units: number; stopped?: 'budget' }> }
/** In the order of design 7.6: returns wanted (TAB3); closing; watch and confirm (TAB3); due units (TAB2); verdicts (TAB2); old units. */
export const PLATFORM_TICK_STEPS: readonly PlatformTickStep[];
export function experimentsPart(deps?: { steps?: readonly PlatformTickStep[] } & CursorDbOption): FleetPart;
// close.ts
export function closeTenantTests(tenantId: string, now: Date): Promise<{ closed: number }>;
// packages/server/src/experiments/tenant-tick.ts
export const EXPERIMENTS_TENANT_TICK_JOB = 'experiments.tenant-tick';
export interface TenantTickStep { name: string; run(ctx: JobContext, now: Date): Promise<{ again: boolean }> }
export const TENANT_TICK_STEPS: readonly TenantTickStep[];
export function registerExperimentsTenantTickJob(): void;
```

- **Feature key** `experiments.core`: "Things of this workspace may be tested, and it takes part in tests of the platform's texts; off unless granted". It starts off: in no plan and no seed.
- **Fleet part `experiments`**: one lease (`<prefix>.experiments`, so that two staff processes never run it at once; it runs out by itself after a kill), the steps in order, none started with less than `FLEET_STOP_MARGIN_MS` left. A step that throws is reported by its code and the next one still runs; the part then answers with the error's code in `detail`. Counts and codes only.
- **Closing**: a pass starts every 5 minutes and walks the tenants that have an index row whose state is not `ended` (drafts too: when the index write of a start failed the row still says `draft`), in pages of 100 by tenant id. The position is kept in the cursor as `{ start, after, done }` through `updateCursor`, the way `claimPage` does it (which itself walks active tenants only, so it does not fit), so a pass that runs out of budget goes on at the next tick and the last tenants are reached too. Those whose features (`platformApi('admin').tenant_runtime(id).features`) lack `experiments.core`, or that are closed or gone, get `closeTenantTests`, which **reads the tenant's own open tests** through `getTenantDb` and never trusts the state in the index: each ends as `stopped`, code `feature_off`, by `stopTenantTest` with the system actor. It always finishes with `resendIndexRows` for that tenant, all pages, so a row that says `running` for a test that ended is put right and does not come back every 5 minutes. Called twice, or killed half-way, it closes each test once. A tenant whose database does not answer does not stop the others. TAB3 adds that an apply still being watched is undone first: leave one clear place for it.
  Never name a platform and a tenant table in one statement.
- **Upkeep of tenants without the feature**, step `upkeep`, one pass a day with the same kind of cursor: the tenant job does not run for them (`wouldRun` in packages/jobs/src/schedules.ts), so nobody else would delete their old units. It walks every tenant with any index row, whatever its state, whose features lack `experiments.core`, and calls `closeTenantTests` and the tenant's `purgeTenantUnits` slice by slice while the budget lasts. So a wrong `ended` in the index hides a test for a day at most. A tenant with nothing left costs two queries.
- **Old units**: units of tests that ended more than 30 days ago (`ended_at < now - 30 days`), at most 5,000 a slice, by primary key, oldest test first; the platform step repeats slices while the budget lasts. In a tenant `purgeTenantUnits(db, commit, now)` does one slice in one change; the job passes `ctx.commit` and answers `again` after a full slice, the fleet part passes `commitChange`. A test that ended keeps its row and its events.
- **Tenant job**: queue `automation`, feature `experiments.core`, `defineSchedule` every 3,600 seconds. It ends after **one** query when the tenant has no test at all or none that needs a step. `resend-index` calls `resendIndexRows` for open tests and those changed in the last 31 days because a write of the index row may have failed after the move. It goes through **all pages of 500 inside one run**, until `next` is null, the signal ends or 8 seconds are over (the other steps need their share of the 20), and never answers `again`: the queue keeps no cursor, so a continuation would begin at the first page for ever. A run that was cut is made good by the next hour's; the open tests come first. It ends within 20 seconds and watches `ctx.signal`.
- Neither tick throws at registration, and neither needs a variable.

## Done when

- `pnpm test packages/server-admin/test/experiments packages/server-admin/test/fleet packages/server/test/experiments` passes, with: units at 29 and 31 days; 5,001 old units; a kill between two slices; two parts at once; a step that throws; a tenant that lost the feature, one that has it, one that is closed, one that does not answer; closing twice; the budget that ends after page 1 of closing and the next tick that goes on with page 2; an index row that says `draft` for a running test and one that says `running` or `ended` wrongly; a tenant that lost the feature, whose test is closed and whose units are gone 31 days later; 1,100 index rows sent in one run that then ends; the tenant tick that makes one query when nothing is there (count the statements)
- `pnpm test packages/server/test/isolation/jobs.test.ts` passes with the entry `experiments.tenant-tick` (A's events naming B and C; the same three kinds of row in A, B and C; `produced` shows A's effect); the job's cases are titled `tenant job experiments.tenant-tick: …` (K1 counts them in TAB1S11)
- the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:` (how TAB2 and TAB3 add a step).

## Out of scope

- Figures, verdicts, watching, returning, alerts; the import check (TAB1S08b). No review follows this step: TAB1S11 reviews it.
