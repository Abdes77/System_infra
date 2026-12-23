# TS6DS04 review

One problem fixed, one smaller one left as it is and described below.

Verify: exit 0
Verify time: 1797 s

One full run on the final code: `Test Files 1502 passed | 26 skipped (1528)`, `Tests 57668 passed | 48 skipped (57716)`.
`bulk.test.ts` has 42 cases and took 16.6 s. Typecheck, lint and check passed inside this run.

## Fixed

- **Serious (speed): one unique conflict in a full batch could take minutes.** `removeHoldersSql` in
  `packages/db/src/copy/bulk.ts` joined the tenant's rows on the target with the batch. The planner could run this as a
  comparison of every pair of rows. Measured with 5,000 rows on each side: one `delete` on
  `tenant.integration_connections` was still running after 2.5 minutes, when I stopped it. It depends on the table's
  statistics: in a later run of the old code the same table was fast and `tenant.schedule_holds` was slow. TS6DS05 and
  TS6DS06 use `writeRows` too, so this could also have happened inside the read-only window (target 300 s).
  - Now each written row looks up its holder in the unique index itself. Two things were in the way. Under row-level
    security a condition with a cast in it does not reach the index, so the values are cast first. And an index cannot
    find `is not distinct from`, so an index with `nulls not distinct` gets one lookup per choice of null parts.
  - Measured after the fix, whole `copyTable` of 5,000 rows, with 5,000 or 20,000 rows on the target: 0.3 s for
    `schedule_holds`, 0.2 s for `integration_connections`. `EXPLAIN` shows every key part as an index condition.
  - Which rows are removed is unchanged; the existing cases for every kind of index pass as they were.
  - New test: `a full batch of … finds its holders by the index`, for both tables, half of the `schedule_holds` rows with
    a null `created_by`. With the old code the `schedule_holds` case ran into its 5 s limit; the
    `integration_connections` case passed in that run. `addMany` in the test file got an optional parameter for it.

## Left as it is

- **Minor: a batch can be larger than 16 MB when small rows are followed by many big ones.** The number of rows of the
  next fetch comes from the average size so far, so up to about 3,600 rows can come in one fetch. Tables with a known
  size limit per row and a `batchRows` are safe. It matters only for a tenant with thousands of rows near 1 MB in a row
  after small ones (`records_v2`, `script_invocations`). A lower limit per fetch costs more round trips for every table.
  If TS6DS07a sees high memory use, a `batchRows` in the policy of that table is the remedy. I did not reproduce it.
- An index on an expression is still looked up through the tenant's rows only, because a function such as `lower` does
  not reach the index under row-level security. The catalog has no such index among the copied tables.

## Checked, no change needed

- Keyset read: order, position, `tenant_id` outside the comparison, one moment per batch through the cursor.
- Restart before and after the save, the counts, the end of a table, `signal` in a pause and between batches.
- Exact values: text casts and session settings, JSON null, column order, generated columns, target types.
- Tenant isolation: every statement runs in `readTenant` or `writeTenant`; the removal is held to the tenant by row-level
  security. No value goes into SQL text; names are quoted.
- The migrations have no exclusion constraint and no deferrable unique constraint on a tenant table, so `23505` is the
  only conflict to handle.
- The throttle: other roles counted, the pause holds no transaction, the rate over all tables.
- The tests against each "Done when" item: none is empty or weakened. No file of the "not touched" list changed, no
  frozen contract file changed, no file was copied from elsewhere.

After the run no `vitest` process and no scratch database of this step is left.
