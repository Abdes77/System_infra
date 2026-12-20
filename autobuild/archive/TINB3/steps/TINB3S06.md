# TINB3S06 · Reply job `inbox.reply`: lease, debounce, lead context, turn, commit (KINB9)

## Outcome

A new customer message is answered by the AI (or drafted) once, in its own tenant, never after a
member took over, never with the model called inside a transaction (QINB.46, QINB.53; design D12,
D13). Ported from the source's `pipeline/src/reply/{claim,generate,commit,job,presence}.ts` into
`packages/server/src/inbox/ai/reply/` (same names), onto what main has. Job `inbox.reply` (queue
`interactive`, feature `inbox.ai.reply`) in `reply/job.ts`, registered from `registerInboxJobs`
(`packages/server/src/inbox/jobs.ts`) with `onEvent('inbox.message.stored', job)`, also taking its
own topic `job.inbox.reply { conversationId }`. One run:

1. **Read again.** Only the thread row of the event's conversation id in the run's tenant is
   trusted. Gates, reads only: the tenant's AI is on (`readAiSettings`); the channel's `ai_mode` is
   not `off` and the channel `active`; the thread `open`, not paused, the identity not opted out;
   `handled_through_seq < message_seq`; fewer than `conversation.maxBotReplies` `ai` outbound
   messages of the conversation that are not `failed` or `skipped` (at that limit the run hands
   over once with `handOver`, below, and no model call). Any other failed gate ends the run with
   nothing written and no model call.
