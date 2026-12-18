# TINB3S07 · Takeover, opt-out, the send-time withhold and the `inbox.handoff` notification (KINB7)

## Outcome

A member who answers a lead holds it: no AI reply goes out after the member's (KINB7); a customer
who writes STOP gets one confirmation and no AI reply until START; members hear about every AI
handover (QINB.47, QINB.48, QINB.53; design D13, D14). Ported from the source's
`packages/handoff/src/takeover/locks.ts`, the handoff parts of `domain.ts` and `service.ts`, and
`opt-out.ts`, onto the thread columns of 3620 (no locks table):

- `packages/server/src/inbox/handoff/locks.ts`: `pauseLead(tx, { conversationId, reason, by, until
  })` sets `ai_paused_until` (`handoff.autoReleaseMinutes` from now, default 1,440 = the spec's 24
  hours; `'infinity'` for `until: 'released'` or a null setting), `ai_paused_reason` and
  `ai_paused_by` on every open thread of the conversation's lead (threads whose identity has that
  `lead_id`), inside the caller's change; `releaseLead(tx, conversationIds)` clears the named
  threads and queues `job.inbox.reply { conversationId }` (`jobEvent`) for each with `message_seq >
  handled_through_seq`; `leadPaused(tx, conversationId)` answers whether any thread of the lead has
  a live pause. The reply job's gate and its commit check (TINB3S06) use `leadPaused`, so a thread
  the lead opens after a member's pause is paused too. `ai_state` is mirrored after the change.
- A member's message holds the lead in the same change that writes it: `queueOutbound` with author
  `member` (`packages/server/src/inbox/outbound.ts`, its step 1 change) calls `pauseLead` (reason
  `member`, `by` the member) and sets the conversation's `handled_through_seq = message_seq`, so a
  later release does not answer what the member answered.
- A reply from the provider's own app: the parsed `human_agent_replied` signal (already produced by
  the test channel's `parse`, `packages/server/src/inbox/channels/test/adapter.ts`, and by TINB2's
  channels later) is applied: `packages/server/src/inbox/signals.ts` gains `applySignals(db,
  channelId, signals)`, called by `packages/server/src/routes/inbox-hooks.ts` after the statuses
  (the account-id check covers signals too). For the identity's open thread (or the thread the
  signal names) it pauses the lead (reason `provider`, `by` null) and advances
  `handled_through_seq`, when `handoff.providerInboxTakeover` is on; an `unverified` echo that
  matches one of our own sent messages (`external_id`) is ignored. TINB2 edits the same two files
  (keep both sides on a merge).
- The send-time withhold, in TINB's send job (`packages/server/src/inbox/send/job.ts` or
  `prepare.ts`, the place its header leaves to TINB3): a message authored `ai` is not sent when, in
  one change after prepare and before its first part, with the thread row locked, the lead has a
  live pause with `ai_paused_reason <> 'ai'` or the identity is opted out; the row ends `skipped`
  with code `takeover` or `opted_out` and nothing leaves. Never withheld: members' and `system`
  messages (opt-out answers, the handover notice), and an `ai` message whose record has an
  `author_user` (a draft a member approved, TINB3S08).
- Opt-out (`packages/server/src/inbox/handoff/opt-out.ts`: `normalizeKeyword`, `matchKeyword`, the
  record and lift parts of the source), independent of the AI's feature key: the ingest
  (`packages/server/src/inbox/ingest.ts`, its final change) sets the identity's `opted_out_at` when
  an inbound message consists of a stop word of `settings.optOut` (`readAiSettings`, defaults when
  none) and clears it for a start word. The reply job then answers once with the catalog text
  `ai.optOut.confirmed` or `ai.optOut.lifted` (author `system`) when the tenant's AI is on and the
  channel's `ai_mode` is not `off`, recording a turn row with outcome `opted_out`. While opted out
  no AI reply goes out; members can still write. Follow-up cancelling and `opt_out_scope` are out
  of scope.
- Notification kind `inbox.handoff` (feature `inbox.ai.reply`) in
  `packages/server/src/notifications/kinds.ts`, texts in `notifications/locales/en.json` (`docs/HOWTO.md`
  "How to add a notification kind"), sent from `handOver` (TINB3S06) for every AI handover and on
  the daily limit (reason `ai_limit`, at most once per tenant per UTC day, `dedupeKey`
  `inbox.handoff:ai_limit:<day>`). Recipients: the assignee when they can read the conversation now
  (`recipientAccess`), else the members with the update right on the conversation type who can read
  it (`listTenantMembers`, each checked with `recipientAccess`: policy and `store.get`), at most
  `MAX_RECIPIENTS`, worked out with no transaction open. Ids only in the subject.

## Read

