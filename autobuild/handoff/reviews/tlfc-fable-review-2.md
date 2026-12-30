# Independent security review: TLFC repair range `9cde6b79..bf5b113da` (TLFCS21, TLFCS22)

Branch `origin/claude/final-build-tlfc-d`, head `bf5b113da31ba92bbe899230463745165b46f864`. Reviewed 24 December 2026 by an agent that did not see the work. The steps' own reports and reviews were opened only after the diff, the migration, the reader, the staff code and the import tool had been read and tried.

## VERDICT: may land as it is

No MUST. Every claim of the repair that I could try held. What is left are limits the branch itself names (most of them in `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md`, `autobuild/FINDINGS.md` TLFC-F6 to F9), plus a few it does not name; they are the SHOULDs below. None of them lets a tenant, the app's client role, or a holder of the import's two secrets read or change tenant data.

Words used below: **RAN** = I executed it and saw the result. **READ** = I only read the code or the document.

## How it was tried

- Detached worktree of `bf5b113da` (removed at the end). Nothing pushed, no branch or file of `/home/user/System_infra` changed.
- PostgreSQL 16 was **down**; I started it (`pg_ctlcluster 16 main start`) and **left it running** (no other client was connected at the end).
- Scratch database `tlfc_review_scratch` (created and dropped by me), owner `erp_migrator`: all 67 platform migrations before 3902 applied with `psql` as `erp_migrator`, then 3902, then all 81 tenant migrations (the one-database layout). The cluster had no role `erp_finder_import`, and a role is cluster-wide, so I did **not** create it: 3902 was applied with the name replaced by `tlfc_rv_finder_import` (13 places, `sed`), a login role I made and dropped. This tests the SQL word for word but for the name. No existing database was opened.
- No `pnpm verify`, no test suite, no install. Single checks that need no install were run: `tools/checks/frozen.mjs` (with and without `--reviewed`), `tools/checks/pins.mjs` (tree and both new fixtures), `squawk` on 3902 with the binary of the main checkout.
- `git worktree prune` was run once after removing my worktree; the eleven other worktrees of the repository are still listed.
- Network, public data only: `git ls-remote --tags` on the three action repositories; the five `httpfs` builds of `extensions.duckdb.org/v2.0.1` (hashed, never executed, deleted); Overture's attribution page; the npm registry entries of the three DuckDB packages.

## 1. The role `erp_finder_import` (migration 3902)

**Holds as claimed. RAN.**

- Catalog scan as the owner (`has_*_privilege` over every schema, relation, column, function, type, membership, default ACL), with tenant schemas present: `CONNECT` on the database (no `TEMP`, no `CREATE`); `USAGE` on `platform`, `platform_api`, `public` and on no other of the 15 schemas; `SELECT` on `platform.finder_catalogues`; `SELECT` on `place_id`, `source`, `record_id` of `platform.finder_removals`; `EXECUTE` on `finder_catalogue_put`, `finder_catalogue_clean`, `finder_database_id`. Nothing else: 0 of 273 tables beyond these, 0 of the other 141 `platform_api` functions, none of `tenant_fn`, no membership.
- Signed in as the role (about 40 statements): refused with 42501: `reason` and `*` of the removals, `finder_identity`, `finder_catalogue_activate`, `finder_catalogue_in_use`, `finder_removed`, `finder_removal_add`, `finder_removal_take_back`, `platform.finder_import_grants()`, `update`/`select for update` on the catalogue, temporary table, table in `public`, `set role erp_migrator|erp_admin`, `set session authorization`.
- **Release in use cannot be overwritten or cleaned**: `put` on the `active` release answers `CATALOGUE_LOCKED` for both states, `clean` answers `false`. RAN.
- **Activation**: only `erp_admin` and the owner hold `EXECUTE` on `finder_catalogue_activate`; the import role has none and there is no trigger on the three tables (RAN) and no path from `put`/`clean` to it (READ).
- `platform.finder_import_grants()`: not callable by `erp_client` (no `USAGE` on `platform`) nor `erp_admin` (42501), RAN. Invoker rights, static `grant` statements, no dynamic SQL (READ). Run twice more after the migration: `granted`, `granted`, same scan (RAN).
- `finder_database_id` answers one random UUID; `erp_admin` hears `NOT_ALLOWED`, `erp_client` 42501 (RAN). It reveals nothing but that id.
- Definer functions: all name `set search_path = pg_catalog, platform, pg_temp`, none builds SQL, tables are schema-qualified (READ). `put` and `clean` differ from 3900 only in the added `and session_user <> 'erp_finder_import'` (READ, compared side by side).
- Project rules: additive (new tables, `create or replace` of two functions keeps their grants: `erp_client` still 42501, RAN); the one index is on a table created in the same file; no `concurrently`; `squawk` reports none of the seven banned rules (RAN). 3900 and 3901 are unchanged in the range (their checksums stay valid). `origin/main` has no platform migration numbered 39xx (RAN).

