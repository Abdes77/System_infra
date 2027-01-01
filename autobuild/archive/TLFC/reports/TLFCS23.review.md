VERDICT: PASS

# Review of TLFCS23, parts A and B

Made by a reviewer who did not see the work, on the commit "TLFCS23: built, not yet reviewed". No must was found. Two gaps in how the import tells this machine from another were repaired, four tests that were missing were written, and one typing error in a document was corrected. Migration 3902 was not changed.

## The changed frozen contract file

`docs/contracts/tenancy.md`, clause 1.10 (sha256 7415503bcb8c8f0d103c52ac1f95b4716c7c05694d686047e72980e3fe50e8b9): **accepted.** Read against a real session of `erp_finder_import` on `erp_test` and on `postgres`:

- As the clause says: it reads the catalog, policies, estimated numbers of rows and sizes, and hears who is signed in with `<insufficient privilege>` for the statement; `pg_stats` gives it no row, so no value of a table comes out that way; its own large objects, advisory locks, `NOTIFY` and `do` blocks go; it may set its own password and settings. A temporary table is refused on `erp_test` and taken on `postgres`; nothing can be created in `public` on either.
- Refused: `pg_authid`, `pg_shadow`, files of the server, `copy ... to program`, cancelling somebody else's statement, an extension, a publication, giving itself CREATEDB.
- Not in the clause, and small: it may read the server's settings and the list of locks, and write a message into the log of changes (`pg_logical_emit_message`). None shows a row or a tenant. The clause is not wrong for it; a next change of 1.10 may add them.
- No right, no other clause and no contract test changed.

## Findings

1. **Low, repaired.** `tools/finder/places-import.mjs`, `serversOf`: other spellings of this machine counted as elsewhere, so a bucket together with a local database was let through (the marker in the bucket was then all that stopped it). Tried with the driver: `?host=:5432` (an empty host), `0`, `127.1` (this one was seen before), `2130706433`, `0177.0.0.1` and `0x7f000001` all connect here. The host is now brought to its one spelling by Node's own URL parser first. Test: nine rows more in "take the host from where the driver takes it".
2. **Low, repaired.** The same place: a pooler given as `?host=...-pooler...` or in `PGHOST` was not refused, because `connect` looks at the address alone. Through a pooler the lock of the import does not hold. Test: "name no host when the database cannot be reached or is a pooler".
3. **Low, tests that were missing, written.** With these guards taken out no test turned red; now one does for each: a change of kind `catalogue` without `content` is `not_undoable` (`changes.test.ts`); the undo of an undo of a removal while the business is on the list again, in part or with another record, is `changed_since` and writes nothing (`removals.test.ts`); a place on the edge of a square is found, also by the unrounded position (`holds-place.test.ts`).
4. **Low, test written.** Two sessions at once: an `add` of all three ids waits for an open `add` of the record alone and completes its row; an undo waits for an open completion and is `changed_since` (`removals.test.ts`). The code was right. Without the table lock of `finder_removal_add` the test is red.
5. **Trivial, repaired.** `docs/THREAT_MODEL.md`, row "Catalogue import": a sentence began with a small letter.
6. **Low, open.** The bound of `measured` is tight in the extreme: eight countries, each with 150 names of 100 characters of 4 bytes, make 504,472 of 524,288 bytes; nine would make 567,531 and be refused. Real releases make 1 % of the bound, and nine real countries fit easily. Whoever opens a ninth country decides whether to raise it.
7. **Low, open.** Whoever holds the import's address can fill the table to 120 rows, and then no new release can be noted until erp_migrator removes rows; the runbook's statement removes only cleaned ones. THREAT_MODEL and the runbook tell of the filling. It cannot reach the release in use.
8. **Low, open.** The alert closes when the process that asks has no bucket configured. The admin app and the staff worker must therefore have the same `FILES_S3_*`; HUMAN_TODO 2.10 and 5.T03-1 say so. With one of them missing it, the alert would open and close by turns.
9. **Note.** In `listRemovals` the condition "not undone" changes no answer that can come about: when a row is there again, a newer change that is not undone always names it. Taken out, no test is red and none can be written; it does no harm.

## Point by point

