# TADNS02 · Expected values, first half: totals, rates, pacing, waste

## Outcome

Before any function exists, the expected answers of `totals`, `rates`, `smoothedRate`, `pacing` and
`waste` are written down as data and checked against an independent calculation. The steps that write
the functions may not edit the case files, so a wrong formula cannot be made to pass by adjusting its
test. The case runner, the seeded generator and the shape of the reference are built here too; S02b
follows them. No function of `src` is called, and no test is left failing or skipped.

## Read

- autobuild/SPEC.md: Q41.202 to Q41.206, Q41.211
- autobuild/steps/TADN-contract.md (all; section 4 is what you build, sections 2 and 3 say what is
  expected where the spec is silent)
- packages/tax/test/calc-generate.ts lines 1 to 45 (`mulberry32`); packages/purchasing/test/fraction.ts
- packages/ads-signals/node_modules/simple-statistics/index.d.ts, the part on `poissonDistribution`

## Owns

- packages/ads-signals/test/cases/types.ts and the five case files, test/cases-run.ts, test/reference.ts,
  test/random.ts, test/cases.test.ts, test/cases.node.test.ts
- docs/DECISIONS.md (`- TADNS02:` lines in the track's section)

## Do not change

- packages/ads-signals/src/** and the tests of S01; every shared file.

## Interfaces

- Files, names and shapes: contract section 4 (S02b to S08 use them exactly so). `cases.test.ts` walks over
  the functions that `REFERENCE` holds, so that S02b only adds to it.
- **Take the spec's rows over, do not retype them:** `node autobuild/steps/tadn-checks.mjs rows <function>` prints
  each row (arguments, whole result, some refusals) as an object literal. The gate looks for exactly
  those arguments and results. Builders may shorten them as long as the data stays equal.
- `test/cases/<function>.ts` holds, besides those rows:
  - rows again where the order matters: rows in another order, extra members in the input;
  - every refusal path of contract section 3 (a path named twice there needs two cases), and both sides of
    every limit of Q41.202 and Q41.203: the last accepted value with its result, the first refused one with
    its message; two bad values in one input, to fix which is reported;
  - parameters other than the defaults, each member at least once with an effect on the answer;
  - the details of contract section 2 that a caller can reach (a lead count of 5e-324; `smoothedRate` that
    overflows; `-0` in every kind of number).
- `test/reference.ts` works another way than the spec's formulas:
  - `totals`, `rates`, `smoothedRate`, `pacing`: exact fractions of `bigint`, where a number is read from its
    shortest decimal text;
  - `waste`: the sum of the cells of `poissonDistribution(λ)` for λ from 0.1 to 10^5; past the end of the
    table the probability must be at least 0.9999; λ below 0.1: both sums of λ^k / k! as exact fractions, up
    to the term where the rest is below 10^-20; `expected` as an exact fraction; above 10^5 `null`.
- `cases.test.ts` and `cases.node.test.ts`: every case with a `result` has no disagreement, and the names of
  those answered `null` are printed (their values are worked out by hand in the report); every `throws` names a
  path of contract section 3; names are unique; and the reference itself is tested: for each function at least
  two results changed by one unit or one state are reported as wrong.

A spec value the reference contradicts: check the calculation by hand first. If the spec is wrong,
write the calculation into the report under `Corrected:` with a DECISIONS line. Expect none.

Rule 14 (autobuild/RULES.md) applies to the statistics in the reference: `simple-statistics` is the
found package and is installed. Copy nothing from it. Exact fractions: `bigint`, no new package.

**For the reviewer.** Before you read the builder's report, work out by hand from the spec alone at least
three cases per function that are in no table, and one answer of the reference per function; write both
under `By hand:` in your report, then compare.

## Done when

- `node autobuild/steps/tadn-checks.mjs cases totals rates smoothedRate pacing waste` exits 0
- `node autobuild/steps/tadn-checks.mjs tests cases.test.ts:5 cases.node.test.ts:5` exits 0
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- the report lists, under `Limits:`, each limit of Q41.202 and Q41.203 that concerns these functions with
  the two cases that hold it (not the sum above `MAX_SAFE_INTEGER`: contract section 3), and has the lines
  `Corrected:` and `Rule 14:`
- no full `pnpm verify` is needed (contract section 6)

## Out of scope

- The other four functions (S02b). Running the cases against `src` (S03). Generated inputs (S06, S07).
