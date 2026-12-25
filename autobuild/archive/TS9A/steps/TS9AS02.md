# TS9AS02 · Fallback log line, recovery-conflict retry, `pnpm db:reporting status`

## Outcome

A heavy read never fails because the reporting copy is missing, lagging or broken, and an operator
can see why it is not used (design part 32, 2.13; `autobuild/SPEC.md` Q32.3, Q32.7):

- Whenever a read of a reporting handle (role `client`) falls back to the database itself because
  `reportingState` said `lag` or `error`, one log line is written:
  `reporting.fallback {"databaseId":"<id>","reason":"lag"|"error"}` (the event, a space, one JSON
  object, like `logTransaction` of `tenant-db.ts`), at most once per 10 s per database id. `not_configured`
  logs nothing (it is the normal state). Never a URL, a password, SQL or a tenant id in it.
- A read on the copy that fails with SQLSTATE `40001` and a message containing
  `conflict with recovery` runs once more on the database itself (its own new transaction with the
  same prologue and deadline), and that `tx` says `source: 'main'`.
- A read on the copy that fails with a connection-class error (`ECONNREFUSED` and the other socket
  errors of the driver, SQLSTATE class `08`, `57P01` to `57P03`, `53300`) drops the cached state of
  that database id, writes `reporting.fallback` with reason `error` (through the same limiter), and
  runs once more on the database itself.
- At most one rerun per read in total, for either cause; any other error is passed on unchanged; a
  read on the database itself is never rerun; only reads are rerun (an option handle cannot write:
  TS9AS01).
- `pnpm db:reporting status [--target dev|test|split|e2e|perf]` (`tools/db/reporting.mjs`, run with
  tsx like `db:storage`) prints one line per database id that has a reporting variable:
  `<id> configured=yes usable=<yes|no> lag=<n>s|unknown asOf=<ISO instant> reason=<reason or ->`,
  and, when no variable is set, exactly the line `no reporting copy is configured`; it exits 0 in
  both cases and 1 with a reason on a bad command line. It takes the database URLs from
  `{ ...commandEnv(target), ...<the REPORTING_* variables of process.env> }`, calls
  `reportingState` (never its own copy of the lag queries) and never prints a URL.

## Read

- `autobuild/SPEC.md` Q32.3, Q32.7; `docs/design/part-32.md` 2.13, 4.1 ("Tools")
- `packages/db/src/tenant-db.ts`, `packages/db/src/reporting.ts`, `packages/db/test/reporting.test.ts`
  (all from TS9AS01)
- `tools/db/storage.mjs` (the shape of an operator command: arguments, `--target`, output, exit codes)
- `package.json` script `db:storage`

## What main already has: reuse it (a duplicate of existing code is a MUST finding for the reviewer)

- The retry wraps the existing `inTenantTransaction` call of the read (TS9AS01); it is not a second
  transaction path. The log line follows `logTransaction`'s form.
- The rate limiter of the log line is reset by `setReportingProbeForTests` (any call, `null` too), so
  each test case starts clean without fake timers; say so in its doc comment.
- `reportingState` and `loadReportingUrls` (TS9AS01) for the status; `commandEnv`, `targetFromArgs`
  of `packages/db/src/env.ts` and the structure of `tools/db/storage.mjs` for the command.
- If an error message must be cleaned of a URL, `scrubbed` of `packages/db/src/snapshot.ts` does it:
  move it to a shared internal module and use it from both places; never a second scrubber.

Append at the end of `docs/DECISIONS.md`:
`TS9AS02: reuse existing tools/db/storage.mjs command shape, commandEnv and reportingState for pnpm db:reporting instead of port`.

## Tests

Extend `packages/db/test/reporting.test.ts` or add `packages/db/test/reporting-fallback.test.ts`
(one stand-in name per file from `reportingStandInEnv`, `endReportingPools()` in `afterAll`, probe
from `setReportingProbeForTests`):

- each fallback reason (`lag`, `error`, and a real refused connection: a stand-in whose port is
  closed, built at run time from the test env) reads the database itself with the same tenant and
  the same rows as a read without the option, and writes one `reporting.fallback` line with that
  reason; a second fallback within 10 s writes none; another database id gets its own line;
  `not_configured` writes none.
- the connection rerun: the probe forced to usable and a stand-in on a closed port (built at run
  time): the read returns the rows of the database itself, `source: 'main'`, one `reporting.fallback`
  line with reason `error`, and the next `reportingState` call probes again (cache dropped); a read
  that hits a recovery conflict on the copy and then fails on the database itself is not rerun a
  third time.
- the retry: an `fn` that throws `{ code: '40001', message: 'canceling statement due to conflict
  with recovery' }` on its first call (only when `tx.source === 'reporting'`) resolves with the
  result of the second call, which saw `source: 'main'`; an `fn` that throws `40001` without that
  text, or any other error, is not retried; a second conflict on the database itself is passed on.
- `tools/db/reporting.mjs`: a unit test of its argument parsing and line format (put it next to the
  existing tests of `tools/db`, e.g. `tools/db/reporting.test.ts`).

## Owns

- `packages/db/src/tenant-db.ts`, `packages/db/src/reporting.ts` (and a small shared module if you
  move `scrubbed`; then `snapshot.ts` only imports it)
- `packages/db/test/reporting.test.ts`, `packages/db/test/reporting-fallback.test.ts` (new)
- `tools/db/reporting.mjs`, `tools/db/reporting.test.ts` (new), `package.json` (script
  `db:reporting`), `docs/DECISIONS.md` (lines at its end)

## Review

Independent review (section 12: the read path into tenant data), opus at high, by an agent that did not
see the work; the Fable second look is owed (`autobuild/FABLE_OWED.md`).

## Do not change

Frozen files (`docs/contracts`, `packages/*/test/contract`, `tools/contract-frozen.json`),
`packages/server`, `packages/api-contract`, `vitest.config.ts`, `tools/accept`, `e2e`, `.env.example`
(its four lines are from TS9AS01). Never weaken or skip a test; never raise a limit.

## Done when

- `pnpm verify` exits 0 within 1000 s (if near the limit, first
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`).
- `pnpm test packages/db/test/reporting` passes with the cases above.
- `pnpm db:reporting status` with no reporting variable prints `no reporting copy is configured` and
  exits 0.
- With the stand-in (`REPORTING_TENANT_DATABASE_URL` = the client URL of `.env.test` plus
  `?application_name=erp_reporting`, set in the shell only) `pnpm db:reporting status --target test`
  prints `main configured=yes usable=yes lag=0s asOf=...` and no `postgres://`.
- `pnpm test tools/db/reporting.test.ts` passes.
- Still one `.begin(` in `tenant-db.ts` and no new file setting `app.tenant_id` (the plan's check).

## Out of scope

The CSV export (TS9AS03), the local standby (TS9AS04), the K1 cases (TS9AS05), documents (TS9AS09).
No UI.
