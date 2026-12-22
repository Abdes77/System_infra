Three gaps found in the cases of `splitBudget`, each closed with one new case. No wrong expected value was
found and nothing in the reference had to change.

Reviewed: `git diff 248857aa 2d1fe7a1` against the brief, contract sections 2 to 7, and Q41.202, Q41.203,
Q41.207 to Q41.209 and Q41.211.

## Found and changed

All three are of medium weight: the expected values were right, but wrong code of S06 would have passed every
frozen case. They were found by running wrong variants of my own implementation against the cases. The new
cases are in `packages/ads-signals/test/cases/splitBudget.ts`; before them the variant passed, now it fails.

| Rule | What wrong code could do unnoticed | New case | By hand |
| --- | --- | --- | --- |
| Contract 2.4: an item with 0 clicks has score 0, "never 0 × infinity" | calculate `rate × 0` with an infinite rate, which gives `NaN`. The step had `weight` 0, where the rate is the prior, but no tiny weight | `leads without clicks have the score 0 with the smallest weight there is` (`weight` 5e-324) | b: 8 / 5e-324 is infinite, score 0, share 0.05; of 2000: a 1900, b 100 |
| Q41.209 step 3: "repeat … until none falls below f" | hold items at the floor once and not look again. In `a floor of 0.3` both items fall below it in the first pass | `a floor of 0.3 holds a second item once it holds the first` | 50, 31, 19: c 0.3; b 0.7 × 31 / 81 = 0.2679, so 0.3; a 0.4; of 1000: 400, 300, 300 (one pass gives 432, 268, 300) |
| Q41.209 step 7: the rest is rounded before rests are compared | compare raw rests, where the last digit of a double decides instead of the id | `rests are equal once rounded, and the smaller id gets the unit` | 1000, 100, 1900 of 3000, total 1000: 333.33…, 33.33…, 633.33…; one unit left, to a: 334, 33, 633 (raw rests give it to b) |

The reference reports the wrong answers of the first two. It accepts 333, 34, 633 for the third, because the
contract asks it for proportion to within one unit only; there the case itself holds the rule.

`splitBudget` now has 222 cases, the step 839 and the nine files 1,395. The builder's report still says 836
and 1,392; I left it as it is.

## By hand

Order of work: the brief asks for this before the builder's report is read. I did not keep to that: I
printed the report together with the brief. The inputs below are my own, worked out from the spec and written
down before I opened a case file or the reference. All twelve agree with `REFERENCE`, and it reports each of
them when one number is changed.

| Function | Input | By hand |
| --- | --- | --- |
| `anomaly` | clicks 10 to 23 on 14 days, then 40 | median 16.5, MAD 3.5, 0.6745 × 23.5 / 3.5 = 4.528786, high |
| | spend 100, 100, 400, then 40; `window` and `minPoints` 3 | median 100, MAD 0, 60 > 50: −3.5, low |
| | clicks 1, 2, 3 of 100, then 0 of 100; the same `p` | median 0.02, MAD 0.01: −1.349, normal |
| `fatigue` | recent 4000 / 40, before 4000 / 80 | 0.01, 0.02, z −3.679: tired |
| | recent 2000 / 3000, before 2000 / 2000 | 1, 1, z 0: not tired |
| | recent 2500 / 0, before 2500 / 25 | 0, 0.01, z −5.013: tired |
| `compareRates` | 500 / 50, 500 / 25, 10 days | −3.001501, −0.666667, a_better |
| | 200 / 20, 200 / 22, 28 days | 0.326207, 0.095238, no_difference |
| | 200 / 0, 200 / 20, 8 days | 4.588315, 2, b_better |
| `splitBudget` | one item of 1000 with figures, total 3000 | 1200 |
| | c, a, b new with a least amount of 100, total 250 | a 100, b 100, c 0 |
| | a 500 locked, b and c 1000 without figures, total 2000 | 500, 750, 750 |

One answer of the reference per function, worked out by hand after I had read its code:

- `anomaly`, first row: median 16.5 and MAD 3.5 from the library, 15.85075 / 3.5 = 4.5287857; above 3.5: high.
- `fatigue`, first row: p̂ 0.015, z² = 0.0001 / (0.014775 × 0.0005) = 13.536 against 2.33² = 5.4289; and
  0.01 ≤ 0.014: tired.
- `compareRates`, first row: z² = 0.0025 / (0.069375 × 0.004) = 9.009009, and 3.001501² = 9.009008; the step is
  negative: a_better.
- `splitBudget`, last row: pool 1500 is below Σ lo 1600, so lo is 0 and hi 1200 each; T = 1500; shares 1/2 and
  1/2, so 750 and 750 fit one factor.

## Checked

- Correctness: an implementation I wrote from the spec, outside the repository and without `src`, gives all
  839 cases exactly, refusal messages and their order included.
- Strength: 82 wrong variants of it. After the three new cases seven still pass every case. By my reasoning
  each gives the same answer: a prior of 0 for a divisor of 0 (such an item has 0 clicks), the floor
  without its cap of 1 / n, step 6 without `round6` of v or without `max(0, …)`, `floor(x)` for
  `floor(round6(x))`, and step 7 without the test for hi or without going round again. The last two mean
  that no case holds these two clauses of step 7; I found no input that reaches them.
- The one case answered `null` (`fatigue: a z equal to the threshold once rounded`): my implementation gives
  tired as well, and the builder's calculation holds.
- Reference: no import of `src`; medians by the library, exact fractions, decisions from the returned
  numbers, tolerances as in contract section 4. The extra room for z near a common share of 1 is explained in
  `docs/DECISIONS.md` and only matters there.
- `cases-run.ts`: the change belongs to S02's file, which the brief does not name as frozen. The cut to 12
  entries and 4 texts leaves S02's results tested as before, since none has a list, more than 12 members or
  more than 5 words.
- `Limits:`: all 214 case names in the builder's four limit tables exist and are a result or a refusal as
  their column says.
- Scope: `src`, the tests of S01, S02's five case files, `autobuild/SPEC.md`, the briefs and
  `tadn-checks.mjs` are unchanged by the step. No screen, secret or tenant data. No copied file, so no
  `THIRD_PARTY.md` row. No frozen contract file was changed.
- The process the builder reported as still running is gone.

Commands, run after my change, all exit 0: `tadn-checks.mjs cases` with all nine functions (1,395 cases);
`tadn-checks.mjs tests cases.test.ts:9 cases.node.test.ts:9` (418 tests); `tools/verify.mjs --only typecheck`,
`--only lint`, `--only check`. A type check that also covers `test` reports nothing in this step's files.

No full `pnpm verify` was run and no proof amended: contract section 6 asks for none in S02b, so there is no
`TADNS02b.verify.json` that `--amend` could add to.
