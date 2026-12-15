# TVSPS06 · Acceptance: three verify runs under 1,000 s, counts, browser suite, under-load runs; documents

## Outcome

The track's target is shown with its own numbers and written down where the next tracks look
(QVSP.4, QVSP.5 of `autobuild/SPEC.md`; KPIs KVSP1 to KVSP3 of `autobuild/plan.json`). This step
changes no code: it runs the suites, reads the results and writes added sections in the shared
documents (rule 4 of `autobuild/CHAIN.md`, "Rules that keep parallel tracks from colliding": add
your own section and lines, rewrite nothing other tracks wrote). If a suite fails or a run is over
1,000 s, do not repair code: report `STATUS: BLOCKED` with the numbers (the chain session decides).

**Run** (each long command in the background, `> .tmp/tvsp/s06-<name>.log 2>&1`, blocking waits
of up to 9 minutes; one at a time, nothing else running):
1. `pnpm accept:run --only verify --strict` three times in a row; after the last,
   `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify`. Read each
   run's `seconds` from `docs/acceptance/suites.json` (entry `verify`) right after it, and the
   per-phase seconds from its log.
2. `pnpm accept:run --only test:split,test:legacy,check:selftest --strict`.
3. `pnpm accept:run --only test:e2e --strict`, then `node tools/accept/run.mjs --floor` (the
   browser suite still passes in full; the track added no browser test).
4. The two KVSP3 runs of `tools/test/under-load.mjs` exactly as the checks of TVSPS04 in
   `autobuild/plan.json` give them.
5. GitHub: main's last verify job time, read as TVSPS01 did (`GitHub:` line). This branch gets a
   GitHub run only on its pull request at the closing: say so in the build report under "Not
   verified" (the chain session reads that run).

**Write:**
- `docs/KPI_LOG.md`, in the section `## Track TVSP` that TVSPS01 started: one row per verify run
  (`KVSP1`, seconds, against TVSPS01's baseline and the 1,000 s target), one `KVSP2` row (files,
  tests, skipped, and the tests the track added, from the compare line), two `KVSP3` rows (the
  `under-load:` summaries).
- `docs/ARCHITECTURE.md`: a new last section `## pnpm verify under its limit (track TVSP)`: the
  phases and how they run (from `tools/verify.mjs` and its runner module), the vitest layout
  after TVSPS03 (workers, projects or shards, global setup, scratch-database templates if any),
  `.tmp/verify` and `tools/test/count.mjs`, `tools/test/under-load.mjs`, the licence check's
  engine; each with the file it lives in. Name the older "about three minutes" line of the
  commands table as superseded by this section; do not edit that line.
- `docs/HOWTO.md`: a new section `## Keep pnpm verify under its limit`: the 1,000 s limit and
  where it is set (never raised), how to find the slowest files (`count.mjs --slowest`), how to
  prove no test was lost (`count.mjs --compare`, `--moves`), how to run a test under load
  (`under-load.mjs`), and the repairs allowed and forbidden (from the TVSPS05 brief).
- `docs/BUILD_REPORT.md`: a new last section `## Final build, track TVSP` with a table
  `| Requirement | Result | Evidence |`, one row per `QVSP.1` to `QVSP.5` (rows start
  `| QVSP.<n> |`; QVSP.4's row prints the test count before and after), the KPI readings,
  `Not verified:` (at least the GitHub run of this branch), and
  `For the chain session:` (the FINDINGS rows of 10 and 14 December 2026 on verify time and the
  growing test database: what this track settled).
- In the build report section, a line `Owed reviews:` naming each step whose report has a
  `Changed sensitive files:` line with files (TVSPS04) and those files, or `Owed reviews: none`
  (the track session adds the `autobuild/FABLE_OWED.md` rows at closing).
- `docs/DECISIONS.md`: lines `- TVSPS06: …` at the end (readings and anything not met).

## Read

- `autobuild/SPEC.md`; the reports `autobuild/reports/TVSPS01.md` to `TVSPS05.md` (and their
  `.review.md`)
- `docs/KPI_LOG.md` (the `## Track TVSP` section), `docs/BUILD_REPORT.md` (the last
  `## Final build, track …` section, as the model), `docs/HOWTO.md` (section "Write a test that
  runs beside the whole suite"), `docs/ARCHITECTURE.md` (section "16. Commands", the row
  `pnpm verify`)
- `tools/accept/run.mjs` (the header comment only)

## Owns

- `docs/KPI_LOG.md`, `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/BUILD_REPORT.md`,
  `docs/DECISIONS.md` (added sections and lines only), `docs/acceptance/suites.json` (written by
  `accept:run`)

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: all code (`packages/`, `apps/`,
`tools/`, `templates/`, `e2e/`, `vitest.config.ts`, `turbo.json`, `package.json`), frozen
contracts, `.github/`, `docs/HUMAN_TODO.md`, `docs/RUNBOOK.md`. No line of the shared documents is
removed (the gate checks it).

## Interfaces

- Consumes: everything of TVSPS01 to TVSPS05.

## Done when

- `pnpm verify` exits 0 within the gate's 1,000 s, and then
  `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify` passes.
- `pnpm accept:run --only verify --strict` passed three times in a row (each under the suite's
  1,000 s), and the compare passed after the third.
- `pnpm accept:run --only test:split,test:legacy,check:selftest --strict` and
  `pnpm accept:run --only test:e2e --strict` pass; `node tools/accept/run.mjs --floor` exits 0.
- Both under-load runs pass 20/20.
- `node tools/checks/kpi-log.mjs KVSP1`, `… KVSP2`, `… KVSP3` exit 0.
- The four sections exist with the names above (`## pnpm verify under its limit (track TVSP)`,
  `## Keep pnpm verify under its limit`, `## Track TVSP`, `## Final build, track TVSP`), the
  HOWTO section names `count.mjs --compare`, `under-load.mjs` and `1,000 s`, the architecture
  section names `tools/test/count.mjs`, `tools/test/under-load.mjs`, `.tmp/verify` and
  `tools/verify.mjs`; `node tools/checks/report.mjs` exits 0; no line was removed from those
  documents; `docs/DECISIONS.md` ends with your `- TVSPS06:` lines.

## Out of scope

- Any repair of code or tests (report BLOCKED with numbers instead); the closing of the track
  (pull request, merge of main) belongs to the track session.
