STATUS: DONE

# TAB2S03b: Results of units, inside a tenant

New: `packages/server/src/experiments/tenant-measure.ts` (`measureTenantSlice`, `dueTenantTests`), and the tests `packages/server/test/experiments/tenant-measure.test.ts`, `packages/server-admin/test/experiments/figures-tenant-home.ts` and `tenant-figures.test.ts`. No migration. Tree check before the work: `node autobuild/steps/tab2-checks.mjs tree TAB1S07 TAB7` printed `TAB1S07, TAB7 in the tree`.

## Done when

1. `node autobuild/steps/tab2-checks.mjs named 'tenant FS01..07: ' packages/server-admin/test/experiments/tenant-figures.test.ts`
   printed `tab2-checks: 7 tests passed, every asked name among them`.
2. `tenant-measure.test.ts`: 16 tests passed. The list of the brief and the case that shows each:
   - one audit row and one outbox entry per slice that settled something: "that settled something is one audit row and one outbox entry, in codes and counts". None otherwise: eight ids with nothing to measure, such as an unknown id, no unit due, a test that is over or whose results are handed in (`commit` is not even called), a slice that comes second, a test that ends while its kind is asked. One exception, see `Deviations:`.
   - two slices at once: 600 units, two goals due at the same moment, 5 rounds; the audit rows and outbox entries are exactly those of the slices that settled something
   - a kind that takes 7 seconds and reads through `db`, with the 5 second limit of an app process set (the test setup has 10)
   - a test whose kind has no `measure` is never named: "the tests that are measured first wait longest, and their kind has `measure`"
   - a kill between the two writes: once the process, once the connection (`pg_terminate_backend` after the totals were written)
   - B's test id through A's `TenantDb`: a tenant in the same database and one in the furthest database; also both tenants with the same test id and unit name
   - the mark: in the unit names, test name, subject, the kind's answer (a bad value, a stranger's name, an amount) and in what a failing kind throws. It is in no audit row, event, outbox entry, change log row, report or log line of the tenant, and no index row was written.
   - `pnpm test:split packages/server/test/experiments`: `Test Files 12 passed (12)`, `Tests 239 passed (239)`.
   Seven faults were planted in the code one at a time, and each made at least one case fail: no rollback of an empty change, no look at the state of the test, no lock on the units, no filter by kind, the test's name in the audit row, no early refusal of a person, the kind asked inside a transaction.
3. `pnpm test packages/server-admin/test/experiments packages/server/test/experiments`: `Test Files 22 passed (22)`, `Tests 483 passed (483)`.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. After them only one test case and three lines in `docs/DECISIONS.md` were added; the full run below came after that.

Verify: exit 0 in 1264 s

Rule 14: nothing generic, nothing searched outside. Reused: `askKind`, `settleUnits`, `addsOfSlice`, `measuringKind`, `measuredKinds`, `sliceUnitOf` (measure.ts), `goalOrder` (reading.ts), `readTenantTest` (tenant-store.ts), and the test helpers `dying`, `meeting`, `plantTest`.

## Where a tenant id enters SQL

All in `tenant-measure.ts`, always as `$1`, always `db.tenantId` of the given `TenantDb`, never from the test id or a row:

- `dueUnits`: twice, for the units and for the goal of the oldest one
- `write`: the test's row (`for share`), the lock on the units, the insert into the totals, the update of the units
- `dueTenantTests`: twice, for the tests and for their units
- `readTenantTest` (TAB1, unchanged): the test's row

A test records these seven statements and checks the text and the first parameter of each. Row-level security stands behind them. In the insert the tenant id is the first selected column, as there is no `where`.

Deviations:
- A slice that only postponed units leaves one audit row and one outbox entry too, with `settled: 0`. "Done when" says none unless something was settled, "Interfaces" says none when nothing was settled and nothing postponed. The new `due_at` is a tenant write, and tenant writes go only through `commitChange`, which always writes both. A test holds this.
- `commit` has the type the brief gives, `typeof commitChange`. `ctx.commit` of a job takes only the change, so it does not fit as it is: see `For later steps:`.
- `figures-tenant-home.ts` needs no mock of `commitChange`: the change that dies is handed in as `commit`.
- Outside "Owns": `mustBeAllowed` (tenant-store.ts) and `missingKey` (reading.ts) are exported from their files, not from the index; the list of public names in `kinds.test.ts` got the two new ones; `planted-tests.ts` got helpers for planned units, totals and unit rows; `figures-platform-home.ts` gave its two mappings away (`storyTest`, `plannedRows`), so that both homes plant the same rows. The platform's stories still pass: 7 of 7.

Skipped: none.

Settled details:
- `measure.ts` got `TENANT_SLICE_UNIT_COLUMNS`, because a tenant's units have no `user_id`; the kind is told `userId: null`. `SLICE_UNIT_COLUMNS` is that list with `user_id` in front.
- A slice that finds nothing to write inside its change throws there, so the change is rolled back; the caller gets `settled: 0, postponed: 0` and `asked`.
- `settled` in the audit row and the event counts the missing units too, as the function answers it; `missing` says how many they are. `goal` is the goal's key.
- A person of the tenant is refused before anything is read or asked, and again in `authorize`.
- As on the platform, the test's row is held `for share` during the write, so an ended test gets nothing more.

For later steps:
- TAB2S07b: call `measureTenantSlice(ctx.db, (_db, change) => ctx.commit(change), ctx.actor, testId, now)`. This wrapper was not run inside a real job here.
- As on the platform, a failing kind throws `ExperimentError` `measure_failed` or `no_answer`; give that test to `except`. Also give it there when a slice settled and postponed nothing: a test with a goal key that cannot be measured is still named by `dueTenantTests`.
- For tests: `plantPlanned`, `tenantTotals`, `tenantUnit` and `plannedRows` in `packages/server/test/experiments/planted-tests.ts`; `storyTest` and `meeting` in `figures-platform-home.ts`.
- The types of `tenant-measure.test.ts` and `figures-tenant-home.ts` held in a run of `tsc` by hand; `tab2-types.json` does not list the first, and a step may not edit it.
