VERDICT: PASS

The independent review of tenant isolation, permissions and database roles for TLFCS21 (CLAUDE.md). The reviewer did not see the work being built. One place that hid a removal silently and one test that failed on split databases were repaired; nothing serious was found. Migration `3902` was **not** changed: erp_test does not have to be rebuilt.

## What was run

All after `pg_ctlcluster 16 main start`; the server was running.

- `pnpm test` on packages/db/test, packages/server/test/{isolation,finder}, packages/server-admin/test/{finder,staff-roles,coverage,gate,overrides}, packages/api-contract-admin, tools/db, tools/finder, before the repairs: 210 files, 6,919 tests passed. tools/finder is being changed by TLFCS22 at the same time.
- With split databases (`ERP_TEST_ENV=split vitest run`, 28 files: packages/db/test/platform, both finder folders, client-functions, finder-catalogue and definer-temp-types of the isolation suite): 614 passed, **2 failed** (finding 1). After the repair the file of the role was run again alone: 44 passed; the other 27 files were not repeated.
- After the repairs: packages/db/test/platform, packages/server-admin/test/{finder,gate,overrides}, packages/api-contract-admin: 25 files, 424 tests passed. The large run above was not repeated.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: each exit 0. After them only unused imports of the role's test were tidied; biome, the types of packages/db and that test ran again.
- Scripts of the reviewer, removed again: about 65 statements signed in as `erp_finder_import` on erp_test, a scratch database and erp_test_tenant; the races and odd inputs below on the scratch database, which was dropped.

## What was read

