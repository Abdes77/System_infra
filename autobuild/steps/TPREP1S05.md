# TPREP1S05 · Saving

## Outcome

Answers and photos of a checklist are saved so that nothing anybody typed is ever lost: a later answer of the same person wins, two people who disagree are both kept, and the same request twice does its work once. The same core serves the action of a link later.

## Begin here: a draft exists, nothing of it was ever run

Another agent wrote this step ahead in a second work copy, by reading only, on S07b as built: `git apply --3way autobuild/failed/TPREP1S05-ahead.patch`. It is a draft, not a finished step. Read it against this brief and the design, repair it, run everything the brief names, and judge its decisions: those you keep become `Decision:` lines. Check first the two it doubts: a JSON null inside `jsonb_to_recordset`, and every signature it calls.

Its notes, as written then:

> NOTHING WAS TESTED: no test, typecheck, lint, format, check or build has run. Expect small type and format faults.
>
> ### To run
> - `pnpm i18n:test-language` first (new texts in both en.json files; ar-XB is still to be made), then the formatter.
> - `pnpm test packages/server/test/checklists packages/server-admin/test/restore/checklists.test.ts packages/server/test/isolation/procedures.test.ts packages/permissions/test/matrix/part-50.test.ts packages/server/test/assistant`
> - The step touches permissions: it needs the independent review of CLAUDE.md before it ships.
>
> ### Decisions where the brief is open
> - The command is remembered also when the save changed nothing or `complete` was refused, so a repeat never acts later. That save writes an audit row and an event, but raises no version.
> - New event `checklist.saved { id }`: `commitChange` demands an event. Beside it `checklist.photos.added` and `checklist.completed`.
> - A repeat asks for read only (its right to fill in may be gone). Its outcomes compare with the state now: `same`, `rival`, else `kept_in_history`, which there means only "not the stored one and not the rival".
> - `missing` always tells what stands in the way; `reason` only when `complete` was asked. `two_answers` only when nothing else is missing, otherwise `missing`.
> - No stored answer: any `base` stores. An empty answer on a point without one is `same`, version 0.
> - Same values as the stored answer: `same`, but a rival of the same giver is then withdrawn into the history.
> - Equal times of one giver: the later to arrive wins. A blank note is stored as null.
> - Without a person and a link (API key) nobody is "the same person".
> - Replacing the stored answer keeps somebody else's rival, unless the new answer says the same.
> - A new or changed rival, and an answer that goes to the history only, raise the version too. The item's own number changes only when its row does.
> - `itemKey` twice in one call: `duplicate_item`. Limits are checked in the core, not by the contract, so the code is `too_large`.
> - Link: a locked one answers `{ complete: true, reason: 'locked' }`; a complete one that is not locked THROWS `complete` (point 1). The caller (TPREP4) claims the command. No record lock, as `addChecklistPhotos`.
> - `.get`: answers now have `version` (the `base`) and `rival`; `history` is null unless `historyOf` is given, newest 100.
> - `completeChecklist` and `openPoints` are exported from `save.ts` for S06, not from `index.ts`.
> - K2: new right `given` (reads the record, was given the checklist).
> - Assistant: class `always`; new id kinds `checklistPoint` and `checklistOption`; `photos[].id` in `IDS_SHOWN`.
>
> ### Unsure of
> - jsonb null inside `jsonb_to_recordset` (history.ts, save.ts) should give SQL NULL; `checklist_answers` refuses a JSON null.
> - A file that cannot be taken is refused at path `fileIds` (from `takeFiles`), not `photos.N.fileId`; `photos.ts` was left alone.
> - `docOf` and the raise repeat private functions of `photos.ts`, which the brief freezes; sharing them would be better later.
> - The design says class `w` for this procedure, the common page `always`; I followed the common page.
> - Whether a check wants the new topic listed somewhere: I found no list.

## Read

