# Review: TS9CS01 · The time of a stored figure in every report file

No changes needed.

## Checked

- **Oldest time.** `oldestTime` compares instants, not text, and ignores a result without `computedAt` and a refused (`null`) one. Each block passes every result it reads: table groups and foot; pivot cells, columns, row totals and corner; both ranges of compare; the one of the chart.
- **Sheet row.** It is the last row, below the total row, as wide as the columns, in table, pivot and chart; in compare it follows the block's own rows in "Figures" (five cells, the width of that sheet). The extra row cannot pass a limit: these sheets hold about 1,000 rows, `PRINT_LIMITS.xlsxRows` is 100,000.
- **One text.** `frame` and the sheet row share `asOfText`; `report.table` prints through `frame` with the same nodes in the same order as its removed copy.
- **Path to the block.** `packages/server/src/print/load.ts` hands the store's result on whole, also through `withHidden`, so a `computedAt` set later reaches the blocks. That file was not changed.
- **Tests.** All tags of the brief are there and assert exact text and rows. I broke `oldestTime` twice and restored it: comparing as text fails the table test; keeping the first time instead of the oldest fails the table, pivot and compare tests. Of the old expectations only the two that name the old text changed.
- **Scope.** Only owned files, `docs/DECISIONS.md` (at its end) and `autobuild/` changed. No frozen contract file changed, no file was copied from elsewhere, no new dependency.
- **Report of the step.** It has the lines the brief asks for; the end of `.tmp/ts9c-verify.log` shows `verify: ok` and `TS9C-EXIT 0`.

## Seen, not changed

- Low: a pivot whose cells or columns total was refused prints an empty table and may still show the time of its other results. The brief lists all four results, the old code already did this for the cells, and the choice is in `docs/DECISIONS.md`.
- Low: `table.ts` still has its own `ctxEnv`, equal to the one in `shared.ts`. It is older than this step.

## Run

`pnpm test packages/print/test/report -t "as-of"`: 11 passed, on the step's own code. No file was changed, so the other commands were not repeated (`autobuild/steps/TS9C-common.md`, "Reviewers").
