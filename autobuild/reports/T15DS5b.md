STATUS: DONE

# T15DS5b: staff's way on, the texts and the papers

## Done when

1. **`pnpm verify` 0**: not run whole (the caller runs it). Its parts: `node tools/verify.mjs --only typecheck` ok, `--only lint` ok, `--only check` ok.
2. **The whole-deletion slow test with posted documents and their files**: `ERP_SLOW_TESTS=1 pnpm -s vitest run packages/server-admin/test/lifecycle/delete-all.slow.test.ts`: 1 passed. It was red on main (state `queued`: an open refund among its planted rows); see Deviations.
3. **K1 and K4 at the closing**: left for the closing; the K1 case is in `packages/server/test/isolation/lifecycle.test.ts`.

Whole run of the touched areas, `ERP_SLOW_TESTS=1 pnpm -s vitest run packages/server-admin/test/lifecycle packages/server-admin/test/export-delete packages/server/test/isolation/lifecycle.test.ts packages/server/test/files apps/admin/test packages/i18n packages/api-contract-admin`: 98 files, 2,595 passed, 8 failed, 0 skipped. All 8 are `stack.slow.test.ts`, see "Red, not of this step".

## Requirements

(As first built; the review changed some of it, see "After the review".)

- `tenants.delete` takes `acceptLostFiles { reason }` (since the review `{ reason, files }`; 10 to 500 characters after trimming), `packages/api-contract-admin/src/contract.ts`; kept in `cursor.acceptLostFiles`, replaced or removed when a later request takes the operation over (`packages/server-admin/src/procedures/delete.ts`, `deletionToRun`).
- Missing file: `<id>/<kind>.missing.json`; altered: its bytes as they are and `<kind>.altered.json` (`packages/server-admin/src/lifecycle/documents.ts`, `entriesOf`, `underNewWord`). `lost` in the certificate, `documentFilesLost` in the progress, the result and the row `lifecycle.delete`.
- Texts of the four codes: dialog (`apps/admin/src/views/tenants/overview.tsx`, `packages/i18n/locales/en.json`), alert (`packages/server-admin/src/fleet/locales/en.json`).
- `lifecycle.archives` and `archiveLink` for both kinds: `packages/server-admin/test/lifecycle/procedures.test.ts`.
- Documents: RUNBOOK, HOWTO, THREAT_MODEL, ARCHITECTURE, OPEN_QUESTIONS C11F-1, DECISIONS, HUMAN_TODO 12.T11F-2, UI_DEFERRED, design parts 11, 15, 16, 17, 18, the specification of T15I, HANDOVER.

## Planted faults

(The first run. The script has other numbers since the review; its last run is in "After the review".)

`python3 autobuild/handoff/T15D/s5bfaults.py`; each put back, `git diff` the same before and after.

