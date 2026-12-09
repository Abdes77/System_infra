STATUS: DONE

Done when:
- `pnpm verify`: exit 0 (505 files passed, 20939 tests passed, "verify: ok").
- `pnpm test packages/server/test/background/job-report.test.ts`: passes. One POST to the sentry.test envelope URL, type/value `job <name> failed (error): error message withheld`, the frames include `plantedFailure`, and neither the planted value nor the tenant id is in any body.
- `pnpm test packages/server-admin/test/report/jobs-report.test.ts`: passes. The same for a `staff.jobreport…` job on queue `staff`, queued as the admin role.
- `pnpm test packages/server/test/isolation/queue.test.ts`: passes (7 tests). Both attack-5 cases assert on the recorded Sentry bodies.
- No `@sentry/` dependency in any package.json (grep found none).
- `pnpm kpi:k1 --gate`: "K1: 0 leaks (789 cases, 0 failed)".

What changed:
- `registerServerJobs` and `registerStaffJobs` now call `configureJobs({ scrub: withholdJobMessage, report: reportError })`. `@erp/server` exports `reportError` and `type ErrorReporter`. The comments are updated.
- `queue.test.ts`, job case: `resetReportThrottle()` and a Sentry stand-in (`vi.stubEnv` and `vi.stubGlobal`, undone in `finally`). The body is re-indented inside `try`. After the existing assertions it runs `vi.waitFor` for exactly 1 body, then asserts the email, the field value and the local part are absent.
- `queue.test.ts`, stray case: now `async`. The `exit.mock.calls` expectation is the same expectation inside `await vi.waitFor(...)`, so a missing exit still fails the test after the wait times out. It also asserts that at least one body was sent and that no body holds the planted values.
- No other assertion in the file was touched.

Deviations:
- Review-focus check "drop `scrub` from `registerServerJobs` and see `queue.test.ts` go red": I did it, and the file stays green. `scrubMessage` falls back to a fixed withheld text when no scrubber is configured (`packages/jobs/src/registry.ts`), so the product scrubber and the default give the same output. The scrub is a second guard, not the only one. The check cannot turn red by design. I restored the line. The reporter side was not mutated.
- The new tests use `unique().slice(-12)` for plan keys. The first 12 characters of a uuidv7 are the timestamp, so the two files collided when run in parallel.
- Both new tests have `writeEvent` / `enqueueJob` call sites that differ from `jobs.test.ts`, because a staff job takes no event (`onEvent` refuses `staff.` names). The staff test queues with `enqueueJob` under `setDbRole('admin')`, then resets to `client`.
- `staff-jobs` allows `staff.` jobs in `packages/server-admin`, and the staff test lives there.

Skipped: none. No live check is needed.

UI_DEFERRED: none (no screen).
