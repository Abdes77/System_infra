# TLFCS21 · Repair: the catalogue's own database role, a checked index, and removals

A repair after the run was archived, asked for by the chain session on 24 December 2026 (the second reading of isolation and permissions, points M1, M2, D1). `autobuild/ab.mjs` does not run it: the track session commits.

## Outcome

The monthly import no longer needs the owner's address. A replaced index file is refused. Staff can take a business out of the catalogue, and it is gone from every answer at once.

## The database (migration 3902, additive; write it FIRST: TLFCS22 waits for it)

`packages/db/migrations/platform/3902_finder_import_role.sql`. TLFCS22 builds against exactly these names:

1. **Role `erp_finder_import`.** Local: a line in `tools/db/lib.mjs` (`roles`), so that `pnpm db:setup` makes it. A migration cannot make a role on the hosted database (`erp_migrator` has no CREATEROLE), and a missing role must never stop a deployment: the migration grants when the role exists and goes on when it does not. The role made later must get the same grants: put them into one function of the owner (`platform_fn` or where the repository keeps such things; no app role may call it), called by the migration and by the owner after the role is made. The role gets `usage` on the schemas it needs and:
   - `select` on `platform.finder_catalogues`;
   - `select` on the columns `place_id`, `source`, `record_id` of `platform.finder_removals` (never who or why);
   - `execute` on `finder_catalogue_put`, `finder_catalogue_clean` and `finder_database_id`. Nothing else: no table, sequence, function, schema or temporary table besides. Look at what `PUBLIC` holds on this database: what the role gets by that counts too.
