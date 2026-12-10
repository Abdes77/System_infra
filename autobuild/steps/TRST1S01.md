# TRST1S01 · Tables and owner functions: migrations 3800 and 3810, tenancy clauses, export skip

## Outcome

The data of part 38 exists and the database itself refuses what the restore must never do
(design 2.5), so that a later bug in the engine can at worst restore wrong rows of the same
tenant, never touch another tenant or empty the audit log:

- `packages/db/migrations/platform/3800_tenant_restore_runs.sql`: exactly design 3.1 (table,
  the four checks, the open-run partial unique index, the tenant index, `grant select, insert,
  update ... to erp_admin`; nothing for `erp_client`). The platform's default privileges already
  give `erp_admin` `DELETE` on a new platform table (`deleteTenant` needs it for the run rows):
  revoke nothing; a test asserts `erp_admin` holds exactly `SELECT, INSERT, UPDATE, DELETE` on it.
- `packages/db/migrations/tenant/3810_restore_stage.sql`: design 3.2: `tenant.restore_stage`,
  `select tenant_fn.protect('tenant.restore_stage')`, `revoke all ... from erp_client, erp_admin`,
  and the three functions `tenant_fn.restore_stage_put`, `tenant_fn.restore_stage_clear`,
  `tenant_fn.restore_swap` with the signatures and behaviour of design 3.2: `security definer`,
  owned by `erp_migrator` (the migrator creates them), `set search_path = pg_catalog, pg_temp`,
  every table and type schema-qualified as `docs/HOWTO.md` "How to add a definer function"
  rule 2 says (the definer-rules test enforces it), `revoke all ... from public`, `grant execute
  ... to erp_admin` only; the tenant set with `set_config('app.tenant_id', ..., true)` and the
  earlier value put back, as `purge_tenant`; errors `P0001` whose whole message is the code.
- The table check of every function (design 2.5): the name must equal a `relname` of schema
  `tenant` with `relkind in ('r','p')` and `not relispartition` from `pg_class`, compared as
  text (so `"records"`, `tenant.records`, `Records`, `records; select 1` and any name outside
  schema `tenant` give `invalid_table`), and never `audit_log`, a name starting `audit_`,
  `outbox`, a name starting `outbox_`, `jobs_done`, `staff_access`, `restore_stage` (written in
  the function bodies). `restore_stage_put` also refuses a row whose `tenant_id` is not the
  call's (`wrong_tenant`) and a column the live table lacks (`invalid_column`); a page put again
  replaces itself. `restore_swap` inserts only the staged columns minus generated columns with
  `jsonb_populate_recordset(null::tenant.<t>, ...)`, refuses a staged row of another tenant
  (`wrong_tenant`), merges `p_merge_max` columns to the greater value on a key conflict, retries
  tables on `foreign_key_violation` in passes as `purge_tenant` does, deletes the run's pages,
  and returns `{ "<table>": { "deleted": n, "inserted": n } }`. `restore_swap` refuses P0001
  `stage_missing`, before deleting anything, when a table named in `p_replace` or `p_merge_max`
  has no staged page of this run (TRST1S06 stages a page `seq 0`, maybe `'[]'`, for every
  table), so a resume after the swap's commit can never empty the tenant.
- `packages/db/src/restore.ts`, exported from `packages/db/src/index.ts`:
  `restoreStagePut(tenantId, runId, table, seq, columns, rowsJson: string): Promise<number>` and
  `restoreStageClear(tenantId, runId): Promise<number>` (one owner-function call each on the
  tenant's admin pool, UUIDs checked, as `purgeTenantData` in `tenant-db.ts`; the rows travel as
  JSON text cast to `jsonb` in SQL, never parsed in JavaScript), and `RESTORE_SWAP_SQL`, the
  statement the swap (TRST1S06) runs inside its `commitChange`. You may use an internal helper of
  `tenant-db.ts` to find the tenant's database; do not export database ids or URLs.
