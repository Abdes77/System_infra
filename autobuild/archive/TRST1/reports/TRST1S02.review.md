# Review of TRST1S02

No changes needed.

What I checked:
- `packages/db/src/tenant-tables.ts`: I compared it with the table in design part 38, section 2.4, entry by entry. It has 25 `restore`, 13 `keep`, `record_counters` as `counter` with `['next_value']`, `restore_stage` as `transient`, `files` with `pageRows: 20`, and no `guard`. Each entry is on one line. `TRANSIENT_TABLES` is derived from the manifest. `tenantTableIssues` reports each of these: a catalog table without an entry, an entry without a table, an unknown kind, a counter without columns, and a `pageRows` that is not a positive whole number.
- `packages/server-admin/src/restore/outside.ts`: the treatments match design sections 2.6 to 2.8. `auth.member` and `auth.invitation` are `auth_restore`, `auth.session` is `sessions_end`, `jobs.due` is `pointers`, and `jobs.failures`, the platform rows, `auth.organization`, `auth.subscription` and `platform.tenant_restore_runs` are `keep`. Every entry has a reason. `outsideIssues` always requires `platform.tenants` and `auth.organization`, and merges what it finds across databases.
- Tests: both catalog tests read the catalog and contain no hard-coded table list. The tenant test filters on schema `tenant`, `relkind in ('r','p')` and `not relispartition`, and covers every tenant database. The outside test covers the platform database and every tenant database. It excludes the system schemas, `pg_temp_*` and `pg_toast_temp_*` (with the LIKE escapes right), `SCRATCH_QUEUE_PREFIX` and `tenant_selftest`, and gives the reason for each. The fixture cases prove both the missing-entry and the extra-entry reports.
- `export.ts`: the literal was replaced by `TRANSIENT_TABLES`; behaviour is unchanged. `tenantTableIssues` was added to the allow-list of entry functions in `packages/db/test/write-path/exports.test.ts`. That file is not frozen, the addition comes with its reason, and the function is pure.
- No frozen contract file and no migration was changed. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
- Commands I ran:
  - `pnpm test packages/db/test/tenant-tables.test.ts packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/export-delete`: 27 tests passed.
  - `pnpm test:split` on the two new test files: 16 tests passed.
  - `pnpm verify`: exit 0, with 662 test files passed and 14 skipped.
