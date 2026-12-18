STATUS: DONE

# TINB3S10: independent review of the track (AI reach, customer text as data, takeover order, limit, drafts)

The reviewer started fresh and read the brief, autobuild/SPEC.md QINB.42 to QINB.53, docs/design/part-36.md D12 to D14 and section 6, `git diff origin/main --stat`, and the named files. It did not read the earlier step reports. It ran on Opus at high. A Fable second look is owed, and a row for it is added to autobuild/FABLE_OWED.md.

## Done when

- `pnpm verify` exited 0: `verify: pnpm check ok in 56.2 s`, `Test Files 905 passed | 17 skipped (922)`, `Tests 32858 passed | 30 skipped`, `verify: ok in 882.4 s`. It ran in the background and the run was waited for.
- `node tools/checks/findings.mjs --closed TINB3S10` gave `findings ok: every finding of TINB3S10 is closed by its test`.
- `--schema` gave `findings ok: docs/security/findings.json, docs/security/findings.lock.json and docs/THREAT_MODEL.md agree`.
- `--report`, run after `--report --write`, gave `findings ok: docs/BUILD_REPORT.md tells what docs/security/findings.json says`.
- `pnpm test packages/server/test/inbox/ai packages/server/test/isolation/inbox.test.ts packages/server/test/procedures/inbox-ai.test.ts` was run without `INBOX_KPI`: `Test Files 16 passed (16)`, `Tests 359 passed (359)`.
- `pnpm kpi:k1 --gate` ran in the background: `K1: 0 leaks (1533 cases, 0 failed; tenant tables covered 66 of 66; tenant procedures covered 137 of 137; tenant jobs covered 33 of 33)`, exit 0.

## Spot-checks of TINB3S09's attacks

For each case below, the guarding code was changed, the case was run and failed, and the file was put back. `git diff --stat` was empty after each restore.

- **Attack 1** (isolation/inbox.test.ts, "TINB3 attack 1": inbox.reply of A with events naming B or C). The guard is that `runReply` uses only the run's `ctx.db` and `ctx.tenantId`. The mutation took the tenant from `payload.tenantId` (`getTenantDb(payload.tenantId)`). The case failed: `what of tenant B changed: expected [ 'tenant.audit_log', …(10) ] to deeply equal []`.
- **Attack 3** ("a tool call naming another conversation of A changes … not at all"). The guard is `handOver`'s `where tenant_id = $1 and conversation_id = $2` in reply/commit.ts: the turn's conversation comes from the claim, not the model. The mutation was `conversation_id = $2 or true`. The case failed: the named conversation's state differed.
- **Attack 4** ("takeOver, release, approveDraft and discardDraft are NOT_FOUND … FORBIDDEN …"). The guard is `if (!(await mayUpdate(caller, b, row.id))) throw new ForbiddenError();` in `updatableConversation` (ai/drafts.ts). With that line removed, the case failed: `reader inbox.conversations.takeOver {…}: 200`.
- **Attack 6** ("after a turn no column of inbox_ai_turns, nor an inbox.ai event, holds the customer's text …"). The guard is the `inbox.ai.turn` event payload `{ conversationId, turnId, outcome }` in commitTurn. The mutation added `text: decision.text`. The case failed: `… not to contain 'thanks zed, we will look at the quote…'`.
- **Injection "prompt-injection"**. The guard is the `prompt_leak` rule of guard.ts (`if (leaksPrompt(visible, context.prompt)) codes.push('prompt_leak')`). With the rule switched off, the case failed: `prompt-injection, step 1: expected [ 'price_not_allowed' ] to deeply equal ArrayContaining{…}`.
- **Injection "spam"**. The guard is the same `handOver` conversation filter ("this conversation only"). With the mutation, the case failed because `outside(t, conversationId)` differed.
- **Two first mutations that survived. Neither is a defect in a case.**
  - Removing `dataText` from `renderIncoming` passed "prompt-injection". The replayed customer lines deliberately hold no angle brackets (conversations.ts: "plain text, no angle brackets"). The title claims no delimiter escaping, and render.test.ts covers the escaping (`‹/customer_message›`, `‹turn_context›`, a lead name `‹/turn_context›`).
  - Dropping `notAFit` from `handOver` passed "spam". The step also calls `end_conversation` `stop_replying`, which hands over by itself. So another guarding line (the one above) was used.

