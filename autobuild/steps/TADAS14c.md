# TADAS14c · The last ten businesses, and KAD7

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1431, Q41.1415. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1431 Q41.1415`

## Outcome

All twenty counted businesses and the five with photos are recorded, and at least nineteen of twenty get a complete plan with
nobody asked.

## Read

- autobuild/steps/TADA-contract.md (all of it); autobuild/steps/TADA-budget.md
- packages/server/test/ai-eval/ads-plan/: the reader and one business; the request files of your ten
- the lines `Not reached:` and `Repairs:` of autobuild/reports/TADAS14b.md

## Owns

- packages/server/test/ai-eval/ads-plan/recorded/**; tools/kpi/ads-planner.mjs (the reading of KAD7) and its test
- packages/server/src/advertising/planner/instruction.ts and a file of the track at the cause of a failure, with a test

## Do not change

- Every case and the judge.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- First the answers (counted 16 to 20 and the five with photos), as in TADAS14b. Only then the failures are looked at, at their
  cause; no answer is rewritten to pass. An answer whose request changed is written anew from the new request.
- The five with photos and forms must reach Meta, LinkedIn or TikTok and are reported apart.
- Beside the reading: answers are recorded; the live run 41-TADA-1 is the independent figure.

## Done when

- `node tools/kpi/ads-planner.mjs --only KAD7 --gate` passes: at least 19 of 20
- `pnpm ai:eval --task ads.plan` passes
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests packages/server/test/ai-eval/ads-plan.test.ts
  tools/kpi/test/ads-planner.test.ts`, `pnpm ai:eval --task ads.plan`, `node autobuild/steps/tada-checks.mjs proof KAD7`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS14c` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `KAD7:`, `Repairs:`,
  `Changed answers:`, `Size:`

## Out of scope

- The bad plans (TADAS14d).

## Review

By an agent that did not see the work, on Opus at high effort. Compare the history of the answers with the failures: was
anything made to pass? Read three finished plans as the owner of the business. A reviewer does not run the full `pnpm verify`.
