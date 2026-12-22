STATUS: DONE

# TINB3S07: Takeover, opt-out, the send-time withhold and the inbox.handoff notification (KINB7)

## Done when

- `pnpm verify` exits 0 → ran `pnpm verify`: `verify: pnpm test ok in 684.9 s` / `verify: ok in 685.0 s`
  (902 files passed, 17 skipped; 32766 tests passed). An earlier run failed only on the
  `env-example` check (`KINB7_SEED` not in `.env.example`); I added it and the second run passed.
  The new tests run in under 30 s together in their default form:
  `pnpm test packages/server/test/inbox/ai/takeover.test.ts packages/server/test/inbox/ai/opt-out.test.ts`
  → `Test Files 2 passed (2)`, `Tests 20 passed (20)`, `Duration 15.23s`.
- `pnpm test packages/server/test/inbox/ai/takeover.test.ts` → 12 passed. The cases:
  - a member's send holds every open thread of the lead for 24 h (both the test-channel thread and
    the email thread of the same lead are held: reason `member`, by the member, 23.9–24 h left,
    `ai_state` `paused`). The member's conversation is marked answered (`handled = seq`). Another
    lead is not touched, and the hold's `pausedAt` is in the audit row of the change that wrote
    the member's message row.
  - a thread the lead opens later, on another channel, has no hold of its own, but `leadPaused`
    is true for it and the AI makes no model call and writes nothing.
  - `'released'`, and a null `autoReleaseMinutes`, give `'infinity'`.
  - a release clears both threads and queues `job.inbox.reply` for the unanswered email thread
    only, not for the thread the member answered. The reply job then makes one model call, for
    the email thread only.
  - a member whose store refuses the record (viewer) leaves no row and no hold.
  - the test channel's `human_reply` → the parsed `human_agent_replied` → `applySignals` holds the
    lead (reason `provider`, by null, answered, `ai_state` `paused`, no model call). Sent to
    another channel of the tenant, the signal is ignored. With `providerInboxTakeover` off it holds
    nothing, and an echo of our own send (`unverified`, our provider id) holds nothing either.
  - an AI message queued before a member's hold ends `skipped`/`takeover` at send. Only the
    member's part is delivered.
  - these are sent and not withheld: the AI's own handover message (handoff tool, hold reason
    `ai`), the guard's system notice, and an AI message whose record has `author_user`.
  - `inbox.handoff` with no assignee reaches the admin member (update right) and not the viewer or
    the outsider; the subject is `{ conversationId }` only. With a readable assignee (viewer) it
    reaches only them. With an assignee who cannot read the conversation, it falls back to the
    update-right members.
  - the daily AI limit gives one notice per day: two limited turns give one
    `inbox.handoff:ai_limit:<day>`, and the next UTC day gives a second.
