# Review of TS6BS06: the registry's writes in `@erp/db`, joined to roles and hosts

One problem found and fixed. No frozen contract file was changed, by the step or by this review.

Verify: exit 0 in 1499 s

## Found and changed

1. **Medium (gate of tenant isolation), fixed.** `requireSafeRoles` let a stored `client` credential through that logs in as
   `erp_admin` or `erp_dispatch`, when the database holds tenant data only. `assertSafeDbRoleAt` tells these roles from `erp_client`
   by rights on the schemas `platform` and `staff`, which such a database does not have. The builder's report names the case as
   not tried; I tried it on `erp_multi_b`, and the check passed both. `erp_admin` may run `tenant_fn.purge_tenant` there.
   `set-credential` refuses such a URL already, so only code that calls `setCredential` directly (`create.ts`, TS6BS10) could store one.
   - `packages/db/src/registry-write.ts`: after the role check, the user of the URL must be `erp_<role>`. The sentence is the
     brief's, with a reason of its own: `the client credential of <id> logs in as a role that is not safe (not erp_client)`.
   - `packages/db/test/hosts/registry-write.slow.test.ts`: a new case for both roles, which also shows that the role check alone passes.
   - `docs/DECISIONS.md`: one line, `TS6BS06 review`.
2. **Low (missing test), added.** A `client` credential whose server cannot be reached was not tested. The code was right.

## Checked, nothing to change

- The moved functions against the removed ones, line by line: same statements, order and sentences. `migratorUrl` keeps its old
  sentence when no key is set.
- Errors: every refusal is a fixed sentence without `cause`; a malformed URL comes out of `connect` as a fixed sentence.
- Nothing new is exported from `@erp/db`. The id rule exists once (`DATABASE_ID`). Nothing in `hosts/**` replaced URLs or passwords.
- The flag of target `multi` is set after its migration. I set both databases to `v2` before the full verify; both said `legacy` after it.

## Left as the brief has it

- The gate does not check that the `client` or `admin` URL reaches the same database as the migrator's. By its SQL (read, not run),
  `hosting.enter` refuses such a connection with `DATABASE_MISMATCH` at the first tenant transaction.
- `set-credential` on a database that is already open stores the new URL without a login.

## Commands run

- `pnpm verify`, one full run after the last change to code and tests, `NEON_API_KEY` unset (log `.tmp/ts6bs06-review-verify.log`):
  `Test Files 1524 passed | 26 skipped (1550)`, `Tests 57850 passed | 48 skipped (57898)`, `verify: ok in 1498.6 s`.
  The slow test files are not part of it.
- `node autobuild/steps/ts6b-checks.mjs tests …` (the whole command of the brief, after the change):
  `ts6b tests: ok, 158 test(s) of 14 file(s) passed, none skipped`
- `node autobuild/steps/ts6b-checks.mjs static`: `ok, typecheck, lint and check passed`
- `git grep -n "insert into platform.database_credentials" packages/db/src tools`: `packages/db/src/registry-write.ts` only.