**What the role can still do (RAN unless said):**

- What every role that signs in can: `lo_create` (a large object of its own), `pg_advisory_lock` on any key, `LISTEN`/`NOTIFY` on any channel, `DO` blocks, the names of all databases. The app uses no `LISTEN`/`NOTIFY` (READ, grep), so a forged notice reaches nobody. An advisory lock held on the key of the migration runner would make `pnpm db:migrate` wait: availability only. `docs/THREAT_MODEL.md` names advisory locks, `NOTIFY` and large objects.
- Turn a `ready` release back to `importing` and to `ready` again with other counts, hashes and **any country key** (I stored `"../../t"` with a well-formed hash). After a raw `finder_catalogue_activate` as `erp_admin`, `finder_catalogue_in_use()` hands that key to the client. Harmless: the reader only looks up `index[country]` for a country it has checked against `^[A-Z]{2}$`, and `sharedKey` allows only `p/finder/` and plain parts (READ).
- Mark an older `ready` release as cleaned (answer `true`). Documented.
- **Not documented:** `put` takes `p_countries` and `p_measured` of any size and any number of release names (a 20 MB document was accepted). The role can fill the disk of the platform database. See S6.

## 2. The frozen contract `docs/contracts/tenancy.md`

**Clause 1.10 says what the database gives. RAN** (the scan above against its words one by one).

- SHA-256 of the file is `6895042906ea…6d36`, the value in `tools/contract-frozen.json` and in the record line of `docs/DECISIONS.md` (RAN). `frozen.mjs` and `frozen.mjs --reviewed` exit 0 (RAN). In the whole branch `tools/contract-frozen.json` changed in that one line only (RAN).
- "what remains is what `PUBLIC` holds on any (`CONNECT`, `USAGE` on schema `public`, the catalog)": true as far as it goes, not the whole list (S11).
- "Nothing on a tenant database": RAN for the one-database layout (no tenant schema, table or function). On separate tenant databases: READ only (the test `finder-import-role.test.ts` lines 55-65 and 182-192 asks every tenant database; I opened none of the existing ones).
- **No test weakened** (READ, with a scan of the range for removed titles, removed expectations, `skip`/`only`/`todo`/`retry`): two titles in `finder-catalogues.test.ts` and two in `workflow.test.ts` were reworded; expectations that name who holds what now name the new role or function; nothing deleted, nothing skipped.
- `client-functions.test.ts`, not executable by `erp_client`: `finder_catalogue_activate`, `_clean`, `_put`, `finder_database_id`, `finder_removal_add`, `finder_removal_take_back`: each 42501 as `erp_client` (RAN). The list grew by three in this range (the other three were there before).
- The three client functions (RAN as `erp_client`): `finder_catalogue_active` (a release name), `finder_catalogue_in_use` (release and 64-hex hashes only), `finder_removed`. `finder_removed` compares its input with `finder_removals.place_id` and nothing else: it answers `{}` for unknown ids and for `null`, `TOO_MANY_IDS` for 1,001. A caller learns only whether a string it already has is on the removal list, never that an id exists as anything else. That is still a small fact about a business ("it was taken out"); the threat model says so.
- `packages/db/test/client-role.extras.json`: in the whole branch three lines added (`finder_catalogue_active`, `_in_use`, `finder_removed`); `client-role.allow.json` and every file under a `test/contract` folder are untouched (RAN, `git diff --name-only` against the merge base).

## 3. The probe of the storage key (`tools/finder/store.mjs` 266-321)

**The four questions are asked before anything is written, in every mode that touches the bucket. READ** (no bucket here; nothing was tried against S3).

