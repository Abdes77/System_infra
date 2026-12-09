# TOBS04 · The admin API and both cron routes report through the one reporter; a test proves every process does

## Outcome

After this step every process of the product hands its errors to the one reporter of
`packages/server/src/middleware/report.ts`, and a test fails the day one of them stops doing so.
The client API already does, in `app.onError` and in the oRPC interceptor of
`packages/server/src/middleware/rpc.ts` lines 89 to 110. The job runs and the workers do since
TOBS02 and TOBS03. Four places are left.

1. **The admin API's `onError`** (`createAdminApp`, `packages/server-admin/src/app.ts` lines 140
   to 195) only writes a console line.
   - Its default reporter becomes: the same console line as today (unchanged; F-12's test counts
     it), then `return reportError(error, info)`, with `reportError` from `@erp/server`.
   - Type `AdminDeps.reportError` as `ErrorReporter`.
   - Call it so that neither a synchronous throw nor a rejection escapes:
     `try { void Promise.resolve(report(error, { requestId })).catch(() => {}); } catch {}`.
2. **The admin oRPC handler** (`new RPCHandler(deps.router ?? procedures)`, line 274) answers 500
   for an error of a staff procedure itself, so `onError` never sees it.
   - Give it the same interceptor as the client's `rpcStage`: report when the error is not an
     `ORPCError` or its status is >= 500, not awaited, failures swallowed, then rethrow.
   - Write the one-line predicate locally (staff code may import `@erp/server`, but `reportable`
     is not exported and `rpc.ts` is not this step's).
3. **The admin cron route** (`/api/internal/cron`, lines 238 to 268) reports the raw error of a
   failed drain.
   - Instead, write a console line `admin cron: drain failed` with `scrubError(error)` from
     `@erp/server/adapters`.
   - Report only `reportableError(error, 'admin cron: drain failed')` through
     `throttledReport(report, 'admin-cron:drain', …, { requestId })`.
   - `await settleReports()` before answering.
4. **The client cron route** (`packages/server/src/routes/cron.ts`) only logs its failures.
   - Add `report?: ErrorReporter` to `CronRouteOptions` (default `reportError`; a seam like
     `drain`). Keep both console lines as they are.
   - Drain failure: `throttledReport(report, 'cron:drain', reportableError(error, 'cron: drain
     failed'), { requestId })`.
   - Sweep job failures: count them per `(job.name, code)` during the call. `code` is the error's
     `code` when it is a string matching `/^[A-Za-z0-9_.-]{1,64}$/`, else `error`; keep the first
     error of each pair. After the sweep, send one report per pair:
     `reportableError(<first error>, 'cron job <name> failed (<code>) for <n> tenants')`, key
     `cron:<name>:<code>`. Three failing tenants give one report, not three.
   - No tenant id and no text of an error in any report.
   - `await settleReports()` before answering.

Use `reportableError`, `throttledReport` and `settleReports` from `@erp/jobs`. Together with
TOBS02 this means:
- the background paths send at most one report per job or route and code per 10 minutes per
  process;
- API 500s are not throttled.

**The test over every process**, `packages/server/test/request-path/one-reporter.test.ts` (new).

Set-up:
- A local Sentry stand-in: a `node:http` server on `127.0.0.1`, port 0. It records the body of
  every POST and answers 200; close it in `afterAll`.
- `SENTRY_DSN` = `http://k@127.0.0.1:<port>/1` (`vi.stubEnv`; `.env.test` has it empty).
- Nothing stubs `fetch` or passes a reporter.
- Reports are not awaited, so poll the stand-in with `vi.waitFor` until the expected count, and run
  every "absent" assertion after that wait.
- `resetReportThrottle()` before each case.

Cases:

- **Client API, Hono:** an `open` route whose handler calls a named function that throws. The
  answer is 500, and one envelope arrives at `/api/1/envelope/?sentry_key=k&sentry_version=7`:
  - its `tags.requestId` equals the answer's `x-request-id`;
  - its last frame names that function.
- **Client API, oRPC:** a procedure handler that throws. Do it as
  `packages/server/test/request-path/errors.test.ts` lines 40 to 100 do, with `impl` and
  `procedures`. The answer is 500 and one envelope with frames arrives.
- **Client cron route:**
  - Set-up: `testApp({ routes: [cronRoute({ cursor: <own>, drain: <throws>, jobs: [<a job that
    throws a TypeError naming a planted value, for this file's three tenants only>] })] })`,
    called with the secret the way `packages/server/test/background/cron.test.ts` does.
  - Exactly one `cron: drain failed` envelope arrives.
  - Exactly one `cron job <name> failed (error) for 3 tenants` envelope arrives, with frames.
  - The planted value and the tenant ids are in no body.
  - A second call within the window sends no new envelope.
- **The process entries,** read as text from the repository root. Each assertion names its file:
  - `apps/client/server/index.ts` calls `createApp(` with no `reportError` key;
  - `apps/admin/server/index.ts` calls `createAdminApp(` with none;
  - `apps/worker/src/main.ts` calls `registerServerJobs()` and then `startWorker(` and
    `stopOnSignal(`;
  - `apps/admin/server/worker.ts` does the same with `registerStaffJobs()`;
  - `packages/server/src/routes/cron.ts` calls `registerServerJobs()` before `drainOnce(`;
  - `packages/server-admin/src/app.ts` calls `registerStaffJobs()` before `drainOnce(`.

**`packages/server-admin/test/report/api-report.test.ts`** (new), with the same kind of stand-in:

- **Admin API, `onError`:** the case of `packages/server-admin/test/gate/gate.test.ts` "maps an
  error no handler answered to 500 without its text", without `reportError`.
  - The answer is 500.
  - The console line is still written once (`vi.spyOn(console, 'error')`).
  - One envelope arrives, with frames and the answer's request id.
- **Admin API, oRPC:** `createAdminApp({ getStaffSession: <owner>, router: <a router whose
  staff.me handler calls a named function that throws> })`.
  - The answer is 500.
  - One envelope arrives whose last frame names that function.
- **Admin cron drain:** a drain that throws, with `CRON_SECRET` stubbed and the dispatch URL
  configured.
  - To make it throw, use `cronDrainSeams: { databaseIds: ['no-such-database'] }`; check that
    `drainOnce` refuses it (`packages/jobs/src/drain.ts` around line 117), or use another seam.
  - One `admin cron: drain failed` envelope arrives, with frames and none of the error's text.
  - The console line holds the scrubbed error.
- **Failing reporters:** a reporter that throws and one that rejects. The answer is still 500 and
  no unhandled rejection occurs.

This step changes neither sign-in, nor the gate, nor roles. Only what happens to an error that no
handler answered changes.

## Read

- `packages/server-admin/src/app.ts` lines 50 to 80, 140 to 195, 238 to 300
- `packages/server/src/middleware/rpc.ts` lines 40 to 50 and 89 to 110
- `packages/server/src/routes/cron.ts` lines 1 to 140
- `packages/server/test/request-path/errors.test.ts` lines 1 to 100
- `packages/server/test/background/cron.test.ts` lines 1 to 60
- `packages/server-admin/test/gate/gate.test.ts` lines 200 to 220
- `packages/server-admin/test/cron/cron.test.ts` lines 1 to 90
- `packages/server-admin/test/security/F-12-reporter.test.ts`
- `packages/jobs/src/report.ts` (TOBS02)
- the four entry files named above (their first 40 lines)

Rule 14 does not come into play: this is wiring, and the stand-in is a few lines of `node:http`.

## Owns

- `packages/server-admin/src/app.ts`: the default reporter, `onError`, the oRPC interceptor and
  the cron catch
- `packages/server/src/routes/cron.ts`: `report`, the two catches and the settle
- `packages/server/test/request-path/one-reporter.test.ts` (new)
- `packages/server-admin/test/report/api-report.test.ts` (new)
- `docs/DECISIONS.md`: a `- TOBS04:` line at the end for the per-call grouping of sweep failures

## Do not change

- These tests must pass unchanged:
  - `packages/server-admin/test/gate`, `boundary`, `cron` and `security`;
  - `packages/server/test/background/cron*.test.ts`;
  - `packages/server/test/request-path/errors.test.ts`;
  - `packages/server/test/isolation/**`.
- `packages/jobs/**`, `packages/server/src/middleware/report.ts` and its test, and the wiring of
  TOBS03 (`packages/server/src/jobs/index.ts`, `packages/server-admin/src/jobs/index.ts`,
  `packages/server/src/index.ts` and their tests). If one does not do what you need, report
  `STATUS: BLOCKED` and say why.
- `apps/**` stays as it is unless the entry test shows a bypass. Then make the smallest wiring
  change and say so in the report.
- Also: `packages/db/**`, `tools/**`, `e2e/**` and the frozen contract files.

## Interfaces

- Consumes:
  - `reportError` and `ErrorReporter` from `@erp/server`;
  - `reportableError`, `throttledReport` and `settleReports` from `@erp/jobs`;
  - `resetReportThrottle` from `@erp/jobs/testing`.
- Provides:
  - `CronRouteOptions.report`;
  - `AdminDeps.reportError: ErrorReporter`, defaulting to the console line plus `reportError`.

## Done when

Before any test, run `pg_ctlcluster 16 main start`. Then run `pnpm verify` and your two new test
files; the gate runs the wider suites.

- `pnpm verify` exits 0
- `pnpm test packages/server/test/request-path/one-reporter.test.ts` passes
- `pnpm test packages/server-admin/test/report/api-report.test.ts` passes
- No `@sentry/` dependency in any `package.json`

## Review focus (the independent review of `docs/REQUIREMENTS.md` section 12)

The opus reviewer did not see this work. A sweep job runs for every tenant, and its error may
quote that tenant's data. The reviewer:
- plants a tenant value in a failing sweep job and a failing drain and confirms it reaches no
  stand-in body;
- confirms that the grouping sends one report per job and code per call and per 10 minutes;
- confirms that the admin interceptor reports no 4xx `ORPCError` and changes no answer.

## Out of scope

- Reporting errors that a handler answered (4xx), the client API's `settingsRefusal` line, and the
  browser's own errors.
- The documents (TOBS06).
