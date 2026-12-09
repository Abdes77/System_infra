# TOBS02 · Job runs and stray worker errors report through the one reporter, their messages withheld

## Outcome

Today an error in background work never reaches Sentry: a job that fails for good leaves a
`job.failed` line on stderr and a row in `jobs.failures`, and an unhandled rejection or uncaught
exception in a worker leaves a `worker.error` line. After this step the job runner and the
workers' process handlers also hand those errors to the one reporter of
`packages/server/src/middleware/report.ts` (`reportError`), so the owner sees them in Sentry with
the stack frames TOBS01 added. This covers every place jobs run: the client worker
(`apps/worker/src/main.ts`), the staff worker (`apps/admin/server/worker.ts`) and the two cron
drains (client API and admin API), because each of them calls `registerServerJobs()` or
`registerStaffJobs()` before it runs a job.

`@erp/jobs` must not import `@erp/server` (the server depends on the jobs package, not the other
way round), so the reporter is handed in through the existing `configureJobs`, exactly like the
scrubber of failure messages.

**The rule for every background report: the error's own message never leaves.** A job's error may
hold a field value of its tenant, which is why the runner already withholds failure messages
(`withholdJobMessage`, T02A attack 5). A report carries the error's name, a message the runner
writes itself, and the frames of the original stack; nothing else of the error.

1. **`reportableError(error: unknown, message: string): Error`**, exported from `@erp/jobs`
   (put it in `registry.ts` or a new `packages/jobs/src/report.ts`). It returns a new `Error`
   whose `message` is `message`; whose `name` is the original's `name` when that is a string
   matching `/^[A-Za-z_$][\w$.]{0,63}$/`, otherwise `'Error'`; and whose `stack` is rebuilt as the
   line `<name>: <message>` followed by only those lines of the original's `stack` that match
   `/^\s+at /` (none when the original is not an object with a string `stack`). Nothing else of
   the original is copied (no `cause`, no fields). TOBS03 uses it for the cron routes.
