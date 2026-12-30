# Review of TIP1S04 · Patterns and check digits by name

Two problems found, both fixed. Neither made an answer of the matcher wrong.

## Found and changed

1. **`CompiledPattern` was not frozen all the way (moderate).** The brief asks for frozen plain data. For a literal outside a class (`A`, `Å{0,2}`) the inner pair `[from, to]` was left open: after `parsePattern('A').places[0].ranges[0][0] = 0` the pattern `A` also accepted `1`. The test looked only at a pattern made of a class, whose pairs were frozen.
   - `packages/industry-packs/src/pattern.ts`: one helper `rangeOf` makes and freezes every pair.
   - `packages/industry-packs/test/pattern.test.ts`: the case `pattern ok: the answer is frozen plain data without a function` now also takes `A` and `Å{0,2}7`. It fails on the builder's code and passes now.
2. **The stated work bound and the step counter left out the ranges of a class (minor).** The comment said two passes over the places; each reached place also looks at up to all ranges of its class (92 for `[B…BA]{0,64}`). The work is still linear in the value, but the test counted places only and could not see this part.
   - `packages/industry-packs/src/pattern.ts`: the comment names the real bound, and `matchCounted` counts each range it looks at too.
   - `packages/industry-packs/test/pattern-random.test.ts`: two more worst patterns, whose classes are read to their last range. The absolute bound was 4n × places and is now 4n × (places + ranges of all places), because the counter counts more. The comparison of n with 4n (at most 5 times) is unchanged.

## Checked, no change needed

- Grammar against the brief: `^` and `$` only at the ends, classes, ranges, counts, least length 64, 100 characters by `length`, reading by code points, letters beyond 16 bits, half surrogates.
- Matcher: no backtracking, optional places, end of the value, values longer than the longest.
- No regular expression made of a text in `src`; `isCheckName` with `constructor`, `__proto__` and values that are no text.
- The naive matcher of the test is independent of the source; the random values that almost fit are of both kinds; `RegExp` only confirms patterns with at most two variable items on values of at most 20 characters.
- Exports of `src/index.ts`, neutral words, DECISIONS lines; no frozen path and no frozen contract file changed; nothing copied, so no `THIRD_PARTY.md` row.

## Checks run after the changes

All commands of the step's `checks` in `autobuild/plan.json` exit 0: typecheck, lint, check, the package's tests (126 passed, every label counted), browser bundle, exports, grep, and the lines of the report, DECISIONS and the verify log.

The full `pnpm verify` was not run again, as the brief tells the reviewer. The `Verify: exit 0` in the builder's report and the log is therefore of the code before these two changes.
