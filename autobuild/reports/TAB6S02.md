STATUS: DONE

TAB6S02: the tables `platform.text_versions` and `platform.texts_in_use`, and the function `platform_api.texts_in_use()`.

Done when:

- `pnpm db:migrate`, `--target test`, `--target split`: exit 0, twice each. First round `platform/4350_text_versions.sql` applied, second round `0 file(s) applied`. `pnpm check:migrations`: `migrations ok: 200 migration files`. `pnpm check:frozen`: `frozen ok: 54 frozen files match the manifest`.
- `pnpm test packages/db/test/text-tables.test.ts` and `pnpm test:split` with the same file pass (run together with `text-versions.test.ts`: `Test Files 2 passed (2)`, `Tests 20 passed (20)` in both forms). It holds: each check, key and the foreign key by its name; a wording of another group refused at insert, at a move of the pointer and at a change of its group; update, upsert and delete of a wording and delete of a pointer as `erp_admin` refused (42501); the rights of both roles, on tables and columns, from the catalog; the answer for no row, a stored wording not in use, a null pointer, both groups; the function's catalog entry; the Drizzle definitions against the database. Every row lies in a transaction that is rolled back.
- `packages/server/test/isolation/text-versions.test.ts` passes (its 4 cases are among the 20 above). Temporary tables, types and functions of the caller's own change nothing in the answer; no role but `erp_client`, `erp_admin` and the owner may call the function, and `erp_dispatch` is refused; `erp_client` neither reads nor writes the tables.
  I checked that these tests can fail: with a version of the function in the local test database that had no `pg_temp` in its path and named the tables without their schema, 3 of the 20 cases failed. The true function was put back and compared with the split database.
- `pnpm test packages/db` with the four named isolation files and `text-versions.test.ts`: `Test Files 173 passed (173)`, `Tests 5358 passed (5358)`.
- `node autobuild/steps/tab6-checks.mjs phases`: `lint: exit 0`, `typecheck: exit 0`, `check: exit 0`.

Verify: exit 0 in 2567 s

(97,218 tests passed, 63 skipped in 34 files; this step adds no skip. The code did not change during or after the run.)

Frozen: clause "§3, the list of platform functions". Reason: `texts_in_use` is added. Reason: mails are made in the client process.

- `docs/contracts/tenancy.md`: one new row in §3. sha256 before 3c8c24172691bb183ed5a5e7354d30802d602b6a30e49ead4fb44f301479a45d, after 7363308a83a3fbec6b3305144d9d81fb2213f05277e0368c264a988bd559481c
- `packages/db/test/contract/platform-api.test.ts`: the one word `texts_in_use` in `FUNCTIONS`. sha256 before fe8fca612813b95e62e878f04fd958aa7be618514bdd6c0113d49f8d7924f0a7, after 43b31648cbb0368f15c53bd7d034eab8cbbd0911fb31ad3a2309d4432b002a92
- `tools/contract-frozen.json` was written by `pnpm contract:record` alone. Both record lines are in `docs/DECISIONS.md` and name `autobuild/reports/TAB6S02.review.md`, which the reviewer has to write.

Deploy: platform migration `4350_text_versions.sql`, by `pnpm db:migrate`, before the code that calls the function. It adds two empty tables, their constraints and one function with its grants. It changes no existing table and no existing row, and has no online step. Nothing calls the function yet.

Settled details:

- The database checks of `texts` only what the brief names: an object, not empty, at most 20,000 bytes as printed. That every member is language -> text, and which keys a group may have, is left to the check of a text before it is stored. So the type `Record<string, Record<string, string>>` of `TextsInUse.texts` is a promise of the writer (TAB6S05a), not of the database.
- `textsInUseOf`, which turns a row into `TextsInUse`, is exported from `packages/db/src/platform-api.ts` (not from the package's index), so that a caller in a transaction of its own reads a row as `platformApi()` does. The test uses it, because rows that are not committed cannot be seen through `platformApi()`.
- "Never edited" rests on the rights: `erp_admin` has no update and no delete. There is no trigger as on `platform.experiment_events`, so the owner of the tables, `erp_migrator`, could still change a wording.
- Names: the length of `group_key` is a check of its own in both tables, as in 4300, and the primary keys have PostgreSQL's names.

Not needed: no check asked for `TENANT_TABLES`, `RESTORE_OUTSIDE`, the deletion of a tenant, `tenant-rows.ts` or the fingerprint; none was changed.

Rule 14: nothing generic was built; no search was needed.

Deviations: none.

Skipped: none.