2. **`configureJobs({ scrub?, report? })`**: `report` has the type
   `(error: unknown, info: { requestId: string }) => void | Promise<void>` (structurally the
   server's `ErrorReporter`; export the type as `JobErrorReporter`). As with `scrub`, a call
   without `report` clears it. A module-private helper sends a report safely: no reporter, nothing
   happens; a reporter that throws synchronously or returns a rejected promise is caught and
   ignored; the helper returns a promise that never rejects.
3. **Job runs (`runJob` in `packages/jobs/src/run.ts`)**: when a run ends `failed` **and**
   `fetched.lastAttempt` is true, it reports once:
   `reportableError(<the value the run threw, or undefined for bad_data>,
   "job <data.job, or (unknown)> failed (<code>): <message>")` with `requestId` = the queue
   job's id (`fetched.id`). `<code>` and `<message>` are the `{ code, message }` the runner
   already computes (`failureOf`: the message has been through `scrubMessage`, which the product
   sets to "error message withheld"). Earlier attempts are not reported (they are retried);
   neither are `skipped` runs. The report is started after `queue.fail(...)` and **not awaited**
   (a slow Sentry must not hold the job past its expiry); its promise is caught. The run's
   outcome, the `job.failed` line and what reaches the queue stay exactly as they are. The tenant
   id is not put in the report.
4. **Stray errors of a worker (`stopOnSignal` in `packages/jobs/src/worker.ts`)**: besides the
   `worker.error` line `logStray` writes today (unchanged), report
   `reportableError(error, "worker <unhandled|uncaught>: <the scrubbed message logStray writes>")`
   with `requestId` = the worker's id (`worker.id`). For `unhandledRejection` the report is not
   awaited; for `uncaughtException` the process waits for it, at most 5 seconds, then exits 1 as
   today. Make this testable without a real process: for example an exported
   `reportStray(step, error, workerId, waitMs = 5000): Promise<void>` that logs, reports and
   resolves when the report settled or `waitMs` passed, which `stopOnSignal` calls.
5. **Not reported** (write both in `docs/DECISIONS.md` as `- TOBS02: …` lines): the errors of the
   worker's own passes (`logError`: queue, database, heartbeat), because a lost connection repeats
   them every second and the heartbeat and uptime checks already watch a stuck worker; and jobs
   that expired or were killed (they reach queue `dead` without an error object, and
   `jobs.failures` keeps them for staff).
6. **Wiring**: `registerServerJobs()` (`packages/server/src/jobs/index.ts`) calls
   `configureJobs({ scrub: withholdJobMessage, report: reportError })` with `reportError` from
   `../middleware/report.ts`; `registerStaffJobs()` (`packages/server-admin/src/jobs/index.ts`)
   does the same with `reportError` imported from `@erp/server`, so export `reportError` and
   `type ErrorReporter` from `packages/server/src/index.ts`. Update the comments of both
   functions and of `configureJobs` in one sentence each.

**Tests.**

- `packages/jobs/test/report.test.ts` (new), on a scratch queue as in
  `packages/jobs/test/run.test.ts` (lines 180 to 260 show the setup with `retryLimit: 1`, and
  lines 740 to 780 a last attempt): with a recording reporter and a scrubber that withholds,
  (a) a job whose handler (a named function) throws `new TypeError('value of the tenant: Alice
  Example')` is not reported on its first attempt and reported exactly once on its last, with
  `name` `TypeError`, message `job <name> failed (error): <withheld text>`, `requestId` the queue
  job's id, a stack holding the handler's function name, and `Alice` nowhere in name, message or
  stack; (b) a reporter that throws and one that rejects: the run still ends `failed`, the job is
  failed in the queue, and no unhandled rejection occurs; (c) `configureJobs` without `report`:
  nothing reported, the run unchanged; (d) `reportableError` on an Error, a string, an object
  with an odd `name`; (e) `reportStray` writes the `worker.error` line as before, reports with the
  worker id and a withheld message, and resolves after `waitMs` when the reporter never settles.
- `packages/server/test/background/job-report.test.ts` (new): with `SENTRY_DSN` stubbed to
  `https://k@sentry.test/1` and `fetch` stubbed (`vi.stubEnv`, `vi.stubGlobal`), after
  `registerServerJobs()` a test job that throws a value naming the tenant's data, run to its last
  attempt (`runJobsUntilIdle` of `@erp/jobs/testing` retries without delay; see how
  `packages/server-admin/test/jobs.test.ts` uses it), produces exactly one POST to
  `https://sentry.test/api/1/envelope/?sentry_key=k&sentry_version=7` whose event has the error's
  type, the value `job <name> failed (error): error message withheld`, a `stacktrace` with frames,
  and neither the planted value nor the tenant id anywhere in the body. Use `vi.waitFor` for the
  POST (the report is not awaited). Prove `registerStaffJobs()` the same way in
  `packages/server-admin/test/report/jobs-report.test.ts` (new) with a job named `staff.<…>`
  defined in the test (check `staff-jobs` allows `staff.` jobs only in `packages/server-admin`).

## Read

- `packages/jobs/src/registry.ts` lines 55 to 85 (`configureJobs`, `scrubMessage`)
- `packages/jobs/src/run.ts` lines 120 to 140 (`failureOf`) and 300 to 360 (`runJob`)
- `packages/jobs/src/worker.ts` lines 80 to 125 (`logError`, `logStray`) and 360 to 390
  (`stopOnSignal`)
- `packages/jobs/src/index.ts` (exports); `packages/jobs/src/testing.ts` lines 15 to 60
- `packages/jobs/test/run.test.ts` lines 1 to 60, 180 to 260 and 740 to 780
- `packages/server/src/jobs/index.ts`; `packages/server-admin/src/jobs/index.ts`;
  `packages/server/src/index.ts` (where to add the export)
- `packages/server/src/middleware/report.ts` as TOBS01 left it (what the envelope sends)

Rule 14 of `autobuild/RULES.md` does not come into play: this is wiring of the product's own
runner, no general-purpose piece is written.

## Owns

- `packages/jobs/src/registry.ts`, `run.ts`, `worker.ts`, `index.ts`, and a new
  `packages/jobs/src/report.ts` if you make one
- `packages/jobs/test/report.test.ts` (new)
- `packages/server/src/jobs/index.ts`, `packages/server/src/index.ts` (the export only)
- `packages/server-admin/src/jobs/index.ts`
- `packages/server/test/background/job-report.test.ts` (new),
  `packages/server-admin/test/report/jobs-report.test.ts` (new)
- `docs/DECISIONS.md`: lines `- TOBS02: …` at the very end

## Do not change

- `packages/server/src/middleware/report.ts` and
  `packages/server/test/request-path/sentry-envelope.test.ts`: TOBS01's reporter and its
  specification; if the envelope does not do what you need, report `STATUS: BLOCKED` with why.
- `packages/server/src/app.ts`, `packages/server/src/routes/**`, `packages/server-admin/src/app.ts`:
  the APIs and the cron routes are TOBS03.
- `packages/db/**`, `apps/**`, `tools/**`, `e2e/**`, the frozen contract files
  (`docs/contracts/**`, `packages/*/test/contract/**`, `tools/contract-*.json`).
- The existing tests of `packages/jobs/test` keep passing unchanged.

## Interfaces

- Consumes: `reportError` and the frames-only envelope of TOBS01.
- Provides to TOBS03: `reportableError(error, message)` and `type JobErrorReporter` from
  `@erp/jobs`; `reportError` and `type ErrorReporter` from `@erp/server`.

## Done when

Before any test: `pg_ctlcluster 16 main start`.

- `pnpm verify` exits 0
- `pnpm test packages/jobs/test/report.test.ts packages/jobs/test/run.test.ts packages/jobs/test/registry.test.ts packages/jobs/test/drain.test.ts packages/jobs/test/dead.test.ts packages/server/test/background/job-report.test.ts packages/server-admin/test/report`
  passes
- The gate's check of `reportableError` passes:
  `node -e 'console.log(require("./autobuild/plan.json").steps[1].checks[1])' | sh`
- No `@sentry/` dependency in any `package.json`

## Out of scope

- The admin API's default reporter, the cron routes' catches and the test over every process:
  TOBS03.
- Reporting the worker's own pass errors and expired jobs (decided against above); any change to
  what reaches the queue, `jobs.failures` or the log lines.
- The documents: TOBS05.
