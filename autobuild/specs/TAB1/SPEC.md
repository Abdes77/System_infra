# Spec of track TAB1: the test engine

Part 43, tests of everything (`docs/REQUIREMENTS.md` section 17: "A test shows two or more versions of one thing to different shares of real visitors, companies or cases [...] A visitor or company
keeps the version it first saw for as long as the test runs"). Design: `docs/design/part-43.md`; **read sections 3, 4, 6, 7.1, 7.3 to 7.6, 8 and 9 of it, nothing else.** Branch `claude/final-build-tab1-engine`.
**Needs nothing: it can start now.** Migrations 4300 to 4309. Steps `TAB1S01` to `TAB1S13`.

In code a test is an **experiment**, because "test" means a software test. After this track a test can be written down, started, given a new share and stopped, and a unit gets its version and keeps it. Nothing in the
app uses it yet, and **no test of a real kind can start before TAB3 is in `main`** (Q43.106).

## Where the track starts

- There is no test engine. The branch `claude/final-build-tab1` belongs to an older, unrelated fix (`ab.mjs`, 9 December): do not use it.
- Pure package as model: `packages/ads-signals`, with its lines in `.dependency-cruiser.cjs` (`folders`, `allowed`) and `tools/checks/layout.mjs`.
- Platform reads from a tenant's process: definer functions of `platform_api`, `platformApi()` of `@erp/db`. Staff processes write platform tables through `authDb('admin')`, as `packages/server-admin/src/procedures/plans.ts`
  does, with `context.audit.record(tx, { target })`.
- Tenant writes: `commitChange` with the interface `Change` of `packages/db/src/contract.ts` (`actor`, `action`, `object`, `authorize`, `validate`, `apply`, `audit`, `events`).
- Staff procedures on a tenant: `packages/server-admin/src/procedures/tenant-config.ts` is the example. Staff permissions: `docs/HOWTO.md`, "Add a staff permission" (seeded `support` needs a migration like `1205_fleet_staff_permissions.sql`).
- KPI commands: `tools/kpi/fleet.mjs` seeds 5,000 tenants (`pnpm perf:fleet-seed`) and cleans up; `record` of `tools/kpi/lib.mjs`.

## Rules every step of this track follows

Quoted from `CLAUDE.md`, `autobuild/COORDINATION.md` and `docs/HOWTO.md`, so that you need not search:

- Tenant data only through `getTenantDb(tenantId)`; writes only through `commitChange` (audit row and outbox entry in one
  transaction); ids from `newId()`; times in UTC; money in minor units with a currency code; conditions are JSON, never code; no
  `eval`. No SQL names a platform table and a tenant table together: they may be in different databases.
- A migration is additive, named `NNNN_words.sql`, in the numbers of this track, never edited after it was applied. A tenant table
  starts its key with `tenant_id`, calls `tenant_fn.protect`, gets a line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), a row
  factory in `packages/db/test/tenant-rows.ts` and its rights in `packages/db/test/client-role.extras.json`. A platform table that names a tenant goes
  into `RESTORE_OUTSIDE` (`packages/server-admin/src/restore/outside.ts`) and into the deletion of a tenant (`procedures/delete.ts`).
- A definer function in `platform_api`: `security definer set search_path = pg_catalog, platform, pg_temp`, every type and table with its
  schema, arguments `p_…`, rights by name; the interface and wrapper in `packages/db/src/{contract,platform-api}.ts`; an entry in
  `packages/server/test/isolation-inputs/platform-api.ts`; the list of `packages/db/test/contract/platform-api.test.ts` (frozen: clause and reason
  to `docs/DECISIONS.md`, `pnpm contract:record`).
- Staff-only code only in `blocks-staff`, `api-contract-admin`, `server-admin`, `apps/admin`. New feature keys start off. Built-in text comes from a
  catalog. No screen is built. A job ends within 20 seconds; longer work is done in slices. Every job has its isolation case.
