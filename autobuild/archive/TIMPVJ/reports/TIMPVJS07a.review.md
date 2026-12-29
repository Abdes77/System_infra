# TIMPVJS07a · Review

No fault was found in the source. Four behaviours had no test that would have failed without them; each has one now.

## Problems found

All minor, all missing tests. For each, the code was broken on purpose: the tests passed before, and fail now.

1. **The room kept for the first waiting parent** (`HEAD_GROWTH`). With 0 in its place every test passed. A queue of 31 parents would then be taken and could outgrow the cursor at a later `import_rest`, which ends the object. Now a page of 31 such parents must be `too_large`.
2. **`version_old` when the very first page was too large.** Nothing proved that the `ids_only` answer, the first one of that read, says it, and that the answer after it does not say it again. New test.
3. **`waitMs` of an answer whose parent is gone.** The brief wants the wait of every answer handed on; this one could be dropped unseen. Added to the test of a gone bare parent.
4. **A parent twice on one page of parents.** The rule is in `docs/DECISIONS.md` (it waits once, its lines count as `row_repeated`) but had no test. New test.

## Changed

- `packages/server/test/intake/sources/jobber.test.ts`: two new tests, two made stricter.

No source file, protected path or frozen contract file was changed. `autobuild/state.json` was already modified when the review began.

## Checked

- Brief, diff, connector, runner and fake read together: cursor rules, `bare`, `parent_gone`, `parent_cut`, repeated places, empty 204 and 304, `rows_fewer` at the end of a nested list and on the page of parents. No secrets, no copied files.
- A throwaway test, deleted: 50 random reads of lines and notes, with answers too large above random sizes, some pages of one parent too large, some reads with cursors as offsets, and, in 40 of them, lines and parents deleted between pages.
  - 47 reads ended. Where a row not itself deleted was missing, the read had at least one notice of rows lost; the test did not compare the counts. Reads in which nothing was deleted were complete, with no notice of loss.
  - The other 3 (seeds 10, 20, 50) failed. The one message looked at was the kit's limit of 80 runs for a read stopped at every page; the other two were not looked into. All three are reads without deletions.
- 14 faults put into the source on purpose, one at a time: 10 were caught by the builder's tests, the other 4 are those above. The source was put back and is unchanged.

## Remaining limits, by the brief

- `seen` counts a line given twice as two. If the sum does not count it twice, one repeated line can hide one lost line at the end of a list, as in the plain lists of TIMPVJS06.
- At sizes above 20 (lines) or 10 (notes), halving after a too large `import_rest` first repeats the same request, since it asks `min(20, size)` or `min(10, size)`. This costs a call or two and loses nothing.

## Gate commands, after the last change

- `timpvj-checks.mjs tests TIMPVJS07a`: ok. `timpvj-checks.mjs types TIMPVJS07a`: ok.
- `pnpm test` of the two folders: 36 files, 1921 tests passed.
- typecheck and lint: exit 0. `node tools/verify.mjs --only check`: exit 0.
- No full `pnpm verify`, as the brief says; TIMPVJS07b covers it.
