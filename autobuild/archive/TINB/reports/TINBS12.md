STATUS: DONE

# TINBS12 · Sweeper, route reconcile, new-message notification

## Done when

- `pnpm verify` exits 0. It was run in the background and ended with: `Test Files 683 passed | 15 skipped (698)`, `Tests 25728 passed | 24 skipped`, `verify: ok`, exit 0.
  - The first full run failed only in `packages/records/test/index-plan-statements.test.ts`, which this step does not touch. It also failed when run alone.
  - Cause: the local `erp_test` database had built up data from earlier runs, and with those statistics the planner chose a different index. This is the same environment issue that `autobuild/reports/TINBS10.md` describes.
  - Fix: I dropped `erp_test` and recreated it with `pnpm db:setup` and `pnpm db:migrate --target test`. The file then passed alone (18 of 18), and the second full `pnpm verify` passed.
- `pnpm test packages/server/test/inbox/sweep.test.ts packages/server/test/inbox/reconcile.test.ts packages/server/test/inbox/notify.test.ts` gives `Test Files 3 passed (3)`, `Tests 20 passed (20)`.
  - **sweep.test.ts (9 cases):**
    - The schedule runs every 300 s on queue `automation` with feature `inbox.core`.
    - A `staged` row older than 5 minutes gets a new `inbox.message.staged`. A row of 4 minutes is untouched, byte for byte.
    - A half-done ingest (cut off after step 3) is finished after the sweep with the same counts (one lead, one conversation, one message): nothing is created twice.
    - A `queued` row older than 5 minutes with its record gets a new `job.inbox.send` and is then sent. A younger one is left alone.
    - A `queued` row without its record is deleted, with the event `inbox.message.released`.
    - A `draft` row is untouched at 400 days old, with or without its record: same row, no events, no transport attempt.
    - A `sending` row is left at 14 minutes and queued again at 15 minutes. The resend's transport keys are exactly `inbox.send:<id>:0..2`, each delivered once: part 1 was retried with the same key and dropped, and part 0 was never sent again (4 attempts in total).
    - With 201 stale rows the first run handles 200 and answers `again`; the second handles the last one.
    - Tenant B's stale rows are unchanged, and no event of A names them.
  - **reconcile.test.ts (7 cases):**
    - The schedule runs daily (86,400 s) on `automation` with `inbox.core`.
    - An orphan route is released, a missing route is claimed again, and a matching route is kept. The event holds channel ids and counts only, and a second run writes nothing.
    - A young orphan route is kept.
    - A route whose channel was replaced by another channel of the same account is moved to the new channel.
    - Paused and disabled channels get no claim.
    - When another tenant holds the account (`ROUTE_TAKEN`), the channel goes to `error` with `inbox_route_taken`, and the administrator gets one `inbox.channel.error` (not repeated on the next run). The route stays B's. Once B releases it, A claims it and the channel is `active` again.
    - B's routes and channel states are unchanged by A's run.
  - **notify.test.ts (4 cases):**
    - The kind needs feature `inbox.core`, its defaults are inbox on, email `digest` and push on, and its four texts exist.
    - The conversation's assignee is notified once for two messages in one hour, and again in the next hour. The notification holds the conversation as its record, `{conversationId, messageId}` as its subject, and the key `inbox.message.received:<conversation>:<UTC hour>`.
    - When the conversation has no assignee, the lead's assignee is notified.
    - Nobody is notified when the assignee has no role that can read the conversation, or is not a member. The messages are still stored.
- `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/notifications` passes.
  - `isolation/jobs.test.ts`: 23 of 23, including `tenant job inbox.sweep: …` and `tenant job inbox.routes.reconcile: …`.
  - `pnpm test packages/server/test/notifications packages/server/test/inbox`: 29 files, 405 tests passed.
