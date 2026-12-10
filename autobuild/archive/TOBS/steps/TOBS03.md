# TOBS03 · Wiring: registerServerJobs and registerStaffJobs hand over the one reporter, proved end to end with planted tenant values

## Outcome

Every place jobs run (the client worker `apps/worker/src/main.ts`, the staff worker
`apps/admin/server/worker.ts`, and the cron drains of both APIs) calls `registerServerJobs()` or
`registerStaffJobs()` before it runs a job. After this step both set the one reporter of
`packages/server/src/middleware/report.ts` with TOBS02's `configureJobs({ report })`. Final job
failures and stray worker errors then reach Sentry with frames and without the error's text.

1. `registerServerJobs()` (`packages/server/src/jobs/index.ts`):
   `configureJobs({ scrub: withholdJobMessage, report: reportError })`, with `reportError` from
   `../middleware/report.ts`.
2. Export `reportError` and `type ErrorReporter` from `packages/server/src/index.ts`.
3. `registerStaffJobs()` (`packages/server-admin/src/jobs/index.ts`): the same, with `reportError`
   from `@erp/server`.

Update the comment of each function in one sentence.

**The T02A isolation cases now cover the reporter.** In
`packages/server/test/isolation/queue.test.ts` the two "T02A attack 5" cases (lines 355 to 460)
are tenant-isolation proofs counted by K1. Change them only as follows, and say why in the report:

- **The job case (line 355).** With `SENTRY_DSN` stubbed to `https://k@sentry.test/1` and `fetch`
  stubbed to record its bodies (`vi.stubEnv`, `vi.stubGlobal`, undone in `finally`), after the
  existing assertions wait (`vi.waitFor`) for the one envelope of the final failure. Then assert
  that no recorded body contains the email address, the field value or the local part of the
  address.
- **The stray case (line 400).** The listener of `uncaughtException` now ends the process only
  after the report has been sent (at most 2 s, TOBS02), so the test becomes `async`. The
  synchronous `expect(exit.mock.calls).toEqual(...)` becomes the same expectation inside
  `await vi.waitFor(...)`. With the same stubs, add the assertion that no recorded body contains
  the planted values.

Nothing else in that file changes: no assertion removed or loosened. Call `resetReportThrottle()`
(from `@erp/jobs/testing`) where a case expects a report that an earlier case's key would throttle.

**New tests.** In both, `SENTRY_DSN` is stubbed and `fetch` records the bodies. The report is not
awaited, so use `vi.waitFor` for the expected count, and run the "absent" assertions after that
wait.

- `packages/server/test/background/job-report.test.ts`: after `registerServerJobs()`, run a test
  job to its last attempt. Its handler is a named function that throws a value naming a planted
  tenant value. Use `runJobsUntilIdle` of `@erp/jobs/testing`, which retries without delay; see
  `packages/server-admin/test/jobs.test.ts` lines 194 to 205 and 400 to 420. Assert:
  - exactly one POST to `https://sentry.test/api/1/envelope/?sentry_key=k&sentry_version=7`;
  - its event has the error's type and the value `job <name> failed (error): error message withheld`;
  - its frames include the handler's name;
  - neither the planted value nor the tenant id is in any body.
- `packages/server-admin/test/report/jobs-report.test.ts`: the same after `registerStaffJobs()`,
  with a job named `staff.<…>` defined in the test. Check `staff-jobs` allows those only in
  `packages/server-admin`; see `packages/server-admin/test/cron/cron.test.ts` lines 80 to 90.

## Read

- `packages/server/src/jobs/index.ts`; `packages/server-admin/src/jobs/index.ts`;
  `packages/server/src/index.ts` (where to export)
- `packages/jobs/src/report.ts` and `configureJobs` as TOBS02 left them
- `packages/server/test/isolation/queue.test.ts` lines 200 to 230 and 355 to 460
- `packages/server-admin/test/jobs.test.ts` lines 1 to 40, 194 to 205, 400 to 420;
  `packages/server-admin/test/cron/cron.test.ts` lines 80 to 90

Rule 14 does not come into play: this is wiring.

## Owns

- `packages/server/src/jobs/index.ts`, `packages/server/src/index.ts` (the export only),
  `packages/server-admin/src/jobs/index.ts`
- `packages/server/test/background/job-report.test.ts`,
  `packages/server-admin/test/report/jobs-report.test.ts` (new)
- `packages/server/test/isolation/queue.test.ts`: only the changes listed above
- `docs/DECISIONS.md`: `- TOBS03:` lines at the end, only if you decide something

## Do not change

- `packages/jobs/**` (TOBS02), `packages/server/src/middleware/report.ts` and its test (TOBS01). If
  one does not do what you need, report `STATUS: BLOCKED` and say why.
- `packages/server/src/app.ts`, `packages/server/src/routes/**`, `packages/server-admin/src/app.ts`
  (TOBS04); `packages/db/**`, `apps/**`, `tools/**`, `e2e/**`, the frozen contract files.

## Interfaces

- Consumes: `configureJobs({ report })` and `resetReportThrottle` (TOBS02); `reportError` (TOBS01).
- Provides to TOBS04: `reportError` and `ErrorReporter` exported from `@erp/server`; the reporter
  set in every process that runs jobs.

## Done when

Before any test: `pg_ctlcluster 16 main start`. Run `pnpm verify` and your two new test files and
`queue.test.ts`; the gate runs the wider suites.

- `pnpm verify` exits 0
- `pnpm test packages/server/test/background/job-report.test.ts` passes
- `pnpm test packages/server-admin/test/report/jobs-report.test.ts` passes
- `pnpm test packages/server/test/isolation/queue.test.ts` passes, and both attack-5 cases assert
  on the recorded Sentry bodies (check 4 of this step)
- No `@sentry/` dependency in any `package.json`

## Review focus (the independent review of `docs/REQUIREMENTS.md` section 12)

The opus reviewer did not see this work. It reviews the step as a tenant-isolation change, because
the K1 cases of T02A attack 5 change.

- Confirm the two cases were only extended, and that the waiting does not hide a missing exit.
- Plant a tenant value in a failing job and confirm it reaches no stand-in Sentry body.
- Temporarily make `registerServerJobs` drop `scrub` and confirm `queue.test.ts` goes red. Then
  undo it.
- Run `pnpm kpi:k1 --gate`.

## Out of scope

- The admin API, the cron routes and the test over every process entry (TOBS04); the documents (TOBS06).
