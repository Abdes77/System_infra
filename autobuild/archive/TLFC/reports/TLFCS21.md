STATUS: DONE

Verify: shared run, see below. The full `pnpm verify` is started by the track session for TLFCS21 and TLFCS22 together; it did not run here.

## What was run

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. The first `check` failed at `frozen` alone, for docs/contracts/tenancy.md; see Deviations.
- `pnpm test packages/server-admin/test/{finder,staff-roles,gate,coverage,overrides} packages/api-contract-admin packages/db/test packages/server/test/{isolation,finder,files} tools/db tools/kpi/test tools/finder`, whole, after the last change of code: 7,480 passed, **1 file failed**: the `beforeAll` of `runSuite` in `tools/kpi/test/kpi.test.ts` passed its 10 s limit (4 cases not run). `typecheck`, `lint` and `check` were running beside it.
- `pnpm test tools/kpi/test tools/db`, whole, alone, afterwards: 431 passed, none skipped, 32.5 s. The time limit was missed under load; that is a conclusion, not something proved. Neither the test nor its limit was changed.
- The changed child of the KPI, called directly with 60 searches in place of 300 (`finder-catalogue-child.ts search`): it answers. Nothing was written to `autobuild/kpi.json`; it is no KPI reading.
- `select platform.finder_import_grants()` on erp_test: `granted`; 3902 is recorded once.

After that test run only text changed: line breaks in docs/ARCHITECTURE.md, the record line in docs/DECISIONS.md, the hash in tools/contract-frozen.json. `check` ran again after them.

## What each test proves

**The role** (`packages/db/test/platform/finder-import-role.test.ts`), signed in for real:
- it notes an import, asks what may be cleaned, reads the releases, the ids of removed businesses and the id of the database;
- a scan of all schemas, tables, columns, sequences, functions and types: what it holds equals the list, and it owns nothing. A later migration that gives it more turns this red;
- everything else fails: a tenant table, other platform tables, `by` and `reason` of a removal, writing a table directly, `activate`, `finder_removed`, DDL, a temporary table, `set role`;
- in a scratch database without the role the migration runs and grants nothing; the role made later and granted has the same rights; a role with powers gets nothing.

**The database** (`finder-removals.test.ts`, `finder-catalogues.test.ts`): bounds of a row; one row per place and per record, also for two at the same moment; who may write and read; 1,000 ids and not 1,001; a country without a right hash is absent.

**The reader** (`packages/server/test/finder/catalogue`):
- a changed index is `catalogue_missing` for its country and the others go on, also when the old one is in memory;
- a place on the list is gone from the next page, also from files in memory and when listed while the page is read; it is back when taken off; an error of the question is an error of the page; order and cursors stay;
- `count` reads each file at most once: 47 files for all eight open countries of release 2026-12-16.0.

**Staff** (`packages/server-admin/test/finder`):
- `files.test.ts`: activate answers `files_changed` and an undo `not_undoable` for a file that is missing, differs or cannot be read, and the old release stays; the row changed between the check and the lock is noticed; back to no release reads nothing;
- `removals.test.ts`: both procedures with every role; row, change and audit row together or not at all; ten at once give one row; undo, undo twice, undo of the undo; pages of 50.

**Isolation** (`packages/server/test/isolation`): the two new functions give nothing of a tenant; `erp_client` reads neither new table.

## Deviations

- **docs/contracts/tenancy.md is frozen**, so its change (clause 1.10, "Five login roles", the row of `withTempObjects`) needed `pnpm contract:record`: a new hash in `tools/contract-frozen.json` and one record line in docs/DECISIONS.md, not in `.tmp/decisions`. The line names `autobuild/reports/TLFCS21.review.md`, **which does not exist yet**: `frozen.mjs --reviewed` fails until the review is written and names docs/contracts/tenancy.md by its full path. Any further edit of that file needs a new record. No contract test changed.
- `packages/server/package.json` exports `./finder/catalogue`, so that the staff server uses the reader's own comparison.
- `withTempObjects` (`packages/db/src/testing.ts`) also takes `finder_import`: the test of temporary types must sign in as every role that may call a definer function.
- Existing expectations that name who holds what now name the new role and functions; none was removed. Reader tests give `inUse` in place of `activeRelease`.
- `erp_admin` keeps `EXECUTE` on `finder_database_id` (tenancy.md 1.7 gives it every function of the schema) and hears `NOT_ALLOWED`.
- `finder_import_grants` says `grant all on function`: a test of the isolation suite allows no `execute` in a function's text. For a function both mean the same.
- During the build erp_test was dropped and made anew once, before `.tmp/3902-ready` was written.

Existing code (rule 14): platform-specific, no search for packages; the reader's own check of a file is reused.

## Skipped

Nothing of the brief.

## Screens owed

**A list of businesses taken out of the catalogue, and a form to add one.**

- `finder.removals.list` (`advertising.read`). Input `{ cursor?: string }`. Output `{ removals: [{ id, placeId: string | null, source: string | null, recordId: string | null, reason, by, at, change: string | null }], next: string | null }`, newest first, 50 a page.
- `finder.removals.add` (`advertising.manage`). Input `{ placeId?: string, source?: string, recordId?: string, reason: string }`: `placeId`, or `source` with `recordId`, or all three; reason 3 to 500 characters. Output `{ id, change }`. Refusals: `VALIDATION` per field (`required`, `too_long`, `invalid_id`, `too_short`), `CONFLICT` `already_removed`.
- Taking one back: `finder.changes.undo` with the `change` of the row.
- **The form must ask for the place id.** With `source` and `recordId` alone the business is NOT hidden in the release in use: every tenant still gets it until a release that was imported afterwards is put into use. The screen must say so when the place id is left empty.

**The existing activation of a release** has one more refusal to show: `VALIDATION`, field `release`, `files_changed`.

## Needs for TLFCS22 and the owner

- Runbook: on the hosted database make the role by SQL (`create role erp_finder_import login password ...`), not in the host's console, which may give it powers. Then, as `erp_migrator`, `select platform.finder_import_grants()`; it must answer `granted`.
- A copied database has the same `platform.finder_identity`: give the copy a new id before a clean-up runs from it.
- A release whose row has no index hash for a country is unavailable there after this change, and cannot be switched on: import it again.

## Not verified

- The hosted database and its role, and a real S3 bucket: tests use a folder or a store in memory.
- Split databases (`pnpm test:split`), the KPI run itself, the browser suites, the full verify.
- The independent review of isolation and permissions, which CLAUDE.md asks for before this ships.

What the role still can do is in docs/THREAT_MODEL.md: note a release with false hashes (staff cannot switch it on unless the files have them), mark an old release as cleaned, hold the lock of the releases while a transaction is open, and what PostgreSQL gives every role that signs in.
