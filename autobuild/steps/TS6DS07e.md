# TS6DS07e · Jobs that meet the window

Group 2.

## Outcome

Background work of a tenant that is being moved waits, uses no attempt, and runs once after the switch (Q30.56).
Today a job the database refuses uses up an attempt: ten of them can run out in a long window, and the event
then counts as failed for good (TS6A-F3). Decided here, in `packages/jobs/src/run.ts`:

- **Refused is `again`, not `failed`.** A job whose handler, event read or commit ends in `TenantMovingError`, or
  in `TenantMovedError` or `TenantNotHostedError` that outlived the retry of `@erp/db`, is queued again after
  30 s without using an attempt, in the same branch as `TenantBusyError` (lines 391 to 396; no test of
  `TenantBusyError` exists in `packages/jobs/test` yet, so this step adds the first cases for both). The error is
  also found when a handler wrapped it (`cause`, as `hostingRefusal` of `packages/server/src/middleware/hosting.ts`
  looks). `SETTLE_JOB` has no `JobDef`: it goes back to the queue it was fetched from, with its refs.
- **A refused job does not repeat its outside calls.** A handler may call another system and only then meet the
  refusal at its commit; repeated every 30 s it would call ten times. After a refusal the process remembers the
  tenant for 60 s. While it is remembered, `decide` asks before the handler starts whether the tenant can be
  written: a change through `commitChange` that ends itself in `validate` with a private error, so `hosting.enter`
  has decided and nothing is written. Refused: `again`, the handler not called. No other tenant pays for this
  question.
- **One queue owns an event.** In `runJob`, a job with a `ref` whose `queue.databaseId` is not the database the
  tenant's runtime names now ends `skipped`: the pointer written on the target owns the event, and the queue's
  exclusive key works inside one database only, so its outside calls could otherwise happen twice. A job without
  a `ref` goes on, on the tenant's new database.
- The final-failure path (`failEvent`, the reporter) is not reached by a refusal, and no `job.failed` line is
  written; one `job.waits` line with job, tenant and database id, at most one a minute per tenant.

## Read

- `packages/jobs/src/run.ts` from `decide` on; `packages/jobs/src/{dead,drain,dispatch}.ts` (who else runs a job)
- `packages/jobs/test/run.test.ts` (its kit), `packages/jobs/test/fixtures/`, `packages/db/test/multi.ts`
- `packages/server/src/ai/conversations.ts` lines 133 to 188 (the pattern of a change that ends itself)
- `docs/design/part-30.md` 2.21 step 5; `packages/db/src/contract.ts` (the three errors)

## Owns

- `packages/jobs/src/run.ts`; `packages/jobs/test/moving.test.ts`

## Interfaces

- The case "an event that waits on both queues" is used again by TS6DS08b as a whole move.

## Done when

- `pnpm test packages/jobs` passes, with `moving.test.ts` (hosting states set by the test on its own tenants, a
  second database from target `multi`); no case over 5 s:
  - `read_only`: a job that commits is `again`, its attempt count is unchanged after twelve refusals, and it runs
    once the state is `active`; the same for `incoming` and `moved` without a new route, for a wrapped error, for
    the settling job, and for `TenantBusyError`
  - a handler that calls out before its commit: one call at the first refusal, none while the tenant is
    remembered, one when it can write again; a job that only reads runs in the window
  - after the switch, an event with a pointer on both queues runs once, on the target; a job without a `ref` on
    the old queue runs; the drain pass does the same
  - another tenant's jobs in the same process are not delayed and not asked
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- Rebuilding the queue (TS6DS07b calls it); which databases a worker serves (TS6C); requests (TS6DS10c).

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- Run tests only as `pnpm test <path>` from the repository root: vitest started inside a package folder leaves
  files behind that break lint.
- After your last change, one full `pnpm verify` to its end (1,450 to 2,000 s), in the background with a timeout
  of 3,600 s (3600000 ms), and wait for it. It contains typecheck, lint, check and all tests: after it passed,
  run none of them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and
  below it `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there.
  If tests fail that this change cannot touch, run it once more and put both runs and the tests under
  `Findings:`; red twice is `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test (owner, 9 December 2026).
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
