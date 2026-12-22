# TADAS18b · Licences and acceptance

- Mark: after TADK, TADS, TADW and the budget list of part 39. It does not start before TADK, TADS, TADW are in `origin/main`
  and `main` is merged in here, **and not before the corrected list of part 39 stands in autobuild/steps/TADA-budget.md**
  (contract file, section 2). Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins
  over this brief. Run `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget` before anything else: when it fails,
  change nothing and report `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1431. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1431`

## Outcome

The track is proven as a whole, with every reading beside its target, ready for closing.

## Read

- autobuild/steps/TADA-contract.md (all of it); autobuild/steps/TADA-budget.md
- `node autobuild/steps/tada-checks.mjs req kpis`; docs/BUILD_REPORT.md, our section
- autobuild/CHAIN_C.md, differences 5, 8 and 9

## Owns

- docs/BUILD_REPORT.md (readings), and what the measurements write: autobuild/kpi.json, docs/KPI_LOG.md,
  docs/acceptance/suites.json

## Do not change

- Code, tools, tests. A failure is `STATUS: BLOCKED` with the command and its last thirty lines.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- In this order, one at a time: `git rev-parse --is-shallow-repository` prints `false` (else `git fetch --unshallow origin`);
  `pnpm check:licences`; each `proof <name> TADAS18b` of KAD7, KAD8, KAD8-planted, KAD8a, KAD7a, KAD7b, KAD7c, KAD7d (each once
  in this step, whatever was recorded before); `node tools/kpi/ads-text.mjs --gate`; `pnpm kpi:k1 --gate`, `kpi:k2`, `kpi:k4`,
  `kpi:k6`, each beside the reading at the plan commit (`git show <plan commit>:autobuild/kpi.json`).
- The full `pnpm verify` to its end is your `save` run. It stands in for `pnpm accept:run --only verify`, which stops at 1,000
  s; the gate runs the other suites with `accept:run`. One DECISIONS line.
- The report's `Deploy:` is the sentence of docs/BUILD_REPORT.md; `Fable owed:` lists the steps whose Fable review was done on
  Opus, or none.

## Done when

- every command above passes and its reading stands in docs/BUILD_REPORT.md with target and verdict
- `node autobuild/steps/tada-checks.mjs clean` passes
- the other commands of the gate pass: `test "$(git rev-parse --is-shallow-repository)" = false`, `pnpm check:licences`,
  `node autobuild/steps/tada-checks.mjs proof KAD7 TADAS18b`, `node autobuild/steps/tada-checks.mjs proof KAD8 TADAS18b`,
  `node autobuild/steps/tada-checks.mjs proof KAD8-planted TADAS18b`,
  `node autobuild/steps/tada-checks.mjs proof KAD8a TADAS18b`, `node autobuild/steps/tada-checks.mjs proof KAD7a TADAS18b`,
  `node autobuild/steps/tada-checks.mjs proof KAD7b TADAS18b`, `node autobuild/steps/tada-checks.mjs proof KAD7c TADAS18b`,
  `node autobuild/steps/tada-checks.mjs proof KAD7d TADAS18b`, `node tools/kpi/ads-text.mjs --gate`, `pnpm kpi:k1 --gate`,
  `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate`, `pnpm kpi:k6 --gate`, `node autobuild/steps/tada-checks.mjs docs`,
  `node autobuild/steps/tada-checks.mjs clean`,
  `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw budget`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS18b` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Readings:`, `Deploy:`,
  `Deleted files:`, `Fable owed:`, `For the chain session:`

## Out of scope

- Merging `main`, `pnpm test:e2e`, the archive (the track session).

## Review

By an agent that did not see the work, on Opus at high effort. Compare every reading in the documents with the file the tool
wrote. Do not repair code. A reviewer does not run the full `pnpm verify`.
