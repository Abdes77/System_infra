# Review of TAB6S02

No changes needed.

## The three questions of the brief

- **Can the client role see anything not meant for every company?** No. `texts_in_use()` takes no argument, names two tables that hold no tenant's data, and answers only the group, the version's id and its words for a group with a version in use. Wordings that are stored but not in use, the origin, the check sum and the times are not answered. Tried as `erp_client`: both tables are refused (no right on schema `platform` either).
- **Can `erp_admin` change a wording a mail was sent with?** No. Tried by hand as `erp_admin` in a transaction that was rolled back: update, merge, delete, truncate with cascade and `alter table … disable trigger` are refused, a grant to `erp_client` gives nothing, and the wording of another group is refused by `texts_in_use_version_fkey`. What stays, as the builder's report says: the owner of the tables, `erp_migrator`, could; no application role is a member of it.
- **Is the change of the frozen test the one word?** Yes, `texts_in_use` in `FUNCTIONS`.

## Frozen contract files changed by the step

Clause: §3, the list of platform functions. Reviewed and accepted: mails are made in the client process, which has no right on the tables.

- `docs/contracts/tenancy.md`: one new row, which says what the function does. sha256 before `3c8c24172691bb183ed5a5e7354d30802d602b6a30e49ead4fb44f301479a45d`, after `7363308a83a3fbec6b3305144d9d81fb2213f05277e0368c264a988bd559481c`.
- `packages/db/test/contract/platform-api.test.ts`: the one word. sha256 before `fe8fca612813b95e62e878f04fd958aa7be618514bdd6c0113d49f8d7924f0a7`, after `43b31648cbb0368f15c53bd7d034eab8cbbd0911fb31ad3a2309d4432b002a92`.

In `tools/contract-frozen.json` only these two hashes changed. Both `CONTRACT` lines are in `docs/DECISIONS.md` and hold the same hashes.

## Checked

- The migration against the brief: columns, the name of every constraint, the revokes, the function (definer, `pg_temp` last, qualified types, stable, order, grants by name), the head comment. The Drizzle definitions and the types of `PlatformApi` agree with it.
- The builder had replaced the function by hand in the local test database to see the tests fail. The function there is the migration's again: read, and the same md5 in `erp_dev`, `erp_test`, `erp_test_platform` and `erp_multi_platform`. Both tables are empty in all four, so the tests left no row.
- The tests were read for assertions that hold nothing: each check has values that break only it, the list of checks comes from the catalog, and the decoys of the isolation test are proved to be there. None found.
- `pnpm db:migrate` for the three targets, twice each: exit 0, 0 files applied. `pnpm check:migrations` and `pnpm check:frozen`: ok.
- `text-tables.test.ts` with `text-versions.test.ts`: 20 tests passed, also with `pnpm test:split`.
- `pnpm test packages/db` with the four named isolation files and `text-versions.test.ts`: 173 files, 5,358 tests passed.
- `node autobuild/steps/tab6-checks.mjs phases`: typecheck, lint and check exit 0. `… verified TAB6S02`: "the full verify saw exactly this code".
- Not run: a second full `pnpm verify`. No code changed since the recorded one (exit 0 in 2567 s).
- Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row. No path under "Do not change" was touched except the one word the brief names.

## For the track session, not a fault of this step

`client-functions.test.ts` pins each function under a row of `docs/THREAT_MODEL.md`. Several other tracks added a CF-8 row for their functions there; neither the four functions of TAB1 (`experiment…`) nor `texts_in_use` has one, and no brief of TAB6 names that document. One row for the five would close it.
