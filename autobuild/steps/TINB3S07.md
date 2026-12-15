# TINB3S07 · Takeover, opt-out, the send-time withhold and the `inbox.handoff` notification (KINB7)

## Outcome

A member who answers a lead holds it: no AI reply goes out after the member's (KINB7); a customer
who writes STOP gets one confirmation and no AI reply until START; members hear about every AI
handover (QINB.47, QINB.48, QINB.53; design D13, D14). Ported from the source's
`packages/handoff/src/takeover/locks.ts`, the handoff parts of `domain.ts` and `service.ts`, and
`opt-out.ts`, onto the thread columns of 3620 (no locks table):

- `packages/server/src/inbox/handoff/locks.ts`: `pauseLead(tx, { conversationId, by, until })` sets
  `ai_paused_until` (default `TAKEOVER_HOURS = 24` hours from now; `'infinity'` for `until:
  'released'`) and `ai_paused_by` on every open thread of the conversation's lead (the threads whose
  identity has that `lead_id`), inside the caller's change; `releaseLead(tx, conversationId)` clears
  them and queues `job.inbox.reply { conversationId }` (`jobEvent`) for each released thread with
  `message_seq > handled_through_seq`. The bound `ai_state` (`paused`, `on`) is mirrored through
  the inbox's system store after the change. These are what TINB3S08's `takeOver` and `release`
  call.
- A member's message pauses the lead in the same change that writes it: `queueOutbound` with author
  `member` (`packages/server/src/inbox/outbound.ts`, its step 1 change) calls `pauseLead` with the
  member as `by`. TINB2's `human_agent_replied` signal is not on main today: if
  `grep -rn human_agent_replied packages/server/src/inbox` finds it when you run, call `pauseLead`
  from there; otherwise write one line under `For the chain session:` in your report.
- The send-time withhold, in TINB's send job (`packages/server/src/inbox/send/job.ts` or
  `prepare.ts`, the place its header leaves to TINB3): a message authored `ai` is not sent when,
  in one change after prepare and before its first part, with the thread row locked, the thread is
  paused by a member (`ai_paused_by` not null, pause live) or the identity is opted out; the row
  ends `skipped` with code `takeover` or `opted_out` and nothing of it leaves. Messages of members
  and `system` (the opt-out answers, the handoff notice), and an `ai` message whose record has an
  `author_user` (a draft a member approved, TINB3S08), are never withheld.
- `packages/server/src/inbox/handoff/opt-out.ts` (`normalizeKeyword`, `matchKeyword` and the
  record and lift parts of the source): in the reply job, before its gates, an inbound message that
  consists of a stop word of `settings.optOut.stopWords` sets the identity's `opted_out_at` (once),
  queues the catalog answer `ai.optOut.confirmed` once (author `system`, when the channel's
  `ai_mode` is not `off`) and records a turn row with outcome `opted_out`; a start word clears it and
  answers `ai.optOut.lifted`. While opted out, the reply job's gate and the withhold stop every AI
  reply to that identity; members can still write. Follow-up cancelling and the source's
  `opt_out_scope` are out of scope.
- Notification kind `inbox.handoff` (feature `inbox.ai.reply`) in
  `packages/server/src/notifications/kinds.ts` with its texts in
  `packages/server/src/notifications/locales/en.json` (`docs/HOWTO.md` "How to add a notification
  kind"), sent with every AI handover of the reply job (the handoff tool, a failed guard, the last
  failed attempt) and on the daily limit (reason `ai_limit`, at most once per tenant per UTC day,
  `dedupeKey` `inbox.handoff:ai_limit:<day>`). Recipients: the conversation's assignee when they
  can read it now (`recipientAccess`), else the members with the update right on the conversation
  type who can read it (`listTenantMembers`, each checked with `recipientAccess`: its policy and
  `store.get`), at most `MAX_RECIPIENTS`, worked out with no transaction open. Ids only in the
  subject.

## Read

- `autobuild/SPEC.md` QINB.47, QINB.48, QINB.53, KINB7; `docs/design/part-36.md` D13, D14
- `packages/server/src/inbox/ai/reply/**` and the `within` option in `packages/server/src/inbox/outbound.ts` (TINB3S06)
- `packages/server/src/inbox/send/job.ts` lines 1–200 and 355–430, `packages/server/src/inbox/send/prepare.ts` lines 1–120
- `packages/server/src/notifications/{kinds,notify,recipient}.ts`; `packages/server/src/inbox/ingest.ts` (how it notifies `inbox.message.received`); `packages/server/src/auth/members.ts` `listTenantMembers`
- Source: `packages/handoff/src/takeover/locks.ts`, `domain.ts` (handoff and opt-out parts), `service.ts` (takeover parts), `opt-out.ts`, `units.test.ts`, `packages/pipeline/src/send/prepare.ts` lines 105–260

