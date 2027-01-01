STATUS: DONE

# TIMPKS03 · Column profiles

KIMP2a: 100 % (606 of 606 columns), held-out 100 % (218 columns)
Verify: exit 0
Verify time: 1587 s
Time: 200 columns by 1,000 rows (`performance.now()` in a throwaway script, node): 387 ms for a mix of ten kinds; the slowest
single kind, 200 columns of international telephone numbers, 1,156 ms (aim under 3 s).
Fixture findings: none

## Done when

1. **`pnpm verify` exits 0**: run in full, in the background, as the last thing after all changes to code and documents. End of
   `.tmp/timpk-verify.log`: `verify: pnpm test ok in 1586.8 s`, `verify: ok in 1587.0 s`, `exit 0`;
   1,363 test files passed, 26 skipped; 50,640 tests passed, 46 skipped. No test of this step is skipped.
2. **Same cases in both environments**: `detect.test.ts` (happy-dom) and `detect.node.test.ts` (node) both register
   `detect-run.ts`; each test asserts its environment. The step's label checks: `195 tests passed, every label counted` for each
   of the two files. Titles per rule: R1 7, R2 6, R3 2, R4 8, R5 11, R6 12, R7 23, R8 10, R9 16, R10 32, R11 20, R12 17, R13 17,
   R14 13.
3. **`kpi-kinds.test.ts`**: `2 tests passed`; it prints `KIMP2a 100 % (606 of 606), held-out 100 %` and no miss, and asserts
   `LIMITS.kinds` for both. `kindFailures(detectColumns)` through `tsx` exits 0.
   **`shapes.test.ts`**: `32 tests passed`, 25 of them `shape: …` (the 22 date shapes of R7, the 3 joiners of R9), each on at
   least 40 texts against `date-fns` `parse`, both ways (what one refuses the other refuses).
4. **The same table twice gives equal profiles**: test `the same table twice gives equal profiles and stays as it was`. Time
   above.

The other checks of the step (typecheck, lint, check, `pnpm test packages/intake/` with 474 tests, the browser bundle with
esbuild, the file list) exit 0. The two checks that read this report could not be run before it was written.

## Deviations:

Three readings go beyond the letter of a rule; each has a line in `docs/DECISIONS.md` and a test:

- **R11**: a sign or an opening bracket may stand before the mark (`-£5.00`, `($5.50)`, `(5.00 €)`). The rule only names a mark
  before or after the number; spreadsheets write negative amounts this way.
- **R12**: a cell like `0.9134567` is not a telephone number. By the letter (one leading zero, 8 digits, dots allowed) it would
  be, and a column of rates would become `phone`. R13 says that decimals are numbers.
- **R9**: an hour of one digit reads (`9:05`), as `date-fns` reads `HH`; a fraction may start with a comma.

Choice where the rules were open: for dates and numbers `reads` counts the cells the one given format reads, not the cells some
format reads. A column half `2024-06-05`, half `5 Jun 2024` is therefore no `date`.

The rule finding of TIMPKS02's review is applied: with `+`, `isPossible()` is enough; with `00`, `isValid()` is needed.
`Rule changed:` none.

For the reviewer, two places where the rules were kept although the answer looks wrong. No fixture shows either:

- R11 before R13: codes whose three letters happen to be a currency, `TOP-1041`, `TOP-1042` (Tongan paʻanga), are `money`
  (amount -1041). The fixtures' own condition for a mark excludes capitals directly followed by `-`.
- R12: a row of digits and `-` with one leading zero, such as the impossible date `0999-01-01`, is `phone`.

## Used:

No package was added. Generic parts come from what is installed: `libphonenumber-js` (telephone numbers) and `isCurrency` of
`@erp/money`; `date-fns` and `@date-fns/utc` only in the tests, as the brief asks. No registry search: the brief prescribes
own readers for dates and numbers, because of their cost and because `format` must name the pattern that reads.

## Skipped:

None. No live check belongs to this step; no screen was left out.
