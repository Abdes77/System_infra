# TADPS16a · [after TADS] Licences and acceptance
Mark: after TADS. It needs the whole track on TADS's merged code.

Requirements: Q41.1330. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1330`

## Outcome

The track is proven as a whole: every measure has a reading of exactly this code beside its target.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, "KPIs of this track", "What changes for people using the app", "Frozen clauses changed"
- autobuild/CHAIN_C.md differences 5, 8 and 9
- docs/BUILD_REPORT.md: the section of TADS as a pattern

## Owns

- docs/BUILD_REPORT.md: the section of this track with its readings
- what the measures write: autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance/suites.json
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- Code, tests, tools. A failure is `STATUS: BLOCKED` with the command and its last thirty lines.
- packages/server/test/advertising/policies/cases/** — the specification
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- One at a time, in this order: `pnpm check:licences`; `proof KAD1`; `proof` of K1, K2, K4, K6, each with the reading at the plan
  commit beside it (`git show <plan commit>:autobuild/kpi.json`); `proof` of KAD2, KAD2-planted, KAD6, KAD6a, KAD6a-planted,
  KAD6b, KAD6c, KAD6d, KAD6e.
- The full `pnpm verify` to its end is your `save` run. It stands in for `pnpm accept:run --only verify`, which is stopped at
  1,000 s (`autobuild/CHAIN_C.md`, difference 8); a line in docs/DECISIONS.md says so.
- The report has the lines `Deploy:` (the sentence of the spec, with `4132` only if it was written), `Deleted files: none`, `Fable
  owed:` (the open lines, or none), `Frozen clauses:`, `For the chain session:`.

## Done when

- every command above passed, and docs/BUILD_REPORT.md has target, reading and verdict for each KPI
- `attacks --all` and `clean` pass
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising` passes, and so do `pnpm check:licences`, `node
  autobuild/steps/tadp-checks.mjs proof KAD1`, `node autobuild/steps/tadp-checks.mjs proof K1`, `node
  autobuild/steps/tadp-checks.mjs proof K2`, `node autobuild/steps/tadp-checks.mjs proof K4`, `node
  autobuild/steps/tadp-checks.mjs proof K6`, `node autobuild/steps/tadp-checks.mjs proof KAD2`, `node
  autobuild/steps/tadp-checks.mjs proof KAD2-planted`, `node autobuild/steps/tadp-checks.mjs proof KAD6`, `node
  autobuild/steps/tadp-checks.mjs proof KAD6a`, `node autobuild/steps/tadp-checks.mjs proof KAD6a-planted`, `node
  autobuild/steps/tadp-checks.mjs proof KAD6b`, `node autobuild/steps/tadp-checks.mjs proof KAD6c`, `node
  autobuild/steps/tadp-checks.mjs proof KAD6d`, `node autobuild/steps/tadp-checks.mjs proof KAD6e`, `node
  autobuild/steps/tadp-checks.mjs attacks --all`, `node autobuild/steps/tadp-checks.mjs clean`, `pnpm accept:run --only
  check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `needs
  files`, `frozen`, `reviewed --all` exit 0; the report has the lines `Rule 14:`, `Provides:`, `Deploy:`, `Deleted files:`, `Fable
  owed:`, `For the chain session:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS16a` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Documents (TADPS16b). Merging `main`, `pnpm test:e2e`, the archive: the track session.

## Review

By an agent that did not see the work, on Opus at high effort. Compare three readings with their records; run none of the long
measures again. A reviewer does not run the full `pnpm verify` (contract section 1).
