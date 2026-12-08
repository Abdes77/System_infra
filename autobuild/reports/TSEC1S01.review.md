# TSEC1S01 review

Reviewed: `git diff 2ec0ab4..72bec97`. The changes are in `packages/db/src/testing.ts` (adds `TempConn` and
`withTempObjects`) and the new `packages/db/test/security/with-temp-objects.test.ts`. No frozen contract
file changed (`packages/*/test/contract/**`, `docs/contracts/**` untouched). Nothing was copied, so
`THIRD_PARTY.md` needs no row.

## Findings

1. **The comment left out how superuser rights can come back (minor, documentation the brief asks for).**
   The comment named a hidden `reset session authorization` and `rollback`. It did not say three other
   things:
   - After a hidden `commit` fails on the guard, the rest of `fn` runs outside any transaction, as the
     superuser, in autocommit.
   - A hidden `set session authorization` also gives the rights back.
   - `set_config('session_authorization', 'local_superuser', …)` also works. I checked by hand that the
     server allows it, because the connection signed in as a superuser.

   **Changed:** the function's comment now lists these cases. It also records that `discard temp`
   cannot remove the commit guard. I checked this by hand: the server answers "cannot DROP TABLE … it
   has pending trigger events".
2. **The test that a failed `attempt` is undone was weak (minor, test strength).** The existing case
   used one statement. A failing single statement is undone by the database whether or not a savepoint
   exists, so the case did not show the savepoint undoing anything.

   **Changed:** added a multi-statement `attempt` (`insert …; select 1 / 0`) to the `attempt` case. The
   insert succeeds and the division then fails. The case asserts `22012` and that the inserted row is
   gone. The `22012` code also shows the text went through the simple protocol, so both statements ran.

## Checked, no change needed

- **Paths where the grant could be committed or the transaction left open.** Every step after the
  connection is opened, setup included, is inside `try`/`finally`, and the `finally` runs `rollback` and
  then `sql.end`.
  - A refused statement, an error or lock timeout in step 2, or a throw from `fn` all end in `rollback`.
  - A `commit` sent by `fn` is refused when the statement starts with it. A `commit` hidden later in the
    text fails with `23503` because of the deferred guard. The test covers both.
- **The superuser's temporary guard tables do not bypass the `TEMP` check for the role.** I checked by
  hand on `erp_test_tenant`, inside a transaction that was rolled back, with `TEMP` revoked from
  `PUBLIC`:
  - Without the grant, the role is refused (`permission denied for schema pg_temp_N`).
  - With the grant, it creates a temporary table and a temporary type.

  So the helper also works in the state TSEC1S05 will create.
- **Injection.** The role is checked against the three allowed names. The database name goes through
  `quote_ident`.
- **Unsupported combination.** `dispatch` on `platform` is refused, as `withConn` does.
- **Signature.** It matches the brief exactly. `withConn`, `unsafeDbEnv` and the other exports are
  unchanged.
- **Test honesty.** Every case has a 30 s timeout.
  - The role, privilege, `datacl` and temporary-object checks are read as the migrator.
  - The two-session case asserts that one session finished before the other started.
  - The cases run for every `tenantDatabases()` target.

## Commands run

- `pnpm test packages/db/test/security/with-temp-objects.test.ts`: 20 passed in 2.1 s.
  `pnpm test:split packages/db/test/security/with-temp-objects.test.ts`: 30 passed in 2.9 s.
- `pnpm verify`: 355 test files passed, 7 skipped; 10445 tests passed; `verify: ok`, exit 0.
- The `aclexplode` count, run as `local_superuser`, answers `0` on `erp_test`, `erp_test_platform`,
  `erp_test_tenant` and `erp_test_tenant_b`.
- `git status --short` shows only the two owned paths, plus `autobuild/state.json` (the
  orchestrator's file) and the reports.
