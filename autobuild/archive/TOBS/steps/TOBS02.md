# TOBS02 · The jobs package reports: reportableError, a throttled reporter, final job failures and stray worker errors

## Outcome

Today an error in background work never reaches Sentry: a job that fails for good leaves a
`job.failed` line and a `jobs.failures` row; an unhandled rejection or uncaught exception in a
worker leaves a `worker.error` line. After this step `@erp/jobs` can hand those errors to a
reporter, set through the existing `configureJobs` like the scrubber (`@erp/jobs` must not import
`@erp/server`). TOBS03 then sets it to the server's `reportError`; in this step no product code
configures a reporter yet, so nothing the product does changes.

**The rule for every background report: the error's own message never leaves.** A job's error may
hold a field value of its tenant; that is why failure messages are withheld (`withholdJobMessage`,
T02A attack 5, the isolation fix T02AS17). A report carries the error's name, a message the code
writes, and the frame lines of the original stack, nothing else.

Build, in `packages/jobs/src/report.ts` (new) unless noted, all exported from `@erp/jobs`:

1. `type JobErrorReporter = (error: unknown, info: { requestId: string }) => void | Promise<void>`.
2. `reportableError(error: unknown, message: string): Error`: a new `Error` with `message`; `name`
   = the original's when it is a string matching `/^[A-Za-z_$][\w$.]{0,63}$/`, else `'Error'`;
   `stack` = the line `<name>: <message>` followed by the frame lines of the original's `stack`
   **after its header is removed** (the same rule as TOBS01: cut `` `${name}: ${message}` `` when
   the stack starts with it, else drop every line up to the message's last line), keeping only
   lines matching `/^\s+at /`. No frames when the original has no string `stack`. Nothing else is
   copied (no `cause`, no fields).
3. `throttledReport(report: JobErrorReporter | undefined, key: string, error: Error, info): void`:
   does nothing without a reporter, or when a report with the same `key` was started less than
   10 minutes ago in this process (so an outage that fails every job does not exhaust the owner's
   Sentry quota); otherwise calls `report` so that neither a synchronous throw nor a rejection
   escapes, and keeps the resulting promise in a set of pending reports until it settles.
4. `settleReports(maxMs = 5000): Promise<void>`: resolves when every pending report has settled or
   after `min(maxMs, 5000)` ms, whichever is first; never rejects. The cron routes (TOBS04) await
   it before answering, so a serverless function does not freeze a report half sent.
5. A test seam in `packages/jobs/src/testing.ts`: `resetReportThrottle()` (empties the throttle).
6. `configureJobs({ scrub?, report? })` in `registry.ts`: as with `scrub`, a call without `report`
   clears it; export a getter for the runner (module-internal is fine).
7. **Job runs** (`run.ts`): the `failed` variant of `Decision` gets `error?: unknown`, set only in
   `decide(...).catch(...)` (around lines 310 to 322) to the thrown value; it lives in memory only
   and is never passed to `queue.fail`, `failureOf`'s output or a log line. When a run ends
   `failed` **and** `fetched.lastAttempt` is true, after `queue.fail(...)`, call
   `throttledReport(<configured reporter>, 'job:<job>:<code>', reportableError(d.error,
   'job <data.job, or (unknown)> failed (<code>): <message>'), { requestId: fetched.id })` with
   the `{ code, message }` the runner already computes (the message has been through
   `scrubMessage`). Not awaited: a slow Sentry must not hold the job past its expiry. Earlier
   attempts and `skipped` runs are not reported. The outcome, the `job.failed` line and what
   reaches the queue stay exactly as they are. No tenant id in the report.
8. **Stray errors** (`worker.ts`): an exported
   `reportStray(step: 'unhandled' | 'uncaught', error: unknown, workerId: string): Promise<void>`
   writes the `worker.error` line exactly as `logStray` does today, then reports
   `reportableError(error, 'worker <step>: <the scrubbed message of that line>')` with
   `requestId` = `workerId` through `throttledReport` (key `worker:<step>:<code or none>`), and
   resolves when `settleReports(2000)` does. `stopOnSignal(worker)`: on `unhandledRejection` call
   it without waiting; on `uncaughtException` first stop claiming (`void worker.stop().catch(() =>
   {})`, before anything is awaited), then, **when a reporter is configured**, wait for
   `reportStray` (at most 2 s) and exit 1; **without a reporter** exit 1 at once, as today (the
   T02A isolation case in `packages/server/test/isolation/queue.test.ts` calls the listener and
   expects the exit synchronously; TOBS03 adapts it when the reporter is wired).
9. **Not reported** (write both as `- TOBS02:` lines at the end of `docs/DECISIONS.md`): the
   worker's own pass errors (`logError`: queue, database, heartbeat), which repeat every second in
   an outage while the heartbeat and uptime checks already watch a stuck worker; and jobs that
   expired, which reach `dead` without an error object (`jobs.failures` keeps them). Add a third
   line for the 10-minute throttle.

**Tests**, new `packages/jobs/test/report.test.ts`, on a scratch queue as in
`packages/jobs/test/run.test.ts` (setup lines 180 to 260, a last attempt at 740 to 780), with a
recording reporter, a withholding scrubber and `resetReportThrottle()` before each case:
(a) a job whose named handler throws `new TypeError('value of the tenant: Alice\n    at Alice
(x.ts:1:2)')` is not reported on its first attempt and exactly once on its last: name `TypeError`,
message `job <name> failed (error): <withheld>`, `requestId` the queue job's id, the handler's name
in the stack, `Alice` nowhere; (b) two jobs of one name failing for good within the window: one
report; another name: its own; (c) a throwing and a rejecting reporter: the run still ends
`failed`, the job is failed in the queue, no unhandled rejection; (d) no reporter: nothing
reported, the run unchanged; (e) `reportableError` on an Error, a string, an odd `name`, a
multi-line message; (f) `settleReports` resolves after its bound when a report never settles;
(g) `stopOnSignal` → `reportStray`: spy on `process.on` (or read the added listeners, as
`queue.test.ts` lines 400 to 435 do), stub `process.exit`, with a fake worker whose `stop` records
the call and a reporter that never settles: on an uncaught exception `stop` is called before the
report is awaited and the exit follows within about 2 s; without a reporter the exit is immediate.

## Read

- `packages/jobs/src/registry.ts` lines 55 to 85; `packages/jobs/src/run.ts` lines 70 to 85,
  120 to 140 and 300 to 360; `packages/jobs/src/worker.ts` lines 80 to 125 and 355 to 390
- `packages/jobs/src/index.ts`; `packages/jobs/src/testing.ts` lines 1 to 30
- `packages/jobs/test/run.test.ts` lines 1 to 60, 180 to 260, 740 to 780
- `packages/server/test/isolation/queue.test.ts` lines 400 to 455 (the stray-error isolation case)

Rule 14 does not come into play: this is the product's own runner; nothing general-purpose is written.

## Owns

- `packages/jobs/src/report.ts` (new), `registry.ts`, `run.ts`, `worker.ts`, `index.ts`, `testing.ts`
- `packages/jobs/test/report.test.ts` (new); `docs/DECISIONS.md` (`- TOBS02:` lines at the end)

## Do not change

- Every existing file of `packages/jobs/test/` and `packages/jobs/test/fixtures/`: they must pass
  unchanged (the gate runs `run`, `registry`, `drain`, `dead` and `worker`).
- `packages/server/**` (including `queue.test.ts`, which must pass unchanged in this step),
  `packages/server-admin/**`, `packages/db/**`, `apps/**`, `tools/**`, `e2e/**`, the frozen contract files.

## Interfaces

- Consumes: TOBS01's frames-only envelope (through the reporter TOBS03 sets).
- Provides to TOBS03 and TOBS04: `configureJobs({ report })`, `JobErrorReporter`,
  `reportableError`, `throttledReport`, `settleReports`, `reportStray`, and `resetReportThrottle`
  from `@erp/jobs/testing`.

## Done when

Before any test: `pg_ctlcluster 16 main start`. Run `pnpm verify` and your new test file; the gate
runs the existing jobs suites and the isolation case.

- `pnpm verify` exits 0
- `pnpm test packages/jobs/test/report.test.ts` passes (cases a to g)
- The gate's check passes: `node -e 'console.log(require("./autobuild/plan.json").steps[1].checks[2])' | sh`
- No `@sentry/` dependency in any `package.json`

## Review focus (the independent review of `docs/REQUIREMENTS.md` section 12)

The opus reviewer did not see this work and reviews it as a tenant-isolation change (job messages
are withheld for isolation). Plant a tenant value in a failing job's message, `code`, `cause` and a
multi-line message with an `at` line, and confirm it reaches no reporter argument. Try a
`configureJobs` call that drops `scrub` and confirm `packages/server/test/isolation/queue.test.ts`
still goes red on the leak. Confirm `d.error` reaches neither the queue nor a log line.

## Out of scope

- Setting the reporter in the product (TOBS03); the APIs and cron routes (TOBS04); the documents (TOBS06).
