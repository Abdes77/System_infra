STATUS: DONE

# TS6BS01: the login roles of a tenant database, made by SQL

Built: `packages/db/src/hosts/roles.ts` (`DATABASE_ROLES`, `newRolePassword`, `DatabaseRolesError`,
`ensureDatabaseRoles`), `assertSafeDbRoleAt` in `packages/db/src/role-safety.ts`, their tests, the line
`'hosts/roles.ts'` in `packages/db/test/write-path/exports.test.ts`, and six lines at the end of `docs/DECISIONS.md`.

## Done when

- `pnpm verify`, one full run to its end, in the background, `NEON_API_KEY` unset (log `.tmp/ts6bs01-verify.log`):
  `Test Files 1498 passed | 26 skipped (1524)`, `Tests 57588 passed | 48 skipped (57636)`, `verify: ok in 1573.9 s`.
  That is 26 minutes, over the 12 to 23 the brief expects. The slow test file is not part of it. The skipped files were not looked into; none is a file of this step.

Verify: exit 0 in 1574 s

- `node autobuild/steps/ts6b-checks.mjs early`:
  `ts6b early: ok, 28 changed file(s), none of them a file of track TS6A` (run again after the verify, ok)
- `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/hosts/roles.test.ts:5 packages/db/test/hosts/roles.slow.test.ts:10 packages/db/test/role-safety/assert-safe-db-role.test.ts`:
  `ts6b tests: ok, 44 test(s) of 3 file(s) passed, none skipped`. Afterwards no role or database `ts6b_*` was left.
- `docs/DECISIONS.md` has the `- TS6BS01:` lines for the plain-text password, `erp_backup` in the list and optional, nothing
  repaired on an existing role, one server per database (`server_in_use`), the direct host for `erp_dispatch`,
  and one more for `assertSafeDbRoleAt`.

## For the later steps

- `password` is called once per role, before the transaction, also for roles that end up in `skipped`. Store a
  credential only for the names in `created` and `passwordSet`.
- A role or database name that is no plain identifier throws the plain error of `quoteIdent`, not a `DatabaseRolesError`.
- A run that sets passwords and stops after its commit can be run again for the same database: `server_in_use` looks only at other databases.

Deviations:
- `erp_dispatch` is `direct`, as the brief says, against design 2.10 stage 4.
- The look of rule 0 (`server_in_use`) is repeated before the commit. Without it, a run for another database that ends
  between this run's first look and its first change would lose its logins; a test plays this case.
- Rule 3 also covers an optional role that exists but whose password the owner role may not set (42501): `skipped`,
  `not_permitted`, and not a failed call.
- `assertSafeDbRoleAt` refuses an empty list, and replaces an error other than `UnsafeDbRoleError` by a fixed sentence: Node's error
  for a malformed URL holds the URL with its password.
- An existing `erp_backup` that is not in `pg_read_all_data` passes (the brief names only extra memberships, and nothing is repaired).

Not covered by the code: a server that logs statements (`log_statement = ddl`, or the default logging of failed statements)
writes the plain-text password of `create role` or `alter role` to its own log; a non-superuser owner cannot switch that off.

Rule 14: platform-specific, no search. Rule 16: no screen left out.

Skipped: none. No live check belongs to this step; nothing was created at a real host.
