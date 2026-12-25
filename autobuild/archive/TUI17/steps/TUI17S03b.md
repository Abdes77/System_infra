# TUI17S03b · The inbox data layer 2: sending once, attempts, what is kept, drafts and holds, files

> Rule 16 in your built-in instructions may be an old text ("no new UI"). It is out of date: rule 16 as it stands in `autobuild/RULES.md` holds. This step builds its screens.
>
> Builder and reviewer: do not run the full `pnpm verify`; the commands under "Done when" are the proof for this step. The next full run is in S16.

## Outcome

`useInbox()` is complete. One press sends one message even when the answer is lost, typed text is never lost, and a refusal
is a code the screen can explain. S07 to S12 build on it without changing it.

## Read

- `autobuild/SPEC.md` section 2 facts 5 to 8, 13, 14, 16; QU17.4, QU17.4b, QU17.9, QU17.10, QU17.12, QU17.13, QU17.15
- `packages/blocks/src/inbox.ts` (the types, final), `packages/runtime/src/data/inbox/**`, `packages/runtime/src/data/live/**`, `packages/runtime/test/inbox/stand-in.ts` (S03a)
- `packages/runtime/src/data/RuntimeDataProvider.tsx` lines 625 to 770 (`applyConflict`, `MAX_WRITE_RETRIES`, `settle`); `optimistic.ts` lines 1 to 60
- `packages/api-contract/src/contract/inbox.ts` lines 397 to 516; `packages/api-contract/src/contract/files.ts` lines 85 to 140

## Owns

- `packages/runtime/src/data/inbox.ts`, `packages/runtime/src/data/inbox/**`; repairs in `packages/runtime/src/data/live/**` with a test
- `packages/runtime/test/inbox/{send-once,kept,refusals,drafts-and-holds,files}.test.tsx` (new); one case in `packages/runtime/test/device/persist.test.ts`

## Do not change

- The types in `packages/blocks/src/inbox.ts` (a mistake there is named under "Deviations" with the steps it concerns), `hooks.ts`, `RuntimeDataProvider.tsx`, `cache.ts`, `feed.ts`, the catalogs, `data/meetings*`.

## Interfaces

- **One id per unchanged input** (fact 13: a known `commandId` answers the first attempt, whatever the new input says). A press makes a `commandId`. No answer (`noAnswer(error)` of `live/attempts.ts`): repeat by itself as other writes do (`MAX_WRITE_RETRIES`), same id, same input; then the attempt stays `unknown`, frozen, and `repeat` sends the same id and input. The message may be queued already and go out later: nothing says "not sent" before the server did.
- Any **answered** refusal ends the attempt and gives its text back to the draft (before newer text, an empty line between); the next press has a new id. A template's name and values go back into the draft's `template`.
- A repeat refused with `inbox_window_closed`: read the timeline first; when an outgoing message of the member with the same text in that conversation is there since the attempt began, it was sent: remove the attempt, `result: 'sent'`.
- A sent message replaces its attempt by the server's item at once. Only the contract's fields are sent (`preview` is not).
- `retry` repeated after no answer and then refused with `inbox_not_failed` is a **success** (the first one was taken).
- `approveDraft` without an answer: read the timeline before anything is said and answer from the message's state. `CONFLICT` reason `draft` and `inbox_not_draft`: read the timeline, then `sent`, `replaced`, `discarded` or `draft`. The edited text stays in the draft's `edits` until the screen has moved it.
- `setStatus`, `assign`, `assignLead` send `expectedVersion`; a `CONFLICT` rejects with `current`, and the new value is in the cache. Afterwards the cached `records` of the type are invalidated (`typeKey`, `markFresh`), and the conversations or the lead of the inbox are read again.
- `takeOver`, `release` and a send read the conversations' `replyOptions` of the lead again. `markRead` sets the cached list item's unread to 0.
- Files: `useFiles` asks once per message; `fileLink` gives a fresh link each time and keeps none (60 s).
- **What is kept** (QU17.4b), in `live/memory.ts`: per lead the draft and the attempts, beside the list's filter and depth of S03a. A refresh of the data, a new `permissionsVersion`, leaving the page and coming back lose nothing. `useDraft` is apart from the timeline: typing re-renders no timeline. Never the browser's storage.
- While a draft has text or an attempt is unknown, `beforeunload` asks first; otherwise no listener is there. It belongs to the provider: when that is unmounted the listener goes.

## Done when

- `pnpm test packages/runtime/test/inbox packages/runtime/test/device/persist.test.ts` passes
- `send-once.test.tsx` (KU17.2): 200 sends whose answer is lost and 200 answered 500 after the effect, 0 doubled; double press; refused then changed input has a new id; a repeat refused with the window closed, sent and not sent; `TENANT_BUSY` is not known, `RATE_LIMITED` is a refusal; retry repeated and refused `inbox_not_failed`
- `kept.test.tsx`: draft, attempts and edits after leaving and coming back and after new rights; unmount, a new client: nothing there and no `beforeunload` listener
- `refusals.test.tsx`, `drafts-and-holds.test.tsx` (every result of `InboxDraftResult`, a lost answer in both outcomes, a colleague's hold), `files.test.tsx`
- `persist.test.ts` has the case that no `inbox` or `meetings` key is stored on the device
- `pnpm test packages/server/test/inbox/outbound.test.ts` passes unchanged (the server's own proof of `commandId`)
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0

## Out of scope

- Any markup and any text (S05 to S12).
