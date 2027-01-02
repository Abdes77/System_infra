# TWS3S02 · Six tables, the feature key, and the one write without an audit row

## Outcome

The six tables of the track exist, each closed to other tenants, known to the restore, the export and the purge, and with the rules no caller may forget written into the database. `sites.tracking` exists and is off. `insertBeacon` of `@erp/db` writes page views into the working table, asks the visitor's row under a lock while it does, and can do nothing else; the frozen contract names it with the reason.

## Read

- autobuild/SPEC.md, Q45.301, Q45.305, Q45.310, "Contracts" (`packages/db`, Locks), "Frozen clauses changed"; docs/HOWTO.md: "Add a tenant table", "Add a migration", "Add a feature key"
- packages/db/migrations/tenant/4502_sites.sql (the head: rules all triggers share), 4506_site_outcomes.sql, 4508_site_flags.sql
- packages/db/test/sites-tables.test.ts and tenant-rows.ts near line 1419; packages/db/src/tenant-tables.ts lines 250 to 310; packages/db/src/schema/tenant.ts (the site tables); packages/db/test/client-role.extras.json (its last lines)
- packages/server-admin/src/lifecycle/export-columns.ts near lines 221, `COLUMNS_LEFT_OUT`, `EXPORT_RULE`
- docs/contracts/tenancy.md 1.5, 2, 5.1 to 5.4; docs/HOWTO.md, "How to change a frozen contract"
- packages/db/src/write-path.ts from `runOutboxTransaction` on, index.ts; packages/db/test/write-path/exports.test.ts, tenant/seams.test.ts, reporting-cap.test.ts
- the pinned lists: packages/api-contract/test/contract.test.ts lines 219 and 342, packages/db/test/tenant-tables.test.ts lines 14 to 28 and 140 to 175, packages/server-admin/test/export-delete/export-delete.test.ts near line 89

## Owns

- packages/db/migrations/tenant/4520_site_visitors.sql, 4521_site_consents.sql, 4522_site_beacons.sql, 4523_site_visits.sql, 4524_site_days.sql, 4525_site_steps.sql (new)
- one line each, or one entry: packages/db/src/tenant-tables.ts, src/schema/tenant.ts, test/tenant-rows.ts, test/client-role.extras.json, packages/server-admin/src/lifecycle/export-columns.ts, packages/config/src/feature-keys.ts and features.ts (after `sites.edit`)
- packages/db/src/site-beacons.ts (new; or a section of write-path.ts, whichever the scan of exports.test.ts keeps true with the smaller change), src/index.ts (one export)
- packages/db/test/ site-visits-tables.test.ts, write-path/site-beacons.test.ts (new), write-path/exports.test.ts (the name with its reason)
- the pinned lists named above, each with its reason: the feature key in contract.test.ts (list and title), five `keep` and one `transient` more, `site_beacons` left out of the archive
- **frozen:** docs/contracts/tenancy.md, clause 5.1 (one exception); tools/contract-frozen.json (written by `pnpm contract:record`); docs/DECISIONS.md (end)

## Interfaces

Columns, keys and restore kinds are the table of Q45.301. On top of it:

1. **Checks in the database**: lengths of every text; `token_hash` 64 hex; `basis`, `kind`, `channel` from their closed lists; `site_visits.outcome` null or one of `lead`, `booking`, `sale`, `signup`, `first_use`, `payment`, `renewal`, `cancelled`; `marketing` only with `statistics` in `site_consents`; `amount_minor` and `currency` both or none; `n >= 0`; `ended_at >= started_at`; `events` an array of at most 4,000 bytes; `utm`, `stage`, `source` objects and `skipped` an array, each with a limit of bytes.
2. **Indexes** for the questions that will be asked: a visitor by site and hash; visits of a visitor by `started_at`; visits and visitors by age for the cleaning; beacons by `at`; steps by subject; days by site and day.
3. **Triggers** (pattern of 4508; the function is in `tenant_fn`, `security invoker`, `erp_migrator` passes for the purge): `site_consents` takes inserts, refuses updates, and deletions of rows younger than 25 months; `site_beacons` refuses updates. The clock is the database's.
4. No foreign key from visits, beacons or steps to `site_visitors`: a withdrawal deletes in its own order, and a beacon of a visitor who is gone is dropped by the fold.
5. `site_beacons` is `transient` and so not in the export; `token_hash` goes into `COLUMNS_LEFT_OUT` with its reason. The other five tables are exported.
6. **`insertBeacon(db, rows)`**: 1 to 500 rows `{ siteId, visitorId, versionId, pageKey, at, events, whole: Source | null, cut: Source | null }`, one constant statement: `insert into tenant.site_beacons … select … from the rows join tenant.site_visitors v … for share of v`. A row whose visitor is gone, or is of another site, is not written; the source is `case when v.marketing then coalesce(whole, cut) else cut end`, read under the lock: somebody who said yes to advertising a second ago, while the reader's copy still says no, sent only a cut one, and that is kept instead of nothing. It answers how many it wrote. The ids are made inside with `newId()`, the tenant is the transaction's; no callback, no transaction handed out. A malformed row is a `TypeError` that names the member and never the value, before anything is opened. No audit row, no outbox row, no pointer, no change-feed row; the cap on a tenant's work, the time limits and the note that the database was written to hold, for they lie in `runWriteTransaction`.
7. **The clause.** Into the exceptions of 5.1, after `failEvent`: `insertBeacon(db, rows)` (track TWS3), which reads and locks for share the rows of `tenant.site_visitors` its rows name, inserts at most 500 rows into `tenant.site_beacons` and changes nothing else, writes no audit row and no event, because a page view is a working row that lives at most 25 hours; what is made of the rows is written by `commitChange`. No other word of the file. `pnpm contract:record` prints the `CONTRACT` line, with `review: autobuild/reports/TWS3S02.review.md`.
8. The feature: `sites.tracking`, "The consent question, visits and their figures on websites; needs sites.core; off unless granted".

