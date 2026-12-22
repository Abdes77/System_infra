# Review of TADNS08

One problem found and repaired, in the independent source. No fault found in `src`; no file of `src` was changed by the review.

## Found and changed

1. **SHOULD, `test/reference.ts`, `scores` (anomaly): the repair of this step made the reference refuse right answers.** It counted all points from the lowest one. When that one is small and has parts, and the others are large and close together, every subtraction is rounded, and the score of the reference is wrong. The version before this step was right for these inputs when the number of points is odd.
   - Example (B = 2^39 + 2, u = 2^-13): points u/2, B, B + u, B + 2u, B + 3u and x = B + 4u. The median is B + u, MAD is u, so the score is 0.6745 × 3 = 2.0235, which `src` returns. The reference asked for 1.349.
   - Of 20,804 random inputs of this kind, with the exact answer worked out in `bigint` fractions, `src` was right every time and the reference refused 69 right answers.
   - Repaired: the distances are taken from the median as a double, and then from the median of those distances. It still uses `median` and `medianAbsoluteDeviation` of the library. The same run now gives 0 refusals (20,815 inputs).
   - New case "very many leads beside a day with a small part of one" in `test/cases/anomaly.ts`. It fails with the reference as this step left it.

`Corrected:` `test/reference.ts`, `anomaly`, with the calculation above. No expected value changed, and the golden file is unchanged by the review.

## Reference:

Compared with the first version (`180d3efa`), with `2d1fe7a1`, and with this step's commit.
- `2d1fe7a1` adds the last four functions. In the first five it only moves shared parts (`rounded`, `between`) into functions of their own.
- S03 to S07 did not change the file.
- S08 changed two places. The room for lost digits in z now holds only for hits in parts, which is stricter. The anomaly score is the place repaired above.
- No check became looser and no answer turned into `null`.

## Checked without a find

- `rates.ts`, `pacing.ts` and `waste.ts` line by line against Q41.204 to Q41.206: formulas, order of the operations in `waste`, `<` and `>` at the thresholds, rounding on both sides, a limit of 0, order of the checks.
- `LIFT`: it cancels out in all three places. The largest value in `splitBudget` stays near 10^271, below overflow. 1,000 items at 10^12 with five floors, fractions of 5e-324 among them, add up to the total.
- `compareRates`: 100,000 random pairs against exact fractions, very small and nearly full shares included, and each pair swapped: 0 differences. Pairs whose pooled share is 0 as a double were left out; they give 0, as contract section 2, point 2 says.
- `smoothedRate`: 100,000 random inputs, fractions near 0 included, against exact fractions: 0 differences.
- Cases: the step removed or changed no case line. The two changed golden digests are both `anomaly`, with a decision line.
- Contract, `src/types.ts`, `src/index.ts`, `package.json`, `autobuild/SPEC.md` and `tadn-checks.mjs`: not touched by the step. No frozen contract file changed. Nothing copied, so no row in `THIRD_PARTY.md` is due.

## Seen and left

- `test/source.test.ts` goes further than the spec asks (`let` and `var`) by refusing constants that start empty. It does not see every such form: from reading, not from a run, `new Map<string, () => void>()` and a second constant in one `const` pass. `src` has neither.

## Commands

- `tadn-checks.mjs`: `package`, `round6`, `tables` (102 rows), `cases` (1,415), `golden` (90 digests), `exports`, `files TADNS08`: ok.
- The `tests` command of the plan with 25 files: ok, 3,563 tests.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `tadn-checks.mjs proof TADNS08 --amend`: ok, 3,563 package tests; `report TADNS08` with its labels: ok after it.
- No full `pnpm verify` was run: contract section 6 asks a reviewer for the amended proof when only files of this package changed, and none of the generated or timed tests it names did.
