# TADAS18b · Licences and acceptance

- Mark: after TADK, TADS, TADW and the budget list of part 39 (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1431`

## Outcome

The track is proven as a whole, with every reading beside its target, ready for closing.

## Read

- autobuild/steps/TADA-contract.md
- `node autobuild/steps/tada-checks.mjs req kpis`; docs/BUILD_REPORT.md, our section
- autobuild/CHAIN_C.md, differences 5, 8 and 9

## Owns

- docs/BUILD_REPORT.md (readings), and what the measurements write: autobuild/kpi.json, docs/KPI_LOG.md,
  docs/acceptance/suites.json

## Do not change

- Code, tools, tests. A failure is `STATUS: BLOCKED` with the command and its last thirty lines.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- In this order, one at a time: `git rev-parse --is-shallow-repository` prints `false` (else `git fetch --unshallow origin`);
  `pnpm check:licences`; each `proof <name>` of KAD7, KAD8, KAD8-planted, KAD8a, KAD7a, KAD7b, KAD7c, KAD7d (a record on exactly
  this code counts, the rest runs); `node tools/kpi/ads-text.mjs --gate`; `pnpm kpi:k1 --gate`, `kpi:k2`, `kpi:k4`, `kpi:k6`,
  each beside the reading at the plan commit (`git show <plan commit>:autobuild/kpi.json`).
- The full `pnpm verify` to its end is your `save` run. It stands in for `pnpm accept:run --only verify`, which stops at 1,000
  s; the gate runs the other suites with `accept:run`. One DECISIONS line.
- docs/BUILD_REPORT.md, our section, gets the table `| KPI | Target | Reading | Verdict |`; the cell Reading begins with the
  `value` of autobuild/kpi.json as JSON (`{"navP95Ms":80.3,"shellKb":319.71}`), then a semicolon and words of the `detail`; the
  verdict is `pass`; the command `readings` compares them.
- The report's `Deploy:` is the sentence of docs/BUILD_REPORT.md; `Fable owed:` lists the steps whose Fable review was done on
  Opus, or none.

## Done when

- every command above passes and its reading stands in docs/BUILD_REPORT.md with target and verdict
- `node autobuild/steps/tada-checks.mjs clean` passes
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS18b` passes, last of all your `save TADAS18b` (contract file,
  section 1); the report has `Readings:`, `Deploy:`, `Deleted files:`, `Fable owed:`, `For the chain session:` and the line
  `Verify: exit 0 in <s> s`

## Out of scope

- Merging `main`, `pnpm test:e2e`, the archive (the track session).

## Review

None: `why` of the step in autobuild/plan.json says what proves it.
