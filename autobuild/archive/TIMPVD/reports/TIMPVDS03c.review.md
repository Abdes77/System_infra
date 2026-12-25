# TIMPVDS03c: review

One problem found and fixed. No frozen contract file and no path under "Do not change" was touched.

## Found

1. **Minor, fixed.** `callsOf` in `packages/server/src/intake/sources/monday-long.ts` took the rows "not yet handed on" as `items_count` less the rows of the present cursor only. When a group was refused, the rows of the finished groups counted as left, so the count of `board_too_long` was too high (seen: 121 calls where about 31 were left). The groups that are done are now taken off as well. The decision to read on, go by groups or refuse was never affected: for a board that counts as one, nothing is done yet. Test: "a group whose cursor dies twice" (by our clock and by the vendor) now asks for the exact number, 91, instead of any number.

## Run

- The step's test file before the change: 62 of 62.
- After the change, every check of the step in `autobuild/plan.json`, each exit 0: the five test files (502 passed, 0 failed, skipped or todo), the `tsc` line of the test file, the catalogs, the files outside the track, typecheck with lint, and `check`.
- No full `pnpm verify`: the brief leaves it to the run of TIMPVDS04.

## Planted

Twelve faults, one at a time, each red, each file restored: the ids of the page before not compared (6 tests red); `updated_at` not looked at (4); `created_at` not looked at (2); rows of finished groups counted as left (2); the least number of calls the groups are held against (1); edits on a multi-level board (1); deaths carried into the next group (1); another group's answer accepted (4); a refused place that asks again (9); rows of the dropped first page handed on (6); the time of a new cursor not renewed (6); the wait before a group's first page (1).

## Tried with a throwaway test, deleted

- 60,000 histories with pages of 5 to 9 rows that change size, pages without rows, up to three deaths, and multi-level boards. Classic boards, and multi-level boards whose number counts all levels: no loss without a notice that covers it.
- Multi-level boards whose number names the top rows only: 18 histories ended without a notice though a row was lost, and in 3 more the number was too small for the lost top rows. This is the limit the head of `monday-long.ts` names (as many or more top rows lost as there are lower ones). It cannot be told apart from a board with nothing lost until the live check shows what `items_count` counts, so it stays open.
- `items_count` as text, negative, a fraction, 0 and 1e300: all rows, and `rows_not_compared`.
- A vendor's cursor of 16,384 control characters: `bad_answer`, since it does not fit the runner's cursor. A group id with `{{`: read as one board. Group `__proto__`: passed over, with `rows_moved`. Rows without times: all rows come. The same row twice in a page: `rows_moved`.

## Read

The brief, the diff, `monday-long.ts` and `monday.ts` whole, `readSlice`, the page operations of the connector, the fake's list, cursors, groups and limits, and the vendor facts on paging. The new functions are used by `monday.ts` alone, and its `read` is reached through the runner only. The changed test "a small cap makes no request twice either" in `monday.test.ts` still proves what it did: its board now needs 194 calls and is read by groups. No file was copied, no dependency added, no secret in the code.

## Left as they are

- After the vendor refuses a cursor, or a group is found gone, the next first page has no wait worked out from the budget and can meet one 429; the runner waits and goes on.
- `autobuild/state.json` was modified before this review and was not touched.
