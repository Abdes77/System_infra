STATUS: DONE

# T15DS5b: staff's way on, the texts and the papers

## Done when

1. **`pnpm verify` 0**: not run whole (the caller runs it). Its parts: `node tools/verify.mjs --only typecheck` ok, `--only lint` ok, `--only check` ok.
2. **The whole-deletion slow test with posted documents and their files**: `ERP_SLOW_TESTS=1 pnpm -s vitest run packages/server-admin/test/lifecycle/delete-all.slow.test.ts`: 1 passed. It was red on main (state `queued`: an open refund among its planted rows); see Deviations.
3. **K1 and K4 at the closing**: left for the closing; the K1 case is in `packages/server/test/isolation/lifecycle.test.ts`.

Whole run of the touched areas, `ERP_SLOW_TESTS=1 pnpm -s vitest run packages/server-admin/test/lifecycle packages/server-admin/test/export-delete packages/server/test/isolation/lifecycle.test.ts packages/server/test/files apps/admin/test packages/i18n packages/api-contract-admin`: 98 files, 2,595 passed, 8 failed, 0 skipped. All 8 are `stack.slow.test.ts`, see "Red, not of this step".

## Requirements

- `tenants.delete` takes `acceptLostFiles { reason }` (10 to 500 characters after trimming), `packages/api-contract-admin/src/contract.ts`; kept in `cursor.acceptLostFiles`, replaced or removed when a later request takes the operation over (`packages/server-admin/src/procedures/delete.ts`, `deletionToRun`).
- Missing file: `<id>/<kind>.missing.json`; altered: its bytes as they are and `<kind>.altered.json` (`packages/server-admin/src/lifecycle/documents.ts`, `entriesOf`, `underNewWord`). `lost` in the certificate, `documentFilesLost` in the progress, the result and the row `lifecycle.delete`.
- Texts of the four codes: dialog (`apps/admin/src/views/tenants/overview.tsx`, `packages/i18n/locales/en.json`), alert (`packages/server-admin/src/fleet/locales/en.json`).
- `lifecycle.archives` and `archiveLink` for both kinds: `packages/server-admin/test/lifecycle/procedures.test.ts`.
- Documents: RUNBOOK, HOWTO, THREAT_MODEL, ARCHITECTURE, OPEN_QUESTIONS C11F-1, DECISIONS, HUMAN_TODO 12.T11F-2, UI_DEFERRED, design parts 11, 15, 16, 17, 18, the specification of T15I, HANDOVER.

## Planted faults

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

`packages/server-admin/test/lifecycle/stack.slow.test.ts`: 8 of 14 failed, first message `the deletion of B: not reached`. Its tenants hold an open refund, for which a deletion waits (`waitingFor: refunds`). With the refund settled, as a trial that was taken out again, 8 still fail: the operation stays in the phase `check` for 900 ticks of 3.2 s. That phase comes before any code of this step. Not run on main itself. The test was not changed.

Deviations:
- The brief wants a row in `autobuild/UI_DEFERRED.md`, builder rule 16 allows no new one: the row T11FS10 that waits there was extended.
- The audit row of a request with a reason is written before the deletion runs and has no `deleted`; without a reason nothing changed (`docs/DECISIONS.md`).
- `delete-all.slow.test.ts`: the refund of its tenant has arrived now, and the counts and the audit log are read after `check`, which itself books advertising money. Nothing it asserted was dropped; the audit comparison reads the files of the kind `audit`, the other kinds have checks of their own.
- The S3 adapter reads `NoSuchBucket` as a failure (outside "Owns"; without it a missing bucket would pass for lost files).
- RUNBOOK says what is true of the books: a deletion locks no period. The brief supposed closed books.
- No migration, no frozen contract test changed; `pnpm -s contract:record`: nothing to record.

Skipped: none. No live check in this step.

NOT FROM BLOCKS: none; no screen was built. Existing code (rule 14): nothing generic was written, so nothing was searched.