2. **Debounce** (`claim.ts`): while the thread's `last_inbound_at` is less than
   `conversation.replyWaitSeconds` (default 5) ago, and the first unanswered message is less than
   `maxWaitSeconds` old, return `{ again: { afterSeconds } }` (job retry-after of `@erp/jobs`; the
   source's sleep and `planTurn` are not ported). The clock is a seam (`replyHooks.now`).
3. **Claim**: one `commitChange` sets `reply_lease_until = now() + 60 s` only where no live lease and
   the gates still hold, and reads `message_seq` as the turn's `S`. Lease held → `again` at its end.
4. **Context** (`generate.ts`), no transaction open: `inboxRecords(ctx.tenantId)`; the conversation
   record and its `lead`; the lead's last `historyMessages` messages across its conversations with
   `leadTimeline` of `packages/server/src/inbox/leads.ts`, keeping inbound messages and outbound ones
   that are sent or queued (no draft, skipped or failed); this conversation's unanswered customer
   messages; channel kind and capabilities. Mark read and typing on, best effort, through the
   adapter's `markRead` and `sendTyping` when `markAsRead` and `typingIndicator` say so
   (`presence.ts`; reuse the channel context the send job builds in `inbox/send/`).
5. **Before the model**: `describeSituation` (TINB3S03). Purpose `none` → outcome `silent`; after
   hours `stay_silent` → outcome `silent`, `handled_through_seq` left as it is (a later message is
   answered with all that is unanswered); `send_message` → the situation's after-hours message is
   queued as written (author `ai`), outcome `after_hours`. No model call in these cases.
6. **Turn**: `buildTurnPrompt`, then `inboxModelTurn({ task: 'inbox.reply', tools:
   turnTools(actions), signal })` with `signal = AbortSignal.any([ctx.signal,
   AbortSignal.timeout(REPLY_MODEL_BUDGET_MS = 15_000)])`, inside the job's 20 s `RUN_LIMIT_MS` and
   the 60 s lease. Then `guardReply`: `no_reply` → `silent`; `after_hours_message` → the
   after-hours message as in 5; a failed guard → no AI text, outcome `handoff` with the codes, and
   in `auto` mode the catalog text `ai.handoff.customerNotice` (author `system`). Past the daily
   limit (`InboxAiLimitError`) → `limit`. An aborted or failed model call releases the lease, writes
   nothing else and throws (the queue retries); the last attempt records `failed` and hands over.
7. **Commit** (`commit.ts`), one transaction: lock the thread row, check again not paused and
   `handled_through_seq < S`; set `handled_through_seq = S`, clear the lease, insert the
   `inbox_ai_turns` row (`seq` S, outcome, tokens, model, `promptVersion`, codes that are members of
   `GUARD_CODES` only, `message_id`), apply the actions on this conversation only, and write the
   reply: `auto` through `queueOutbound` (author `ai`), `draft` mode as a draft (`draft: { turnId }`),
   an older pending AI draft of the conversation discarded (row `skipped`, record removed). Every AI
   handover (the handoff tool, `end_conversation` `stop_replying`, `mark_not_a_fit`, a failed guard,
   the reply limit, the last failure) goes through one function, `handOver(tx, { conversationId,
   outcome, codes })` in `reply/commit.ts`: pause `'infinity'`, reason `ai`, by null. `queueOutbound`
   (`packages/server/src/inbox/outbound.ts`) gains an optional last argument `{ within?: { check(tx),
   apply(tx) } }` run inside its step 1 change, for drafts too; old callers unchanged. A turn with no
   text uses one plain `commitChange` with the same check. A turn whose check fails writes nothing.
   The bound `ai_state` is mirrored through the system store after the change.
8. **Crash safety**: after the claim the lease runs out; after `queueOutbound` step 1 (row, turn row
   and `handled_through_seq` written, no record yet) the sweeper repairs: `packages/server/src/inbox/sweep.ts`,
   when it deletes a `queued` row without a record that an `inbox_ai_turns.message_id` names, in the
   same change sets that thread's `handled_through_seq` back to below the turn's `seq`, marks the
   turn `failed` and queues `job.inbox.reply`; a `draft` row without a record older than 5 minutes
   is deleted the same way (today drafts are never swept). So the customer is answered once or the
   conversation stays unanswered for a later run; never twice, never "answered" with nothing queued.

KINB1 of TINB (`packages/server/test/inbox/kpi.test.ts` lines 164–172) asserts every job run ends
`done`; with this job registered and `inbox.ai.reply` off the run would be `skipped`. Its one
prescribed change: the test grants `inbox.ai.reply` to its tenants (their AI settings stay off, so
the run ends `done` with nothing written). `docs/DECISIONS.md` has the line.

## Read

- `autobuild/SPEC.md` QINB.46, QINB.53, KINB9; `docs/design/part-36.md` D12, D13, 13 L6; `docs/DECISIONS.md` lines `- TINB3`
- `packages/server/src/inbox/{outbound,sweep,jobs,leads,records}.ts`; `ingest.ts` lines 1–75, 560–640
- `packages/server/src/inbox/send/prepare.ts` lines 1–80; `inbox/channels/contract.ts` lines 540–586; `packages/jobs/src/testing.ts` lines 100–135
- `packages/server/src/inbox/ai/**` (TINB3S01 to TINB3S05); `docs/HOWTO.md` "Add a job", "React to an event"
- `packages/server/test/inbox/support.ts` (`jobContext`), `kpi.test.ts`, `sweep.test.ts`; `packages/server/test/notifications/cleanup.test.ts` (a handler run directly); `packages/server/test/isolation-jobs/{README.md,inbox.ts}`
- Source: `packages/pipeline/src/reply/{claim,generate,commit,job,presence}.ts`, `reply.db.test.ts`

## Owns

- `packages/server/src/inbox/ai/reply/**` (new); additions in `packages/server/src/inbox/{jobs,outbound,sweep}.ts`
- `packages/server/test/inbox/ai/{reply,kpi}.test.ts` (new); `packages/server/test/isolation-jobs/inbox.ts` (entry); `packages/server/test/inbox/kpi.test.ts` (the grant only); `THIRD_PARTY.md`

## Do not change

- Tests of TINB3S01 to TINB3S05; TINB's tests other than the grant above (`outbound.test.ts`,
  `sweep.test.ts`, `send/**`, `ingest.test.ts` pass unchanged). Every frozen file; `e2e/**`.

