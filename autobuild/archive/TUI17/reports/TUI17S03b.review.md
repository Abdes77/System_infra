# TUI17S03b, review

Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).

Reviewed: `git diff 484e449b8 6f352963a`, repaired on top of HEAD 8f030a260 in `/home/user/wt-c`. Nothing is committed.

Eleven faults found and repaired. Four could lead to a second message, or said "not sent" where nobody knows. The core held: one id per input, the automatic repeats, double presses, and what is kept per lead.

## Found and repaired

**Serious: could double a message, or claim "not sent" without knowing**

1. **A repeat answered `NOT_FOUND` gave the text back as "refused".** The server writes the queue row first and the record after it (`outbound.ts`). A repeat in between finds the `commandId`, finds no record, and answers `NOT_FOUND` although the message is on its way. A second press then had a new id. The attempt now stays unknown when the timeline does not show the message.
   Test: `send-once`, "with `NOT_FOUND` stays unknown ...".
2. **A timeline refused with `NOT_FOUND` or `FORBIDDEN` counted as "not sent".** After a change of rights the text came back and could go out twice. Now unknown.
   Test: `send-once`, "stays unknown when the member may not read the lead any more".
3. **The message was missed when the device's clock was more than ten minutes fast.** The search now also starts from the server's time of the newest message loaded at the press.
   Test: `send-once`, "is found when the device's clock is an hour fast".
4. **Without a loaded timeline, or with `sent_at` hidden, a guess was given as a fact.** Now unknown.
   Tests: `send-once`, "is not known when one stands shortly before the press ..." and "stays unknown when the time of the messages is hidden".

**Medium**

5. **`send` rejected with the raw load error when the later chunk could not be loaded** (the known fault). `send`, `repeat`, `approveDraft` and `discardDraft` now answer `refused` with `noAnswer: false`, because nothing was sent. The other calls, also those of the meetings, reject with a proper refusal.
   Tests: `not-loaded.test.ts` (new) and `later.test.tsx`.
6. **"Hello" and "Hello " were two messages.** The server trims a text, so the same words pressed again after no answer could go out twice. They are now one attempt.
   Test: `send-once`, "with only blanks more is the same message ...".
7. **Typed text went to the member before.** When `me` named another user while the lead stayed open, `useDraft` still wrote into the first user's memory. The new user's text did not appear and stood there when the first came back.
   Test: `kept`, "is not another member's, also when they sign in while the lead is open".
8. **An AI draft was called "discarded" when its conversation could not be read any more.** Now `refused` with the server's error.
   Test: `drafts-and-holds`, "is not said to be discarded when ...".
9. **A replaced draft was called "discarded"** when a poll took it off the screen during the call; the whole timeline was then read as well.
   Test: `drafts-and-holds`, "was replaced also when a read took it off the screen during the call".

**Small**

10. **After "Retry" of a message below the newest page, "failed" stayed on screen** although it had been taken. The message itself is read again now.
    Test: `send-once`, "the state is read again also below the newest page".
11. **An edited draft that was sent showed the AI's old words** until the next read, and for good below the newest page.
    Test: `drafts-and-holds`, "shows the member's words at once ...".

Each of these tests failed on the old code.

**The stand-in** looked for the `commandId` first; the server looks for it last. It also did not replay `records.update`. Both now follow the server. Two more cases were added; they guard behaviour that was right already: `refusals`, "the assignee of a lead whose answer is lost ...", and `kept`, "a refusal that comes while another lead is open ...".

**One existing case was changed.** `send-once`, "is found by its time when no timeline was loaded ..." expected "refused" with an equal message one minute old. That was the guess of fault 4. The message is now eleven minutes old and the expected result is unchanged; the one-minute case has its own test.

## Looked at and left

- **A small gap remains.** If the first call is still running on the server while its repeat is refused for another cause (window closed, rate limit), the timeline cannot show the message yet. The attempt is then "refused", and another press could double it.
- **An attempt can stay unknown until the app is reloaded**, for example for a deleted lead. There is no way to dismiss it, and the leave-page question stays with it.
- **A refused template loses its values** when the member chose another template meanwhile: the draft has room for one.
- **Equal words sent from two devices** within about ten minutes, not yet loaded here, can be taken for this attempt when a repeat is refused.
- **The leave-page question** is not asked while a message is `sending`, as the brief says. It also counts text of another user in the same client.
- **Approve, discard, assign, state, take-over and release after a lost answer:** compared with `ai/drafts.ts`, `handoff/locks.ts` and the contract. No other fault found.
- **What main changed since:** in the parts this layer calls, only who gets the window's end (`closesAt`). The layer needs no change.

## Files changed

- `packages/runtime/src/data/inbox.ts`
- `packages/runtime/src/data/inbox/access.ts`
- `packages/runtime/src/data/inbox/drafts.ts`
- `packages/runtime/src/data/inbox/sending.ts`
- `packages/runtime/src/data/live/later.ts`
- `packages/runtime/test/inbox/drafts-and-holds.test.tsx`
- `packages/runtime/test/inbox/kept.test.tsx`
- `packages/runtime/test/inbox/not-loaded.test.ts` (new)
- `packages/runtime/test/inbox/refusals.test.tsx`
- `packages/runtime/test/inbox/send-once.test.tsx`
- `packages/runtime/test/inbox/stand-in.ts`
- `packages/runtime/test/live/later.test.tsx`
- `docs/DECISIONS.md` (one line at the end)

No frozen contract file changed. Nothing was copied from elsewhere.

## Commands

- `pnpm vitest run --project browser` on `packages/runtime/test/{inbox,live,meetings}`, `packages/runtime/test/device/persist.test.ts` and `packages/blocks/test`: **4 failed, 1375 passed** (3 of 96 files failed). The same 4 fail with this review's source changes taken out; see the first item below.
- The brief's own five files and `persist.test.ts` are in that run and pass.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 each.
- `pnpm bundle:report`: shell 341.59 kB, against 341.51 kB without this review.

## For later steps

- **Four tests of later steps fail at this HEAD**: "mountBlock was given no variable ... in vars". The merged `test/mount-block.tsx` refuses a variable that was not named at the start. They are in `conversation-reply.test.tsx` ("starts with the conversation the customer wrote in last ..."), `conversation-timeline.test.tsx` ("no usable lead on the page", "starts anew for another lead") and `meetings/one-booking.test.tsx` ("takes the booking from a page variable ..."). Naming the variable in `vars` should repair them.
- **The shell is 341.59 kB**, over the track's limit of 325.26. Almost all of it comes from the later steps and main.
- **`conversation-reply.test.tsx`, "for a channel that is gone meanwhile ..."** expects `inbox_no_channel` for a named conversation without a thread. The server answers `NOT_FOUND` there. The stand-in was left as it is for that test.
- **For the API's owner:** a member who may create messages but not read the new one gets `NOT_FOUND` from `inbox.messages.send` after the message was queued (`messageItemOf` in `leads.ts`). The first press then says "refused" for a message that goes out. Found by reading, not run.

## Not checked

- `packages/server/test/inbox/outbound.test.ts`, a "Done when" item, and every other node test: not run, as ordered.
- The full `pnpm verify`, K1, K2 and every Playwright suite: not run, as ordered.
- The writes against the real server: compared by reading only.
- The leave-page question, and a chunk that fails to load, in a real browser.
- The code of the later steps, beyond what these interfaces touch.
