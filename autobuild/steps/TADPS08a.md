# TADPS08a · [free] Pauses, and the last running ad
Mark: free. It needs nothing that is missing: findings and the tree of an account day are plain types of our own.

Requirements: Q41.1317. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1317`

Beside: TADPS09 and TADPS11a (disjoint files).

## Outcome

Wasteful ad groups and keywords are paused, the most certain first, and no campaign is ever left without an advertisement that can
be shown.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1317, Q41.1311
- autobuild/steps/TADP-types.md sections 3 to 5
- packages/server/src/advertising/policies/{day,format,series}.ts
- packages/server/test/advertising/policies/cases/days.ts and days-waste.json

## Owns

- packages/server/src/advertising/policies/pause.ts
- packages/server/test/advertising/policies/pause.test.ts
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/test/advertising/policies/cases/** — the specification for this step
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `planPauses(input, findings)`: of the findings that hold, for `stop_waste` and then `stop_wasteful_keywords`, by `probability`,
  then id, at most `maxPerDay` of each rule. A row `last_ad` uses up no place.
- After every pause that is taken, the tree is as if it were done; the next one is checked against that. The campaign must still
  have an active ad group with an active ad that is not rejected and, when `search`, an active keyword in the **same** group.
  Objects of a person count as what is there.
- Not allowed: outcome `last_ad`, alarm `rule_last_ad`, no proposal. A pause of a group makes its keywords no subject any more
  (point 11 of section 5).

## Done when

- every day case with `"step": "TADPS08a"` passes with its `expect.findings` as input
- 2,000 generated trees in which everything is wasteful: every campaign that had something to show still has it, and a second run
  on the tree after the first day never takes the last one either
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/pause.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`,
  `free`, `frozen`, `attacks --step TADPS08a` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS08a` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- The day's bound and the order of all changes (TADPS08b).

## Review

By an agent that did not see the work, on Opus at high effort. Build a campaign in which each single pause is allowed and both
together leave nothing. A reviewer does not run the full `pnpm verify` (contract section 1).
