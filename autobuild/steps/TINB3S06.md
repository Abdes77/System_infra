# TINB3S06 · Reply job `inbox.reply`: lease, debounce, lead context, turn, commit (KINB9)

## Outcome

A new customer message is answered by the AI (or drafted for a member) once, in its own tenant,
never after a member took over, and never with the model called inside a transaction (QINB.46,
QINB.53; design D12, D13). Ported from the source's `pipeline/src/reply/{claim,generate,commit,
job,presence}.ts` into `packages/server/src/inbox/ai/reply/` (same names), onto what main has.

Job `inbox.reply` (queue `interactive`, feature `inbox.ai.reply`), defined in
`packages/server/src/inbox/ai/reply/job.ts` and registered from `registerInboxJobs`
(`packages/server/src/inbox/jobs.ts`) with `onEvent('inbox.message.stored', job)`; it also takes
its own topic `job.inbox.reply` `{ conversationId }` (TINB3S07's release queues it). One run:

1. **Read again.** The event names a conversation (and message) id; only the thread row of that id
   in the run's tenant (`ctx.db`) is trusted. An outbound or unknown event ends the run. Gates, all
   reads: the tenant's AI is on (`readAiSettings(...).enabled`); the channel's `ai_mode` is not
   `off` and the channel is `active`; the thread is `open`; it is not paused (`ai_paused_until`
   null or past); the identity is not opted out (`opted_out_at` null); `handled_through_seq <
   message_seq`. A failed gate ends the run with nothing written and no model call.
2. **Debounce** (`claim.ts`). While the thread's `last_inbound_at` is less than
   `REPLY_DEBOUNCE_SECONDS = 5` ago, return `{ again: { afterSeconds } }` for the rest (job
   retry-after of `@erp/jobs`; the source's sleep and `planTurn` are not ported). The clock is a seam
   (`replyHooks.now`) so tests never wait.
3. **Claim** (`claim.ts`). One `commitChange`: set `reply_lease_until = now() + 60 s` only where no
   live lease, gates still true, and read `message_seq` as the turn's `S`. Lease held → `again`
   when it ends.
4. **Context** (`generate.ts`), with no transaction open: the inbox's system store
   (`inboxRecords(ctx.tenantId)`); the conversation record and its `lead`; the lead's last 30
   messages across its conversations with `leadTimeline` of `packages/server/src/inbox/leads.ts`
   (QINB.53); this conversation's customer messages after its last outbound one; the channel kind
   and capabilities; the settings. Typing on, best effort, through the adapter's `sendTyping`
   (`presence.ts`; reuse the channel context the send job builds in `inbox/send/`).
5. **Turn** (`generate.ts`): `buildTurnPrompt`, then `inboxModelTurn({ task: 'inbox.reply', tools:
   turnTools(actions), signal: ctx.signal })`, then `guardReply`. Past the daily limit
   (`InboxAiLimitError`) the outcome is `limit`; a guard failure: no AI text is sent, outcome
   `handoff` with the guard codes, the AI hands over (below) and, in `auto` mode, the customer gets
   the catalog text `ai.handoff.customerNotice` (author `system`).
6. **Commit** (`commit.ts`). One transaction decides: lock the thread row, check again that it is
   not paused and `handled_through_seq < S`, then set `handled_through_seq = S`, clear the lease,
   insert the `inbox_ai_turns` row (outcome, tokens, model, `promptVersion`, guard codes,
   `message_id`), apply the actions on this conversation only (`handoff_to_human`: AI handover,
   `ai_paused_until 'infinity'`, `ai_paused_by` null; `end_conversation` `stop_replying` and
   `mark_not_a_fit`: the same after the turn's last message; `completed`: nothing), and write the
   reply: in `auto` through `queueOutbound` (author `ai`), in `draft` mode as a draft
   (`queueOutbound` with `draft: { turnId }`). `queueOutbound` (`packages/server/src/inbox/outbound.ts`)
   gains an optional last argument `{ within?: { check(tx), apply(tx) } }` run inside its step 1
   change, for drafts too; existing callers are unchanged. A turn with no text uses one plain
   `commitChange` with the same check. A turn whose check fails (a member paused, another turn
   answered) writes nothing: no message, no turn row. The bound `ai_state` field (when bound) is
   mirrored through the system store after the change.

Crash safety: at every point a run can stop (after the claim, after `queueOutbound` steps 1 and 2:
`outboundHooks.afterStep`) the customer gets the reply exactly once, or the conversation stays
unanswered with `handled_through_seq` not advanced so a later run answers; never twice, never
marked answered with nothing queued. The model error path releases the lease and throws (the
queue retries); the last attempt records `failed` and hands over.

## Read

- `autobuild/SPEC.md` QINB.46, QINB.53, KINB9; `docs/design/part-36.md` D12, D13, 13 L6
- `packages/server/src/inbox/outbound.ts`; `packages/server/src/inbox/ingest.ts` lines 1–75 and 560–640; `packages/server/src/inbox/jobs.ts`
- `packages/server/src/inbox/leads.ts` (`leadTimeline`, `threadStates`); `packages/server/src/inbox/records.ts`
- `packages/server/src/inbox/send/prepare.ts` lines 1–80, `packages/server/src/inbox/channels/contract.ts` lines 540–586
- `packages/server/src/inbox/ai/{model,contract,settings}.ts`, `ai/prompt/build.ts`, `ai/guard/guard.ts`, `ai/tools/definitions.ts`
- `docs/HOWTO.md` "Add a job", "React to an event"; `packages/server/test/isolation-jobs/README.md` and `inbox.ts`
- `packages/server/test/inbox/support.ts`, `packages/server/test/inbox/kpi.test.ts` (the short and `INBOX_KPI=1` forms)
- Source: `packages/pipeline/src/reply/{claim,generate,commit,job,presence}.ts`, `reply.db.test.ts`

## Owns

- `packages/server/src/inbox/ai/reply/**` (new); `packages/server/src/inbox/jobs.ts` and `packages/server/src/inbox/outbound.ts` (additions)
- `packages/server/test/inbox/ai/reply.test.ts`, `packages/server/test/inbox/ai/kpi.test.ts` (new); `packages/server/test/isolation-jobs/inbox.ts` (the `inbox.reply` entry)
- `THIRD_PARTY.md` (rows)

## Do not change

- The tests of TINB3S01 to TINB3S05 and TINB's inbox tests (`packages/server/test/inbox/*.test.ts`,
  `send/**`): `queueOutbound`'s old callers must pass unchanged. Every frozen file; `e2e/**`.

## Interfaces

- Consumes TINB3S01 to TINB3S05. Provides the job, `REPLY_DEBOUNCE_SECONDS`, `REPLY_LEASE_SECONDS`,
  `replyHooks`, the `within` option of `queueOutbound`, and one exported function for the AI's
  handover write (pause, turn outcome) that TINB3S07 extends with the `inbox.handoff` notification.
- Reuses (rule 15; `docs/DECISIONS.md` lines "TINB3 (15 December 2026)"): `queueOutbound` and its
  drafts, `leadTimeline`, `inboxRecords`, the job retry-after, `ChannelAdapter.sendTyping`.

## Reuse and port (builder rules 14 and 15)

- Reuse before port (rule 15, owner, 15 December 2026): use or extend what main has (named under
  Interfaces), never write a second copy; port from the owner's Customer-Support code only what main
  lacks. Source, read-only: `/tmp/claude-0/s/440333273814/scratchpad/cs/src` at commit
  `5e75fe36b576617e6b0c1c77781239d5c18196c1`; if that folder is gone, read a file with `gh api
  'repos/Abdes77/customer-support/contents/<path>?ref=5e75fe36b576617e6b0c1c77781239d5c18196c1' --jq
  .content | base64 -d`. Each copied or adapted file gets a `THIRD_PARTY.md` row (file, source URL
  and branch `claude/autobuild` and path, that commit, licence "owner's own code", changes). Rename
  `contact` to `customer` or `identity` (`pnpm check:no-crm-code`). Rule 14: installed packages,
  then npm, then GitHub; allowed licences only; nothing from n8n. No own AI harness.
- The reviewer treats a duplicate of something main already has as a MUST fix.

## Done when

- `pnpm verify` exits 0; the new tests run in under 40 s together (fake clock, no real 5 s wait)
- `pnpm test packages/server/test/inbox/ai/reply.test.ts` passes (`MockLanguageModelV4` through the
  seam), with cases: each gate (no model call, nothing written); `auto` (record author `ai`, turn row
  complete, seq handled, lease cleared); `draft`; three messages within 5 s answered by one model
  call; two runs at once give one model call; a pause or a second turn committed while the model
  runs leaves nothing written; guard failure; each action on the turn's conversation only, an id the
  model names changes nothing; each crash point of the paragraph above
- the same file proves QINB.53: a fact the customer wrote on the email channel is in the prompt,
  marked "Email", for a question on the test channel of the same lead, and the reply is queued only
  in the test channel's conversation
- `pnpm test packages/server/test/inbox/outbound.test.ts packages/server/test/inbox/send packages/server/test/inbox/ingest.test.ts` passes unchanged
- `pnpm test packages/server/test/inbox/ai/kpi.test.ts` (20 conversations) and `INBOX_KPI=1` (200) pass:
  0 missing, 0 double replies, p95 from stored to queued, debounce included, at most 8 s; prints `KINB9 p95 <ms>`
- `pnpm test packages/server/test/isolation/jobs.test.ts` passes with the case `tenant job inbox.reply`;
  `pnpm kpi:k1 --gate` passes with every job covered (run it in the background)

## Out of scope

- Opt-out keywords, members' takeover, the send-time withhold and the `inbox.handoff`
  notification (TINB3S07); procedures (TINB3S08); no screen and no browser test (rule 16).
