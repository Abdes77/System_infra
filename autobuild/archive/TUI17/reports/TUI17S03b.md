STATUS: DONE

# TUI17S03b: the inbox data layer 2: sending once, attempts, what is kept, drafts and holds, files

Shell after: 323.99 kB (324.17 before this step, limit for the track 325.26). The inbox chunk (`assets/access-*.js`) is 7.29 kB, 3.64 before.

**One "Done when" item was not run here, as ordered for this worktree:** `packages/server/test/inbox/outbound.test.ts` is a node test; the orchestrator runs it. No server file was changed.

## What exists now

`useInbox()` is complete; no member answers `not_built` any more. In `packages/runtime/src/data/inbox/`:

- `sending.ts`: `send`, `repeat`, `retry`, `markRead`. `drafts.ts`: `approveDraft`, `discardDraft`. `changes.ts`: `setStatus`, `assign`, `assignLead`, `takeOver`, `release`. `access.ts`: the hooks, now with `useDraft`, `useFiles`, and `fileLink`.
- `leaving.ts`: the question before the page is left. It is only in the later chunk. It learns that the provider is mounted from the observers of the query `me`, so `RuntimeDataProvider.tsx` is unchanged.
- `layer.ts`: what these share. `pages.ts`: new `withItem`, `changePages`, `takeNewest`.
- `live/attempts.ts`: new `repeated` and `once`; `live/memory.ts`: new `isKept` and `onMemory`. **S04 can use `repeated` and `once` for `book`.**

## Done when

1. `pnpm test --project browser packages/runtime/test/inbox packages/runtime/test/live packages/runtime/test/data packages/runtime/test/device packages/blocks/test/inbox` (contains `test/inbox` and `persist.test.ts`)

       Test Files  38 passed (38)
            Tests  493 passed (493)

2. `send-once.test.tsx` (KU17.2): 200 sends with a lost answer and 200 answered 500 after the effect; a third each lose one, two or all three calls, the last kind repeated by hand; 200 messages, 200 ids, 0 doubled. Also double press; refused, changed input, new id; a repeat refused with the window closed, sent and not sent; `TENANT_BUSY` and `RATE_LIMITED`; retry repeated and refused `inbox_not_failed`, also over two presses.
3. `kept.test.tsx`: draft, attempts and edits after leaving and coming back and after new rights; a new client has nothing and no `beforeunload` listener; the listener goes with the provider; 20 typed characters draw the timeline 0 times.
4. `refusals.test.tsx`, `drafts-and-holds.test.tsx` (`sent`, `replaced`, `discarded`, `draft`, `refused`; a lost answer in both outcomes; a colleague's hold), `files.test.tsx`: pass.
5. `persist.test.ts`: new case, no `inbox` or `meetings` key is stored on the device.
6. `packages/server/test/inbox/outbound.test.ts`: **not run**, see above.
7. `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 each (`selftest ok: 227 fixtures of 37 checks`). Run directly, not through `tools/verify.mjs --only`, as ordered.

Also `pnpm bundle:report`: exit 0.

28 faults were put into the code one at a time; 22 were caught at once. For four of the other six, cases were added that now catch them. The last two showed code that was not needed, and it was removed.

## For the next steps (S07 to S12)

- `send` itself takes the pressed text or template out of the draft, and a refusal puts it back. The screen clears nothing.
- After a draft result, an entry still in `edits` did not go out: move it to the reply box, then remove it. If it went out, the layer has already removed it. When the member cancels an edit, remove the entry too, or the question before leaving stays.
- `patch({ edits })` replaces all edits: spread the old ones.
- `assignLead`, `fileLink` and the check of a refused repeat need the page's record types, which the hooks find. A component that calls them must have one of the reading hooks (not only `useDraft`) mounted in the same block.
- `setStatus`, `assign`, `takeOver` and `release` reject with `noAnswer: true` when the answer is lost; the new state is then read again.

## Existing code (rule 14)

No search: platform glue. Reused: `MAX_WRITE_RETRIES`, `replaceRow`, `markFresh`, `typeKey`, `attemptFor`, `toRefusal`, `memoryOf`, `newId`, TanStack Query. Nothing copied.

Deviations:

- **Every** refusal of a repeat reads the timeline first, not only `inbox_window_closed`. The server checks the window (`send/window.ts`, before `queueOutbound`), the conversation, the right and the template before it looks for the `commandId`, so such a refusal says nothing about the call before. While the timeline cannot be read, the attempt stays unknown.
- `NOT_FOUND` for an AI draft is handled like `inbox_not_draft`: a discarded or replaced draft loses its record, so this is what the server answers.
- "Since the attempt began" means: not among the messages loaded at the press, and not older than the press with ten minutes allowed for the clocks. Without loaded messages the time alone decides.
- The same words pressed again while their attempt has no answer are that attempt, not a second message.
- The question before leaving also covers typed template values and edited AI drafts.
- State, assignee of a conversation and the hold are not repeated without an answer: their calls have no `commandId`.
- `test/inbox/mount-inbox.tsx` (S03a) got an option for a second component; `merge.test.tsx`, `attempts.test.ts` and `memory.test.tsx` got cases. No existing assertion was changed. New helper `test/inbox/open-lead.tsx`.
- The choices are in `docs/DECISIONS.md` (one line).

Skipped:

- Not run, as ordered: `outbound.test.ts` and every other node test, the full `pnpm verify`, K1, K2, every browser (Playwright) suite. No `docs/HUMAN_TODO.md` entry: nothing is needed from a person.
- Not checked: the writes against the real server (the stand-in follows its code as read), and the browser's own question before leaving in a real browser (the tests see the event being held).

## In the main tree (added by the orchestrator, 24 December 2026)

Built in a side worktree, applied here on top of the reviewed steps before it. Conflicts with the review of S03a in `access.ts` and `pages.ts` were settled with the joined version of the side tree. `packages/server/test/inbox/outbound.test.ts` was run here: 6 passed. Browser project, `packages/runtime/test` and `packages/blocks/test`: 135 files, 2236 tests passed.

Shell before: 334.34 kB. Shell after: 334.32 kB. At most 335.53 (main at 3dc414200 is 331.53); numbers further up are from before main was merged.