The brief, `3900`, `3901` and `3902` whole, the diff of packages/** (tests included), tools/db, tools/kpi, docs/contracts/tenancy.md, docs/ARCHITECTURE.md, docs/THREAT_MODEL.md, docs/HOWTO.md, docs/DECISIONS.md, `.tmp/decisions/TLFCS21.md`, tools/checks/frozen.mjs. Of TLFCS22 only what meets this step: `openRow` and `runImport`, `removals.mjs`, `bucket-owner.mjs`, `isRemoved`, the runbook and the owner's list. The builder's report was opened after the migration, the reader and the staff code had been read.

## The changed clause of docs/contracts/tenancy.md

**Judged right.** The change is §1 ("Five login roles"), the new clause 1.10 and the row of `withTempObjects` in §9; no other clause and no contract test changed. Clause 1.10 says what the database gives: an independent look at the catalog found the two schemas, one table, three columns and three functions it names, and no other definer function. "Nothing on a tenant database but what `PUBLIC` holds" is true, and it says so openly that `CONNECT` is among it. Clause 1.7 (`erp_admin` holds `EXECUTE` on every function of `platform_api`) is why `finder_database_id` is granted to `erp_admin` and refuses it inside: default privileges of `0001` give it anyway, `finder_catalogue_put` and `_clean` do the same, and the answer is `NOT_ALLOWED`, tried.

The record line in docs/DECISIONS.md names `autobuild/reports/TLFCS21.review.md`, the only form the check takes; the check finds this file in `autobuild/archive/TLFC/reports/` by its name, as for the archived steps. The line needed no change.

## Findings

1. **Low, repaired.** `packages/db/test/platform/finder-import-role.test.ts`: "a tenant table" and "the audit log of a tenant" were asked of the platform database. With split databases there is no such table there (42P01), so the test failed and did not prove the refusal where the rows are. They are now asked of every tenant database, with a table and a temporary table there; they pass in both layouts. Imports written twice were tidied.
2. **Low, repaired.** `packages/server-admin/src/procedures/finder.ts`: an id with a character nobody sees (a zero width space copied along) was accepted, stored and hid nothing, and the staff member would believe the business was gone. It is `invalid_id` now, for all three fields; test and contract text added.
3. **Low, repaired (text).** docs/THREAT_MODEL.md left out that the role can change its own password and settings (`alter role ... set`), may connect to every database of its server, and sees row counts of tables (`pg_stat_user_tables`), tenant tables included. No content, no tenant's name. The head comment of `procedures/finder.ts` still said the permission of an undo is read inside the transaction.
4. **Low, open.** A release that names no country has nothing to compare and can be switched on; every search is then `catalogue_missing`. Only the import's role or the owner can write such a row (`ready` with `{}`); the real import refuses it, staff see an empty list of countries, and the switch can be undone. It was so before this step.
5. **Low, open.** A removal by dataset and record alone comes back into the answers when an undo brings back a release that was imported before it. That follows from the contract ("NOT hidden in the release in use"), but the screen should say it. A removal by place id is not touched by it.
6. **Low, open.** `finder_import_grants()` answers `not granted` for a role that got powers after it was granted, and takes nothing away: the earlier rights stay. The comment says "nothing is granted", which holds for that call only.
7. **Note.** Hosted: `CONNECT` comes from `PUBLIC`, so where the platform and tenant databases are on one server the role may open a session on a tenant database and sees its catalog, no row. Taking `CONNECT` from `PUBLIC` there would close it, but the app roles live on the same grant; not a change for this step.

## The points of the brief and of the task

- **One more thing the role can do.** Refused: other tables, `reason`, `by`, `at`, `id`, whole rows and system columns of the removals, row locks, `activate`, DDL, temporary objects, `set role`, `set session authorization`, server files and programs, `create extension`, others' queries, password hashes. No extension but plpgsql is installed, so there is no dblink. It can make large objects of its own; `query_to_xml` runs with its own rights.
- **What a tenant learns.** `finder_catalogue_in_use` answers release and hashes, only those of 64 lower-case hex digits (tried with nine odd shapes). `finder_removed` answers only ids that were given to it: null, empty, null members, `%` and two dimensions tried; 1,002 members in two dimensions are `TOO_MANY_IDS`. No staff id, reason or time.
- **search_path and temporary objects.** All definer functions name `pg_catalog, platform, pg_temp`; the suite of temporary types now signs in as the new role too. `put` and `clean` differ from `3900` in the one condition alone (compared by diff).
- **Between check and switch.** The row is compared again under the lock of the switch, which `put` and `clean` wait for. A file replaced in that time is not seen by the switch, and cannot be: the reader then refuses it by its hash. No wrong answer, but that country is unavailable.
- **Old index from memory.** Files are kept by key and hash, reads under way too: a new import of the same release has another hash.
- **More than 1,000 ids.** The only caller is `page`, with at most 500. Later callers cut their own lists.
- **Undo against a second add,** with two real sessions: the add waits; after the commit it is on the list, after a rollback it hears `REMOVAL_EXISTS`. Never two rows, never none by mistake.
- **A place listed while a page is read** is left out: the question comes last. **An undo twice:** `already_undone`.
- **A removal by source the reader cannot see** is said plainly in the contract, the migration, the architecture and the runbook.
- **Order of deployment** (read, not run). New database, old app: works, `finder_catalogue_active` is still there; but old instances of the app show a removed place until they are replaced, and an old staff instance answers `not_undoable` to the undo of a removal and does not compare files. New app, old database: every question of the reader and the removals fail (42883), never an unchecked answer. So migrate first, and list no business before the old instances are gone. A release whose row names no index hash must be imported again.

## Callers followed

- `inUse`, `removed` (was `activeRelease`): `createCatalogueReader`, `catalogueReader`, `describePlace`; tools/kpi/finder-catalogue-child.ts; the tests of the reader, of isolation and of tools/finder. No app calls the reader yet.
- `indexFile`, `areaOf`, `pageOf`: `countCountry`, `describePlace`, `squaresOf`, `indexesAreRight`; nobody else.
- `activateCatalogue`, `checkCatalogueFiles`: `finder.catalogue.activate`, and the kind `catalogue` through `undoFinderChange` (`prepare`, then `undo`). A caller that leaves the check out is refused.
- `undoFinderChange`: `finder.changes.undo`. The row is read before the transaction; no app role can change it, and the unique index still decides between two undos.
- `finder_catalogue_put`, `_clean`, `finder_database_id`: tools/finder (import, clean, bucket-owner). `withTempObjects`: its existing callers pass the same roles.
- The bound of `count` (47 files) agrees with the table "Packed" (8 + 8 + 8 + 23).

## Not verified

- A hosted database (its console's roles, `CONNECT`, `TEMP`) and a real bucket.
- The full `pnpm verify`, the browser suites, the KPI run, the whole split suite; old and new app against each other.
- The code of TLFCS22 beyond the places named above.