- Nothing this track adds may stop a hosted app from starting, and no page of the app asks the test engine (signup and the billing page excepted, TAB5).
- Before writing a piece that is not specific to this product, look for an installed or maintained package (MIT, Apache-2.0, BSD, ISC, Unlicense,
  PostgreSQL). Copy nothing from the projects `CLAUDE.md` lists. Fix the code, never weaken a test.
- **Models** (`autobuild/COORDINATION.md` section 13): reading and searching: Sonnet. A step that follows this spec in one package with tests
  named: Sonnet, medium. A step on the database, on concurrency or across packages, or one that failed once: Opus, high. A review: an agent that did not
  see the work, Opus, high. **Review F**: Fable, high, before the merge, only while the account's Fable usage of the week is under 70 %; above that it
  runs on Opus and a line goes to `autobuild/FABLE_OWED.md`.
- Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track.
  Start the database with `pg_ctlcluster 16 main start`. The clock is an argument in every function that decides by time.
## Requirements

**Q43.101 The pure package.** `packages/experiments` with the exports of design 7.1. No dependency, no Node built-in: it runs in a browser and at a hosting provider's edge.

**Q43.102 A test that can be right.** `checkTest` answers all problems with path and code: 2 to 4 versions, refs different from each other, content at most 16 KB; shares for every version, whole parts of 10,000, together 10,000, `a` at least
1,000; 1 to 4 goals, exactly one `winner`; `rate` only with delivery `outside` and two versions; `amount` with a currency, `capMinor`, `uncutCapMinor` (at least `capMinor`) and `uncutBaseline`; `minDays` 1 to 90, `maxDays` from `minDays` to 365. For a kind that the engine watches no challenger has a larger share than `a` while the test is `running` (design 5.2); in `watching`, and for kinds that watch themselves, only `a` ≥ 1,000 holds.

**Q43.103 The draw.** `drawArm` as in design 7.1: FNV-1a over the UTF-8 bytes of `<test id>:<stage>:<unit>`, finaliser of MurmurHash3, modulo 10,000. Fixed examples are in the tests, so that the function never changes unnoticed: a changed
draw would give running units another version. The step repeats the design's check with 2,000 tests of 20,000 units (2 fail a chi-square at 0.001 by chance). A stage number the test does not have throws.

**Q43.104 Tables.** `4300_experiments.sql` (platform) and `4301_tenant_experiments.sql` (tenant) as design 6 lists them, with the trigger that refuses a change of kind, subject, goals and version content after the start, the unique index for one
open test per subject, and insert-only events (rights and trigger). All tables that name a tenant are in their lists; the tenant tables are `keep`.

**Q43.105 The life of a test.** Create (with `key`: the second call answers the first test), start, new shares (a new stage), stop, for both homes, with the names of design 7.3 and 7.4. Every move is compare-and-set on `rev` and one event. A new stage runs `checkTest` again, and the start gate's check of shares (Q43.106). The procedure `stop` knows only the outcome `stopped`; `applied` is refused without a row of `experiment_applies`. Only a
draft may be edited; it is replaced as a whole, and that raises `rev`. The start takes the `rev` that the caller saw, and refuses another one (`changed_since`). `intake_until` is the start plus `maxDays`. Dropping a version is a new stage in which its share goes to `a`. A tenant test also writes `platform.experiment_index` through
`experiment_index_put`; if that fails the test's own move stands and the next tick writes it again (a lower `rev` never overwrites a higher one).

**Q43.106 Start gate.** `startPlatformTest` and `startTenantTest` call `startGate(test)`. This track sets it to refuse every kind (`no_guard`) but the stand-in kinds of the tests, which pass their own gate. A second hook, `stageGate(test, shares, by)`, is called for every new stage. TAB3 replaces both.

**Q43.107 Kinds.** `defineTestKind` with the type of design 7.3 and a registry in `packages/server/src/experiments/kinds.ts`; a second definition of one key, a wrong key, or goals that `checkTest` refuses throw when the process of a **test** starts; in
a hosted process the kind is left out and reported (nothing here stops a start). Two stand-in kinds in `packages/server/test/experiments/stand-in-kinds.ts`, one per home.

