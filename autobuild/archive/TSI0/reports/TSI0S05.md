STATUS: DONE

Built: `src/harm.ts`, `src/tenants.ts`, `src/split.ts`, new `src/student.ts` (Student's t, and the logarithm of the gamma function that `split.ts` uses too); `test/reference.ts` and the three tests. No case is wrong; none was changed.

## Done when

1. **Tests and cases.** Run in the main tree, where S03 and S04 are built:
   `node autobuild/steps/tsi0-checks.mjs tests cases/harm.run cases/tenants.run cases/split.run harm tenants split cases/define.run cases/content.run cases/limits.run cases/choose.run define content limits choose pure surface`
   -> `Test Files 16 passed (16)`, `Tests 606 passed (606)`, `tsi0 tests ok`. No case file differs from HEAD.
2. **`test/harm.test.ts`.** `harmByUnits` of `test/reference.ts` goes unit by unit and imports nothing. 600 generated trials (200 for each of the three types, seed fixed, 1 to 4 stages, both directions; the test checks that all 8 pairs of stage count and direction came up). `H`, `L` and `s` (from the answer: `(H - L) / root`) agree to 1e-9 relative plus 1e-13 absolute; the absolute part is for an `H` that is zero but for rounding. Trials with `s` below 1e-3 are drawn again.
   **Corrected after the first report:** `fc.assert` of fast-check 5.0.1 answers a promise (its typings: "Has to be awaited"), and `harm.test.ts` and `tenants.test.ts` did not await it. Both do now. Proof, with the expected answer of both properties turned round for one run and then put back: awaited, all 4 property tests fail by themselves with `Property failed after 1 tests` and a counterexample. Not awaited, the failures were 4 unhandled rejections outside their tests; the 4 tests went red only through the counts checked after the property, which a failure late in the run could have passed. With the true properties all 23 tests of the two files pass.
3. **Paper: reached** (arXiv 2103.06476v9, the PDF).
   - Proposition B.1, the one-sided lower bound: `mean - s * sqrt(2(t r^2 + 1) / (t^2 r^2) * ln(1 + sqrt(t r^2 + 1) / (2a)))`. The same as `L`.
   - Equation 50: `r(t*) = sqrt((-2 ln a + ln(-2 ln a + 1)) / t*)`; footnote 11 says to put `2a` for `a` in the one-sided form. The same as `r` with `t* = 500`. It is the paper's closed approximation, not the exact Lambert W solution (49).
   - Theorem 2.2 divides the variance by `t`, as plan P12 says.
4. **`test/tenants.test.ts`.** The eight printed points give `0.0100`. `studentAbove` also agrees to 1e-9 with a numeric area under the curve for 4 to 5,000 degrees of freedom, whole or not, and 300 generated comparisons of `harmOfTenants` with a Welch test on that area. `tenantsOnNew` never falls from stage to stage for any total from 134 to 5,000.
5. **`test/split.test.ts`.** Exact `BigInt` fractions: every count up to 60 units at eleven shares (largest distance below 1e-12), six points from 1,000 to 10,000 units (two at 10,000) to 1e-9, and the whole table 0 to 200 for 5, 15, 50 and 90 %, each value the least one. The slowest single `it` of the three files took about 0.3 s.
6. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0, run again in the main tree after the correction. Lint shows warnings about unused parameters in `order.ts`, `return.ts` and `stages.ts`, which S06 builds.

Speed, measured once by hand: `splitByChance` 0.15 to 0.18 microseconds with small counts, 1.0 with 10,000 units; `splitLeast` under 0.5 ms for 5 % and 90 %.

## For the review of S06

- `splitByChance` is rounded to 15 decimals, so `splitByChance(3, 0, 0.1)` is 0.001 and `<= 0.001` in `shouldReturn` agrees with `splitLeast`. A probability below 5e-16 is 0.
- `harm` checks `nonZero` before it counts units, so a ratio without it throws also when there are too few units.

Deviations:
- `harm` takes a sum of `h` below 1e-12 of what it was made of as 0, and `harmOfTenants` a difference of means below 1e-12 of the larger mean as none. The formula does not say this. Without it, units that are all exactly like the mean could be "worse" through rounding alone. Recorded in `docs/DECISIONS.md`.
- `harmOfTenants` throws `TypeError` for a change that is not finite, `tenantsOnNew` for a total that is not a whole number from 0; the brief names no answer. Recorded in `docs/DECISIONS.md`.
- Existing code: I did not search npm. The brief says no package has the bound, and `test/surface.test.ts` allows this package no dependency. Nothing was copied.

Skipped: the full `pnpm verify`, as the brief says. No live check belongs to this step.
