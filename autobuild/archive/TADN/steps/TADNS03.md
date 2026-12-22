# TADNS03 · Totals, rates, pacing and waste

## Outcome

A caller can add up a series between two days, turn the totals into rates and costs, smooth a rate
towards a prior, see whether a month's spending is on course, and learn how probable it is that an item
got so few leads by chance. The answers are exactly the case files of S02, under happy-dom and node.
Nobody reviews this step before S08: the frozen cases and the reference are what judges it.

## Read

- autobuild/SPEC.md: Q41.203 to Q41.206
- autobuild/steps/TADN-contract.md: sections 1, 2 (points 1 and 8), 3, 4, 5 and 6
- packages/ads-signals/src/{types,defaults,check,number,day,index}.ts
- packages/ads-signals/test/cases-run.ts, test/cases/types.ts, test/random.ts, and the `waste` part of
  test/reference.ts

## Owns

- packages/ads-signals/src/rates.ts (`totals`, `rates`, `smoothedRate`), src/pacing.ts, src/waste.ts, their
  export lines in src/index.ts
- packages/ads-signals/test/{rates,pacing,waste}.test.ts, the same three `.node.test.ts`, and
  `{rates,pacing,waste}-run.ts` for tests beyond the cases
- docs/DECISIONS.md (`- TADNS03:` lines in the track's section)
- repairs of earlier files only as the table in contract section 4 allows

## Do not change

- packages/ads-signals/test/cases/**, test/cases-run.ts, test/random.ts: the specification of this step.
- src/types.ts and src/defaults.ts.

## Interfaces

- Signatures: Q41.202, word for word. Checks only through `check.ts`; every whole-number sum through
  `addWhole`; rows come sorted from `seriesAt`. Results are new objects with exactly the contract's members.
- Rounding once, at the end; `ratio`, `probability` and the thresholds pass `round6` before they are
  compared (Q41.203, point 3). Whole-number results are not rounded.
- `dailyToFinishMinor` as `(room − room % left) / left`.
- `waste`: the sum exactly as written in Q41.206: start at `m = floor(λ)`, the two loops, `w × k / λ` and
  `w × λ / k` in that order of operations, stop when `w < 1e-30`, `low / all`. Another order gives another last
  digit. λ is not rounded inside the sum; the raw spend is compared with `minSpendMinor`.
- Tests beyond the cases, in both environments:
  - results share no object with the input; sums of parts (0.1, 0.2, 0.3) are the same in every order;
  - 1,000 pairs of λ and a count from `seeded`, λ by magnitude from 0.01 to 10^5, against the reference, with
    the number compared printed and at least 990 of them compared;
  - more leads never make the probability smaller, more spending never makes it larger.

Rule 14 (autobuild/RULES.md): sums and divisions are own code because `src` may import nothing. The Poisson
sum is a known algorithm, so the search is this: `simple-statistics` (installed, ISC) has
`poissonDistribution`, which uses the exponential function and stops at a sum of 0.9999. So own code in
`src`, that package as the check. Write this under `Rule 14:`; no further search.

## Done when

- `node autobuild/steps/tadn-checks.mjs tables totals rates smoothedRate pacing waste` and
  `… exports DEFAULTS totals rates smoothedRate pacing waste` exit 0
- `node autobuild/steps/tadn-checks.mjs tests rates.test.ts:20 rates.node.test.ts:20 pacing.test.ts:20 pacing.node.test.ts:20 waste.test.ts:25 waste.node.test.ts:25`
  exits 0 (it looks up every case of the five files by name)
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- docs/DECISIONS.md has `- TADNS03:` lines (contract section 2, points 1 and 8; a limit of 0; `Totals.days`;
  `expectedMinor`; whole leads for the sum; no `Math.exp`)
- the report has the lines `Rule 14:`, `Corrected:` and `Time:` (the milliseconds of one call of `waste` at the
  largest λ the limits allow: spend 10^12, target 1, tolerance 0.5; under 1 s, by hand, not in a test)
- last: a full `pnpm verify` exits 0, with its proof, as contract section 6 says

## Out of scope

- The other functions (S05, S06); the generated comparison and the golden file (S07); what is done about
  wasted money (TADP).
