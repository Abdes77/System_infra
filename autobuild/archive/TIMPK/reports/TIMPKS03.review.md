# TIMPKS03 · review

Three wrong readings found and fixed. No frozen contract file was changed, by the step or by this review.

## Found and fixed

1. **Medium: signed decimals became `phone`.** The builder kept `0.9134567` out of `phone`, but only without a sign.
   `-0.1277583` or `(0.1277583)` still fitted R12 (one leading zero, 8 digits), so a column of such longitudes or rates was a
   telephone column. A cell that reads as a decimal number (`readDecimal`) is now never a telephone number.
2. **Medium: dates became `phone`.** A column with dates in two shapes (`05/06/2024`, `05-06-2024`), or with a date no calendar
   has (`0999-01-01`, named by the builder), fitted R12 as well. Cells written as a date with a four-digit year no longer count. The
   condition on the fixtures' telephone columns excludes dates too, so R12 is corrected, not the fixtures.
3. **Medium: article codes became `money`.** `TOP-1041`, `CUP-1042` (named by the builder) were amounts of -1041. When 95 % of the
   cells are three capitals, `-` and a whole number, the column is not `money`. The fixtures' own mark condition (`[A-Z]{3}(?!-)`)
   says the same. `USD-5.00`, and `USD-6` among other amounts, stay amounts. `splitMark` is unchanged, so TIMPKS07 is not affected.

Changed: `packages/intake/src/detect.ts`; six new cases in `packages/intake/test/detect-run.ts` (R11 three, R12 three), which run in
both environments; two lines at the end of `docs/DECISIONS.md`. No existing test was changed.

Rule finding: R12: a cell that reads as a decimal number, or is written as a date with a four-digit year, is no telephone number.
Rule finding: R11: a column of which 95 % of the cells are `AAA-<whole number>` is not `money`, also when AAA is an ISO code.

## Confirmed

- The builder's three deviations (a sign before the mark, `0.9134567`, one-digit hours) and the reading of `reads` as the cells the
  one given format reads: sound, each with a decision line and a test.
- R1 to R14 against the code, `isPossible()` for `+` from the TIMPKS02 review, length limits before patterns, the pattern run times,
  and the tests: they assert kind, format and confidence, and the date shapes are really compared with `date-fns`.
- The held-out fixtures were not opened.

## Left as the rules say

- Distinct dates in two shapes are now `identifier` (R13 allows digits with `/`, `-` and `.`), repeated ones `text`.
- `02134-1234` (an American postal code with a leading zero) is `phone` by R12.
- A no-break space before `AM`/`PM` (U+202F, as newer JavaScript engines write it) is not read by R9; such a column is `text`. No fixture
  has it. If it is wanted, TIMPKS07 must read it as well.

## Checks run after the changes

All checks of the step in the plan pass: typecheck, lint, check, `pnpm test packages/intake/` (486 tests), 201 tests in each of the two
`detect` files, 32 in `shapes.test.ts`, the browser bundle. `KIMP2a 100 % (606 of 606), held-out 100 %`.
The full `pnpm verify` was not run again, as the brief tells the reviewer; the builder's `exit 0` is from before these changes.
