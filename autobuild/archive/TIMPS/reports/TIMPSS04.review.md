# TIMPSS04 review: The preview job

One fault in the code found and fixed, three gaps in the tests closed. No frozen contract file, no attack case and no file outside "Owns" was changed.

## Found and changed

1. **High, correctness: a wide table could never be previewed.** `filledOf` (`packages/server/src/intake/unused.ts`) read `r.cells->>place` once for each column nobody reads. The cells of a wide row are stored apart from it, so the database fetched and unpacked all of them again for each column. The reader takes tables of up to 500 columns. Tried with 5,000 rows of 500 columns, every second one filled, and two of them in the plan: the preview broke off with `TransactionTimeoutError` (10 s), and so did `unusedOf`, which S05 and S08a call. A new attempt does the same work again, so the run could only end as `internal`. Now the cells are read once a row: the same preview ends in 1.5 s and `unusedOf` takes 0.5 s. In plain SQL a narrow table (250,000 rows, 30 columns) took about as long as before.
   New test: "is counted with the cells of a row read once, however many columns there are". It counts the pages the database reads, not the time.
2. **Low, missing tests.** Three lines of the brief could be broken with every test green. Now each has a test that turns red:
   - The keys of an earlier run are all cleared, not only the first page of them: an assertion in "counts the same in pages of 7 …".
   - At most 10 money fields a table: "sums at most ten fields of money of a table".
   - A column used by a reference counts as used: "does not name a column by which another table finds its rows".

## Faults planted

One at a time against `preview.test.ts`, each removed again.

The brief's, all red:

| Fault | A test that saw it |
| --- | --- |
| `result` not cleared | "is judged anew though the load left a result …" |
| `settleEarlier`: its `wait` ignored | "waits while an import of an earlier run may still write …" |
| `checkPlan` left out at the end | "a plan the person may not import by ends the run …" |
| pass 2 not judged | "is a value that is not written, and the row stays what it is" |
| pass 2 judged as a create | 2 tests (names not noted) |
| a new row judged in mode `upsert` | 1 test (name not noted) |
| the hash over the cells handed over | 6, "is unchanged, and an empty cell leaves the default …" |
| no stand-in for a planned document | "lines are judged against the documents of the same import …" |
| an unmapped table missing in `unusedOf` | "is counted by table and column …" |
| `preview_run_id` set when outdated | 3, "is outdated when …" |

My own, red: the legal entities not read; a slice that was overtaken not noticed; the shared caches for the rights; the options not handed to the rows; issues of skipped rows counted; `clears` of a refused pass 2 counted; the own id not counted as used; a settled column named all the same; `checkPlan` left out at the start; no further round for a table that refers to itself; and, with the new tests, the four points above.

Two of mine stayed green:
- An update whose record is gone between reading the page and its dry check, taken for written. Only a delete in that moment reaches it.
- The stand-in given to every document a line names, not only to the planned ones. Lines of a stored document that is posted would then read `create`. The code does it right; **no test guards it**.

## Checked by reading

- The job, `preview.ts` and `unused.ts` against the brief, 5.3 and C8 to C14, and against `rows.ts`, `hand-over.ts`, `known.ts`, `settle.ts`, `writeRow`, `dryCheck` and the store's `create`.
- Every query names the workspace and the project; values are parameters. The cursor, counts, audit entries and events hold ids, names of tables and columns, numbers and codes.
- Locks are taken project first, then run. A page is written only when the cursor is still the one it was read with.
- The first deviation of the report (`unchanged` before the dry check) is right: such a row is not written.

## Commands

After the changes:
- `pnpm test packages/server/test/intake/preview.test.ts packages/server/test/isolation/jobs.test.ts packages/server/test/jobs/accounts.test.ts packages/api-contract`: 15 files, 519 tests passed (`preview.test.ts` now has 29).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/timps-gate.mjs owns TIMPSS04`: `timps-gate owns: ok`, run before this file was written.

For S13a: `tools/test/count-baseline.json` has to count 29 tests for the new file, not 26.

## Not checked

- `pnpm verify` as a whole: not for a reviewer (`_common.md`, the brief); S05's run covers this step.
- The other files of `packages/server/test/intake/` were not run again after my change; only `preview.ts` and `unused.ts` use `filledOf`.
- The builder's times at 5,000 and 50,000 rows. S10 should also measure a wide table: `unusedOf` counts a whole project in one transaction, so its time still grows with the staged bytes.
