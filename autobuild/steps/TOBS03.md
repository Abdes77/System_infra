# TOBS03 · The admin API and the cron route report through the one reporter; a test proves every process does

## Outcome

Every process of the product hands its errors to the one reporter of
`packages/server/src/middleware/report.ts`, and a test fails the day one of them stops doing so.
Today the client API does (`createApp` defaults to `reportError`) and, after TOBS02, so do the job
runs and the workers' stray errors. Three places are left:

1. **The admin API** (`createAdminApp` in `packages/server-admin/src/app.ts`) defaults to a
   console line only, so a 500 of the staff API never reaches Sentry. Its default becomes: write
   the same console line as today (unchanged, Vercel's logs keep it), then return
   `reportError(error, info)` (`reportError` from `@erp/server`). Type `AdminDeps.reportError` as
   the server's `ErrorReporter` (it may return a promise). In `app.onError` and in the cron
   route's catch, call the reporter so that neither a synchronous throw nor a rejected promise
   escapes and the call stays synchronous for the existing tests:
   `try { void Promise.resolve(report(error, { requestId })).catch(() => {}); } catch {}`.
2. **The admin cron route's drain failure** (`/api/internal/cron` in the same file) already calls
   `report(error, …)` with the raw error. Background reports never carry an error's own message
   (TOBS02's rule): report `reportableError(error, 'admin cron: drain failed')` instead
   (`reportableError` from `@erp/jobs`).
3. **The client cron route** (`packages/server/src/routes/cron.ts`) only logs its two failures.
   Add `report?: ErrorReporter` to `CronRouteOptions` (default `reportError`; a test seam like
   `drain`). Keep both console lines as they are, and also report, not awaited, its promise
   caught, with `requestId` = the request's id (`c.get('requestId')`):
   - a drain that throws: `reportableError(error, 'cron: drain failed')`;
   - a sweep job that throws for a tenant: `reportableError(error, 'cron job <job.name> failed
     (<code>)')`, where `<code>` is the error's `code` when it is a string matching
     `/^[A-Za-z0-9_.-]{1,64}$/`, otherwise `error`. No tenant id and no text of the error.

The client API itself needs no change; the test below proves it.

**The test over every process**, `packages/server/test/request-path/one-reporter.test.ts` (new).
It starts a local Sentry stand-in (a `node:http` server on `127.0.0.1`, port 0, that records the
body of every POST and answers 200) and sets `SENTRY_DSN` to `http://k@127.0.0.1:<port>/1`
(`vi.stubEnv`); nothing in it stubs `fetch` or passes a `reportError`, so the real reporter posts
over HTTP. Close the server in `afterAll`. Cases:

- **client API**: `testApp()` with an `open` route whose handler calls a named function that
  throws: the answer is 500 and the stand-in receives one envelope at
  `/api/1/envelope/?sentry_key=k&sentry_version=7` whose event has `tags.requestId` equal to the
  answer's `x-request-id`, and frames whose last one names that function;
- **client cron route**: `testApp({ routes: [cronRoute({ cursor: <own>, drain: <throws>,
  jobs: [<a job that throws a TypeError naming a planted value, for this file's tenant only>] })] })`
  called with the secret, in the way `packages/server/test/background/cron.test.ts` does: the
  stand-in receives `cron: drain failed` and `cron job <name> failed (error)`, each with frames,
  and the planted value and the tenant id appear in no body;
- **the process entries**, read as text from the repository root: `apps/client/server/index.ts`
  calls `createApp(` with no `reportError` key; `apps/admin/server/index.ts` calls
  `createAdminApp(` with none; `apps/worker/src/main.ts` calls `registerServerJobs()` before
  `startWorker(`; `apps/admin/server/worker.ts` calls `registerStaffJobs()` before `startWorker(`;
  `packages/server/src/routes/cron.ts` and `packages/server-admin/src/app.ts` call
  `registerServerJobs()` / `registerStaffJobs()` before `drainOnce(`. Each assertion names the file
  in its message, so the day a new entry bypasses the reporter the failure says where.

And `packages/server-admin/test/report/api-report.test.ts` (new), with the same kind of stand-in:

- **admin API**: `createAdminApp({ getStaffSession: () => <owner session>, rolePermissions: () => {
  throw … } })` without `reportError` (the case of `packages/server-admin/test/gate/gate.test.ts`
  "maps an error no handler answered to 500 without its text"): 500, the console line still
  written (`vi.spyOn(console, 'error')`), and one envelope with frames and the answer's request id;
- **admin cron drain**: a drain that throws (for example `cronDrainSeams: { databaseIds:
  ['no-such-database'] }`, which `drainOnce` refuses; check in `packages/jobs/src/drain.ts`
  around line 117, or another seam that makes it throw) with `CRON_SECRET` stubbed and the
  dispatch URL configured: the stand-in receives `admin cron: drain failed` with frames and none
  of the error's own text;
- a reporter passed in that throws, and one that rejects: the answer is still 500 and no
  unhandled rejection occurs.

The existing tests of `packages/server-admin/test/gate`, `packages/server-admin/test/boundary`,
`packages/server-admin/test/cron` and `packages/server/test/background` keep passing unchanged.

This step changes neither tenant isolation, nor sign-in, nor permissions: the admin API's gate,
session and roles are untouched; only what happens to an error no handler answered changes.

## Read

- `packages/server-admin/src/app.ts` lines 55 to 80 (`AdminDeps`), 140 to 195 (default reporter,
  `onError`) and 238 to 268 (the cron route)
- `packages/server/src/routes/cron.ts` lines 1 to 140
- `packages/server/src/app.ts` lines 69 to 72 and 116 to 120 (the client API's reporter)
- `packages/server/test/background/cron.test.ts` lines 1 to 60 (calling the cron route)
- `packages/server-admin/test/gate/gate.test.ts` lines 200 to 220;
  `packages/server-admin/test/cron/cron.test.ts` lines 1 to 80 (the drain's seams)
- `packages/server/src/middleware/report.ts` (TOBS01) and `reportableError` in `packages/jobs/src`
  (TOBS02)
- `apps/client/server/index.ts`, `apps/admin/server/index.ts` (first 12 lines),
  `apps/worker/src/main.ts`, `apps/admin/server/worker.ts`

Rule 14 of `autobuild/RULES.md` does not come into play: this is wiring; the test's stand-in is a
few lines of `node:http`.

## Owns

- `packages/server-admin/src/app.ts` (the default reporter, `onError`, the cron route's catch, the
  type of `AdminDeps.reportError`)
- `packages/server/src/routes/cron.ts` (`CronRouteOptions.report` and the two catches)
- `packages/server/test/request-path/one-reporter.test.ts` (new),
  `packages/server-admin/test/report/api-report.test.ts` (new)
- `docs/DECISIONS.md`: lines `- TOBS03: …` at the very end, only if you decide something

## Do not change

- `packages/server/src/middleware/report.ts`, `packages/server/test/request-path/sentry-envelope.test.ts`
  (TOBS01), `packages/jobs/**`, `packages/server/test/background/job-report.test.ts` and
  `packages/server-admin/test/report/jobs-report.test.ts` (TOBS02): the reporter and the job wiring
  are done and reviewed; if one does not do what you need, report `STATUS: BLOCKED` with why.
- `apps/**` stays as it is unless the test above shows an entry that bypasses the reporter; then
  wire it (the smallest change) and say so in the report.
- `packages/db/**`, `tools/**`, `e2e/**`, the frozen contract files (`docs/contracts/**`,
  `packages/*/test/contract/**`, `tools/contract-*.json`).

## Interfaces

- Consumes: `reportError`, `type ErrorReporter` from `@erp/server` (TOBS02 exported them);
  `reportableError` from `@erp/jobs`.
- Provides: `CronRouteOptions.report`; `AdminDeps.reportError: ErrorReporter` defaulting to the
  console line plus `reportError`.

## Done when

Before any test: `pg_ctlcluster 16 main start`.

- `pnpm verify` exits 0
- `pnpm test packages/server/test/request-path/one-reporter.test.ts packages/server-admin/test/report packages/server/test/background packages/server-admin/test/gate packages/server-admin/test/boundary`
  passes
- `pnpm test packages/server-admin/test/cron` passes
- No `@sentry/` dependency in any `package.json`

## Out of scope

- The envelope (TOBS01) and the job runner and workers (TOBS02).
- Reporting errors that a handler answered (4xx, mapped errors) or the client API's
  `settingsRefusal` line; the browser's own errors.
- The documents: TOBS05.
