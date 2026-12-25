# Chain F repairs 10: hand-off

Branch `claude/chain-f-repairs-10`, from the head of `claude/chain-f-repairs-5` (`d3a0ddfcfd`).
Review G, findings G1, G2, G3, G5, G6 (`autobuild/reviews/chain-f/G-concurrency.md`). G4 is not
in this branch. Decisions: docs/DECISIONS.md, "Chain F repairs 10". Not pushed.

## Built

- The hook: `defineJob({ failed })`, `packages/jobs/src/failed.ts` (`runFailedHook`), called in
  `packages/jobs/src/run.ts` (last attempt failed) and `packages/jobs/src/dead.ts` (expired
  without a runner). Tests: `packages/jobs/test/run.test.ts`, the two tests named "failed: ...".
- G1: `packages/server/src/jobs/workflows-fire.ts` (`fireFailed` queues `workflows.arm`),
  `packages/server/src/workflows/schedules.ts` (`FAILED_ATTEMPTS`, `job_pending`,
  `hasLostSchedule`).
- G2: `packages/server/src/jobs/workflows-step.ts` (`failStepForGood`, `stepFailed`).
- The daily pass of both: `packages/server/src/jobs/workflows-cleanup.ts` (`closeLost`).
  Tests of G1, G2 and the pass: `packages/server/test/workflows/failed-for-good.test.ts`.
- G3: `packages/server/src/jobs/formula-recalc.ts` (the job's `failed`),
  `packages/server/src/jobs/formula-reconcile.ts` (`requeueLostRecalcs`, a daily schedule of
  `formula.reconcile`). Tests: `packages/server/test/background/records-formula-failed.test.ts`.
- G5: `packages/jobs/src/schedules.ts` (due, tenants, claim), `queue.dueSchedules` in
  `packages/db/src/queue.ts`. Test: `packages/jobs/test/schedules-outage.test.ts`.
- G6: `claimSchedules` in `packages/db/src/queue.ts`. Tests:
  `packages/db/test/queue-tables.test.ts` ("a late claim keeps the grid", "dueSchedules names").
- docs/RUNBOOK.md ("Dead letters", the correction) and docs/ARCHITECTURE.md (20.4 and 20.8).

## Checks

See the end of this file's commit log and the coordinator's report: typecheck of `@erp/db`,
`@erp/jobs` and `@erp/server`, lint and the checks without the database were run on the branch;
the test files were run one at a time under the shared lock. The whole `pnpm verify` was not run
here: it runs on GitHub.

## Review R5 of repairs 5 (`autobuild/reviews/chain-f/R5-repairs-5.md`), repaired on this branch

- MUST 1: `experiments.tenant-tick` `records` (`packages/server/src/jobs/accounts.ts`).
- MUST 2: `dropped` in `@erp/jobs` (`registry.ts`, `run.ts`), `endUnsent`
  (`packages/server/src/inbox/send/unsent.ts`); `account_waited` for a sending workflow step
  whose run was paused longer than 24 hours (`packages/server/src/jobs/workflows-step.ts`,
  `workflows/codes.ts`, the catalog).
- MUST 3: commit d3a0ddfcfd (repairs 5); the handlers by name are in docs/DECISIONS.md.
- SHOULD 1 (`packages/jobs/src/schedules.ts`), SHOULD 2 (the list), SHOULD 3 (tests in
  `packages/jobs/test/account.test.ts`, `packages/jobs/test/schedules-outage.test.ts`,
  `packages/server/test/jobs/accounts.test.ts`, `packages/server/test/workflows/steps.test.ts`),
  SHOULD 4 (`tools/checks/job-account.mjs`, three fixtures).
- Not built: an end for waiting, or a place outside the outbox (SHOULD 2, second half); the
  review's notes 2 to 7.

## Second look of R5 (approved, four SHOULD), answered on this branch

- A: `packages/server/src/jobs/workflows-step.ts` (`resumeAfterLongWait`), `ACCOUNT_WAITED_VAR` in
  `packages/server/src/workflows/runs.ts`. B: `packages/server/src/inbox/send/unsent.ts`,
  `countParts` in `prepare.ts`. C: `packages/server/src/jobs/formula-recalc.ts` (`otherRecalcOpen`).
  D: tests only. Decisions: docs/DECISIONS.md, the same section.
- Not built: the review's notes 1 to 7 (a processed event still calls the hook; `dropped` has no
  time limit; `consumeDead` runs its hooks one after the other; 200 lost steps a day).