## Owns

- `packages/server/src/inbox/handoff/{locks,opt-out}.ts` (new); additions in `packages/server/src/inbox/ai/reply/**`, `packages/server/src/inbox/outbound.ts`, `packages/server/src/inbox/send/{job,prepare}.ts`
- `packages/server/src/notifications/kinds.ts`, `packages/server/src/notifications/locales/en.json` (additions)
- `packages/server/test/inbox/ai/takeover.test.ts`, `packages/server/test/inbox/ai/opt-out.test.ts` (new); `THIRD_PARTY.md` (rows)

## Do not change

- The tests of TINB3S01 to TINB3S06 and TINB's (`packages/server/test/inbox/**` outside `ai/`):
  member sends, sends and the sweeper behave as before for everything this step does not name.
  Every frozen file; `e2e/**`.

## Interfaces

- Provides `pauseLead`, `releaseLead`, `TAKEOVER_HOURS`, the kind `inbox.handoff` to TINB3S08.
- Reuses (rule 15; `docs/DECISIONS.md` lines "TINB3 (15 December 2026)"): the thread columns,
  `opted_out_at` of identities, TINB's send job, `notify`, `recipientAccess`. Not ported:
  `handoff/src/facts.ts`, `text.ts`, alerts, transports, emergency, follow-ups.

## Reuse and port (builder rules 14 and 15)

- Reuse before port (rule 15, owner, 15 December 2026): use or extend what main has (named under
  Interfaces), never write a second copy; port from Customer-Support only what main lacks. Source,
  read-only: `/tmp/claude-0/s/440333273814/scratchpad/cs/src` at commit
  `5e75fe36b576617e6b0c1c77781239d5c18196c1`; if gone, `gh api
  'repos/Abdes77/customer-support/contents/<path>?ref=5e75fe36b576617e6b0c1c77781239d5c18196c1' --jq
  .content | base64 -d`. Each copied or adapted file gets a `THIRD_PARTY.md` row (file, source URL,
  branch `claude/autobuild` and path, that commit, licence "owner's own code", changes). Rename
  `contact` to `customer` or `identity` (`pnpm check:no-crm-code`). Rule 14: installed packages,
  then npm, then GitHub; allowed licences only; nothing from n8n.
- The reviewer treats a duplicate of something main already has as a MUST fix.

## Done when

- `pnpm verify` exits 0; the new tests run in under 30 s together in their default form
- `pnpm test packages/server/test/inbox/ai/takeover.test.ts` passes: a member's send pauses every
  open thread of the lead for 24 h; `'released'` gives `'infinity'`; release clears and queues a turn
  only where a customer message is unanswered; an AI message queued before a member's pause is
  withheld at send, the AI's own handover notice is not; `inbox.handoff` reaches the assignee, else
  only members with the update right who can read the conversation, and `ai_limit` once a day
- the same file measures KINB7: 30 races by default, 200 with `INBOX_KPI=1` (`INBOX_KPI=1 pnpm test
  packages/server/test/inbox/ai/takeover.test.ts`), a member's reply at a random point of a model turn
  (the mock yields inside `doGenerate`); 0 AI messages queued or claimed for sending after the
  member's pause committed, ordered by commit (a sequence or `clock_timestamp()`, not `now()`);
  prints `KINB7 races <n>, AI after member 0`
- `pnpm test packages/server/test/inbox/ai/opt-out.test.ts` passes: the source's `matchKeyword`
  cases (`units.test.ts`); STOP records and answers once, a second STOP answers nothing; START lifts
  and answers; no AI reply while opted out; a member's message still goes
- `pnpm test packages/server/test/inbox packages/server/test/notifications packages/server/test/procedures/inbox.test.ts` passes
- `pnpm kpi:k1 --gate` passes (run it in the background)

## Out of scope

- The procedures `takeOver`, `release`, drafts (TINB3S08); no screen and no browser test (rule 16).

## For the reviewer (independent: you did not see the work)

This changes permissions (who is notified, what a member's send pauses). Check: the pause is set in
the same transaction as the member's message row; the withhold and the pause serialize on the
thread row; no AI part can leave after a member's pause committed; a pause never crosses to another
lead or tenant; opt-out cannot be lifted or set by anything but the identity's own message (or a
member, later); notification recipients can read the conversation. Do not read
`autobuild/reports/TINB3S07.md` before you have formed your own findings. Then append one row to the
table of `autobuild/FABLE_OWED.md`, in its format: `| TINB3 | TINB3S07 | independent review of
takeover, opt-out, the send-time withhold and inbox.handoff recipients (permissions) done on Opus at
high; Fable second look owed | autobuild/archive/TINB3/FABLE_OWED.md |`.