- `pnpm kpi:k1 --gate` (run in the background) gives `K1: 0 leaks (1232 cases, 0 failed; tenant tables covered 47 of 47; tenant procedures covered 106 of 106; tenant jobs covered 20 of 20)`, exit 0. The five inbox jobs are among the 20: `inbox.ingest`, `inbox.email.poll`, `inbox.send`, `inbox.sweep`, `inbox.routes.reconcile`.

## What was built

- `packages/server/src/inbox/sweep.ts` (`sweepInbox`, schedule `inbox.sweep`):
  - Up to three reads, of 200 rows each, by `updated_at`. Drafts are never read.
  - The record check goes through the inbox's system store (`getMany`), with no transaction open.
  - All writes happen in the run's one `ctx.commit`, and each update or delete checks the state and age again. Every row the sweep acts on gets `updated_at = now()`.
  - Events: one per acted row, plus `inbox.swept` with counts.
- `packages/server/src/inbox/routes.ts` (`reconcileRoutes`, schedule `inbox.routes.reconcile`):
  - Reads first: `platformApi().inbox_routes_of(tenantId)`, then the tenant's channel rows.
  - Releases go through `inbox_route_release(tenantId, …)`, and claims through `inbox_route_claim(tenantId, …, channelId)`. Both only ever act for the run's tenant.
  - Channel states and `inbox.channel.error` are written in the run's one `ctx.commit`.
  - The audit row and the event hold channel ids and counts only, never account ids.
- `packages/server/src/inbox/jobs.ts` registers both schedules.
- `packages/server/src/inbox/ingest.ts`:
  - After step 4, with no transaction open, it reads who should be notified: the conversation's `assignee`, else the lead's. It then checks `recipientAccess` and that the member's own store answers the conversation (`getMany`).
  - Step 5's existing `ctx.commit` calls `notify` after its writes, so the write order is unchanged.
  - New `IngestOptions.now` (a clock for tests) and an exported `receivedDedupeKey`.
- Kind `inbox.message.received` is in `notifications/kinds.ts`, with its four texts in `notifications/locales/en.json`.
- `packages/server/test/isolation-jobs/inbox.ts` has entries for both schedules. Reconcile's `produced` entry is A's routes.
- `THIRD_PARTY.md`: rows for `sweep.ts` and `sweep.test.ts`. Three decision lines are in `docs/DECISIONS.md`.

## Deviations

- **Reconcile is new code** (rule 15). The source keeps routes in its channel table, so it has nothing to reconcile.
- **Additions to reconcile** beyond the brief, each recorded in DECISIONS:
  - It releases an orphan route only once the route is older than 15 minutes, because `inbox.channels.create` claims the route before it writes the channel row.
  - It claims only for channels that are `active` or `error`.
  - A channel in error with `inbox_route_taken` whose claim later succeeds is set back to `active`.
- **The sweeper sets a stale `sending` row back to `queued`** as well as sending a new event, and it touches `updated_at` on every row it acts on.
- **The dedupe hour is the hour of the ingest run (UTC), not the message's own time.** A backlog of old mail therefore gives one notification per conversation.
- **Earlier steps' tests:** none needed a change. No existing test asserts a count that the new notification affects, because their conversations have no assignee.
- **Something to check later, not changed here:** the email poll (TINBS08, not owned by this step) sets an `error` channel back to `active` after a good poll. An email channel set to `inbox_route_taken` by reconcile is therefore made `active` again by the next poll, and the poll does not check the route.

## Skipped

- No live checks are needed for this step, so there is no `docs/HUMAN_TODO.md` entry.

## Use of existing code (rules 14 and 15)

- Ported from the owner's repository (commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`, local copy at `/home/user/abdes77/customer-support`):
  - `packages/pipeline/src/sweeper.ts` became `inbox/sweep.ts`.
  - `stuck.db.test.ts` became the model of `sweep.test.ts`.
- No generic, standard component was involved, so no npm search was done.

## UI deferred

- None. No screen belongs to this step.
