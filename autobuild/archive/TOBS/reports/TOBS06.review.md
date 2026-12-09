# Review of TOBS06

I checked the step's documents against the code as built: `packages/server/src/middleware/report.ts`, `stack.ts`, `packages/jobs/src/report.ts`, `run.ts`, `worker.ts`, `registry.ts`, `packages/server/src/routes/cron.ts` and `packages/server-admin/src/app.ts`. The RUNBOOK paragraph, the THREAT_MODEL cell, the HUMAN_TODO 9.3 sub-item and the BUILD_REPORT row are accurate and match the brief. All three problems below are in the new `docs/ARCHITECTURE.md` section 22, which this step added. I fixed each one in that section. No line written by another track was touched.

1. **Medium: wrong description of `stopOnSignal`.** The section said that `stopOnSignal` stops claiming, waits up to 2 seconds for pending reports and exits, and that stray errors are "reported the same way". That reads as if a signal waits for reports, but the code works differently:
   - `SIGTERM` and `SIGINT` stop the worker and exit with no report and no wait.
   - An unhandled rejection is logged and reported, and the worker keeps running.
   - Only an uncaught exception stops claiming, reports, waits up to 2 s (`settleReports(2000)`) and exits with code 1. It exits at once when no reporter is set.

   **Fix:** I rewrote the bullet to describe each of these cases.
2. **Low: throttle key list was incomplete.** It left out the drain keys `cron:drain` and `admin-cron:drain`, which are in the code and in the TOBS04 entry of `docs/DECISIONS.md`. **Fix:** I added them.
3. **Low: wrong list of the "six new test files".** The brief asks for them to be listed. The section described them only by role, and that list was wrong: it named a "stack unit test" that does not exist and put both cron routes in the admin test. **Fix:** I replaced it with the six real paths, each with what it proves:
   - `sentry-envelope.test.ts`
   - `packages/jobs/test/report.test.ts`
   - `job-report.test.ts`
   - `jobs-report.test.ts`
   - `api-report.test.ts`
   - `one-reporter.test.ts`

These are document edits, so no test applies. No frozen contract file was changed. No code was written or copied, so nothing needed adding to `THIRD_PARTY.md`.

Commands run after the fixes:
- Plan checks 0 to 6 of step 6: all exit 0.
- `pnpm verify`: exit 0 ("verify: ok").
