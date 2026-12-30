# Review of TS6DS06d · The owner tools and a move keep apart

Verify: exit 0
Verify time: 2042 s

(1,821 files, 72,846 tests passed; typecheck, lint and check are part of it. The step's own list before it:
23 files, 357 tests passed.)

## Problems found and fixed

1. **`setState` could store `copying` or `read_only` without holding the lock** (medium). The update compared its
   backend with the backend of the lock statement. When the connection was lost between `begin` and the lock
   statement, the driver ran both on the new connection, outside any transaction: the lock ended with its own
   statement, the backends were equal, and the state was stored with no lock held, so a tool could begin to write
   beside the move. It needs a connection that the driver replaces; TS6DS07a plans a reserved one. Shown with a
   test first: `promise resolved "undefined" instead of rejecting`.
   - `packages/db/src/copy/rows.ts`: the update now requires `now()` of the transaction that took the lock, which
     covers a connection lost before the lock and one lost after it.
   - `packages/db/test/copy/rows.test.ts`: the case for a replaced connection now runs for both moments, and
     asserts that the cut happened once.
2. **`MoveBusyError` was not exported from `@erp/db/copy`** (low), though the brief provides it to TS6DS07a and
   TS6DS07b, and `MoveStateError` is exported there. Added to `packages/db/src/copy/index.ts`; `rows.test.ts` now
   imports from that entry and checks the class.

## Left as it is

- A tool whose lock is lost during a write notices it after that write, as the brief has it. For `db:logs switch`
  that includes a batch being repeated after a lock timeout (`commitRetrying`): the engine does not call `at`
  between the attempts, and the brief says the engine is not changed.
- After a replaced connection `setState` throws `MoveStateError` with `found` equal to the expected state, or the
  driver's error. Nothing was written in either case; the caller loads the move again, as its comment says.

## Checked without a finding

- Tools: the lock is taken before the look, let go after a write, a refusal and a throw, and held for one tenant at
  a time; the refusing states, lines and exit codes are as before; `feed:reset -- --all` goes on after a failure.
- Lock order and the try-lock loops on both sides; `db:online` and the generated-migrations phase are unchanged.
- `tools-lock.test.ts` against the "Done when" list: both directions for each tool, commit and rollback, the lost
  lock, no lock left. The change in `moves-table.test.ts` keeps its expected value.
- The new entry `copy/rows.ts` in the list of `exports.test.ts` is right: the file opens a transaction on
  `platform.tenant_moves` only, and only tools and tests may import `@erp/db/copy`.
- `docs/ARCHITECTURE.md` and `docs/DECISIONS.md` match the code. No frozen contract file was changed, no file was
  copied from elsewhere, no secret is in code or logs.