- `places-import.mjs` 374 (import) and 419 (clean) call `proveLimits()` before the lock, the row and any file. A dry run has no store at all (293); `--if-new` with a release that is not new returns at 352 before any request to the bucket. No flag and no environment variable skips it. The test seams (`seams.store`, `seams.client`) are a function argument; the entry point (480) passes none.
- Only `403 AccessDenied` passes. A 200, a 404 (`NoSuchKey`: the key may list), any other 403 (`InvalidAccessKeyId`, `SignatureDoesNotMatch`, `RequestTimeTooSkewed`), `NoSuchBucket`, a network error: all refuse. A provider that answers 404 in place of 403 therefore stops the run (fails closed). An empty canary answers 416 to `Range: bytes=0-0` for a key that may read: also refused.
- **The canary missing** (TLFC-F8, known): a key with `s3:GetObject` on `t/*` and no right to list gets 403 for a file that is not there, and passes. Then the read question proves nothing. The order in `docs/HUMAN_TODO.md` 39.TLFC-1 (canary first, with the app's key, then the import's key) is the only protection, and nothing ever checks again that the file is still there. See S1.
- **Other keys that reach tenant files and pass** (all need a policy nobody would write by accident; the accident `Resource: bucket/*` is caught when the canary is there):
  - `GetObject` on `t/*/*` (every tenant's folder, not the canary). Named in the runbook.
  - `PutObject`/`DeleteObject` outside `p/finder/` without `GetObject` there (TLFC-F6). See S2: a proof that writes nothing exists.
  - `s3:ListBucketVersions` or `s3:GetObjectVersion` without the plain rights. The bucket keeps versions (item 2.11), so this is real. See S3.
  - A list allowed only with a delimiter. Named in the runbook.
- `HEAD` in place of `GET`: the same permission (`s3:GetObject`); the `GET` covers it.

## 4. The checked index

**Fails closed for every caller. READ** (`packages/server/src/finder/catalogue/files.ts` 71-96, 162-198; `reader.ts` 187-229; `packages/server-admin/src/finder/catalogue.ts` 72-175; `changes.ts` 35-84).

- Chain: row of the release in use (`finder_catalogue_in_use`, asked anew by every call) → hash of the index → hash and size of every other file. A country without a hash, an index with another hash, a part or square that differs from its index entry: `catalogue_missing`, never an answer from the file.
- Memory: files and reads under way are keyed by key **and** hash, so a verified file is only answered to a caller who expects that content.
- A per-country file changed while the index is unchanged: refused at read time (hash of the index entry). **Not** seen at activation, which reads the index only: searches that touch that file then fail. Availability, not integrity.
- Activation: files compared outside the transaction; inside it, under the table lock that `put` waits for, the row must still name the compared hashes (`filesAreRight`), else `CatalogueFilesError` and rollback. A caller that leaves the check out is refused for any release that names a country. Undo: any answer but `undone` throws and rolls the switch back.
- A file replaced between the comparison and the commit is not seen by the switch; the reader then refuses it. Same for any later change in the bucket: **whoever holds the import's bucket key can make the finder unavailable for every tenant, never make it answer other content.** `docs/THREAT_MODEL.md` says this.
- `finder_catalogue_activate` itself does not compare files: SQL as `erp_admin` can switch on a release with false hashes (I did, RAN); the reader then answers `catalogue_missing`. Documented.

## 5. The removal list

**Permissions, audit and bounds hold. READ** (`packages/api-contract-admin/src/finder.ts`, `packages/server-admin/src/procedures/finder.ts` 172-215, `finder/removals.ts`).

- `finder.removals.list`: `advertising.read`; `finder.removals.add`: `advertising.manage`; taking back through `finder.changes.undo` needs the permission of the kind (`advertising.manage`), read before anything is asked of the store. Feature key `admin.core` (every staff procedure). Both are in the gate test's list. No tenant user reaches them: they exist only in the staff contract and server.
- Staff-only code: only `api-contract-admin` and `server-admin` changed. **`apps/admin` and `blocks-staff` are untouched in the whole branch: there is no form.** The limit ("by `source` and `recordId` alone the place is NOT hidden in the release in use") is said plainly in the contract comment, `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md` and the step's "Screens owed"; whoever builds the form must carry it over.
- Row, change row and `platform.staff_audit` row in one transaction; `list` is on `READ_ONLY_PROCEDURES`.
- Bounds: reason 3 to 500 characters, ids 200/100/500, no space, control or unseen character in an id; the table's checks repeat the lengths (READ; one well-formed `finder_removal_add` as `erp_admin` was RAN and stored its row).
- `erp_admin` reads the table and calls the two functions (RAN); that it cannot write the table directly is READ (`revoke all`, then `grant select`). `erp_client` holds nothing on table or functions (RAN).
- Reader: `page` asks `finder_removed` last and filters (READ). `count` still counts removed places (said). `pageOf`, the only other giver of places, is not exported. **No code of a tenant calls the reader yet.**

**What is promised and not done** (S8): see there. In short: the place is hidden, not erased; a mistyped id is accepted and hides nothing; copies a tenant already holds are not touched.

## 6. The workflow

**Holds. RAN for the pins and the hashes, READ for the rest.**

- `git ls-remote --tags`: `actions/checkout` `11d5960a…` = `v4.4.0` (and `v4`); `actions/setup-node` `49933ea5…` = `v4.4.0` (and `v4`); `pnpm/action-setup` `b906affc…` = the commit of tag `v4.3.0` (and of `v4`). RAN.
- Triggers: `workflow_dispatch` and `schedule` only. No `pull_request`, no `pull_request_target`: a fork cannot start it. Job condition `github.ref == 'refs/heads/main'`. `permissions: contents: read`.
- Secrets by name only, in the `env` of two steps; no `${{ }}` inside a `run:` script; the three inputs reach the shell as variables and the command checks them (`parseArgs` strict; release by pattern; countries against the open list).
- **Not closed, and said so in the threat model:** the secrets are repository secrets, so anyone who can push a branch can change the workflow file on it and start it by hand. After this repair what they would get is the import role and a key limited to `p/finder/*`. See S4.
- `httpfs`: fetched by DuckDB from `extensions.duckdb.org` over plain http into a folder of the run; its SHA-256 is compared **before** `load`, the path hashed is the path loaded, DuckDB's own install and load are off (`NO_EXTENSIONS`) in both places that open a database for remote reading (`release.mjs` 293-305, `measure.mjs` 279-289). Unknown platform (musl, Windows on ARM): throws, nothing loaded. **All five hashes in `httpfs.mjs` equal the files served today** (RAN: downloaded, unpacked, hashed).

## 7. `tools/checks/pins.mjs` and other guards, whole branch against merge base `dac7efae`

- `pins.mjs`: one package added to `allowedMajor` (`@duckdb/node-api`: `2`) and a table `exactForms` looked up by name with `Object.hasOwn`; every other package keeps `^\d+\.\d+\.\d+$`. **Not weakened for any other package.** RAN: the check passes on the tree (96 catalog entries); fixture `duckdb-range` (`^2.0.1-r.1`) fails; fixture `suffix-elsewhere` (`react 19.3.1-r.1`) fails.
- Every guard file changed in the whole branch (RAN, `git diff --name-only`):
  - `tools/checks/pins.mjs`
  - `tools/checks/fixtures/pins/duckdb-range/{expect.txt,package.json,pnpm-workspace.yaml}`
  - `tools/checks/fixtures/pins/suffix-elsewhere/{expect.txt,package.json,pnpm-workspace.yaml}`
  - `tools/contract-frozen.json` (the hash of `docs/contracts/tenancy.md`, nothing else)
  - `docs/contracts/tenancy.md` (frozen document)
  - `.github/workflows/finder-catalogue.yml` (new file)
  - `packages/db/test/client-role.extras.json` (three functions added; not a frozen file)
  - `packages/api-contract-admin/test/contract.test.ts` (the group `finder` and the two permissions added; not under `test/contract`, not frozen)
- **Unchanged:** `.github/workflows/ci.yml`, `biome.json`, every other file under `tools/checks`, every file under any `test/contract` folder, `client-role.allow.json`, `tools/verify.mjs`.

## 8. Licences

- **Code.** One new dependency in the whole branch: `@duckdb/node-api` `2.0.1-r.1`, root `devDependencies`, used in `tools/` only. Registry (RAN): `@duckdb/node-api`, `@duckdb/node-bindings` and `@duckdb/node-bindings-linux-x64` declare **MIT**, no install scripts; the integrity in `pnpm-lock.yaml` begins as the registry's. `@erp/einvoice` (added to `packages/server`) is the project's own package. **Not verified:** the licence of the `httpfs` binary and of what it links (fetched at run time, not in the repository); the other six platform packages.
- **Nothing copied** from the fifteen named products as far as the range shows (READ; no search of their sources was made).
- **Overture.** The import reads **one theme: `places`** (`release/<r>/theme=places/type=place/`, `tools/finder/measure.mjs` 72 and `release.mjs`; no other `theme=` in `tools/finder`, `tools/kpi` or `packages/server/src/finder`, RAN grep). Overture's attribution page as fetched today (RAN) lists under Places: Meta, Microsoft, PinMeTo, Krick, RenderSEO, DAC, BrightQuery, Birdeye, Uberall, OpenTravel Alliance under **CDLA Permissive 2.0**; Foursquare under **Apache 2.0** with its copyright line and `NOTICE.txt`; AllThePlaces under **CC0 1.0**. **ODbL stands on that page for other themes (Divisions and Transportation as the licence of the theme, Microsoft's footprints under Buildings), none of which is read.** `tools/finder/datasets.json` matches the page; `Overture` and `Overture-signals` are not on the page and the file says so. AllThePlaces is refused in code whatever the list says (`place.mjs`, `refusedDataset`). A row whose own `license` field differs from the list is left out and counted.
- **No share-alike term applies** to what is read (CDLA-Permissive-2.0 and Apache-2.0 are permissive). What they ask: the licence text with the data when it is shared; for Foursquare also the notice, kept whole, and a statement of changes. In the branch: the three texts under `tools/finder/licences/`, the Foursquare notice in full and the statement of changes in `THIRD_PARTY.md` ("Open data"). **Not in code:** nothing shows a credit to a tenant yet; the public page is `docs/HUMAN_TODO.md` 39.TLFC-4 ("published before places of the catalogue are shown to a customer"), and no gate enforces that order. The files in the bucket do not say which places come from Foursquare, so the notice has to go with the whole catalogue, as `THIRD_PARTY.md` says.
- **NLOD 2.0 (Brønnøysund).** Text and the attribution sentence are in the branch; `register.ts` is outside this range and I did not read it. Not verified: that the lookup stores and logs nothing.
- Not verified from the source: the text of the Foursquare notice against its page; the licence spellings inside the release's rows.

