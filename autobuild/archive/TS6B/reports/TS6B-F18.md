# TS6B-F18: the slow tests of a workspace's deletion

31 December 2026. Test files of main, red since 29 December; no product code changed. Review: autobuild/reports/TS6B-F18.review.md (PASS).

## Causes

1. A deletion waits for open refunds (TWS9-F1), and `plantEveryTable` plants one that is `asked`.
2. Since bec7e5fe44 a deletion settles advertising money, for which its slice needs 3.5 s. SHORT_TICK_MS of 3,200 gave the slice 2.4 s, so it answered `more` for ever.
3. The planted advertising charge is a `draft`: the deletion ends it itself and writes an audit row.
4. The deletion keeps three books of the advertising money, which delete-all.slow.test.ts took for audit rows.

## Change

- delete-support.ts: `settlePlantedRefund` and `settlePlantedCharge`; the rows stay, in end states the product writes.
- delete-all.slow.test.ts: audit rows compared whole as before; exactly one row of each of the three books; `retainedRows` is the audit rows plus 3.
- stack.slow.test.ts: SHORT_TICK_MS 6,000, and BULK 250,000 (100,000 before), so that the deletion still takes several slices. After the review (F1): with 4,900 the margin was under 175 ms; with 6,000 and 100,000 rows B once ended in one slice, and the case's own "more than one slice" failed. Now 4 slices in both ways.
- The comments of the review's F2 and F4.

## Runs

- Before: stack.slow.test.ts alone, exit 1, 8 failed, 6 passed.
- With the first version (4,900 ms): `pnpm typecheck`, `lint`, `check` exit 0; every fast test that uses delete-support.ts and the folders lifecycle and export-delete: 37 files, 708 passed; the slow ones: 5 files, 37 passed.
- With the final version: stack.slow.test.ts and delete-all.slow.test.ts: exit 0, 2 files, 15 passed, 71 s; biome exit 0. After it only numbers and comments differ from the version the three static checks ran on, so they were not run again.

## Not done

- The kept books are counted, not compared by content (review, F3).
- TS6B-F30 (review, F5) is new in autobuild/FINDINGS.md and not repaired.