**Q43.108 Who got what.** `drawUnit` (internal, `packages/server/src/experiments/units.ts`): takes an open platform test, draws, and calls `experiment_unit_note`, which inserts the row (with the version of `GuardAnswer.counts`) or answers the stored one; **the stored row wins**. With
`p_before` an earlier unit of the same person is taken over (same version, stage, share), once: the first person's `user_id` is written on the visitor's row, and another person with the same visitor is drawn anew. It refuses (null) for a test that is not open for new units. `noteTenantUnits` does the same for up to 500 rows inside the caller's `commitChange`. Only
`arm.ts` of TAB3 may import `units.ts`: a rule in `.dependency-cruiser.cjs`, so that nobody goes round the guard.

**Q43.109 Reading open tests.** `openTests` and `openTest` as in design 7.3: one call of `experiments_open()` per process and 10 seconds, shared by callers that ask at once; `fresh` reads now. Every answer carries `readAt`. After a failed read the old list is answered with its old `readAt`; the guard of TAB3 then gives no challenger (older than 10 seconds). With `fresh` a failed read throws. Tenant tests: read in the tenant, kept 10 seconds under the tenant's id.

**Q43.110 Switches.** Table and procedure `experiments.switch`; `experiment_off(kind, tenant)` answers true when `all`, the kind or the tenant is off. Feature key `experiments.core` (off).

**Q43.111 Staff procedures.** `list`, `get`, `events`, `create`, `start`, `setShares`, `stop`, `switch` of design 7.4 with permissions `experiments.read` and `experiments.manage`; `experiments.limits` is added to the list of permissions too (TAB3
uses it). Reads with a `tenantId` leave the record of design 7.4: `noteStaffRead(tenantId, staff)` writes the tenant's audit row (`experiments.staff_read`, by `commitChange`), the row in `platform.staff_audit` and the notification kind `staff.read_tests` to the tenant's admins, once per staff member, tenant and UTC day; if it cannot
be written the read is refused. `support` gets `experiments.read` by `4302_experiments_staff_permissions.sql`. A list page is at most 50 rows with a cursor.

**Q43.112 Old units.** `purgeUnits` deletes units of tests that ended more than 30 days ago, 5,000 a slice; called by the ticks (Q43.113).

**Q43.113 The empty ticks.** `packages/server-admin/src/experiments/tick.ts` (fleet part `experiments`: name in `FleetPartName`, lease, budget, a list of steps in the order of design 7.6) and `packages/server/src/experiments/tenant-tick.ts` (job `experiments.tenant-tick`, queue `automation`, feature `experiments.core`,
hourly schedule, isolation case), both with only `purgeUnits` in their list. TAB2 and TAB3 each add one file and one line. **Closing:** the fleet part looks every 5 minutes for open tests in `experiment_index` whose tenant no longer has `experiments.core` and calls `closeTenantTests(tenantId)`: each test ends as `stopped`; TAB3 adds that an
apply still in `watching` is undone first.

**Q43.114 Who may ask the engine.** A check in `pnpm check` (`experiments-imports`, with fixtures like the others) holds the list of files that may import `@erp/server/experiments`; it starts with the engine and the admin procedures. A procedure of a page is not on it. TAB5 adds the files of signup and billing.

## KPIs

| KPI | Target | How |
| --- | --- | --- |
| KTB 1 units whose version changed over 3 stages; tests with a split that fails a chi-square at 0.001 | 0 of 1,000,000; ≤ 5 of 1,000 | `node tools/kpi/experiments.mjs --only KTB1 --gate` |
| KTB 2 units lost, doubled or with two versions, with killed processes and two at once | 0 in 1,000 histories | `… --only KTB2 --gate` |
| KTB 3 `records.list` and the home page with 200 open tests against none | p95 ≤ 1.05 ×; 0 queries added; `pnpm check` finds a planted import | `… --only KTB3 --gate` |
| KTB 4 asking for a version (draw and note) at 5,000 tenants, 10,000 tenant tests, 200 platform tests, 10 million units | p95 ≤ 10 ms | `… --only KTB4 --part ask --gate` |
| K1, K2 | pass | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing.