## 9. Anything else

- `packages/db/src/testing.ts`: `withTempObjects` also takes `finder_import`. Test seam only (it signs in as `local_superuser`); no production path.
- `tools/db/lib.mjs`: `pnpm db:setup` makes the fifth role with a fixed local password, `nosuperuser nobypassrls nocreaterole nocreatedb noreplication`. Local machines only.
- Sign-in of the import (`places-import.mjs` 253-317): with a bucket or `APP_ENV=production` only `FINDER_IMPORT_DATABASE_URL` is taken and the session must be `erp_finder_import`; the owner's address is not even looked at then (READ). One gap, RAN with the driver: the address `postgres:///erp` counts as local (empty host) while the driver takes the host from `PGHOST`. S5.
- Errors: of an error with a code only the code is printed; store errors carry action, name and status only; names from the release go through `cleanName` (READ).

## SHOULD (none blocks landing; first the ones worth doing before the first hosted run)

- **S1. Canary.** `tools/finder/store.mjs` 316-320, `docs/HUMAN_TODO.md` 39.TLFC-1. (a) Add to the hand check, right before the import key is tried: with the app's key `aws s3api head-object --key t/finder-canary` must answer 200. (b) Let the app, whose key reads `t/`, say when the canary is gone (the staff isolation check, or a refusal of `finder.catalogue.activate`). The import cannot do this itself.
- **S2. Write and delete outside `p/finder/` can be asked without writing.** `store.mjs` 306-321. `PutObject` on `t/finder-canary` with `If-None-Match: *`: 412 means the key may write there (nothing is written, the canary exists), 403 `AccessDenied` is the refusal. `DeleteObject` of a name that never existed (`t/finder-canary-absent`): 204 means it may delete; on a versioned bucket that leaves one delete marker, and only in the failing case. TLFC-F6 says a proof "would have to write under `t/`"; for a write that is not so. From S3's documented behaviour, **not tried**; a run with a deliberately wide key against the real bucket would prove it.
- **S3.** One more question: `ListObjectVersions` with prefix `t/` must be refused (`s3:ListBucketVersions` is a right of its own, and the bucket keeps versions).
- **S4.** `.github/workflows/finder-catalogue.yml` 42-45: put the four secrets into a GitHub environment that only `main` may use and name it in the job (`environment:`). Closes the "Not closed" of the threat model for this workflow.
- **S5.** `tools/finder/places-import.mjs` 306-312: the role is checked by name only. Also refuse when the session is superuser, has `BYPASSRLS`, is a member of a role, or `has_table_privilege('platform.tenants', 'select')`. And 253-258: count an empty host as local only when `PGHOST` is unset, or ask the server (`inet_server_addr()`).
- **S6.** Migration 3902, `finder_catalogue_put` 39-49: bound the size of `p_countries` and `p_measured` (for example 256 kB each, in a new migration), and add "fill the disk of the platform database" to the row of the threat model until then. Consider `alter role erp_finder_import connection limit 3` in the runbook.
- **S7.** `platform.finder_import_grants()` 332-334: `not granted` leaves earlier grants in place (TLFC-F9). Revoke in that branch, in a new migration.
- **S8. What is said to a business that asks to be removed.** `docs/HUMAN_TODO.md` 39.TLFC-4 says "it is gone from every search at once and from every later release". True only (1) with the place id, (2) when the id is typed right: `finder.removals.add` cannot check that a place of that id exists, and a wrong one is stored and hides nothing, (3) for releases imported after the listing. Not covered at all: the figure of `count`; the files of the release in use and of the one before it, which hold the business until a clean, plus 30 days of versions; `platform.finder_changes`, which keeps ids and reason for ever; **leads a tenant already saved** (`docs/HOWTO.md` tells a later track to ask `finder_removed` again; nothing enforces it and no such code exists yet). The public text must say "hidden at once, removed from storage when the release is cleaned", not "deleted". Whether hiding is enough for an erasure request of a sole trader is a legal question for the owner (`docs/OPEN_QUESTIONS.md`); I give no opinion on it.
- **S9.** A row by record only blocks a later add of all three ids (`already_removed`, nothing written): the place stays visible until staff add the place id alone. Say so in the runbook, or let `add` complete the existing row.
- **S10.** `finder.catalogue.activate` takes only the release name. The import role can replace a `ready` release (RAN) between the moment staff look at it and the call. Take the `importedAt` staff saw as an expected value. Low: the import decides the content anyway.
- **S11.** `docs/contracts/tenancy.md` 1.10 names three things `PUBLIC` gives; advisory locks, `NOTIFY`, large objects and row counts are in the threat model only. Point to it at the next change of the clause.
- **S12.** The import parses files of a third party with native code (DuckDB) in the process that holds both secrets. Reading and packing in a step without secrets, uploading in a second one, would take that away.
- **S13.** `proveLimits` is called by the command, not by `runImport`/`cleanReleases`; a later caller with a bucket would skip it. Move it into both.
- **S14.** The reader checks the shape of a file, not the fields of a place (`site`). Whoever shows places treats `site` as text of a stranger (scheme `http`/`https` only).
- **S15.** Notes only: `finder_identity.id` comes from `gen_random_uuid()` in SQL, not `newId()`; `ci.yml` still names its actions by tag (out of range, unchanged).

