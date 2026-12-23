# TADCS17b · Acceptance

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. **Written before that merge**: read docs/DECISIONS.md,
  "TADC: names that differ from the spec", first; the merged code wins over this brief. A behaviour that is missing: `STATUS:
  BLOCKED` with the exact text, never a stand-in.
- Requirements: Q41.1729, Q41.1730, Q41.1731, Q41.1732, Q41.1733. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1729
  Q41.1730 Q41.1731 Q41.1732 Q41.1733`

## Outcome

The track is proven as a whole, every reading beside its target and beside the reading at the start, ready for closing.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 6` (of `autobuild/steps/TADC-common.md`;
  "section" and "default" below mean its sections and the points of its section 4)
- autobuild/SPEC.md: "KPIs of this track", "What changes for people using the app"
- autobuild/CHAIN_C.md, differences 5, 8, 9; autobuild/CHAIN_E.md, difference 12
- `autobuild/kpi.json`; docs/BUILD_REPORT.md, the section of this track

## Owns

- `docs/BUILD_REPORT.md`
- `docs/KPI_LOG.md`
- `docs/acceptance/suites.json`
- `THIRD_PARTY.md`
- `docs/DECISIONS.md`

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- **Quote** KAD5, KAD36, KAD37, KAD38 as their gates wrote them, each with its step and seed; when code of
  `packages/server/src/advertising/results/` changed after one of them (`git log`), say so, and it is run again. Put the reading
  of K1, K2, K4, K6 at the plan's commit beside today's (`git show <commit>:autobuild/kpi.json`). KAD13 is the full `pnpm
  verify` with K1 and K2.
- The full `pnpm verify` to its end is your last run; it stands for `pnpm accept:run --only verify`, which stops at 1,000 s
  (CHAIN_C, differences 5 and 8). No limit is raised, no test removed or loosened.
- `Deploy:` "migrations 4160 and 4161 run; no variable is needed; nothing runs until `advertising.results` is on". `Deleted
  files:` the output of `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`, which is empty.
- `Not verified:` no platform was called; how Meta and LinkedIn treat a repeat from a server; what a platform counted of what it
  took; whether TADL2 is in `main` and its `tieConversion` behaves like the simulated one (if it is not: whichever merges later
  checks it). `Fable reviews:` the three steps, on which model each ran, and which of their files changed since.
- A failure is `STATUS: BLOCKED` with the command and its last thirty lines; mend no code here.

## Done when

- docs/BUILD_REPORT.md has every KPI of the track with target, reading and verdict; a missed target is said to be missed
- every command of the plan for this step exits 0
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadi`, `node autobuild/steps/tadc-checks.mjs attacks --all`, `node
  autobuild/steps/tadc-checks.mjs clean`, `pnpm check:licences`, `pnpm accept:run --only check:selftest --strict`, `pnpm kpi:k1
  --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate`, `pnpm kpi:k6 --gate`, `node autobuild/steps/tadc-checks.mjs scope
  TADCS17b`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/tadc-checks.mjs
  save TADCS17b` ends with exit 0 (the full `pnpm verify`) and the report has its line `Verify: exit 0 in <s> s`; the report
  also has `Rule 14:`, `Provides:`, `Deviations:`, `Readings:`, `Deploy:`, `Deleted files:`, `Not verified:`, `Fable reviews:`,
  `For the chain session:`

## Out of scope

- Merging `main`, `pnpm test:e2e`, the archive, the message "ready": the track session.