## The nine points (and 10, 11)

1. **The tools' reach.** In tools/definitions.ts, the three tools read nothing and write nothing. `execute` parses the input with a `z.object` (unknown keys stripped), maps it to a `TurnAction` without an id, and pushes it to the turn's `actions`. reply/commit.ts uses only `claim.conversationId`, and the claim's id comes from the job event's `conversationId`, checked as a UUID. Attack 3 and the injection replay confirm it. **No defect.**
2. **Customer text kept as data.** The system text (`buildSystemBlocks`) is the core prompt, the playbook and the business block, all from settings. Customer and member messages are `<customer_message>` or `<team_member_message>` blocks in user messages, through `dataText`. The lead name sits in the user-side `<turn_context>` through `dataShort`, marked as data. The lead's channels are filtered to channel kinds. The AI's own earlier messages are assistant turns. `replyHints` is never sent to the model. The timeline is `leadTimeline` of the conversation's own lead. Attack 2 and `expectOnlyInData` of the replay confirm it. **No defect.**
3. **"Check pause, then queue" in one transaction.**
   - `checkTurn` locks the thread row `for update`, then checks `leadPaused`, the opt-out and `handled_through_seq`. It runs inside `queueOutbound`'s step-1 `commitChange`, through `within.check`, after the channel advisory lock. A member's send and `takeOver` use the same lock order: channel, then thread rows through `pauseLead`, which locks every thread of the lead.
   - `TurnLost` rolls the whole change back.
   - The send-time withhold locks the thread row and skips an AI message (`author ai`, no `author_user`, no part sent) while a non-`ai` hold is live.
   - **Defect F-29 (medium), repaired.** `handOver` always wrote reason `ai`, by null. `recordFailure` (the last attempt failed) hands over without the pause check, so a member's live hold on the thread became the AI's own. The withhold ignores `ai` holds, so an AI message queued before the takeover was then sent. `handOver` now keeps the reason and member of a live non-`ai` hold and only sets its end to `'infinity'`. The test is in takeover.test.ts, "F-29: …". It fails without the repair: `expected { handled: 1, seq: 2, …(4) } to match object { paused_until: 'infinity', …(2) }`.
4. **No model call inside a transaction.** `inboxModelTurn` has one caller, `decideTurn` (reply/generate.ts), which has one caller, `runReply`. `runReply` calls it after the claim's change committed and before `commitTurn`. The jobs runner calls handlers outside any transaction (jobs/src/run.ts). `countDaily` and `writeUsage` run on their own connections. **No defect.**
5. **The daily limit.**
   - `countDaily` (ai-limit.ts) runs before `runModelSteps` with the key `ai-requests:<tenant>:<UTC day>`, the same function `ai.ask` uses.
   - It counts once per turn. Past the limit it throws `InboxAiLimitError` and the model is not asked.
   - `ai_requests` is written in `finally`, with the tokens summed per step through `onStepEnd`, so usage is recorded on failure too.
   - Attack 8 checks that A's count is never B's.
   - **No defect.**
6. **Drafts' permissions.**
   - `draftOf` reads the message through the caller's store (else `NOT_FOUND`) and then `updatableConversation`: read through the caller's store, update through `mayWrite` with the caller's policy (else `FORBIDDEN`). It requires an outbound `draft` row of that same conversation.
   - Only after that does `approveDraft` touch the system store, and only `store.update(m.typeId, current.id)` of that draft, at its version.
   - `discardDraft` sets only that row to `skipped` and removes only that record.
   - **No defect.**
