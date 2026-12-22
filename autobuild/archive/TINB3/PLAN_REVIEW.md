# Plan review of track TINB3 (15 December 2026)

Three read-only critics, all on opus at high (Fable reviews wait for the owner): completeness and architecture (in place of fable), step design, model/effort/cost. One round; the planning agent applied every finding (15 MUST, 21 SHOULD), none skipped; `node autobuild/ab.mjs validate`: 12 steps, 0 errors, 0 warnings.

Orchestrator note: retries that ab.mjs sends to the top tier (fable) run on opus at high instead, with a line in autobuild/FABLE_OWED.md (CHAIN.md, "Fable reviews wait for the owner").

## Round 1 findings (all applied)

## A. Completeness and architecture (opus high)

- **A1 MUST, S06 crash after queueOutbound step 1.** `within` advances handled_through_seq, clears the lease and writes the turn row in step 1, but the text reaches the record only in step 2. `inbox/sweep.ts` deletes a queued out-row that has no record, so the conversation stays "answered" with nothing sent. A draft row without a record is never swept, so approveDraft gives NOT_FOUND for good.
  - S06 owns `sweep.ts`; add a `seq int` column to 3621.
  - When the sweeper deletes an orphan that a turn's message_id points to, in the same change: roll handled_through_seq back below that seq, mark the turn, queue the reply job.
  - Sweep orphan drafts too.
  - Test the afterStep(1) crash point.
- **A2 MUST, S08 approveDraft must not pause.** Today it calls pauseLead, so after one approval no more drafts are made. Approval only advances handled_through_seq. Test: in draft mode, approve, then the next customer message gets a new draft.
- **A3 MUST, after-hours behaviour dropped.** S06 step 5 enforces it before any model call:
  - `stay_silent` gives outcome silent with no model call.
  - `send_message` queues the after-hours message deterministically, once per closed period, with no model call.
  - parseReply's non-message kinds map to silent or the after-hours message.
  - Add tests for each, and a DECISIONS line that the open-time follow-up is out of scope.
- **A4 MUST, no dead settings.** S06 gates on `conversation.max_bot_replies` (count `ai` outbound that is not failed or skipped). Each other ported key is either wired in S06 or S07, or removed from S01's schema with a DECISIONS line:
  - `max_wait_seconds` replaces the 5 s debounce constant.
  - `history_messages` replaces the 30-message constant.
  - `auto_release_minutes`, `on_release` and `provider_inbox_takeover` drive the pause length.
  - `typing_indicator` and `mark_as_read`.
- **A5 MUST, S07 human_agent_replied.** The grep already matches on main, but nothing applies ChannelSignals (`signals.ts` handles delivery statuses only).
  - S01 adds `ai_paused_reason` (`member` | `provider` | `ai`) to 3620; the send-time withhold uses `reason <> 'ai'`.
  - S07 owns `signals.ts` and the route dispatch, and applies the parsed `human_agent_replied` signal: pause lead-wide with `by` null and reason `provider`. Test it with the test channel. (Or assign it to TINB2 with a DECISIONS line and a note for the chain session; wiring it here is preferred.)
- **A6 MUST, S05 and S06 guard_codes hold codes only.** No values: no emails, phones, reply text or prices.
  - Codes are exactly members of GUARD_CODES, enforced by a check constraint in 3621 or a check on insert.
  - S09 attack 6 also covers the reply text and the values the guard detected.
- **A7 MUST, S07 and S08 release must not re-answer.** A member's outbound message (queueOutbound with author member, and draft approval) sets handled_through_seq = message_seq in the same change. Test it in `takeover.test.ts`.
- **A8 SHOULD, S02 last step must end with text.** Use prepareStep so the last step (6) has `toolChoice: 'none'` and the last-step note. `model.test.ts` asserts the turn ends with text.
- **A9 SHOULD, S06 context and drafts.**
  - Filter the context to inbound messages plus outbound ones that were sent or are queued (no drafts, no skipped, no failed).
  - A new turn discards the conversation's older pending AI draft.
- **A10 SHOULD, S06 turn within lease and job limit.** Merge with C11 below: the model budget is about 15 s through AbortSignal.any([ctx.signal, AbortSignal.timeout(...)]), inside the 20 s RUN_LIMIT_MS and the 60 s lease.
  - An aborted turn releases the lease and writes nothing; on the last attempt it hands over.
  - Add a test for the abort.