| # | Fault | Test file | Result |
|---|---|---|---|
| 0 | a missing file is given up without a word | documents.test.ts | 3 red: its file is gone: document_file_missing, with its id, and nothing is removed |
| 1 | an altered file is given up without a word | documents.test.ts | 2 red: one byte of its file is another: document_file_altered, with its id, and nothing is removed |
| 2 | the bytes of an altered file are left out | lost-files.test.ts | 1 red: is refused without one |
| 3 | no note beside an altered file | lost-files.test.ts | 1 red: is refused without one |
| 4 | the note does not say what was found | lost-files.test.ts | 1 red: is refused without one |
| 5 | the note of a missing file has no reason | lost-files.test.ts | 2 red: is refused without one |
| 6 | an altered file counts twice in the pass | lost-files.test.ts | 1 red: is refused without one |
| 7 | the progress counts lost files as kept | lost-files.test.ts | 1 red: is refused without one |
| 8 | the certificate does not count them | lost-files.test.ts | 2 red: is refused without one |
| 9 | the audit row of the deletion does not count them | lost-files.test.ts | 1 red: is refused without one |
| 10 | a storage that is away reads as a missing file | object-store.test.ts | 1 red: a bucket that is not there is a failure, not a missing object (T15DS5b) |
| 11 | the word covers no file storage at all | lost-files.test.ts | 1 red: no storage: no_file_store |
| 12 | the word covers a storage that does not answer | lost-files.test.ts | 3 red: is refused without one |
| 13 | the word covers documents that keep changing | lost-files.test.ts | 1 red: documents that are never those that were written: documents_incomplete |
| 14 | a taken-over deletion keeps the word of the request before | lost-files.test.ts | 1 red: without a reason: what was given up for the first request is not given up for it |
| 15 | what was given up for another word stays given up | lost-files.test.ts | 3 red: without a reason: what was given up for the first request is not given up for it |
| 16 | another person with the same words is the same word | lost-files.test.ts | by somebody else with the same reason (first run GREEN 10/10; the case was missing, added; now 1 of 11 red) |
| 17 | the word does not reach the runner | lost-files.test.ts | 7 red: is refused without one |
| 18 | a new deletion forgets the word | lost-files.test.ts | 7 red: is refused without one |
| 19 | a second deletion does not say what the first gave up | lost-files.test.ts | 1 red: a second deletion after one that failed past its line says that the first had given files up |
| 20 | no audit row before it runs | lost-files.test.ts | 5 red: is refused without one |
| 21 | the audit row has no reason | lost-files.test.ts | 5 red: is refused without one |
| 22 | a reason may be short | lost-files.test.ts | 1 red: a reason that is missing, empty, too short or too long is refused, and nothing is asked for |
| 23 | spaces count as a reason | lost-files.test.ts | 2 red: is refused without one |
| 24 | a reason may be long | lost-files.test.ts | 1 red: a reason that is missing, empty, too short or too long is refused, and nothing is asked for |
| 25 | the dialog has no words for document_file_missing | overview-refusals.test.tsx | 2 red: deletion refused with CONFLICT { …(2) }: document_file_missing |
| 26 | the dialog has no words for document_file_altered | overview-refusals.test.tsx | 2 red: deletion refused with CONFLICT { …(2) }: document_file_altered |
| 27 | the dialog has no words for no_file_store | overview-refusals.test.tsx | 2 red: deletion refused with CONFLICT { reason: 'no_file_store', …(1) }: no_file_store |
| 28 | the dialog has no words for documents_incomplete | overview-refusals.test.tsx | 2 red: deletion refused with CONFLICT { reason: 'documents_incomplete', …(1) }: documents_incomplete |
| 29 | the alert calls document_file_missing "other" | alert-rules.test.ts | 1 red: lifecycle_failed: names document_file_missing as itself and says what to do |
| 30 | the alert calls document_file_altered "other" | alert-rules.test.ts | 1 red: lifecycle_failed: names document_file_altered as itself and says what to do |
| 31 | the alert calls no_file_store "other" | alert-rules.test.ts | 1 red: lifecycle_failed: names no_file_store as itself and says what to do |
| 32 | the alert calls documents_incomplete "other" | alert-rules.test.ts | 1 red: lifecycle_failed: names documents_incomplete as itself and says what to do |
| 33 | a deletion removes the kept files of others | lifecycle.test.ts | 3 red: lifecycle: a retained file of a deleted tenant survives removeTenant and the objects phase, and no file or row |
| 34 | the link asks for reading only | procedures.test.ts | 2 red: are listed and linked as the audit log is, with an audit row each, and only with the permission |
| 35 | the list asks for no reading of the audit log | procedures.test.ts | 1 red: are listed and linked as the audit log is, with an audit row each, and only with the permission |
| 36 | the list has the audit log only | procedures.test.ts | 1 red: are listed and linked as the audit log is, with an audit row each, and only with the permission |
| 37 | the link opens the audit log only | procedures.test.ts | 1 red: are listed and linked as the audit log is, with an audit row each, and only with the permission |
| 38 | `erp_client` may use schema `platform` and read `retained_archives` (granted by hand in the test database, then revoked) | lifecycle.test.ts (isolation) | 1 red: a deletion that keeps posted documents ... erp_client reads neither kind (the table grant alone stays green: the schema denies too) |

## Red, not of this step

(Repaired after the review: both causes were in the test, see there. It was red on main too, as the chain session found by running it.)

`packages/server-admin/test/lifecycle/stack.slow.test.ts`: 8 of 14 failed, first message `the deletion of B: not reached`. Its tenants hold an open refund, for which a deletion waits (`waitingFor: refunds`). With the refund settled, as a trial that was taken out again, 8 still fail: the operation stays in the phase `check` for 900 ticks of 3.2 s. That phase comes before any code of this step. Not run on main itself. The test was not changed.

