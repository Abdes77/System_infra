# TADPS07a · [free] Series, windows, age and money of a day
Mark: free. It needs nothing that is missing: it works on the plain rows of `DayInput`. Reading them with `figuresOf` and
`mirrorOf` of TADS is TADPS07c.

Requirements: Q41.1314, Q41.1315. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1314 Q41.1315`

Beside: nothing; it is built alone.

## Outcome

From the rows of an account day come the complete series and sums the signals are asked with, and the list of objects a rule may
judge at all.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1314, Q41.1315
- autobuild/steps/TADP-types.md sections 3 to 5
- packages/server/src/advertising/policies/day.ts, packages/server/test/advertising/policies/cases/days.ts
- packages/ads-signals/src/{types,rates,day}.ts

## Owns

- packages/server/src/advertising/policies/series.ts
- packages/server/test/advertising/policies/series.test.ts
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/test/advertising/policies/cases/**
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Exports: section 4 of TADP-types.md. Use `totals` of `@erp/ads-signals` for sums; write no second one.
- `seriesOf`: a read day without a row is a day of zeros, an unread day is left out, nothing after `settledThrough`, nothing
  before the object's `since`; `customers` and `valueMinor` are 0 (design A21: a platform's figures steer that platform only).
- `figuresMissing`: `through` null, the last read not complete, or `through` more than 2 days before yesterday of `day`.
- `judgeable(input, level, minAgeDays)`: ours, active, no open change, the object and its campaign at least `minAgeDays` old,
  every parent active; with its campaign and group. Age is counted in days from `since` to `day`.
- `monthSoFar`: the month of `settledThrough`, from the 1st or `account.since`; null when a day of it was not read (point 6 of
  section 5). It reads the account's rows, not the campaigns' (Q41.1314, 5: TikTok).
- `targetOf(input, campaign, rule)`: the first of the campaign's `targetMinor`, the account's cost per lead over the last 90
  settled days with at least 10 leads (rounded up), `targetUsdCents` converted. `resultsCount(input, window)`: the account had a
  lead in the window, or `resultsMeasured`.
- `usdToMinor`: exact with `BigInt` over the decimal text, rounded up; a text that is no positive decimal throws `RangeError`.
- Day arithmetic on `YYYY-MM-DD` with `Date.UTC` and fixed arguments; never the machine's zone.

## Done when

- `series.test.ts`, table-driven: 9 and 10 leads in 90 days, the end of February, a leap day, the turn of the year, a day not read
  in the middle, the first read day, an object that began in the window, age 6 and 7, a paused group above an active ad, an open
  change on the campaign and on the object, `0.1`, `1.5312` and `149.7` minor units per US cent
- rows in another order give equal bytes
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/series.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `free`
  exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS07a` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Asking a signal (TADPS07b). Reading a table (TADPS07c).

## Review

By an agent that did not see the work, on Opus at high effort. A reviewer does not run the full `pnpm verify` (contract section
1).
