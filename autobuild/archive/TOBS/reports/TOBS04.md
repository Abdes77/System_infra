STATUS: DONE

Done when
- `pnpm verify` exits 0: ran it, last lines `Test Files 507 passed | 11 skipped (518)`, `verify: ok`, exit 0.
- `pnpm test packages/server/test/request-path/one-reporter.test.ts`: 9 tests pass (Hono, oRPC, cron route with the planted value and tenant ids in no body, second call sends nothing, six entry-file assertions).
- `pnpm test packages/server-admin/test/report/api-report.test.ts`: 6 tests pass (onError, oRPC procedure 500, 4xx ORPCError not reported, cron drain with `databaseIds: ['no-such-database']`, reporter that throws, reporter that rejects with no unhandled rejection).
- No `@sentry/` dependency in any package.json: `grep -rn "@sentry/" --include=package.json` found nothing.

What changed
- `packages/server-admin/src/app.ts`: default reporter writes the same console line, then returns `reportError(error, info)`; `onError` calls it as `void Promise.resolve(report(...)).catch(() => {})` inside try/catch; the oRPC handler has an interceptor that reports a non-`ORPCError` or status >= 500, not awaited, then rethrows; the cron catch writes `admin cron: drain failed` with `scrubError`, reports `reportableError(...)` through `throttledReport(..., 'admin-cron:drain', ...)` and awaits `settleReports()`.
- `packages/server/src/routes/cron.ts`: `CronRouteOptions.report` (default `reportError`); drain failure reported under key `cron:drain`; sweep failures grouped per call by (job name, code) and one report per pair under key `cron:<name>:<code>`; `settleReports()` before the answer. Both console lines are unchanged.
- `packages/server/src/adapters/index.ts`: `scrubError` also exported (the brief says to import it from `@erp/server/adapters`, but only `scrubSecrets` was exported).
- `docs/DECISIONS.md`: TOBS04 line.
- New tests as named in the brief. The stand-in is a `node:http` server; nothing stubs `fetch`.

Deviations
- `AdminDeps.reportError` is typed `(error: unknown, info: { requestId: string }) => unknown`, not `ErrorReporter`. With `ErrorReporter` the frozen `test/gate/gate.test.ts` (line 208, `reportError: (e) => reported.push(e)`) and `test/staff-roles/gate.test.ts` no longer typecheck. The return value is only looked at as a promise and every failure is swallowed. The default reporter is an `ErrorReporter`.
- The admin cron passes `throttledReport` a small wrapper that turns the reporter's return value into a promise, because of the wider type above.
- The entry test found no bypass; `apps/**` is unchanged.

Skipped: none. Rule 14: nothing searched, this is wiring.

Not done by design: the UI (none built), TOBS06 documents.
