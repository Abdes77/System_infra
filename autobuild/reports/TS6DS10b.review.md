# Review of TS6DS10b

No changes needed.

Reviewed on Opus 5.6, not Fable: the orchestrator adds the line to `autobuild/FABLE_OWED.md` if the brief's rule applies.

## What was checked

- **Each write goes to the tenant of its own move.** `announce` opens `getTenantDb(move.tenantId)` from the row of
  `tenant_moves_due_notices`; the tenant id the cron route passes is not used. The payload and the audit detail hold only
  the move's id, window and minutes. The first sweep case has moves of A and B in one run and reads the tenant of every
  event and audit row and the mails of both workspaces, none of which concerns the other's move.
- **Logs.** A failure is one line with the tenant id of the failed move and the error's code or class name, never its text.
- **Order and repeats.** Event first, then the mark with the announced window, compared in milliseconds by migration 3030.
  A stop, a reschedule between the two and two processes at once give the results the brief asks for, and the tests use the
  real platform functions.
- **Failures.** One failing tenant does not stop the next and is tried last in the next run. A failed platform call waits
  for the next turn.
- **`hosting.notice`.** Its only tenant is the request's (`tenantContext`), there is no input, and it reads no tenant data.
  It answers while the tenant's database is read-only. Output and states equal design 4.4. It is not callable with an API key.
- **Payload against the mail handler.** `toISOString()` is the form `move-notice.ts` accepts; the minutes that
  `pnpm db:move` measures are at least 1.
- **Shared test database.** No test found runs the default job list through the cron route there, so the new entry does not
  mark moves that other test files plant.
- **Changed existing tests.** `managers.test.ts` now names the last three entries exactly, and `matrix.test.ts` and
  `i18n.test.ts` each got the new name. None is weaker.
- **Texts, documents, scope.** The catalog keys match the `UI_DEFERRED:` line of the step report. No frozen contract file
  changed, no file was copied from elsewhere, no stub was found.

## Left as it is

- Low: a run takes the 50 nearest windows, so 50 moves that fail minute after minute would hide later ones. The step report
  names it; a repair needs a change of the platform function, which is outside this step.
- Low: a move cancelled between the read of the due list and its own turn in the same run (at most the route's 20 seconds)
  is still announced.

## What was run

- `pnpm test` on `packages/server/test/hosting`, `billing-stage/matrix`, `background/cron`, `money/fx-fetch`,
  `advertising/transport/managers` and `packages/i18n`: 148 passed, 0 failed, 8 files; the slowest case took 4,808 ms
  (`managers.test.ts`, not of this step).
- The isolation cases by name: three of `hosting.notice` (A's member; A's session on B's host with B's ids; a user of B's
  host who is no member) and `on.hosting.move_scheduled` with the ids of B and C beside the payload: 4 passed.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (3846 cases, 0 failed; tenant tables covered 130 of 130; tenant procedures
  covered 307 of 307; tenant jobs covered 70 of 70)`.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 each.
- Not run: the full `pnpm verify`. This review changed no code, and the builder's run on this change is in the step report.

`ps -ef | grep -c "[v]itest"` printed 0 before this report.
