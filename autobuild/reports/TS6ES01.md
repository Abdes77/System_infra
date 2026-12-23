STATUS: DONE

# TS6ES01: the record store writes a record back from a copy

`packages/records/src/store/write-back.ts` (new) has `readCopied` and `writeBackRecord`, exported only from
`packages/records/src/system.ts`. One `commitChange` per record, through `afterSave` like every write of the store.

Verify: exit 0
Verify time: 1588 s

(One full run after the last change of code and tests: 1525 test files passed, 26 skipped; 59279 tests passed, 48
skipped. None of the skips is in the new test file.)

## Done when

- **The new test file passes, at least 25 cases, on `json` and `table`.**
  `pnpm test packages/records/test/copy-back/write-back.test.ts`: `Tests 66 passed (66)`. That is 31 cases on each
  storage setting and 4 without one; the slowest case takes about 0.6 s. What they cover:
  - Outcomes: updated, restored, unchanged, purged (also when another type has the id).
  - Policies: each of the four actions missing, with `when`, with `via`; hidden, hidden computed, read-only; as the
    type's entry and as `all`.
  - Repeats and concurrency: the same request twice, after a user's later save, after a later delete, and twice at once.
    Two write-backs at once and one beside a user's save: the test holds the row lock until both writes wait for it.
    An old `expectedVersion` after a write-back merges, or conflicts on the shared field.
  - What follows the row: list, search row, index row, unique key and links back; a unique value taken since; a record
    deleted by `cascade`; a record of another type with the same id left untouched.
  - Files: back, detached, removed by the sweep, of another record, field, type or tenant, or of none.
  - Fields: added since, removed since, no longer valid, required since, archived org unit, numbers, computed values,
    a refusing rule.
  - Records kept: exact history row with its cause, audit rows (`record.update`, `record.restore`), topics, feed kinds.
  - `readCopied`: order, limit of 200, only the type's fields, and `legacy`, `split` and `copying` read through a handle
    that is no `getTenantDb`, also from inside a transaction of a tenant in the other layout.
- **Only `src/system.ts` imports `store/write-back.ts`, and `src/index.ts` does not export it.** Two cases of that file
  (the scan reads packages, apps and tools, tests included).
  `pnpm test:contract packages/permissions/test/contract`: `Test Files 6 passed (6)`, `Tests 831 passed (831)`, unchanged.
- **`workflows.trigger` and `record.restored` do not meet.** A case reads the job's topic map: `record.created`,
  `record.deleted`, `record.updated`.
- **Every existing test of packages/records passes unchanged**: part of the verify run; no existing test file was edited.
  `RECORDS_TEST_LAYOUT=legacy pnpm test packages/records/test/copy-back`: `Tests 66 passed (66)`.
- **typecheck, lint and check pass**: part of the verify run.
- After the runs `ps -ef | grep -c "[v]itest"` printed 0.

## Deviations:

- `packages/records/src/store/write.ts` is changed though "Owns" does not list it. The code of `update` that turns a
  patch into `SET` items is now the exported function `patchSets`, moved without a change of its SQL or parameter order;
  `storedOf` and `asJson` are exported. Otherwise the write-back would hold a second copy of that SQL.
- `field-sql.ts` is not changed. Only `rowColumns`, `tableOf` and `jsonRecordTable` needed the explicit layout: in the
  select list `fieldSql` is called for column-backed fields of `table` types only, where the layout plays no part.
- The type of the stored cause is `CopyCause` in `history.ts`; `HistoryCause` of the contract is untouched.

DECISIONS: TS6ES01: a live record that equals the copy is `unchanged` before its values are validated, so a value that would be refused today does not turn "nothing to do" into a refusal.
DECISIONS: TS6ES01: when a live record differs somewhere, every value of the copy is validated, also one that already equals the live value (the brief's patch is every field). Org units are the exception, as in `update`: a unit the record already has is kept though archived.
DECISIONS: TS6ES01: for a brought back record, attachment fields that are not in `fieldsThen` are checked too: their files were detached by the delete, so an id the sweep removed is left out and named in `missingFiles`.
DECISIONS: TS6ES01: a request answered from its earlier write works out `missingFiles` again from the copy and the file rows of that moment, because the stored cause does not hold them.
DECISIONS: TS6ES01: a write-back forgets the tenant's kept totals (`deps.totals`), as a write through the store does.
DECISIONS: TS6ES01: an id that is no lower-case UUID is `purged`, since no row can have it; a type the schema does not have is `NotFoundError`.

## Skipped:

None.

## Findings:

- `applyDeleteRules` (`links.ts`, not changed) checks once per call that its target is deleted, then writes up to a page
  of pointing records. A record brought back while that call runs can still have its pointing records cleared or
  cascade-deleted by the rest of the page. The window is the run of one job right after a delete. Not covered by a test.
- A record brought back with nothing different has an `update` history row with empty `changes`, which `history` leaves
  out today. TS6ES03 has to decide whether to show it.
- A record deleted before its field became numbered comes back without a number until `records.number.fill` runs again
  (it is queued at each publish). The brief leaves numbered fields as they are.
- Links of other records that a `clear` rule emptied when the record was deleted do not come back with it; those records
  have to be written back themselves.

Rule 14: platform code, no search. No new screen.
