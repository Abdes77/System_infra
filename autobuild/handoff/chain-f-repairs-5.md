# Chain F repairs 5: where the work stands

Branch `claude/chain-f-repairs-5` (from main `fccd63fb6`), worktree `/home/user/repair5`. Not
pushed. A stranger reviews it afterwards.

## 1. Jobs for an account that does not pay (review I, I1 to I3): built

- The rule: `packages/jobs/src/account.ts`, asked in `packages/jobs/src/run.ts` (`decide`) and
  `packages/jobs/src/schedules.ts` (`tenantsOf`, `wouldRun`). The list of the server's jobs:
  `packages/server/src/jobs/accounts.ts`. The check: `tools/checks/job-account.mjs` with
  `tools/checks/job-account-listed.json`. Decisions: docs/DECISIONS.md, "Chain F repairs 5".
- Tests: `packages/jobs/test/account.test.ts` (the rule, `waits`, `drops`, `records`, schedules)
  and `packages/server/test/jobs/accounts.test.ts` (the list is complete; the digest, the instant
  e-mail and the AI answer per stage, through the real schedule, dispatcher and runner). The
  second is the review's probe with its results turned round: on main every case sent the mail
  and made the model call (`autobuild/reviews/chain-f/I-unpaid-accounts.md`, section 2).
- Green at the first commit: typecheck of `@erp/jobs` and `@erp/server`, `biome check .` (no
  error), `node tools/checks/run.mjs --no-database --no-build` (all checks, `frozen` and
  `selftest` included).
