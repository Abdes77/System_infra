STATUS: DONE

# TINB3S06 · Reply job `inbox.reply` (KINB9)

Built `packages/server/src/inbox/ai/reply/{claim,generate,commit,job,presence}.ts`, ported from the source's `pipeline/src/reply/` onto what main has. The job `inbox.reply` (queue `interactive`, feature `inbox.ai.reply`) runs on `onEvent('inbox.message.stored')` and on its own topic `job.inbox.reply { conversationId }`, and is registered from `registerInboxJobs`. One run does:
1. Read gates.
2. Debounce: `again` while more messages may follow, with the clock `replyHooks.now`.
3. Claim `reply_lease_until` in one `commitChange`.
4. Read the context through `inboxRecords` and `leadTimeline` with no transaction open, then show presence.
5. Run `describeSituation`.
6. One `inboxModelTurn` under `AbortSignal.any([ctx.signal, AbortSignal.timeout(15 s)])`, then `guardReply`.
7. Commit through `queueOutbound(..., { within })`.

Every AI handover goes through `handOver(tx, …)`. A turn whose row is left without a record is repaired by the sweeper (`repairLostTurns`).

## Done when

- **`pnpm verify` exits 0.** It took 669.6 s; the last lines are `Test Files 900 passed | 17 skipped (917)`, `Tests 32745 passed | 30 skipped (32775)`, `verify: ok in 669.6 s`, `exit 0`.
  - The new tests run in under 40 s together. `pnpm test packages/server/test/inbox/ai/reply.test.ts packages/server/test/inbox/ai/kpi.test.ts` gave `Test Files 2 passed (2)`, `Tests 38 passed (38)`, `Duration 12.92s`. No case waits for real time: the clock and the model's budget are seams.
- **`pnpm test packages/server/test/inbox/ai/reply.test.ts` passes (37 tests, `MockLanguageModelV4`).** The cases are:
  - The job's registration.
  - Each gate, with no model call and nothing written: AI settings off, channel `ai_mode` off, channel not active, conversation closed, paused, identity opted out, nothing unanswered, an event naming no conversation of the tenant or an outbound one. A pause in the past runs.
  - `maxBotReplies`: hands over once without a model call (outcome `handoff`, paused `infinity`, reason `ai`, `ai_state` `paused`); the next message stays silent.
  - `auto`: the reply is queued with author `ai`, the turn row is written, presence is shown, `ai_state` is `on`.
  - `draft`: a draft `{ turnId }`; an older pending AI draft becomes `skipped` and its record is removed.
  - After hours: `silent` writes no message, leaves `handled_through_seq` as it is and is recorded once; `auto_reply` queues the after-hours message once per closed period. Neither calls the model.
  - Model answers: `no_reply` gives `silent`; `<after_hours_message/>`; the daily limit gives `limit`.
  - Three messages within the wait get one call (each first run answers `again` with at most 5 s), and `maxWaitSeconds` caps the wait.
  - Two runs, and three started together, give one call.
  - A pause, and a second turn committed while the model runs (cut inside `doGenerate`), leave nothing written.
  - An abort past the budget (TimeoutError) gives the lease back and writes nothing else; the last attempt records `failed` and hands over.
  - Each action applies to the turn's conversation only: `handoff_to_human`, `mark_not_a_fit`, `end_conversation` completed and stop_replying, with the model naming another conversation's id, which stays untouched.
  - A failed guard: `handoff` with `price_not_allowed` plus the catalog notice by `system` in auto mode; no notice in draft mode.
  - Crash points: after the claim (the lease runs out, then one answer); `afterStep(1)` in auto and draft (no second answer; the sweeper deletes the row, marks the turn `failed`, resets `handled_through_seq` and queues `job.inbox.reply` once; the queued job then answers once); `afterStep(2)` (the sweeper sends it, no second answer).
  - `doGenerate` asserts that no transaction of the run is open, through a counting wrapper on the job's own `getTenantDb` object (reads) and a tenant-scoped pre-commit check (writes), plus `currentTenantStorage()` throwing.
  - The context holds no draft and no failed message, and no conversation id reaches the prompt.
