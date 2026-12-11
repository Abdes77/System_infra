# TRST1S02 · Table manifest and coverage tests (TENANT_TABLES, RESTORE_OUTSIDE)

## Outcome

Every table that holds a tenant's rows has a restore kind, and a test fails the day a table
without one appears, so no later track can add a table the restore silently ignores (KR3).

- `packages/db/src/tenant-tables.ts`, exported from `packages/db/src/index.ts`:
  `type RestoreKind = 'restore' | 'keep' | 'counter' | 'guard' | 'transient'`;
  `interface TenantTableInfo { restore: RestoreKind; columns?: readonly string[] /* counter: the
  columns merged to the greater value */; pageRows?: number /* stage page size, default 500 */ }`;
  `TENANT_TABLES: Record<string, TenantTableInfo>` with exactly the classification of design 2.4
  (25 `restore`, 13 `keep`, `record_counters` as `counter` with `['next_value']`,
  `restore_stage` as `transient`; `files` with `pageRows: 20`); `TRANSIENT_TABLES` (the names of
  kind `transient`); and a pure function `tenantTableIssues(catalogNames, manifest)` that returns
  one message per catalog table without an entry and per entry without a table (also: a
  `counter` entry without columns, a `pageRows` that is not a positive whole number). Keep each
  entry on one line, for example `files: { restore: 'restore', pageRows: 20 },`.
- `packages/server-admin/src/restore/outside.ts`: `RESTORE_OUTSIDE: Record<string, { treatment:
  'keep' | 'auth_restore' | 'sessions_end' | 'pointers'; reason: string }>` keyed
  `<schema>.<table>`: every table outside schema `tenant` of the platform database (`platform`,
  `auth`, `staff`) and of every tenant database (`jobs`, `meta`, the queue's schema `pgboss`)
  with a column `tenant_id`, `organization_id` or `reference_id`, plus `platform.tenants` and
  `auth.organization`, each with its treatment and one-line reason from design 2.6 to 2.8
  (`auth.member` and `auth.invitation` `auth_restore`, `auth.session` `sessions_end`, `jobs.due`
  `pointers`, `jobs.failures` and the platform rows `keep`, `platform.tenant_restore_runs` `keep`),
  and a pure function `outsideIssues(found, listed)` like the one above.
- `packages/db/test/tenant-tables.test.ts`: in every tenant database of `tenantDatabases()`
  (so both `test` and `split` targets), reads schema `tenant`, `relkind in ('r','p')`,
  `not relispartition`, and fails with the table's name for a table without an entry and for an
  entry without a table; plus cases on fixtures proving `tenantTableIssues` reports a missing
  and an extra entry.
- `packages/server-admin/test/restore/outside.test.ts`: the platform database and every tenant
  database, every schema except `tenant`, `pg_catalog`, `information_schema`, `pg_toast`,
  `pg_temp_*`, the scratch queue schemas of tests (`SCRATCH_QUEUE_PREFIX` of `@erp/db/testing`)
  and the schema `tenant_selftest` (written in the test with the reason:
  `packages/db/test/isolation-probe.test.ts` commits that schema, with `tenant_id` tables, while
  other files run; it is a test's fixture, not product data): fails for an unlisted table with one of the three columns (and for
  `platform.tenants` unlisted), and for a listed table that does not exist; plus fixture cases
  for `outsideIssues`.

- `exportTenant` (`packages/server-admin/src/procedures/export.ts`): replace the literal
  `'restore_stage'` TRST1S01 put beside `DERIVED_TABLES` by `TRANSIENT_TABLES` of `@erp/db`.

The tests read the catalog: never hard-code the table list in a test. Tracks running at the same
time add tables; whichever merges second adds their entries (`autobuild/CHAIN.md`, "Tenant
tables and the restore manifest").

## Read

- `docs/design/part-38.md` sections 2.4, 2.6, 2.7, 2.8
- `packages/db/src/testing.ts` (`tenantDatabases`, `withConn`, `SCRATCH_QUEUE_PREFIX`)
- `packages/db/src/index.ts`
- `packages/server/test/isolation/tables.test.ts` lines 1-40 (how a catalog-driven test is laid out)

## Owns

- `packages/db/src/tenant-tables.ts`, `packages/db/src/index.ts` (exports)
- `packages/server-admin/src/restore/outside.ts`, `packages/server-admin/src/procedures/export.ts`
  (the literal only)
- `packages/db/test/tenant-tables.test.ts`, `packages/server-admin/test/restore/outside.test.ts`

## Do not change

- `packages/db/test/restore/**`: the owner-function tests of TRST1S01.
- Frozen contract files and every migration.

## Interfaces

- Consumes: the tables of TRST1S01 (`restore_stage`, `platform.tenant_restore_runs`).
- Provides: `TENANT_TABLES`, `RestoreKind`, `TRANSIENT_TABLES` (`@erp/db`) and `RESTORE_OUTSIDE`
  (design section 10). The engine (TRST1S05a to TRST1S06) stages the `restore`, `guard` and
  `counter` tables with them; `exportTenant` skips `TRANSIENT_TABLES` (this step).

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/db/test/tenant-tables.test.ts packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/export-delete` passes
- `pnpm test:split packages/db/test/tenant-tables.test.ts packages/server-admin/test/restore/outside.test.ts` passes
- the entries match design 2.4 exactly (the gate checks all 13 `keep`, all 25 `restore`,
  `record_counters` `counter` with `next_value`, `restore_stage` `transient`, `files` `pageRows`
  20 by importing the file); each `RESTORE_OUTSIDE` entry has a reason

## Out of scope

- Using the manifest (the engine), documents (TRST1S13).
