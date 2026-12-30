STATUS: DONE

# TSI1S03: Platform tables and functions

Built: `packages/db/migrations/platform/4400_automations.sql` (four tables) and `4401_automation_api.sql` (`platform.automation_totals` and the three definer functions), their wrappers and types, the Drizzle definitions, the test `packages/db/test/automation-tables.test.ts` (23 tests), and the entries in the isolation suite, the restore list, the tenant deletion and `docs/THREAT_MODEL.md`.

## Done when

1. **Migrations and the test of the tables.** `pnpm db:migrate` twice: `migrate: ok, 2 file(s) applied`, then `migrate: ok, 0 file(s) applied`. `tsi1-checks.mjs tests packages/db/test/automation-tables.test.ts`: `23 tests passed in 1 files`, `tsi1 tests ok`. It proves:
   - every check of A and B refuses a bad row, and the good row is taken;
   - `erp_admin` gets 42501 for every column of a version except `state`, `set_aside`, `attempt`, `limits_rev`, `last_in_use_at` (columns read from the catalog), for `on conflict do update set content`, for deleting a version or an automation, and for updating or deleting an event;
   - `erp_client` gets 42501 on all five tables for select, insert, update and delete;
   - owner, `search_path` and grants of the functions.
2. **The functions**, same file: every case the brief lists. The cases that write the switch `all` run in a scratch platform database of their own. Added beyond the brief: the tenant's row is locked against deletion while totals are put, and the body of `automation_totals_put` reaches no temporary type of its caller.
3. **The five test files.** `tsi1-checks.mjs tests` with the five paths: `686 tests passed in 5 files`. After the corrections below, the same files with all of `packages/server/test/isolation`, `packages/db/test/security` and `packages/db/test/registry/sealed-path.test.ts`: `3274 tests passed in 66 files`, `tsi1 tests ok`. The whole of `packages/db` alone is (gate).
4. **Split.** `tsi1-checks.mjs split packages/db/test/automation-tables.test.ts`: `23 tests passed in 1 files`, `tsi1 split ok`.
5. **`pnpm kpi:k1 --gate`** is (gate); I did not run it.
6. **Static checks and the full run.** `--only typecheck`, `--only lint` and `--only check` exited 0 on the first version, and all three ran again in the full run of the final code: 78,465 tests passed, 0 failed, 52 skipped or todo in files this step did not touch. The stamp is in `autobuild/reports/TSI1S03.runs.json`.

Verify: exit 0 in 2215 s

This was the second full run. The first ended with exit 1 after 2140 s, with 3 failed tests in 2 files:
- `packages/server/test/isolation/definer-temp-types.test.ts` (2 tests): caused by this step. My isolation entry gave `p_seq` as `int`, the function takes `bigint`. Corrected, see Deviations.
- `packages/db/test/registry/sealed-path.test.ts` (case 5b): not caused by this step. That run went from 23:35 to 00:11 UTC; the case expects the day's table parts to exist already, and after midnight one more was due (`outbox_v2_d20270207`). It passed alone afterwards and in the second full run.

Deviations:
- Outside "Owns": `packages/server/test/isolation-inputs/types.ts` and `packages/server/test/isolation/definer-temp-types.test.ts` got the argument type `bigint` (type, cast, catalog name, bad values). No registered function took one before; nothing was loosened.
- Checks the contract does not list: `in_use`, `previous`, `base`, `parent`, an event's `number`, a total's `number` and `auto_base_for` at least 1; `rev`, `attempt`, `limits_rev` and the three `burst_*` numbers at least 0; `pairs` 0 to 5; `detail`, `quiet` and `figures` must be objects.
- `automation_totals_put` looks at tenant, version and day first, as the brief orders it: bad totals for an unknown tenant answer false, not `INVALID_TOTALS`.
- "Finite" is checked as "fits a double" (at most 1.7976931348623157e308 either way). `dueAt` must be an ISO time with `Z` or an offset, so words such as `tomorrow` or `infinity` are refused.

Contract changed: none.

For the reviewer:
- The isolation entries use an unknown key, so in `definer-temp-types.test.ts` `automation_totals_put` ends before it reads the totals. The new temporary-types case in `automation-tables.test.ts` covers the rest of the body.
- `automation_totals` and `automation_switches` have no foreign key to `platform.tenants` (the switches use the zero id). The deletion removes both. A `totals_put` that started while the tenant was still active and commits between the deletion's two statements could leave a row; the staff procedure refuses active tenants, so the window is small.
- A caller with `erp_client` can write totals for any active tenant id and any trial id. No trials table exists yet to check the trial against.

Skipped: none.

Existing code used: scratch database helpers of `packages/db/test/registry/scratch.ts`, `withTempObjects`, `createTestTenant`; `pg_input_is_valid` of PostgreSQL 16 for the time. No registry search: nothing generic to implement.

Frozen files changed: none.

For the documents:
- `freeze` is a key word of SQL: the column of `platform.automation_switches` needs quotes in an insert list, in `set "freeze" = ...` and when it stands alone; `w.freeze` works without. This concerns S05, S10 and every later step that writes a switch.
- The version numbers in `platform.automations` have no foreign key to the versions; `automation_state` answers null when `in_use` names no row.
- Isolation inputs of platform functions can now give a `bigint` argument.
