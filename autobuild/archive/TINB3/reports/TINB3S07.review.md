# TINB3S07 review (independent, Opus at high; permissions)

No changes needed in the code or tests. As the brief asks, I added one line at the end of
`autobuild/FABLE_OWED.md`: the TINB3S07 Fable second look that is still owed.

## What I checked

I formed my own findings before I read the builder's report.

- **The pause is in the member message's transaction.** `queueOutbound` step 1 (`apply`) inserts
  the row, then calls `holdForMember`, which runs `pauseLead` and sets
  `handled_through_seq = greatest(handled, message_seq)`. All of this is one `commitChange`. When
  the store refuses the record, `release` deletes the row and undoes the hold in the same change,
  but only where nothing changed the hold since.
- **The withhold and the pause serialize on the thread row.** `pauseLead` locks every thread of
  the lead (open or closed) `for update`, in `conversation_id` order. The withhold (`send/job.ts`
  `withhold`), the claim and `checkTurn` each lock their own thread `for update`. After the lock
  they call `leadPaused` in a new statement, and READ COMMITTED (the default; `@erp/db` sets no
  other level) gives that statement a fresh snapshot.
  - Two members on different channels of one lead cannot deadlock: no FK from `inbox_messages`
    to `inbox_threads`, and holds lock in id order.
  - A member and an AI turn on the same channel serialize first on the channel's advisory lock.
- **No AI message is queued or cleared after the member's hold commits.** `checkTurn` and the
  withhold refuse after a hold commits. KINB7 runs 30 races by default and 200 with
  `INBOX_KPI=1`; both pass. Its cut points are seeded (model step, `afterStep` 1 and 2, before
  and after the withhold), with no timer.
- **The withhold applies only to the right messages.** It runs only for author `ai` with no
  `author_user` and no stored part, so it never touches members', `system` or approved messages.
  An `ai` hold is ignored (`exceptAi`), so the AI's own handover message still goes. A retry
  after a part was sent skips it.
- **A hold never crosses a lead or a tenant.** `LEAD_THREADS_SQL` finds the conversation's
  identity's `lead_id`, then threads whose identity has that lead, always with
  `tenant_id = $1` (and RLS). The takeover test checks that another lead is untouched.
- **Signals act only on the proven channel.** The route's account-id check now covers
  `parsed.signals`. `applySignals` looks up the identity and thread with
  `i.channel_id = channelId` (the proven channel). The echo check also runs on that channel only.
  The setting `handoff.providerInboxTakeover` is respected; a test covers it on and off.
- **Opt-out is set only by the identity's own message.** `applyOptOutWord` runs in the ingest's
  final change for the stored inbound message's own conversation, and updates only that thread's
  identity. Email arrives as kind `text`, so STOP by email counts too. `matchKeyword` and
  `normalizeKeyword` are the same as the source's (diffed against the scratch clone at
  5e75fe36). The test has all of the source's `matchKeyword` cases.
- **The opt-out answer comes once.** It runs only with the AI on and `ai_mode` not `off`, author
  `system`. It is idempotent: under the thread lock it checks that the identity is still in the
  state being answered and that no `opted_out` turn exists at that `seq`.
- **`inbox.handoff` recipients:**
  - the assignee, when `recipientAccess` finds them and their store reads the conversation;
  - otherwise members whose policy (`types[typeId] ?? all`) allows `update` and whose store
    reads it, at most `MAX_RECIPIENTS`;
  - computed with no transaction open (`noticeOf` before `commitTurn`, and before
    `recordFailure`);
  - the subject holds ids only (`{ conversationId }`);
  - `ai_limit` uses the dedupe key `inbox.handoff:ai_limit:<UTC day>`, plus a check before the
    commit.

  The kind, its feature `inbox.ai.reply` and its four catalog texts follow HOWTO.
- **Honest tests.** Every "Done when" item has an asserting test. The tests use a real database
  and the real jobs. The model is mocked only at the AI SDK seam, and no check was weakened.
- **No duplicate implementation.** Nothing in main already did keyword opt-out. `mirrorAiState`
  was moved, not copied.
- **Third-party rows.** `THIRD_PARTY.md` has rows for `locks.ts`, `opt-out.ts`,
  `signals.ts` (`applySignals`) and the two tests ("owner's own code", the commit). Each file's
  header names its source. Nothing comes from n8n or the SPEC section 4 projects.
- **Frozen files.** The step changed none (`packages/*/test/contract/**`, `docs/contracts/**`).

## Findings (low; none fixed)

1. **Low: a member without the create right can hold the lead briefly.** That member's step 1
   commits the hold before the store refuses the record. During that window, and for up to 24 h
   if the process dies before `release`, an AI message can be withheld (`takeover`). The sweeper
   deletes the orphan row but does not undo the hold. The brief requires the hold in step 1's
   change, and the procedure needs read access to the conversation. Suggestion for TINB3S08 or
   TINB3S09 hardening: check the create or update right before step 1, or have the sweeper undo
   a hold whose row it deletes.
2. **Low, for TINB2: an echo can arrive before our provider id is stored.** A provider echo of
   our own send can arrive before `storePart` records its provider id, inside the duplicate
   window. `applySignals` would then treat it as a person's reply and hold the lead. The text
   match of `unverified` echoes is left to TINB2 (documented in the `signals.ts` header). TINB2
   must add it before real channels produce this signal.
3. **Note: cost of finding fallback recipients.** The update-right fallback calls
   `recipientAccess` for each tenant member until it has `MAX_RECIPIENTS` recipients. On a large
   tenant with few eligible members that is many policy loads per handover. This affects speed
   only.
4. **Note: what KINB7 measures.** KINB7 measures "queued or cleared for sending" after the hold
   commits, as the brief defines it. A part of an AI message that was cleared just before a
   member's hold can still leave after that hold commits. The brief accepts this. Holding the
   thread lock across a network send would be worse.

## Commands run

- `pnpm verify` → `verify: pnpm test ok in 628.0 s`, `verify: ok in 628.1 s`, exit 0. This
  covers `packages/server/test/inbox`, `notifications` and `procedures/inbox.test.ts`.
- `pnpm test packages/server/test/inbox/ai/takeover.test.ts packages/server/test/inbox/ai/opt-out.test.ts`
  → 2 files, 20 tests passed, 14.9 s.
- `INBOX_KPI=1 pnpm test packages/server/test/inbox/ai/takeover.test.ts -t KINB7` → passed.
- `pnpm kpi:k1 --gate` → `K1: 0 leaks (1502 cases, 0 failed; …)`, exit 0.
