STATUS: DONE

# TSEC1S01 · Test helper withTempObjects

New export `withTempObjects` and `TempConn` in `packages/db/src/testing.ts` (signature exactly as
the brief declares), and its test `packages/db/test/security/with-temp-objects.test.ts` (every case
with a 30 s timeout).

## Done when

- `pg_ctlcluster 16 main start` ("Cluster is already running."), then `pnpm verify`:
  `Test Files 355 passed | 7 skipped (362)`, `Tests 10445 passed | 13 skipped`, `verify: ok`, exit 0.
- `pnpm test packages/db/test/security/with-temp-objects.test.ts`: `Tests 20 passed (20)`,
  `Duration 1.94s`. `pnpm test:split packages/db/test/security/with-temp-objects.test.ts`:
  `Tests 30 passed (30)`, `Duration 2.90s` (the per-role and the two-session cases run for every
  `tenantDatabases()` target, `main` and `b`).
- As `local_superuser` on `erp_test`, the `aclexplode` count query answers `0` (also `0` on
  `erp_test_platform`, `erp_test_tenant`, `erp_test_tenant_b`).
- `git status --short`: `M packages/db/src/testing.ts`, `?? packages/db/test/security/with-temp-objects.test.ts`,
  plus this report. (`M autobuild/state.json` was already modified before the step started; it is
  the orchestrator's file, not touched by me.)

Test cases cover: `current_user`/`session_user` are `erp_<role>` and not superuser for
client/admin/dispatch on each tenant database and client/admin on platform; temporary table, type
and function created and used; client refused on `platform.tenants` with `42501`; `attempt`
returns `{ ok: false, code: '22012' }` for a division by zero, its insert is undone and the next
statement works; an error thrown by `fn` reaches the caller; afterwards (read as migrator) TEMP
privilege and `datacl` equal their values before, and no temporary object remains; two sessions
started together both finish, one strictly after the other; transaction control is refused and a
hidden `select 1; commit` fails with `23503` without committing the grant; dispatch on platform
is a `TypeError`.

## Deviations

- Two safeguards beyond the brief's sequence, for the reviewer's concerns: (1) between the grant
  and `set local session authorization`, the superuser creates two temporary tables with a
  violated deferred foreign key, so any `commit` that reaches the server fails (`23503`) and rolls
  the grant back; they vanish with the rollback. (2) `query` and `attempt` reject (TypeError)
  statements starting with transaction control, `reset`, `discard` or `set session
  authorization`. The comment states the remaining gap: a `reset session authorization` or
  `rollback` hidden later in a multi-statement text gives superuser rights back for the rest of
  `fn`; tests do not send it.
- `role === 'dispatch'` with `target === 'platform'` throws a TypeError, as `withConn` does.

## Skipped

None.

## Rule 14

No package added: built on the `postgres` package already used, following `withConn`'s pattern.
Nothing copied.
