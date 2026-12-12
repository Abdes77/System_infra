STATUS: DONE

# TRST1S03 · Snapshot reads, the fake source and RestoreSource

## Done when

- `pnpm verify` exits 0; total time: **717 s** (`verify: ok`, `Test Files 665 passed | 14 skipped (679)`,
  `Tests 25311 passed | 23 skipped`, `EXIT 0 TIME 717s`). The first run failed only in
  `packages/db/test/write-path/exports.test.ts` (the review list of the entry's exports, see Deviations); fixed, then the full run passed.
- `pnpm test packages/db/test/snapshot packages/server-admin/test/restore/source.test.ts`:
  `Test Files 3 passed (3)`, `Tests 25 passed (25)`, wall time about 10 s. Times per file (vitest JSON reporter):
  `snapshot-fake.test.ts` 0.72 s, `snapshot.test.ts` 1.2 s, `restore/source.test.ts` 4.6 s (pg_dump of the 220 MB
  `erp_test` included), each well under 60 s.
- `pnpm test:split packages/db/test/snapshot packages/server-admin/test/restore/source.test.ts`:
  `Test Files 3 passed (3)`, `Tests 25 passed (25)`; per file 0.61 s, 1.3 s, 3.7 s.
- `pnpm check:db-access`: `db-access ok: 1620 files outside packages/db`. `@erp/db` itself exports nothing of
  `snapshot-fake.ts`: `grep -c snapshot-fake packages/db/src/index.ts` → `0`, and
  `packages/db/test/snapshot-fake.test.ts` ("exports nothing of snapshot-fake from @erp/db") asserts it.
- No database `erp_rstcap_...` or `erp_rstrun_...` left after the tests:
  `psql -Atc "select count(*) from pg_database where datname like 'erp\_rst%'"` → `0` (after the targeted runs, the
  split run and the full verify).
- Fable owed line: below.

## What was built

- `packages/db/src/snapshot.ts` (exported from `@erp/db`): `SnapshotOverride`, `snapshotTenantDb`,
  `snapshotPlatformDb`, `closeSnapshot`, `registerSnapshotHostSuffix`, `SnapshotError`. Pools of at most 2 connections per
  override (keyed by override, then composed URL), sessions start with `default_transaction_read_only` and
  `application_name=erp_snapshot`; each read is `begin read only` with `app.tenant_id`, statement and idle timeouts set
  first. Host rule checked before any lookup or connection (synchronously when the handle is made, exactly at read).
  Errors are scrubbed of `postgres://...` and the password.
- `packages/db/src/snapshot-fake.ts` (subpath `@erp/db/snapshot-fake` only): config checks (production, local host,
  one server), db tags, captures/run copies with JSON `comment on database` (kind, caller tag, source, time, ready,
  from, run), `listFakeCaptures`, `listFakeRunCopies`, `listFakeLeftovers`, `createFakeCapture`,
  `finishFakeCapture`, `copyFakeCapture`, `openFakeSnapshot`, `dropFakeDatabases`, `fakeServerPgEnv`,
  `fakeSnapshotDatabases`, `FakeSnapshotError`. Superuser connection by options, never a URL. Every name checked by a
  regular expression before any connection, then quoted.
- `packages/db/src/local-superuser.ts`: `LOCAL_SUPERUSER`, re-exported by `testing.ts`.
- `packages/db/src/tenant-db.ts`: `databaseIdOf` exported inside the package (not from the entry) for `snapshot.ts`.
- `tools/tenant-restore/capture.ts`: `captureFakeSnapshot({ tag, env?, takenAt? })`, `pg_dump -Fc | pg_restore
  --single-transaction` as the local superuser, connection in PG* variables only; drops what it made on failure.
- `packages/server-admin/src/restore/source.ts` (`RestoreSource`, `RestoreSourceRef`, `RestoreSourceError`,
  `restoreSource(env)`, `PLATFORM_DATABASE`) and `fake.ts` (`fakeSource({ tag, env? })`).
- `.env.example`: `RESTORE_SOURCE=none` with its comment.
- Tests: `packages/db/test/snapshot.test.ts`, `packages/db/test/snapshot-fake.test.ts`,
  `packages/server-admin/test/restore/source.test.ts`, each with its own tag, at most one capture, `afterAll` cleanup
  with explicit hook timeouts.

Existing code first (rule 14): copying a PostgreSQL database is generic; reused the installed `postgres` driver, the
pg_dump/pg_restore-as-superuser pattern of `tools/rehearse/restore.mjs` and `tools/backup/restore.mjs`, the
environment rule of `pgChildEnv` (`tools/backup/pg.mjs`) and the scratch-database pattern of
`packages/server-admin/test/staff-roles/scratch.ts`. No npm search needed beyond the installed packages; no dependency
added, nothing copied (no `THIRD_PARTY.md` row).

## Deviations

- `packages/db/test/write-path/exports.test.ts` (not frozen, the review list of `@erp/db`'s exports that TRST1S01 and
  S02 also extended): added the four new entry functions with a comment each, the `./snapshot-fake` subpath, and
  `snapshot.ts`/`snapshot-fake.ts` to the files that open connections; added the assertion that `snapshot-fake` exports
  no pool or writable transaction. Nothing loosened: the "read write" scan stays `['tenant-db.ts']` (a comment in
  `snapshot.ts` was reworded so it does not contain that phrase).
- `capture.ts` takes PG* variables from `fakeServerPgEnv` of `@erp/db/snapshot-fake` instead of passing a URL to
  `pgChildEnv`, so no URL is composed outside `packages/db`; the child environment drops every stray PG* variable as
  `pgChildEnv` does (docs/DECISIONS.md).
- Overrides and `ref.databases` are keyed by database id plus `platform` for the platform database; `open` always
  includes the platform. `window()` is the earliest moment at which every configured database has a capture (equals
  the oldest capture when captures are taken together). `reopen` recreates a missing run copy from the same capture.
  An unknown `RESTORE_SOURCE` gives a source refusing every call. Captures are marked finished only after
  `pg_restore`, so a half-filled one is never opened. All recorded in docs/DECISIONS.md.
- Snapshot reads set `statement_timeout` 30 s and `idle_in_transaction_session_timeout` 60 s per transaction instead of
  `getTenantDb`'s process deadline (docs/DECISIONS.md).
- Capture names do not hold the caller tag (the brief's name format), so two tags capturing at the same millisecond
  would clash on the name; the tests use distinct `takenAt` values, and a clash fails loudly (`already exists`), never
  mixes.

## Skipped

- None. No live check: the fake source is local; Neon is TRST1S04.

UI deferred: none (no screen in this step).

Fable owed:
| TRST1 | TRST1S03 | second look at the independent review of the snapshot reads (admin credential, host rule) and the fake source's superuser copies (done on Opus at high) | git log --oneline --grep '^TRST1S03' |
