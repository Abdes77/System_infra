# TAB7S03 · Lead, verdict, rates, split, forecast

## Outcome

The arithmetic that names a winner exists and answers every case of S02a: how far a version is ahead, whether that is proven, whether the giving out was sound, and how long a test
would need. A wrong sign or a missing condition here lets the engine apply a worse price or drop a better one, so the conditions count as much as the formula.

## Read

- autobuild/steps/TAB7-rules.md: sections 1 to 6 and 11 to 13
- packages/experiment-rules/src/contract.ts, src/constants.ts, src/index.ts, test/surface.test.ts, test/cases-run.ts
- packages/ads-signals/src/compare.ts and src/defaults.ts

## Owns

- packages/experiment-rules/test/disputed.json (rules section 13)
- packages/experiment-rules/src/lead.ts, verdict.ts, rates.ts, split.ts, forecast.ts, index.ts (their exports)
- packages/experiment-rules/test/{lead,verdict,rates,split,forecast}.test.ts and the list `VALUES` of test/surface.test.ts
- docs/DECISIONS.md: `- TAB7S03: …` lines under `## Final build, track TAB7`

## Do not change

- packages/experiment-rules/test/cases/, test/reference.ts, test/cases-run.ts, test/run-cases.mjs, test/cases.test.ts: the cases of S02a are the
  specification. One that is wrong by the rules file goes into `disputed.json`, as rules section 13 says.

## Interfaces

- `lead.ts`: `leadOf`; `verdict.ts`: `verdictOf`; `rates.ts`: `verdictOfRates`; `split.ts`: `splitIsBroken`; `forecast.ts`: `forecast`; signatures of contract.ts and design 7.2 as quoted there.
- The bound R stands in one place and is used by lead and forecast.
- S06a calls `verdictOf` some 330 million times within 300 s on four cores: no needless objects, sorting or copies in the way from totals to answer. Report the time of one million calls each with two versions,
  with four versions, and with `uncut`; aim at 1 s or less, 2 s at most.
- Beside the cases, tests with `fast-check` (fixed seed): scaling all shares changes nothing; swapping `better` turns the signs; a stage with a share of 0 changes nothing; `low ≤ lead ≤ high`; one stage
  split into two with the same shares gives the same lead; the more error, the narrower the bound (only for `error` from 1e-6 to 0.05 and at least 50 units per version: r² depends on the error, so it does not hold over the whole range); `verdictOf` never names a winner that is in `drop`, never one without `enough`, never before `minDays`; inputs are unchanged.
- `split.test.ts` holds the printed values of rules section 5 against the distribution function itself (within 0.5 %) and against `simple-statistics` where it has them.

Rule 14: chi-square is a known algorithm, but `src` may import only `@erp/ads-signals` (design 7.2), so it is own code from the formula; copy nothing. Say so in the report.

## Done when

- `node packages/experiment-rules/test/run-cases.mjs lead verdict split forecast` exits 0
- `pnpm test packages/experiment-rules` passes, with the five new test files
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- the report states the three times of one million calls of `verdictOf` and has a line `Wrong cases:` (or "none")

## Out of scope

- Limits (S04), guard and next move (S05), the simulation (S06a).

## For the reviewer

Decide on every entry of `disputed.json` as rules section 13 says and delete the file. You may correct a wrong case even when nobody entered it, with the line of the rules and the reason in your report.
