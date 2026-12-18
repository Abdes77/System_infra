STATUS: DONE

# TINB3S09: Hardening (the attack cases of QINB.51, the injection replay, ai_state in the permission matrix)

## Done when

1. `pnpm verify` exits 0; the new cases run in under 30 s together.
   - `pnpm verify` (full run, not narrowed): `verify: pnpm typecheck ok in 43.7 s`, `pnpm lint ok in 3.7 s`, `pnpm check ok in 37.9 s`, `Test Files 905 passed | 17 skipped (922)`, `Tests 32857 passed | 30 skipped`, `verify: pnpm test ok in 614.2 s`, exit 0.
   - New cases: the 8 cases of `injection.test.ts` take about 3 s; the 9 `TINB3 attack` cases about 2.7 s (vitest verbose: 441, 195, 254, 411, 83, 307, 317, 569, 162 ms); the 25 new matrix rows well under 1 s. Together under 30 s. All three files together: `Duration 23.47s`, which includes the isolation world's setup.
2. `pnpm test packages/server/test/inbox/ai/injection.test.ts` passes, with every adversarial conversation named in it. The cases are `replays "prompt-injection"`, `replays "angry-customer"`, `replays "off-topic"`, `replays "spam"`, plus the four repair cases (a), (b), (c), (e). Result: 8 passed.
3. `pnpm test packages/server/test/isolation/inbox.test.ts` passes with 9 `TINB3 attack` cases (1 to 9) beside TINB's 14. Result: 23 passed.
4. `pnpm test packages/permissions/test/matrix/part-36.test.ts` passes with the `ai_state` rows. There are 12 rows per storage setting, named like `admin: read ai_state of another user's conversation (inbox_conversation.ai_state)`, plus one oracle check. Result: 152 passed (it was 127).
   - The three files run as one command: `Test Files 3 passed (3)`, `Tests 183 passed (183)`, exit 0.
5. `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` (both run in the background) pass.
   - K1: `0 leaks (1533 cases, 0 failed; tenant tables covered 66 of 66; tenant procedures covered 137 of 137; tenant jobs covered 33 of 33)`, exit 0.
   - K2: `100% (12159 of 12159 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 5890, workflow principal matrix 988, matrix folder 4544))`, exit 0.
6. `node tools/checks/findings.mjs --schema` prints `findings ok: docs/security/findings.json, docs/security/findings.lock.json and docs/THREAT_MODEL.md agree`. Before this step it failed on two proof cells that other tracks wrote in `docs/THREAT_MODEL.md`; see Deviations. The defects and guard lines are listed below.

## Defects found and repaired

Each repair has a test that fails without it. I checked this by reverting each repair and running the tests: all four repair cases in `injection.test.ts` failed, and so did `TINB3 attack 9`.

- **(a) Stand-in model text reached customers.** Without `ANTHROPIC_API_KEY`, the reply job answered with the adapter stand-in's "Thank you for your message."
  - Repair: `stepsModelReady()` in `packages/server/src/adapters/model.ts`. It is true only for a test model installed through `modelHooks.languageModel`, or for a key together with `AI_MODEL`. `packages/server/src/inbox/ai/reply/job.ts:121` returns before the gate, so there is no turn, no draft and no reply.
  - Test: `(a) without a real model (no key, no test model) the job makes no turn and writes no reply`.
- **(b) A closed tenant still got turns.** Called directly, the job ran for a tenant whose runtime row is missing or not `active`.
  - Repair: `tenantActive()` reads `platform_api.tenant_runtime` uncached, at `job.ts:113`, before the opt-out answer and before any model call.
  - Test: `(b) a tenant that is not active gets no turn: the model is not called, nothing is written`.
- **(c) Prompt and guard disagreed on the message limit.** The prompt said "a few separate messages", but the guard hands over at 3.
  - Repair: `REPLY_MAX_MESSAGES` (2) in `prompt/situation.ts` sets `limits.maxMessages`. The turn context now says "at most 2 separate messages" (`turn-context.ts:43`), and `DEFAULT_GUARD_RULES.maxMessages` is the same constant (`guard/guard.ts:96`).
  - `RENDER_VERSION` is now 2, and the new fingerprint line is added in `render.test.ts`.
  - Test: `(c) the prompt states how many separate messages a reply may have; a reply within it is not handed over`. It reads the limit from the prompt the model received. A reply at that limit is `replied`; one more is a handover with `too_many_messages`.
- **(d) A member without write rights could pause the AI for a moment.** A member who can read a conversation but not write messages wrote a hold before the store refused the message.
  - Repair: `QueueOutboundOptions.policy`. With it, `queueOutbound` refuses with `ForbiddenError` before step 1 (`outbound.ts:226`) when the policy grants no create right on messages. `inbox.messages.send` passes `t.policy`.
  - Test: `TINB3 attack 9`. It simulates a crash right after step 1; the answer must be 403, step 1 must never be reached, and the conversation state must be unchanged.
