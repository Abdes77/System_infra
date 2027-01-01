STATUS: DONE

# TAB1S04 Definer functions for the client role

`packages/db/migrations/platform/4303_experiments_functions.sql` holds `experiments_open`, `experiment_unit_note`, `experiment_index_put` and `experiment_off`, with wrappers in `platformApi()`, four new error codes, isolation inputs, and 36 cases in `packages/db/test/experiments-functions.test.ts`.

## Done when

1. `pnpm db:migrate`, `--target test`, `--target split`: each printed `applied platform/4303_experiments_functions.sql` and `ok, 1 file(s) applied`. The file was not changed after that.
2. `pnpm test packages/db packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts`: `Test Files 111 passed (111)`, `Tests 3694 passed (3694)`. This includes `packages/db/test/security`, `test/contract/platform-api.test.ts` and `experiments-functions.test.ts`. `definer-temp-types.test.ts`, which runs every definer function too, passed in a separate run.
3. `experiments-functions.test.ts` (36 cases) has:
   - 20 notes at once of one unit on 20 connections.
   - The pairs of calls at once named in the brief: the second call is started while the first one's transaction is open, and the test waits until the database says it is blocked. They cover one unit twice; two persons with one visitor; one person twice with one visitor, and through two visitors, each before and after the last day of intake; and one person with and without `p_before`, in both orders.
   - 12 rounds of six or eight mixed calls at one moment: no deadlock, no unique violation, at most one takeover per visitor.
   - `p_before` without `p_user`; intake that ends; a stage that does not exist; a lower and an equal `rev`; each switch alone and all off; no right of `erp_client` on any `platform.experiment*` table.
   - To see that the cases bite, 17 one-line faults were put into the functions in the local test database, one at a time (no lock, no second read, a named visitor taken over again, `<=` for `rev`, and so on). Each made at least one case fail. The functions were restored afterwards; the bodies in `erp_test` and `erp_dev` have the same hash.
4. `pnpm contract:record` ran, and its line is completed and stands at the end of `docs/DECISIONS.md`. `pnpm check:frozen`: `frozen ok: 53 frozen files match the manifest`.
5. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0 (44.2 s, 4.1 s, 79.4 s).

Verify: exit 0 in 1652 s

Frozen files changed: `packages/db/test/contract/platform-api.test.ts` (only the four names in `FUNCTIONS`); its manifest `tools/contract-frozen.json` was written by the command.

Rule 14: nothing generic. Definer functions of this platform; nothing searched, nothing copied, no dependency added.

Settled details:

- `experiment_index_put` answers `TENANT_NOT_FOUND` only when `platform.tenants` has no such row. A closed tenant is known, so its test can still be marked `ended`.
- `experiment_unit_note` checks the unit's length also in a takeover (`INVALID_UNIT`, not the table's 23514), stores `p_user` in the person's own row, and reads the test again after it waited for a visitor's lock.
- It does not lock the test's row: staff's moves and the reading of results would wait for visitors and could deadlock with them. So a unit noted in the very moment its test ends may still get its row.
- When both would apply, `INVALID_DRAW` is raised before `INVALID_UNIT`. A test closed to new units answers no row before either is looked at.
- After the last day of intake, a call without `p_before` that comes just before the same person's takeover answers no row, because there is none yet.
- `seenAt` of a noted unit is ISO text too, like the times of `ExperimentRow`.

For later steps:

- Wrappers: `experiments_open()`, `experiment_unit_note(testId, unit, before, version, stage, share, userId)`, `experiment_index_put(tenantId, testId, kind, state, outcome, rev)`, `experiment_off(kind, tenantId)`. The last two answer a boolean. `experiment_unit_note` answers `ExperimentUnitRow` (`version, stage, share, counted, seenAt, added`) or null.
- `ExperimentRow` can be assigned to `OpenTest` once `scope` and `returnWanted` are added (checked with the compiler). Its `goals` are plain JSON objects.
- `experiment_unit_note` takes `delivery: 'outside'` tests like any other; the brief does not forbid it. TAB1S07 may want to refuse them in `drawUnit`.
- One call of `experiment_unit_note` per transaction (the wrapper is one). Several in one transaction could wait for each other in a circle.
- `checkTest` has no upper bound for `afterHours`. If every goal of a test had a value beyond what an interval can hold, every note of a new unit of it would fail.
- The isolation world leaves one running platform test per test file in the local test database (kind `isolation.kind`, subject = its id, two days of intake). A test that reads all open platform tests, or runs the fleet tick over them, must expect tests that are not its own.
- In that world the swap of the user id in `experiment_unit_note` meets A's stored row, so it shows that nothing of B changes, not what a new unit with another person's user id does. That is attack 3 of TAB1S11.

Deviations: the isolation world also plants one running platform test with both owners as units, and per tenant a switch that is not off. The brief asks only for the index rows. Without them the swapped calls of `experiment_unit_note` would meet an unknown test and prove nothing, and the fingerprint of the switches would be empty. The fingerprint covers the units of B's owner as well.

Skipped: none.
