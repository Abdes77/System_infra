# Review of TS9BS01

Two problems found and repaired. No finding on tenant isolation or permissions.

## Repaired

1. **SHOULD: `tenant.totals_sum` was four to five times slower than it needs to be.** Its step `totals_add_1` was a function in
   SQL that calls `totals_add`, so PostgreSQL planned `totals_add` anew for every row. Summing 20,000 values took 4.2 s. If
   TS9BS03 uses the aggregate for its deltas, 2,000,000 members would spend about 7 of the 20 minutes of TS9B-KT4 there.
   `totals_add_1` is now PL/pgSQL with the same single call (`return tenant.totals_add(a, b, 1)`): 0.9 s, same result. This had to
   be done now, because an applied migration cannot be edited and the plan allows no second `32..` file.
   - Changed: `packages/db/migrations/tenant/3200_totals_rollups.sql`, one line in `docs/DECISIONS.md`.
   - The test `no-table-read:` now expects `plpgsql` for this one function; its other assertions are as before.
     No test measures the speed: the times above are from a manual run.
   - The migration's checksum changed. In `erp_dev` and `erp_test` of this machine I dropped the objects of 3200 (all three
     tables were empty) with their migration row, and migrated again. Any other database that already has the first version
     of 3200 needs the same, or `pnpm db:migrate` refuses it.
2. **MINOR: the test `totals-sum:` depended on how full the shared test table is.** With 150,000 rows of another tenant in the table
   the planner chose a plain index scan without workers, and the test would fail. It now also sets
   `min_parallel_index_scan_size` to 0; with that setting the same data gave a parallel plan.

## Judged, not changed

- **The functions in schema `tenant` instead of `tenant_fn` (the builder's question): right.** `docs/contracts/tenancy.md` §1.5 and
  the frozen `client-role.test.ts` refuse `erp_client` anything in `tenant_fn`, and `erp_client` must run them. They read no table, are
  not `security definer`, have a fixed search path, and `public` may not execute them.
  §2.1 says schema `tenant` "holds only tables", with views and foreign tables as what it excludes, and §1.4 and §1.7 do not list
  the four `EXECUTE` rights. Those three clauses should name the functions; the file is protected in this step (TS9BS19).
- **For TS9BS03:** `autobuild/steps/TS9BS03.md` line 40 and `autobuild/SPEC.md` line 37 still say `tenant_fn.`; the name is `tenant.`.
- **For TS9BS03 and TS9BS05:** `totals_key` hashes the text of the values, so the numbers `1` and `1.0` get different keys although
  they are equal as `jsonb`. I found no write path that stores `1.0` (values come from JavaScript, the number column has no
  scale). Code that adds a cast with a scale to a dimension would split a group; `trim_scale` avoids it.
- `docs/HOWTO.md`, "Add a tenant table", still says only `restore_stage` is `transient` (protected here, TS9BS19).

## Checked

- The migration against the brief and design 3.1: columns, checks, keys, indexes, `protect`, grants.
- Restore kinds and every reader of `TRANSIENT_TABLES` and `TENANT_TABLES`; purge and swap of a restore.
- The feature key in every list that has `ai.builder` as off; contract types, output schema and `openapi/v1.json`.
- Nothing copied from elsewhere, so no `THIRD_PARTY.md` row is due. No frozen contract file changed, by the step or by me.

## Commands, run after the changes

- `pnpm db:migrate` (1 applied), again (0), `--target test` (1), `pnpm check:migrations`: ok, 147 files.
- `node autobuild/steps/ts9b-checks.mjs cases s01` and `report TS9BS01`: ok.
- `pnpm test:contract packages/db/test/contract`: exit 0.
- The package, isolation, restore and export-delete tests of the brief, in one run: 175 files, 4,895 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again (`autobuild/steps/TS9B-common.md`, "Reviewers"); the builder's full run was before my changes.