- `autobuild/steps/TPREP1-common.md`; `docs/design/part-50.md` 6.2 **word for word**, 5.1 (`saveChecklistAnswers`), 12, D32 in section 3; `autobuild/SPEC.md` Q50.105, Q50.118
- `packages/db/src/command-log.ts` (it keeps ids only, 14 days); `packages/preparation/src/checklist.ts`; `packages/server/src/checklists/{access,photos,can}.ts`

## Owns

- `packages/server/src/checklists/{save.ts,save-link.ts,history.ts}` (new), procedure `.save`; the member `fill` of `can.ts`
- `.get` additionally answers the rival and, on demand, the earlier answers of an item (`{ id, historyOf: itemKey }`)
- tests: `packages/server/test/checklists/{save.test.ts,save-link.test.ts,save-together.test.ts}`, cases in `packages/server-admin/test/restore/checklists.test.ts`; its K1, K2 and assistant lines

## Do not change

- `packages/preparation`, `photos.ts` (but a fault found there is repaired and named), the tables.

## Interfaces

- `checklists.save` `{ commandId, id, answers: { itemKey, base, state, value, note, answeredAt }[], photos: { id, itemKey, fileId, takenAt }[], complete? }`: at most 100 answers, 100 photos, 256 kB (counted on the parsed input, refused with `too_large`).
- It answers `{ version, complete, items: { itemKey, version, outcome: 'stored' | 'same' | 'rival' | 'kept_in_history' }[], missing, reason, repeated }`. **What was saved in the same call stays saved when `complete` is refused** with `missing` or `two_answers`.
- The seven points of 6.2 in this order under the locks of the common page (the record's row, then the checklist's). The base is compared per answer. `answeredAt` comes from a device whose clock may be wrong: it is cut to now, and only ever decides between two answers of the **same** person (or the same link).
- **The version of an answer comes from the checklist's row** (S02): a save that changes anything raises `checklists.version` by one, and every answer it stores or changes takes that number; `same` changes nothing and raises nothing. An answer never counts on from its own row and never begins at 1 of its own accord. So after a restore, which raises the checklist's number above all there ever were, no `base` from before fits: such an answer is compared by value and becomes a rival or goes to the history.
- `packages/server-admin/test/restore/checklists.test.ts` gets the proof, with a real swap: (a) an answer given after the restore point is gone after the restore, another person answers the same item, the old device saves with its old `base`: a rival, nothing overwritten; (b) an answer from before the point, changed after it, restored, the old `base` again: the same; (c) a device that never saw an answer (`base` null).
- Every unknown item key, value that does not fit (`checkAnswer`) or option that is not there refuses the whole call before anything is written, with path and code and without the value.
- The same `commandId` again: nothing is written; the answer is the state **now**, `repeated: true`.
- Completing here writes `state`, `completed_by`, `completed_at`, raises `version` and the event `checklist.completed { id }`. S06 uses the same function.
- `saveChecklistAnswers(c, { id, answers, photos, complete, linkId })`: the same core with the link in the place of the person, answer `{ complete, reason }` of design 5.1. It never throws for a locked checklist, it answers `locked`.
- The audit row: the checklist's id, item keys with their versions, counts; no answer, no note.

## Done when

- `pnpm test packages/server/test/checklists packages/server-admin/test/restore/checklists.test.ts packages/server/test/isolation/procedures.test.ts packages/permissions/test/matrix/part-50.test.ts packages/server/test/assistant` passes
- a case for each of the seven points, for a person and for a link, and for a third person's answer in each order
- the named filler without the right to change, and an owner given by a registered holder, save through the procedure; without read they are refused
- the same command twice, with a change of someone else between: one effect, the present state in the answer; eight saves at once by three people: every answer is in the state, a rival or the history (counted)
- complete while an item is missing or has two answers: refused with the list, and the answers of that call are there afterwards
- no answer or note in any audit row, event or error of all these tests (searched for as text)
- the bundle of `saveChecklistAnswers` holds nothing of `auth/`, `billing/`, `procedures/`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Verify: exit 0`

## Out of scope

- Choosing between two answers, reopening, locking (S06); readings on a unit (TPREP2); the browser's queue (S12).

**Owed on Fable**: the review of who may fill in, of the seven points and of a repeated command.
