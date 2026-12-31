# TADKS04 · `checkPlan`, rules

## Outcome

A plan that `checkPlan` accepts is one that the platform's wire will not refuse, that names no place
where it would advertise worldwide, and that keeps the rules for housing, jobs, credit and political
advertising. The cases are written first, then the code.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 122 to 158 (Q41.105, Q41.106) and 705 to 719
- docs/design/part-41.md lines 1792 to 1797 (restricted categories)
- packages/ads/src/plan.ts, src/capabilities.ts, test/plans.ts
- packages/money/src/convert.ts and rates.ts (how a rate is scaled; `convertAmount` rounds half away
  from zero and cannot be used here)

## Owns

- packages/ads/src/plan-rules.ts, src/plan.ts (the call), src/convert.ts (below), test/plan-rules.test.ts,
  test/convert.test.ts, test/plans.ts; docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/ads/package.json, tsconfig.json, test/imports.test.ts, src/capabilities.ts, any other package

## Interfaces

- Every row of the table of Q41.105 and all of Q41.106, severity and `params.reason` included. Order of
  problems as TADKS03 fixed it. `changed_in_place` and `gone_at_platform` never come from here.
- `src/convert.ts` (internal, one more file than the spec's list; write a decision line): exact
  conversion of whole minor units with a `Rate`, `BigInt` arithmetic, the digits of both currencies,
  **rounded up**, null for no valid rate or a result outside the safe integers. TADKS11 uses it for the
  guard. The smallest budget is converted with it: `minDailyUsdCents` as an amount in `USD`,
  `usdRates[currency]` as the rate from US dollars (the spec's reading; the comment in the type says
  "US cents", which is the same for the amount but not for currencies without cents).
- Counting: code points for Meta, LinkedIn, Amazon; wide characters as 2 with `get-east-asian-width` for
  Google, Microsoft, TikTok.
- The five wire specs are the reason for the platform rows. Where a row leaves a doubt, refuse.

## Done when

- one smallest valid plan per platform, kind and goal of the capability table is accepted with no
  `error` (`sales` at Meta and TikTok give the warning), and there is at least one broken plan per row
  of the table and per platform the row names, each expecting exactly its problems
- a test proves that a valid plan of each restricted category passes and that `political` never does
- the smallest budget is right at its edge for `USD`, `JPY` (0 digits) and `KWD` (3 digits) with a rate
  that does not divide evenly
- the report has the line `Cases per code: ` with the number for each code
- `node autobuild/steps/tadk-checks.mjs exports TADKS04`, `pnpm test packages/ads/`, typecheck, lint and
  check pass; the report lines of TADK-common.md

## Out of scope

- The advertising rules of texts (track TADW); which language a platform knows (the wires).
