# TADMS32 · Licences and acceptance

- Mark: after TADS, TADK, TADH, TADT, TADY. All of them must be in `origin/main`, and `main` merged into this branch, before this
  step starts. Read the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this
  brief.
- Requirements: all of them.
- Beside: nothing; it is built alone.

## Outcome

The track is proven as a whole, every reading stands beside its target and its value at the start, and what TADI and TADA share with
it is connected or left to them in writing.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- autobuild/SPEC.md, "KPIs of this track", "Frozen clauses changed", "Ready"
- autobuild/CHAIN_C.md differences 5, 8, 9; autobuild/CHAIN_E.md difference 12
- docs/BUILD_REPORT.md, the last sections (form)

## Owns

- `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md`, `docs/acceptance/suites.json`, `THIRD_PARTY.md`
- connecting what was merged meanwhile: `packages/server/src/advertising/managed/`,
  `packages/server/test/advertising/managed/{page-proof-leads,wanted-platforms}.test.ts`, `packages/server/src/jobs/index.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- **Look again what is in `main` now** (`git ls-tree origin/main packages/server/src/advertising/`; the track session has merged
  it). TADI is there: `registerPageProof`, `giveUpPage`, `page-proof-leads.test.ts` as TADMS16b says. TADA is there:
  `registerWantedPlatforms` and `wanted-platforms.test.ts` as TADMS13c says. Neither: the lines in `docs/DECISIONS.md` are exact.
  `connects` proves it, and also that the last list of kinds of `ads_due` holds `accounts` and `deposits`.
- In this order, one at a time: `pnpm check:licences`; K1, K2, K4, K6 with the reading at the plan commit beside each (`git show
  <plan commit>:autobuild/kpi.json`); KAD17, KAD22, KAD23, KAD24, KAD25 with their planted runs, and KAD2, once more in this step
  (`proof <name> TADMS32`).
- The full `pnpm verify` to its end is your `save` run; `pnpm accept:run --only verify` would be stopped at 1,000 s, so the gate
  runs the other suites with `--strict`. A line in `docs/DECISIONS.md` says so.
- A failure in our code is `STATUS: BLOCKED` with the command and its last thirty lines, unless it is the connecting above. A red
  test outside the track: contract section 1.
- The report has `Deploy:` ("migrations 4120, 4121 and 4122 run; no variable is needed; nothing opens until staff set `opening` and
  `deposits`"; add 4123 if it exists), `Deleted files:`, `For the chain session:`, `TADI and TADA:`.

## Done when

- every command above passes and its reading stands in `docs/BUILD_REPORT.md` with target, start value and verdict
- `attacks --all`, `connects`, `contract` and `clean` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadk tadh tadt tady`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed`,
  `pnpm check:licences`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate`, `pnpm kpi:k6 --gate`, `node
  autobuild/steps/tadm-checks.mjs proof KAD17 TADMS32`, `node autobuild/steps/tadm-checks.mjs proof KAD17-planted TADMS32`, `node
  autobuild/steps/tadm-checks.mjs proof KAD22 TADMS32`, `node autobuild/steps/tadm-checks.mjs proof KAD22-planted TADMS32`, `node
  autobuild/steps/tadm-checks.mjs proof KAD23 TADMS32`, `node autobuild/steps/tadm-checks.mjs proof KAD24 TADMS32`, `node
  autobuild/steps/tadm-checks.mjs proof KAD25 TADMS32`, `node autobuild/steps/tadm-checks.mjs proof KAD2 TADMS32`, `node
  autobuild/steps/tadm-checks.mjs attacks --all`, `node autobuild/steps/tadm-checks.mjs connects`, `node
  autobuild/steps/tadm-checks.mjs clean`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS32`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS32` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Deploy:`, `Deleted files:`, `TADI and
  TADA:`, `For the chain session:`

## Out of scope

- Merging `main`, the archive, deleting autobuild/specs/TADM/, `pnpm test:e2e` (the track session at closing).

## Review

By an agent that did not see the work, on Opus at high effort. Compare three readings with the files they came from. Read the
connecting of TADI and TADA, if any, as a change to tenant isolation. A reviewer does not run the full `pnpm verify` (contract
section 1).