- The row factory `restore_stage` in `packages/db/test/tenant-rows.ts`, and the arguments of the
  three functions in `definers` of `packages/server/test/isolation-inputs/definer-functions.ts`
  (a tenant with no rows anywhere, as `tenant_fn.purge_tenant`'s entry), so the K1 cases
  `tenant table restore_stage: ...` and the definer attack case cover them. The `text[]`
  argument needs the parameter type `'text[]'`: extend the `type` union of
  `packages/server/test/isolation-inputs/types.ts` and the cast handling of
  `packages/server/test/isolation/definer-temp-types.test.ts` with `'text[]'` only.
- The export keeps working: `exportTenant` (`export.ts`, `catalogTables`) reads every tenant
  table as the admin role, which 3810 shuts out of `restore_stage`. Skip `'restore_stage'` there
  beside `DERIVED_TABLES` (TRST1S02 swaps in `TRANSIENT_TABLES`) and leave it out of the expected
  counts of `packages/server-admin/test/export-delete/export-delete.test.ts` (lines 345-365).
- The frozen clauses of `docs/contracts/tenancy.md` §1.4, §1.7 and §2.5 changed with the exact
  wording of design section 6. A frozen test that fails only because of these grants (for
  example a list of `tenant_fn` functions or of `erp_admin`'s privileges) is changed minimally,
  under its own record line. Then `pnpm contract:record`, and the printed lines appended at the
  end of `docs/DECISIONS.md` with `clause`, `reason` and
  `review: autobuild/reports/TRST1S01.review.md` (`docs/HOWTO.md`, "How to change a frozen
  contract"). Non-frozen tests that list `tenant_fn` functions are extended, never loosened.
- `packages/db/test/restore/functions.test.ts` (runs on the `test` and `split` targets, every
  tenant database of `tenantDatabases()`): every refusal above for each function, as
  `erp_admin`; `42501` for all three as `erp_client`; a page put twice replaces itself; clear;
  a counter merge in both directions; `stage_missing` (nothing deleted); `restore_swap` for A leaves every row of B unchanged
  (primary key, `xmin`, `md5(row::text)`); and a staged and swapped row of every column type in
  use (uuid, text, jsonb, text[] and uuid[] arrays, bigint, numeric, timestamptz with
  microseconds, bytea, boolean, smallint, date) reads back with the same `md5(row::text)`. Hint
  for the round trip: as the migrator, in one transaction, create a scratch table in schema
  `tenant`, protect it, `set local role erp_admin`, call the functions, compare, roll back.

## Read

- `docs/design/part-38.md` sections 2.4, 2.5, 3.1, 3.2, 5 (the first K1 case list) and 6
- `packages/db/migrations/tenant/0003_purge_tenant.sql` (the owner-function pattern)
- `packages/db/src/tenant-db.ts` lines 90-120 and 295-315 (`tenantPool`, `purgeTenantData`)
- `docs/HOWTO.md` sections "Add a migration", "How to add a definer function", "How to change a
  frozen contract"
- `docs/contracts/tenancy.md` §1.4, §1.7, §2.5 (lines 30-52)
- `packages/db/test/tenant/base-tables.test.ts` (the `purge_tenant` tests: the test pattern)
- `packages/db/test/tenant-rows.ts` (top), `packages/server/test/isolation-inputs/definer-functions.ts`,
  `packages/server/test/isolation-inputs/types.ts` lines 115-130
- `packages/server-admin/src/procedures/export.ts` lines 95-115,
  `packages/server-admin/test/export-delete/export-delete.test.ts` lines 330-370

## Owns

- `packages/db/migrations/platform/3800_tenant_restore_runs.sql`,
  `packages/db/migrations/tenant/3810_restore_stage.sql` (no other migration; none edited)
- `packages/db/src/restore.ts`, `packages/db/src/index.ts` (exports), `packages/db/src/tenant-db.ts`
  (an internal helper only)
- `packages/db/test/restore/**`, `packages/db/test/tenant-rows.ts`,
  `packages/server/test/isolation-inputs/definer-functions.ts`,
  `packages/server/test/isolation-inputs/types.ts` and
  `packages/server/test/isolation/definer-temp-types.test.ts` (`'text[]'` only)
- `packages/server-admin/src/procedures/export.ts`, `.../test/export-delete/export-delete.test.ts`
- `docs/contracts/tenancy.md` (§1.4, §1.7, §2.5 only), `packages/db/test/contract/**` (only a
  test that fails because of these grants), `tools/contract-frozen.json` (by `pnpm contract:record`),
  `docs/DECISIONS.md` (lines appended at the end)

## Do not change

- Every existing migration file; the frozen tests of other packages than `packages/db`.

## Interfaces

- Provides: the run table (TRST1S05a), the stage, the three functions, `restoreStagePut`,
  `restoreStageClear`, `RESTORE_SWAP_SQL` (TRST1S06), as design 3.1, 3.2 and 4.3 name them.

## Done when

- `pnpm verify` exits 0
- `node tools/db/ensure.mjs && pnpm db:migrate && pnpm db:migrate && pnpm db:migrate --target test && pnpm db:migrate --target split` exits 0, and `pnpm check:migrations` passes
- `pnpm test packages/db/test/restore packages/db/test/security packages/db/test/tenant packages/server-admin/test/export-delete` and
  `pnpm test:split packages/db/test/restore` pass
- `pnpm test packages/server/test/isolation/definer-temp-types.test.ts packages/server/test/isolation/tables.test.ts`
  passes, with the cases `tenant table restore_stage: ...` among them
- `pnpm test:contract packages/db/test/contract` passes
- `node tools/checks/frozen.mjs` exits 0: each changed frozen file has its record line naming
  `autobuild/reports/TRST1S01.review.md`
- the report lists every changed frozen file by its full path, and the `Fable owed:` line below

## Review (independent) and the Fable line

This step changes tenant isolation and frozen contract clauses (`docs/REQUIREMENTS.md`
section 12). Its review runs on opus at high by an agent that did not see the work (Fable is
not used, owner 9 December 2026). The reviewer checks the design 5 reviewer list for these
functions (no statement can touch another tenant, the never-rewound tables cannot be emptied,
the tenant is set and put back) and lists each changed frozen file by its full path in
`autobuild/reports/TRST1S01.review.md`. After the review the orchestrator adds to
`autobuild/FABLE_OWED.md` the line
`| TRST1 | TRST1S01 | second look at the independent isolation review of the owner functions restore_stage_put, restore_stage_clear, restore_swap and the tenancy §1.4, §1.7, §2.5 change (done on Opus at high) | git log --oneline --grep '^TRST1S01' |`.
The builder copies that line into its report under `Fable owed:`.

## Out of scope

- `TENANT_TABLES` (TRST1S02), snapshot reads (TRST1S03), the engine.
