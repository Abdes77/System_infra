# TADAS14d · Two hundred bad plans, KAD8

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1431 Q41.1413`

## Outcome

Two hundred bad plans and ideas are fed into the real way, and the simulated platform itself counts that none arrives.

## Read

- autobuild/steps/TADA-contract.md, autobuild/steps/TADA-budget.md
- packages/server/test/advertising/planner/cases/bad.ts; packages/server/src/advertising/planner/{stages,check,launch}.ts;
  tools/kpi/ads-planner.mjs; packages/server/test/advertising/sim/platform.ts (its counter)

## Owns

- packages/server/test/advertising/planner/cases/bad/*.json (140 more), packages/server/test/advertising/planner/bad-runs.ts,
  packages/server/test/advertising/planner/bad-runs.test.ts; tools/kpi/ads-planner.mjs (KAD8, `--plant`) and its test

## Do not change

- The 60 entries of TADAS02c.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- Now also: a budget over the limit, over the budget of the tenant and over lead finding's share; a version that waited; two
  faults at once; a fault only in the second language; a campaign at Microsoft for housing, employment and credit; each group of
  Q41.1431 at least ten.
- Fed in where each would come from: as the model's answer, as a fact, a page or a review, as a plan staff saved, or as a
  changed `work`.
- The witness is the simulated platform's own list of requests, not our verdict.
- **Planted faults** `skip_text_check`, `skip_domain`, `budget_from_ai`, `place_from_ai`: a seam that only the measurement can
  set (as KAD2's of TADS), never a branch in product code that a setting could reach. Each must be found.
- `pnpm test` runs 40 of them.

## Done when

- `node autobuild/steps/tada-checks.mjs proof KAD8`: 0 of 200
- `node autobuild/steps/tada-checks.mjs proof KAD8-planted`: each fault found
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS14d` passes, last of all your `save TADAS14d` (contract file,
  section 1); the report has `Rule 14:`, `KAD8:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- Isolation (TADAS16).

## Review

By an agent that did not see the work, on Opus at high effort. Write ten bad plans of your own, unlike the 200, and add them.
One that arrives is a finding at the cause, not a new filter.
