# TADAS15a · Kills and switches, KAD7a and KAD7d

- Mark: after TADK, TADS, TADW and the budget list of part 39 (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1423 Q41.1428`

## Outcome

Three hundred killed runs leave no second plan, version or campaign, and a switch stops everything within a minute.

## Read

- autobuild/steps/TADA-contract.md
- tools/kpi/ads-server.mjs, its part KAD3 (killed processes); tools/kpi/limits-child.ts; tools/kpi/ads-planner.mjs;
  packages/server/src/advertising/planner/{run,runs,launch}.ts

## Owns

- tools/kpi/ads-planner.mjs (KAD7a, KAD7d), tools/kpi/ads-planner-child.ts, tools/kpi/test/ads-planner.test.ts;
  packages/server/test/advertising/planner/kills.test.ts; a fault of the track at its cause

## Do not change

- packages/server/test/advertising/planner/cases/**.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- KAD7a: a child process killed with `SIGKILL` at a random point of a run, 300 times, a quarter with two workers; then the jobs
  run to the end. Counted from the database and the simulated platform: second plans, versions, campaigns: 0; counted requests
  more than without the kill: at most 1 per kill.
- KAD7d: the switch for one tenant and for all, thrown at random points of 60 runs: no request, version or launch later than 60
  seconds after.
- A database of its own per measurement. In `pnpm test` a child is started once in `beforeAll` (it takes 4 to 5 seconds).

## Done when

- `node autobuild/steps/tada-checks.mjs proof KAD7a` and `node autobuild/steps/tada-checks.mjs proof KAD7d` pass
- `kills.test.ts` holds the fixed points: before and after each commit of a stage
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS15a` passes, last of all your `save TADAS15a` (contract file,
  section 1); the report has `Rule 14:`, `KAD7a:`, `KAD7d:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- Size (TADAS15b).

## Review

By an agent that did not see the work, on Opus at high effort. Do the kills really reach every stage? The report shows how many
fell in each.
