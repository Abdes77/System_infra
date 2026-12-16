# TVSPS06 · Acceptance: three verify runs in a row under 1,000 s (the first cold), counts, verify self-test, browser suite, under-load runs; documents

## Outcome

The track's target is shown with its own numbers and written where the next tracks look (QVSP.4,
QVSP.5 of `autobuild/SPEC.md`; KPIs KVSP1 to KVSP3 of `autobuild/plan.json`). This step changes no
code: it runs the suites, reads the results and adds sections to the shared documents (rule 4 of
`autobuild/CHAIN.md`, "Rules that keep parallel tracks from colliding": your own sections and
lines, nothing other tracks wrote rewritten). If a suite fails or a run is over 1,000 s, repair
nothing: report `STATUS: BLOCKED` with the numbers (the chain session decides).

**Run**, one at a time, nothing else running, each long command in the background into
`.tmp/tvsp/s06-<name>.log` (blocking waits of at most 4.5 minutes, or one read at the end):
1. The three verify runs exactly as the gate's check in `autobuild/plan.json` gives them (one
   command, which first cleans the local test database with
   `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`: closed tenants left by earlier local
   runs cost the prune case minutes, as TVSPS05a's report shows; run 1 cold, with `TURBO_FORCE=true` and `node_modules/.cache/erp-licences` deleted;
   runs 2 and 3 warm; each `pnpm accept:run --only verify --strict`, stopping at the first
   failure); it prints `verify run <i>: <s> s`. Then
   `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify`.
2. `node tools/checks/verify-selftest.mjs`.
3. `pnpm accept:run --only test:split,test:legacy,check:selftest --strict`.
4. `pnpm accept:run --only test:e2e --strict`, then `node tools/accept/run.mjs --floor` (the
   browser suite passes in full; the track added no browser test).
5. The two `tools/test/under-load.mjs` runs exactly as the gate's checks give them.
6. GitHub: main's latest verify job, read as TVSPS01 did. This branch gets a GitHub run only on its
   pull request at the closing.

**Write:**
- `docs/KPI_LOG.md`, in the section `## Track TVSP` that TVSPS01 started: one `KVSP1` row per
  verify run (seconds, cold or warm, against TVSPS01's baseline and the 1,000 s target), one
  `KVSP2` row (files, tests, skipped, and the tests the track added, from the compare line), two
  `KVSP3` rows (the `under-load:` summaries). Name any check or run you saw fail and then pass
  (a flaky one) in the note of its row.
- `docs/ARCHITECTURE.md`: a new last section `## pnpm verify under its limit (track TVSP)`: the
  phases and how they run (`tools/verify.mjs`, `tools/verify-run.mjs`, `--only`), the vitest
  layout after TVSPS04 (pool, isolation, workers, global setup, templates if any), `.tmp/verify`,
  `tools/test/count.mjs`, `tools/test/under-load.mjs`, the licence check's engine; each with its
  file. Say that the older "about three minutes" row of the commands table is superseded by this
  section; do not edit that row.
- `docs/HOWTO.md`: a new section `## Keep pnpm verify under its limit`: the 1,000 s limit and where
  it is set (never raised); one phase alone (`node tools/verify.mjs --only <phase>`); the slowest
  files (`count.mjs --slowest`); proving no test was lost (`count.mjs --compare`, `--moves`); a
  test under load (`under-load.mjs`); the repairs allowed and forbidden (from the TVSPS05 brief).
- `docs/BUILD_REPORT.md`: a new last section `## Final build, track TVSP`: a table
  `| Requirement | Result | Evidence |` with one row per `QVSP.1` to `QVSP.5` (rows start
  `| QVSP.<n> |`). QVSP.4's row gives the test count before and after and reads **partly**: the
  three local runs are met (or not), "not slower on GitHub's runner" is to be read on the pull
  request's verify job against TVSPS01's `GitHub:` reading. Then the KPI readings,
  `Not verified:` (at least that GitHub run), `For the chain session:` (the FINDINGS lines of 10
  and 14 December 2026 on verify time and the growing test database: what this track settled),
  and a line `Owed reviews:` naming every file listed in the `Changed sensitive files:` lines of
  `autobuild/reports/TVSPS02.md`, `TVSPS05.md` and `TVSPS05a.md` (the rescue of TVSPS05, which replaced it) with its step, or exactly `Owed reviews: none`
  (the track session adds the `autobuild/FABLE_OWED.md` rows at closing).
- `docs/DECISIONS.md`: `- TVSPS06: …` lines at the end (readings and anything not met).

## Read

- `autobuild/SPEC.md`; `autobuild/reports/TVSPS01.md` to `TVSPS05.md`, `TVSPS05a.md` and their `.review.md`
- `docs/KPI_LOG.md` (section `## Track TVSP`), `docs/BUILD_REPORT.md` (the last
  `## Final build, track …` section, as the model), `docs/HOWTO.md` (section "Write a test that
  runs beside the whole suite"), `docs/ARCHITECTURE.md` (section "16. Commands", row `pnpm verify`)
- `tools/accept/run.mjs` (header comment only)

## Owns

- `docs/KPI_LOG.md`, `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/BUILD_REPORT.md`,
  `docs/DECISIONS.md` (added sections and lines only), `docs/acceptance/suites.json` (written by
  `accept:run`)

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: all code (`packages/`, `apps/`,
`tools/`, `templates/`, `e2e/`, `vitest.*`, `turbo.json`, `package.json`), frozen contracts,
`.github/`, `docs/HUMAN_TODO.md`, `docs/RUNBOOK.md`, `autobuild/checks/`. No line of the shared
documents is removed (the gate checks it).

## Interfaces

- Consumes everything of TVSPS01 to TVSPS05a.

## Done when

- The gate does not run a separate `pnpm verify` for this step: its first long check is the
  three-run command above (each run within the suite's 1,000 s), then the count compare on
  `.tmp/verify`, `node tools/checks/verify-selftest.mjs`, the accept runs, `--floor` and the two
  harness runs, all passing.
- Before them, `node autobuild/checks/s06-docs.mjs` (sections, required names, QVSP rows,
  "partly", `Owed reviews:`), the KVSP1 to KVSP3 rows (`node tools/checks/kpi-log.mjs`), no line
  removed from the five documents, and `node tools/checks/report.mjs` pass.
- `docs/DECISIONS.md` ends with your `- TVSPS06:` lines.

## Out of scope

- Any repair of code or tests (report BLOCKED with numbers instead); the closing of the track (pull
  request, merge of main, reading GitHub's run on it) belongs to the track session.