Deviations:
- The brief wants a row in `autobuild/UI_DEFERRED.md`, builder rule 16 allows no new one: the row T11FS10 that waits there was extended.
- The audit row of a request with a reason is written before the deletion runs and has no `deleted`; without a reason nothing changed (`docs/DECISIONS.md`).
- `delete-all.slow.test.ts`: the refund of its tenant has arrived now, and the counts and the audit log are read after `check`, which itself books advertising money. Nothing it asserted was dropped; the audit comparison reads the files of the kind `audit`, the other kinds have checks of their own.
- The S3 adapter reads `NoSuchBucket` as a failure (since the review: every 404 but `NoSuchKey`; outside "Owns"; without it a missing bucket would pass for lost files).
- RUNBOOK says what is true of the books: a deletion locks no period. The brief supposed closed books.
- No migration, no frozen contract test changed; `pnpm -s contract:record`: nothing to record.

Skipped: none. No live check in this step.

NOT FROM BLOCKS: none; no screen was built. Existing code (rule 14): nothing generic was written, so nothing was searched.

# After the review

`autobuild/reports/T15DS5b.review.md`: not approved, two MUSTs. All of it is repaired, on top of `75f28d0ff3`, not committed.

## What was repaired

- **M1.** `packages/server/src/adapters/object-store.ts`: on a read only the name `NoSuchKey` is a missing object; any other 404 throws `store_failed`. `stat` (HEAD) cannot tell and says so; no deletion asks it of the file storage. Callers of `read`, `readRange` and `readShared` read again: the export, the scan, intake, the assistant's files, printed images, logos, kept files, the local file route and the finder's catalogue all try again or fail on a throw, where such a 404 read as "missing" before. Tests: `NoSuchKey` and ten other 404s from a real server through the real client (`object-store.test.ts`), and a whole deletion with an acceptance against a 404 without a body, the file whole (`lost-files.test.ts`).
- **M2.** `docs/RUNBOOK.md`, "When a file is lost for good": staff compare, in every case since the second look (S4), the settings of the admin project and the staff worker with the client project's, and look for the file ids in that bucket. THREAT_MODEL and DECISIONS follow.
- **S1.** `packages/server-admin/src/lifecycle/documents.ts`, `lookAtAll`: at the first faulty file the writing stops and all stored files are looked through, in slices; nothing is written, given up or removed. The deletion then ends with the code and `documentFilesMissing`, `documentFilesAltered`, `documentFilesInAll` in its progress, in the answer's `fields` and in the dialog; all missing: the dialog says that this points to a wrong bucket, and the alert says how to see it. `acceptLostFiles` is `{ reason, files }`. The number stands in the audit row.
- **S2, S3, and the two green faults**: faults 33, 34, 44 and 10 below, each red.
- **Minors.** "Nowhere else" is corrected. `.earlier.json` of a third deletion has the `lost` of all before it. `lost` of a bundle that was written anew: true of that bundle, so the certificate is as it was; the contract's comment and the runbook say not to add them up.
- **`stack.slow.test.ts`**: 14 of 14, in both modes. Causes, each seen in the operation's row: with the refund open `waitingFor: refunds`; with it settled the phase `check` after 964 ticks, for a tick of 3.2 s leaves a deletion less than the 3.5 s with which settling advertising money begins. Repaired in the test: the refunds of B and C have arrived; the request has 5 s and gets through `check` (asserted), B has 300,000 audit rows, so the ticks still need several slices; the log that was kept is what the database held and exactly one row more, the deletion's own `advertising.funds.stopped`. No constant of the product was touched.
- **"Drops the old month"** is green, with the test's clock in January 2027 and both months dropped. TAB2-F2 had been repaired by chain F's repairs 18 (`ebd081779a`) and never marked; both findings are marked now.

## Decisions (`docs/DECISIONS.md`, "T15D S5b, after the review")

