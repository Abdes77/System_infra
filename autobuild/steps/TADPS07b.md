# TADPS07b · [free] Series, windows and the findings of a day
Mark: free. It needs nothing that is missing: `@erp/ads-signals` and `evaluate` of `@erp/records/expr` are in `main`, and the rows
are those of `DayInput`. Reading them with `figuresOf` and `mirrorOf` of TADS is TADPS07c.

Requirements: Q41.1314, Q41.1315, Q41.1310. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1314 Q41.1315 Q41.1310`

Beside: nothing; it is built alone.

## Outcome

From the rows of an account day come the complete series the signals are asked with, the objects a rule may judge at all and, for
each rule that is on, the subjects it holds for with the figures it was decided on. A broken figure or condition stops one subject
and never the day.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1311, Q41.1314, Q41.1315
- autobuild/steps/TADP-types.md sections 3 to 5
- packages/server/src/advertising/policies/{day,format,defaults}.ts
- packages/server/test/advertising/policies/cases/days.ts
- packages/ads-signals/src/{index,types,rates,day,waste,pacing,anomaly,fatigue}.ts; packages/records/src/expr/index.ts

## Owns

- packages/server/src/advertising/policies/series.ts, packages/server/src/advertising/policies/findings.ts
- packages/server/test/advertising/policies/series.test.ts, packages/server/test/advertising/policies/findings.test.ts
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/test/advertising/policies/cases/** — the specification for this step
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- **Campaigns for visits** (decided 24 December 2026, cases of TADPS02d): `move_budget` counts and compares only campaigns whose
  leads count; an account with only `visits` campaigns has no finding of it (`results_not_measured`, one weekly note in all).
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
- `findingsOf(input, key)`: a rule that is off gives nothing. It calls the signal with `paramsOf(rule).signal`, puts the result
  and the fields of Q41.1315 into `vars`, and asks `evaluate(rule.when, null, scope)` with `now` from `input.pace.now`. Level
  `search_term` and `move_between_platforms` are not asked here (TADPS11a, TADPS11c).
- A `TypeError` of a signal or an `ExprError` is a decision with outcome `bad_input` for that subject; the others go on. Any other
  error is a defect and is thrown.
- Waste: the target from `targetOf`. Nothing is judged for campaigns with `countsLeads` false, nor for the account when
  `resultsCount` says no: outcome `results_not_measured`, as point 5 of section 5 says.
- Pacing: `monthSoFar` with the last settled day, the present sum of all active budgets as `currentDailyMinor`; before `minDay`,
  or that day still in the month before: no finding.
- Split at level `campaign`: `campaigns` is the number of campaigns `judgeable` gives.
- Fatigue: `today` is `day` after `settledThrough`, because the signal leaves today out; a subject is an ad with `plan`.
- Anomaly: `spend`, `clicks`, `leads`, `costPerClick` on `settledThrough`; for `leads` a finding needs a difference of at least 3
  from the median.

## Done when

- `series.test.ts`, table-driven: 9 and 10 leads in 90 days, a leap day, the turn of the year, a day not read in the middle, an
  object that began in the window, age 6 and 7, a paused group above an active ad, an open change on the campaign and on the
  object, `0.1`, `1.5312` and `149.7` minor units per US cent; rows in another order give equal bytes
- `expect.findings` of **every** day case holds, whatever its `step`: complete where it is complete, else the part it names
- a condition that throws, a figure of -1 and one above the signal's limit each stop only their subject
- a limit of 0 is never `under`; one lead after 14 days of none is no finding
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/series.test.ts
  packages/server/test/advertising/policies/findings.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`,
  `free`, `frozen`, `attacks --step TADPS07b` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS07b` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- What follows from a finding. Reading a table (TADPS07c).

## Review

By an agent that did not see the work, on Opus at high effort. Look first at what must not be judged: no counted result, goal
`visits`, too young, an open change. A reviewer does not run the full `pnpm verify` (contract section 1).
