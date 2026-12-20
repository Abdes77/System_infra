# TINBS17 review (independent; findings formed before reading the builder's report)

## Problems found

1. **`inbox.messages.send` answered another user's message for a reused `commandId`** (medium,
   correctness and a user boundary). `queueOutbound`'s new replay (`earlierOf` in
   `packages/server/src/inbox/outbound.ts`) looked up the earlier outbound row by command id
   across the whole tenant and returned that message, whoever had sent it. A member who gave
   another member's command id got that member's message back as if it were their own send, and
   their own message was dropped without a sign. The record store's own rule (records.md §6.14,
   `claimCommand`) answers `key_reused` to any use of a command id by another user.
   **Fixed:** `earlierOf` now also reads `tenant.command_log` for the command id. When the log
   holds another user or staff id, the answer is `VALIDATION` `key_reused` (path `commandId`),
   nothing is written and nothing of the earlier message is returned. When no log row exists (the
   record not written yet, or the row swept after 14 days), the earlier row is still answered.
   The check runs at both points that call `earlierOf` (before the write, and under the advisory
   lock). Test added in `packages/server/test/procedures/inbox.test.ts`, case "sends by lead to
   the conversation of the latest inbound message": the desk sends with the admin's command id
   and gets 422 `key_reused`, the first message's id is not in the answer, and no outbound row is
   written. The contract doc of `send` names `key_reused`, and a line was added at the end of
   `docs/DECISIONS.md`.

2. **The `unreadOnly` cursor can carry the id and `last_message_at` of a lead the caller cannot
   read** (low, not changed). The cursor is built from the last row of `inbox_lead_state`, as the
   brief asks ("the cursor from the state table"). That row may belong to a lead that `getMany`
   dropped, so the opaque cursor can contain that lead's id and time. The id cannot be used to
   read anything: every read goes through the store. Hiding it would need a sealed cursor, which
   is a design change, so it is only noted here for TINBS13's attack cases.

## Checked, no change needed

- **Records only through `ctx.store`.** Every record comes from `ctx.store` (`get`, `list`,
  `getMany`, `update`, `create` through `queueOutbound`). Thread state, delivery state and lead
  state are each read for `idsOf(rows)` or for ids of conversations the store returned in the
  same call.
- **Messages.** `messageItemOf` gives a channel kind only for a conversation the caller can read.
- **Timeline.** `NOT_FOUND` unless the store returns the lead. The conversation filter is built
  from the ids of `leadConversations` (filter `lead = lead.id`, re-filtered on the returned
  values). Message rows are filtered again against that id set. An unreadable conversation is
  left out, and a missing read right on conversations means none.
- **`send` targeting.**
  - A given `conversationId` must be readable and its `lead` value must equal the readable
    lead's id, otherwise `NOT_FOUND`.
  - Without it, the candidates are only the lead's readable conversations.
  - `queueOutbound` checks again that the conversation is readable and creates the record with
    the member's store (`FORBIDDEN` without the create right).
- **Hidden fields.** Lead items take `channels`, preview and channel from the row the store
  cut. `unreadOnly` filters on those rows. A hidden preview is null (this is tested).
- **Write procedures.** `setStatus` and `assign` read through the store first (`NOT_FOUND`),
  then call `store.update` with `expectedVersion`. `markRead` and `retry` need a readable record
  and write through `commitChange`. The retry SQL is limited to `direction = 'out'` and
  `state = 'failed'`, and to the bound type.
- **SQL safety.** Every query is parameterised and every id goes through a UUID check before a
  `uuid[]` parameter. The `unreadOnly` cursor is strictly decoded.
- **Contract.** All ten procedures have feature `inbox.core`, no grant, an `effect`, and
  documented errors. They match the ARCHITECTURE rows that were added.
- **Isolation inputs.** Every id is swapped to B's. The world seeds a lead, a conversation, an
  inbound message and a failed outbound message through the ingest.
- **Tests.** They are honest. Nothing is mocked: real store, real roles, ingest-stored messages.
  The KPI test asserts its targets only with `INBOX_KPI=1`, as the brief asks.
- **Scope.** No frozen contract file was changed by the step. No file was copied (no
  `THIRD_PARTY.md` row needed). No UI was built.

## Commands run after the fix

- `pnpm verify`: exit 0 (680 files passed, 15 skipped; 25706 tests passed, 24 skipped).
- `pnpm test packages/server/test/procedures/inbox.test.ts`: 18 passed.
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts packages/server/test/inbox`:
  17 files, 629 tests passed.
- `pnpm kpi:k1 --gate`: 0 leaks (1230 cases; tenant procedures covered 106 of 106).
- I did not run the full KPI form `INBOX_KPI=1 pnpm test packages/server/test/inbox/leads-kpi.test.ts`
  again, because the fix does not touch the paths it times. Its short form passed within
  `pnpm verify`.

## Files changed by this review

- `packages/server/src/inbox/outbound.ts` (`earlierOf`: the actor check, `key_reused`)
- `packages/server/test/procedures/inbox.test.ts` (the `key_reused` assertions)
- `packages/api-contract/src/contract/inbox.ts` (doc of `send`)
- `docs/DECISIONS.md` (one line at the end)
- `autobuild/FABLE_OWED.md` (the row the brief asks the reviewer to append)
