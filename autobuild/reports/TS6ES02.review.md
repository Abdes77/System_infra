# Review of TS6ES02: comparing two databases

No changes needed.

No file was changed by this review, so no second `pnpm verify` was run; the builder's run (exit 0, 1316 s, by its
report) stands. No frozen contract file changed, and only `packages/records/src` and `packages/records/test` did.

## What was run

- `pnpm test packages/records/test/copy-back/compare.test.ts`: 49 passed.
- `RECORDS_TEST_LAYOUT=legacy pnpm test packages/records/test/copy-back`: 115 passed.
- `biome check` on the changed files: clean.
- Five deliberate faults put into `compare.ts` one at a time, to see that the tests notice, each undone afterwards:
  no `tenant_id` condition (1 case failed), milliseconds instead of microseconds (2), the page ending at the larger
  last key (8), no `enable_sort` setting (1), a full side taken as finished (12).
- Afterwards `ps -ef | grep -c "[v]itest"` printed 0, no `erp_ts6e%` database was left, and `compare.ts` was as committed.

## What was checked, by reading

- **The merge.** The page ends at the smaller last id of a full side, rows beyond it are read again by the next page, and
  the cursor always moves forward. Lower-case UUID text sorts as the database orders the UUID.
- **The kinds.** All combinations of absent, deleted and not deleted, and an id that has another type on the other side.
- **Layouts.** Each side takes its table from its own transaction; `copying` reads `tenant.records`, as the store does.
  The move to `split` copies `updated_at` and `version` as they are, so a tenant that moved after the copy was made does
  not show every record as changed.
- **Tenant boundary.** One tenant for both readers (`TypeError`), `tenant_id` as a parameter beside the row policy; the
  table name comes from `tableOf`, which checks it, and the cursor's table name never reaches SQL.
- **Values.** Five columns are selected, none of them a value of a record.
- **`enable_sort`** is set for the transaction only, so it does not stay on the pooled connection; `readSettings` in
  `get.ts` does the same.
- **The report.** Limits, `truncated`, whole counts, and no argument changed (lists are copied before the first push).
- **The kit.** Live tenants are purged and the scratch database is dropped after the file.

## Noted, not a fault today

- The comment on `JSON_TABLE` says no `table` type can have the table `records`. The schema check allows that name; what
  rules it out is that `tenant.records` has no `extra` column, which every `table` type needs. If a type ever named it,
  the walk would not end, because two tables would share one cursor name.
- The walk compares `version` and `updated_at` only, as the brief says: a row changed without touching either is not seen.