## Frozen clauses changed

`packages/db/test/contract/platform-api.test.ts`: four functions are added to its list (`experiments_open`, `experiment_unit_note`, `experiment_index_put`, `experiment_off`), and `docs/contracts/tenancy.md` if it lists them. Reason: the client
role reads open tests and notes units.

## Out of scope

Naming a winner (TAB7), figures (TAB2), the guard, modes, limits and applying (TAB3), any real kind (TAB5, TAB6, part 44, TADX, TWS6).

## Decisions taken by default

Versions, stages and goals are JSON inside the test's row (at most 4 versions, 4 goals and about 10 stages): one read gives everything. A unit is stored as the caller names it, at most 120 characters, and never holds an e-mail address or a name.

## Screens for later

*Tests* (list and one test): `experiments.list`, `get`, `events`, `create`, `start`, `setShares`, `stop`. *Off switch*: `experiments.switch`. Lines for `autobuild/UI_DEFERRED.md`.

## Step outline

| Step | Title | Kind | Produces and proof | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TAB1S01 | The pure package | build | `packages/experiments`: contract, `checkTest`, `drawArm`, `nextState`, fixed examples; `pnpm test packages/experiments` | Sonnet medium | Opus high (the draw) | Q43.101 to Q43.103 |
| TAB1S02 | Stories first | test | 30 stories of a test's life for both homes (create twice, two starts at once, killed between two writes, a grown share, a stage that ended), protected | Opus high | Opus high | Q43.104 to Q43.110 |
| TAB1S03 | Tables | build | 4300, 4301, 4302, the lists, row factories; `pnpm db:migrate`, `pnpm test packages/db` | Opus high | with S11 | Q43.104 |
| TAB1S04 | Definer functions | build | `4303_experiments_functions.sql`, wrappers, isolation inputs; `pnpm test packages/db/test/security` | Opus high | with S11 | Q43.108 to Q43.110 |
| TAB1S05 | Platform home | build | `packages/server-admin/src/experiments/store.ts` | Opus high | Opus high | Q43.105, Q43.106 |
| TAB1S06 | Tenant home | build | `packages/server/src/experiments/tenant-store.ts`, index rows | Opus high | with S11 | Q43.105, Q43.106 |
| TAB1S07 | Kinds, units, reading open tests | build | `kinds.ts`, `units.ts`, `open.ts`, the import rule, the export `@erp/server/experiments` | Opus high | Opus high | Q43.107 to Q43.109 |
| TAB1S08 | The empty ticks, the import check | build | `tick.ts`, `tenant-tick.ts`, closing, schedule, isolation case, `tools/checks/experiments-imports.mjs` | Opus high | with S11 | Q43.112 to Q43.114 |
| TAB1S09 | Staff procedures | build | Contract, handlers, `noteStaffRead`, texts, matrix rows | Opus high | with S11 | Q43.110, Q43.111 |
| TAB1S10 | KTB 1 and KTB 2 | test | `tools/kpi/experiments.mjs`, kills, two planted faults | Opus high | Opus high | KPIs |
| TAB1S11 | Isolation and permissions | test, review | Attack cases of design 9 written by an agent that did not see the work; K1, K2; then the review of S03, S04, S06, S08, S09 | Opus high | **Review F** (functions, tables, job, permissions) | K1, K2 |
| TAB1S12 | KTB 3 and KTB 4 | test | Seed of 10 million units in its own database, times, clean-up in `finally` | Opus high | none | KPIs |
| TAB1S13 | Acceptance and documents | accept | full `pnpm verify`, `docs/ARCHITECTURE.md` "Tests of everything", `docs/HOWTO.md` "Make a thing testable", `docs/DECISIONS.md`, `UI_DEFERRED` lines | Sonnet medium | none | all |
