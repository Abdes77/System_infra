PASS WITH REPAIRS

Reviewed: the uncommitted change to `packages/server/test/auth/signin-social.test.ts` and the last line of `docs/DECISIONS.md`. Only test code and that line are changed. No product code, no migration.

## Is the cause true?

Yes, but the change named the wrong function.
- The sign-in runs `handleOAuthUserInfo` (`oauth2/link-account.mjs`), which calls `createUser` and `createAccount` in one `runWithTransaction`. Nothing in the installed library or our packages calls `createOAuthUser`.
- `createAccount` calls `new Date()` once for `createdAt` and once for `updatedAt`, so the columns can differ by a millisecond.
- Evidence in `erp_test`: a google account left by an earlier run has `updated_at - created_at` = 1 ms, although it is still write 1 of the transaction that made its person. The old assertion would have failed on that row without any rewrite.

## Can the new assertion vary without a rewrite?

Read in the code, and tried on temporary tables in PostgreSQL 16.15 (GitHub also uses `postgres:16`):
- `VACUUM FREEZE`, `VACUUM FULL`, row locks and foreign-key locks: `xmin` and `cmin` stay the same. Plain `VACUUM` run by hand was used; autovacuum itself was not forced.
- `SET` and `SELECT` before the inserts use no write number. Load and other sessions do not enter: `cmin` counts only the row's own transaction, and the addresses are unique to the run.
- `auth."user"` and `auth.account` have only foreign-key triggers. The insert functions contain one insert each and no exception block.
- These would turn the test red without a rewrite, on every run and not now and then: a new trigger that writes before the account insert, a library version that writes something else first in that transaction, or a savepoint around the account insert (another `xmin`). A rolled-back update of the row also changes the `cmin` shown. None exists today.
- Other PostgreSQL versions were not run.

## What the old assertion caught and the new one does not

- A first sign-in that rewrites the person and then the account as the first two writes of one other transaction, and sets another `updated_at`. No code does this: the library calls `updateAccount` outside a transaction and before `updateUser`, and `updateAccountOnSignIn: false` leaves it nothing to write. It does not matter for rule 4: `auth_account_insert` stores null in the token columns, `auth_account_update` accepts only `password` and `updated_at`, and the test still checks every token column.
- An insert that stores two different times. That is the race itself, not a rewrite.

The new form catches more: an update that leaves `updated_at` alone passed before and fails now.

Tried with a temporary line in the test, removed afterwards: an update that changes no value, after the first sign-in and after the third. Each made exactly this test fail, at the assertion meant for it. An update in the same transaction as the inserts was tried on temporary tables only (`cmin` 3 instead of 1).

## A simpler or stronger form

- Comparing `updated_at` after the first and third sign-in (proposed in `autobuild/FINDINGS.md`) is simpler but weaker: it says nothing about the first sign-in and misses updates that keep `updated_at`.
- A time tolerance would still depend on load. A second assertion for the one gap would need a spy inside the library; not worth it, as no code reaches the gap.

## Findings

- SHOULD, repaired: `docs/DECISIONS.md` named `createOAuthUser`, which this path does not call. It now names `createAccount`, called by `handleOAuthUserInfo`, and says that no code reaches the gap.
- SHOULD, repaired: the test read the person's version after the third sign-in, while its comment and the DECISIONS line speak of the first. A later sign-in that changed only the person would have failed this account test. The person is now read right after the first sign-in. The assertions on the account are unchanged.
- SHOULD, not changed (outside this review's files): the entry of 21 December 2026 in `autobuild/FINDINGS.md` also names `createOAuthUser`.
- MUST: none.

## Checks run

- The test file: 16 of 16 passed, once as received and six times in turn after the repair.
- `biome check` on the test file: clean.
- Types: `packages/server/tsconfig.json` covers only `src`, so the repository's type check does not read this test. Checked on its own with the same settings, the file has no error in the changed lines; it has two outside them (the undeclared `server.mjs` import and `userId` at line 494), not touched.
- Nothing temporary is left from the change or this review: the library's `dist` equals the published better-auth 1.7.29, and the four user and account functions are the same in `erp_test`, `erp_dev` and `erp_e2e`.
- Not run: `pnpm verify`, as only this test file was allowed.
