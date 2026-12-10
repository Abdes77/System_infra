# TRST1S03 · Snapshot reads, the fake source and RestoreSource

## Outcome

The engine can open a copy of the databases as they were at a past moment and read one tenant
from it, read only, with no URL ever leaving `packages/db`. In the build the copy is a local
database (the fake source); in production it will be a Neon branch (TRST1S04).

- `packages/db/src/snapshot.ts`, exported from `@erp/db` (design 4.3): `type SnapshotOverride =
  { host?: string; database?: string }`; `snapshotTenantDb(tenantId, override): TenantDb` (the
  `TenantDb` of `contract.ts`: `read(fn)` in a read-only transaction with `app.tenant_id` set, as
  `getTenantDb` does; role `erp_admin`; the admin URL of the tenant's database id with the
  override applied; its own pool of at most 2 connections per override);
  `snapshotPlatformDb(override): SqlRunner` (read only, admin platform URL with the override);
  `closeSnapshot(override)` ends those pools. Errors and return values never hold a URL or a
  password.
- Host rule: an override `host` is refused (before any connection) unless it equals the host of
  the configured URL it replaces or ends with a suffix registered by
  `registerSnapshotHostSuffix(suffix)` (a suffix starts with `.` and has at least two labels;
  TRST1S04 registers Neon's). The fake source overrides `database` only.
- `packages/db/src/snapshot-fake.ts`, reachable only through a new subpath export
  `@erp/db/snapshot-fake` (`packages/db/package.json` `exports`), never from `@erp/db` itself
  (design 2.3 `fake`): list, open (`create database erp_rstrun_<12 hex>_<db tag> template
  erp_rstcap_<epoch ms>_<db tag>`), drop (`drop database ... with (force)`), as the local
  superuser. Db tags: `p` for the platform database, `t_<id>` per tenant database id; when two
  ids name the same database (the `test` target) one copy serves both. Use the last 12 hex
  digits of the run id (the first 12 of a `newId()` are its timestamp). Every name is checked by
  a regular expression and quoted before SQL. Refused (`source_unavailable`) when `APP_ENV` is
  `production` or a configured URL's host is not `localhost`, `127.0.0.1` or `::1`. The
  superuser's name and password are those of `LOCAL_SUPERUSER` in `testing.ts`: move the
  constant into a small `packages/db/src` module that `testing.ts` re-exports (nothing outside
  tests imports `testing.ts`).
- Captures of parallel test files never mix: a capture records, as `comment on database`, the
  name of the database it copied and a **caller tag**. `fakeSource({ tag })` limits `window`,
  `open` and `sweep` to captures and copies of its own tag and of the databases the configured
  admin URLs name. Every test passes its own tag (for example the file name); no test sweeps
  without one. `restoreSource()` and the command use the tag `default`.
- `tools/tenant-restore/capture.ts`: `captureFakeSnapshot({ tag, env?, takenAt? })` copies each
  database of the configured environment with `pg_dump -Fc` and `pg_restore` as the local
  superuser into `erp_rstcap_<takenAt ms>_<db tag>` (default `takenAt` = the time before
  `pg_dump` starts; tests pass an earlier one), connection only in `PG*` variables (`pgChildEnv`
  of `tools/backup/pg.mjs`); returns the names. It is in `tools/` because `egress-only` refuses
  a process module in `packages/*/src`.
- `packages/server-admin/src/restore/source.ts` (design 2.3): `interface RestoreSource { kind;
  window(): Promise<Date | null>; open({ runId, at, databaseIds }): Promise<{ ref; overrides:
  Record<string, SnapshotOverride> }>; reopen(ref); close(ref); sweep(olderThan): Promise<number> }`,
  `ref` holding host ids and database names only; `RestoreSourceError` with code
  `source_unavailable` (and `source_failed`); `restoreSource(env = process.env)` choosing by
  `RESTORE_SOURCE` (`none` by default; `neon` stays `source_unavailable` until TRST1S04).
  `none` refuses every call. `fake.ts` (`fakeSource({ tag })`): `window()` the oldest capture;
  `open` takes per database the latest capture taken at or before `at` (none:
  `source_unavailable`) and makes the run's copy; `close` drops it; `sweep` drops its tag's run
  copies and captures older than `olderThan`.
- `.env.example`: `RESTORE_SOURCE=none` with a comment (`none`, `fake`, `neon`).

Tests (each file makes at most one capture, drops every database it made in `afterAll` with
explicit hook timeouts, and runs within 60 seconds; `pg_dump` of the shared test database takes
time):
- `packages/db/test/snapshot.test.ts`: tenants A and B with rows in several tenant tables:
  `snapshotTenantDb(A)` on a copy reads no row of B; a write through it fails; three parallel
  reads answer while the copy never sees more than 2 connections of that pool
  (`pg_stat_activity`); a foreign `host` is refused before any connection; an error message holds
  no `postgres://` and no password; `closeSnapshot` lets the copy be dropped.
- `packages/db/test/snapshot-fake.test.ts`: refused with `APP_ENV=production` and with a URL not
  on localhost; a bad name refused before SQL; another tag's captures invisible.
- `packages/server-admin/test/restore/source.test.ts`: captures with `takenAt` t1 < t2 (one
  `pg_dump`, the second capture a `template` copy of the first with its own name and comment is
  fine): `open` between them copies the first, at or after t2 the second, before t1 refuses;
  `close` drops; `sweep` removes only its tag's old ones; `none` refuses; `RESTORE_SOURCE` selects.

## Existing code first (builder rule 14)

Copying a PostgreSQL database is generic: reuse `tools/backup/pg.mjs`, the pattern of
`tools/rehearse/restore.mjs` (`pg_dump`/`pg_restore` as the superuser) and
`packages/server-admin/test/staff-roles/scratch.ts`. Add no dependency unless an installed or npm
package fits better under rule 14; write in the report what was searched and used.

## Read

- `docs/design/part-38.md` sections 2.3, 4.3, 10
- `packages/db/src/tenant-db.ts` (pools, `tenantDbFor`, the read transaction), `packages/db/src/env.ts`,
  `packages/db/src/contract.ts` lines 1-40 (`SqlRunner`, `TenantDb`), `packages/db/package.json`
- `packages/db/src/testing.ts` lines 160-195 (`LOCAL_SUPERUSER`, `unsafeDbEnv`)
- `tools/backup/pg.mjs`, `tools/rehearse/restore.mjs` lines 1-80, `tools/db/lib.mjs`

## Owns

- `packages/db/src/snapshot.ts`, `snapshot-fake.ts`, a small module for the local superuser
  constant, `packages/db/src/index.ts` (exports), `packages/db/src/testing.ts` (re-export only),
  `packages/db/package.json` (the subpath)
- `tools/tenant-restore/capture.ts`
- `packages/server-admin/src/restore/source.ts`, `packages/server-admin/src/restore/fake.ts`
- `packages/db/test/snapshot.test.ts`, `packages/db/test/snapshot-fake.test.ts`,
  `packages/server-admin/test/restore/source.test.ts`, `.env.example` (one line)

## Do not change

- `packages/db/test/restore/**`, `packages/db/test/tenant-tables.test.ts`,
  `packages/server-admin/test/restore/outside.test.ts`: the specifications of TRST1S01 and TRST1S02.

## Interfaces

- Provides: `snapshotTenantDb`, `snapshotPlatformDb`, `closeSnapshot`,
  `registerSnapshotHostSuffix`, `RestoreSource`, `restoreSource()`, `fakeSource({ tag })`,
  `captureFakeSnapshot` (design 2.3, 4.3, 10). TRST1S04 adds `neon`; the engine opens, reopens and
  closes snapshots through `RestoreSource` only.

## Done when

- `pnpm verify` exits 0; the report gives its total time
- `pnpm test packages/db/test/snapshot packages/server-admin/test/restore/source.test.ts` passes,
  each new file within 60 seconds (the report gives the times)
- `pnpm test:split packages/db/test/snapshot packages/server-admin/test/restore/source.test.ts` passes
- `pnpm check:db-access` passes; `@erp/db` itself exports nothing of `snapshot-fake.ts`
- after the tests no database named `erp_rstcap_...` or `erp_rstrun_...` is left
- the report has the `Fable owed:` line below

## Review (independent) and the Fable line

Reads of every tenant's copy with the admin credential and database copies as the superuser
touch tenant isolation (`docs/REQUIREMENTS.md` section 12). The review runs on opus at high by an
agent that did not see the work (Fable is not used, owner 9 December 2026): the host rule, the
local-only refusal, the tag scoping, no URL leaving `packages/db`. After the review the
orchestrator adds to `autobuild/FABLE_OWED.md` the line
`| TRST1 | TRST1S03 | second look at the independent review of the snapshot reads (admin credential, host rule) and the fake source's superuser copies (done on Opus at high) | git log --oneline --grep '^TRST1S03' |`.
The builder copies that line into its report under `Fable owed:`.

## Out of scope

- The Neon adapter (TRST1S04), the engine (TRST1S05a), the `capture` sub-command (TRST1S09).