## Interfaces

- Provides the job, `REPLY_LEASE_SECONDS`, `REPLY_MODEL_BUDGET_MS`, `replyHooks`, `handOver`, the
  `within` option to TINB3S07 and TINB3S08. Reuses (rule 15; `docs/DECISIONS.md` "TINB3 (15 December
  2026)"): `queueOutbound`, `leadTimeline`, `inboxRecords`, the sweeper, job retry-after, `ChannelAdapter`.
- Rule 15: port from Customer-Support (`/tmp/claude-0/s/440333273814/scratchpad/cs/src`, commit
  `5e75fe36b576617e6b0c1c77781239d5c18196c1`, or `gh api 'repos/Abdes77/customer-support/contents/<path>?ref=<commit>'`)
  only what main lacks; a `THIRD_PARTY.md` row per adapted file (source URL, branch
  `claude/autobuild`, path, commit, "owner's own code", changes); `contact` → `customer`. Rule 14:
  allowed licences only, nothing from n8n, no own AI harness. Reviewers flag duplicates as MUST.

## Done when

- `pnpm verify` exits 0; the new tests run in under 40 s together (no real wait)
- `pnpm test packages/server/test/inbox/ai/reply.test.ts` passes (`MockLanguageModelV4`), with:
  each gate, `maxBotReplies` handing over; `auto` and `draft` (an older pending draft discarded);
  each after-hours case and `no_reply` without a model call; three messages within the wait answered
  by one call; two runs at once give one call; a pause or a second turn committed while the model
  runs (cut inside `doGenerate`) leaves nothing written; an abort past 15 s; each action on the
  turn's conversation only; each crash point, `afterStep(1)` with the sweeper's repair included;
  `doGenerate` asserts no transaction of the run is open (a counting wrapper around the job's tenant
  db, not a server-wide view that other test files share); context without drafts or failed messages
- the same file proves QINB.53: a fact written on the email channel is in the prompt, marked
  "Email", for a question on the test channel of the same lead; the reply is queued only there
- `pnpm test packages/server/test/inbox/outbound.test.ts packages/server/test/inbox/sweep.test.ts packages/server/test/inbox/send packages/server/test/inbox/ingest.test.ts packages/server/test/inbox/kpi.test.ts` passes
- KINB9: `pnpm test packages/server/test/inbox/ai/kpi.test.ts` (20 conversations) and with
  `INBOX_KPI=1` (200): the first run of each goes through the real event path
  (`runJobsUntilIdle`) and answers `again`; the test advances `replyHooks.now` by the wait and runs
  the handler again with the same event (`jobContext`), since `runJobsUntilIdle` never waits for a
  delayed job. Reading per conversation: wall time from the stored message to the queued reply plus
  the wait seconds; 0 missing, 0 double; p95 at most 8 s; prints `KINB9 p95 <ms>`
- `pnpm test packages/server/test/isolation/jobs.test.ts` passes with `tenant job inbox.reply`; `pnpm kpi:k1 --gate` passes (in the background)

## Out of scope

- Opt-out, members' takeover, the lead-wide pause check, the withhold and the `inbox.handoff`
  notification (TINB3S07); procedures (TINB3S08); no screen and no browser test (rule 16).

## For the reviewer (independent: you did not see the work)

This changes tenant isolation (a job reading a lead's conversations through the system store) and
`queueOutbound`. Check: the run reads and writes only its tenant; the context never holds another
lead's messages; no conversation id ever comes from the model; `within` leaves old callers unchanged; no model
call inside a transaction; the sweeper's repair cannot answer twice. Do not read
`autobuild/reports/TINB3S06.md` before your own findings. Then append to `autobuild/FABLE_OWED.md`:
`| TINB3 | TINB3S06 | independent review of the reply job and queueOutbound's within (tenant
isolation) done on Opus at high; Fable second look owed | autobuild/archive/TINB3/FABLE_OWED.md |`.
