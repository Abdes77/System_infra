# TINB3S08 · Procedures: AI settings, channel `aiMode`, takeOver, release, approveDraft, discardDraft

## Outcome

Administrators switch the AI on and shape it, and members take a conversation over, give it back
and handle drafts, through the API only (QINB.49, QINB.50). In TINB's files
`packages/api-contract/src/contract/inbox.ts` and `packages/server/src/procedures/inbox.ts`, each
with `effect`, its feature key and documented errors:

| Procedure | Feature, grant, effect | Input → output |
| --- | --- | --- |
| `inbox.ai.settings.get` | `inbox.ai.reply`, `customize`, read | `{}` → `{ settings, version, issues }` (`readAiSettings`) |
| `inbox.ai.settings.set` | `inbox.ai.reply`, `customize`, change | `{ expectedVersion, settings }` → `{ settings, version }`; `parseAiSettings` issues as `VALIDATION`; stale version `CONFLICT`; one `commitChange` with its audit row (no settings text beyond what the audit of `inbox.settings.bind` keeps) |
| `inbox.channels.update` (changed) | as now | gains `aiMode?: 'off' \| 'draft' \| 'auto'`; without `inbox.ai.reply` → `VALIDATION` `feature_off`; the channel summary gains `aiMode` |
| `inbox.conversations.takeOver` | `inbox.ai.reply`, none, change | `{ id, until?: 'released' }` → `{ id, aiState, pausedUntil }`: `pauseLead` (reason `member`, the caller as `by`) |
| `inbox.conversations.release` | `inbox.ai.reply`, none, change | `{ id }` → `{ id, aiState }`: `releaseLead` on the lead's open threads the caller can read and update (`ctx.store` and the policy), the named one included; a pause on a thread the caller cannot reach stays, and with it the AI for the whole lead (`leadPaused`), so `aiState` answers `paused`; otherwise a turn starts where a customer message is unanswered |
| `inbox.messages.approveDraft` | `inbox.ai.reply`, none, change | `{ messageId, text? }` → `{ messageId, state: 'queued' }` |
| `inbox.messages.discardDraft` | `inbox.ai.reply`, none, change | `{ messageId }` → `{}` |

Rights, through the caller's own store as TINB's member procedures do: the caller must read the
conversation (`ctx.store.get`, else `NOT_FOUND`, also for another tenant's id) and have the update
right on it, decided as `inbox.conversations.setStatus` decides it (else `FORBIDDEN`). A draft
procedure needs, besides, that `ctx.store` returns the message record and that its row is an
outbound `draft` (else `VALIDATION` `inbox_not_draft`, a new catalog key). Approving: an edited
`text` replaces the record's body and preview and makes the caller its author (`author` `member`,
`author_user` the caller); an unedited draft keeps `author` `ai` and gets the caller as
`author_user` (approved by a member), and TINB3S07's send-time withhold lets such a message go.
These record writes go through the inbox's system store (`inboxRecords`) only after the caller's
checks passed, since a member's store may not set author fields. Then one `commitChange`: `draft`
→ `queued`, `payload` null, `queued_at`, the `inbox.send` job event, and the conversation's
`handled_through_seq = message_seq` (what was drafted is answered). An approval does not pause the
AI: in `draft` mode the next customer message gets a new draft. Discarding: the row `skipped` with `payload` null and the message record
removed through the system store. Operational state is returned only for ids the caller's store
returned.

Also: each new procedure's isolation entry in `packages/server/test/isolation-inputs/inbox.ts`
(tenant B's and C's ids give `NOT_FOUND` or nothing); `inbox.ai.settings.get` added to the read
list of `packages/server/test/billing-stage/matrix.test.ts` (every other new procedure is
`change`). The procedure table of `docs/ARCHITECTURE.md` section 10 ("## 10. API contracts", read
by `packages/api-contract/test/contract.test.ts`) gets three added rows in its format: `` `inbox.ai.settings` (feature `inbox.ai.reply`, grant `customize`) `` with `get`, `set`; `` `inbox.conversations` (feature `inbox.ai.reply`, no grant) `` with `takeOver`, `release`; `` `inbox.messages` (feature `inbox.ai.reply`, no grant) `` with `approveDraft`, `discardDraft`, each with a short note in parentheses as the TINB rows have. Existing procedures only gain optional input fields and new output fields (the check
`contract` of `pnpm check` refuses anything else). Your report lists, for the trunk's
`autobuild/UI_DEFERRED.md` (rule 16), the two screens
of `autobuild/SPEC.md` "Screens for later" as `UI_DEFERRED:` lines.

