# TAB1S07 · Who got what, and reading open tests

## Outcome

A unit gets its version once and keeps it for as long as the test runs, whoever asks, however often, from however many processes; and any process can know the open tests with one database read in ten seconds. `drawUnit` stays behind a rule of the import check: only the guard of track TAB3 (`arm.ts`) may import it, so nobody goes round the guard.

## Read

- autobuild/steps/TAB1-common.md
- packages/server-admin/test/experiments/stories/{home,units,tell}.ts (frozen); platform-home.ts and tenant-home.ts (add `note` and `unitRow`)
- packages/experiments/src/{types,draw}.ts; packages/server/src/experiments/{row,tenant-store,index}.ts; packages/db/migrations/platform/4303_experiments_functions.sql; the wrappers `experiments_open` and `experiment_unit_note` in packages/db/src/platform-api.ts
- packages/server-admin/src/staff-roles.ts (a small cache with a shared read, as this repository writes them); .dependency-cruiser.cjs lines 424 to 440 (`portal-no-member-path`, the shape of a named rule)

## Owns

- packages/server/src/experiments/{units,tenant-units,unit-name,open}.ts (new), lines in index.ts; one named rule in .dependency-cruiser.cjs
- packages/server/test/experiments/{units,tenant-units,open}.test.ts, a fixture folder for the rule under tools/checks/fixtures/imports (follow `client-worker` there); `note` and `unitRow` in platform-home.ts and tenant-home.ts, the group `units` in their two story files

- packages/db/test/experiments-functions.test.ts, only the case "erp_client has no right on any platform.experiment* table" (asked for by later tracks, which add tables with this prefix). Keep the catalog read, so a new `platform.experiment*` table without an entry still fails. Compare it with one list in that file, `EXPERIMENT_TABLE_RIGHTS`: one line per table, naming the table and the rights of `erp_client` expected on it (none for today's five), so that a later track adds one line per table. Today's assertions for the five tables stay exactly as strict, the refused select and delete included; nothing is loosened. Try it once with an entry removed (the case must fail), put it back, and say so in the report under `For later steps:`. The reviewer checks this point too.

## Do not change

- packages/server-admin/test/experiments/stories/**, memory-home.ts, stories.test.ts, applied migrations, contract tests
- A fault you find in a table or function of TAB1S03 or TAB1S04 is repaired here, not reported: a new migration in 4304 to 4309 (`create or replace`, grants repeated; the next free number) with its test, and the wrapper in packages/db/src when it must follow. Name it under `For later steps:`. The applied files stay as they are.

## Interfaces (design part 43, 7.3)

```ts
// units.ts: internal, NOT exported by index.ts
export function drawUnit(input: { test: OpenTest; unit: string; before?: string; userId?: string;
  /** The version to note for the unit (`GuardAnswer.counts` of TAB3); default: the drawn one. */
  counts?: (draw: Draw) => VersionKey; now: Date }): Promise<(Draw & { counted: boolean; seenAt: string; added: boolean }) | null>;
// tenant-units.ts, exported
export function noteTenantUnits(tx: TenantWriteTx, testId: string, rows: readonly { unit: string; version: VersionKey; stage: number; seenAt: string }[]):
  Promise<{ added: number; stored: readonly ({ unit: string } & Draw)[] }>;
// open.ts, exported
export type OpenTests = readonly OpenTest[] & { readonly readAt: string };
export function openTests(opts?: { fresh?: boolean }): Promise<OpenTests>;
export function openTest(id: string, opts?: { fresh?: boolean }): Promise<(OpenTest & { readonly readAt: string }) | null>;
export function openTenantTests(db: TenantDb, opts?: { fresh?: boolean }): Promise<OpenTests>;
```

- **`drawUnit`** takes an open platform test (scope `platform`, else a `TypeError`), draws from its newest stage, calls `platformApi().experiment_unit_note(...)` and answers what is **stored**, which may be another version, stage and share than drawn. Null when the test takes no new units and the unit has no row. When `counts` names a version without a share in that stage the function refuses; let that error through. `before` without `userId` is a `TypeError`: the person would silently get another version than the visitor saw.
- **`checkUnit`** (unit-name.ts), one function for both homes: 1 to 120 characters, no NUL, and never an e-mail address, so a text with `@` is refused with a `TypeError` before anything is written.
- **`noteTenantUnits`** runs inside the caller's own `commitChange`: at most 500 rows (more: `ExperimentError` `too_many`), one statement, `on conflict do nothing`, `due_at` = `seenAt` + the smallest `afterHours`. A row is taken only when the test is this tenant's and open for new units at `seenAt` (`running` and before `intake_until`, or `watching`), `seenAt` lies between the start and now, and version and stage exist with a share above 0; `share` is read from the stage, not from the caller.
  Rows that do not hold are left out and not counted in `added`; an unknown test: `not_found`. A repeated row changes nothing. **`stored`** holds what is stored now for every unit of the call that has a row, which may be another version than the caller drew: the caller must go on with that one. A unit with a bad name refuses the whole call before a write, so it never breaks the caller's change half-way.
- **`openTests`**: one call of `experiments_open()` per process and 10 seconds; callers that ask at once share one read; `fresh` reads now (and two `fresh` calls do not share a read that began before the second one asked). Every answer carries `readAt`, the time the read **began**, and is frozen. When a read fails the old list is answered with its **old** `readAt`, so that the guard sees that it is older than 10 seconds and gives no challenger; the next call tries again. Without an old list, or with `fresh`, the failure is thrown.
  A failed read is reported with `throttledReport`, once a minute at most.
- **`openTenantTests`**: the same per tenant id, read through `db`; at most 1,000 tenants are kept (the oldest goes first), and nothing of one tenant is ever answered to another: the key is `db.tenantId`, nothing else.
- The rule `experiment-units-only-guard`: `packages/server/src/experiments/units.ts` may be imported only by `packages/server/src/experiments/arm.ts` (which does not exist yet) and by tests; the tools of `tools/kpi` are allowed too, because they measure it. The clock and the reader are seams for tests (`…ForTests`, not exported by index.ts).

## Done when

- `told platform life,units …/platform-stories.test.ts` and `told tenant life,index,units …/tenant-stories.test.ts` of `node autobuild/steps/tab1-checks.mjs` pass (28 and 28 stories)
- `units.test.ts`, `tenant-units.test.ts`: 500 rows and 501; `stored` for a unit that had another version; an e-mail address and 121 characters in both homes; `before` without `userId`; a row for another tenant's test; `share` not taken from the caller; `open.test.ts`: 50 callers at once make one read; nothing is read for 10 seconds; a failed read answers the old `readAt`; `fresh` throws; two tenants never mix; the list is frozen
- `pnpm check:imports` exits 0, and fails when a planted file of packages/server/src imports `units.ts` (kept as a fixture or a test of the rule)
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments`, the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`

## For the reviewer

Try to give one unit two versions: two processes, a stage that begins in between, a retry after a lost answer, a visitor who becomes a person twice. Then the caches: can a caller see a list younger than its `readAt` says, or another tenant's?

## Out of scope

- `armFor`, `tenantArmFor`, `tenantArmsFor`, limits, switches in the answer (TAB3); figures of units (TAB2).
