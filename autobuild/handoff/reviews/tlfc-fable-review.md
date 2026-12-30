# Track TLFC: independent review before merge

Reviewed: `git diff origin/main...9cde6b792506d4fe3479ee00e8a00c817fde31dc` (merge base `dac7efae5`), 131 files outside `autobuild/archive` and `autobuild/specs`.
Read in full: both migrations, the workflow, all of `packages/server-admin/src/finder` and `procedures/finder.ts`, the admin contract, the diff of `object-store.ts`, the reader (`reader.ts`, `files.ts`, `format.ts`, `page.ts`, `register.ts`), and the tools `places-import.mjs`, `import.mjs`, `release.mjs`, `measure.mjs`, `store.mjs`, `lock.mjs`, `clean.mjs`, `place.mjs`, `pins.mjs`, plus every changed existing test.
Skimmed: `area.ts`, `squares.mjs`, `country-index.mjs`, `probe.mjs`, the new tests.
Run: `node tools/checks/pins.mjs` on the tree (exit 0) and on the two new fixtures (exit 1 with the expected lines). No test suite, no database, no server.

**Verdict: may merge.** No HIGH finding: merging makes nothing live (no tenant-facing caller, the workflow does nothing without its four secrets, no release is `ready`).
Five MEDIUM findings should be repaired before the step that makes each one live; they are named at the end.

Paths below are relative to the repository; line numbers are of commit `9cde6b792`.

---

## 1. Isolation and permissions

### What holds (checked, no fault found)

