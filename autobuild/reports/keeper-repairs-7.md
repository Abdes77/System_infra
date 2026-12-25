# Keeper's repairs 7 (chain C)

Branch `claude/keeper-repairs-7-c`, from main fccd63fb6.

## Item 1: the linear-time test of the answer text

State: built, waits for its independent review.

- Counted, not timed (`packages/blocks/test/chat/work.ts`): own source run, steps of matching, characters in built-in methods. Same figures in every run. No product file changed.
- The parser had no fault: per character the work at 64,000 characters is never more than at 8,000, in all 14 families and one added.
- Planted, each alone, each red in the counting test: a rescan from the start per character of a link target; a slice per marker; nested repetition after an address; `[...]+$` after an address; a copy of the blocks so far per heading; a walk over them per heading; a link label that reaches past the next bracket; emphasis that reaches past the next marker; a U+2028 left in a heading of spaces (red only in the added family).

## Item 2: the last answer after a refused read (order 528)

State: half done. In place: `followRefusals` in `packages/runtime/src/data/cache.ts` (what the server refuses leaves the query cache in that tick, with what was read about the same thing), its tests `packages/runtime/test/data/after-refusal.test.tsx` (54 of 86 red on main). Open: two cases of `totals-stored.test.tsx`, blocks and search on screen, K6, the independent review, the checks.
