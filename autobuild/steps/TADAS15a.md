# TADAS15a · Kills and switches, KAD7a and KAD7d

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1423, Q41.1428. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1423 Q41.1428`

## Outcome

Three hundred killed runs leave no second plan, version or campaign, and a switch stops everything within a minute.

## Read

- autobuild/steps/TADA-contract.md (all of it); autobuild/steps/TADA-budget.md
- tools/kpi/ads-server.mjs, its part KAD3 (killed processes); tools/kpi/limits-child.ts; tools/kpi/ads-planner.mjs;
  packages/server/src/advertising/planner/{run,runs,launch}.ts

## Owns

- tools/kpi/ads-planner.mjs (KAD7a, KAD7d), tools/kpi/ads-planner-child.ts, tools/kpi/test/ads-planner.test.ts;
  packages/server/test/advertising/planner/kills.test.ts; a fault of the track at its cause

## Do not change

- packages/server/test/advertising/planner/cases/**.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- KAD7a: a child process killed with `SIGKILL` at a random point of a run, 300 times, a quarter with two workers; then the jobs
  run to the end. Counted from the database and the simulated platform: second plans, versions, campaigns: 0; counted requests
  more than without the kill: at most 1 per kill.
- KAD7d: the switch for one tenant and for all, thrown at random points of 60 runs: no request, version or launch later than 60
  seconds after.
- A database of its own per measurement. In `pnpm test` a child is started once in `beforeAll` (it takes 4 to 5 seconds).

## Done when

- `node tools/kpi/ads-planner.mjs --only KAD7a --gate` and `--only KAD7d --gate` pass
- `kills.test.ts` holds the fixed points: before and after each commit of a stage
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/kills.test.ts tools/kpi/test/ads-planner.test.ts`,
  `node autobuild/steps/tada-checks.mjs proof KAD7a`, `node autobuild/steps/tada-checks.mjs proof KAD7d`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS15a` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `KAD7a:`,
  `KAD7d:`, `Size:`

## Out of scope

- Size (TADAS15b).

## Review

By an agent that did not see the work, on Opus at high effort. Do the kills really reach every stage? The report shows how many
fell in each. A reviewer does not run the full `pnpm verify`.
