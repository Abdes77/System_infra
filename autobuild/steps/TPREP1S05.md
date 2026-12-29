# TPREP1S05 · Saving

## Outcome

Answers and photos of a checklist are saved so that nothing anybody typed is ever lost: a later answer of the same person wins, two people who disagree are both kept, and the same request twice does its work once. The same core serves the action of a link later.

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
