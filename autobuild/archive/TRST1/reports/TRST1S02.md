STATUS: DONE

# TRST1S02 · Table manifest and coverage tests (TENANT_TABLES, RESTORE_OUTSIDE)

## Done when

- `pnpm verify` exits 0: ran it in the background to its end; output ends
  `Test Files  662 passed | 14 skipped (676)` / `verify: ok`, exit 0.
- `pnpm test packages/db/test/tenant-tables.test.ts packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/export-delete`:
  `Test Files  4 passed (4)`, `Tests  27 passed (27)`.
- `pnpm test:split packages/db/test/tenant-tables.test.ts packages/server-admin/test/restore/outside.test.ts`:
  `Test Files  2 passed (2)`, `Tests  16 passed (16)` (the tenant-table case runs once per
  tenant database, `main` and `b`).
- Entries match design 2.4: `packages/db/src/tenant-tables.ts` has 25 `restore`, 13 `keep`,
  `record_counters: { restore: 'counter', columns: ['next_value'] }`,
  `restore_stage: { restore: 'transient' }`, `files: { restore: 'restore', pageRows: 20 }`, one
  line each; `packages/db/test/tenant-tables.test.ts` asserts these counts and values.
  Every `RESTORE_OUTSIDE` entry has a treatment and a non-empty reason (asserted in
  `outside.test.ts`). The entries are: `auth.member` and `auth.invitation` `auth_restore`,
  `auth.session` `sessions_end`, `jobs.due` `pointers`, and `keep` for `jobs.failures`,
  `auth.organization`, `auth.subscription` and every `platform.*` table that names a tenant
  (`tenants`, `tenant_domains`, `tenant_billing`, `tenant_overrides`, `tenant_restore_runs`,
  `usage_daily`, `signups`, `funnel_events`, `handoffs`, `email_domains`, `email_sends`,
  `email_tenant_state`, `service_credits`).

## What was built

- `packages/db/src/tenant-tables.ts`: `RestoreKind`, `TenantTableInfo`, `TENANT_TABLES`,
  `TRANSIENT_TABLES` (taken from the manifest), `tenantTableIssues(catalogNames, manifest)`.
  These are exported from `packages/db/src/index.ts`.
- `packages/server-admin/src/restore/outside.ts`: `RESTORE_OUTSIDE`, `OutsideTreatment`,
  `OUTSIDE_ALWAYS` (`platform.tenants`, `auth.organization`), `OUTSIDE_TENANT_COLUMNS`,
  `outsideIssues(found, listed)`.
- Tests that read the catalog: `packages/db/test/tenant-tables.test.ts` and
  `packages/server-admin/test/restore/outside.test.ts`. They also have fixture cases for both
  issue functions (a missing entry, an extra entry, `platform.tenants` unlisted, a counter
  without columns, a bad `pageRows`, no reason).
- `exportTenant`: the literal `STAGE_TABLES = ['restore_stage']` is replaced by
  `TRANSIENT_TABLES` of `@erp/db`.

## Deviations

- `outsideIssues(found, listed)` takes `found` as `{ name, namesTenant }[]` instead of a plain
  list of names. It needs every existing table, so it can report a listed table that is missing,
  and it needs to know which of them name a tenant, so it can report an unlisted one. A table
  seen in several databases (for example `jobs.due` in `main` and `b`) counts once.
- `RESTORE_OUTSIDE` carries `// biome-ignore format` so that each entry stays on one line. The
  reasons are longer than 100 characters, and this keeps merges from parallel tracks simple.
- `packages/db/test/write-path/exports.test.ts`: added `tenantTableIssues` to
  `ENTRY_FUNCTIONS`, with a comment explaining why. That test lists every function the entry
  point exports and asks for each new one to be reviewed there. This one is a pure comparison
  and reaches no database. The test is not frozen and nothing was loosened; the list just has
  one more name.
- The outside test also skips the `pg_toast_temp_*` schemas, which are system schemas like
  `pg_temp_*`.

## Skipped

- None.

## Existing code (rule 14)

- No search was made. This is platform-specific code (the tenant table manifest), which rule 14
  says not to search for.

## UI deferred

- None. No screen belongs to this step.