- The number is held to while writing, not at the line: more than `files` are never given up, so a deletion that comes to its line needs no check of its own there. Same guarantee, no change in `delete.ts`.
- "In all" leaves out the files that an earlier deletion has in its bundles: the storage has none of them, and "all are missing" would never be true with them.
- A look that finds nothing any more ends the deletion as well, with the numbers 0 and 0: it could go round for ever.
- A takeover with another number is another word: written anew.
- `no_file_store` now names one document, not up to 20: it is the same for all.

## Faults, last run of `s5bfaults.py` (62, all red, `git diff` the same before and after)

| # | Fault | Test file | Result |
|---|---|---|---|
| 0 | a missing file is given up without a word | documents.test.ts | 3 red |
| 1 | an altered file is given up without a word | documents.test.ts | 2 red |
| 2 | the bytes of an altered file are left out | lost-files.test.ts | 1 red |
| 3 | no note beside an altered file | lost-files.test.ts | 1 red |
| 4 | the note does not say what was found | lost-files.test.ts | 1 red |
| 5 | the note has no reason | lost-files.test.ts | 2 red |
| 6 | an altered file counts twice in the pass | lost-files.test.ts | 3 red |
| 7 | the progress counts lost files as kept | lost-files.test.ts | 3 red |
| 8 | the certificate does not count them | lost-files.test.ts | 3 red |
| 9 | the audit row of the deletion does not count them | lost-files.test.ts | 1 red |
| 10 | what was lost is counted again with the next save | lost-files.test.ts | 1 red |
| 11 | no more than the number: not looked at | lost-files.test.ts | 1 red |
| 12 | the number holds for each page | lost-files.test.ts | 1 red |
| 13 | the deletion ends at the first faulty file | lost-files.test.ts | 1 red |
| 14 | the look leaves out the second page | lost-files.test.ts | 1 red |
| 15 | the look calls an altered file missing | lost-files.test.ts | 3 red |
| 16 | the look counts the faulty files only | lost-files.test.ts | 3 red |
| 17 | the look begins anew in each slice | lost-files.test.ts | 1 red |
| 18 | the deletion goes round when the files are back | lost-files.test.ts | 1 red |
| 19 | the look goes on for a request with another word | lost-files.test.ts | 1 red |
| 20 | the progress has no numbers | lost-files.test.ts | 3 red |
| 21 | the answer has no numbers | lost-files.test.ts | 3 red |
| 22 | the audit row has no number | lost-files.test.ts | 6 red |
| 23 | no number is asked for | lost-files.test.ts | 1 red |
| 24 | no file at all is a number | lost-files.test.ts | 1 red |
| 25 | the dialog does not say the numbers | overview-refusals.test.tsx | 8 red |
| 26 | the dialog does not say what all missing points to | overview-refusals.test.tsx | 2 red |
| 27 | every 404 is a missing object | object-store.test.ts | 1 red |
| 28 | every 404 is a missing object, a whole deletion | lost-files.test.ts | 1 red |
| 29 | only a missing bucket is no missing object | object-store.test.ts | 1 red |
| 30 | the word covers no file storage at all | lost-files.test.ts | 1 red |
| 31 | the word covers a storage that does not answer | lost-files.test.ts | 4 red |
| 32 | the word covers documents that keep changing | lost-files.test.ts | 1 red |
| 33 | the word goes before what an earlier deletion has kept | lost-files.test.ts | 1 red |
| 34 | the last look allows as many files more as were lost | lost-files.test.ts | 1 red |
| 35 | a taken-over deletion keeps the word of the request before | lost-files.test.ts | 1 red |
| 36 | what was given up for another word stays given up | lost-files.test.ts | 5 red |
| 37 | another person with the same words is the same word | lost-files.test.ts | 1 red |
| 38 | another number with the same words is the same word | lost-files.test.ts | 1 red |
| 39 | the word does not reach the runner | lost-files.test.ts | 11 red |
| 40 | a new deletion forgets the word | lost-files.test.ts | 11 red |
| 41 | a later deletion does not say what the first gave up | lost-files.test.ts | 1 red |
| 42 | a third deletion knows only the second | lost-files.test.ts | 1 red |
| 43 | no audit row before it runs | lost-files.test.ts | 6 red |
| 44 | the audit row is written on another connection | lost-files.test.ts | 1 red |
| 45 | the audit row has no reason | lost-files.test.ts | 6 red |
| 46 | a reason may be short | lost-files.test.ts | 1 red |
| 47 | spaces count as a reason | lost-files.test.ts | 2 red |
| 48 | a reason may be long | lost-files.test.ts | 1 red |
| 49 | the dialog has no words for document_file_missing | overview-refusals.test.tsx | 8 red |
| 50 | the dialog has no words for document_file_altered | overview-refusals.test.tsx | 4 red |
| 51 | the dialog has no words for no_file_store | overview-refusals.test.tsx | 2 red |
| 52 | the dialog has no words for documents_incomplete | overview-refusals.test.tsx | 2 red |
| 53 | the alert calls document_file_missing "other" | alert-rules.test.ts | 1 red |
| 54 | the alert calls document_file_altered "other" | alert-rules.test.ts | 1 red |
| 55 | the alert calls no_file_store "other" | alert-rules.test.ts | 1 red |
| 56 | the alert calls documents_incomplete "other" | alert-rules.test.ts | 1 red |
| 57 | a deletion removes the kept files of others | lifecycle.test.ts | 3 red |
| 58 | the link asks for reading only | procedures.test.ts | 2 red |
| 59 | the list asks for no reading of the audit log | procedures.test.ts | 1 red |
| 60 | the list has the audit log only | procedures.test.ts | 1 red |
| 61 | the link opens the audit log only | procedures.test.ts | 1 red |

