# TPREP1S06 · Two answers, reopen, lock, a second record, and the parts together

## Outcome

A checklist can be brought to its end: two answers are decided, it is completed, opened again with a reason, locked for good by a module, hung on a second record, or removed while it is only one's own draft. With it the server side of filling in is whole, and this step runs it from beginning to end.

## Read

- `autobuild/steps/TPREP1-common.md`; `docs/design/part-50.md` 5.1 (code block, the points on `attachChecklists`, on a finished step, on photos of a link), attack 6 in 13; `autobuild/SPEC.md` Q50.106, Q50.109, Q50.110, Q50.117, Q50.122
- `packages/server/src/checklists/` whole; the reviews of S04, S05, S07 (`autobuild/reports/*.review.md`)

## Owns

- `packages/server/src/checklists/{choose.ts,finish.ts,attach.ts}` (new), procedures `.choose`, `.reopen`, `.removeDraft`; the members `choose`, `complete`, `reopen`, `removeDraft` of `can.ts`
- `packages/server/src/checklists/erase.ts` (new, small): the **only** file that sets the mark of S02, with `removeChecklistRows(tx, ids)`; S09 builds the erasure on it. It removes subjects, answers, history, photos, the rows of `checklist_reports` and the checklist, releases every file of them (photo, small picture, stored and unstored report), and is written as literal `delete from tenant.<table>` statements
- `REMOVALS` in `packages/server-admin/src/restore/versions.ts`: `checklists` and `checklist_answers`, both with the action `checklist.remove`; every way a checklist goes (here, S09, S10) writes that one action, with `detail.version` the greatest version of the checklist and its answers and `detail.why`
- tests: `packages/server/test/checklists/{finish.test.ts,attach.test.ts,whole.test.ts}`; the K1, K2 and assistant lines; a short section in `docs/ARCHITECTURE.md`, "Checklists on any record (track TPREP1)": tables, access, order of locks

## Do not change

- The rules of `access.ts`. No procedure offers `attachChecklists` or `lockChecklist`: they are for modules' code.

## Interfaces

- `checklists.choose` `{ commandId, id, itemKey, take: 'stored' | 'rival', expectedVersion }` (the version of the answer as it was shown): the choice is a change like any save, so it raises the checklist's number and the answer takes it (S05); the other one goes to the history as `not_chosen`.
- `checklists.reopen` `{ commandId, id, reason, expectedVersion }`: only before the lock, never by an API key; it locks the checklist, then asks `holds` without a lock and refuses `belongs_to_step` on `finished`. Raises `version`, event `checklist.reopened`.
- `lockChecklist(c, { id, by })`: refuses `not_complete`, and **asks `incomplete` again under the lock**: a photo the virus check refused after completing makes it `not_complete` with the list, because after the lock nobody could repair it; attaches `by` as a subject; answers the version; a second call by the same subject answers the same, by another one attaches it too. Event `checklist.locked`. Its comment says that the version may be a higher number after a restore, so that a module stores it to show, never to compare content by it.
- `attachChecklists(c, { from, to })`: every checklist of one record on a second, at most 10 records each (`too_many_records`), called inside the caller's change, which holds its record's row already: it locks checklists in the order of their ids and nothing else.
- `checklists.removeDraft` `{ commandId, id }`: only while state is `draft`, no answer, history or photo is from anybody but the caller and none came through a link (`not_only_yours`), and no holder answers `open` or `finished` (`belongs_to_step`). Its files are released. The audit action is `checklist.remove` with `why: 'draft'` and `version` (S02).
- The order of locks of the common page is written at the top of `index.ts`.

## Done when

- `pnpm test packages/server/test/checklists packages/server-admin/test/restore/record-version.test.ts packages/server/test/isolation/procedures.test.ts packages/permissions/test/matrix/part-50.test.ts packages/server/test/assistant` passes
- complete while someone saves, and lock while someone saves: either the save is in it or it is refused; no answer after the lock
- reopen while a registered holder says `finished` is refused, also when the holder changes its mind at the same moment; a locked one never opens
- a draft with someone else's answer, or a photo of a link, is not removed; one's own goes with its rows, and its files at the next sweep
- the 11th record is refused; attached inside a change that holds other locks, two at once in opposite order: no deadlock; **a save against a module that holds the subject's record row `for update` and then locks or attaches its checklist**: one waits for the other, neither fails
- a photo refused by the scan between completing and locking: not locked, the item named; reopened and repaired, it locks
- `whole.test.ts` goes through the procedures only: template, publish, start, photo uploaded and scanned, two people, choose, complete, reopen, complete, lock, read by somebody with one of two records; every audit row it left has ids only
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Verify: exit 0` and `Plan changes needed:`

## Out of scope

- Erasure (S09), report (S11), any screen.
