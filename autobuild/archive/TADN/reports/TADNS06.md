STATUS: DONE

# TADNS06: Budget split

`splitBudget` (`packages/ads-signals/src/split.ts`) is built and exported from `src/index.ts`, one function per
step of Q41.209. Every case of `test/cases/splitBudget.ts` and 10,000 generated splits pass under happy-dom and
node. No frozen case, `types.ts`, `defaults.ts`, `reference.ts` or function of another step was changed.

## Done when

- `node autobuild/steps/tadn-checks.mjs tables splitBudget`: `tadn-checks tables: ok, 19 rows of the spec`, exit 0.
- `node autobuild/steps/tadn-checks.mjs exports DEFAULTS splitBudget`: `tadn-checks exports: ok, 10 runtime exports`,
  exit 0.
- `node autobuild/steps/tadn-checks.mjs tests split.test.ts:45 split.node.test.ts:45`:
  `tadn-checks tests: ok, 3372 tests of packages/ads-signals`, exit 0. 246 tests in each of the two files.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The typecheck phase can answer
  from turbo's cache, so `tsc --noEmit` was run in the package itself too: exit 0.
- `docs/DECISIONS.md`: eight `- TADNS06:` lines, among them the five subjects of the brief (contract section 2,
  points 4 and 5 as two lines).
- The lines `Rule 14:`, `Corrected:`, `Splits:` and `Time:` are below.
- Full `pnpm verify`, run once in the background to its end, then `proof TADNS06`:
  `tadn-checks proof: ok, 53810 tests in 1428 files, autobuild/reports/TADNS06.verify.json written`.

Verify: exit 0 in 1022 s
53810 tests passed, 46 skipped, 0 failed; 1428 test files, of which 26 skipped. No test of this package is skipped.

Splits: seeds 4106 to 4125 (one per block of 500), 10,000 splits, 0 broken promises, 0 disagreements with `REFERENCE.splitBudget`; locked 4200, not enough money 2859, item dropped to 0 1475, floor applied 1688, nothing to learn from 1582, held at hi 2176, held at lo 1604, units left over 1248, proportion compared by the reference 426

How two of these are counted: "floor applied" counts a split where one item sits at the floor and another above it,
so splits that end with all items at an even floor are left out. "Proportion compared" counts only splits where
at least two items lie strictly inside their bounds, the ones where a wrong proportion could show; the
reference runs on all 10,000.

Time: one call with 1,000 items, by hand under node: 2.7 to 7.0 ms over six inputs (random figures, steeply falling scores for the floor and upper-bound rounds, half the items dropped). A block of 500 generated splits took about 0.06 to 0.13 s.

Rule 14: T17PS04 searched on 21 December 2026 (docs/DECISIONS.md): the npm packages for largest remainders
(`largest-remainder`, `largest-remainder-round`, `hare-niemeyer`) know no minimum, maximum or locked part, and `src`
may import nothing. So own code. No further search, no copied file.

Corrected: none

## Tests beyond the cases (both environments)

- The generated splits: the promises are judged in `test/split-run.ts` with bounds and sums written out again
  there (only `round6` and `compareText` come from `src`); shuffled items must give the same answer.
- The judge itself is tested: it reports a wrong sum, a crossed bound, a changed locked item, a part of a unit,
  `-0` and a wrong order.
- 1,000 items with totals of 10^12 and 10^12 - 1, for a largest shift of 0, 0.2 and 1.
- New objects each time; items and `p` stay as they were.

By hand, not kept: ten deliberate mistakes put into `split.ts` one at a time, run against `split.node.test.ts`.
Eight made tests fail and one (no mean score for items without figures) made the run hang until its time limit.
One passed unnoticed: leaving out "skipping an item already at hi" in step 7. An item at hi has a rest of 0 and
comes last, so the rule only matters when rounding errors leave more units than there are items with a rest;
no input that does so was found. The rule is built as the spec says, but no test proves it.

Deviations:
- "Seed printed": 20 seeds (4106 to 4125) instead of one, so that each test of 500 can run alone. The run prints them.
- `partsOf` (steps 2 to 6) is exported from `src/split.ts`, not from the package: the test needs the unrounded amounts
  and shares to count two of the branches.

Skipped: none. No live check, screen or key belongs to this step.
