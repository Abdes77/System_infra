# TADPS13a · [free] The free half together: generated days, the same decision
Mark: free. It needs nothing that is missing: generated days are plain data. The tool `tools/kpi/ads-policies.mjs`, the guard and
the simulated platform are TADPS13b.

Requirements: Q41.1326, Q41.1301. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1326 Q41.1301`

Beside: nothing; it is built alone.

## Outcome

Thousands of generated account days can be made from a seed, each decided the same way whatever the order of its rows. The pure
half is one coherent piece, and the briefs of the waiting steps match it.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, "KPIs of this track", and with `req`: Q41.1301, Q41.1316, Q41.1326
- autobuild/steps/TADP-types.md, all of it
- packages/server/src/advertising/pace.ts, packages/server/src/advertising/refresh-port.ts,
  packages/server/src/advertising/policies/*.ts
- packages/server/test/advertising/policies/cases/days.ts
- packages/ads-signals/test/random.ts
- the briefs TADPS04b, TADPS05b to TADPS05d, TADPS07c, TADPS10a, TADPS11b, TADPS13b

## Owns

- packages/server/test/advertising/policies/generate.ts, packages/server/test/advertising/policies/determinism.test.ts
- any file of the free steps, to mend a defect with a test
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/test/advertising/policies/cases/** — a wrong case is reported, not edited
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `generate.ts`: `generatedDay(seed): DayInput` and `shuffled(input, seed): DayInput`, whole numbers only, the same on every
  machine, without an import from a test runner (the KPI tool loads it through `tsx`). Accounts of 0 to 12 campaigns, all
  currencies of 0, 2 and 3 digits, all states of pacing, lowered limits, slow starts, gaps, hostile but legal rule sets
  (`hostileRuleSet(seed)`: every parameter at an end of its range), Mondays, words.
- The test prints and asserts how often each outcome, each rule and each line of Q41.1316 occurs in 200 days, so that the
  generator cannot become empty.
- Bounds checked on every generated day, with arithmetic of the test's own: no raise above 20 %, none for a campaign raised less
  than 48 hours ago, our sum at most the higher of `mostAccount` and the present, never the last ad, nothing of a person, nothing
  younger than 7 days, at most 20 changes. With `hostileRuleSet` and with rule set 1 the bounds are the same (Q41.1301).
- The report ends with `Plan changes needed:` for the waiting briefs: every name, member or file of the pure half that differs
  from what they say, or "none".

## Done when

- 200 generated days, each decided three times with its rows in another order, give equal bytes of `canonicalJson`; the seed is
  printed when one does not
- the bounds hold on 1,000 days with hostile rule sets
- no function, type or constant exists twice in the pure half; every export is used by another file, a test or a waiting brief
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/determinism.test.ts
  packages/server/test/advertising` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`,
  `free`, `attacks --step TADPS13a` exit 0; the report has the lines `Rule 14:`, `Provides:`, `Plan changes needed:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS13a` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- `autobuild/kpi.json`, `docs/KPI_LOG.md` and the tool (TADPS13b).

## Review

By an agent that did not see the work, on Opus at high effort. Read the pure half as one diff; plant two faults of your own in
`budget.ts` and `pace-verdict.ts`, see the tests fail, take them out. A reviewer does not run the full `pnpm verify` (contract
section 1).
