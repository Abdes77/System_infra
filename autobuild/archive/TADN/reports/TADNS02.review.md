No changes needed.

Reviewed: `git diff 7b5e1e7b 180d3efa` against the brief, contract sections 2 to 7, and Q41.202 to
Q41.206 and Q41.211. No file was changed by this review apart from this report.

By hand:

Order of work: the brief asks for this before the builder's report is read. I did not keep to that: I
printed the builder's report together with the brief, so I had seen it first. The inputs below are my
own and were worked out from the spec's formulas by a short Python script (exact fractions; Poisson terms with 50 digits)
before I opened the case files or the reference. None of them is in a table of the spec or in a case file.

| Function | Input | By hand | `REFERENCE` |
| --- | --- | --- | --- |
| `totals` | rows 2024-03-01 {10, 20, 3, 0.25, 0.5, 7}, 2024-02-28 {100 each}, 2024-02-29 {1, 2, 3, 0.5, 0, 1}; 2024-02-29 to 2024-03-01 | days 2; 11, 22, 6, 0.75, 0.5, 8 | agrees |
| | the same rows, 2024-02-28 to 2024-02-28 | days 1; 100 each | agrees |
| | the same rows, 2024-03-02 to 2024-12-31 | all 0 | agrees |
| `rates` | spend 1000, impressions 300, clicks 7, leads 2, customers 3, value 2500 | 0.023333; 0.285714; 1.5; 142.857143; 500; 333.333333; 2.5 | agrees |
| | 0, 7, 9, 0.75, 0.25, 5 | 1.285714; 0.083333; 0.333333; 0; 0; 0; null | agrees |
| | 999999, 13, 0, 1.5, 0, 1 | 0; null; 0; null; 666666; null; 0.000001 | agrees |
| `smoothedRate` | (2, 17, 0.11, 30) = 5.3 / 47 | 0.112766 | agrees |
| | (0.5, 3, 0.2, 7) = 1.9 / 10 | 0.19 | agrees |
| | (9, 4, 1.5, 0.25) = 9.375 / 4.25 | 2.205882 | agrees |
| `pacing` | 100000, 45000, 13, 29, 3500 | 44827.586207; 1.003846; 101000; 3437; on_course | agrees |
| | 7777, 7000, 28, 30, 111 | 7258.533333; 0.964382; 7222; 388; on_course | agrees |
| | 31000, 10999, 11, 31, 0 | 11000; 0.999909; 10999; 1000; on_course | agrees |
| `waste` | 9000, 2, 1000, defaults: 25 e^-6 | 6; 0.061969; no | agrees |
| | 3100, 1.99, 2500, tolerance 2: 1.62 e^-0.62 | 0.62; 0.87147; no | agrees |
| | 123, 1, 9000, defaults (exact-fraction branch) | 0.009111; 0.999959; no | agrees |
| | 40000, 14, 1300, tolerance 1.25 | 24.615385; 0.014888; yes | agrees |

A wrong answer for the first `waste` row (0.06197, yes) is reported for both the probability and the state.

Checked:

- Correctness of the cases: an implementation I wrote from the spec's formulas, outside the repository and
  on top of the argument checks of `src/check.ts`, gives all 556 cases exactly, refusal messages included.
- Strength of the cases: 28 wrong variants of that implementation (range ends left out, unsorted rows,
  rounding in between, unrounded thresholds or probability, `<=` for `<`, days counted wrongly, ceil or
  round for floor, leads rounded instead of cut, a series started from e^-λ, an early stop of the sum, and
  others) were run; every one fails at least one case.
- The four `waste` cases the reference leaves open: a sum with 40 digits gives 0.500714887, 0.049904029
  and 0.050007148 for the first three, as in the cases; the fourth is e^(-2 × 10^12), which is 0. The two
  cases at λ = 10^5 give 0.500841043 and 0.048823215, also as in the cases.
- `Limits:` in the builder's report: all 136 case names in its tables exist and are a result or a refusal
  as the column says.
- Reference: imports nothing of `src`; exact fractions, the threshold for a quotient that is not finite,
  the tolerances and the `null` answers follow contract section 4.
- `random.ts`: the same `mulberry32` as `packages/tax`, and only the operations section 5 allows.
  `random.ts`, `reference.ts`, `cases-run.ts` and the case files load in plain node.
- Scope: `src`, S01's tests, `autobuild/steps`, `autobuild/SPEC.md`, `package.json` and the lockfile are
  unchanged by the step. No screen, secret or tenant data is involved. No file from outside the repository
  was added, so no `THIRD_PARTY.md` row is needed. No frozen contract file was changed.

Commands, all exit 0: `tadn-checks.mjs cases totals rates smoothedRate pacing waste` (556 cases);
`tadn-checks.mjs tests cases.test.ts:5 cases.node.test.ts:5` (368 tests); `tools/verify.mjs --only typecheck`,
`--only lint`, `--only check`. No full `pnpm verify` was run and no proof amended (contract section 6: S02
needs none, and nothing was changed).

Note, no fault: the names of the cases answered `null` are printed with vitest's default reporter, which
`pnpm verify` uses. When vitest detects an AI agent its own short reporter hides the output of passing
tests; add `--reporter=default` to see them.
