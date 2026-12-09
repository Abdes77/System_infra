STATUS: DONE

Done when:
- `pnpm verify` exits 0: ran it after the last edit; output ended `Test Files 503 passed | 11 skipped (514)`, `verify: ok`, exit 0 (this includes the unchanged jobs suites and `packages/server/test/isolation/queue.test.ts`).
- `pnpm test packages/jobs/test/report.test.ts`: `Tests 15 passed (15)` (cases a to g, plus a bad-data last-attempt case, a stray-error case, and a stop that throws).
- Gate check `node -e 'console.log(require("./autobuild/plan.json").steps[1].checks[2])' | sh`: exit 0.
- No `@sentry/` in any `package.json`: `grep -rn '@sentry/' --include=package.json .` (node_modules excluded) printed nothing.

What was built:
- `packages/jobs/src/report.ts` (new): `JobErrorReporter`, `reportableError`, `throttledReport` (10 min per key, sync throw and rejection swallowed, pending set), `settleReports(maxMs)` (bounded by 5000, never rejects), and `clearReportThrottle` behind `resetReportThrottle()` in `testing.ts`. The error's `name` is an own non-enumerable property, so the report has no enumerable fields.
- `registry.ts`: `configureJobs({ scrub?, report? })` (a call without `report` clears it); `configuredReporter()` getter, module-internal (not exported from index).
- `run.ts`: `Decision.failed.error?` set only in the `decide(...).catch(...)`; after `queue.fail`, on `lastAttempt`, `throttledReport(..., 'job:<job>:<code>', reportableError(d.error, 'job <job|(unknown)> failed (<code>): <message>'), { requestId: fetched.id })`, not awaited, wrapped in try/catch. `d.error` reaches neither the queue, a log line nor `failureOf`.
- `worker.ts`: `logStray` returns its `{ code, message }`; `reportStray(step, error, workerId)` logs the same `worker.error` line, then reports `worker <step>: <scrubbed message>` (key `worker:<step>:<code|none>`) and awaits `settleReports(2000)`. `stopOnSignal`: unhandledRejection calls it without waiting; uncaughtException calls `worker.stop()` first (inside try/catch), then exits 1 at once without a reporter, or after `reportStray` (at most 2 s) with one.
- `index.ts` exports `JobErrorReporter`, `reportableError`, `settleReports`, `throttledReport`, `reportStray`.
- `docs/DECISIONS.md`: three `- TOBS02:` lines (pass errors not reported, expired jobs not reported, 10-minute throttle).

Existing frozen files unchanged; no product code sets a reporter.

Deviations:
- `worker.stop()` is called on an uncaught exception also when no reporter is configured (the brief's wording allows both; it is harmless since the exit follows at once and the fake worker in `queue.test.ts` still sees the synchronous exit).
- A refused queue datum (`bad_data`, no error object) is also reported on its last attempt (with no frames), since the brief reports every final `failed` run on the last attempt; the DECISIONS line says so.
- `resetReportThrottle` empties the throttle only (as the brief says); pending reports are not cleared.

Skipped: none (no live check needed; no secrets).
Search for existing code (rule 14): not applicable, product-specific runner code.
