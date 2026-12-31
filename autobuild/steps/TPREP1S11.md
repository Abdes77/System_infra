# TPREP1S11 · The report

## Outcome

Whoever may read and export a record gets a checklist on it as a PDF with answers, notes, small photos, who and when. Once it is locked the report is made once, kept with the checklist, and served again. An unlocked one is that person's alone for seven days and goes with the checklist.

## Read

- `autobuild/steps/TPREP1-common.md`; `autobuild/SPEC.md` Q50.113, Q50.116, Q50.123; `docs/design/part-50.md` 4.1 (last paragraph), 8.2 screen 1 (no photos), 12
- `docs/contracts/permissions.md` 3.11 (a server PDF and giving it again need `export`) and 5.2 (the copy rule); `needExport` in `packages/server/src/procedures/print.ts`, `copyAllowed` in `packages/server/src/print/outputs.ts`: **a pattern to follow, not code to change**
- `packages/server/src/adapters/pdf.ts`, `packages/server/src/jobs/{reports-export,print-outputs-cleanup}.ts`; HOWTO "How to print from a job"; `packages/print/src/html/index.ts` (`buildDocument`)

## Owns

- `packages/server/src/checklists/{report.ts,report-document.ts}`, `packages/server/src/jobs/checklists-report.ts` (new) with its lines; procedures `.report`, `.reportFile`; `report` in `can.ts`; the texts of the report in the catalog
- tests: `packages/server/test/checklists/report.test.ts`, a case in `packages/server-admin/test/restore/preparation-erasures.test.ts`; K1 procedures and jobs, K2 (with `export: { allow: false }`), assistant lines

## Do not change

- **Nothing of `print.*`**: not `print_outputs`, `print/outputs.ts`, `procedures/print.ts`, their contract or their clean-up. Not `erase.ts`, not the tables of S02.

## Interfaces

- **Decided: rows of their own**, `checklist_reports` (5008, S02). `print_outputs` asks for a page, shows its rows in every person's print list, lets a file be attached to a record, where it would outlive an erasure, and hands it out without asking `checklists.core`.
- **Rights**: `.report` and `.reportFile` ask for `read` **and** `export` (`store.allows(typeId, 'export', recordId)`, absent means `read`) on one and the same subject, each time, as permissions.md 3.11 demands of a server PDF and of giving it again; design 6.1 says only read. `Decision:` line. No such subject: `not_found` without read, else `forbidden`.
- `checklists.report` `{ commandId, id, lang }` answers `{ state: 'ready', url }` for the stored one of a locked checklist, else writes a row `making`, queues a job and answers `{ state: 'making', reportId }`; one of the same person and language still `making` or `done` for the checklist's present `version` is answered again; at most 5 under way per person. `checklists.reportFile` `{ id, reportId }` answers `making`, `ready` with a 60-second address, or `failed` with a code. An unlocked one is given only to the person who asked, while their `permVersion` is the same (`print_stale` else). `.report` has the effect `change` and the class `always`.
- **The job** (queue `pdf`): `makeSmallPictures` in slices with `{ again }`, then the document, then `heldFile`, whose id stands in the row **before** the bytes are written, the bytes, and one last change that takes the checklist's row first. **The checklist or the row is gone: it stores nothing, releases the file and removes the bytes**, also in a run that starts after the erasure. Else the row is `done` for seven days; for a locked checklist the file becomes `report_file_id` while that is null (the loser gives its own up) and the row is removed. Locked while it was made: it is made again.
- **No title, no type and no link of any record on any report**, not even of the one it was asked from: a stored report is served to readers who may see different records. On it: the checklist's title, the company, answers, notes, small photos, names of members as `ChecklistView` gives them, times. The language of a stored one is that of who asked first (`Decision:`).
- Also on it: a line for each photo set aside, refused, still being checked or unreadable; "Draft" on every page while not complete; the line of `no_photos_here` where photos are not possible.
- `checklists.reports_expire`, daily: rows over seven days and rows `making` over an hour go, their files are released.
- Without a renderer or a file store: `failed` with a code that has a text; the app starts as before.

## Done when

- `pnpm test packages/server/test/checklists packages/server/test/print packages/server-admin/test/restore/preparation-erasures.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/jobs.test.ts packages/permissions/test/matrix/part-50.test.ts packages/server/test/assistant` passes, `packages/server/test/print` unchanged
- in English and `ar-XB`: state, an answer of every kind, "does not apply" with its note, who and when; a photo set aside, a refused, an unchecked and an unreadable one as lines; `no_photos_here`
- **two readers who share no record**: the stored report of a checklist on both names neither record nor type (its text searched); without `export` on one's record both procedures refuse
- locked: two ask at once, one file is stored, both get it; locked in the middle of the making: the stored one shows the locked state
- unlocked: another person, and the same one after a change of rights, gets none; it is in nobody's `print.outputList` and `print.*` refuses its id
- erased, removed as a draft and gone for its age, each before, during and after the job: no row, no file after the sweep, nothing to fetch; restored to while the report existed: the hook takes it again
- 300 photos: the job killed after each slice and run twice: one result, every picture on it
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Verify: exit 0`

## Out of scope

- A template the company can change (parts 10 and 60), sending the report (part 8), signatures (TSAL4).

## Corrections after the merge of main

Read in the code on 31 December 2026, at main ac70546eec, which is merged into this branch since. Where a line here differs from the brief above, this section wins; `main:` in a path means the merged code. Nothing here changes what is required.

- **Owns**: add `packages/server/src/automations/exceptions.json`: `"checklists.reports_expire"` in the list "housekeeping: decides nothing about a customer" (main:packages/server/src/automations/exceptions.json:59-97). Without it `automations-registered` fails. Write `defineSchedule({ name: X, ... })` directly with `X` a text or an `export const`.
- "`heldFile`, whose id stands in the row before the bytes are written": the document must be built first (size and sha256 are arguments); then `heldFile`, the bytes, `heldFileStored` in the last change (as S11a).
- permissions.md 3.11 (main:docs/contracts/permissions.md:59), `needExport` (main:packages/server/src/procedures/print.ts:275) and `copyAllowed` (main:packages/server/src/print/outputs.ts:422) are as the brief says.
