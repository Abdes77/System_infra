# TRST1S03 · Snapshot reads, the fake source and RestoreSource

## Outcome

The engine can open a copy of the databases as they were at a past moment and read one tenant
from it, read only, with no URL ever leaving `packages/db`. In the build the copy is a local
database (the fake source); in production it will be a Neon branch (TRST1S04).

- `packages/db/src/snapshot.ts`, exported from `@erp/db` (design 4.3): `type SnapshotOverride =
  { host?: string; database?: string }`; `snapshotTenantDb(tenantId, override): TenantDb` (the
  `TenantDb` of `contract.ts`: `read(fn)` in a read-only transaction with `app.tenant_id` set,
  as `getTenantDb` does; role `erp_admin`; the admin URL of the tenant's database id with the
  override applied; its own pool of at most 2 connections per override);
  `snapshotPlatformDb(override): SqlRunner` (read only, the admin platform URL with the
  override); `closeSnapshot(override)` ends those pools. Errors and return values never hold a
  URL, a host with credentials or a password.
- `packages/db/src/snapshot-fake.ts` (design 2.3, `fake`): `listFakeCaptures()`,
  `openFakeSnapshot(...)`, `dropFakeSnapshot(...)`, `dropFakeDatabases(olderThan)`: `create
  database erp_rstrun_<12 hex>_<tag> template erp_rstcap_<epoch ms>_<tag>`, `drop database ...
  with (force)`, names from `pg_database`, as the local superuser. Tags: `p` for the platform
  database, `t_<id>` per tenant database id (`t_main`, `t_b`); when two ids name the same
  database (the `test` target) one copy serves both. Use the last 12 hex digits of the run id
  (the first 12 of a `newId()` are its timestamp and would collide). Every name is checked by a
  regular expression and quoted before it reaches SQL. Refused (`source_unavailable`) when
  `APP_ENV` is `production` or a configured URL's host is not `localhost`, `127.0.0.1` or `::1`.
  The superuser's name and password are those of `LOCAL_SUPERUSER` in `testing.ts`; move the
  constant into a small `packages/db/src` module that `testing.ts` re-exports (nothing outside
  tests may import `testing.ts`).
- A capture records the name of the database it copied (`comment on database`), and `open`
  considers only captures of the databases the configured admin URLs name, so tests running in
  parallel on other databases never pick each other's captures.
- `tools/tenant-restore/capture.ts`: `captureFakeSnapshot({ env?, takenAt? })` copies each
  database of the configured environment with `pg_dump -Fc` and `pg_restore` as the local
  superuser into `erp_rstcap_<takenAt ms>_<tag>` (default `takenAt` = the time before
  `pg_dump` starts; tests pass an earlier one), connection only in `PG*` variables
  (`pgChildEnv` of `tools/backup/pg.mjs`), and returns the names. It is in `tools/` because
  `egress-only` refuses a process module in `packages/*/src`.
- `packages/server-admin/src/restore/source.ts` (design 2.3): `interface RestoreSource { kind;
  window(): Promise<Date | null>; open({ runId, at, databaseIds }): Promise<{ ref; overrides:
  Record<string, SnapshotOverride> }>; reopen(ref); close(ref); sweep(olderThan): Promise<number> }`,
  `ref` holding host ids and database names only; `RestoreSourceError` with code
  `source_unavailable` (and `source_failed`); `restoreSource(env = process.env)` choosing by
  `RESTORE_SOURCE` (`none` by default; `neon` stays `source_unavailable` until TRST1S04
  registers it). `none`: every call refuses `source_unavailable`. `fake.ts`: `window()` the
  oldest capture of these databases; `open` takes per database the latest capture taken at or
  before `at` (none: `source_unavailable`) and makes the run's copy; `close` drops it; `sweep`
  drops run copies and captures older than `olderThan`.
- `.env.example`: `RESTORE_SOURCE=none` with a comment (`none`, `fake`, `neon`).

Tests (each file drops every database it made in `afterAll`, with explicit hook timeouts; keep
to one capture per file, `pg_dump` of the shared test database takes time):
- `packages/db/test/snapshot.test.ts`: tenants A and B with rows in several tenant tables, a
  capture, a run copy: `snapshotTenantDb(A)` reads no row of B in any of them; a write through
  it fails; three parallel reads still answer and the copy never sees more than 2 connections of
  that pool (`pg_stat_activity`); an error message holds no `postgres://` and no password;
  `closeSnapshot` lets the copy be dropped.
- `packages/db/test/snapshot-fake.test.ts`: refused with `APP_ENV=production` and with a URL
  not on localhost; a bad name is refused before SQL.
- `packages/server-admin/test/restore/source.test.ts`: two captures (`takenAt` t1 < t2): `open`
  at a time between them copies the first, at or after t2 the second, before t1 refuses; `close`
  drops; `sweep` removes old ones; `none` refuses; `RESTORE_SOURCE` selects.

## Existing code first (builder rule 14)

Copying a PostgreSQL database is generic: reuse `tools/backup/pg.mjs` and the pattern of
`tools/rehearse/restore.mjs` (`pg_dump`/`pg_restore` as the superuser) and
`packages/server-admin/test/staff-roles/scratch.ts` (databases made as the superuser). Add no
dependency unless an installed or npm package fits better under rule 14; write in the report
what was searched and used.

## Read

- `docs/design/part-38.md` sections 2.3, 4.3, 10
- `packages/db/src/tenant-db.ts` (pools, `tenantDbFor`, the read transaction), `packages/db/src/env.ts`,
  `packages/db/src/contract.ts` lines 1-40 (`SqlRunner`, `TenantDb`)
- `packages/db/src/testing.ts` lines 160-195 (`LOCAL_SUPERUSER`, `unsafeDbEnv`)
- `tools/backup/pg.mjs`, `tools/rehearse/restore.mjs` lines 1-80, `tools/db/lib.mjs`

## Owns

- `packages/db/src/snapshot.ts`, `packages/db/src/snapshot-fake.ts`, a small module for the local
  superuser constant, `packages/db/src/index.ts` (exports), `packages/db/src/testing.ts` (re-export only)
- `tools/tenant-restore/capture.ts`
- `packages/server-admin/src/restore/source.ts`, `packages/server-admin/src/restore/fake.ts`
- `packages/db/test/snapshot.test.ts`, `packages/db/test/snapshot-fake.test.ts`,
  `packages/server-admin/test/restore/source.test.ts`, `.env.example` (one line)

## Do not change

- `packages/db/test/restore/**`, `packages/db/test/tenant-tables.test.ts`,
  `packages/server-admin/test/restore/outside.test.ts`: the specifications of TRST1S01 and TRST1S02.

## Interfaces

- Provides: `snapshotTenantDb`, `snapshotPlatformDb`, `closeSnapshot`, `RestoreSource`,
  `restoreSource()`, `captureFakeSnapshot` (design 2.3, 4.3, 10). TRST1S04 adds `neon`; the
  engine (TRST1S05) opens, reopens and closes snapshots through `RestoreSource` only.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/db/test/snapshot packages/server-admin/test/restore/source.test.ts` passes
- `pnpm test:split packages/db/test/snapshot packages/server-admin/test/restore/source.test.ts` passes
- `pnpm check:db-access` passes (no URL or driver outside `packages/db`)
- after the tests no database named `erp_rstcap_...` or `erp_rstrun_...` is left

## Out of scope

- The Neon adapter (TRST1S04), the engine (TRST1S05), the `capture` sub-command (TRST1S09).
