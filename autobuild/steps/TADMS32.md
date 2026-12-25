# TADMS32 · Licences and acceptance

- Mark: after TADS, TADK, TADH, TADT. All of them must be in `origin/main`, and `main` merged into this branch, before this
  step starts. Read the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this
  brief. TADY is not needed.
- Requirements: all of them.

## Outcome

The track is proven as a whole, every reading stands beside its target and its value at the start, and what TADI and TADA share with
it is connected or left to them in writing.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 5 6.12 8`
- autobuild/SPEC.md, "KPIs of this track", "Frozen clauses changed", "Ready"
- autobuild/CHAIN_C.md differences 5, 8, 9; autobuild/CHAIN_E.md difference 12
- docs/BUILD_REPORT.md, the last sections (form)

## Owns

- `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md`, `docs/acceptance/suites.json`, `THIRD_PARTY.md`, `docs/DECISIONS.md`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- This step changes no product code, because nobody reviews it. `connects` red (TADI or TADA came into `main` after TADMS31r):
  `STATUS: BLOCKED` with the output; the orchestrator adds a step with an independent review.
- In this order, one at a time: `pnpm check:licences`; K1, K2, K4, K6 with the reading at the plan commit beside each (`git show
  <plan commit>:autobuild/kpi.json`); KAD17, KAD22, KAD23, KAD24, KAD25 with their planted runs, and KAD2, once more in this step
  (`proof <name> TADMS32`).
- The full `pnpm verify` to its end is your `save` run; `pnpm accept:run --only verify` would be stopped at 1,000 s, so the gate
  runs the other suites with `--strict`. A line in `docs/DECISIONS.md` says so.
- **The acceptance core is full** (contract section 4): KAD17, KAD22, KAD23, KAD24 and KAD25 stay outside
  `tools/accept/suites.json`; each has its command, its reading and the words "not in the acceptance run yet" in
  `docs/BUILD_REPORT.md`.
- A failure in our code is `STATUS: BLOCKED` with the command and its last thirty lines, never mended here. A red test outside the
  track: contract section 1.
- The report has `Deploy:` ("migrations 4120 to 4123 and 4126 run; no variable is needed; nothing opens until staff set `opening`
  and `deposits`, and no managed money is spent before TADM2 is in `main`"; add 4124 and 4125 if they exist), `Deleted files:`,
  `For the chain session:`, `TADI and TADA:`.

## Done when

- every command above passes and its reading stands in `docs/BUILD_REPORT.md` with target, start value and verdict
- `attacks --all`, `connects`, `contract` and `clean` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadk tadh tadt`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed`,
  `pnpm check:licences`, `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`, `pnpm kpi:k1 --gate`,
  `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate`, `pnpm kpi:k6 --gate`, `node autobuild/steps/tadm-checks.mjs proof KAD17 TADMS32`,
  `node autobuild/steps/tadm-checks.mjs proof KAD17-planted TADMS32`, `node autobuild/steps/tadm-checks.mjs proof KAD22 TADMS32`,
  `node autobuild/steps/tadm-checks.mjs proof KAD22-planted TADMS32`, `node autobuild/steps/tadm-checks.mjs proof KAD23 TADMS32`,
  `node autobuild/steps/tadm-checks.mjs proof KAD24 TADMS32`, `node autobuild/steps/tadm-checks.mjs proof KAD25 TADMS32`, `node
  autobuild/steps/tadm-checks.mjs proof KAD2 TADMS32`, `node autobuild/steps/tadm-checks.mjs attacks --all`, `node
  autobuild/steps/tadm-checks.mjs connects`, `node autobuild/steps/tadm-checks.mjs clean`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS32`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS32` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Deploy:`, `Deleted files:`, `TADI and
  TADA:`, `For the chain session:`

## Out of scope

- Merging `main`, the archive, deleting autobuild/specs/TADM/, `pnpm test:e2e` (the track session at closing).

## Review

None, as the table of the spec says: the commands of this step are its proof.
