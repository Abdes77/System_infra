# Review of TS6BS01: the login roles of a tenant database, made by SQL

One problem found, in the tests; the code of the step is unchanged.

Verify: exit 0 in 1702 s

(`pnpm verify`, one full run after the change, `NEON_API_KEY` unset, log `.tmp/ts6bs01-review-verify.log`:
1498 test files and 57588 tests passed, 26 files and 48 tests skipped. The slow test file is not part of it.)

## Found and changed

1. **Low, missing test.** Rule 3 leaves an optional role out for SQLSTATE 42501 only. With that condition removed
   from `roles.ts` (every error of the optional role swallowed and reported as `not_permitted`) all tests still passed.
   Added to the case "a run that fails leaves no role" in `packages/db/test/hosts/roles.slow.test.ts`: an optional role
   with a group that does not exist is `failed` with 42704, and no role is left. It fails with the condition removed.

## Checked, no change needed

- The code against rules 0 to 4 of the brief, the interfaces, the flags of `DATABASE_ROLES`, `assertSafeDbRoleAt`, the
  line in `exports.test.ts`, and the five required lines in `docs/DECISIONS.md`.
- Errors: the driver's error is replaced by a fixed sentence without `cause`; names pass `quoteIdent`, passwords the rule.
- Other parts of `roles.ts` broken on purpose, one at a time, then restored. The tests fail without the revoke, the second
  `server_in_use` look, the `replication` check, the membership check, or the replaced driver error. They pass without the
  first `server_in_use` look: the second one refuses the same run and rolls it back, so the result is the same.
- Two runs at once for two new databases on one server (scratch names): one succeeds, the other is `failed` (23505) and
  its database keeps its owner.
- `node autobuild/steps/ts6b-checks.mjs early`: ok. `... tests` with the three files of the brief: ok, 44 tests passed, none
  skipped. Both ran after the change and before the full verify.

## Notes for later steps (no change made)

- On a server where `createrole_self_grant` contains `set` (PostgreSQL's default is empty), the owner role can still
  `SET ROLE` to the roles it made: that grant is the server's, not the one of rule 4, and the brief asks only for the
  latter to be revoked. The setting at Neon or RDS was not looked at.
- The class `DatabaseRolesError` uses parameter properties, so a command that imports `roles.ts` must run with `tsx`, as
  the other commands that load this package do; plain `node` type stripping refuses the file.

Frozen contract files changed by the step: none. Copied files: none, so no `THIRD_PARTY.md` row is due.
