# TADNS02b · Expected values, second half: anomaly, fatigue, comparison, split

## Outcome

The expected answers of `anomaly`, `fatigue`, `compareRates` and `splitBudget` are written down as data and
checked against an independent calculation, in the shape S02 laid down. After this step the case files
are complete and frozen. No function of `src` is called, and no test is left failing or skipped.

## Read

- autobuild/SPEC.md: Q41.202, Q41.203, Q41.207 to Q41.209, Q41.211
- autobuild/steps/TADN-contract.md (all)
- packages/ads-signals/test/cases/types.ts, cases-run.ts, reference.ts, cases.test.ts, and one case file of
  S02 as the pattern
- packages/ads-signals/node_modules/simple-statistics/index.d.ts, the parts on `median` and
  `medianAbsoluteDeviation`

## Owns

- packages/ads-signals/test/cases/{anomaly,fatigue,compareRates,splitBudget}.ts; the four entries added to
  test/reference.ts; additions to test/cases.test.ts and cases.node.test.ts where they are needed
- docs/DECISIONS.md (`- TADNS02b:` lines in the track's section)

## Do not change

- packages/ads-signals/src/**, the tests of S01, the five case files of S02; every shared file.

## Interfaces

- **Take the spec's rows over, do not retype them:** `node autobuild/steps/tadn-checks.mjs rows <function>`, as in
  S02. They hold the border row of `fatigue` (13683 / 138 against 39909 / 575) and the splits of 1600 and
  1599.
- The case files hold, besides those rows:
  - rows and items in another order, extra members in the input; `compareRates` rows swapped: signs and
    winner turned round;
  - every refusal path of contract section 3 (a path named twice there needs two cases), and both sides of
    every limit of Q41.202 and Q41.203; two bad values in one input;
  - parameters other than the defaults, each member at least once with an effect on the answer;
  - days on the first and last day of each window and the day outside it; `minPoints` just met and just
    missed; a verdict on each side of `minTries`, `minHits`, `minDays`, `maxDays`, `z`, `sameWithin`;
  - the details of contract section 2: `minHits` 0 with a vanishing share, 0 clicks with `weight` 0, a locked
    item with `dailyMinor` `-0`, a MAD that rounds to 0.
- `test/reference.ts`, another way than the spec's formulas:
  - `anomaly`: `median` and `medianAbsoluteDeviation` of `simple-statistics`;
  - `fatigue`, `compareRates`: exact fractions of `bigint` for shares and difference, and the square of z;
    decisions from the returned numbers (contract section 4);
  - `splitBudget`: the promises of Q41.209 ("Always true …"), among them: when Σ lo of step 4 is at most the
    pool, every unlocked result is inside lo to hi, else it is 0 or inside `minMinor` to hi; T worked out by
    itself; and for up to 4 unlocked items with amounts up to 10^6: the amounts strictly inside their
    bounds are in proportion to the shares to within 1 unit each, that is, one factor f exists with
    |amount − f × share| ≤ 1 for all of them. The shares are worked out in the reference.

A spec value the reference contradicts: as in S02, by hand first, then under `Corrected:`. Expect none.

Rule 14 (autobuild/RULES.md): `simple-statistics` is the found package; copy nothing from it; no search.

**For the reviewer.** Before you read the builder's report, work out by hand from the spec alone at least
three cases per function that are in no table, and one answer of the reference per function; write both
under `By hand:` in your report, then compare.

## Done when

- `node autobuild/steps/tadn-checks.mjs cases` with all nine functions exits 0
- `node autobuild/steps/tadn-checks.mjs tests cases.test.ts:9 cases.node.test.ts:9` exits 0
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- the report lists, under `Limits:`, each limit that concerns these functions with the two cases that hold
  it, and has the lines `Corrected:` and `Rule 14:`
- no full `pnpm verify` is needed (contract section 6)

## Out of scope

- Running the cases against `src` (S05, S06). Generated inputs and the golden file (S06, S07).