- `autobuild/SPEC.md` QINB.47, QINB.48, QINB.53, KINB7; `docs/design/part-36.md` D13, D14
- `packages/server/src/inbox/ai/reply/**`, `packages/server/src/inbox/outbound.ts` (TINB3S06)
- `packages/server/src/inbox/send/job.ts` lines 1–200 and 355–430, `send/prepare.ts` lines 1–120; `packages/server/src/inbox/signals.ts`; `packages/server/src/routes/inbox-hooks.ts` lines 190–235; `packages/server/src/inbox/channels/contract.ts` lines 150–220; `channels/test/adapter.ts` lines 90–170
- `packages/server/src/inbox/ingest.ts` (its final change); `packages/server/src/notifications/{kinds,notify,recipient}.ts`; `packages/server/src/auth/members.ts` `listTenantMembers`
- Source: `packages/handoff/src/takeover/locks.ts`, `domain.ts`, `service.ts` (takeover parts), `opt-out.ts`, `units.test.ts`; `packages/pipeline/src/send/prepare.ts` lines 105–260

## Owns

- `packages/server/src/inbox/handoff/{locks,opt-out}.ts` (new); additions in `packages/server/src/inbox/ai/reply/**`, `outbound.ts`, `ingest.ts`, `signals.ts`, `send/{job,prepare}.ts`, `packages/server/src/routes/inbox-hooks.ts`
- `packages/server/src/notifications/kinds.ts`, `notifications/locales/en.json` (additions)
- `packages/server/test/inbox/ai/{takeover,opt-out}.test.ts` (new); `THIRD_PARTY.md` (rows)

## Do not change

- Tests of TINB3S01 to TINB3S06 and TINB's (`packages/server/test/inbox/**` outside `ai/`,
  `hooks-test.test.ts` included): they pass as they are. Every frozen file; `e2e/**`.

## Interfaces

- Provides `pauseLead`, `releaseLead`, `leadPaused`, `applySignals`, the kind `inbox.handoff` to
  TINB3S08. Reuses (rule 15; `docs/DECISIONS.md` "TINB3 (15 December 2026)"): the thread columns,
  `opted_out_at`, TINB's send job and route, `notify`, `recipientAccess`. Not ported:
  `handoff/src/facts.ts`, `text.ts`, alerts, transports, emergency, follow-ups.
- Rule 15: port from Customer-Support (`/tmp/claude-0/s/440333273814/scratchpad/cs/src`, commit
  `5e75fe36b576617e6b0c1c77781239d5c18196c1`, or `gh api 'repos/Abdes77/customer-support/contents/<path>?ref=<commit>'`)
  only what main lacks; a `THIRD_PARTY.md` row per adapted file (source URL, branch
  `claude/autobuild`, path, commit, "owner's own code", changes); `contact` → `customer`. Rule 14:
  allowed licences only, nothing from n8n. Reviewers flag duplicates as MUST.

## Done when

- `pnpm verify` exits 0; the new tests run in under 30 s together in their default form
- `pnpm test packages/server/test/inbox/ai/takeover.test.ts` passes: a member's send pauses every open
  thread of the lead for 24 h and marks the conversation answered; a thread opened later by the lead
  is not answered by the AI; `'released'` gives `'infinity'`; release answers only an unanswered
  customer message (not one a member answered); a `human_agent_replied` signal on the test channel
  pauses the lead (and not when `providerInboxTakeover` is off); an AI message queued before a
  member's pause is withheld at send, the AI's own handover notice is not; `inbox.handoff` reaches
  the assignee, else only members with the update right who can read it, and `ai_limit` once a day
- KINB7 in the same file: 30 races by default, 200 with `INBOX_KPI=1 pnpm test
  packages/server/test/inbox/ai/takeover.test.ts`; a seeded generator picks the cut point of each race
  (a step of the mock's `doGenerate`, an `outboundHooks.afterStep`, before or after the withhold),
  never a timer; 0 AI messages queued or claimed for sending after the member's pause committed,
  ordered by commit (a sequence or `clock_timestamp()`, not `now()`); prints `KINB7 seed <s> races
  <n>, AI after member 0`
- `pnpm test packages/server/test/inbox/ai/opt-out.test.ts` passes: the source's `matchKeyword`
  cases; STOP recorded with `inbox.ai.reply` off too; one answer when the AI is on, none for a second
  STOP; START lifts and answers; no AI reply while opted out; a member's message still goes
- `pnpm test packages/server/test/inbox packages/server/test/notifications packages/server/test/procedures/inbox.test.ts` passes
- `pnpm kpi:k1 --gate` passes (run it in the background)

## Out of scope

- The procedures `takeOver`, `release`, drafts (TINB3S08); no screen and no browser test (rule 16).

## For the reviewer (independent: you did not see the work)

This changes permissions (who is notified, what a member's or a provider's reply does). Check: the
pause is set in the same transaction as the member's message row; the withhold and the pause
serialize on the thread row; no AI part leaves after a member's pause committed; a pause never
crosses to another lead or tenant; a signal acts only on the channel and identity the route proved;
opt-out is set only by the identity's own message. Do not read `autobuild/reports/TINB3S07.md`
before your own findings. Then append to `autobuild/FABLE_OWED.md`: `| TINB3 | TINB3S07 |
independent review of takeover, signals, opt-out, the send-time withhold and inbox.handoff
recipients (permissions) done on Opus at high; Fable second look owed | autobuild/archive/TINB3/FABLE_OWED.md |`.
