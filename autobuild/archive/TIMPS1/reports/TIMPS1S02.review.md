No changes needed.

# TIMPS1S02 · review

What was checked, by reading:

- **Columns, keys, defaults, checks, indexes** of migrations 4000 to 4003 against `docs/design/part-40-core.md` section 3,
  column by column for the nine tables, and against how sections 5 and 10 say later tracks write them. No difference found.
- **`autobuild/CORRECTIONS.md`**, all 11 lines: 1 to 6, 10 and 11 touch these tables and are in the migrations as the builder's
  report says; 7, 8 and 9 touch no table.
- **The added checks** (bounds section 3 states without the word "check"): none refuses something sections 5 and 10 or the later
  briefs of this track write. In particular `intake_writes.object_no` and `row_no` take 0, and passes 3 and 4 take a null import and line.
- **Isolation**: each table starts its key with `tenant_id`, calls `tenant_fn.protect`, and has only the default grants.
  The new test proves per table that a row of another tenant is not seen, changed, deleted or inserted.
- **Restore manifest**: five `restore`, four `transient`; the pinned lists and counts were corrected to exact values, not loosened.
  `pageRows` 15 and 4 keep a stage page near 10 MB with a plan of at most 524,288 bytes (`docs/design/part-40.md`).
- **The change outside "Owns"** (`packages/server-admin/test/export-delete/export-delete.test.ts`): needed, and it still asserts that
  each left-out table holds rows. `procedures/export.ts` changed in a comment only.
- **Honest tests**: the catalog is compared whole, refusals by the name of the constraint, and the byte bound with a value
  that is over in bytes but not in characters. The Drizzle definitions agree with the migrations.
- No frozen contract file changed, no file was copied (so no `THIRD_PARTY.md` row), no secret, no stub.

What was run (no code changed, so not the whole `pnpm verify`, as the brief says):

- `pnpm db:migrate`: exit 0, 0 files applied (they were applied before; the first application was not repeated here).
- The four test files of "Done when", with `packages/db/test/tenant/base-tables.test.ts` added: 5 files, 98 tests passed.
- `pnpm test packages/server/test/isolation/tables.test.ts`: 408 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S02`: ok, on the builder's full run.

Notes for later steps, not defects of this one:

- `intake_runs.cursor`, `progress` and `counts` hold names of the customer's tables and columns but have no "personal data possible"
  comment, while `plan_open` and `object_key` have one for the same reason. The design says no value of a row stands there.
- The staff export reads each table whole into memory and includes `intake_runs`, whose `cursor` and `progress` may hold 1 MiB each.
  The sweep of the later step, which empties `progress`, keeps that small; until then nothing writes these tables.
