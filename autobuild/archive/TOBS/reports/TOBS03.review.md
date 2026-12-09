# TOBS03 review

Reviewed as a tenant-isolation change (the two K1 cases of T02A attack 5 changed), by a reviewer who did not see the work.

## Problems found

1. **Minor, weak test: the tenant-id assertion in both new tests proved nothing.** `job-report.test.ts` and `jobs-report.test.ts` assert that the tenant id is in no Sentry body. But the planted error held `ctx.event?.id` (or the planted value), never the tenant id, so that assertion could not fail. Changed: the handler now throws `tenant ${ctx.tenantId} holds ${planted}`. A tenant id that leaks into the report now turns the test red.
2. **Minor, a "Done when" detail was not asserted: "exactly one POST".** The fetch stand-in recorded the URL and body but not the method. Changed: the stand-in records `init.method`, and both tests assert `'POST'`.

No problems in the production change. `registerServerJobs` and `registerStaffJobs` call `configureJobs({ scrub: withholdJobMessage, report: reportError })`, and `@erp/server` exports `reportError` and `type ErrorReporter`, as the brief and the TOBS04 interface ask.

## Checked

- **queue.test.ts, attack-5 cases.** I compared both cases with the base commit. They were only extended, and no assertion was removed or loosened. In the job case the old body is re-indented inside `try`/`finally`. The stray case is now `async`, and its exit expectation is the same `toEqual(errors.map(() => [1]))` inside `vi.waitFor`. When no exit comes, `waitFor` times out after 1 s and the test fails, so the wait does not hide a missing exit. Both cases undo the stubs in `finally`.
- **Review-focus mutation: drop `scrub` from `registerServerJobs`.** The builder is right that `queue.test.ts` stays green. `scrubMessage` falls back to `'error message withheld'`, which is exactly `JOB_MESSAGE_WITHHELD`. So this check cannot go red by design; the jobs package is a second guard.
- **Mutations I ran instead (each undone afterwards):**
  - Drop `report: reportError`: both attack-5 cases and `job-report.test.ts` go red.
  - Make `reportableError` (packages/jobs) keep the original message: all four reporter tests go red, both attack-5 cases and both new tests.
  - Make `reportError` append the received error's stack and cause: still green. This is correct: the reporter only ever receives the fresh error that `reportableError` builds, with frames only.
- **Planted tenant values.** A planted value and the tenant id in a failing job's error reach no stand-in Sentry body. The new tests prove it for both the server path and the staff path.
- **`pnpm kpi:k1 --gate`:** K1: 0 leaks (789 cases, 0 failed; tenant jobs covered 5 of 5).
- **Commands:**
  - `pnpm test packages/server/test/background/job-report.test.ts packages/server-admin/test/report/jobs-report.test.ts packages/server/test/isolation/queue.test.ts`: 9 tests passed.
  - `pnpm verify`: exit 0, "verify: ok".
- **Other checks:**
  - No `@sentry/` dependency in any package.json.
  - No frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**`).
  - No file was copied, so `THIRD_PARTY.md` needs no row.
  - No scope leaked into `apps/**`, `app.ts` or `packages/jobs/**`.