- **A11 SHOULD, S06 prove there is no model call inside a transaction.** The mock's doGenerate asserts that no transaction is open (a tenant-db hook, or pg_stat_activity shows no `idle in transaction` for the test role). S10 cites that test.
- **A12 SHOULD, S07 STOP does not depend on the feature key.** Record opted_out_at from the inbox.core path (ingest, or a small always-on job). Send the confirmation only when the AI is on.
- **A13 SHOULD, S08 release is narrowed to what the caller can reach.** It clears only threads the caller can read and update (or only AI handovers plus the caller's own pauses). Add a DECISIONS line and a test.
- **A14 SHOULD, S06 and S11 KINB9 defined.** Merge with C2 below.
- **A15 SHOULD, S06 and S07 lead-wide pause covers threads opened later.** The reply gate and the commit check also look for a live pause on any thread of the lead (one query), or ingest copies the lead's live pause onto the new thread. Add a test.

## B. Model, effort and cost (opus high)

- **B1 MUST, S06 gets an independent review (tenant isolation).** The job reads the lead's cross-conversation timeline through the system store, and it changes queueOutbound.
  - Add the "For the reviewer (independent)" section: the run's tenant only, lead context never crosses leads, `within` leaves old callers unchanged, the reviewer does not read the builder's report first.
  - Add the FABLE_OWED row, update the why, and add 06 to S11's review-check loop.
- **B2 MUST, S09 review on opus high, independent.** Check that each repair has a failing-first test and that the ai_state oracle rows equal the conversation's own rights. Add a FABLE_OWED row and add 09 to S11's loop.
- **B3 SHOULD, S10 adds point 9.** S09's repairs (its commits) and the `ai_state` rows of `part-36-oracle.ts` match the conversation's rights.
- **B4 SHOULD, S03 review on opus high.** The reason is the injection boundary and the lead-context cuts.
- **B5 SHOULD, S05 review on opus high.** The reviewer checks that the blocked and allowed lists match the source suite case by case, and that the dropped cases really test left-out parts.
- **B6 SHOULD, S11 review null** (as archived TINBS15). This avoids a second very long gate and an unguarded review phase.
- **B7 SHOULD, S11 owns `autobuild/FABLE_OWED.md`.** It may add a missing `| TINB3 | <id> |` row only where `autobuild/reports/<id>.review.md` exists and is not empty.
- **B8 SHOULD, S12 reviewer section.** "Fix documents only; a mismatch in code goes to your report under `For the chain session:`."

## C. Step design (opus high)

- **C1 MUST, S06 breaks KINB1 in `packages/server/test/inbox/kpi.test.ts`.** Lines 168–172 fail on any run that is not done; `inbox.reply` would be `skipped` because the feature is off.
  - S06 owns that file and makes one prescribed change: grant `inbox.ai.reply` in the test (the AI settings stay off, so the run is done), or accept exactly `inbox.reply skipped`.
  - Add a DECISIONS line.
- **C2 MUST, S06 debounce and KINB9 testability.** `runJobsUntilIdle` does not wait for delayed jobs (`packages/jobs/src/testing.ts:110–111`).
  - Say how tests get past the delay: call the handler directly with the fake clock (as `workflows/*.test.ts` and `notifications/cleanup.test.ts` do), or a `replyHooks.debounceSeconds` seam.
  - Define the KINB9 reading exactly: measured time from stored to queued plus the debounce seconds, p95 at most 8 s, with the re-run driven through the real job path where feasible.
- **C3 MUST, S08 owns `docs/ARCHITECTURE.md` section 10.** `packages/api-contract/test/contract.test.ts` checks the table. Add rows:
  - `inbox.ai.settings` (feature `inbox.ai.reply`, grant `customize`): get, set
  - `inbox.conversations` (feature `inbox.ai.reply`): takeOver, release
  - `inbox.messages` (feature `inbox.ai.reply`): approveDraft, discardDraft

  Check the exact table format. S12 then only adds prose.
- **C4 MUST, S01 owns `packages/api-contract/test/contract.test.ts`.** Update the feature list array and the test title, with the key in the same position as in `features.ts`. (TINB2 edits the same lines.)
- **C5 MUST, S03 to S05 `playbook-block.test.ts` imports the guard.** S03 ports only the block-rendering cases. The guard cases move to S05's `guard.test.ts`, mapped to guardReply and listed in the S05 brief. S05 keeps `test/inbox/ai/prompt` protected.
- **C6 MUST, S09 source path and port method.** The adversarial conversations are in `packages/ai/src/testing/scripts.ts` (ids prompt-injection, off-topic, spam, angry-customer), not in `conversations.ts`.
  - Convert their respond(toolUse(...)) answers into MockLanguageModelV4 doGenerate results.
  - Drop "the cases of its conversations.test.ts".
  - Add a DECISIONS line correcting spec QINB.51's path.
- **C7 SHOULD, S07 human_agent_replied condition.** Same as A5.
- **C8 SHOULD, split S03 using id TINB3S04.**
  - S03: hours, money, text, conversation, situation, hints, and `hours.test`.
  - S04: core, the business and playbook blocks, turn-context, build, fingerprint, and the render, playbook-block and prompt-versions tests.
  - S05 then needs S04.
- **C9 SHOULD, S03 and S04 fingerprint.** The sample request goes in `src/inbox/ai/prompt/sample.ts` (src cannot import test fixtures), and the test fixtures reuse it.
  - Done-when: a setting change changes `system`; a change to the code or the core prompt changes the fingerprint.
  - `promptVersion` is code-level, the same for every tenant.
- **C10 SHOULD, name the handover function in S06 and S07.** For example `handOver(tx, { conversationId, outcome, codes })` in `inbox/ai/reply/commit.ts`.
- **C11 SHOULD, the 20 s job run limit.** See A10.
- **C12 SHOULD, S09 owns `docs/security/findings.lock.json`.**
- **C13 SHOULD, S07 and S06 seeded races.** Use a seeded generator and print the seed in the KINB7 line. Cut points come from the mock's doGenerate steps and outboundHooks.afterStep, never from timers.

## D. From the orchestrator

- The KINB7 spec says 200 races. Keep the small default inside `pnpm verify` only if S11 runs the full 200 with `INBOX_KPI=1` and records the reading. Make sure S11's commands do that.
