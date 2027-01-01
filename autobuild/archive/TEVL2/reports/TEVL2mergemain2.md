STATUS: DONE

# TEVL2: merge of main 25691b4a5 (ours 410d9bded, base b069e2035)

Ours holds TINB4 up to S08d (ffabbcf00). 17 files were in conflict; 36 files were changed on both sides and all of them were read. TINB4 can take the resolution below as it is.

## Conflicted code files

| File | Ours | Main | Kept, and why |
|---|---|---|---|
| `server/src/inbox/leads.ts` | `deliveryStates` answers `{ delivery, senderProven }`; the proof only of a stored incoming message | `messageFacts` answers the same; the proof only of an incoming message, and only for a caller who sees message texts (`hidesText`) | One function, main's name `messageFacts` (not exported, nobody else used it), ours' type `MessageState`. SQL is ours (`direction = 'in' and state <> 'staged'`), which contains main's rule; `messageItems` is main's. So null for: staged, outbound, no email, a mailbox not believed (the last two are stored as null by `stage.ts`), or hidden text. The stricter union |
| `api-contract/src/contract/inbox.ts` | the lead procedures; `senderProven` nullable | `replyOptions`; `senderProven` nullable and optional | Both sets. Optional as in main: it is no access rule, the server always answers it, and a client can meet an older server. Comments joined |
| `server/src/inbox/ai/drafts.ts` | import `isUnansweredText`; `mayUpdate(caller, typeId, id)` | import `replyModeOf`; `aiStateIn` became the exported `aiReplyIn` | Both imports. `aiReplyIn` replaces `aiStateIn` at its one call (release) |
| `server/src/inbox/ai/reply/commit.ts`, `handoff.ts`, `job.ts`, `generate.ts` | TINB4S06b/S06d/S08b: `inbox.unanswered` instead of the once-a-day `inbox.handoff` | only words: the limit is the day's or the month's | Ours' code. Main changed no behaviour in these hunks, so `aiLimitDedupeKey` and `limitNoticed` stay removed. Main's meaning is in ours' comments |
| `server/src/notifications/kinds.ts`, `server/src/procedures/inbox.ts` | comments | comments | Ours' text with "day or month"; both comment blocks |
| `api-contract/test/contract.test.ts` | key `inbox.ai.leads` | keys `advertising.text`, `finance.tax` | All three in the test's name; the list itself merged cleanly |
| `db/test/tenant-tables.test.ts` | 3 tables | 3 tables | Counted in the code: base 64 keep and 56 restore, each side 65 and 58, merged 66 and 60 (64 keep without the feed's two) |
| `server/test/isolation/inbox.test.ts` | two TINB4S08d cases | the TUI17 attacks | All cases of both, in two `describe` blocks |

Documents: both sides' lines in `THIRD_PARTY.md`, `FINDINGS.md`, `DECISIONS.md`, `KPI_LOG.md`, `OPEN_QUESTIONS.md` (compared line by line, none lost). The count of open questions goes from fifty-two to fifty-four, as ours' C36-1 and main's C41-1 were not in it. `docs/acceptance/suites.json`, `autobuild/kpi.json` and `tools/accept/suites.json` (floors 199 and 30, the larger) are main's; `plan.json` and `state.json` are ours. Lockfile: main's, then `pnpm install` (3 lines more).

## Semantic conflicts outside the markers

1. **The month's AI quota meets TINB4's fixed notice.** Main's new case in `inbox/ai/takeover.test.ts` expected that nothing is sent and that members hear through `inbox.handoff`. By TINB4S06d a turn past the limit sends the fixed safety notice and tells members through `inbox.unanswered`. The month now behaves as the day does. The case still asserts: model not asked, no usage written, no second run, members told, answered once the plan is raised. **Changed expectation:** exactly one notice by the `system` goes out instead of nothing, and the kind is `inbox.unanswered`.
2. **The member's text was false for the month.** "Today's AI limit ... is used up" became "The AI limit of the day or the month ..." (`notifications/locales/en.json`).
3. **`leads/job.ts`.** `InboxAiLimitError` can now mean the month. The row then says `ai_tokens_month`, not `ai_limit`. Since the repairs below the job asks no question of its own, so `inbox/leads/job.test.ts` proves this in its case of the month.
4. **Main's `procedures/inbox-sender.test.ts` used ours' helper.** `emailMessage` now gives a proven sender by default, so two cases sent a proven mail. They now say "no proof" themselves; the expectations are unchanged.
5. **`inbox.sweep` got `mayWait` from main while ours gave the sweep more work** (stale merges, lead writes). Read: all of it repairs what a crash left, which may come late by main's rule. `mayWait` stays.
6. `docs/ARCHITECTURE.md`: `deliveryStates` renamed, the hidden-text rule added, "daily limit" widened in three of ours' lines.

## What the TINB4 session said, checked

1. Right. 2. Right. 3. Not so at this head: only main exports `mayCreateAny` (`outbound.ts`); ours did not touch that file, so `queueOutbound` keeps its check. If a later TINB4 step exports it too, keep one. 4. Main changed neither the import profiles nor `lead.json`; ours stand as they are.

Merged by git, read, and right: feature keys, restore manifest, `client-role.extras.json`, `tenant-rows.ts`, billing-stage matrix, isolation inputs and world, `model.ts` (main's `refuseAiCall`, ours' `toolChoice`, `maxSteps`, `maxOutputTokens`), `claim.ts`. The frozen manifest is main's, as ours changed no frozen file: `contract:record` was not needed. `decideTurn` and `ReplyContext` did not change in main, so `inbox-eval` needed no edit.

## Test database

`db:setup` follows `PGPORT`, but `db:migrate --target` and the test setup do not: `localDbEnv` (`packages/db/src/env.ts`) has `localhost:5432` fixed. So the cluster `merge` (made on port 5433) ran in a network and mount namespace of its own, where `localhost:5432` and the socket folder are this cluster's. Nothing was shared with the other checkout and no env file was changed. The cluster is dropped.

## Commands

| Command | Exit | Result |
|---|---|---|
| `pnpm typecheck`, `pnpm lint`, `pnpm check` (final tree) | 0, 0, 0 | 53 type tasks |
| `vitest run packages/permissions packages/api-contract packages/db packages/ai-evals tools/seed packages/intake` | 0 | 349 files, 28,820 passed |
| `vitest run packages/server/test/inbox packages/server/test/inbox-eval packages/server/test/procedures` | 0 | 168 files, 2,885 passed |
| `vitest run packages/server/test/isolation` | 0 | 77 files, 4,029 passed |
| beyond the order: `server/test/ai/model-callers`, `background/schedules-may-wait`, `billing-stage`, `notifications`, `schedule`, `runtime/test/inbox`, `blocks/test/inboxConversation`, `packages/config` | 0 | 133 files, 2,993 passed |

Before the repairs of points 1 and 4 three tests failed (one in `takeover.test.ts`, two in `inbox-sender.test.ts`). An earlier start of the tests was stopped after seven minutes because a full verify was running in the other checkout; it had begun about a minute before my run, so the two overlapped for that time.

Not run: `pnpm verify`, `pnpm kpi:k1`, browser suites (not asked for).

Deviations: expectations of one test of main changed (point 1). Skipped: none.

## Findings

In `autobuild/FINDINGS.md`: TEVL2-merge2-2 (tests fixed to port 5432), TEVL2-merge2-3 (the decision for the month, confirmed by the review), TEVL2-merge2-4 (notices over a stop of weeks), TEVL2-merge2-5 (`unconfirmed`, for TINB4). TEVL2-merge2-1 (the quota asked twice) was called harmless here; that was wrong, and it is repaired below.

## Repairs after the review

The review passed the merge with five SHOULD. Each was checked in the code first; all five were right.

- **S1, repaired.** `inbox/leads/job.ts` asks no quota question of its own any more; the turn asks once (`refuseAiCall`). With limits enforced it refuses before a request of the day is counted, usage is written or the model is called, and the job's catch records `limit` with `ai_tokens_month`, as before. One difference: the turn reads the limits from the runtime cache, up to 30 s old, no longer from the run's fresh row. `inbox/leads/job.test.ts`: `over.ai.tokens_month`, read from `platform.usage_daily`, grows by exactly 1 an assessment (with the old question put back: "expected 2 to be 1"); a refused turn writes no usage. My own case "the runtime row of the run is behind" is gone: with one reader of the limits, the main case of the month goes the same way with the same assertions.
- **S2, repaired.** `docs/RUNBOOK.md`, "Inbox AI: the daily limit": what the customer and the staff get now, with the hourly caps, and what to do in a long stop.
- **S3, done.** `autobuild/FINDINGS.md`: TEVL2-merge2-2 to -5 added. KR6-F2 is marked as answered **in part**: members hear of each conversation and the text names the limit, but still no notice says until when, which KR6-F2 also asks for. The open point about a stop of weeks is TEVL2-merge2-4.
- **S4, recorded for TINB4, no code changed.** The gap is real, but it needs a contract change: `unconfirmed` is a list of keys, so the only answer that fits is an empty one, which tells the caller that every fact is confirmed. That is false and takes the warning from somebody who sees the values (TEVL2-merge2-5).
- **S5, repaired.** Counted: fifty-four; C41-1 is named.

Tests, in a cluster of my own as before, on the code as handed over:

| Command | Exit | Result |
|---|---|---|
| `vitest run packages/server-admin` (tenant restore included) | 0 | 164 files, 2,279 passed; 3 files with 8 cases skipped by their own conditions (live keys, split databases) |
| `vitest run packages/server/test/{inbox,inbox-eval,procedures,limits}` | 0 | 180 files, 2,997 passed |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | 0, 0, 0 | |

Nothing was red but my new assertion's first draft (it read the query's answer wrongly). The first run of `packages/server-admin` was stopped because a verify began in the other checkout, and was run again from the start. Not run: `pnpm verify`, `pnpm kpi:k1`, browser suites; `packages/server/test/isolation` was not repeated after S1.
