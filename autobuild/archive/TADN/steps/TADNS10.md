# TADNS10 · Documents

## Outcome

Whoever builds TADP or TADX, or later changes a formula, finds in the documents what the package does,
which rules it follows and how a change is made. Only lines are added; nothing another track wrote
changes.

## Read

- autobuild/SPEC.md: Q41.212, "Decisions taken by default", "Out of scope", "What changes for people using
  the app"
- autobuild/reports/TADNS09.md (all), TADNS09.verify.json and its readings in docs/KPI_LOG.md (last rows), `autobuild/kpi.json`
  (K6), docs/acceptance/suites.json (`check:selftest`, `frozen:reviewed`, `e2e-gate:reviewed`); the first line
  and the `Finds:` line of the reports of TADNS01 to TADNS08
- packages/ads-signals/src/index.ts, the file names under packages/ads-signals/src and test
- docs/ARCHITECTURE.md lines 38 to 72 and 114 to 130 (dependency table and import notes), lines 1498 to
  1530 (a library section to follow); docs/HOWTO.md lines 1466 to 1518; docs/BUILD_REPORT.md from
  "## Final build, track T17P" to its end; the track's section of docs/DECISIONS.md

## Owns

- docs/ARCHITECTURE.md: the line `ads-signals   -> (none)` in the table of section 2; a note "- `packages/ads-signals`
  imports nothing …" beside those of the other libraries (which package may import it: none yet,
  `packages/server` with TADP); one section `## 6<next free letter>. Advertising signals (track TADN)` after the
  other library sections
- docs/HOWTO.md: a section `## Change a formula or a default of the advertising signals` at the end
- docs/BUILD_REPORT.md: a section `## Final build, track TADN` at the end
- docs/DECISIONS.md: `- TADNS10:` lines in the track's section

## Do not change

- Any existing line of these files (the gate counts removed lines), any other document, any code.
- docs/HUMAN_TODO.md: the track needs nothing from the owner.

## Interfaces

- ARCHITECTURE: design section 14.6 and the spec as sources; one line per file of `src`; per function its
  question, inputs and the rule that decides; the rules of Q41.203 (`TypeError` messages, "rounded values
  decide", order) and Q41.210 (what `src` may use); the tests (cases, `reference.ts`, generated inputs,
  `golden.json`) and `pnpm test packages/ads-signals`.
- HOWTO, in this order: the case in `test/cases` first, with the calculation; the change in `src`; the
  reference if the formula changed; `node --experimental-strip-types packages/ads-signals/test/golden-run.ts
  --write` in the same commit; a line in docs/DECISIONS.md; the tests; and that a changed default
  will reach every policy of TADP that does not set that parameter itself.
- BUILD_REPORT: what was built and that nothing changes for people using the app; the steps with their
  state; commands and results (the `pnpm verify` of TADNS09 with time and counts from its
  proof, the acceptance suites, `pnpm kpi:k6 --gate`); the measures KAD6 (signals part), reference values, splits and
  K6 against their targets; `Deploy: nothing`; `Not verified:` (`pnpm test:e2e` and the full verify at
  closing, GitHub's checks as the other machine for the golden file; no real advertising figures were used).
- DECISIONS, what TADP and TADX rely on, where the earlier steps have not written it yet: a test with too few tries
  stays `insufficient_data` after `maxDays`, so TADX ends it itself; one lead after 14 days of none is `high`,
  so TADP's `notify_anomaly` filters leads; locked items above the total throw, so TADP adds them up first; the items
  A and B of Q41.209 get 800 and 800 of 1600 but 1200 and 399 of 1599, because one unit too little lets every
  item fall to its minimum, so TADP lowers a total in steps where it does not want that;
  `params` of a policy are merged over `DEFAULTS` before the call, and an unknown member throws; a figure's
  platform is unknown to the package (design A21 is TADP's).

Plain words and short sentences. State only what the files and reports show.

## Done when

- `node autobuild/steps/tadn-checks.mjs docs` exits 0
- `node tools/verify.mjs --only check` exits 0
- the report has the line `Sections:` with the headings added
- no full `pnpm verify` is needed: this step changes documents only (contract section 6)

## Out of scope

- docs/design, docs/plan, docs/REQUIREMENTS.md, CLAUDE.md, docs/README.md (no new document). Moving the run
  into the archive and the reports of other tracks in `autobuild/reports` (the track session).
