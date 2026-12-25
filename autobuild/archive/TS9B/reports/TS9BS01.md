STATUS: DONE

# TS9BS01 · Tables, exact arithmetic, feature key and result members

**One name differs from the brief, and later steps depend on it:** the four functions are in schema `tenant`
(`tenant.totals_key`, `tenant.totals_add`, `tenant.totals_add_1`, `tenant.totals_sum`), not in `tenant_fn`. The
reason is under Deviations, point 1. TS9BS03 line 40 (`tenant_fn.totals_add`) must be read with `tenant.`.

## Done when

- **Migrations.** `pnpm db:migrate`, again, and `pnpm db:migrate --target test`: `migrate: ok, 0 file(s) applied` each time
  (3200 was applied on this branch's first run). `pnpm check:migrations`: `migrations ok: 147 migration files`.
- **Cases.** `node autobuild/steps/ts9b-checks.mjs cases s01`: `ts9b-checks cases s01: ok` (15 tests).
- **Packages, isolation tables, restore, export-delete.** `pnpm test packages/db/test packages/api-contract/test
  packages/config/test packages/server/test/isolation/tables.test.ts packages/server-admin/test/restore
  packages/server-admin/test/export-delete`, in one run: 175 files passed, 4,895 tests passed.
- **Contract.** `pnpm test:contract packages/db/test/contract`: 7 files, 1,520 tests passed. `git status` shows no change in
  any `test/contract` folder or in `docs/contracts`.
- **The plan's grep** for `protect`, row factories, grant lines and restore kinds: exit 0.
- **Full verify.** The second full run ended with `verify: ok in 1784.2 s`: 1,498 files and 57,600 tests passed, 48 skipped.
  None of the skips is from this step. The first run failed only on `check:public-api`, because the generated
  `packages/api-contract/openapi/v1.json` lacked the two new result members. I regenerated it with `pnpm api:openapi`.

Verify: exit 0

Reused:
- `tenant_fn.protect`; the test helpers `insertSql`, `withConn`, `tenantDatabases`, `purgeTenant`, `newTenantId`; `pnpm api:openapi`.
- PostgreSQL's own `sha256`, `jsonb_each`, `jsonb_object_agg` and `numeric` do the hashing and the arithmetic. No package was
  searched for: the step is platform-specific SQL.

Deviations:
1. **Schema of the four functions.** The brief puts them in `tenant_fn`, grants them to `erp_client` and wants the contract tests
   unchanged. That cannot hold: `docs/contracts/tenancy.md` §1.5 and the frozen `packages/db/test/contract/client-role.test.ts`
   give `erp_client` nothing in `tenant_fn`, "whatever the extras say", and it has no `USAGE` there. `erp_client` must run them,
   because the worker writes as `erp_client` and the generated column `kh` runs its function as the writer. They are therefore in
   schema `tenant`, which both app roles may use already. No schema right was added and the four `EXECUTE` lines name
   `tenant.`. **For the reviewer:** please judge this choice. The functions read no table and are not definer functions.
   `docs/contracts/tenancy.md` §1.4 and §1.7 do not name them yet; that file is frozen for this step.
2. **Type names in the functions' arguments** carry their schema (`pg_catalog.jsonb`), as `docs/HOWTO.md` asks. The bodies are the brief's.
3. **Type `Advice`** moved to `packages/records/src/contract.ts` and is re-exported from `rollup/types.ts`, as the brief allows for a cycle.
4. **Row factories.**
   - The frozen isolation tests find a row by its whole primary key, and PostgreSQL refuses an insert that names a generated
     column. So the factory of `totals_rollup_rows` gives `kh` in the row's JSON only, not as a column to insert.
   - The factories of rows and members give all four dimensions a value. `packages/db/test/restore/functions.test.ts` passes every
     table through JSON, and `jsonb_populate_record` turns a JSON `null` in a `jsonb` column into SQL null, which `k1..k4` refuse.
     A real restore never stages these two tables (`transient`). Later steps must not insert `k1..k4` through
     `jsonb_populate_record` when a dimension may have no value.
5. **Files outside the brief's list:**
   - `packages/api-contract/openapi/v1.json`: generated.
   - `packages/api-contract/test/totals-schema.test.ts`: one new case.
   - `packages/server-admin/src/procedures/export.ts`: comment only. It said the admin role cannot read a transient table.
   - `packages/server-admin/test/export-delete/export-delete.test.ts`: the two transient tables join the list of tables an archive leaves out.
6. **Who reads `TRANSIENT_TABLES`:** `export.ts` and `tools/rehearse/restore.mjs`. Both only leave the tables out, so no code changed.
   `docs/HOWTO.md`, "Add a tenant table", still says that only `restore_stage` is `transient`. It is protected in this step, so that is for TS9BS19.
7. **`totals-sum:` runs as the owner role**, which the tenant policy binds too, because only the owner may run `analyze`. Without
   statistics the planner does not choose a parallel plan. The test checks the plan (workers planned, partial and final
   aggregate), not how many workers actually started.

Skipped: none
