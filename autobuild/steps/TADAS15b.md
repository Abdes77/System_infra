# TADAS15b · Size and normal pages, KAD7b and KAD7c

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1429, Q41.1424. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1429 Q41.1424`

## Outcome

Five thousand tenants are planned in the five days with one worker, and nobody who works in the app notices.

## Read

- autobuild/steps/TADA-contract.md (all of it); autobuild/steps/TADA-budget.md
- tools/kpi/ads-planner.mjs; tools/kpi/ads-server.mjs, its parts KAD11 and KAD12 (size, others not slowed); tools/kpi/limits.mjs
  (KL1)

## Owns

- tools/kpi/ads-planner.mjs (KAD7b, KAD7c), tools/kpi/ads-planner-child.ts and the tool's test; a fault of the track at its
  cause

## Do not change

- packages/server/test/advertising/planner/cases/**.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- KAD7b: 5,000 tenants due by `monthlyAt`, half with news, half without; the stand-in answers after 5 seconds of the set clock;
  one worker process. Read: the last run's end against the five days; requests of a first plan at most 25, without news 0; p95
  of our own work per slice at most 1 second (the model's time taken off).
- KAD7c: p95 of `records.list` and of the home page's procedures while plans are made against none, interleaved, at least 300
  calls each: at most 1.05 times.
- What had to be simulated instead of waited for stands beside the reading.
- An index or a query that has to change is changed in our own files; one in another track's is reported.

## Done when

- `node tools/kpi/ads-planner.mjs --only KAD7b --gate` and `--only KAD7c --gate` pass; the readings with their spread stand in
  the report
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests tools/kpi/test/ads-planner.test.ts`,
  `node autobuild/steps/tada-checks.mjs proof KAD7b`, `node autobuild/steps/tada-checks.mjs proof KAD7c`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS15b` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `KAD7b:`,
  `KAD7c:`, `Size:`

## Out of scope

- Tuning beyond the targets.

## Review

By an agent that did not see the work, on Opus at high effort. Is the clock honest: what would the same load take in real time?
A reviewer does not run the full `pnpm verify`.
