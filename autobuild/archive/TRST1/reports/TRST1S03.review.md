# TRST1S03 review: snapshot reads, the fake source and RestoreSource

Reviewed `git diff 0f2e8a3..57acd0c` against the brief and `docs/design/part-38.md` 2.3, 4.3 and 10.

## Problems found

1. **Medium: `fakeSource` trusted the database names in a `ref`** (`packages/server-admin/src/restore/fake.ts`).
   `reopen(ref)` sent back `ref.databases` without checking them. `close(ref)` only checked `ref.kind` and
   `ref.ids.tag`. If a stored ref had a wrong `databases` entry (say a live database name such as `erp_test`),
   `reopen` would give it back as the "snapshot" override, and the restore would then read the live database in
   place of the past one. A ref naming another run's copy of the same tag would have `close` drop that other run's
   copy.
   Fix: a new `checkedRef(ref)` is used by `open`, `reopen` and `close`. It requires a UUID `runId`, and every
   `capture:<db tag>` id must be a capture name of that db tag. Each `databases` entry must be exactly
   `erp_rstrun_<last 12 hex of runId>_<db tag>` for a db tag the ref holds a capture for, with no `hostId`. Anything
   else is refused with `source_failed` before anything is touched.
   Test: `packages/server-admin/test/restore/source.test.ts`, "refuses a ref of its tag that names a database other
   than its run copy". It covers a live database, another run's copy, a host id, a bad run id and a bad capture id,
   and checks that the run's copies are still there afterwards.
2. **Low: a missing test.** Nothing showed that a snapshot `TenantDb` cannot be used for writing through
   `commitChange`. The code was already correct: the handle is not in `tenant-db.ts`'s `contexts`, so it is
   refused. I added that assertion to "refuses every write" in `packages/db/test/snapshot.test.ts`.

## Noted, not changed (within the brief as written)

- A capture name (`erp_rstcap_<ms>_<db tag>`) does not include the caller tag. The brief fixes that format. If two
  callers capture the same db tag in the same millisecond, `create database` fails. It never mixes their captures:
  the comment's tag still scopes everything. The tests use different `takenAt` values.
- `fakeServerPgEnv` accepts any well-formed capture name whatever its tag. Only `capture.ts` calls it, for captures it
  has just made, and it works on the local server only.
- If `open` fails halfway it can leave run copies behind. `sweep` removes them, which is what the design intends.

## Checked, no problem

- Host rule (`snapshot.ts`):
  - The configured host is compared without case and without IPv6 brackets.
  - A registered suffix must start with `.` and have at least two labels.
  - The override host must be a well-formed name with no port and no trailing dot.
  - It is refused when the handle is made (and again for the tenant's own URL at read time), before any connection.
- Reads are read only in three ways: `begin read only`, sessions with `default_transaction_read_only`, and the
  settings query running first so the transaction cannot be switched to writing. The pool holds at most 2 connections
  per override, `app.tenant_id` is set, and the role is `erp_admin`.
- URLs and passwords: the URL is built only inside `snapshot.ts`, and errors are scrubbed of `postgres://` and the
  password. The superuser connects with options, never a URL. `capture.ts` gets its PG* variables from `@erp/db`.
- `snapshot-fake.ts`:
  - refused in production (`APP_ENV` and `VERCEL_ENV`), off a local host, and across more than one server;
  - every name is checked by a regular expression before it is quoted;
  - each call is limited to its own tag and to configured sources;
  - `dropFakeDatabases` refuses names of another tag.
- `@erp/db` does not export `snapshot-fake`, which is only a subpath export.
- `LOCAL_SUPERUSER` was moved into its own module and `testing.ts` re-exports it.
- `exports.test.ts` was extended, not loosened: the `read write` scan is still `['tenant-db.ts']`.
- No frozen contract file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Commands run after the fixes

- `pnpm test packages/db/test/snapshot packages/server-admin/test/restore/source.test.ts`: 3 files, 26 tests
  passed, 12 s.
- `pnpm test:split` with the same paths: 3 files, 26 tests passed.
- `pnpm check:db-access`: ok.
- `pnpm verify`: `verify: ok`, 665 files and 25312 tests passed, 11 min 52 s, exit 0.
- After the tests, `select count(*) from pg_database where datname like 'erp\_rst%'` returned 0.
