# TLFCS22 · Repair: the import with little power, and removals honoured

A repair after the run was archived, asked for by the chain session on 24 December 2026 (the second reading, points M1, M3, W1, D1 and the low ones). `autobuild/ab.mjs` does not run it: the track session commits. The database part is TLFCS21 (`autobuild/archive/TLFC/steps/TLFCS21.md`, "The database"): build against exactly the names written there.

## Outcome

The monthly job holds an address that can only note a release, and a bucket key that is proven not to reach a tenant's file. A removed business never enters a release. A clean cannot remove the files of another database.

## What to build

1. **Its own address (M1).** The import and the clean sign in with `FINDER_IMPORT_DATABASE_URL` (role `erp_finder_import`, direct address) when it is set. On a hosted run it is the only way: `APP_ENV=production` with that variable missing is refused, and no owner's address is asked for, read or passed on, neither for the platform nor for a tenant database. Local use stays as it is (`--target`, the local set). The rules that pair bucket and database hold for the new variable too. An address that signs in as another role than `erp_finder_import` is refused on a hosted run (`session_user`): the owner's address put there by mistake must not work. The workflow has the secret `FINDER_IMPORT_DATABASE_URL` in place of `MIGRATOR_PLATFORM_DATABASE_URL`, given only to the steps that need it.
2. **The key is probed (M3).** Before anything is read or written, a run with a bucket asks with its own key: list under `t/` (one key at most), and read the canary `t/finder-canary`. Any answer but a refusal (403, `AccessDenied`) ends the run with a clear error that names no bucket, key or tenant file: a list that is answered, also an empty one; the canary read or answered 404 (a key that may list); a network error is an error too. Both for import and clean, not for a dry run that opens no store. Never write under `t/`. A key that may read but not list gets 403 for a file that is not there, so the canary must exist: docs/HUMAN_TODO.md 39.TLFC-1 says how to put it there once with the app's key. Check first that nothing in the repository takes a file directly under `t/` for a tenant's (the removal of tenants, backups, counts, restore); if something does, choose another name under `t/` that nothing touches and say so.
3. **Removals (D1).** A listed place never enters a release: `place_id` is the id of the row, `source` with `record_id` is matched against every entry of the row's `sources` (look at the real column: `record_id` beside `dataset`). The list is read once at the start of a run, under the lock. The report counts them as a reason of their own (`removed`), and the sums still hold. A run that goes on after a crash with a longer list writes what changed (the hashes tell). SQL that counts what is dropped must agree with `place.mjs`, as TLFCS10 proved for the other reasons. "Same release, same bytes" now reads "same release and same list"; correct the comment that says it.
4. **The bucket belongs to one database.** The marker `p/finder/database.json` holds `finder_database_id()`. The import writes it when it is not there and the catalogue's folder is empty; a marker of another database, or files without a marker, end an import before it writes and a clean before it marks or removes anything. The clean never writes the marker. The key pattern of the store takes exactly this one name besides the releases, and no `removeRelease` can touch it. Say what this does not see (a copy of the database has the same id).
5. **Low points.** Each is repaired if small, else a line in autobuild/FINDINGS.md (`TLFC-F6` and on) with the reason:
   - `install httpfs` takes an executable from the network at run time: pin what is loaded. Find out what DuckDB checks itself (signature, version of the engine) and add what is missing, for instance the expected extension version or hash compared before `load`; or take it from a package with an allowed licence. Nothing unpinned is loaded.
   - names of files, ids, categories and datasets from the release reach the log, the step summary and `finder_catalogues.measured`: one bounding and cleaning function for all three (length, characters, number of entries), used at every place; also GitHub's own command lines (`::`) must not come out of a name.
   - the licence field of each row (`sources[].license`, look at the real column of release 2026-12-16.0 in docs/research/finder-places.md or by its schema): a row whose licence is given and is not the one `datasets.json` has for its dataset is left out and counted under a reason of its own. First see on the real release what the field holds (metadata and a small sample, at most a few minutes; nothing kept); a rule that would drop most rows because of another spelling is wrong: map the spellings that mean the same licence, each named.
6. **The actions (W1).** The three actions of this workflow are pinned to full commit ids, each written `uses: <owner>/<repo>@<id> # vX.Y.Z`:
   - `actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0`
   - `actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0`
   - `pnpm/action-setup@b906affcce14559ad1aafd4ab0e942779e9f58b1 # v4.3.0`

   They are the commits `@v4` stood for on 24 December 2026: read by the chain session from the actions' tags, and the same three stand in the logs of this repository's successful runs of that day (run 51502684644). One comment line above the first says so. A test holds the rule: every `uses:` of this file has 40 hex digits and a version comment, none an `@v` tag. `ci.yml` is not changed.

## Documents

docs/RUNBOOK.md (the section of the catalogue: the new variable, the refusals and what to do, how to remove a business and what happens when, the marker), docs/HUMAN_TODO.md 39.TLFC-1, 1b, 2 (role made with the SQL that TLFCS21's function needs, as the owner of the database; the new secret's name; the exact IAM policy of the import's key as JSON; the canary; the fallback `StringLikeIfExists` is gone, since such a key is now refused; 39.TLFC-4: how a business asks to be removed and which procedure staff use), `.env.example`, the head comment of the workflow. Added or changed lines of this track only.

## Tests

- The fake bucket both ways: a key that may list `t/`, one that may read the canary, one that gets 404, one refused on both (goes on); nothing was written before the refusal. Marker: empty bucket, own, foreign, missing beside files; for import and clean. Removals by id and by source, a longer list on the second run, sums. Hosted run with the owner's address, with the variable missing, with the right role. A name made of control characters, `::set-output`, Markdown and 100,000 characters.
- The whole import once signed in as `erp_finder_import` for real, on a database of its own, crash points included.
- `tools/kpi/finder-catalogue.mjs --only kill` still works with what you changed (a short trial; the track session runs the measurement).

## Rules

- The rules of this track (any other brief of this folder, "Rules of this track") hold. Existing tests are not weakened. No real bucket, no hosted database; the real release only as point 5 says.
- Owns: `tools/finder/**`, `tools/kpi/finder-catalogue*` where the import forces it, `.github/workflows/finder-catalogue.yml`, `package.json` only if the command's line must change, docs/RUNBOOK.md, docs/HUMAN_TODO.md, docs/research/finder-places.md, `.env.example`, autobuild/FINDINGS.md. TLFCS21 owns `packages/**` and works beside you: needs there go into your report. Decision lines into `.tmp/decisions/TLFCS22.md`.
- Commands: `pnpm test tools/finder tools/kpi/test/finder-catalogue.test.ts`, `node tools/checks/env-example.mjs`, `pnpm check:licences`, biome, the three phases. The full verify runs once for both steps, started by the track session.
- Report: `autobuild/archive/TLFC/reports/TLFCS22.md`, first line `STATUS: DONE` or `STATUS: BLOCKED`, with `Verify: shared run, see below`, what each test proves, deviations, what is not verified.

## For the reviewer

You did not see the work. Run the tests, then try to break it: a key that reaches a tenant's file and still passes the probe; the owner's address in the new variable; a removed place that comes back (another id, a second source, a resumed run); a clean against a foreign or a missing marker; a name of the release that speaks to GitHub's runner. Follow each changed function to ALL its callers. List what you ran and what you read.
