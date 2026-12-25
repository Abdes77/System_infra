# TADVS10B · [needs TADS] Acceptance

- Mark: needs TADS.
- Requirements: all; the KPI table of autobuild/SPEC.md.

## Outcome

Every promise of the track stands beside its reading, taken on the final code, ready for closing.

## Read

- autobuild/steps/TADV-contract.md; autobuild/SPEC.md, "KPIs of this track" and "What changes for people using the app"
- docs/BUILD_REPORT.md, the section of this track; what TADVS10A wrote: `git log --grep '^TADVS10A' -p -- docs`;
  autobuild/kpi.json as it is and at the start: `git show $(git log --format=%H --grep='^autobuild: plan for erp-final-TADV' |
  tail -1):autobuild/kpi.json`
- autobuild/CHAIN_C.md, differences 5, 8 and 9

## Owns

- docs/BUILD_REPORT.md (readings); what the measurements write: autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance/suites.json

## Do not change

- Code, tests, tools. A command that fails is `STATUS: BLOCKED` with the command and its last thirty lines. **A missed time target
  is no failure:** it is reported as `MISSED` with its cause and never as met.

## Interfaces and what is settled

- First of all: `git rev-parse --is-shallow-repository` prints `false`, else `git fetch --unshallow origin` (a new container is a
  shallow clone; `frozen.mjs --reviewed` and `C` need the history).
- One at a time, nothing beside it, in this order: `pnpm check:licences`; `pnpm kpi:k1 --gate`, `kpi:k2`, `kpi:k4` (its reading
  names 4190, 4191 and 4193), `pnpm kpi:k6 --gate` (as the spec has it), each with the reading at the start beside it; `proof KAD20`, `proof KAD20-planted`,
  `proof KAD21-events`, `proof KAD21-rest`, each with `TADVS10B`; a record on the same code counts.
- **Differs from the spec:** the full `pnpm verify` is your `save` run, not `pnpm accept:run --only verify`, which is stopped at
  1,000 s on this container (`autobuild/CHAIN_C.md`, difference 5). The gate runs
  `pnpm accept:run --only check:selftest,frozen:reviewed --strict`. A line in docs/DECISIONS.md says so.
- KAD13 (leaks) is the reading of K1 and of the full run.
- **No suite is added to the core list of `tools/accept/suites.json`**: it is full for good (board, 730 and 764). KAD20 and KAD21 stand
  outside the acceptance run with their own commands and readings; docs/BUILD_REPORT.md and the report say of both "not in the
  acceptance run yet". No limit is lowered or raised for it.
- What this track says of an open security fault in docs/BUILD_REPORT.md and the report is its number, area, severity and who
  repairs it (contract, section 3).
- For the track session the report has: `Deploy:` ("migrations 4190, 4191 and 4193 run; no variable; nothing new runs but the meters of
  tenants that have `advertising.core`; `advertising.workflows` is granted to nobody while a build older than TADVS03 serves or is the
  target of a rollback"), `Account:` (`workflows.event-trigger` `'drops'`, `advertising.meters` `'records'`: written at their `defineJob`, or
  to be written when chain F's form is in `main`), `Deleted files: none`, `Fable owed:` (none, or TADVS07), `For the screens:` (the
  section of TADVS10A's report, whole), `For the chain session:` (the sentence for design part 9; the point on docs/WORKFLOWS.md, "Feature
  keys", of TADVS10A; what TADI must add; `setSwitch` of TADO for the two columns; that 4193 is this track's migration, 4192 is TADR's), and the reminder `autobuild/specs/TADV/ is deleted by the track
  session once the archive holds the final spec`: no builder deletes it.
- `pnpm test:e2e`, the merge of `main` and the archive are the track session's at closing.

## Done when

- every command above ended with exit 0, and docs/BUILD_REPORT.md has a table with KPI, target, reading at the start, reading now
  and verdict (`met` or `MISSED` with its cause) for KAD13, KAD20, KAD21, K1, K2, K4 and K6
- each sentence TADVS10A wrote was read against the code it speaks of; a wrong one is named in the report (`Documents:`)
- the report has `Targets:` with every missed target, for the "ready" message, and one line per requirement Q41.2001 to Q41.2035
  with the test or file that proves it
- `C reviewed`, `C needs`, `C clean`, `C scope`, the three `--only` phases pass; last `C save TADVS10B`; the report has
  `Verify: exit 0 in <s> s`, `Deploy:`, `Account:`, `Deleted files:`, `Fable owed:`, `For the screens:`, `For the chain session:`

## Out of scope

- Repairing anything.
