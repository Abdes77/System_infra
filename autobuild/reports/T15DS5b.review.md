# T15DS5b: independent review

**Verdict: NOT APPROVED.** Commit 75f28d0ff3 against ac70546eec. Two MUST, both small. Nothing was repaired.

## MUST

**M1. An acceptance covers a file storage that does not answer, when its answer is a 404 that is not S3's own.** `packages/server/src/adapters/object-store.ts:358` (`isMissing`), used by `packages/server-admin/src/lifecycle/documents.ts:396`.
Only the name `NoSuchBucket` is taken out; every other 404 still reads as "the object is not there". Run, with a real S3 client against a local server: a 404 with an empty body, with HTML, with JSON, `NoSuchAccessPoint` and an unknown code all make `read` answer null. Run, a whole deletion with a reason, the file whole in its folder, the storage answering such a 404 for a while: `<id>/pdf.missing.json` was written, the deletion passed its line, waited on the failing removal, and once the storage answered again **removed the whole file for good** (`done`). So a wrong endpoint or a proxy's error page for some minutes is enough. `docs/THREAT_MODEL.md:1823` says a storage that does not answer stops it "whatever staff say"; that is not so.
Wanted: for a read, only the name `NoSuchKey` is a missing object, any other 404 is a failure (or the same rule in `entriesOf` alone), with a case for a 404 without a body.

**M2. The runbook's only guard against the wrong bucket looks at another server.** `docs/RUNBOOK.md:4605`.
"Open a stored file of another workspace in the app" proves the settings of the client project. The deletion runs in the admin project and, resumed by the tick, in the staff worker; each has `FILES_S3_BUCKET` of its own (`docs/HUMAN_TODO.md`, 5.T03-1). With a wrong bucket in one of these two the look succeeds, staff accept, every invoice file of the account is noted as lost, and the rows that name the files go. `docs/DECISIONS.md` and the threat model rest on this step for the gap they admit. How known: read.
Wanted: a look that goes through the admin project and the staff worker, or a check in code (for example: some other object of the tenant is found before anything is given up).

## SHOULD

**S1. The word is not tied to what staff were told.** `documents.ts:396-430`, `RUNBOOK.md:4603`. The phase stops at the first page with a fault, so the refusal names only that page's documents. Run: 24 documents, 5 files gone, the refusal named 1; the reason then gave up 5 (`documentFilesLost: 5`). A deletion that waits in `check` for a refund or for advertising money (weeks) also uses the word for files lost since (read). `confirmPostedDocuments` is tied to a number for this very reason (`DECISIONS.md`, S4-S1). Wanted: count all first and let the request repeat the number; at the least the refusal and the runbook say that the list may be only a part.

**S2. No test holds the order "kept by an earlier deletion" before "given up".** `documents.ts:410-420`. Planted: with a reason the earlier deletion is not asked; 45 of 45 green. The code is right (run: the second deletion with the reason again writes `.earlier.json`), but the runbook tells staff to give the reason again after a failure, so this is the usual way; broken, a file that is safe in the first bundle would be certified as lost.

**S3. No test has a lost file and a late file together.** `documents.ts`, `documentsUnchanged`. Planted: the last look allows as many files more as were lost (`n <= files + lost`); 45 of 45 green. The code compares exactly.

## Minor

- `RUNBOOK.md:4613`: the reason stands "nowhere else" is not true. It stays in `platform.tenant_operations.cursor` (twice) after the deletion is done (run). No procedure answers the cursor.
- `object-store.ts:357`: the comment holds for `read` only. A HEAD answer has no body, so `stat` still answers null for a bucket that is not there (run). Unchanged from main; the deletion does not use `stat` of this store.
- `documents.ts`, `earlierLine`: a third deletion names the second, whose `lost` is 0, so its `.earlier.json` does not say that the first gave files up (run). The certificate still counts them with the first bundle.
- No test shows that the audit row is in the same transaction: planted "written on another connection", 11 of 11 green. The row then comes too early, never too late.
- The bundle of a pass that was left stays in the certificate with its `lost`, so the sum over the bundles can be more than `documentFilesLost`. The runbook says that the last pass counts.

## The eight questions