## The steps' own reports, checked

- TLFCS21: grants, the two refusals of `erp_admin`, `granted` twice, the contract hash: **true (RAN)**. "No contract test changed": true (RAN). Its review's findings 4 to 7 are real and still open as it says.
- TLFCS22: the pinned actions and all five `httpfs` hashes: **true (RAN)**; its review had not been able to check the action ids nor four of the hashes. "No `MIGRATOR_*` address is read" for a database that is not on this machine: imprecise in one case (no bucket, not production, `FINDER_IMPORT_DATABASE_URL` empty): the owner's variable is read to see that it is not local, then refused; nothing connects.
- TLFC-F6 ("a proof would have to write under `t/`"): not accurate for `PutObject` (S2).

## NOT checked

- Nothing against a real S3 bucket, a hosted database (its console's roles, `CONNECT`, `TEMP`) or a run of the workflow.
- `pnpm verify`, any vitest file, the browser suites, the KPI runs: none run, by instruction. The worktree had no install; `@duckdb/node-api` is not installed in the main checkout either.
- The role on separate tenant databases (read from the test only). The role under its real name (the name was replaced for the scratch run).
- The test files of the range were scanned for weakening, not read line by line: `packages/server-admin/test/finder/*`, `packages/db/test/platform/finder-removals.test.ts`, `tools/finder/test/*`.
- `tools/finder/release.mjs`, `country-index.mjs`, `squares.mjs`, `probe.mjs` beyond the lines named; `packages/server/src/finder/catalogue/register.ts`; `area.ts` beyond the diff.
- AWS behaviour stated in S2 and S3, and that the SDK sends `prefix=` for an empty prefix.
- Licences of the `httpfs` binary and of six of the eight platform packages; the release's own rows.
- Earlier steps of the branch (TLFCS01 to S18) other than as the range uses them.
