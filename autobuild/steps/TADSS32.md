# TADSS32 · Licences and acceptance

- Mark: needs TADK and TADH. Exactly: everything before it. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ
  from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1197, Q41.1101. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1197 Q41.1101`

## Outcome

The track is proven as a whole, with every reading beside its target, ready for closing.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/SPEC.md, "KPIs of this track", Q41.1197
- autobuild/CHAIN_C.md differences 5, 8, 9
- docs/BUILD_REPORT.md, the section of this track

## Owns


- docs/BUILD_REPORT.md (readings), what the measurements write: autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance/suites.json (what the runs write themselves, no new suite);
  THIRD_PARTY.md if a file was copied without a row

## Do not change

- Code, tools, tests of others. A failure is `STATUS: BLOCKED` with the command and its last thirty lines.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `git rev-parse --is-shallow-repository` prints `false`, else `git fetch --unshallow origin`.
- `text-lengths.test.ts` (Q41.1197) exists since TADSS02c and passes: name its reading in docs/BUILD_REPORT.md.
- In this order, one at a time: `pnpm check:licences`; KAD1 (`proof KAD1 TADSS32`); `pnpm kpi:k1 --gate`, `k2`, `k4`, `k6`, with the
  reading at the plan commit beside each (`git show <plan commit>:autobuild/kpi.json`); then KAD2, KAD3, KAD11, KAD12, each once in
  this step whatever was recorded before: `tads-checks.mjs proof <name> TADSS32`; the gate accepts that record while the code is the
  same. The records of KAD1, KAD2 and KAD3 with `TADSS32` may have been made while TADSS33 was written; KAD11 and KAD12 run here, alone.
- The full `pnpm verify` to its end is the session's full run (contract section 1); it stands in for `pnpm accept:run --only verify`, which is stopped at 1,000
  s. The gate runs `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`. A line in docs/DECISIONS.md
  says so.
- **Our suites are not in the acceptance core** (order 764: it is full; `tools/accept/suites.json` and docs/acceptance/suites.json get no suite of ours): KAD2, KAD3, KAD11, KAD12 and the track's tests stand in docs/BUILD_REPORT.md with their own commands and readings as "not in the acceptance run yet".
- The report has `Deploy:`: "nothing new runs until a feature key is on and the platform's variables are set; migrations 4110 to
  4119 run; no variable is needed to start", `Deleted files: none`, `Fable owed:` (the steps), `For the chain session:`, and `Not met:` ("none", or the tax before a charge: contract section 14, TADSS33).

## Done when

- every command above passes and its reading stands in docs/BUILD_REPORT.md with target and verdict
- `node autobuild/steps/tads-checks.mjs attacks --all`, `contract`, `clean` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Deploy:`, `Deleted files:`, `Fable owed:`,
  `For the chain session:`

## Out of scope

- Merging `main`, `pnpm test:e2e`, the archive (the track session).
