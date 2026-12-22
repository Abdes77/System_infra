# TADPS07b · [free] Signals and conditions: the findings of a day
Mark: free. It needs nothing that is missing: `@erp/ads-signals` and `evaluate` of `@erp/records/expr` are in `main`.

Requirements: Q41.1315, Q41.1310. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1315 Q41.1310`

Beside: TADPS08a, TADPS09 and TADPS11a (disjoint files; their tests take `expect.findings` of a case as input).

## Outcome

For each rule that is switched on, the subjects it holds for, with the figures it was decided on. A broken condition or figure
stops one subject and never the day.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1311, Q41.1314, Q41.1315
- autobuild/steps/TADP-types.md sections 3 to 5
- packages/server/src/advertising/policies/{day,format,defaults,series}.ts
- packages/server/test/advertising/policies/cases/days.ts
- packages/ads-signals/src/{index,types,waste,pacing,anomaly,fatigue}.ts; packages/records/src/expr/index.ts

## Owns

- packages/server/src/advertising/policies/findings.ts
- packages/server/test/advertising/policies/findings.test.ts
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/test/advertising/policies/cases/** — the specification for this step
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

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

- `expect.findings` of **every** day case holds, whatever its `step`
- a condition that throws, a figure of -1 and one above the signal's limit each stop only their subject
- a limit of 0 is never `under`; one lead after 14 days of none is no finding
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/findings.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`,
  `free`, `attacks --step TADPS07b` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS07b` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- What follows from a finding.

## Review

By an agent that did not see the work, on Opus at high effort. Look first at what must not be judged: no counted result, goal
`visits`, too young, an open change. A reviewer does not run the full `pnpm verify` (contract section 1).