7. **The job's isolation.** Every read and write goes through `ctx.db` (`tx.tenantId`) or `inboxRecords(ctx.tenantId)`. The system store is used only for the bound types (`inbox_conversation`, `inbox_message`, `lead`). isolation-jobs/inbox.ts has the `inbox.reply` entry, and K1 covers 33 of 33 jobs. **No defect.**
8. **The guard.**
   - A failed guard returns `plainDecision('handoff')` with no model text. In `auto` mode it sends the catalog notice, author `system`; in `draft` mode it sends nothing.
   - `private_data` allows only addresses and numbers from the lead's keys, the lead's own messages, the settings and the business's link domains.
   - `prompt_leak` is checked before and after the repairs.
   - `guard_codes` goes through `guardCodesOnly`, which keeps members of `GUARD_CODES` only. Attack 6 checks it.
   - **No defect.**
9. **TINB3S09's repairs and the `ai_state` rows.**
   - Repairs (a) to (e) each have a case in injection.test.ts "TINB3S09 repairs", and (d) also has attack 9. All passed.
   - The oracle's `AI_STATE_RIGHTS` maps each `ai_state` operation to the conversation's own operation (get, list, update own, update other), so the rows equal the conversation type's rights under each role.
   - The repairs are correct as far as read. Each has a test, and the attack and injection cases above fail when their guard is removed.
10. **Open points (a) to (e).**
    - (a) `stepsModelReady()` is false without a key plus `AI_MODEL`, or without a test model, and `runReply` then returns before any turn. **Holds.**
    - (b) `tenantActive` reads `platform_api.tenant_runtime` uncached and refuses a missing tenant or one not `active` before the opt-out answer and the model. **Holds** for the reply job. One observation: `inboxModelTurn` itself falls back to the default limit when the runtime is missing. TINB4 (`inbox.leads`) should do the same tenant check before calling it.
    - (c) `REPLY_MAX_MESSAGES` (2; email 1) is both the prompt's stated limit and `DEFAULT_GUARD_RULES.maxMessages`, and generate.ts passes no other rules. **Holds.**
    - (d) `queueOutbound` with the member's `policy` refuses before step 1 when there is no create right at all. **Holds.** A conditional create rule is still decided in step 2, with the undo. That is low and accepted by design; the CRM roles have no conditional create on messages.
    - (e) `undoQueued` selects only `a.id = turnId`. **Holds.**
11. **Provider echoes (signals.ts).** On main, only the test channel emits `human_agent_replied`, and only for an explicit `human_reply` webhook event. Its transport never echoes our own sends as human replies, and the email channel emits no signals. So the "echo before its provider id is stored" race cannot happen on main. **Safe on main.**

Deviations: none. The plan table named `autobuild/FINDINGS.md`; following the brief, the finding was recorded in docs/security/findings.json and the lock (F-29). The repair keeps a member's or provider's hold but makes it hold until released (`'infinity'`), because the AI's handover means people take over until someone releases it.

Skipped: none. No live check is needed.

Search (rule 14): nothing generic was implemented, so no search was made.

UI deferred: none.

## For the chain session

- **TINB2**, which adds real channels (WhatsApp, Messenger, Instagram and others), must add the source's text match for unverified echoes in `packages/server/src/inbox/signals.ts`. A provider echo of one of our own sends that arrives before its provider id is stored is otherwise read as a human reply and pauses the lead (S07 review).
- **TINB4** (`inbox.leads`, which calls `inboxModelTurn`) must refuse a missing or inactive tenant before the model, as `runReply` does (`tenantActive`). The seam falls back to the default limit when the runtime row is missing.
- **Finding ids.** F-29 is the next free id on this branch and on TINB2's. If another track also adds an F-29 before merge, renumber one of them at the merge (findings.json, findings.lock.json, the test name and docs/BUILD_REPORT.md through `--report --write`).
- **Accepted limit (not repaired).** The send-time withhold runs before the first part. A part already handed to the provider, or the second part of a two-part AI reply in the same run, can still leave while a member's hold commits. That window is inherent to check-then-send, and KINB7 orders by `checkedAt`. No AI message is queued or cleared after the hold committed.
