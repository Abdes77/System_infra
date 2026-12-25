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

## Open

- No red run of the new test files on the branch: the red evidence is review G's probes on main.
- A test for `consumeDead` calling the hook (an expired job) is not written; the call is two
  lines beside `failEvent` in `packages/jobs/src/dead.ts`.
- The step handler does not get the runner's real time limit (see DECISIONS: the hook covers it).
- The audit actions `workflow.schedule.fire_failed`, `workflow.schedules.rearm` and
  `formula.recalc.requeue` and their events are new; nothing subscribes to them.
