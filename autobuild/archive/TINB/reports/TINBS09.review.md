# TINBS09 review: queueOutbound, text splitting, the test transport

Independent review on Opus at high. I formed these findings before reading the builder's report.

## Problems found

1. **A draft payload that passed `checkInput` could still break the table's check (minor, fixed).**
   - `checkInput` limits a draft to `MAX_PAYLOAD_BYTES * 0.9`, measured as `JSON.stringify` bytes.
   - The check on `tenant.inbox_messages` measures `octet_length(payload::text)` instead. PostgreSQL writes jsonb text with a space after every `,` and `:`, so a draft made of many small values grows past the 10% margin. For example, `{ list: [1, 1, …] }` with 100,000 items is about 200 kB as JSON and 300 kB in jsonb text.
   - Such a draft passed the input check, and the step-1 insert then failed with a raw `23514` check violation. A caller would have seen a write failure instead of `VALIDATION`.
   - **Fix:** step 1's `validate` (`packages/server/src/inbox/outbound.ts`) now measures `octet_length($1::jsonb::text)` in the same transaction and throws `ValidationError` `draft` / `too_large` above `MAX_PAYLOAD_BYTES`.
   - **Test:** a new case in "stores nothing for …" (`packages/server/test/inbox/outbound.test.ts`). I loosened the check by hand to confirm the case fails without the fix (`code: '23514'`); it passes with it.

## Checked, no change needed

- **Store choice per author.**
  - The record is created only through the store the caller gives; the system store is never used as a fallback.
  - The conversation is read through that same store before anything is written, so a member cannot reply into a conversation hidden from them.
  - `author: 'member'` needs an actor with a `userId`.
  - `queueOutbound` cannot tell which store it was given. Passing the member's own `ctx.store` for `author: 'member'` is therefore TINBS17's job, as the doc comment and design 11 say; TINBS17's reviewer should check it.
- **Ids first.**
  - `message_id` and `command_id` both come from `newId()` and are written in step 1, before the record.
  - `store.create` gets both ids.
  - If the create throws but the record exists (a replay), the call still succeeds.
- **The three-change order and the crash points.**
  - A crash after step 1 leaves a `queued` row with no record. A crash after step 2 leaves a `queued` row with its record and no job. Both are tested through the `outboundHooks` seam.
  - When the store refuses the create, the step-1 row is deleted again (`inbox.message.released`). If that delete fails, the row is left for the sweeper. This is recorded in DECISIONS.
  - Step 3 writes the `job.inbox.send { messageId }` event, and for a member's send `unread_count = 0`, in one `commitChange`.
  - `last_message_*` and `last_channel` are not written.
- **The payload rule.**
  - A `queued` row has a null `payload`; only a `draft` row carries one.
  - A draft queues no job and is not counted toward, or refused by, the daily limit.
- **The daily limit.**
  - The count runs under a per-tenant, per-channel transaction advisory lock, so concurrent sends cannot both take the last free place.
  - The UTC-midnight bound is correct, and other channels have their own count.
- **No secret or message text in errors, audit rows, events or logs.**
  - Validation issues carry only a path and a code.
  - Audit detail and events hold ids, author and state only (the test checks the audit rows).
  - There is no logging.
- **`splitText`.** Identical to the source apart from the comment header. The source's four `units.test.ts` cases are carried over unchanged.
- **Transport.**
  - Matches the source with the stated renames (`connectionId` → `channelId`, `newId()`, the contract types).
  - A repeated idempotency key records nothing new.
- **Rules 7, 14 and 15.**
  - `THIRD_PARTY.md` has one row per copied file (owner's own code, commit `5e75fe36…`).
  - Nothing is copied from n8n or from the projects in SPEC section 4.
- **Frozen contract files.** The step changed none.
- **Tests.** The tests assert real outcomes (rows, records, outbox, unread, audit). None is weakened or mocked away.
- **`autobuild/FABLE_OWED.md`.** Appended the row the brief asks for.

## Commands run

- `pnpm test packages/server/test/inbox/outbound.test.ts packages/server/test/inbox/send/split.test.ts`: 2 files, 13 tests passed.
- `pnpm verify` (in the background): `Test Files 674 passed | 15 skipped`, `Tests 25551 passed | 24 skipped`, `verify: ok`, exit 0.
