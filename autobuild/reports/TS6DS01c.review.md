# TS6DS01c · review

Verify: exit 0
Verify time: 1799 s

(`Test Files 1815 passed | 27 skipped (1842)`, `Tests 72757 passed | 50 skipped (72807)`: the builder's 72,755 and
the two cases added here. One full run, after the last change. The step changed no frozen contract file, and neither
did this review.)

## Problems found

### 1. A tenant's first generated table could be left out of the move (high, narrow window, fixed)

`replayGenerated` ended at once, without the lock, when the source's ledger had no row of the tenant. The hourly phase
looks for a move before each item, not during it. So: the phase finds no move and begins the tenant's first `create`;
the move becomes `copying`; the replay reads the ledger before that `create` commits, sees no row and reports nothing
to do. The commit then leaves a placement `created` with its table in the source. The table list of the bulk copy
either lacks the new table, and the target gets the placement without its table (every later item of the type fails
with `table_missing`), or has it, and the copy throws. The statement of the brief and of `apply.ts`, "the replay waits
for that lock, so no table changes in between", did not hold for this case.

Changed in `packages/db/src/copy/generated.ts`:

- The first read of the source also asks, in the same statement, whether the tenant has a placement in `planned`. The
  phase makes a first table only for such a placement, so a table in the making is seen either as planned or as
  recorded. With one, the replay goes on and waits for the phase's lock. A tenant with neither still opens the source
  only and takes no lock.
- Beside a standby the source's ledger is read under that lock before it is compared with the target's. An item that
  the phase was finishing could otherwise have been replayed although a standby is configured.

Tests, in `packages/db/test/copy/generated.test.ts`, "a replay beside the hourly phase":

- The real phase is stopped inside its `create` transaction, and the replay must wait and then make the table in the
  target. This case failed against the code as built (`it ended` instead of `it waits`).
- Beside a standby: a planned type that nothing is making is no refusal; one whose ledger row appears while the replay
  waits is refused with `standby_configured`, and the target's ledger stays empty. This case was written with the fix
  and was not run against the code as built.

`docs/DECISIONS.md`: one line, `TS6DS01c (review)`. It departs from the brief's "No ledger row of the tenant in the
source: nothing is opened" for a tenant with a planned type.

## For later steps

- TS6DS07a: `replayGenerated` must be called after `copying` is committed, as its brief says; the fix relies on it. A
  tenant with a planned type can now also get `generated_failed` with detail `lock_busy` after 60 s, while the phase
  builds a large index. Nothing has run then: try again, do not end the move.

## Checked, by reading unless a test is named

- `policyOf` is the only copy left in `packages/db/src/copy`; it matches the exact name pattern in schema `tenant`.
- Whose a table is: from the ledger of its own database, the name derived from tenant and type. `copiedTables`, and
  through it the rounds, the verification and `measureTenant`, leaves the tables of others out; the test records every
  statement. The preflight reads them only for rows of the moving tenant, under its row security, and refuses.
- Preflight: the four running states refuse, all others pass; what only the source has of a generated table is let
  through at the first run and refused when resuming; a column only the target has is refused in both.
- The phase: looks under the database's lock before each item and each parity table; a waiting tenant keeps
  `ddl_pending`, is no failure, and others go on. The added check of the tenant's home database is right:
  `databaseIds` holds every id that names the visited database.
- Errors of the replay: only a code leaves it, no cause and no URL.
- The edits outside "Owns" only wire the step in, and no existing test was loosened. No code was copied from elsewhere.
- Nothing left behind: no vitest process and no scratch database of these suites.
