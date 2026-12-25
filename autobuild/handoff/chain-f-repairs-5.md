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
- NOT yet run at the first commit: the two new test files and the neighbouring suites. The
  shared test database was held by another worktree's whole `verify`; the runs were queued behind
  the lock. See "Test runs" below for what ran since.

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
- docs/ARCHITECTURE.md does not yet describe the rule.

## 2. G1, G2, G3 (review G, concurrency): not started

One "failed for good" hook in `runJob`; a daily pass that closes what a job killed outside its
handler leaves behind; docs/RUNBOOK.md:1508 made true.

## 3. G5, G6: not started

## Test runs
