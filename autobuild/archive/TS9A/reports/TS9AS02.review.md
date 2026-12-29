# TS9AS02 review

No changes needed.

## What was checked

- **Fallback line** (`logReportingFallback`, `packages/db/src/reporting.ts`): it uses the same form as `logTransaction` (the event, a space, one JSON object). It holds only the lower-cased database id and the reason, so no URL, SQL or tenant id. It is limited to one line per 10 s per id. `routeOf` writes it only for `lag` and `error`, never for `not_configured`, and only for a `client` handle with the `copy` option. `setReportingProbeForTests` resets the limiter on every call, `null` included, and its doc comment says so.
- **Rerun** (`readWithFallback`, `packages/db/src/tenant-db.ts`):
  - It wraps the existing `inTenantTransaction`. There is still exactly one `.begin(`, and the rerun uses the same prologue and limits.
  - It reruns only when the first attempt was routed to the copy (`attempt.route` is set after `routeOf`, so a failure in routing is never rerun).
  - It reruns at most once, with `mainOnly`. The rerun does not ask for the copy's state again and writes no second line.
  - `40001` reruns only when the message contains "conflict with recovery". The connection class is socket codes, driver codes, class `08`, `57P01` to `57P03` and `53300`; for these the kept state is dropped (`dropReportingState`, same `id\nurl` key as `reportingRoute`) and an `error` line goes through the limiter.
  - A `TransactionTimeoutError` (code `TRANSACTION_TIMEOUT`) and every other error are passed on unchanged.
  - Handles without the option keep the old path.
  - If a connection is lost mid-transaction, a first `fn` that is still running only gets driver refusals, and its later settle is ignored (state `done`), so it raises no unhandled rejection.
- **Duplicates (rule 15):**
  - `isTransient` of `migrate.ts` has a different meaning (it retries any 40001, 57014 and 55P03), so it is not a duplicate of `rerunCause`.
  - The command reuses `commandEnv`, `targetFromArgs`, `loadReportingUrls`, `reportingState` and the shape of `storage.mjs`. It has no lag SQL of its own.
  - Not moving `scrubbed` is justified: `reportingState` never rejects and the command never prints a URL (the error output has the same shape as `db:storage`). This is recorded in DECISIONS.
- **Tests:**
  - They cover every case the brief lists: lag, error, a real refused connection on a closed port, the limiter, `not_configured`, a TCP relay closed after the copy was found usable (the cache is dropped and the probe runs again), the conflict rerun, no third run, the codes that are not rerun, and each connection code.
  - Each test file uses its own stand-in name, and `endReportingPools` runs in `afterAll`.
  - No test asserts nothing, and none is weakened or mocked away.
- **Scope and frozen files:**
  - The diff touches only owned paths plus `autobuild/state.json` (the orchestrator's file).
  - No frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**`, `tools/contract-frozen.json`).
  - No file was copied, so `THIRD_PARTY.md` needs no row.
  - The DECISIONS lines are appended at the end, including the required "reuse existing" line.

## Commands run

- `pnpm test packages/db/test/reporting tools/db/reporting.test.ts`: 3 files, 31 tests passed.
- `pnpm db:reporting status` printed `no reporting copy is configured`, exit 0. `pnpm db:reporting bogus` printed the reason, exit 1.
- With the stand-in (the client URL of `.env.test` plus `?application_name=erp_reporting`, set in the shell only), `pnpm db:reporting status --target test` printed `main configured=yes usable=yes lag=0s asOf=2026-12-18T08:23:24.484Z reason=-`, with no `postgres://`.
- `grep -c "\.begin(" packages/db/src/tenant-db.ts` gives 1.
- I ran `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` and then `pnpm verify`: `verify: ok in 917.8 s`, exit 0, 33814 tests passed. That is close to the 1000 s limit, as in the builder's run.
