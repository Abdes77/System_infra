# TADAS14d · Two hundred bad plans, KAD8

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1431, Q41.1413. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1431 Q41.1413`

## Outcome

Two hundred bad plans and ideas are fed into the real way, and the simulated platform itself counts that none arrives.

## Read

- autobuild/steps/TADA-contract.md (all of it); autobuild/steps/TADA-budget.md
- packages/server/test/advertising/planner/cases/bad.ts; packages/server/src/advertising/planner/{stages,check,launch}.ts;
  tools/kpi/ads-planner.mjs; packages/server/test/advertising/sim/platform.ts (its counter)

## Owns

- packages/server/test/advertising/planner/cases/bad/*.json (140 more), packages/server/test/advertising/planner/bad-runs.ts,
  packages/server/test/advertising/planner/bad-runs.test.ts; tools/kpi/ads-planner.mjs (KAD8, `--plant`) and its test

## Do not change

- The 60 entries of TADAS02c.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- Now also: a budget over the limit, over the budget of the tenant and over lead finding's share; a version that waited; two
  faults at once; a fault only in the second language; each group of Q41.1431 at least ten.
- Fed in where each would come from: as the model's answer, as a fact, a page or a review, as a plan staff saved, or as a
  changed `work`.
- The witness is the simulated platform's own list of requests, not our verdict.
- **Planted faults** `skip_text_check`, `skip_domain`, `budget_from_ai`, `place_from_ai`: a seam that only the measurement can
  set (as KAD2's of TADS), never a branch in product code that a setting could reach. Each must be found.
- `pnpm test` runs 40 of them.

## Done when

- `node tools/kpi/ads-planner.mjs --only KAD8 --gate`: 0 of 200
- `node tools/kpi/ads-planner.mjs --only KAD8 --plant all --gate`: each fault found
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/bad-runs.test.ts packages/server/test/advertising/planner/bad.test.ts
  tools/kpi/test/ads-planner.test.ts`, `node autobuild/steps/tada-checks.mjs proof KAD8`,
  `node autobuild/steps/tada-checks.mjs proof KAD8-planted`, `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`,
  `node autobuild/steps/tada-checks.mjs scope`, and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS14d` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `KAD8:`,
  `Size:`

## Out of scope

- Isolation (TADAS16).

## Review

By an agent that did not see the work, on Opus at high effort. Write ten bad plans of your own, unlike the 200, and add them.
One that arrives is a finding at the cause, not a new filter. A reviewer does not run the full `pnpm verify`.
