# Review of TADNS06: Budget split

One problem found and fixed. No frozen contract file changed.

## Found and changed

1. **Medium: with 20 or more campaigns and too little money, the wrong campaigns could be paused.**
   When the floor is 1 / number of items or more, every share is exactly that even part, so step 5 of Q41.209 must leave
   out the larger `id` first. The floor loop worked the last shares out as `1 - f × (number fixed)`, which can differ
   from f in the last digit, and that digit then decided who gets 0. With the default floor of 0.05 this concerns
   every split of 20 or more unlocked items with something to learn from.
   Measured with a throw-away script: 20,000 splits of 20 to 30 items, default parameters, too little money for
   every minimum: 5,476 left out other items than the spec says; 0 after the fix. The generated splits did not show it,
   because they check the promises (bounds, sums), and the reference works out shares for up to 4 items only and lets
   shares that close change places.
   - `packages/ads-signals/src/split.ts`: `sharesOf` returns the even parts directly in that case.
   - `packages/ads-signals/test/split-run.ts`: a test with 20, 24, 25 and 34 items in both environments. It fails with
     the old code (run under node) and passes with the new one.
   - `docs/DECISIONS.md`: one `- TADNS06 (review):` line.

The `Splits:` line of the builder's report is now: seeds 4106 to 4125, 10,000 splits, 0 broken promises; locked 4200,
not enough money 2859, item dropped to 0 1475, floor applied 1538, nothing to learn from 1582, held at hi 2177, held at
lo 1603, units left over 1249, proportion compared by the reference 426.

## Checked without a finding

- `split.ts` read against Q41.202, Q41.203, Q41.209 and contract sections 1 to 3: order and paths of the refusals, sorting
  before sums, the places of `round6`, ends of the loops, `-0`, inputs unchanged.
- A second implementation of steps 1 to 7 in exact `bigint` fractions (throw-away) against 29,703 generated splits of
  up to 12 items. Before the fix 19 differed by more than one unit and 21 by one unit. With the fix, tried on a copy of
  `src` with the same change, one differs, by one unit; I did not trace that one, a rounding tie is likely.
- 60 splits of 1,000 items with extreme figures (5e-324 leads, amounts and weights up to 10^12, largest shift near 0 and
  1): never above the total, no result between 0 and its minimum, all whole, slowest call about 3 ms.
- "Skipping an item already at hi" in step 7, which the builder's report calls unproven: the units left never outnumber
  the items with a rest above 0 while the rounding error of the sum stays below 1, and such items are below hi. So
  it is a safeguard that valid input should not reach; it stays, without a test.
- The tests: they assert what the brief asks, with bounds written out again; every branch count is above 0. No test was
  weakened, and the step changed no frozen case, `tadn-checks.mjs` or `autobuild/SPEC.md`.
- `docs/DECISIONS.md` has every line the brief names. No secret, dependency, copied file or stub.

## Commands run after the last change to the package

- Full `pnpm verify` (needed because `split-run.ts` changed): exit 0 in 905 s; 53,812 tests passed, 46 skipped, 0 failed.
- `node autobuild/steps/tadn-checks.mjs proof TADNS06`: exit 0, `TADNS06.verify.json` written anew by the tool.
- `tadn-checks.mjs tables splitBudget`, `exports DEFAULTS splitBudget` and `tests split.test.ts:45 split.node.test.ts:45`
  (3,374 tests of the package): exit 0 each.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