- **S2, S3: the questions stay questions.** Read at AWS: "How to prevent object overwrites with conditional writes", "How to perform conditional deletes", DeleteObject, ListObjectVersions.
  - `If-None-Match: *` needs `s3:PutObject`, of which AWS says that it "enables the caller to check for the presence of objects"; `If-Match: *` needs `s3:DeleteObject`; the list of versions needs `s3:ListBucketVersions`. That the right is looked at before the condition is not a sentence there, but another order would tell somebody without the right whether a file is there. A 501 is not documented for either on a general purpose bucket.
  - AWS gives both 412 and "Not Found" for a delete of what is not there; the code takes both as "may delete". A delete whose condition fails is refused, so no delete marker is made.
  - Without the canary a key that may write puts it there and the run ends. No answer touches a tenant's file: both names lie directly under `t/`, those of tenants in `t/<uuid>/`.
  - Were the plausible reading wrong, every first import would end with "may write among tenants' files", with nothing harmed; the hand check of 39.TLFC-1 asks the same with the same key before the first run, so a person sees it there. That is safer than leaving the question out.
  - The policy in HUMAN_TODO gives none of the seven rights, so it is refused each; the stand-in decides by the policy's own text.
  - With the real SDK client and a stand-in for the network: the seven requests go out with `if-none-match: *` and `if-match: *`; a 403 `AccessDenied` in S3's XML passes; 200, 204, 404, 409, 412, 501, a wrong signature and a missing bucket each end the run.
- **S1.** No bucket: nothing told; 403, 404 of the bucket, 503 and no answer: an error, the alert stays as it was; there again: closed. Asked at most once an hour, 5 seconds at most, last of the rules.
- **S4.** Both commands and their bodies are those of GitHub's REST documentation (`PUT .../environments/{name}` with `deployment_branch_policy`, of whose two members exactly one is true; `POST .../deployment-branch-policies` with `name` and `type`; the list answers `branch_policies[].name`). No document still tells anybody to make them secrets of the repository.
- **S5.** The driver's order was read in `postgres` 4.2.0: `?host=`, the address, `PGHOST`, `localhost`. See 1 and 2.
- **S6.** Worked out with the import's own `names.mjs`: eight countries with full figures make 2,184 bytes of `countries`; see 6 for `measured`. A release that has its row is noted with a full table, also when it was cleaned; a resumed run keeps no more than a whole one.
- **S7.** Each of the five revokes taken out turns the test red; granted, refused and granted again is in the test.
- **S9, S10.** Completing, undo, undo of the undo, two rows and two sessions; a release noted anew between list and activate, between the check and the lock, and before an undo: right.
- **S8.** Ids with capitals are refused; positions on an edge are found.
- **S11.** Above. **S12, S13, S14** and the words: read, no finding.

## Faults planted

68, one at a time, each put back at once. Of 45 in code and workflow 40 turned a test red at once; four more do since the tests of finding 3, and the last is finding 9. All 16 in the functions of 3902 (planted in `erp_test`, then put back from the file) and all 5 revokes of the grants function were red, and so were both of my own repairs when taken out.

## Callers followed

- `proveLimits`: `runImport` and `cleanReleases`, called by `places-import.mjs` and `tools/kpi/finder-catalogue-child.ts` (a folder: nothing to ask).
- `serversOf`, `checkRole`: `settings` and `signIn`, for the import, the clean and both dry runs.
- `finder_catalogue_put`: `openRow` in `import.mjs` alone. `finder_removal_add`, `finder_removal_take_back`: `removals.ts` alone, for the procedure and the undo. `finder_import_grants`: the migration and a person.
- `activateCatalogue`, `checkCatalogueFiles`, `contentOf`: the procedures and the kind `catalogue` of the undo. `isPlaceInUse`, `holdsPlace`, `squaresAt`, `isPlaceId`: `finder.removals.add` alone.
- `finderCanaryMissing`: the rule alone, run by the fleet tick of the admin app's cron route and of the staff worker.
- No app and no screen calls `finder.catalogue.activate` or `finder.removals.add` yet.

## Run

- Before any change: `tools/finder`, `packages/db/test/platform`, `packages/server/test/finder`, `packages/server-admin/test/finder` and `fleet`, `packages/api-contract-admin`: 1,179 passed.
- After the repairs: `tools/finder`, `tools/kpi/test/finder-catalogue.test.ts`, `packages/db/test`, `packages/server/test/isolation`, `finder` and `adapters`, `packages/server-admin/test`, `packages/api-contract-admin`, whole: 7,936 passed, 7 skipped.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each.

## Not verified

- No real bucket: S3's answers are from AWS's documentation, above all that the right comes before the condition.
- The GitHub commands were read against the documentation, not run; nor was the workflow.
- The rights through `PUBLIC` were tried on the local PostgreSQL 16, not at the host.
- The full `pnpm verify`, the browser suites and the KPI gates were not run; the track session runs the verify after this.
- The size of a real release is worked out from the measured figures; no whole release was imported.
