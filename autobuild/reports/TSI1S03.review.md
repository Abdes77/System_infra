# TSI1S03 review: Platform tables and functions

Two problems found and fixed. No table, column, grant or signature changed.

## Problems

1. **Medium (correctness, a deleted tenant's data stays).** `automation_totals_put` locks the tenant's row `for key share` so that a deletion waits for it, but `deleteTenant` removed `automation_totals` before the tenant's row. A call in flight was therefore not seen by the `delete` of the totals, the deletion then waited at `platform.tenants`, and the call's row stayed for ever (no foreign key). The step's report named this window and left it open.
   - Changed: `packages/server-admin/src/procedures/delete.ts` removes the totals and the switches after the tenant's row, in the same transaction.
   - Test: "leaves no automation totals that were being written while the tenant was deleted" in `packages/server-admin/test/export-delete/export-delete.test.ts`. With the old order it fails (1 row left).
2. **Low (a text of a tenant could be written in digits; a value that breaks a reader).** `sum` and `squares` of a figure took numbers of any length up to the 4,096 bytes, and `1e-400`, on which a later cast to a double ends in an error.
   - Changed: `packages/db/migrations/platform/4401_automation_api.sql` refuses with `INVALID_TOTALS` more than 17 digits (zeros at both ends not counted) and anything a double cannot hold. Every number JavaScript writes passes.
   - Tests in `packages/db/test/automation-tables.test.ts`: the refused numbers for both members, and a new case that stores the extremes and 20 random numbers and reads the same number back.

`4401` was changed after it had been applied, as the brief allows: `remake-dbs` ran, then `pnpm db:migrate` applied 0 files. Any other local database that has the old file needs `remake-dbs` too.

## Left as it is

- Names of reasons and figures are only checked by form (`^[a-z][a-z_]{0,39}$`), as the contract says. The database does not know the names a definition declares, so a caller with `erp_client` that means to could put a word there. The caller of S06 must pass declared names only; TSI1S11 can attack it there.
- `erp_client` may write totals for any active tenant and any trial id: the functions trust the server's tenant id, like their neighbours (CF-8). TSI3 can check the trial once its table exists.

## Checked

- Columns against part 44 sections 5, 6 and 7 and the specs of TSI2 to TSI6 (searched for the tables and columns, not read whole): nothing missing.
- Grants in the catalog: `erp_admin` may update five columns of a version, never its content; `erp_client` and `erp_dispatch` hold nothing on the five tables.
- With foreign ids `automation_state` tells two booleans of a tenant, `automation_content` nothing of any tenant.
- `automation_state`'s switches are read by index with 20,000 rows in the table.
- Wrappers, Drizzle definitions, isolation inputs, restore entries, threat model row; the added argument type `bigint` loosens no test.

## Commands

- `tsi1-checks.mjs tests` with the brief's five files and `definer-temp-types.test.ts`: `695 tests passed in 6 files`, `tsi1 tests ok`.
- `tsi1-checks.mjs split packages/db/test/automation-tables.test.ts`: `24 tests passed in 1 files`, `tsi1 split ok`.
- `tsi1-checks.mjs static`: typecheck, lint and check exit 0.
- Not run, as the common rules say for reviewers: the full `pnpm verify`, and what is marked (gate). The stamp in `TSI1S03.runs.json` is of the code before this review.

Frozen files changed: none.

For the documents:
- A table that names a tenant without a foreign key, and is written under a `for key share` lock of the tenant's row, is emptied after the tenant's row in `deleteTenant`.
- `automation_totals_put` takes numbers of at most 17 digits, what a double is written with.
