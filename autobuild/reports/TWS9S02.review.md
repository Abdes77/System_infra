# Review of TWS9S02

No fault found in the migration, the TypeScript or the wiring. Three gaps in the tests, all fixed in `packages/db/test/payment-accounts.test.ts`; no other file changed.

## Found and fixed

1. **Low, a test that claimed more than it proved.** "TENANT_NOT_FOUND for an unknown or closed tenant, whose account keeps its state" only used a closed tenant that never had an account. It now also closes a tenant that has one: `put` with its own or a new account is `TENANT_NOT_FOUND` and changes no row, with the account `ready` and with it `closed`; a late look and a disconnect are still stored; the account is still found.
2. **Low, a missing race.** Nothing covered a look (`ready`) that meets a disconnect (`closed`). Added in both orders, with the second call seen waiting for the first: `closed` stays in both. The function already did this.
3. **Low, a test that could fail because of others.** The whole-milliseconds check counted every `acct_` row of the shared test database, so a row planted with `now()` by a later step would have failed it. It now checks only the 20 rows it made, and that all 20 are there.

## Tried, to move an account to another tenant

By reading the SQL and through the test cases (old and new):

- `put` by another tenant of a live, disconnected or replaced account, or one of a closed tenant: `ACCOUNT_TAKEN`, no row changes.
- Two tenants at once: settled by the primary key of `payment_account_owners`; one wins and the loser keeps no row.
- One tenant, two accounts at once: the lock on the tenant row puts them in line; both get the same answer.
- `set` with another tenant's account, a replaced account or another tenant's id: false, no row changes.

## Also checked

- Locks: both explicit locks are `for no key update`. A call claims one account after locking its own tenant row, so two calls cannot wait for each other in a circle.
- Grants, read from the catalog: `erp_client` has nothing on either table; `erp_admin` has the four table verbs by the default privileges, as for the other platform tables. The functions are granted by name to `erp_client` and `erp_admin`, not to public.
- `search_path` has `pg_temp` last and every type is schema-qualified (the security tests pass). `payment_account_find` answers the tenant id alone.
- Tenant deletion, `RESTORE_OUTSIDE`, the isolation world, its swaps and fingerprints, the CF-8 row and the DECISIONS lines agree with the code. The calls planned in the briefs of TWS9S03 and TWS9S05 fit the interface.
- The builder's deviations are sound: whole milliseconds, a future `asked_at` refused, and the id in `isolation-inputs/types.ts`.
- Nothing copied from elsewhere, so no `THIRD_PARTY.md` row. No frozen contract file changed.

## For TWS9S09

- Deleting a tenant frees its account ids, as the brief asks. After that another tenant could bind such an account, and `payment_account_find` would answer that tenant for a late event of the deleted one. The CF-8 row says that ownership ends with the deletion.
- `erp_admin` can update `payment_account_owners` directly. "Rows are only inserted" holds for the functions, not for that role.

## Commands, after the change

- The step's test command: 13 files, 743 tests passed, exit 0.
- `pnpm test:contract packages/db/test/contract`: 7 files, 1520 tests passed, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Not run: the full `pnpm verify`, as the brief says for the reviewer (TWS9S10 runs it). The builder's full run was before this test change.
