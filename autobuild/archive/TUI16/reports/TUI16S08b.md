STATUS: DONE

Every "Done when" item holds.

Verify: exit 0 in 6215 s

That run is of 29 December, 16:20 to 18:03 UTC, on the final content: `Test Files 3189 passed | 39 skipped (3228)`, `Tests 142686 passed |
86 skipped (142772)`, no red test. An earlier full run was cut off by a restart of the machine (its log ends at 15:35, no red test
up to there); it does not count. Nothing but this report was written after the run that counts.

## Done when

1. **`pnpm verify` exits 0**: the line above (`verify: ok in 6213.5 s`).

2. **`pnpm test packages/runtime/test/render`**: `Test Files 14 passed (14)`, `Tests 158 passed (158)`.
   - Red first, only the patch's test change applied: `drawer.test.tsx`, "gives the focus back to the element that opened it":
     `expected false to be true` (1 failed, 5 passed). The patch's second test ("moves the focus nowhere when a press on what cannot take
     it opened it") was green before the repair: it guards the repair, it does not show the fault.
   - New file `drawer-focus.test.tsx`, 8 cases, run with main's `DrawerHost.tsx` put back: 7 red (the focus was on `<body>`), green now:
     Escape; the close button; the page under the drawer drawn anew; a window opened in the drawer, both steps back; a drawer opened
     in a window; Escape with the window under the drawer; a page opened with the drawer in its address (its second half, the
     next opener). "What opened the drawer is gone" was green before and stays so.
   - **The draft had a fault, repaired:** it ignored what stands in the modal window. A record opened in the drawer from a window
     (`useRecordOpener` does that) gave the focus to the page under the window. With the plain draft "a drawer opened in the window gives
     it back into the window" is red (1 failed, 13 passed). Now an element in the window counts as an opener, and the window's own
     opener is kept behind it, because Escape closes the window first.
   - Main had not changed the two hosts or `opener.ts` since the patch was made (same git blobs).

3. **Both browser specs** with `toBeFocused()` after the drawer closes, one run with `--trace off`, `6 passed (1.5m)`:
   - `e2e/ai-chat.spec.ts`: passed, 8.2 s (the chip has the focus).
   - `e2e/a11y/ai-chat.spec.ts`: 2 passed, 6.6 s and 7.7 s (the button in the table has the focus).
   - No new test case, no longer time limit. `tui16-checks.mjs awaited` on both: `awaited: 2 files`.
   - `e2e/a11y/shell.spec.ts`: 3 passed, 41.6 s, 3.9 s and 2.4 s; not changed.

4. **Part 4**: `pnpm test apps/client/test packages/blocks/test/chat`: `Test Files 66 passed (66)`, `Tests 1354 passed (1354)`. The tests are in
   `apps/client/test/shell-entries.test.tsx`, "as the chat behaves on its page", with the real shell; red before the repair, green now:
   - Escape with the open list, from the question, an entry and the close button: it closed the panel (3 red). Now the list first,
     then the panel.
   - **Did not happen:** Escape on the question before a delete closed that only, already before. Its test was red at the next step only
     (the list beneath it).
   - A conversation that is full, closed or gone while the panel has the focus: the focus stayed on the panel itself (3 red), because the
     drawer takes it when the input goes. Now it goes to the button that leads on.
   - The sentence for a chat that is not kept: "This conversation is not kept: it ends at the latest when you reload or close this page."
     (red: the new text was not there). `conversation.test.tsx` expects the new sentence.
   - A list opened anew did not read again (1 red). Now it does with its button, and with the panel when it was left open.
   - Beside these, not seen red: the last "Load more" lost the focus by the same reading of the code, and has the same repair. That test,
     the two others added to `packages/blocks/test/chat/list.test.tsx` and "a record opened over the panel closes alone" were written after
     the repair and were not run without it.
   - Also seen in Chromium with a spec written for one run and removed (passed, 5.1 s): Escape on the list and on the question, the list
     read again with the panel, the focus on the way on.

5. **`node autobuild/steps/tui16-checks.mjs shell 346 chat-block conversation-list answer-chart`**: `first load 345.18 kB of 346, nothing of the chat in
   it; found in chunks: chat-block, conversation-list, answer-chart`. Only 0.82 kB are left for later steps.

Also run, because the hosts are shared: `modal`, `blocks-list`, `blocks-form`, `blocks-actions`, `blocks-calendar` (21 passed) and
`dialog-place` (5 passed) in the browser.

## A row of a list, by keyboard

The case of the brief is over: a row of the list block takes the focus today (`tabIndex={0}`, Enter or Space opens it), a card of the
board too (Enter), and an entry of the calendar is a button. So a person who works by keyboard opens a record there and gets the
focus back on it. Read from the code; the drawer was not closed from each of these blocks in a test. A press with the pointer on
something that cannot take the focus still notes nothing, and the focus is then on the page after closing.

## Deviations

- `apps/client/src/views/ask-panel.tsx` is not changed: the faults were in the chat block, so a chat in any drawer or window has the repair.
- `records:chat.history.notKept` stays in the catalog and is used by nothing now: the rule of the track keeps the existing texts as they are.
  It can go when that rule ends.
- A list left open is read again each time the focus comes into the chat from elsewhere, one small request each time. Nothing else
  tells the block that its panel was opened again.
- On `/chat` in a wide window the list is always shown and never "opened", so it shows what the panel added only after the next answer,
  a closing or a reload.

Code search (rule 14): none, this is platform code; the way to stop Escape is the one of `packages/ui/src/formula-editor/FormulaEditor.tsx`.

Skipped: nothing.