- **QINB.53 is proven in the same file.** A fact sent by email ("gate code is 4417") is in the prompt under `platform="Email"` when the same lead asks on the test channel. The reply is written and queued only in the test conversation; the email conversation has no outbound row and no turn.
- **`pnpm test packages/server/test/inbox/outbound.test.ts packages/server/test/inbox/sweep.test.ts packages/server/test/inbox/send packages/server/test/inbox/ingest.test.ts packages/server/test/inbox/kpi.test.ts` passes:** `Test Files 6 passed (6)`, `Tests 64 passed (64)`. I also ran all of `packages/server/test/inbox`: `31 passed`, `527 passed`.
- **KINB9 passes in both forms.**
  - Short form, `pnpm test packages/server/test/inbox/ai/kpi.test.ts` (with `--silent=false` to show the line): `KINB9 p95 6806 ms (20 conversations; missing 0, double 0)`, passed.
  - Full form, `INBOX_KPI=1`: `KINB9 p95 6769 ms (200 conversations; missing 0, double 0)`, passed.
  - Each conversation's first run goes through `runJobsUntilIdle` and answers `again`. The test then moves `replyHooks.now` past the wait and runs the handler again with the same stored event.
- **`pnpm test packages/server/test/isolation/jobs.test.ts` passes** (36 tests), including `tenant job inbox.reply: runs for A while B and C hold marked rows; nothing of B or C is read into what it produces or changed`.
- **`pnpm kpi:k1 --gate` passes** (run in the background): `K1: 0 leaks (1502 cases, 0 failed; tenant tables covered 66 of 66; tenant procedures covered 131 of 131; tenant jobs covered 33 of 33)`, `exit 0`.

## Rules 14 and 15 (reuse, port)

No search was made; the step implements nothing generic.

Main already had `queueOutbound`, `leadTimeline`, `inboxRecords`, the sweeper, job retry-after, `ChannelAdapter` and the send job's channel context; all are reused, none is ported again. Ported and adapted (owner's own code): the source's `claim.ts`, `generate.ts`, `commit.ts`, `job.ts`, `presence.ts` and `reply.db.test.ts`, which are the six new `THIRD_PARTY.md` rows. Not ported: `planTurn` and the Inngest sleep (replaced by `again`), attachments, requested turns, dead letters and alerts.

## Deviations

- **`queueOutbound`'s `within`** has an optional `events?()` beside `check` and `apply`, so the handover event lands in step 1's transaction. `apply` also receives `{ messageId, state }`. Callers that pass nothing see no change.
- **Small exports in `inbox/send/`** (wiring, outside "Owns"): `adapterOf` (its test-transport adapter gains `sendTyping` and `markRead`), a new `channelContextOf` (`runSend` now uses it, same behaviour), and `readChannel` from `prepare.ts`. These let presence reuse the send job's channel context as the brief asks.
- **The sweeper deletes a `draft` without a record only when an AI turn names it.** This keeps the frozen `sweep.test.ts` case "never touches a draft, however old" passing unchanged. The repair sets `handled_through_seq` to `seq - 1` only where it still equals `seq`.
- **Writes use `commitChange(ctx.db)` and `queueOutbound(ctx.db)`, never `ctx.commit`.** The runner marks the event done at the first `ctx.commit`, which would stop a retry after `again` or after a failure.
- **Lease and outcomes:**
  - A turn whose check fails writes no turn row and no message, but gives its lease back in a lease-only change.
  - The reply limit records outcome `handoff`.
  - `end_conversation` completed records `ended` and changes nothing else.
  - The after-hours message follows the channel's mode.
  - An after-hours silent turn is recorded once per `seq`.
  - The last attempt's `failed` turn leaves `handled_through_seq` as it is.
- **`replyHooks.modelBudgetMs`** is an added seam (null means `REPLY_MODEL_BUDGET_MS` = 15 000), so the abort case takes 100 ms instead of 15 s.

All of the above have their own lines in `docs/DECISIONS.md`. The added `ARCHITECTURE.md` line is under "What TINB2 to TINB4 rely on".

## Skipped

- None: no live check needs an account.
- The reviewer's `autobuild/FABLE_OWED.md` line is left to the independent reviewer, as the brief says.

UI_DEFERRED: none. This step has no screen; the procedures and screens come in TINB3S08 and later.