- KINB7 is in the same file. A seeded mulberry32 generator picks each race's cut point (inside the
  mock's `doGenerate`, `outboundHooks.afterStep` 1 or 2, `sendHooks.beforeWithhold`, or
  `sendHooks.afterWithhold`) and whether the run waits there or races on. There is no timer. Order
  comes from `clock_timestamp()` read after the thread row lock:
  - the member hold's `pausedAt`
  - the AI turn row's `created_at`
  - the withhold's `checkedAt`

  Results:
  - Default form → `KINB7 seed 20261217 races 30, AI after member 0` (about 7 s).
  - `INBOX_KPI=1 pnpm test packages/server/test/inbox/ai/takeover.test.ts` (run with
    `-t KINB7 --reporter=verbose` to show the line) → `KINB7 seed 20261217 races 200, AI after member 0`
    (48.2 s), passed.

  A mutation check (the withhold's takeover check turned off for a moment, then restored) makes the
  suite fail.
- `pnpm test packages/server/test/inbox/ai/opt-out.test.ts` → 8 passed. The cases:
  - the source's `matchKeyword` cases (exact, short requests, sentences that only contain a word).
  - STOP is recorded with `inbox.ai.reply` off and the AI off, and nothing is answered.
  - with the AI on: one `system` confirmation (`ai.optOut.confirmed`) and an `opted_out` turn. A
    retried event and a second STOP give nothing more. No model call while opted out. A member's
    message still goes (both sent).
  - START lifts the opt-out and is answered once (`ai.optOut.lifted`). The AI answers again after.
  - an AI reply queued before the STOP ends `skipped`/`opted_out`, and the confirmation is sent.
  - with `ai_mode` `off`, the STOP is recorded and nothing is answered.
- `pnpm test packages/server/test/inbox packages/server/test/notifications packages/server/test/procedures/inbox.test.ts`
  → `Test Files 45 passed`. The first run had one failure in my own new KINB7 test: under load, a
  member message still between its steps was sent by the test's helper before its send event
  existed. I fixed the helper to send only messages with a `job.inbox.send` event, as the queue
  does. Two more runs of inbox+notifications gave 44/44 files passed, and the full suite passed
  in `pnpm verify` above.
- `pnpm kpi:k1 --gate` (run in the background) → `K1: 0 leaks (1502 cases, 0 failed; tenant tables
  covered 66 of 66; tenant procedures covered 131 of 131; tenant jobs covered 33 of 33)`, EXIT 0.

## What was built

- `packages/server/src/inbox/handoff/locks.ts`:
  - `pauseLead` locks every thread of the lead in id order and holds the open ones (and the
    conversation itself) until `handoff.autoReleaseMinutes` from now, or `'infinity'`. A longer
    live hold is kept. It returns `pausedAt` and the holds before and after.
  - `releaseLead` clears the named threads and returns `job.inbox.reply` events for the
    unanswered ones.
  - `leadPaused` checks the whole lead; `exceptAi` leaves out holds of reason `ai`.
  - `mirrorAiState` / `mirrorAiStates`.
- `packages/server/src/inbox/handoff/opt-out.ts`:
  - `normalizeKeyword` and `matchKeyword` (ported as they are), plus `optOutWordOf`.
  - `applyOptOutWord`, which runs in the ingest's final change: it records once or lifts, moves
    `handled_through_seq` to the word's message, and adds the `inbox.identity.opted_out`/`opted_in`
    event and `job.inbox.reply { conversationId, optOut, seq }`.
  - `answerOptOut`, the reply job's single answer, written through `queueOutbound` `within` with a
    turn row `opted_out`.
- `outbound.ts`: a member's message holds the lead and sets `handled_through_seq = message_seq`
  in step 1's change, and the audit records `pausedAt`. If the store refuses, the hold is undone
  with the row. `ai_state` is mirrored when the AI is on.
- `ai/reply`:
  - the gate, the claim and the commit check use `leadPaused`; the commit check also refuses an
    opted-out identity (`TurnLost('opted_out')`).
  - the turn row's `created_at` is now `clock_timestamp()`.
  - `handOver` notifies `inbox.handoff`, and the daily limit notifies once a UTC day. The
    recipients come from the new `ai/reply/handoff.ts`, worked out before the commit.
- `signals.ts`: `applySignals` for `human_agent_replied`. `routes/inbox-hooks.ts` calls it after
  the statuses, and its account-id check now covers signals too.
- `send/prepare.ts` carries `authorUser`. `send/job.ts` adds the send-time withhold (one change
  that locks the thread, before the first part) and the hooks `beforeWithhold`/`afterWithhold`.
- `notifications/kinds.ts`: `INBOX_HANDOFF` (feature `inbox.ai.reply`). Its texts are in
  `notifications/locales/en.json`.
- Docs: `THIRD_PARTY.md` (5 rows), `docs/DECISIONS.md` (5 lines), `docs/ARCHITECTURE.md` (1 line),
  `.env.example` (`KINB7_SEED`).

## Rule 14 / 15

- Rule 15 port: from Customer-Support at commit 5e75fe36 (local clone in the scratchpad) I used
  `handoff/src/takeover/locks.ts`, the takeover parts of `domain.ts`/`service.ts`, `opt-out.ts`,
  `units.test.ts` (the matchKeyword cases) and `pipeline/src/ingest/signals.ts` (`recordHumanReply`,
  `isOurSend`). Not ported: `facts.ts`, `text.ts`, alerts, transports, emergency, follow-ups. The
  spec table names `facts`/`text`, but the brief's Interfaces section excludes them.
- Rule 15 reuse: main's thread columns (3620), `opted_out_at`, `notify`, `recipientAccess`,
  `listTenantMembers`, TINB's send job and route, `queueOutbound` `within`, and the catalog texts
  `ai.optOut.*` all existed and were reused. No second copy was ported (DECISIONS line "reuse
  existing thread columns …").
- Rule 14: nothing generic or standard is implemented here (platform takeover, permissions,
  notifications), so no npm search was made. No n8n code was copied.

Deviations:
- `INBOX_REPLY_JOB` and `mirrorAiState` now live in `inbox/handoff/locks.ts`; `ai/reply/commit.ts`
  re-exports them, so no import changes. This avoids an import cycle
  outbound → locks → commit → outbound.
- The recipients and the notice helper are a new file, `packages/server/src/inbox/ai/reply/handoff.ts`.
  It falls under the owned "additions in `ai/reply/**`".
- How the opt-out answer is triggered: the ingest's change adds
  `job.inbox.reply { conversationId, optOut, seq }` and moves `handled_through_seq` past the word,
  so the AI never answers "STOP" or "START" itself. The brief leaves the trigger open.
- The withhold change also commits when the message may go: audit `outcome: 'send'` with
  `checkedAt` and the event `inbox.message.cleared`. This gives KINB7 its commit-ordered marker,
  and `commitChange` requires an event. Every AI send gets one more small change.
- `applySignals` checks for an own-send echo by provider id for every `human_agent_replied`, as the
  source's `isOurSend` does, not only for `unverified` ones. The source's text match of unverified
  echoes and the message row of the provider reply are left to TINB2.
- Signals are applied after the statuses only when no status asked for a retry (`503`). The
  provider then delivers the body again, and a repeated hold only extends itself.
- The daily-limit notice: the recipients are worked out only when no `inbox.handoff:ai_limit:<day>`
  notification exists in the tenant yet. This makes it at most once per tenant per UTC day
  instead of once per user.
- `.env.example` gets `KINB7_SEED` (the `env-example` check requires every env variable a test
  reads).
- No screen and no UI part were built, so there is no line for `autobuild/UI_DEFERRED.md`.
  `inbox.handoff` shows in the existing notification bell, email and push.

Skipped: none. There is no live check: the scripted model and the test transport stand in.