2. `finder_catalogue_put` and `finder_catalogue_clean` (same signatures, `create or replace`, the body otherwise word for word as in 3900) also accept a session that signed in as `erp_finder_import`. `erp_admin` and `erp_client` are refused as before.
3. `platform.finder_identity`: one row, one random uuid, made by the migration; `platform_api.finder_database_id() returns text` gives it (owner and `erp_finder_import`). The import writes it into the bucket, so that a clean can prove it belongs to this database.
4. `platform.finder_removals`: `id uuid` primary key (`newId()`), `place_id text`, `source text`, `record_id text`, `reason text` (3 to 500 characters), `by uuid`, `at timestamptz`. Either `place_id` alone (the id of the open data, `CataloguePlace.id`), or `source` and `record_id` (dataset and the source's own id), or all three; lengths bounded; one row per place id and one per source and record. `erp_admin` reads; it writes and takes back only through functions that follow the way of 3900 and 3901. `erp_client` has nothing on the table.
5. For the reader (`erp_client`, `erp_admin`), definer functions of the platform with no tenant in any answer:
   - `platform_api.finder_catalogue_in_use() returns jsonb`: null, or `{ "release": text, "index": { "<country>": "<sha256 of index.json.gz>" } }` from the row (find how `countries` holds it: `tools/finder/import.mjs`; a country without the hash is absent);
   - `platform_api.finder_removed(p_ids text[]) returns text[]`: which of these place ids are listed; at most 1,000 ids, more is an error. It never gives the list itself.
   `finder_catalogue_active` stays as it is.

The lists that grew (client-role extras, surface, definer functions, isolation inputs, schema, contract, `docs/contracts/tenancy.md` if it lists such roles) are brought up to date as TLFCS05 did (`git show 1d96aa28 --stat`). A frozen contract test that must change: a line in docs/DECISIONS.md with the clause and the reason.

When the migration runs clean (`pnpm db:setup`, `pnpm db:migrate --target test`) and its first tests pass, write one line into `.tmp/3902-ready` and go on; change its names afterwards only if a test forces it, and then say so in `.tmp/3902-ready`.

## The reader (`packages/server/src/finder/catalogue`)

- It asks `finder_catalogue_in_use` once a call and expects the hash of `index.json.gz` from it: a file that differs is `catalogue_missing`, never an answer. A release whose row has no hash for a country: `catalogue_missing` for that country. What is kept in memory is known by key and hash, as the other files are.
- `page` leaves out the places `finder_removed` names, asked for the places of the page about to be given, in every call: a place is gone from the moment it is listed. An error of that question is an error of the page, never a page with the place in it. The page may hold fewer places; order, cursor and `next` stay as they are. `count` stays an upper limit (it need not subtract).
- Follow each changed function to all its callers (`CatalogueReaderOptions.activeRelease` and its tests, `describePlace`, tools/kpi/finder-catalogue-child.ts, the isolation tests).
- `count` has no stated bound on the files one call reads. Work out the largest number (files of the open countries, docs/research/finder-places.md "Packed"); if the catalogue itself bounds it, write that number into the doc comment, else bound it.

## The staff side (`packages/server-admin/src/finder`, `packages/api-contract-admin/src/finder.ts`)

- **Before a release is switched on** (`finder.catalogue.activate`, and an undo that brings one back) its index files are read once from the store and compared with the hashes of the row. One that is missing, differs or cannot be read: nothing changes, the release in use stays, and staff get a clear refusal of the contract (activate: `VALIDATION`, `release`, a code of its own such as `files_changed`; undo: `not_undoable`). Read before the transaction's lock is taken, not under it; what the row says must still be the same under the lock. A tie to "no release" needs no file. Use `objectStore()` and `readShared` as the reader does; the admin app has the bucket's settings (docs/HUMAN_TODO.md, line 387).
- **Procedures**, both with a feature key and permission as the four that exist: `finder.removals.list` (`advertising.read`; newest first, a page of 50 with a cursor) and `finder.removals.add` (`advertising.manage`; `placeId`, or `source` and `recordId`; `reason`). `add` writes the row, the platform's change (a new kind in `kinds.ts`, undone by taking the row back, permission `advertising.manage`) and the staff audit row in one transaction. The same place twice is a clear answer, not a second row. No name, address or telephone number of the business is stored: only ids and the reason.
- No screen: write under `Screens owed:` the names and exact shapes of the two procedures, for the chain session.

## Tests

- The new role, signed in for real: what it can do, one by one, and that everything else fails: a tenant table, another platform table, `by` and `reason` of the removals, writing either table directly, `activate`, `finder_removed` is not needed, DDL, a temporary table, `set role`. Write it as a scan of the catalogue (all tables, functions and schemas it has any right on equals the list above), so that a later migration that gives it more turns it red.
- The migration on a database without the role, then the role made and granted: the same rights as when it was there before.
- A changed index: refused by the reader for that country, by activate, by undo; the old release stays in use. A place listed: absent from `page` in the next call, also from a file already in memory; back after an undo. Isolation: the two new functions give nothing of a tenant, `erp_client` cannot read the table.
- A permission test for each new procedure with every role, as TLFCS15 has them.

## Rules

- The rules of this track (any other brief of this folder, "Rules of this track") hold. Existing tests are not weakened. Never edit 3900 or 3901.
- Owns: `packages/**`, `tools/db/lib.mjs`, `tools/kpi/finder-catalogue-child.ts` where the reader's option forces it, docs/contracts, docs/THREAT_MODEL.md, docs/ARCHITECTURE.md, docs/HOWTO.md. TLFCS22 owns `tools/finder/**`, `.github/**`, docs/RUNBOOK.md, docs/HUMAN_TODO.md, `.env.example`: needs there go into your report. Decision lines into `.tmp/decisions/TLFCS21.md`.
- Commands: `pnpm test` on every folder you touched and on packages/db/test, packages/server/test/isolation, packages/server/test/finder, packages/server-admin/test/finder, staff-roles, coverage, gate; biome; the three phases of `node tools/verify.mjs --only`. The full verify runs once for both steps, started by the track session.
- Report: `autobuild/archive/TLFC/reports/TLFCS21.md`, first line `STATUS: DONE` or `STATUS: BLOCKED`, with `Verify: shared run, see below`, what each test proves, deviations, what is not verified.

## For the reviewer

You did not see the work. Run the tests, then try to break it: sign in as `erp_finder_import` and look for one more thing it can do; replace an index file between the check and the switch; list a place while a page is being read; undo a removal twice; a removal by source that the reader cannot see in the release in use (is that said plainly?). Follow each changed function to ALL its callers. List what you ran and what you read.