## Open

- No red run of the new test files on the branch: the red evidence is review G's probes on main.
- The step handler does not get the runner's real time limit (see DECISIONS: the hook covers it).
- The audit actions `workflow.schedule.fire_failed`, `workflow.schedules.rearm` and
  `formula.recalc.requeue` and their events are new; nothing subscribes to them.

## Open, named: TS7E-F5, a paid Checkout whose webhook fails once (not started, by decision)

Ordered at 04:56 UTC on 25 December 2026 with about half an hour of account left. Not begun:
half a repair on the path that takes money and makes workspaces is worse than none, and it needs
a platform migration, which must not go into the shared test database while other chains run
(their lists of client-role functions would change under them). The finding:
`git show origin/claude/final-build-ts7e:autobuild/handoff/TS7E/readings/webhook-finding.md`.

The finding's smallest repair (forget the event id when the handler throws) is not enough for
what was ordered: a repeat that arrives while the first run is still going is answered 200,
`processed: false`, Stripe stops, and if the first run then fails the event is lost again. Plan:

1. Additive platform migration. `platform.billing_events` gets `claimed_at` and `done_at`
   (existing rows: `done_at = received_at`). New functions, security definer, granted to
   `erp_client` and `erp_admin` by name: `billing_event_begin(event_id, lease_seconds)` answers
   `run` (a new row, or a row not done whose claim is older than the lease, claimed anew), `busy`
   (not done, claimed within the lease) or `done`; `billing_event_done(event_id)`;
   `billing_event_release(event_id)` clears the claim. `billing_event_once` stays for a worker of
   the old build and sets `done_at` at once, so a deploy is safe in both directions.
2. `onBillingEvent` (`packages/server/src/billing/events.ts`, about 316 to 334): `done` answers
   false as today; `busy` throws an error the route answers with a non-2xx, so Stripe repeats
   later and never hears 200 for work that is not done; `run` does the work, then
   `billing_event_done`; a throw calls `billing_event_release` (its own failure swallowed) and is
   thrown on. A process that dies leaves a claim that the lease ends (5 minutes; longer than a
   request may take).
3. Twice-safe work, each held by a test: `signup_mark_paid` and `provision` repeated and run
   side by side for one signup give one workspace (also for the two event kinds of one session,
   `checkout.session.completed` and `checkout.session.async_payment_succeeded`, which have
   different ids); `keepSubscription` writes one row per subscription; a repeated or late
   `invoice.payment_failed` does not start the past-due clock again after a later `invoice.paid`
   (compare the event's time with the stored one; to be read first).
4. The lists that name every client-role function: `packages/db/test/client-role.extras.json`,
   `packages/db/test/contract/client-role.allow.json` (frozen: a DECISIONS line with the clause
   and an independent review), `packages/server/test/isolation-inputs/platform-api.ts`,
   `packages/server/test/isolation/client-functions.test.ts`. Decisions S064 and S068 are
   changed with the reason (tenant deletion cancels by subscription row and `billing.checkout`
   accepts a tenant without one, so the missing row now costs money); `docs/ARCHITECTURE.md`
   (the paragraph on once-only events) and the comment at the top of `provision.ts`.
5. Red first, in `packages/server/test/billing/webhooks.test.ts`, block "once-only processing":
   the finding's test (provisioning throws once, the repeat stores the subscription row and the
   seat limit); `signup_mark_paid` throws once and the repeat makes the workspace; a repeat
   beside a running first run is not answered as done, and runs once the first failed; two
   repeats after success change nothing. On a test database of its own (as repair1 does).
6. It changes how a workspace is made and what is charged: an independent review before it lands.

