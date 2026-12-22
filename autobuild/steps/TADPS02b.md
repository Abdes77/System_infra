# TADPS02b · [free] The account day; 60 days worked out by hand
Mark: free. It needs nothing that is missing: the account day is a plain type of our own; what TADS will know (kind of campaign,
smallest budget, waiting starts) stands in it as a number or a yes or no.

Requirements: Q41.1314, Q41.1315, Q41.1316, Q41.1317, Q41.1318, Q41.1321, Q41.1322. Print them: `node
autobuild/steps/tadp-checks.mjs req Q41.1314 Q41.1315 Q41.1316 Q41.1317 Q41.1318 Q41.1321 Q41.1322`

Beside: nothing; it is built alone.

## Outcome

One account and one day can be written down as data, with the decision that must follow. Sixty such days fix every rule: it fires,
it does not, and it stands exactly at its limit.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/steps/TADP-types.md, all of it
- autobuild/SPEC.md, with `req`: Q41.1311, Q41.1314 to Q41.1318, Q41.1321, Q41.1322
- packages/server/test/advertising/policies/cases/cases.ts, packages/server/src/advertising/pace.ts,
  packages/server/src/advertising/policies/format.ts
- packages/ads-signals/src/{waste,pacing,split,fatigue,anomaly}.ts (their rounding)

## Owns

- packages/server/src/advertising/policies/day.ts
- packages/server/test/advertising/policies/cases/days-{waste,budget,terms,ads,whole}.json
- packages/server/test/advertising/policies/cases/days.ts, packages/server/test/advertising/policies/days-cases.test.ts
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/test/advertising/policies/cases/{pace*,rule-sets,attacks}.json,
  packages/server/test/advertising/policies/cases/cases.ts
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `day.ts` is section 3 of TADP-types.md verbatim, types only.
- `days.ts` exports `dayCases(step?)` and `dayInput(patch)`: it builds a complete, valid `DayInput` from a short text (figures as
  ranges `{ from, to, spendMinor, impressions, clicks, leads }`, defaults for everything not named: rule set 1, USD, one search
  campaign with two ad groups of two ads and two keywords, 60 read days). TADPS13a and the KPI tool use it too, so it has no
  import from a test runner.
- A case is `{ id, title, input, expect: { findings, decisions }, why, step }`. `findings`: **for a case of TADPS08a, TADPS09 or
  TADPS11a the complete `Finding[]` of the rules that step reads** (`stop_waste` and `stop_wasteful_keywords`; `keep_course` and
  `move_budget`; none for words), every member filled, because those steps take it as their input; else per rule and subject in
  focus `holds` and the `vars` that matter, and only the findings step compares such a part. `decisions`: the complete list for
  the day in the order of section 5 point 4, without `_day` unless the case is about it, and without `figures` unless named. A
  case of `days-budget.json` also has the number `total`: the most that may run after the day. `step` is the first step that can
  prove it alone: TADPS07b (only `findings`), TADPS08a (pauses), TADPS09 (budgets), TADPS11a (words), TADPS08b (the rest and every
  case that needs two rules).
- At least 60: each of the seven rules of Q41.1311 that a day can ask (not `move_between_platforms`) at least once firing, once
  not, once exactly at its limit. Budgets at least 24: every line 1 to 7 of Q41.1316, a limit lowered below the present sum, a
  person's campaign that takes everything, a smallest budget lifted by a new rate above the present one, the last campaign, a
  start that waits and fits in 48 hours, one that never fits, a change of 4.9 %, 21 changes on one day, a tie by id, a limit of 0,
  a campaign that line 5 pauses on a Monday (it carries `keep_course`, not `move_budget`) and one it starts again, a campaign with
  an unknown budget (cuts only), the 1st, 2nd and 3rd of a month, a Monday with and without a finding. Waste at least 12: no
  target, no lead form, goal `visits`, 9 and 10 leads in 90 days, age 6 and 7 days, an open change, the last ad, the last keyword
  of the last group, a group and its keyword on one day. Words at least 8. An unread day inside the month. A bad value in one
  campaign beside a good one.
- What a signal answers may be computed with `@erp/ads-signals` itself in a throw-away script: that package is proven. Everything
  around it (windows, targets, totals, shares, rounding, order) is worked out by hand in `why`.

## Done when

- `days-cases.test.ts`: ids unique; exact member names and types of `DayInput`, `Finding` and `DayDecision`; the findings of a
  case of TADPS08a, TADPS09 or TADPS11a are complete `Finding`s, one per subject of its rules; every built input is consistent (no
  row after `settledThrough`, `pace.items` equal our running campaigns, each day once); the numbers above are reached; in every
  budget case the amounts that would run add up to at most `total`
- the report lists every place where the spec left two readings, with the one taken; each is a line in docs/DECISIONS.md
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/days-cases.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`,
  `free`, `frozen` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS02b` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Any function that decides. `split_accounts`.

## Review

By an agent that did not see the work, on Opus at high effort. Take twenty cases, among them all of Q41.1316, work out the
decisions from the input alone, then compare. A reviewer does not run the full `pnpm verify` (contract section 1).
