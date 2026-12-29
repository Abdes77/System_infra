STATUS: DONE

# TLFCS22: the import with little power, and removals honoured

Verify: shared run, see below
The full `pnpm verify` runs once for TLFCS21 and TLFCS22, started by the track session. It was not run by this step.

## Built

1. **Its own address (M1).** `places-import.mjs` signs in with `FINDER_IMPORT_DATABASE_URL` and refuses any `session_user` but `erp_finder_import`. In production, with a bucket, or with a database that is not on this machine there is no other way. (Corrected by TLFCS23:) in production, with a bucket, or once `FINDER_IMPORT_DATABASE_URL` is set, no `MIGRATOR_*`, `PLATFORM_*` or `TENANT_*` address is read. Without any of the three they are read, to see whether the host is this machine; if it is not, the run is refused and the address is never opened. The workflow has the new secret, in the check and the command only.
2. **The key is probed (M3).** `store.proveLimits()`, before the lock, the row and any file: list under `t/`, list without a prefix, read `t/finder-canary`. Only 403 `AccessDenied` lets it go on.
3. **Removals (D1).** `removals.mjs`; `toPlace` has the reason `removed`. Read once under the lock.
4. **The marker.** `bucket-owner.mjs`, `p/finder/database.json`; the bucket keeps the first one (`IfNoneMatch: *`).
5. **Low points.** `httpfs.mjs` (SHA-256 of the file by platform, compared before `load`; DuckDB's own install and load are off), `names.mjs` (one function for log, summary and row), the reason `licence`.
6. **The actions (W1).** The three commit ids, with their comment and a test.

Documents: docs/RUNBOOK.md, docs/HUMAN_TODO.md (39.TLFC-1, 1b, 2, 4), `.env.example`, docs/research/finder-places.md ("Licences in the rows"), autobuild/FINDINGS.md (TLFC-F6, F7), the head of the workflow. Decision lines: `.tmp/decisions/TLFCS22.md`.

## Run

- `pnpm test tools/finder tools/kpi/test/finder-catalogue.test.ts`: `Test Files 20 passed (20)`, `Tests 415 passed (415)`. `tools/finder` once more after the documents: 398 passed, 0 failed.
- `node tools/checks/env-example.mjs`: ok. `pnpm check:licences`: ok, 814 packages. biome: no fixes.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each, on the tree with TLFCS21's files as they were then.
- `node tools/kpi/finder-catalogue.mjs --only kill` as a short trial (2,000 places, readings into a scratch folder): 0 of 67 files differ after 20 kills, 0 times ready too early.
- The real `httpfs` was fetched, compared and loaded once, and read the row count of one file of release 2026-12-16.0; before `loadHttpfs` the same read was refused.

## What each test proves

- `command.test.ts`, "who signs in on a hosted run": the right role works for import, clean and dry run, and a recording environment shows that no owner's address is read; the owner in the new variable is refused with nothing sent; the variable missing is refused in every hosted form.
- `command.test.ts`, "a key that reaches the files of tenants": ten keys (lists, empty list, lists without a prefix, reads, 404, network error, wrong key, wrong clock, wrong bucket, server error) end import and clean with rows, files and report untouched, and the message names no bucket, key or file; a key that is refused goes on; a dry run asks nothing.
- `bucket-owner.test.ts`: marker first, own, foreign (five forms), missing beside files, empty bucket, for import and clean; kills around the first marker; two databases at once.
- `removals.test.ts`: by id, by the first and a later source, under a new id; no file holds the place; the sums; a longer list after a crash changes only that country's files; a country made with a shorter list no longer counts; all 64 sets of six faults, each listed by id, by record and not, counted alike by SQL and `toPlace`; licences; a release without `license` or `record_id` is refused.
- `import-crash.test.ts`: every crash point, now signed in as `erp_finder_import` (one new point, `marked`).
- `names.test.ts`: control characters, `::set-output`, `##[command]`, Markdown, HTML and 100,000 characters, through the function, a Parquet release, the log, errors and arguments.
- `httpfs.test.ts`: another file or an unknown platform is not loaded; the hashes are for the installed engine; no other tool loads it.
- `store.test.ts`: the marker is the one extra key and no `removeRelease` touches it. `workflow.test.ts`: the pinned actions, the secret, no owner's address.

Existing tests changed because the contract did: the variable's name in `command.test.ts` and `workflow.test.ts`; the marker beside the files in `clean.test.ts`; stand-in stores and buckets that answer the new questions; the reader's new options (TLFCS21) and the entry's new field in `import.test.ts`. The test that the actions are those of `ci.yml` now compares the main version in the comment and also asks for the 40 hex digits.

Deviations:

- **A third question to the key**, a list without a prefix: a key with `StringLikeIfExists` is refused under `t/` and on the canary, and could still list every name. Without this question the brief's "such a key is now refused" would not hold.
- **A read answered 403 asks the list for that name** before it counts as a failure. The old text did not know whether a `StringLike` key gets 404 for a missing file; if it gets 403, the import would have ended at its first file now that the fallback is gone.
- `--if-new` with a release that is not new does not probe: it touches no bucket, and an existing test holds that nothing is sent then.
- A clean at an empty bucket without a marker is refused when the database knows releases.
- An entry of a country has a new field, `removals` (a digest of the list), so runs with `--countries` cannot add up to a release that holds a removed place.
- The report has `otherLicences`, so that a new spelling is seen by name. No spelling had to be mapped: in 1.8 million sampled rows each was exactly that of `datasets.json`.

Not verified:

- No real bucket: how S3 answers the three questions and `IfNoneMatch` is proven against stand-ins only. No hosted database: the role was only signed in locally. The workflow was not run.
- The probe cannot see a right to write or delete outside `p/finder/` (TLFC-F6), nor a key that reaches single tenants' folders but not the canary. The marker does not see a copy of the database, which has the same id.
- The `httpfs` hashes of the four platforms besides linux_amd64 were computed from the files downloaded that day; only linux_amd64 was loaded. All five are the files as they were on 24 December 2026, not values the publisher states.
- A file of an earlier, stopped run that a later run no longer needs stays unread in the release's folder (TLFC-F7).
- The whole import of the real release was not run with these changes, so its memory, disk and time with the wider `sources` are not measured; the 300,000-place memory cases pass.
- The DuckDB query in the RUNBOOK for looking up a business's ids was not run in that form.

Skipped: the first live run is item 39.TLFC-1 of docs/HUMAN_TODO.md.

Rule 14: one search of the npm registry for a package with DuckDB's `httpfs`: none that fits. Nothing was copied. Reused: `@aws-sdk/client-s3`, `@duckdb/node-api`, the lock, the store's retry and errors, `packages/db` for the connection.

Needs in `packages/**` (TLFCS21): none.
