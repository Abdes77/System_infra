# TRST1S05b · Engine: counting phase and the dry-run report

## Outcome

A dry run tells staff exactly what a restore would do, before anything changes: the counting
phase fills the report of design 3.3 and the run changes nothing live except its own run row
and audit entries (Q38.8, Q38.13).

- `packages/server-admin/src/restore/count.ts`, the `counting` phase of the engine's phase table
  (TRST1S05a): per `restore`, `guard` and `counter` table of `TENANT_TABLES`, `{ kind, live,
  snapshot, removed, added, kept, absentAtPoint? }` by merging the sorted primary keys of live and
  snapshot page by page (500 keys, the position in `phase_cursor`, the lease renewed per page);
  `records` per type id (`live`, `snapshot`, `removed`, `added`); `keepLive` counts;
  `outbox` (unprocessed events of the tenant written after `at`, topic not `job.staff.*`:
  `setAside`, `byTopic`, up to 10,000 `ids`); `access.tenantRolesChanged` (user ids whose rows in
  `user_roles`, `user_group_members`, `user_org_units` differ); `objects`: `objectStore()` of
  `@erp/server/adapters` `stat` of every restored, not deleted `file_objects` row of the
  snapshot (`missing`, up to 1,000 `missingIds`), live rows not in the snapshot (`newerKept`,
  `newerIds`), no store configured: `checked: false`, nothing written or removed; `schema`
  (`migrationsSince`, `onlineStepsSince` from `meta.schema_migrations` and `meta.online_steps`
  of both databases). Counts and ids only, never a value of a record.
- The previewed entry and the staff row of TRST1S05a carry the report's totals.

Tests in `packages/server-admin/test/restore/dry-run.test.ts` (helpers of `support.ts`, at most
one capture, changes after it):
- the report's numbers for a prepared tenant: rows removed, added, kept per table; records per
  type; events to set aside; a missing object and a newer file (local object store);
  `tenantRolesChanged`; `schema` empty;
- nothing changed: every row of A and B in every tenant table, and every platform, auth, staff
  and jobs row naming A or B, has the same primary key, `xmin` and `md5(row::text)`, except the
  run row, A's audit entries and their outbox events, and the staff audit rows;
- a stop between counting pages then a resume gives the same report as an uninterrupted run
  (durations aside);
- Q38.16: a run whose source fails with an error text containing
  `postgres://user:secret@host/db` and the run's reason: capture `console` and the logger during
  the run; no captured line, run row, report, audit detail or error holds `postgres://`, the
  password or the reason text.

## Read

- `docs/design/part-38.md` sections 2.9, 2.11, 3.3, 4.2
- `packages/server-admin/src/restore/engine.ts`, `replay.ts`; `packages/server-admin/test/restore/support.ts`
- `packages/db/src/tenant-tables.ts`, `packages/db/src/snapshot.ts`
- `packages/server/src/adapters/object-store.ts` lines 79-112 (`stat`)

## Owns

- `packages/server-admin/src/restore/count.ts`, `report.ts` (if wanted), the wiring in `engine.ts`
- `packages/server-admin/test/restore/dry-run.test.ts`

## Do not change

- The test files of TRST1S01 to TRST1S05a (`guards.test.ts`, `support.ts` included: a new helper
  goes in a new file); frozen files; migrations.

## Interfaces

- Consumes: the engine of TRST1S05a.
- Provides: the report of design 3.3 (TRST1S05a's `access_review_required` reads
  `tenantRolesChanged`; TRST1S06 adds `swap` and `undoAt`, TRST1S07 the rest of `access`).

## Done when

- `pnpm verify` exits 0; the report gives its total time
- `pnpm test packages/server-admin/test/restore/dry-run.test.ts packages/server-admin/test/restore/guards.test.ts`
  passes, `dry-run.test.ts` within 60 seconds with at most one capture
- `pnpm test:split packages/server-admin/test/restore/dry-run.test.ts` passes
- `pnpm check:auth-imports` passes
- after the tests no `erp_rstcap_...` or `erp_rstrun_...` database is left

## Out of scope

- Staging and swap (TRST1S06), the auth part of `access` (TRST1S07).