- **No tenant value reaches the catalogue.** No tenant-side code writes it. In the reader a file key is built only from the release (database), the country (`^[A-Z]{2}$`, checked in `checkPlace` and again in `fileKey`), and part numbers or square names taken from the index and re-checked by the key functions and by `sharedKey`. Region, city and postal text are only folded and compared. The cursor's text is only compared, never put into a key.
- **Nothing tenant-specific is logged, stored or cached.** The in-memory cache (`files.ts`) is keyed by file key plus the hash the index gives; its values are public files. The salt is only hashed. Pages hand out copies.
- **No SQL joins platform and tenant schemas.** The new SQL touches `platform.finder_*` and `staff.roles` only. The reader reads no tenant row; it calls `platformApi().finder_catalogue_active()`.
- **Staff code is in the staff packages only** (`api-contract-admin`, `server-admin`). There is no block and no admin page.
- **Every call passes the existing gate** (session, then the permission of the contract's `meta`): `list` procedures `advertising.read`, `activate` `advertising.manage`, `undo` `advertising.read` at the gate and the kind's permission (`advertising.manage`) inside the transaction, before anything is written.
- **Feature key:** all four use `admin.core` through `adminProcedure`, as every staff procedure does. No new feature key is added, so "starts off" does not apply.
- **Audit:** `activate` and `undo` write the `platform.staff_audit` row in the transaction of the change, and a `platform.finder_changes` row. The two `list` procedures are on `READ_ONLY_PROCEDURES`.
- **Race and replay.** `finder_catalogue_activate` takes `share row exclusive` on the table, compares the release in use with the caller's expectation, and switches old then new; the partial unique index allows one `active` row. A replayed `activate` changes nothing; a replayed `undo` answers `already_undone` (unique `undo_of`). The import writes `importing` before its first file and refuses a release that is `active` or `old` with files, so no file is written where a tenant reads. I found no order of activate, undo, import and clean that leaves a half-activated release.
- **During a switch** a tenant call uses one release throughout (asked once per call); the earlier release keeps its files as the way back; a cursor of the earlier release restarts the walk, so places can come twice (the consumer must de-duplicate by id).
- **Grants.** `erp_client`: nothing on either table, `EXECUTE` on `finder_catalogue_active()` only. `erp_admin`: `SELECT` on `finder_catalogues`; `SELECT, INSERT` on `finder_changes`; `EXECUTE` on `activate` (and on `put` and `clean`, which refuse it inside). No row security, and none is needed: no row names a tenant.
- **Bucket.** The hosted app has one new method, `readShared`, which only reads `p/finder/...` (allow-list regex, at most 4 MiB). What its key may do is not in code: `docs/HUMAN_TODO.md` 39.TLFC-1b asks for `GetObject` on `p/finder/*` beside its rights on `t/*`.

### M1 (MEDIUM): the import signs in as the owner of the database

`packages/db/migrations/platform/3900_finder_catalogues.sql:86` and `:236`:
`if not pg_catalog.pg_has_role(session_user, current_user, 'member') then raise exception 'NOT_ALLOWED';`
`tools/finder/places-import.mjs:260`: `loadDbEnv('migrator', dbEnv)`; `.github/workflows/finder-catalogue.yml:91`: `MIGRATOR_PLATFORM_DATABASE_URL: ${{ secrets.MIGRATOR_PLATFORM_DATABASE_URL }}`.

The two functions accept only a session of `erp_migrator`, so the monthly job must hold the address of the role that owns every schema, table and function (`docs/contracts/tenancy.md` section 1). It holds it for up to 300 minutes in a process that parses about 13 GB of third-party Parquet with native code and loads an extension fetched at run time (W2). The import needs three things: `SELECT` on one table, `EXECUTE` on two functions, and an advisory lock.

Failure: a fault in the Parquet reader, a tampered release, or a tampered extension gives an attacker the owner's connection, which reaches every tenant's rows.

Smallest repair: a migration `3902` that creates a role `erp_finder_import` (no login by itself, granted to one login role), grants it `SELECT` on `platform.finder_catalogues` and `EXECUTE` on `put` and `clean`, and changes both checks to membership of that role; the workflow then uses a secret of its own in place of the migrator's address. Before 39.TLFC-1 is carried out.

### M2 (MEDIUM): the index of a country is trusted as the bucket gives it

`packages/server/src/finder/catalogue/files.ts:152`: `entry: null,` (the index has no expected hash); `:128`: `const id = \`${wanted.key} ${wanted.entry?.sha256 ?? ''}\`;`.

Every other file is checked against the size and SHA-256 its index names, but nothing checks the index. The row of the release already holds that hash (`countries.<cc>.index`, written by `import.mjs`), and `finder_catalogue_activate` looks at no file. So whoever can write `p/finder/*` (the import's key, which lives in GitHub) can replace the index and squares of the release **in use** and choose the businesses, websites and telephone numbers every tenant is given, with no database access and no staff action.

Side effect of the same gap: the index is cached by key alone, so a release that was read, cleaned, imported anew with other bytes and put back in use answers `catalogue_missing` for that country until the process restarts.

Smallest repair: let the reader get the index hash with the release (for example `finder_catalogue_active()` answering release and the per-country index hashes, or a second definer function), set it as `entry` of `indexFile`, and have `finder.catalogue.activate` read each index once and compare before the switch.

### M3 (MEDIUM): the import's key is a key on the bucket of every tenant's files

The reader uses `objectStore()` (`reader.ts:159`), which is `FILES_S3_BUCKET`, so `FINDER_S3_BUCKET` must be that same bucket. Its limit to `p/finder/*` exists only as an IAM policy that a person writes (39.TLFC-1), with a documented fallback (`StringLikeIfExists`) under which the key lists every tenant's file names. Nothing in the code notices a key that is too wide.

Failure: the policy is written loosely or the app's key is reused; the GitHub repository then holds read and delete on all tenants' files.

Smallest repair: at the start of every run with a bucket, `tools/finder/store.mjs` asks `ListObjectsV2` with prefix `t/` and one `HeadObject` under `t/`, and refuses to run unless both are denied. (A bucket of its own would be cleaner but gives the app a new variable.)

### L1 (LOW): `count` and `describePlace` have no bound on the files one call reads

`reader.ts:27` allows 100 places; `countCountry` calls `areaOf` for each, and the cache holds 8 files. `page` stops at 8 files (`page.ts`), `count` does not. One call can ask the store for some hundreds of files and parse 4 MiB of JSON for each on the event loop every tenant shares. For the track that first calls it (TLFM or TLFP): a file budget per call, or a limit per tenant.

### L2 (LOW): timing shows what somebody else searched

The cache is shared, so the speed of a search tells a tenant whether some caller in that process lately read the same squares or parts: an area, never who. I see no cheap repair; it belongs in `docs/THREAT_MODEL.md` as accepted.

### L3 (LOW): a clean against the wrong database removes files in use

`docs/RUNBOOK.md` says it in bold ("It cannot tell two hosted databases apart"); nothing guards it. A marker object in the bucket holding an id that is stored in the database, compared before any put or delete, would.

### Notes

- N1. `changes.undo` is a write that the gate lets through with a read permission; the real check is in the handler and tested. Any later tool that derives "who may write" from `meta.permission` will be wrong for this one procedure.
- N2. `erp_admin` may insert any row into `platform.finder_changes` (any `by`, `created_at`, `undo_of`). The record is append-only, not unforgeable, for SQL run as that role.
- N3. The import and the clean leave no audit row; only `updated_at`, `cleaned_at` and the workflow's log say that files were written or removed.
- N4. `activate` takes the release in use inside its own transaction as the expected one, not the one the staff member saw. `changed_since` therefore only catches two switches within milliseconds.
- N5. `docs/contracts/tenancy.md` 1.7 still says `erp_admin` may execute every `platform_api` function; `put` and `clean` now refuse it inside. Recorded in `docs/DECISIONS.md` only.

---

## 2. The workflow `.github/workflows/finder-catalogue.yml`

What holds: triggers are `workflow_dispatch` and `schedule` only; `permissions: contents: read`; the job runs on `refs/heads/main` only; secrets are in the `env` of two `run` steps only, never of an action; inputs reach the shell as variables; without all four secrets the first step names the missing ones and every other step is skipped; `concurrency` with no cancel; `timeout-minutes: 300`; no artifact; what is printed carries error codes or text with addresses removed; nothing in it activates a release, and `ready` is written only after every file of every open country was seen in the store with its size and SHA-256.

### W1 (MEDIUM): the three actions are pinned to a tag, not to a commit

`:65` `actions/checkout@v4`, `:68` `pnpm/action-setup@v4`, `:71` `actions/setup-node@v4`. `tools/finder/test/workflow.test.ts:245` holds them to "the same versions as ci.yml", which are tags too. A tag can be moved; a moved `pnpm/action-setup` can leave a changed `pnpm` or `node` on the path, and the next step runs it with the bucket key and the database address. Repair: full commit ids with the version as a comment, here and in `ci.yml` (whose `migrate` job has the same exposure today), and the test compares ids.

### W2 (LOW): one executable is fetched at run time without a pin

`tools/finder/release.mjs:296`: `await ask('install httpfs; load httpfs');` DuckDB downloads the extension from its own server and checks its own signature; the repository pins neither version nor hash. Everything else that runs comes from the lockfile with integrity hashes (the DuckDB binary included; `onlyBuiltDependencies` allows `esbuild` alone). Repair that removes it: download the 16 files with `fetch` into the work folder and read them from disk, so no extension is loaded. With M1 repaired this is small.

### W3 (LOW): text of the release reaches the log and the summary unchanged

- `release.mjs:362` and `:435` print `${name}: ...` where `name` is the last part of a key from the publisher's bucket list (`measure.mjs:77`, `[^<]+\.parquet`). A key whose name begins with `::` is read by the runner as a workflow command.
- `places-import.mjs:228`: `ATTENTION: the import failed: ${why}`; `why` can quote a place id of the release (up to 200 characters, for example from `squares.mjs:241`), and it goes into `$GITHUB_STEP_SUMMARY` as Markdown. Dataset and category names pass through `plain()`, `why` does not.
- `release.mjs:227` (`primary ?? '(none)'`) and `:406` (`s.dataset ?? '(none)'`) have no length limit; the 50 most frequent go into `platform.finder_catalogues.measured` and into the summary.

Repair: `plain()` and a cut of about 100 characters on all three, and refuse a file name that is not `[A-Za-z0-9._-]+`.

### Notes

- N6. `cache: pnpm` restores a cache into the job that holds the secrets. Only a run on `main` can write that cache, and pnpm checks its store, so the risk is small; a monthly job does not need the cache.
- N7. No GitHub environment protects the secrets; the track's own threat-model row says so. Nothing to add.
- N8. A run with some secrets missing, and a run where countries are missing, both end green. A scheduled workflow is switched off by GitHub after 60 days without activity in the repository. Somebody must read the summary each month.

---

## 3. The reader and packer, and their input

What holds: no archive is unpacked, so there is no member path; every bucket key is built from checked names (`format.ts`, checked again in `store.mjs`); values reach PostgreSQL and DuckDB as parameters; the only text built into DuckDB SQL is file names and country codes, quoted by `text()` with pattern characters escaped (`release.mjs:152`), and countries are checked first; `autoinstall_known_extensions` is off; a file is at most 4 MiB unpacked on both sides, and the app unpacks with `maxOutputLength`; a field of a place is cut at 200 characters (site 500), control characters and every `@` are removed; DuckDB has 2 GB and a 10 minute limit per file. Every overflow I could construct ends the import with the release still `importing`.

- **Bounds are applied late (LOW, R1).** `copySql` copies whole values (`names."primary"`, `websites`, `geometry::VARCHAR`), and the 2,000 character limit of `place.mjs` applies only after a row was turned into JSON and parsed in Node. A tile of zoom 14 with millions of rows is read into memory in one query (`release.mjs:496`). Both only stop the import. Cheap hardening: `left(..., 2000)` and list slices in `copySql`.
- **The "20 real kills" (NOTE, R2).** `autobuild/kpi.json` KLF13b: the 20 `SIGKILL`s fell at three points (`row` 8, `entry-removed` 3, `square-before` 9), on an invented release, a folder in place of the bucket, and without DuckDB. Every one of the 20 named points is covered only by the simulated kill of `tools/finder/test/import-crash.test.ts` (the store starts to throw and the connection is closed). The claim is true as measured and narrower than it reads.
- **Atomic publish.** There is no manifest file; the row is the manifest. Files first, `index.json.gz` last per country, the country's entry after it, `ready` after a check of every file. The app verifies files against the index while reading, not before activation, and not the index itself (M2).
- **Norway's register.** Only through `egress()` with a policy of one host, no redirect, 5 s, 262,144 bytes. What leaves: the organisation number, or the name and postal code, of one business; no tenant id. Nothing is stored; errors are swallowed. Nothing calls it yet, and it was never run against the real register (39.TLFC-3, the track's own item).
- **For the track that reads websites (NOTE, R3).** `place.mjs:60` keeps a site whose host only "has a dot": `http://169.254.169.254/` and `http://10.0.0.5/` pass. The fetch must go through the egress door's address checks.

---

## 4. Checks and frozen things

`git diff origin/main...9cde6b792 -- tools/checks .github vitest.config.ts tools/contract-frozen.json test/contract 'packages/*/test/contract' autobuild/ab.mjs autobuild/coord.mjs .dependency-cruiser.cjs tools/accept` shows 8 files: the new workflow, six new fixture files, and `tools/checks/pins.mjs`. Nothing else in that list changed. No changed file is named in `tools/contract-frozen.json`.

`tools/checks/pins.mjs`, 11 lines added and 1 replaced:

1. Three lines in `allowedMajor`: a two-line comment and `'@duckdb/node-api': '2',`.
2. A blank line, a two-line comment, and `const exactForms = { '@duckdb/node-api': /^\d+\.\d+\.\d+-r\.\d+$/, };` (three lines).
3. In the loop over the catalog, `if (!exact.test(ver)) ...` became `const form = Object.hasOwn(exactForms, name) ? exactForms[name] : exact;` and `if (!form.test(ver)) ...`.

It is a widening for exactly one package name, to one anchored form `x.y.z-r.n`. No range passes: `^2.0.1-r.1` fails (fixture `duckdb-range`), and a suffix on any other package fails (fixture `suffix-elsewhere`). The form replaces the plain one for that package, so `2.0.1` would fail too. I ran all three.

Existing test files changed, each additive; I found no removed test, no `.skip` or `.only`, no raised timeout and no loosened expectation in the range:

- `packages/api-contract-admin/test/contract.test.ts`: the group `finder` and `advertising.read` added to the expected lists; one new case on the two new permissions.
- `packages/db/test/platform/staff-roles.test.ts`: runs the grant of 3901 after 1201 and 1205; expected versions 3 become 4 and the length sums count the new names; two new cases.
- `packages/db/test/client-role.extras.json`: one line, `EXECUTE on platform_api.finder_catalogue_active`.
- `packages/server-admin/test/coverage.test.ts`: `advertising.manage` added to the permissions `support` lacks.
- `packages/server-admin/test/gate/gate.test.ts`: the four procedure names added to the expected list.
- `packages/server-admin/test/overrides/no-record-data.test.ts`: inputs for the four procedures; expects 404 from the two writes and success from the two lists.
- `packages/server/test/isolation-inputs/definer-functions.ts`, `platform-api.ts`, `types.ts`: inputs for the four functions; a new argument type `bigint`.
- `packages/server/test/isolation/client-functions.test.ts`: `finder_catalogue_active` on the surface (CF-8); the three writers added to the pinned list of functions the client may not run; `bigint`; one more assertion.
- `packages/server/test/isolation/definer-temp-types.test.ts`: `bigint` in three tables.

`docs/acceptance/suites.json` changed in time and log tail only (190 passed before and after).

---

## 5. Licences and data rights

New dependencies:

| Package | Version | Licence | Where |
| --- | --- | --- | --- |
| `@duckdb/node-api` | 2.0.1-r.1 | MIT | root `devDependencies`, used in `tools/` only (`tools/finder/test/duckdb-only-tools.test.ts` holds that) |
| `@duckdb/node-bindings` and eight platform packages | 2.0.1-r.1 | MIT | transitive; prebuilt binaries, integrity in the lockfile |
| `@erp/einvoice` | workspace | own | new dependency of `packages/server` (check digit of a Norwegian number) |

`detect-libc` 2.1.2 (Apache-2.0) is named by the bindings and was in the lockfile already. I did not read the licence files of the packages themselves (no `node_modules` in the review tree); the names above are from the registry metadata as I know it and from the track's own record.

Copied files: the three licence texts, `tools/finder/categories.json` (keys from the publisher's taxonomy) and `tools/finder/measured/taxonomy.json` are in `THIRD_PARTY.md`. `tools/finder/measured/places.json` (dataset names, counts and the Parquet schema of the same release) is not; one line would make the table complete (NOTE).

Sources, as the track records them:

- **Overture Maps, theme "places": CDLA-Permissive-2.0.** Commercial use allowed, no share-alike; whoever shares the data makes the licence text available.
- **Rows from Foursquare: Apache-2.0** with a notice to keep whole; it is quoted in `THIRD_PARTY.md`.
- **AllThePlaces: CC0**, left out in code (`place.mjs:89`, whatever the list says).
- **Brreg: NLOD 2.0.** Attribution; commercial use allowed; nothing is stored.

**None of these licences forbids selling access to tenants.** The licence field of the rows, as measured on release 2026-12-16.0 (`tools/finder/measured/places.json`), agrees with `tools/finder/datasets.json` for all 14 datasets. I could not read the publisher's attribution page myself, so the licences of the eight smaller datasets rest on the track's reading of 23 December 2026 and on that row field.

### D1 (MEDIUM): nothing can take a business out of the catalogue

`docs/design/part-39.md` 6.3 treats every place as personal data ("We treat all as if they were") and item 39-4 promises a public page that says "how to be removed". The import has no list of places to leave out, a file of a release cannot be edited (its hash is in the index), and the next monthly release brings the place back. The stop list of later tracks prevents a letter; it does not remove the name, street, telephone number and position (to 11 cm, `squares.mjs:47`) of a sole trader from what tenants are shown.

Smallest repair: a platform list of removed place ids that the import drops (a new reason in the report) and the reader filters in `page`, so a removal holds at once and in every later release. Before places are shown to a customer.

### D2 (LOW): the import decides by the name of a dataset, not by the licence of the row

`release.mjs:174` copies `s.dataset` only. If a later release puts a known dataset under another licence, the import keeps taking it. Repair: copy `s.license` too, and drop and count a row whose licence is not the one `datasets.json` names.

### Notes

- N9. No natural persons: the code cannot tell, and does not try. E-mail addresses and every `@` are removed; names, streets and telephone numbers are kept as published. The design leaves whether the public notice is enough for one-person businesses to the lawyer (6.3).
- N10. The credits page (39.TLFC-4) is not built; it is the condition of CDLA and of the Foursquare notice once places are shown.

---

## 6. The deploy line

"A merge runs the platform migrations 3900 and 3901; no hosted app needs a new variable; no start-up check": **confirmed.**

- `origin/main` has no migration numbered 39xx in any folder; its highest platform file is `3800_tenant_restore_runs.sql`. I did not look at other unmerged branches.
- Both files only add: two tables, two indexes, four functions, grants, and two `update staff.roles` statements that add permission names. Those two statements change nothing on a second run (tested in `staff-roles.test.ts`). The `create` statements have no `if not exists`; the runner applies a file once, in one transaction, and refuses a changed file. No `create index concurrently` is used.
- The only new variables are `FINDER_S3_*`, read in `tools/finder/store.mjs` and the workflow; no file under `packages/` or `apps/` reads them. The reader uses the app's existing file store and platform connection. The register lookup uses the existing egress gate with no new setting. No start-up validation was added.
- One effect of the merge worth knowing: 3901 gives the seeded `owner` role `advertising.read` and `advertising.manage` and `support` `advertising.read`, and raises the version of both rows.

---

## Repairs, by when

Before 39.TLFC-1 (the secrets are set and the import first runs): **M1** (a role of its own for the import), **M3** (the import refuses a key that reaches `t/`), **W1** (actions pinned to commit ids).
Before a release is put in use for tenants: **M2** (the index is checked against the row).
Before places are shown to a customer: **D1** (removal list).

## Not checked

- No test, `pnpm verify`, migration or server was run; the track's figures (63,080 tests, KLF13, K1) are taken from its reports.
- Nothing against a real bucket, a hosted database, GitHub Actions or `data.brreg.no`.
- The IAM policies themselves (they do not exist yet).
- The licence texts inside the new npm packages, and the publisher's attribution page.
- `country-index.mjs`, `squares.mjs` and `area.ts` line by line; the correctness of counts and pages; the 15,000 lines of measured data and the category lists.
- `tools/kpi/finder-catalogue*.{mjs,ts}`, `tools/finder/invented`, and the new test files beyond the crash test and the workflow test.
- Migration numbers on other unmerged branches; the documents `ARCHITECTURE.md`, `HOWTO.md`, `KPI_LOG.md` beyond a skim.
- The behaviour of DuckDB's extension signature check, which I state from knowledge, not from a run.

The review tree is a detached git worktree at `/tmp/claude-0/s/270679771557/scratchpad/tlfc-review`; no tracked file was changed.
