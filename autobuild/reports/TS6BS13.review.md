# Review of TS6BS13

One problem found and fixed.

## 1. A creation that broke off could be opened by staff in two steps (serious; fixed)

`databases.update` refuses `preparing` to `active` (`DATABASE_NOT_READY`), because only `pnpm db:create` and `pnpm db:databases` look at the whole database first. But `preparing` to `disabled` is allowed, and `disabled` to `active` asked only for schema status `ok`. `pnpm db:create` writes the version row at stage `migrated`, before it checks the credentials and login roles (`requireSafeRoles`, stage `safe`). So a creation that stopped at that check, for example because a login role was not safe, could be opened with two calls (`disabled`, then `active`), and take tenants with `acceptsNew: true`. The builder's test covered only a broken creation without a version row.

Changed:

- `packages/server-admin/src/procedures/databases.ts`: `state` `active` or `draining`, and `acceptsNew: true`, answer `DATABASE_NOT_READY` for a `disabled` database when the last state change in `platform.staff_audit` took it out of `preparing`. `erp_admin` can only add rows there, so no column or mark was needed. `DATABASE_BEHIND` is still checked first, as the brief says. `pnpm db:databases set` can still open such a database, after its own checks.
- `packages/server-admin/test/databases.test.ts`: one new test (`a creation given up is not opened in two steps, also when its schema is ok`). No existing test was changed.
- `packages/api-contract-admin/src/contract.ts`: the comment of `databases.update` only.
- `docs/DECISIONS.md`: one line `TS6BS13 (review)`.

This goes beyond the brief's wording, which names `DATABASE_NOT_READY` only for `preparing` and `retired` rows; the security review at stop B should see it. A given-up database that the command opened and also disabled again, without staff, is still refused to staff; the command opens it.

## Checked by reading, no change needed

- The row lock, the conditions repeated in the UPDATE, the audit row in the same transaction, and the mapping of the guard's `DATABASE_IN_USE`.
- `retired` rows and the mark `removing`, the race test included.
- Schema status against the reference row, null without a row, ties by `migrated_at`.
- Permissions: both names held by `owner` only, `support` refused. `provider_ref` and the credentials are never selected.
- T12G's rule: no tenant database is opened, and `logged.test.ts` is unchanged.
- The four test files changed outside "Owns" only gained the new names; nothing was loosened.
- Nothing under `apps/`, no copied file, no stub.

Frozen contract files changed: none.

## Commands (after the fix, `NEON_API_KEY` unset)

Verify: exit 0 in 1795 s

- `pnpm verify`: 1813 files and 72677 tests passed; 28 files and 51 tests skipped by the suite, as in the builder's run.
- `node autobuild/steps/ts6b-checks.mjs tests ...` (the eight files of the brief): `ts6b tests: ok, 486 test(s) of 8 file(s) passed, none skipped`.
- `pnpm kpi:k2 --gate`: exit 0, 18996 of 18996 matrix cases pass.
