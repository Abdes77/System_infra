STATUS: DONE

# TS9AS02: fallback log line, recovery-conflict retry, `pnpm db:reporting status`

## Done when

- `pnpm verify` exits 0 within 1000 s: ran it in the background. It printed `Test Files  943 passed | 17 skipped (960)`, `Tests  33814 passed | 30 skipped (33844)`, `verify: ok in 928.4 s`, exit 0. That is close to the limit, so I then ran `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` as the brief says (`deleted 55, failed 0`).
- `pnpm test packages/db/test/reporting` passes: `Test Files  2 passed (2)`, `Tests  23 passed (23)` (12 TS9AS01 cases plus 11 new TS9AS02 cases in `packages/db/test/reporting-fallback.test.ts`).
- `pnpm db:reporting status` with no reporting variable prints `no reporting copy is configured`, exit=0.
- With the stand-in (`REPORTING_TENANT_DATABASE_URL="<CLIENT_TENANT_DATABASE_URL of .env.test>?application_name=erp_reporting"`, set in the shell only), `pnpm db:reporting status --target test` printed `main configured=yes usable=yes lag=0s asOf=2026-12-18T07:50:08.114Z reason=-` and exited 0. `grep -c 'postgres://'` on the output gave `0`. A bad command line (`pnpm db:reporting stop`) printed `db:reporting: unknown command "stop"; usage: ...` and exited 1.
- `pnpm test tools/db/reporting.test.ts` passes: `Tests  8 passed (8)`.
- `grep -c "\.begin(" packages/db/src/tenant-db.ts` gives `1`. No new file sets `app.tenant_id` (grep for `set_config('app.tenant_id'` over the new and changed files finds nothing).

## What was built

- `packages/db/src/reporting.ts`:
  - `logReportingFallback(databaseId, reason)` writes `reporting.fallback {"databaseId":"<id>","reason":"lag"|"error"}`, in the form of `logTransaction`, at most once per 10 s per database id.
  - `dropReportingState(databaseId)` forgets the kept states of that id.
  - Any call to `setReportingProbeForTests` (null too) now also resets the limiter. Its doc comment says so.
- `packages/db/src/tenant-db.ts`:
  - `routeOf` writes the line when `reportingState` says `lag` or `error`. It writes nothing for `not_configured`, and it takes `mainOnly` for a rerun.
  - `read` of a handle with the `copy` option goes through `readWithFallback`. It wraps the existing `inTenantTransaction` call (still one `.begin(`) and reruns once on the database itself, with `source: 'main'`, in two cases:
    - the first run went to the copy and failed with SQLSTATE 40001 plus "conflict with recovery";
    - the first run went to the copy and failed with a connection-class error: driver socket and connection codes, SQLSTATE class 08, 57P01 to 57P03, or 53300. In this case it also drops the kept state and writes the line with reason `error` through the limiter.
  - Anything else is passed on unchanged, and nothing is rerun twice. Handles without the option keep the old path.
- `tools/db/reporting.mjs` and the `db:reporting` script: same shape as `storage.mjs` (`parseArgs`, `targetFromArgs`, `main(argv, io, env)`). The environment is `{ ...commandEnv(target, env), ...REPORTING_* of env }`, the ids come from `loadReportingUrls`, and the state comes from `reportingState`. No URL is ever printed.

## Tests

- `packages/db/test/reporting-fallback.test.ts`:
  - Fallback for `lag`, `error`, and a real refused connection (a stand-in on a closed port taken at run time): the read uses the same tenant and returns the same outbox rows as a read without the option, and writes one line. A second fallback within 10 s writes none. Another database id gets its own line. `not_configured` writes none. No line holds a URL, the tenant id or SQL.
  - Connection rerun: a TCP relay to the test database is proven usable and then closed. The read returns the database's rows with `source: 'main'`, writes one `error` line, and the next `reportingState` calls the probe again.
  - Connection-class codes thrown on the copy (08006, 08P01, 57P01 to 57P03, 53300, ECONNRESET) each rerun and drop the cached state.
  - Recovery conflict: rerun once with `source: 'main'`. A conflict on the copy followed by a failure on the database itself is passed on after exactly 2 calls.
  - Not rerun: 40001 without the text, other errors, and reads on the database itself.
  - The limiter is reset by `setReportingProbeForTests`.
- `tools/db/reporting.test.ts`: argument parsing, exit 1 cases, the line format, id order, and runs with no variable, with the stand-in (usable, lag 0s) and with a closed port (usable=no, reason=error).

## Deviations

- `scrubbed` was not moved to a shared module. No path of this step produces error text that could hold a URL, so nothing needs scrubbing (DECISIONS line).
- A recovery-conflict rerun writes no `reporting.fallback` line and keeps the cached state. The brief names the line only for lag, error and a lost connection (DECISIONS line).
- "Another database id gets its own line" is proven on the limiter function directly. The default test run has only database `main`, and registering a second database id in the shared platform database would leak into other suites (DECISIONS line).
- The tool test runs `status` against the vitest process environment rather than `--target test`. The stand-in URL comes from that environment, so both name the same database. The `--target test` run was checked by hand (see above).

## Skipped

None. No live account is needed.

## Use existing code (rule 14)

No search was made: this step is platform-specific (tenant read path, reporting state, operator command), not a generic standard. Reused from main:
- `tools/db/storage.mjs` command shape, `commandEnv`, `targetFromArgs`, `loadReportingUrls`, `reportingState`, and the `logTransaction` line form.
- Test helpers `reportingStandInEnv`, `setReportingProbeForTests` and `endReportingPools`.

The DECISIONS line "reuse existing ... instead of port" was added.

## UI deferred

None. This step has no screen.

## Review

The independent review (section 12, read path into tenant data) and the Fable second look are still owed, as the brief says.