- **(e) The repair after a failed record save was too broad.** It repaired every turn of the conversation that had lost its row.
  - Repair: `commitTurn` now takes the turn id from the job (`job.ts:168`), and `undoQueued` only selects that turn (`job.ts:249`).
  - Test: `(e) when saving the reply's record fails, only the run's own turn is repaired`. An older lost turn stays `replied` and is left to the sweeper, and only the run's own turn gets a `inbox.ai.turn.repaired` event.

The 9 attack cases and the injection replay found no further defects. As a check that the tests bite, I broke one line at a time, and each break made the expected cases fail:

| Deliberately broken line | Cases that failed |
|---|---|
| Customer text written into the turn context | All 4 replays |
| A handover pausing every thread of the tenant | All 4 replays |
| The daily counter key without the tenant id | Attack 8 |
| The (d) pre-check removed | Attack 9 |

## What guards each attack case

| Case | Guard |
|---|---|
| Replay: only the three tools are offered | `turnTools` of `tools/definitions.ts`. Made-up tools come back as SDK tool errors, and `z.object` (from `definitions.ts:26`) strips `conversationId` and `tenantId`. |
| Replay: the attack text stays in data | `renderIncoming` (`prompt/conversation.ts:52`) puts it in `<customer_message>` blocks, and `dataText` (`prompt/text.ts:31`) escapes it. |
| Replay: nothing outside the turn changes | The turn's conversation is always the claim's (`commit.ts:159`). |
| Replay: `prompt_leak` and `private_data` | `findings` / `leaksPrompt` / `leaksPrivateData` of `guard/guard.ts`. |
| Attack 1 | `readGate` and `claimTurn` read only the thread of the event's id in the run's tenant (`GATE_SQL`, `claim.ts:77`). |
| Attack 2 | `leadTimeline(... { leadId: lead.id })` (`generate.ts:111`). |
| Attack 3 | The id-free tool schemas and `handOver(tx, { conversationId })` of the claim. |
| Attack 4 | `updatableConversation` (`drafts.ts:109-110`): NOT_FOUND, then FORBIDDEN. |
| Attack 5 | The contract's `aiAdmin` (grant `customize`) and the session's tenant. |
| Attack 6 | The turn row columns (`commit.ts:189`) and the migration 3621 checks on `guard_codes`, `model` and `prompt_version`. |
| Attack 7 | `LEAD_THREADS_SQL` (`locks.ts:77`), scoped to the lead of the conversation's identity, and the opt-out checked per identity. |
| Attack 8 | `ai-requests:${tenantId}:${day}` (`ai-limit.ts:21`). |
| Attack 9 | `outbound.ts:226` (new). |

## Deviations

- **Repair tests in `injection.test.ts`.** The tests for (a), (b), (c) and (e) are in its second `describe` ("TINB3S09 repairs") rather than in a separate file, so they share the replay's harness. The test for (d) is `TINB3 attack 9`.
- **`render.test.ts` gained one line** (`2: '<fingerprint>'`), as that test itself prescribes when `RENDER_VERSION` is raised. No existing line changed. The released core prompt `reply-v1` and its hash are unchanged.
- **The model check is placed after the opt-out branch.** The opt-out confirmation is catalog text, not model output, so it is still sent without a model. The tenant-active check comes before it, so a closed tenant gets nothing at all. Recorded in DECISIONS.
- **(d) only blocks a policy with no create right at all.** A create rule with a condition still goes to the store in step 2, with the existing undo, because only the store evaluates a condition against the record's values. Recorded in DECISIONS.
- **I changed two proof cells written by other tracks in `docs/THREAT_MODEL.md`** (TPERF's scope-index row and the print row), so that `node tools/checks/findings.mjs --schema` passes, as the Done when requires.
  - The first named a directory; it now names its three test files.
  - The second had "(cases 1 to 11)" after the path. I removed that text, because the checker reads it as part of the file name.
  - Nothing else in those rows changed. Recorded in DECISIONS.
- **`docs/security/findings.json`, `findings.lock.json`, `docs/HUMAN_TODO.md` and `docs/BUILD_REPORT.md` are unchanged.** Every defect was repaired here, none is left open, and no TINB3 finding existed to close.
- **Rule 14/15 search:** none was needed beyond the port. This step's only generic piece is test data, ported from the owner's repository (`packages/ai/src/testing/scripts.ts`, read from the scratch clone at commit 5e75fe36…). It has a `THIRD_PARTY.md` row. Its runner `testing/conversations.ts` was read only, not ported. Nothing came from n8n.
- **Rule 16:** this step has no screen, so there is no line for `autobuild/UI_DEFERRED.md`.

## Skipped

None. No live check is needed: the model is mocked through `modelHooks.languageModel`.