## Done when

- `pnpm db:migrate` runs twice; `pnpm test packages/db/test/site-visits-tables.test.ts packages/db/test/tenant-tables.test.ts packages/db/test/contract packages/server/test/export packages/server-admin/test/export-delete packages/api-contract/test/contract.test.ts` passes: the factory row of each table as `erp_client`, each check and trigger with a value on both sides of its border, two tenants with a site, a visitor and a day of the very same ids that never reach each other's rows, and `tenant_fn.purge_tenant`, which deletes a tenant with rows in all six tables and nothing of its neighbour.
- `pnpm test packages/db/test/write-path packages/db/test/tenant packages/db/test/security packages/db/test/reporting-cap.test.ts` passes. site-beacons.test.ts: after the call the audit log, both outbox tables, `jobs.due` and `feed.ticks` have exactly as many rows of the tenant as before; a handle that is not from `getTenantDb`, and a reporting handle, are refused; a withdrawal that holds the visitor's row while the beacon waits: 0 rows after a deletion, the cut source after advertising was taken back; advertising on and only a cut source given: the cut one; none given: null; a visitor of the neighbour and of another site: 0 rows; 0 and 501 rows; two at once; no deadlock.
- `node tools/checks/migrations.mjs`, `node tools/checks/feature-keys.mjs`, `node tools/checks/frozen.mjs` exit 0. exports.test.ts still scans every file and fails when a second function is added (try it, take it out again).
- `git grep -n` for further lists this step makes red (a table, a key) was made once more; what was found stands in the report.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass.

## Lines for docs/DECISIONS.md

- `site_visits` and `site_days` are kept at a restore, against the design's "the rest restore": a restored visit would bring back what a person had taken back.
- one table of day sums with `kind` and `ref` instead of a column a figure: a new kind of event needs no migration.
- `site_visitors.scripted` says whether our script gave the answer: a visitor without script never sends a page view, and must not be taken for a lost one.
- `site_visitors.stage` holds the stage by the id of a test, for a visitor can be in several.
- the `CONTRACT` line, and: page views are written without an audit row by `insertBeacon` alone: one audit row a view would be 10 million rows a day kept for seven years, and a view is no change of the company's data. It reads the visitor's row under a lock, so that a consent taken back a second ago holds. The fold writes one audit row for all it makes of them.

## For the reviewer

You did not see the work and try to break it. As `erp_client` in a tenant context: change or delete a consent; write a row with a site of the neighbour; read a row with no tenant set. Compare the list of tables in every registration with the migration files yourself. Is there a text column a stranger could fill without a limit?

This step also changes the contract of tenant isolation. Try to write into another table, another tenant, for a visitor who is gone, or with the whole address of somebody without advertising through `insertBeacon`. Read the sentence of the contract against the code word for word. Is there any function here that sees more than one company? **The review report lists each changed frozen file by its full path** (`docs/contracts/tenancy.md`); the check at the acceptance reads that. S17's review reads it once more on Fable.

## Out of scope

Any other code that reads or writes the tables: who calls `insertBeacon` (S07), what the fold and the cleaning do (S09, S11).

## Do not change

packages/server/src/images/**, packages/server/src/knowledge/**, packages/server/src/auth/**, packages/server/src/middleware/stage.ts, packages/server/src/sites/door/** (but what "Owns" names), tools/kpi/sites.mjs, tools/build/site-script.mjs, packages/site/**, every clause of docs/contracts/** but tenancy.md 5.1: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. TWS1 (steps S11 to S13) and TWS8 (forms) are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- **Never start `pnpm verify`, as builder or as reviewer.** "Keep `pnpm verify` passing" in your instructions means: break nothing it checks. The orchestrator runs it once, after the review.
- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of autobuild/reports/TWS3S01.md names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S02: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.
- The reviewer runs the step's tests, follows each new function to all its callers, and lists what was run and what was only read. If anything outside autobuild/ and docs/ was changed, the first line of the review report says so.

## After the review

Run once by the orchestrator after the review ended, on the final code (autobuild/SPEC.md, "Gates"): `bash autobuild/handoff/TWS3/after-review.sh TWS3S02`. **Neither builder nor reviewer runs these or writes their line `Verify: …`**; of the tests of other packages they run what their change can reach.

  - `pnpm verify`
