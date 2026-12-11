# TINBS17 · Member procedures: conversations, messages, leads

## Outcome

Members read and answer the inbox through the API, lead-centred as the owner asked: leads by
their latest message with their platforms and unread count, and one lead's cross-channel
timeline. Records come only through the caller's `ctx.store`; operational state is joined only
for ids the store returned. Design 5 (the `inbox.conversations.*`, `inbox.messages.*` rows) and
13 L4; `autobuild/SPEC.md` the member half of QINB.15, QINB.94, KPI KINB12. (Split from
TINBS11 by the plan so each half stays one sitting.)

Add to `packages/api-contract/src/contract/inbox.ts` and `packages/server/src/procedures/inbox.ts`
(created by TINBS11), each with feature `inbox.core`, no grant, `effect`, documented errors:

- `inbox.conversations.list` (list query on the bound type through `ctx.store.list`, plus
  `{ channelKind, state }` for the returned ids only), `.get` (`NOT_FOUND` when the store does not
  return it), `.setStatus`, `.assign` (through `ctx.store.update` with `expectedVersion`).
- `inbox.messages.list` (`{ conversationId, cursor? }` → rows plus delivery state for returned ids),
  `.send` exactly as design 13 L4: `{ leadId, conversationId?, channel?, text, commandId }`;
  without `conversationId` the conversation of the lead's latest inbound message, or of `channel`;
  `inbox_no_channel` when the lead has none there; the lead and the conversation must be readable
  (`NOT_FOUND`); `ctx.store.create` with the member's rights (`FORBIDDEN` without create) through
  `queueOutbound` (TINBS09) with `ctx.store`. `.retry` (`{ messageId }`; only a `failed` outbound message the
  caller can read).
- `inbox.leads.list`, `inbox.leads.timeline`, `inbox.leads.markRead` exactly as the design 13 L4
  table: `list` → `ctx.store.list` on the bound lead type sorted by `last_message_at` desc (filter
  `channel` as `hasAny` on `channels`, `assignee`; `limit` ≤ 50); with `unreadOnly` the page is
  read by keyset over `inbox_lead_state` (`unread_count > 0`, `last_message_at` desc, `lead_id`),
  then `ctx.store.getMany(leadType, ids)`, order kept, unreadable leads dropped (the page may be
  short), the cursor from the state table; each row with `channels`,
  `last_message_preview`, `last_channel` (record fields the caller may read; hidden fields stay
  out) and `unreadCount`, `lastInboundAt` from `inbox_lead_state` for the returned ids only;
  `timeline` → `NOT_FOUND` unless `ctx.store.get(leadType, leadId)` answers, the lead's
  conversations through `ctx.store.list` (filter `lead = leadId`), their messages through
  `ctx.store.list` on the message type (filter `conversation in [...]`, at most 200 conversation
  ids, `sent_at` desc, keyset on `(sent_at, id)`, `limit` ≤ 100), each item `{ message row,
  conversationId, channel, deliveryState }`; a conversation the caller cannot read is left out
  without a sign; `markRead` → needs read on the lead, sets `unread_count` 0, `last_read_at`,
  `last_read_by` in one `commitChange`.
- Isolation inputs for these ten procedures in `packages/server/test/isolation-inputs/inbox.ts`
  (every id swapped to B's), extending the world of TINBS11 with a lead, a conversation and a
  message per tenant.
- KPI KINB12 in `packages/server/test/inbox/leads-kpi.test.ts`, in the pattern of
  `packages/server/test/notifications/kpi.test.ts`: a short form without timing in a plain `pnpm
  test`; the full form only with `INBOX_KPI=1`: 3 tenants, 300 people writing on 2 channels each
  with a shared email or phone, through the test channel webhook and the ingest with worker
  concurrency above 1: every person has exactly one lead; then 10,000 leads and 2,000 messages
  seeded in bulk by `insert … select … generate_series` as the migrator (the record store has no
  bulk create), and timed only once the indexed fields are `ready` (`docs/HOWTO.md` "Flag a field
  indexed"): `inbox.leads.list` first page of 50 p95 at most 300 ms; a timeline page p95 at most
  300 ms.

## Read

- `docs/design/part-36.md` 5, 6 cases 5 and 8, 13 L3–L4; `autobuild/SPEC.md` QINB.15, QINB.94, KINB12
- `packages/api-contract/src/contract/inbox.ts`, `packages/server/src/procedures/inbox.ts` (TINBS11)
- `packages/server/src/procedures/records.ts` (how `ctx.store` list, get, update are called and errors mapped; first 120 lines)
- `packages/records/src/contract.ts` lines 330–440 (`ListQuery`, `RecordStore`, `getMany`)
- `packages/server/test/notifications/kpi.test.ts` lines 1–60; `docs/HOWTO.md` "Flag a field indexed"
- `packages/server/src/inbox/outbound.ts` (TINBS09), `binding.ts` (TINBS02)

## Owns

- `packages/api-contract/src/contract/inbox.ts`, `packages/server/src/procedures/inbox.ts` (additions), `packages/server/src/inbox/leads.ts` (the lead queries)
- `packages/server/test/procedures/inbox.test.ts`, `packages/server/test/inbox/leads-kpi.test.ts`
- `packages/server/test/isolation-inputs/inbox.ts`, `packages/server/test/isolation/world.ts` (additions)

## Do not change

- Every frozen file; the tests of TINBS01–TINBS11; `e2e/**`; no page or block (builder rule 16).

## Interfaces

- Provides the eighteen `inbox.*` procedures to the deferred screens (`autobuild/UI_DEFERRED.md`
  rows of TINBS16) and TINB3's takeover procedures, which sit beside them.

## Done when

- `pnpm verify` exits 0 (run it in the background)
- `pnpm test packages/server/test/procedures/inbox.test.ts` passes: a member without read on
  conversations gets `NOT_FOUND`, without create on messages `FORBIDDEN`, without update cannot
  set status or assignee; `leads.list` order, filters, paging and unread counts; the timeline
  across two channels in order, a conversation the member cannot read absent, paging stable on
  equal `sent_at`; `unreadOnly` paging; `markRead`; `send` by `leadId` to the latest inbound
  conversation, by `channel`, and `inbox_no_channel`
- `INBOX_KPI=1 pnpm test packages/server/test/inbox/leads-kpi.test.ts` passes (KINB12)
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts` passes
- `pnpm kpi:k1 --gate` passes, its detail covering all eighteen `inbox.*` procedures (run it in the background)

## Out of scope

- The attack-case file and the permission matrix (TINBS13); takeover and drafts (TINB3);
  merging leads (TINB4).

## For the reviewer (independent: you did not see the work)

This changes permissions (ten procedures reading records and returning operational state). Check
that no record is read outside `ctx.store`, that `unreadCount`, delivery state and channel kind
are returned only for ids the store returned in this call, that the timeline cannot be made to
show another lead's conversation or an unreadable one (filters built from ids the store gave,
never from input alone), that `send` cannot target a conversation of another lead, and hidden
fields. Do not read `autobuild/reports/TINBS17.md` before you have formed your own findings. Then
append one row to the table of `autobuild/FABLE_OWED.md`, in its format:
`| TINB | TINBS17 | independent review of inbox.conversations.*, inbox.messages.*, inbox.leads.* (permissions, ids re-checked) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md |`.
