# TS10BS28b: review

No fault was found in the step's code. Three things in tests were changed; the two points the builder left open are settled.

## Found and changed

1. **`moved-types.test.ts`, "a restore to before a column was added refuses" did not prove its title (medium, a test of TS10BS28).** The
   case called the generated phase without `ddl_pending` on the platform row, so the phase had nothing to do. Checked by asking for
   the state there: the column was still `requested`. The restore refused because of the request alone, and the second half,
   "filled or not", filled nothing. Now the column is made (`makeColumns`, new in `moved-support.ts`), and the case asserts that it is
   `added` before the first preview and `live` before the second. Both refuse as before; every older assertion is kept.
2. **`kept-with.test.ts` under `pnpm test:moved` (low, the test's assumption).** Run on the base commit in a worktree of its own (removed),
   the case failed there too, one check earlier: the preview named no deletion of the moved type, which is the gap this step closes.
   With the step it fails only at the record index, where a moved type has no entries by design; its columns answer. The case
   now expects none there for a moved type and the same entry as before in every other layout. Added for every layout: a
   search for the three texts through the store finds only the record that came back. So a restore leaves no gap here, and
   the rest of the case, which had never been reached in this mode, passes too.
3. `moved-deleted.test.ts` uses `makeColumns` in place of its own copy of the same statement. No assertion changed.

One line "TS10BS28b (review)" was added to `docs/DECISIONS.md`.

## Checked, no change needed

- Every place the brief lists asks all tables; the shared one without the rows left behind. The preview, the start and the swap: a
  deletion of a moved type that the preview did not name stays deleted without a question; a named one needs the decision; a type that
  moves in between ends the run (`placedRefusals`, behind the lock).
- The cursor: a stop within a table, between two, a cursor of the release before, and a table that is not there any more (an error,
  never a skipped table).
- `valuesSql` reads as `valuesSql` of the store's `get.ts` does: the column wins over `extra`, also while it is `filling` or of another kind.
- `mark` is compared by table and id. `keepDeleted` writes by the table the deletion was read in. `dropDeletedIndex` leaves moved types out.
- The other SQL in `packages/server-admin/src` that names a table of records (`versions.ts`, `stage.ts`, `intake.ts`, `count.ts`,
  `swap.ts`, `lifecycle/export.ts`): it goes by the run's manifest, by `recordTables()` or by the moved types already.
- **The scan under the lock** (the builder's deviation): one statement a table still filters the tenant's rows for `deleted_at`. Accepted:
  it is the statement F12-25 has for the shared table, the swap replaces each of these rows in the same transaction, and an index
  needs a migration, which this step may not add.
- Mutations, each alone, in the worktree. These fail at least one case: the shared table alone in `filesNotNamed`, in `countTaken`, in
  the later levels, in the rules under way and in the write; rows left behind among the deletions; the second table skipped. The builder's
  report says no test fails for the table choice of `filesNotNamed`; one does. One mutation survives: `filesNotNamed` without
  the filter for rows left behind. That filter is the SQL the preview shares, where a case fails without it.
- No stub, no secret, no copied file, no second list of tables, no frozen contract file and no migration changed.
  `ts10b-tests.mjs` and `ts10b-suites.mjs` are unchanged.

## Run

- `pnpm test packages/server-admin/test/restore`: 32 files, 302 tests passed.
- `pnpm test:moved` on `kept-with`, `kept-again`, `after-restore` and `stays-done`: 19 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Not run: `ts10b-suites.mjs` (the gate runs it on the changed code) and the full `pnpm verify` (the session's, order 1214).
