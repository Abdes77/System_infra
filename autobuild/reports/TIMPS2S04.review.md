# Review of TIMPS2S04 · Records that were there before, and what a restore does to an undo

One fault found in the source and corrected. Two conditions were held by no test; each has one now. No frozen contract file and no protected path was changed, by the builder or by me.

## Found and changed

| # | What | How serious | Change |
| --- | --- | --- | --- |
| 1 | `tookBack` (`packages/server/src/intake/undo-update.ts`) took a write with the undo id for the undo's own when every value *in that write* was an old one. A save by the project's owner with that id that gave back one of two values, or changed nothing at all, passed. The row became `undone` and the record counted as restored, while the rest of the import stayed in it. | Low: the owner has to know the undo id (I did not search whether any procedure answers it), and it harms only their own import. But the result is wrong without a word. | The write is the undo's when with it every old value is back, by that write or by one before it (the undo leaves out what a person had put back). Seen red before the change: "one of two old values" and "nothing at all". Three more cases for the new code, among them "the write of a cut-off slice is known by what it left to others, and not by what they did after". |
| 2 | A record with two kept rows counts under the reason of the row with the lowest `seq` (brief): held by no test | Low: a wrong number | Test "kept for another reason than the record: …" |
| 3 | What a later run for people wrote into a record the load made does not keep that load's own reference (`row.madeHere` in `ownVersions`): held by no test | Medium: records that point at each other would stay, as `in_use` | Test "goes with the record when a later run for people wrote that too" |

`undo-updated.test.ts` has 54 tests, 48 before. No test was loosened or removed. One line was added to `docs/DECISIONS.md` for number 1; it narrows the builder's line about the same question.

## Tried

- 25 changes to `undo.ts` and `undo-update.ts`, one at a time against `undo-updated.test.ts` as the builder left it. 23 made a test fail; the other two are numbers 2 and 3, and both fail a test now.
- 4 changes to the new `tookBack`: two passed at first or proved too little, so I added the last two cases of number 1; all four fail a test now.
- The files were put back after each change.

Not held by a test, as the builder reports: system fields left out of the old values, and the limit of `leftToWrite` to saves up to the version read. I read both and did not try them again. The second changes no answer as far as I can see, since the store then decides the same.

## Ran

- `timps2-gate.mjs beside` with the five files of "Done when": exit 0, 165 tests passed.
- `green mark`, `red case matrix`, `fences`: exit 0 each.
- As the last command, `timps2-gate.mjs run TIMPS2S04`, detached, since source and tests changed. It was running when I wrote this; I do not know its result.

## Only read

- The brief, design 5.6, the store (`merge.ts`, `history.ts`, `written.ts`, `update`, `withCommand`), `mark.ts`, `targets.ts`, `intake.stop`, the job, case 18 and the test helpers. I ran case 18 but took no condition out against it.
- The order of the reasons is that of the brief. The present version is read before the history, and it is the one sent to the store.
- `moveLinks` in `settle.ts` does for `setLinks` what the code before it did; the tests of `settle` pass.
- Tenant boundary: every new statement names the tenant. Audit entries and events hold ids, codes and numbers; the reason `cannot_restore` names no record.
- The builder's deviations are in the report or in `docs/DECISIONS.md`, and I agree with them. The corrected test of S03 expected a failure that was true only until this step.
- No copied file, so no row in `THIRD_PARTY.md`. No stub, no screen.

## Left open

- The builder's open point stands: an owner who sends the undo's id between the reading of the page and the undo's write is answered by the command log as if the undo had written. It is in `docs/DECISIONS.md`.
- For S05: no procedure may answer `undo_command_id`. This point and number 1 both rest on people not knowing it.
- The step touches rights and tenant data. This review did not see the work being built, which is what `CLAUDE.md` asks for.
