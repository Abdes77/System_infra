STATUS: DONE

# TINBS09 · queueOutbound, text splitting, the test transport

## Done when

- `pnpm verify` exits 0. Ran it in the background: the log ends in `Test Files 674 passed | 15 skipped (689)`, `Tests 25551 passed | 24 skipped`, `verify: ok`, exit 0.
- `pnpm test packages/server/test/inbox/outbound.test.ts packages/server/test/inbox/send/split.test.ts` passes: `Test Files 2 passed (2)`, `Tests 13 passed (13)`. The cases:
  - **Sales member queues a reply with their own store.** The member store is built by `accessFor`, the same way as `ctx.store`. The row is `queued`, has no payload and has `queued_at` set. The ids are `newId()`, with a separate `command_id`. The record's `createdBy` is the sales user, with `author = member`, `author_user` set, `direction = out` and the body trimmed. One `job.inbox.send { messageId }` is queued. Unread goes from 1 to 0. The lead's values are not changed. Two audit rows are written and neither contains the message text.
  - **Viewer without create.** Gets `FORBIDDEN`. No outbound row remains (not even a `queued` one without a record), no job is queued, and unread stays at 1.
  - **Cut after step 1** (through the test seam `outboundHooks.afterStep`): the row is `queued` and there is no record. **Cut after step 2:** the row is `queued`, the record exists, and there is no job. In both cases unread is unchanged.
  - **AI draft.** The row is `draft` with the same payload and `queued_at` null. The record is created and no job is queued. A `system` message through the system store is queued, and unread stays unchanged because only a member's send clears it.
  - **Bad input** (ported from the source's "stores nothing" case). Empty text, text that is too long, a bad conversation id, `member` with no user, an unknown author, and an oversized draft each give `VALIDATION`. An unknown conversation gives `NOT_FOUND`. No row and no job is written in any of these cases.
  - **Daily limit.** The channel is pre-filled with `MAX_OUTBOUND_PER_CHANNEL_PER_DAY - 1` sends from today, plus some from yesterday and some drafts. The next send succeeds and the one after is refused with `channel` / `inbox_send_limit`. A conversation on another channel still sends, and a draft is still kept past the limit.
  - **Split.** The source's four `splitText` cases are unchanged. There are also transport cases: a part is recorded with its key, a repeated key records nothing new and returns the first id, `failNext`, signals, and media.

## Files

- `packages/server/src/inbox/outbound.ts`: `queueOutbound(db, actor, { conversationId, author, text, draft? }, store)`, `outboundHooks`, `INBOX_SEND_JOB`
- `packages/server/src/inbox/send/split.ts`: `splitText`
- `packages/server/src/inbox/channels/test/transport.ts`: `MemoryTestTransport`, `TestChannelTransport`
- `packages/server/test/inbox/outbound.test.ts`, `packages/server/test/inbox/send/split.test.ts`
- `THIRD_PARTY.md`: three rows. `docs/DECISIONS.md`: two TINBS09 lines.

## Deviations

- **A refused record create removes the step-1 row.** When the store refuses the record create (for example a member without the create right), `queueOutbound` deletes its own step-1 row in a `commitChange` (event `inbox.message.released`) and rethrows the store's error. The brief only asks that no row stays `queued` with a record; this goes further and leaves no row at all. A real crash still leaves the row for the sweeper.
- **Step 1 emits an event.** `commitChange` refuses a change with no event, so step 1 emits `inbox.message.reserved { messageId, conversationId, state }`, which carries ids only.
- **Conversation read check.** Before writing anything, `queueOutbound` reads the conversation through the store it was given and answers `NOT_FOUND` if that store cannot see it. This applies the member's read right as well as their create right.
- **Daily limit count.** The limit counts the channel's outbound rows created since UTC midnight, excluding drafts, and holds an advisory lock on the channel while it checks. No index covers `(tenant_id, channel_id, created_at)`. That is fine at 2,000 a day, but a later migration could add one.
- **Transport tests location.** The transport's tests are in `send/split.test.ts`, which this step owns, rather than in a new file outside "Owns". In the transport, `connectionId` became `channelId`, the types come from `channels/contract.ts`, and the fake id is made with `newId()`.
- **Left to later steps.** The source's per-reply idempotency key and `handledThroughSeq` are not ported: they belong to TINBS17 (procedure `commandId`) and TINB3.
- **Existing code search (rule 14 / 15).** This step is a port from the owner's repository (rule 15). The files were copied from the local clone at `5e75fe36b576617e6b0c1c77781239d5c18196c1`. No npm search was needed.
- **No UI** was built, so there are no `UI_DEFERRED` lines.

## Skipped

- None. There is no live check: the step needs no account or key.
