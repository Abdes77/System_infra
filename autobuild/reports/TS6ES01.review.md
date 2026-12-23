# Review of TS6ES01: the record store writes a record back from a copy

No changes needed.

No file was changed by this review, so no second `pnpm verify` was run; the builder's run (exit 0, 1588 s) stands.

## What was run

- `pnpm test packages/records/test/copy-back/write-back.test.ts`: 66 passed.
- `RECORDS_TEST_LAYOUT=legacy pnpm test packages/records/test/copy-back`: 66 passed.
- `pnpm test:contract packages/permissions/test/contract`: 831 passed.
- Afterwards `ps -ef | grep -c "[v]itest"` printed 0.

## What was checked, by reading

- **Order and locking.** Policy first, then the row lock, then "written before" under that lock, so the same request
  sent twice writes once. `Answered` rolls the transaction back, so `unchanged` and `purged` leave no row. A write
  transaction is never run again by the database layer, so changing the audit action inside `authorize` is safe.
- **Deleted, unique value taken by another, brought back.** `not_unique`, everything rolled back; the record stays
  deleted and the other record keeps its key. A key is tested against its live holder, so a stale key refuses nothing.
- **Deleted by `cascade`.** The record comes back alone, its link to the deleted parent as the copy has it. The delete
  rules of the parent do not run on it again unless the parent is brought back and deleted once more.
- **A save with an old `expectedVersion` after a write-back.** Each write-back has its history row, so the merge rule
  has a complete history: the save merges, or conflicts on the fields the write-back changed.
- **Import paths.** Only `src/system.ts` imports `write-back.ts`; the package's `exports` map has no path to it.
  `computed.ts` imports `system.ts`, which now imports `write-back.ts`, which imports `computed.ts`: a cycle, harmless
  because no module of it uses another while it is loaded. No client code imports `@erp/records/system`.
- **Rows, keys and files of others.** Row, history, link, key and file statements are bound by type and record (links and
  keys written by field id, unique in a schema), files also by field. File rows are locked before they are judged, so the
  sweep cannot remove one in between.
- **Followers of the event.** `formula.recompute` takes every `record.*` topic and does not read the history's
  `changes`, so a record brought back with an empty change list still recomputes what reads it. `workflows.trigger` ends
  at once for `record.restored`.
- **`patchSets`.** Moved out of `update` with the same SQL and parameter order; `update` behaves as before.
- **Layout.** With an explicit layout `tableOf` and `rowColumns` ask no running transaction, for `table` types too.
- **Scope.** Under `packages/` only `packages/records/src/**` and the new test changed; nothing under `docs/`. No frozen
  contract file changed. No copied file, so no `THIRD_PARTY.md` row is due.

## Noted, not changed

- Low: when a request is answered from its earlier write, `missingFiles` is worked out from the copy. A file of a field
  added after the copy that the sweep had removed was named by the first answer and is not named again. The record is
  right and its history row shows the id leaving the value. The builder recorded the choice as a decision; TS6ES08 can
  meet it only when a run is killed between a write and the next saved batch.
- The three `Findings:` of the builder about `applyDeleteRules`, the empty history row and numbers given later are
  correct as described and belong to other files or to TS6ES03.