- Run since, one file at a time under the shared lock, all passed: `packages/jobs/test`
  `account` (8), `run` (21), `schedules` (7, 1 skipped), `registry` (26); `packages/server/test`
  `jobs/accounts` (4), `billing/advance-notices` (7), `limits/import-job` (17), `webhooks/fanout`
  (13), `workflows/steps` (15, before the trap's test), `workflows/ai-step` (21),
  `workflows/approvals` (11), `isolation/jobs` (72), `notifications/digest` (12),
  `notifications/deliver` (16), `jobs/registry` (6), `portal/ways-in` (37), `isolation/limits`
  (11). The whole verify runs on GitHub.

What the other chains asked (orders 666, 668, 669, 672) and what became of it:

- A job that `records` reads the plan's features, so a trial offer's `features_off` cannot stop
  it (second commit, with its test); the type says what such a job may do (only lower, pause, pay
  back, delete or record), for `advertising.watch`, `advertising.sweep`, `advertising.accounts`,
  `advertising.deposits` and `voice.recordings.sweep`, which name it at their own `defineJob`. A
  job that must run with its own key off names the feature `core`.
- Inbox, as TINB4 asked: `inbox.ingest`, `inbox.email.poll`, `inbox.sweep`, the media fetch and
  the route reconcile `records`; `inbox.reply` and `inbox.send` are `drops`: recorded done, no
  failure, no retry, so the sweep's new events end quietly. `inbox.leads.merge` (`records`) and
  `inbox.leads.assess` (`drops`) are not in main: TINB4 names them at their `defineJob`.
- The trap (something final because a feature reads as absent in a read-only account):
  - `packages/server-admin/src/experiments/walk.ts:104-105` (the staff step `closing`) reads
    `tenant_runtime`, the features the plan gives. The rule changes nothing there: a restricted
    account keeps `experiments.core` and its tests. Read, not run; no test added.
  - `packages/server/src/jobs/workflows-step.ts`: FOUND, older than this repair. The step job
    reads the state with the billing policy applied and failed the run for good with
    `feature_off` before it asked the stage, so a policy with `readonly_features` ended every
    run with a due step in a restricted account. Third commit: such a step now waits. Red run:
    `expected [ 'done' ] to deeply equal [ 'again' ]`. The green run of
    `workflows/steps.test.ts` was queued behind the lock when the session was about to end:
    RUN IT FIRST (`pnpm exec vitest run packages/server/test/workflows/steps.test.ts`).
  - Not yet looked at for the same trap: `workflows-escalate.ts:149` and
    `workflows-trigger.ts:87` (both return without writing: an escalation or a trigger is lost,
    nothing is ended), `webhooks-deliver.ts:117-120`, `knowledge/extract.ts`, the inbox channel
    code, `connectors/oauth`.
- Platform entries of the cron list that belong to no tenant, and staff jobs, are outside the
  rule; said in `account.ts`.
- Paying is never stopped: the payment page is a request; `billing.notice`,
  `sso.domains.recheck` and the `on.<topic>` handlers `records`; sign-in codes are sent by the
  request itself. No job sends an invoice or a receipt on main.

Open on part 1:

- Each listed name should move into its own `defineJob` call (`account: '...'`), the list
  `SERVER_JOB_ACCOUNTS` and `job-account-listed.json` then go. Not done: 59 calls in 45 files,
  two of them files TINB4 changes.
- A test that registers one job alone (`registerXJob()` without `registerServerJobs()`) and runs
  it through `runJob` for a read-only tenant gets the default `waits` unless
  `nameJobAccounts(SERVER_JOB_ACCOUNTS)` ran before in the same process (the names survive
  `resetJobs`). If such a suite fails on GitHub, call `registerServerJobs()` there or name the
  account at the job's `defineJob`.
- `inbox.send` drops its event for an account that is not open; a message that was `queued` in
  the seconds before the stage changed stays `queued`, and `inbox.sweep` (which `records`) gives
  it a new send event each pass, which is dropped again. Nothing piles up, but the row should end
  `failed`: for TINB4, which owns `inbox/send/job.ts`.
- The request path per stage (public booking page, chat widget, portal, API keys) was not
  audited: who may still cause a job from outside in a shut account.

## 1b. The trap in four more places (25 December 2026, second order)

- `packages/server/test/workflows/steps.test.ts` after the step repair: 16 passed (the green run
  of the trap test).
- `workflows.escalate` (`packages/server/src/jobs/workflows-escalate.ts`): real, repaired, the
  stage is asked before the feature. Red run: `expected undefined to deeply equal
  { again: { afterSeconds: 3600 } }` (`packages/server/test/workflows/approvals.test.ts`, the
  describe "workflows.escalate in a read-only tenant whose billing policy took the feature").
- `workflows-trigger.ts`, `webhooks-deliver.ts`, `knowledge/extract.ts`: read, not the trap;
  the reasons are in docs/DECISIONS.md.
- The list of names stays; the reason is in docs/DECISIONS.md.
- G1, G2, G3, G5, G6 are built on the branch `claude/chain-f-repairs-10`, from this branch's
  head; see `autobuild/handoff/chain-f-repairs-10.md` there.

## 2. G1, G2, G3 (review G, `autobuild/reviews/chain-f/G-concurrency.md`): on `claude/chain-f-repairs-10`

Plan, as ordered (one "failed for good" hook in `runJob`, a daily pass, the runbook made true):

- `defineJob` takes `failed?(ctx)`: `runJob` calls it beside `failEvent`
  (`packages/jobs/src/run.ts`, the block `if (d.kind === 'failed')` with `fetched.lastAttempt`),
  in the job's tenant, with the event, time-boxed, what it throws swallowed (the consumer of
  `dead` still records the failure). Red tests in `packages/jobs/test/run.test.ts`: a job that
  fails before its handler on the last attempt (a `tenant_runtime` that throws) gets the hook.
- `workflows.fire`: the hook arms the schedule anew; and `job_pending` in
  `packages/server/src/workflows/schedules.ts:108-110` gets `and o.attempts < 10`, as
  `import-schedules/arm.ts` (`FAILED_ATTEMPTS`) does (G1).
- `workflows.step`: the hook fails the step and the run with `retries_exhausted` (G2); the
  handler gets its real time limit (drain mode: what is left of 12 s) and stops 5 s before it.
- `formula.recalc`: the hook sets the field `failed` (G3); `formulas.retry` then takes it.
- The daily pass, for a job killed with the tenant database away: `workflows.cleanup` fails open
  step runs whose outbox row has `attempts >= 10` and arms lost workflow schedules;
  `formula.reconcile` queues a `filling` field again whose job is gone or failed for good.
- `docs/RUNBOOK.md:1508` ("A `workflows.step` job never ends there") is then true.

## 3. G5, G6: on `claude/chain-f-repairs-10`

- G5: `runSchedules` claims before it reads the tenants (`packages/jobs/src/schedules.ts`);
  reading every tenant on each 10 s poll is too dear, so first ask whether anything is due
  without claiming, then read the tenants, then claim.
- G6: `claimSchedules` (`packages/db/src/queue.ts`, `next_run_at = t.at + interval`) keeps the
  grid: the due time plus as many whole intervals as are needed to pass now.

## Commits

The trailer names the model that wrote the commits, as the session's rule for attribution says,
not the one the coordinator's order named.
