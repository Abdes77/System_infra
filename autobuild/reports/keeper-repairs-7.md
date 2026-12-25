# Keeper's repairs 7 (chain C)

Branch `claude/keeper-repairs-7-c`, from main fccd63fb6.

## Item 1: the linear-time test of the answer text

State: built, waits for its independent review.

- Counted, not timed (`packages/blocks/test/chat/work.ts`): own source run, steps of matching, characters in built-in methods. Same figures in every run. No product file changed.
- The parser had no fault: per character the work at 64,000 characters is never more than at 8,000, in all 14 families and one added.
- Planted, each alone, each red in the counting test: a rescan from the start per character of a link target; a slice per marker; nested repetition after an address; `[...]+$` after an address; a copy of the blocks so far per heading; a walk over them per heading; a link label that reaches past the next bracket; emphasis that reaches past the next marker; a U+2028 left in a heading of spaces (red only in the added family).

## Item 2: the last answer after a refused read (order 528)

State: built, first review "accept with points", the points repaired, second look under way. Open: K6 before and after, browser suites, `pnpm verify`.

- Reproduced (red on main): useRecords, useLabels, usePeople, useComputed, useDataSourceRows, the search box; the blocks list, board and calendar draw the old rows, a list draws refused labels. useRecord, useTotals and useTimeline keep the data too, but the detail and figure blocks draw none of it. TUI10's reading holds everywhere.
- Repair: `followRefusals` in `packages/runtime/src/data/cache.ts`.
- First review: 13 plants red, 14 green; three medium points (flicker between error and loading, relatives kept when their new read fails, an answer under way trusted). Repaired, each with a test; 17 plants of the builder on top, all red but one that changes nothing.
