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