1. **Reach.** Another tenant, another operation, a later request, another person, an automatic deletion: no (run: the cases of `lost-files.test.ts`, and the planted faults 2, 4, 6, 7 below). Two requests at once: the tenant's row is locked, a `queued` operation takes the later request's word or none, a `running` one answers `operation_open` (read, fault 7 red). Resumed by the tick: the same request, as meant, but see S1. The audit row is written in the transaction that makes or takes the operation, before anything runs: yes.
2. **What it covers.** No answer, `no_file_store`, `documents_incomplete`, 403 (wrong key), 301, 503, an answer cut off: stopped (run). A missing bucket: stopped. Any other 404: covered, M1. Other callers of `read` and `readRange` that change with `NoSuchBucket`: the export (failed now, before an archive without files and without a word), scan (failure before and now), intake and the assistant's files (tried again, before "damaged" or missing), printed images and logos (an error, before left out or the old table), the finder's catalogue (another error). Right for each. The local store is unchanged; a folder that is not there reads as missing files, outside production only.
3. **Counts.** They hold: each stored file counts once, also across parts, resumes and passes; `rows` counts the entries. An altered file's bytes are kept (run). Gap in the tests: S3.
4. **WHO may delete, or what of another tenant can be reached: no.** The permission is `tenants.write` as before; every read and key has the tenant of the operation.
5. **Leaks.** Not in logs, alert, progress, result, certificate or an error answer; no client role reads it. It is in the audit row, the notes and the cursor.
6. **Tests changed.** `documents.test.ts`: two helpers moved to `delete-support.ts`, the same text; no case touched. `procedures.test.ts`, `isolation/lifecycle.test.ts`, `alert-rules.test.ts`, `object-store.test.ts`, `overview-refusals.test.tsx`: only added to. `delete-all.slow.test.ts`: counts and audit log are read after `check` instead of before it, the refund is settled, the kinds are told apart; the comparisons are the same or stricter. None is weaker.
7. **Papers.** The runbook's steps to read a kept file were followed on a produced bundle: hashes as in the certificate, `gunzip`, `grep`, `tar` and the last hash work as written. Wrong: M2, the threat model's sentence (M1), "nowhere else". HOWTO, ARCHITECTURE and the notes of parts 11 and 15 to 18 say what the code does.
8. **Brief.** Required 1, 3, 4, 6: met. 2: met but for M1 ("never covers a store that does not answer"). 5: met but for M2. Tests: all there. Done when: slow test green; `pnpm verify`, K1 and K4 not run here.

## Planted faults of this review (each taken out again)

| # | Fault | Result |
|---|---|---|
| 1 | a reason wins over "kept by an earlier deletion" | GREEN (S2) |
| 2 | written anew under the same pass number | red |
| 3 | `lost` of a bundle carried into the next | red |
| 4 | the word is not remembered with what was given up | red |
| 5 | `lost` not reset after a save | GREEN: no case has a lost file in a part that ends by size |
| 6 | the word is dropped when documents changed at the line | red |
| 7 | the word reaches a running deletion | red |
| 8 | audit row on another connection | GREEN (minor) |
| 9 | an altered file is compared by size only | red |
| 10 | an open bundle stays behind on a takeover | red |
| 11 | the last look allows fewer files, by those lost | red |
| 12 | the last look allows more files, by those lost | GREEN (S3) |
| 13 | the reason in the progress | red |
| 14 | the reason not made storable | red |

## Run

`lost-files`, `documents`, `object-store`: 59 passed. `isolation/lifecycle`, `procedures`, `alert-rules`, `overview-refusals`: 96 passed. `delete-all.slow` with `ERP_SLOW_TESTS=1`: 1 passed. `stack.slow.test.ts` was not run; by reading, its ticks of 3.2 s leave less than `FUNDS_RESERVE_MS` + `FUNDS_LEAST_MS` (3.5 s), so such a deletion never leaves `check`; that is main's code, not this step's.

# Second look

**Verdict: APPROVED.** Commit 6eacf352a8 against 75f28d0ff3. No MUST is left. Two SHOULD, neither can remove a file that is safe today. Nothing was repaired.

## What the first look found

| Finding | Closed? | How known |
|---|---|---|
| M1 | yes | run: a file whole in its folder, a reason for one file, eight answers (404 bare, HTML, JSON, `NoSuchBucket`, `NoSuchAccessPoint`, `NotFound`, an unknown code; 403): each time `failed`, no mark, the file still there. The adapter alone: every 404 but `NoSuchKey` throws |
| M2 | yes, but see S4 | read: the look is at what the deletion itself found, then at the settings of the two servers that delete |
| S1 | yes | run: 24 documents, 5 gone: the refusal says 5, 0, 24; a word for 4 ends the deletion with the same numbers and nothing removed |
| S2, S3, the two other green faults | yes | run: faults 33, 34, 10 and 44 of `s5bfaults.py`, each red |
| "nowhere else", the comment on `stat`, `lost` of a third deletion, the sum over the bundles | yes | read, and the cases of `lost-files.test.ts` |

