STATUS: DONE

# TS6DS06b · Connections of a move, its rows, the hosting state under its lock, and the reporting copy

Verify: exit 0
Verify time: 1745 s

(One full run after the last change: `Test Files 1819 passed | 27 skipped (1846)`, `Tests 72782 passed | 50
skipped (72832)`; typecheck, lint, check and test ok. This step adds no skip.)

## Done when

- **`pnpm test packages/db/test/copy packages/db/test/write-path packages/db/test/hosting` passes, no case over
  5 s.** Run with `packages/db/test/reporting*` beside them: 409 of 409 tests in 28 files, slowest 2.2 s. In the
  verify run the slowest case of these folders took 2.2 s (`reporting-copy.test.ts`, the silent address). By item:
  - *A lane whose backend is ended* (`open.test.ts`, two cases: before the last check, between it and the
    `commit`): `writeTenant` rejects with `CONNECTION_CLOSED`, so does every later statement of the lane, no row
    is there, the other lane goes on, and the migrator's backends in that database are the earlier ones less the
    ended one.
  - *Rows* (`rows.test.ts`): `abort_requested`, set by `erp_admin` between two saves, is still there after the next
    one; a state that moved on is refused and nothing is written; `read_only` and `switching` are refused once it
    is stored.
  - *A wrong password*, a pooler and a text that is no URL (`open.test.ts`): neither the password nor a URL in the
    whole `util.inspect` of the error, hidden members included.
  - *`setHosting`* (`hosting-state.test.ts`): with a client's `commitChange` held open it has not returned and
    another tenant writes; when it returns, the row is there; a later write gets `TenantMovingError`. A write that
    never ends gives `window_lock` and the row stays `active`; the same tenant can write meanwhile. The signal
    ends a pause with its reason. The scan of `packages/db/src/copy` and `tools/db` finds one file.
  - *`reportingCopySees`* (`reporting-copy.test.ts`): no variable `none`; `incoming` and `moved` `yes`; `active`,
    `read_only`, no row, another database, a refused port, a silent server and a text that is no URL `behind`.
    No connection stays open, and a pool that was open before stays.
- **`pnpm test:replica`**: `Test Files 1 passed (1)`, `Tests 7 passed (7)`, `replica: stopped`. New case: replay
  paused, `incoming` set on the primary: `behind`; resumed: `yes`; after `active`: `behind`. The output was read
  through a pipe, so these lines were seen and not the exit code itself.
- **typecheck, lint and check**: part of the green verify above.
- No scratch database, move row or worker row is left, and the standby is gone. Shortly after verify ended, `ps`
  still showed one vitest process; it had ended by itself at the next look, before it could be seen which it was.
  `ps -ef | grep -c "[v]itest"` prints 0 now.

**Seen red.** One run with three changes to the source at once, put back afterwards (7 of 16 cases failed):

- `setHosting` with its lock statement taken out, so a plain `hosting.set_state` in a transaction: "waits for an
  open write of the tenant…" fails, because it never waits; "a write that never ends…" fails, because it resolves
  instead of giving `window_lock`, and the tenant's write is refused with `TenantMovingError`.
- Lanes on the plain client of `connect`: with the backend ended between the check and the `commit`,
  `writeTenant` **resolved** although its transaction was gone. That is the fault the brief describes.
- `saveCursor` writing the whole value and `setState` without its guard: the three abort cases fail.

## What was built

- `copy/open.ts`: `openCopySide(databaseId, env, lanes = 4)` gives a `CopySide` with `close()`. Each lane is one
  `connect` client whose connection is reserved (`sql.reserve()`); the driver never replaces a reserved one.
- `copy/rows.ts`: `loadMove`, `setState`, `saveCursor` (key `copy`), `saveStats` (merges the given keys), all with
  the platform connection as first argument; `MoveStateError` with a code and the state found.
- `copy/hosting.ts`: `setHosting(lane, tenantId, state, movedTo?, { signal, lockMs, pauseMs, totalMs })`, state
  `null` deletes the row; `readHosting`; `WindowLockError`.
- `copy/reporting-copy.ts`: `reportingCopySees`, at most 2 s for an answer.
- `kit.ts`: `scratchMulti(name)`, and `plantMove(env, state)`: tenant, move row and the worker row in `b`, for
  `multi` and for `scratchMulti` alike. The tests of this step use `plantMove` on `multi` only.

Rule 14: nothing generic was written; the lane uses what the installed driver has.

## Deviations:

- `packages/db/src/tenant-db.ts` is not under "Owns": it gained `hasOpenPool` and `endReportingPool`, and
  `endReportingPools` now uses the second. Without them `reportingCopySees` could only end every reporting pool of
  the process, and would wait up to 5 s more for a copy that does not answer.
- `setHosting` runs inside `writeTenant`, so two selects of that function and replica mode are in its transaction
  too (reason in `docs/DECISIONS.md`).
- In `exports.test.ts`, beside the one line, the comment that said `./copy` opens no connection was corrected.

## Findings:

- For TS6DS07a: `open.ts` opens tenant databases only. A platform connection from plain `connect` reconnects by
  itself and would lose the session lock `erp:move:<id>` without a word; it needs `reserve()` as well.
- For TS6DS07a and TS6DS07b: `reportingCopySees` needs the client's platform and tenant URLs in `env`, because
  `tenant-db.ts` sizes the pool with them. By the code, with the migrator's prefixed URLs alone it always answers
  `behind`; there is no test for that.
- After a lost connection `setState` and `setHosting` may have been written. `setHosting` can be called again; for
  `setState` the caller loads the move first.

## Skipped:

None.
