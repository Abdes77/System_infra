STATUS: DONE

# TSI1S04: Units

Built: `packages/db/migrations/tenant/4402_automation_units.sql` (`tenant.automation_units`), its Drizzle definition, the restore entry `keep`, the row factory, the line in `client-role.extras.json`, and `packages/db/test/automation-units-table.test.ts` (29 tests).

## Done when

1. **Migrations and the test of the table.** `pnpm db:migrate` twice: `migrate: ok, 1 file(s) applied`, then `migrate: ok, 0 file(s) applied`. After a correction of the file (see Deviations) the local databases were made anew with `tsi1-checks.mjs remake-dbs`; the next `pnpm db:migrate` applied 0 files. `pnpm exec vitest run packages/db/test/automation-units-table.test.ts`: `Tests 29 passed (29)`. It proves:
   - every check refuses a bad row, by the name of the check: unit of 0 and 121 characters, number 0, an arm with the zero trial, a third quiet reason, each negative count, and the others; values at the limit are taken;
   - `last_run`, `arm` and `share` may be null, no other column;
   - the unique rule for arms; one unit with several numbers; `old` and `new` rows of one unit in one trial;
   - for `erp_client` and `erp_admin`, with another tenant set or none: select, update and delete reach 0 rows, an insert of the first tenant's row gets 42501.
2. **The four test files.** `tsi1-checks.mjs tests` with the four paths: `43 tests passed in 4 files`, `tsi1 tests ok`. The two frozen files are unchanged. The whole of `packages/db`, `restore` and `export-delete` as a command of their own are (gate).
3. **Split.** `tsi1-checks.mjs split packages/db/test/automation-units-table.test.ts`: `29 tests passed in 1 files`, `tsi1 split ok`.
4. **`pnpm kpi:k1 --gate`** is (gate); I did not run it.
5. **Static checks.** `tsi1-checks.mjs static`: typecheck exit 0 in 70 s, lint exit 0 in 8 s, check exit 0 in 120 s.
6. **The full run** (`tsi1-checks.mjs full TSI1S04`): 78,500 tests passed, 0 failed, 52 skipped, none of them in files of this step.

Verify: exit 0 in 2360 s

This was the second full run, on the same code. The first ended with exit 1 after 2473 s, with one failed test: `packages/server-admin/test/plans/billing-policies.test.ts`, "edits default with the values it has" (log: `/tmp/tsi1-full-1.log`). This step did not cause it: the test compares the list of all plans before and after a save, and plans of other tests came and went in the shared platform database in between (`before4f87...`, `fresh4c66...`). Alone it passed (9 tests), and in the second full run too. It can fail again in any full run.

Deviations:
- **One index more than section C**: `automation_units_old_idx (tenant_id, began_at)`. The retention of S07 deletes by `began_at` without naming a key, and the two indexes of the contract have `key` before the time. Measured in a scratch database, 1,110,000 rows, 999,000 of them of one tenant: without it a sweep that finds nothing read the whole table (111 ms, about 50,000 pages), with it 3 pages (0.04 ms). It takes 43 MB there. It also reaches the rows of an automation that no longer exists.
- Checks that section C does not list: `key` 1 to 60 characters, `share` 0 to 100, `tokens` at least 0, `figures` an object of at most 4,096 bytes as text.
- `key` is not held to the form of `platform.automations.key`: the factory's key `k1.unit`, which the brief fixes, has a digit and would be refused. My first version had that check; I took it out and made the local databases anew.

Skipped: none.

Contract changed: none by me. Section C does not name the third index.

For the reviewer:
- The other reads, measured on the same rows: one UTC day of one key 2.6 ms (3,703 rows); the newest row of one unit 0.04 ms, by the primary key; the days of the rows written in the last 15 days 60 ms (59,245 rows).
- A row with a real trial id and no arm is allowed; the contract forbids only an arm with the zero trial.
- `updated_at` is set by the writers (S06, S07), not by a trigger.
- The names of quiet reasons are not checked in the table. `automation_totals_put` refuses names outside `^[a-z][a-z_]{0,39}$`, and `defineAutomation` accepts any text, so S06 should expect a refusal there for an odd name.
- S07 looks for units whose figure is due and "not there yet". No index covers the missing figure: with `(tenant_id, key, began_at)` it reads the rows of up to 180 days in order until it has 200. I did not measure that query.

Tests that assert a count: `tenant-tables.test.ts` from 45 to 46 `keep` tables (43 to 44 without the two of the feed), as the brief says.

Existing code used: `insertSql`, `inTenant` and `countOrCode` of the contract tests, `tenant_fn.protect`, the default grants of migration 0001 (as 4630 does). No registry search: nothing generic to implement.

Frozen files changed: none.

For the documents:
- `tenant.automation_units` has a third index `(tenant_id, began_at)` for the retention, which finds old rows without naming a key.
- `tenant.automation_units` is `keep` in a restore: it is evidence that the platform's totals are computed from.