## Commands

- `ERP_SLOW_TESTS=1 pnpm -s vitest run packages/server-admin/test/lifecycle packages/server-admin/test/export-delete packages/server/test/isolation/lifecycle.test.ts packages/server/test/files apps/admin/test packages/i18n packages/api-contract-admin`: 98 files, 2,616 passed, 0 failed, 0 skipped.
- The other callers of the storage, `pnpm -s vitest run packages/server/test/print packages/server/test/intake packages/server/test/assistant packages/server/test/kept-files packages/server/test/finance packages/server/test/finder packages/server-admin/test/finder tools/files`: 203 files, 9,845 passed, 0 failed, 1 skipped (a slow test, without its flag).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok. `pnpm -s contract:record`: nothing to record.
- Not run: the whole `pnpm verify`, K1 and K4. Not tried: the runbook's call in a real browser, and its look at the hosts' settings.

# After the second look

Approved (`autobuild/reports/T15DS5b.review.md`, "Second look"). The small rest, tests and text only, no product code; not committed. In `packages/api-contract-admin/src/contract.ts` a comment alone changed.

- **S4 closed.** `docs/RUNBOOK.md`, "When a file is lost for good", step 1: the settings are compared in every case, for an older copy of the bucket looks like single lost files. THREAT_MODEL says the same; the line on M2 above is corrected.
- **S5 closed.** `lost-files.test.ts`, "a look longer than a slice goes on from the position the database has": several slices through the operation's row, the right numbers at the end, nothing removed.
- The two gaps: "does not count the files an earlier deletion has kept"; "names twenty documents at most, and counts them all".
- In words: the number is not tied to certain files (runbook, contract); `documentFilesLost` of a deletion that failed before its line (runbook); numbers of a look longer than the request stand in the progress alone (runbook, contract).

| # of `s5bfaults.py` (65 now) | Fault | Result |
|---|---|---|
| 19 | the look does not save its position | 1 of 19 red, the case of S5 |
| 20 | the look counts the files an earlier deletion has | 1 of 19 red |
| 21 | all documents are named | 1 of 19 red |

The other 62 were not planted again; every pattern still fits once (`check`), and those from 19 on have moved up by three.

`pnpm -s vitest run packages/server-admin/test/lifecycle/lost-files.test.ts packages/server-admin/test/lifecycle/documents.test.ts packages/api-contract-admin`: 5 files, 221 passed, 0 failed, 0 skipped. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok. `pnpm -s contract:record`: nothing to record.

## The slow test, taken from TS6B

TS6B had repaired `stack.slow.test.ts` too (TS6B-F18, reviewed). Its file is taken letter for letter in place of the one described above (request of 5 s, 300,000 rows, one row more in the log: no longer true), with its two helpers in `delete-support.ts`. `delete-all.slow.test.ts` keeps S5b's cases and uses these helpers; it also counts the three kept rows of the advertising money. Test files only.
