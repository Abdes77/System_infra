# TIMPD1S06 · Acceptance and documents

## Outcome

The track is measured as a whole, and `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md` and `docs/DECISIONS.md` say what was built and how
the measurements ended. This step measures and writes; it changes no code and no test.

## Read

- autobuild/steps/TIMPD1-CONTRACT.md: C1 and C7
- autobuild/SPEC.md, with "Corrections of the design review"
- autobuild/reports/TIMPD1S01.md, TIMPD1S01b.md, TIMPD1S02.md to TIMPD1S05.md with each `.review.md`
- docs/DECISIONS.md, section `## Final build, track TIMPD1`; docs/KPI_LOG.md lines 1 to 8 and its last 3 rows (the row format)
- docs/BUILD_REPORT.md, section `## Final build, track T17P` (the shape to follow)
- autobuild/CHAIN_C.md, differences 5, 8 and 9

## Owns

- docs/BUILD_REPORT.md: one new section `## Final build, track TIMPD1` at the end of the file
- docs/KPI_LOG.md: one row each for KIMP50 and KIMP51, step TIMPD1S06 (never a second one on a retry)
- docs/DECISIONS.md: `- TIMPD1S06:` lines at the end of the track's section
- docs/acceptance/suites.json: only as `pnpm accept:run` writes it

## Do not change

- packages/**, apps/**, tools/**, root files, other documents, lines other tracks wrote. A failure is reported, not repaired.
- Do not run `pnpm test:e2e` or `pnpm kpi:*`: the track touches no tenant data, sign-in, permission, screen or migration; the
  orchestrator runs what the closing needs.

## Interfaces

One after another:

1. `pnpm test packages/server/test/intake/decide` with nothing heavy beside it: the numbers of KIMP50 (certain pairs found, wrong ones),
   KIMP51 (histories, losses, unexplained, and the refilled fields, said in words in its KPI row) and the line `Q40.614`.
2. `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` (writes docs/acceptance/suites.json). The suite `verify` is not in it: its 1,000 s cap
   fails on time alone on this 4-CPU container (`autobuild/CHAIN_C.md`, differences 5 and 8; T14US08 did the same). In its place stand the three phases in the
   gate and point 3.
   Before it, when `git rev-parse --is-shallow-repository` prints `true`: `git fetch -q --unshallow origin`. In a shallow clone `frozen:reviewed` fails with "no merge
   commit holds …" although nothing is wrong (T21A, T10DS06); never change a record line for it.
3. one full `pnpm verify` of yours to its end, last, with the commands and rules of contract C1 (background, up to three full runs, the red ones listed, `Verify: exit 0` only for a run that exited 0).
4. `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` must print nothing.

`docs/BUILD_REPORT.md`, new section: what was built (five files of functions in `packages/server/src/intake/decide/`, for TIMPD2 and
TIMPD) and that nothing changes for people using the app, because nothing calls it yet; a table of the steps with their status; a table of
commands and results (`pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`, `pnpm verify`, `pnpm test packages/server/test/intake/decide`); a table of
KIMP50 (pure half), KIMP51 and Q40.614 with target, reading and verdict (the design calls the first two KIMP30 and KIMP31); what the independent
review found (TIMPD1S05); the three corrections of the design review; what TIMPD2 must know (contract C7 points 3 to 8 and 12, those for TIMPD and the chain session named as such; a `several_records` answer can hold one id); `Deploy: nothing`; `Not verified:` (the closing
verify, `pnpm test:e2e` and GitHub's checks; KIMP50 over real records, which is TIMPD2's).

`docs/DECISIONS.md`: one line `- TIMPD1S06: Corrections of the design review:` that names `docs/design/part-40-changes-review.md`, section 3 (branch
`claude/part-40-review-changes`), and says the three: `many_cleared` also stops at 10 or more emptied values that are more than half of all;
`matchRows` counts holders before the taken ones are removed; `compareObject` has one group "not here for this person". One line
`- TIMPD1S06: verify in the acceptance step:` that says what stands in place of the `verify` suite and why (point 2), that no limit was raised and no test removed or loosened. Further
`- TIMPD1S06:` lines only for a decision of your own.

`docs/KPI_LOG.md` rows: `| <today> | TIMPD1S06 | KIMP50 | <reading> | target met; pure half, <note> |` (or `target missed; …`), the same for `KIMP51`.

The report holds, each on a line that begins so: `KIMP50:`, `KIMP51:`, `Q40.614:`, `Verify:`, `Verify time:`, `Deploy: nothing`,
`Deleted files: none` (or the list), `For the chain session:`, and `Ready message:` followed by at
most six lines the orchestrator can send after its closing: steps done, steps blocked or skipped, readings, what is not verified, how
verify ended, `Deploy: nothing` with the deleted-files reading.

## How to work

Slow commands finish sooner **without dropping any test or check**: independent parts (typecheck, lint, check, this track's tests) run at
the same time in one call, as far as 4 CPUs and 15 GB bear it; a full `pnpm verify` runs alone, in the background, with the
exact commands of contract C1 (waiting in calls under 10 minutes); a script that checks or
measures finishes in about a minute unless a reliable answer needs longer; the speed test (Q40.614) never runs beside other heavy work.
Contract C1, "Time", has the commands. Stop only processes you started.

## Done when

- docs/BUILD_REPORT.md has the section, docs/KPI_LOG.md exactly one TIMPD1S06 row each for KIMP50 and KIMP51, docs/DECISIONS.md the
  `- TIMPD1S06:` lines on the corrections and on verify; no line of these files was removed
- the report has the lines above, `Deploy: nothing` among them, and the deleted-files reading is empty
- `pnpm test packages/server/test/intake/decide` passes with every title and least number of the plan's count
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` exits 0
- last: a full `pnpm verify` that exited 0 (contract C1): `.tmp/timpd1/verify-TIMPD1S06.json` and `.exit` are there with all eight test files of the track, and the report has exactly one `Verify:` line,
  `Verify: exit 0`

## Out of scope

- Repairs, merging `main`, archiving, `pnpm test:e2e`, sending the message.