## SHOULD

**S4. The runbook calls the storage the right one too early.** `docs/RUNBOOK.md`, "When a file is lost for good", step 1, first point: fewer missing than in all, "each with the right SHA-256. It is the right one." An older copy of the bucket gives just that: the older files are there and right, the newer ones missing. And the others can be altered, which `documentFilesMissing` does not say. Wanted: compare the settings in every case, and count the altered ones too. By reading.

**S5. No test takes a look through more than one slice by way of the database.** `packages/server-admin/src/lifecycle/documents.ts`, the save in the loop of `lookAtAll`. Planted: that save taken out; 50 of 50 green, because the case for it keeps its cursor in memory. Without the save a look longer than a slice would begin at the first file for ever. The code is right (run: 12 slices, position 0, 4, 8 up to 24, the right numbers).

## Minor

- No test holds that files of an earlier deletion are left out of "of how many" (planted, green), nor the limit of 20 ids (planted, green).
- The word is for a number, not for certain files. Run: one of the five came back and another went, and the word for five covered it. The same holds for `confirmPostedDocuments`.
- `progress.documentFilesLost` can stand in a deletion that failed before its line (run: 1), though nothing was given up in the end.
- A look that takes longer than the 8 seconds of the request ends in the tick. The dialog then never shows the numbers; they are in the progress, and the alert says so.

## The questions

1. Above.
2. **`lookAtAll`.** It ends: every page moves its position, and it ends the deletion whatever it finds. A file is counted once: whole documents per page, position (posted_at, id). It begins at the first document. It cannot be taken over in its middle, for the operation stays `running`; a cursor with a look and another word drops the look. More than `files` are never given up in the pass that counts: `lost` begins at 0 with each pass, the whole pass is written under one word, and the number holds over pages, parts and slices (run, fault C). Files that go between two passes: run, stopped with the new numbers, no mark, all rows there. After an earlier deletion past its line: what that one has is not counted, what is altered is asked about (run). Holding the number while writing and not at the line is right: the line compares the same pass with the database, and nothing is given up after it. A cursor of the release before, without a number, gives up nothing. Many files: read one after the other, twice in all; slow, not endless.
3. **`object-store.ts`.** The product documents AWS S3 alone, and that answers `NoSuchKey` on a GetObject, a deleted version among them (without the right to list: 403, as before). No caller is broken for a file that is really missing: `packages/server/test/files`, `packages/server/test/finder`, `tools/finder/test`: 920 passed.
4. **`fields`.** Counts only, to staff with `tenants.write`. The dialog reads them only for the two codes, asks for three whole numbers, and takes the operation's id for none of them.
5. **Tests.** `stack.slow.test.ts` still proves what its header says: 14 of 14 in both modes (run). 5 s are less than the product's 8; 300,000 rows make it harder; the audit log is compared whole, with exactly one named row more; that `check` is over is a new assertion. Nothing else became weaker. Both findings are rightly marked: `ebd081779a` is in main and does what is said, and the run of today had the test's clock in January.
6. **WHO may delete, or what of another tenant can be reached: no change.**

## Planted faults of the second look (each taken out again)

| | Fault | Result |
|---|---|---|
| A | the look saves no position | GREEN (S5) |
| B | files of an earlier deletion counted in "of how many" | GREEN (minor) |
| C | the number holds per page | red |
| D | the look begins where the writing stopped | red |
| E | one more than the number is given up | red |
| F | no limit of the ids | GREEN (minor) |
| G | a new word does not end the look of the old one | red |
| H | missing and altered swapped in the answer | red |
| I | a new pass keeps `lost` of the one before | red |
| J | "wrong storage" also when missing and altered are all | red |

## Run

`lost-files`, `documents`, `object-store`, `isolation/lifecycle`, `procedures`, `alert-rules`, `overview-refusals`: 168 passed. `stack.slow` and `delete-all.slow`: 15 passed. The global setup of that slow run rebuilt the grown test databases by itself (`tools/db/global-setup.mjs` does so only when no other run is there). `pnpm verify`, K1 and K4 were not run.
