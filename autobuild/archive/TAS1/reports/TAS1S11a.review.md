# TAS1S11a: review

Five problems found and fixed, each with a test that fails on the code as it was built (8 new cases failed there). No frozen contract file was changed by the step or by this review.

## Found and fixed

1. **High: a spoken "yes" could pass as a typed one** (`typedParts.ts`). `spokenPart` was cleared when the field became empty; undo, or pasting back what was cut, then brought the dictated text back with `spokenPart: false`. The message would go without `spoken`, and by TAS1S06c the server would then not ask whether the statement was heard. Now a change into the field that is neither typing nor a deletion sets it again once something was spoken since the last `reset`. A field that is emptied and typed in again stays without it.
2. **Medium: pasted text marked as typed after a deletion** (`typedParts.ts`). A deletion was placed by `start`. The file says that `start` is where the composed text starts during a composition, and for `deleteEntireSoftLine` it is a caret inside the line; beside equal characters the marks then moved onto a pasted one (pasted `e`, typed `ee`, backspace). A deletion is now read from the two texts alone, and a unit stays typed only when it is so wherever the deleted text stood. This is stricter for cut and forward delete beside equal characters: the server then asks.
3. **Low: a paste with `data: ''`** that did put text in could leave the pasted character typed. An empty `data` of a paste or drop now counts as unknown. `getData('text/plain')` answers `''` when the clipboard has no plain text.
4. **Medium: a cancel refused as busy lost the end of the turn** (`runner.ts`). When the runner gave up and the server answered `TENANT_BUSY`, it threw, so what was saved stayed untold. It now asks again after the wait the server names, inside the 60 seconds. A cancel by the user waits as long before its second try, which came at once before.
5. **Low: the user cancels while the runner is giving up** (`runner.ts`). If the runner's own cancel failed, `send` threw although the user's cancel had an answer. It now answers that.

`docs/DECISIONS.md` has one line more for this.

## Checked, no change needed

- A retry cannot make a second turn: the id is made once, the same input is sent again, and only after `turn` answered `NOT_FOUND` for a turn never answered before. The server's `startTurn` answers an id it knows without running it.
- Six goings on, waits not counted, 60 seconds together, late answers after a cancel, order and stop of `confirmAll`, `changed` once, `speakable`, `heardSeq` by conversation.
- Paste, drop, replacement, yank, autofill, long `insertText`, undo and redo, unknown types, 200 and 201 parts, half characters, the 1,000 random sequences.
- No second implementation: the server's `typedParts` reads the ranges, this makes them. No file copied, no dependency added.

## Left as it is, for later steps

- S11b, TAS7: a final refusal on `continue` (`AI_UNAVAILABLE` above all) is thrown without a cancel, as the builder decided; TAS1S04 keeps that turn `working`. The screen should offer `goOn` or `cancel`, else a save made before it is told only with the user's next message.
- TAS3: `heard(seq)` names no conversation, so the newest answer with that `seq` is taken. Stop the playing when the conversation is changed, before the next answer arrives.
- A composition that passes 30 characters and then gets shorter keeps unmarked what stays the same at its ends. The brief says "at its final length"; this reading is the stricter one, and the server asks.
- A keyboard's clipboard of at most 30 characters that arrives as `insertText` counts as typed, as the brief says; the browser gives no way to tell.
- After speaking, replacing all the text in one go keeps `spokenPart`: a "yes" then needs the button.

## Commands

- `npx vitest run packages/runtime/test/assistant`: 3 files, 151 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The full `pnpm verify` was not run again, as the brief says for the reviewer.
