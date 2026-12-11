STATUS: DONE

# TINBS17 · Member procedures: conversations, messages, leads

Attempt 2. The work of attempt 1 was kept; the one fault of attempt 1 (an edit to
`autobuild/steps/TINBS12.md`) was undone by the orchestrator, and nothing under `autobuild/`
other than this report was changed in this attempt. Every check below was run again in this
attempt against the working tree.

## What was built

- `packages/api-contract/src/contract/inbox.ts`: ten member procedures with feature `inbox.core`,
  no grant, `effect` set (`read` for `conversations.list/get`, `messages.list`, `leads.list/timeline`;
  `change` for the others), and documented errors: `inbox.conversations.{list,get,setStatus,assign}`,
  `inbox.messages.{list,send,retry}`, `inbox.leads.{list,timeline,markRead}`.
- `packages/server/src/inbox/leads.ts` (new): the lead queries and operational state. Records only
  through the caller's `ctx.store`; thread state, delivery state and lead state are read only for
  ids that store returned in the same call; every store filter (the lead's conversations, the
  timeline's `conversation in [...]`, at most 200 ids) is built from ids the store gave.
  `unreadOnly` is a keyset page over `inbox_lead_state` re-checked with `store.getMany` (order
  kept, unreadable leads dropped, cursor from the state table). `markRead` needs read on the lead
  and writes `unread_count = 0`, `last_read_at`, `last_read_by` in one `commitChange`.
- `packages/server/src/procedures/inbox.ts`: the ten handlers; store errors mapped as in `records.*`
  (`NOT_FOUND`, `FORBIDDEN`, `CONFLICT`, `VALIDATION`), binding errors as `VALIDATION` path `inbox`.
- `packages/server/src/inbox/outbound.ts` (wiring): `queueOutbound` takes an optional `commandId`
  so `messages.send` is idempotent by `commandId` (advisory lock on the command id; a replay answers
  the earlier message and writes nothing). Its TINBS09 tests still pass unchanged.
- `packages/server/src/inbox/locales/en.json`: `inbox_not_failed` text.
- Tests: `packages/server/test/procedures/inbox.test.ts` (18 cases), `packages/server/test/inbox/leads-kpi.test.ts`
  (KINB12, short form in plain `pnpm test`, full form with `INBOX_KPI=1`).
- Isolation: `packages/server/test/isolation/world.ts` seeds per tenant a lead, conversation and
  inbound message (through `stageInbound` and the ingest) and a failed outbound message;
  `packages/server/test/isolation-inputs/inbox.ts` has inputs for the ten procedures with every id
  swapped to B's; `packages/server/test/isolation-inputs/types.ts` gains the matching `TenantIds` fields.
- `packages/server/test/billing-stage/matrix.test.ts`: the five new read procedures added to the
  list of reads the classification test expects (a stricter check, nothing loosened).
- Docs: `docs/ARCHITECTURE.md` (three rows in the tenant procedures table), `docs/DECISIONS.md`
  (seven TINBS17 lines at the end), `docs/KPI_LOG.md` (KINB12 row).

## Done when

1. `pnpm verify` exits 0 (run in the background):
   `pnpm verify` -> `Test Files 680 passed | 15 skipped (695)`, `Tests 25706 passed | 24 skipped (25730)`, `EXIT 0`.
2. `pnpm test packages/server/test/procedures/inbox.test.ts` -> `Test Files 1 passed (1)`,
   `Tests 18 passed (18)`. Cases: NOT_FOUND without read on conversations, messages or leads;
   FORBIDDEN without create on messages (no message left); status and assignee refused without
   update; `inbox_not_bound`; conversations list/get with channel kind and thread state;
   setStatus/assign at the expected version, stale version CONFLICT; messages.list newest first
   with delivery state, NOT_FOUND for an unreadable conversation; leads.list order, platforms,
   preview and unread count; channel and assignee filters and cursor paging; hidden fields out
   and unreadable leads absent; `unreadOnly` paging, unreadable leads dropped, `markRead`;
   timeline across two channels in order; an unreadable conversation absent without a sign;
   stable paging on equal `sent_at`; send by lead to the latest inbound conversation, by
   `channel`, `inbox_no_channel`; send to a given conversation only of that lead and readable;
   retry of a failed message once, others refused.
3. `INBOX_KPI=1 pnpm test packages/server/test/inbox/leads-kpi.test.ts` -> `Tests 2 passed (2)`;
   with `--silent=false`: `KINB12 leads.list p95 37.6 ms over 10100 leads; timeline p95 43.0 ms over 2002 messages (60 calls each)`
   (targets 300 ms each); 300 people over 3 tenants on 2 channels each have exactly one lead.
4. `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts`
   -> `Test Files 2 passed (2)`, `Tests 418 passed (418)`.
5. `pnpm kpi:k1 --gate` (run in the background) -> `K1: 0 leaks (1230 cases, 0 failed; tenant tables covered 47 of 47; tenant procedures covered 106 of 106; tenant jobs covered 18 of 18)`, exit 0.
   All eighteen `inbox.*` procedures (settings 2, channels 5, test 1, conversations 4, messages 3,
   leads 3) have isolation inputs in `packages/server/test/isolation-inputs/inbox.ts` and are
   among the 106 covered.

## Deviations

- `packages/server/src/inbox/outbound.ts` (TINBS09, not in "Owns") gained an optional `commandId`
  so `inbox.messages.send` honours its `commandId` (design 13 L4) instead of making a new command
  id each call. Additive; TINBS09's tests unchanged and passing. Recorded in `docs/DECISIONS.md`.
- `packages/server/test/isolation-inputs/types.ts` and `packages/server/test/billing-stage/matrix.test.ts`
  (not in "Owns") changed only to wire the new ids and to list the new read procedures.
- A record of a type the caller has no read right on at all (the store's `FORBIDDEN` on `get`) is
  answered `NOT_FOUND` by the member procedures (design 5, 6 case 5); a list of such a type keeps
  `FORBIDDEN`. The timeline cursor is the store's own keyset cursor over the id-built filter.
  `unreadOnly` applies `channel` and `assignee` to the rows `getMany` returned. These and the
  other choices are the seven TINBS17 lines in `docs/DECISIONS.md`.
- Rule 14/15: nothing generic was implemented (these are platform procedures over the record
  store, `commitChange` and tenant isolation), so no package search was made and nothing was
  ported from the owner's repository; the outbound path reused is TINBS09's port.
- Rule 16: no screen was built. The screens that call these procedures are the `autobuild/UI_DEFERRED.md`
  rows of TINBS16; no new row is needed from this step.

## Skipped

- None. No live account is needed; no `docs/HUMAN_TODO.md` entry.