## Read

- `autobuild/SPEC.md` QINB.49, QINB.50, "Screens for later"; `docs/design/part-36.md` section 5
- `packages/api-contract/src/contract/inbox.ts`; `packages/server/src/procedures/inbox.ts`
- `packages/server/src/inbox/leads.ts` (`readableConversation`, `retryMessage` as the pattern of a member's change on a row), `packages/server/src/inbox/channels/store.ts` lines 499–650 (`updateChannel`)
- `packages/server/src/inbox/handoff/locks.ts`, `packages/server/src/inbox/ai/settings.ts`, the withhold in `packages/server/src/inbox/send/` (TINB3S07)
- `packages/server/test/procedures/inbox.test.ts` (the test shape); `packages/server/test/isolation-inputs/inbox.ts`; `docs/HOWTO.md` "Set `effect` on a new procedure"

## Owns

- `packages/api-contract/src/contract/inbox.ts`, `packages/server/src/procedures/inbox.ts` (additions)
- `packages/server/src/inbox/ai/drafts.ts` (new: approve and discard), `packages/server/src/inbox/channels/store.ts` (`aiMode`), `packages/server/src/inbox/locales/en.json` (one key)
- `packages/server/test/procedures/inbox-ai.test.ts` (new); `packages/server/test/isolation-inputs/inbox.ts`, `packages/server/test/billing-stage/matrix.test.ts` (one name in the read list)
- `docs/ARCHITECTURE.md` section 10 (three added rows only)

## Do not change

- The tests of TINB3S01 to TINB3S07; `packages/server/test/procedures/inbox.test.ts` and
  `inbox-admin.test.ts` keep passing as they are. Every frozen file; `e2e/**`.

## Interfaces

- Consumes `readAiSettings`, `parseAiSettings` (TINB3S01), `pauseLead`, `releaseLead`, the
  withhold (TINB3S07), `queueOutbound`'s draft rows (TINB3S06).
- Reuses (rule 15): TINB's procedure files, errors (`mapped`, `guarded`), `readableConversation`,
  `updateChannel`, the send job's event. Not ported: the source's admin API and `service.ts` routes.

## Reuse and port (builder rules 14 and 15)

- Reuse before port (rule 15, owner, 15 December 2026): use or extend what main has (named under
  Interfaces), never write a second copy; port from Customer-Support only what main lacks (here:
  nothing; the procedures are new code on TINB's files). Rule 14 does not apply (platform code).
- The reviewer treats a duplicate of something main already has as a MUST fix.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/procedures/inbox-ai.test.ts` passes, under the CRM roles: settings
  round trip, version conflict, 16,385 bytes refused, a setting out of bounds named by path; `aiMode`
  needs the feature; takeOver (24 h, `'released'`, lead-wide); release clears only the threads the
  caller can read and update and queues a turn only for an unanswered customer message; approve
  unedited and edited (author, `author_user`, queued, sent through the test transport, the
  conversation answered); in `draft` mode, approve then a new customer message gets a new draft;
  discard; `NOT_FOUND` for an unreadable or another
  tenant's conversation or draft; `FORBIDDEN` without the update right; `inbox_not_draft`
- `pnpm test packages/server/test/procedures/inbox.test.ts packages/server/test/procedures/inbox-admin.test.ts packages/api-contract/test/contract.test.ts` passes
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts` passes
- `pnpm kpi:k1 --gate` passes with every tenant procedure covered (run it in the background)
- the report holds the two `UI_DEFERRED:` lines

## Out of scope

- Any screen, page or browser test (rule 16); the permission matrix rows and attack cases
  (TINB3S09).

## For the reviewer (independent: you did not see the work)

This changes permissions. Check: every procedure decides read and update with the caller's own
store and policy before any system-store write; no draft text, setting or operational state of a
conversation the caller cannot read is returned; an id of tenant B never reaches B's data; editing a
draft cannot change any other record; `effect` and feature key on every procedure. Do not read
`autobuild/reports/TINB3S08.md` before you have formed your own findings. Then append one row to the
table of `autobuild/FABLE_OWED.md`, in its format: `| TINB3 | TINB3S08 | independent review of the
inbox AI procedures and draft rights (permissions) done on Opus at high; Fable second look owed |
autobuild/archive/TINB3/FABLE_OWED.md |`.
