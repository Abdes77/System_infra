# TAS1S06c: review

No fault found in the code of the step. One gap in the tests is closed; two points for others stand below.

1. **Low (test): three cases of "no sentence" were not tested.** Added to `packages/server/test/assistant/turn-yes.test.ts`, no product code changed:
   - "an organisation unit and a file; one that is taken out has a sentence": a change that sets a unit, and a create with a file, give no `statement`; a "yes" is answered "press Confirm" and saves nothing. The same create without the file, and a unit that is emptied, have a sentence.
   - "two record types of one name, for whoever may read both": no sentence for a user who reads both types, one for a user who reads only the first.
   - With the two rules taken out of `sentenceOf` for a moment, both tests failed; the rules are back unchanged.

   The line "Not tested" in the builder's report is answered by this.

Not changed, because it is not of this step:

- **Low to medium, `packages/server/src/assistant/names.ts` (`file`), from an earlier step: the assistant cannot propose a change of a file field of a saved record.** For a record that is there, the card asks `files.info` with `typeId` and `recordId` only, but its input needs `fieldId` too. The call is refused, the card is hidden, and the proposal is refused. Found when the new test proposed such an update: no proposal was made. It fails on the safe side (nothing is saved). The repair is to pass the field's id in `recordCard` and on to `files.info`, with a test. My test uses a create for this reason.
- **For TAS1S08: "This was saved already" also answers a "yes" that is meant for a question of the model.** The brief asks for this text when the last answer's proposal is confirmed. With the switch off, a turn saves by itself, the model may ask "Shall I also ...?", and the "yes" then never reaches the model. Nothing wrong is saved. TAS1S08 should decide whether a proposal with `decided_by = 'switch'` counts here.

Tried, to make a "yes" save something the user did not read (by reading, by the tests, and by a trial that is deleted again):

- The path from `answerYes` to the save: the conversation is locked by `lockOpen` before `also` asks for the newest `seq` and for other turns at work, and the entry `yes` is written in the same transaction. `lastSeq`, `heardSeq`, the turn that gave the sentence and its hash are each needed; when one is missing the answer is "press Confirm".
- The sentence is made right before that transaction, not in it, as the builder says under `Deviations`. I agree: it reads through the caller's store on other connections, and the press does the same with its card.
- A "yes" at the same moment as a press (3 trials), a dismissal (3) and a cancel (3): at most one save each time, none after a dismissal, and the answer said what was true. The cancels all came before the save; one between the save and the answer was only read: the answer to the "yes" is then missing, and the card of the earlier answer says "confirmed".
- No model: `yes.ts` calls none, and `workOn` returns before `deps.run` for every answer but `model`, which is given only when no change waits, is saved or is being saved, or when the message is no "yes".
- Another user: conversation, turn and proposals are read by the caller's id. Grounds: the answer carries those of the history.
- Every refusal that a create or an update can meet has a text of its own, or the general one; `running` and `card_changed` cannot come up on this path.
- No second implementation, no stub, no copied file (no row for `THIRD_PARTY.md`), no protected path changed by the step.

Ran, on the final code:

- `turn-yes`, `turn-end`, `turn-resume`, `turn-procedures` of `packages/server/test/assistant` and `packages/server/test/ai/model-callers.test.ts`: 5 files, 191 tests passed.
- `node tools/verify.mjs --only typecheck` (ok in 55.5 s), `--only lint` (ok in 23.6 s), `--only check` (ok in 132.7 s).
- No full `pnpm verify` (order 1031); the open verify line of the builder's report is left as it is.

Changed frozen contract files: none, by the step or by this review.
