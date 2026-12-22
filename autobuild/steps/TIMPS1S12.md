# TIMPS1S12 · Acceptance and documents

> **Needs the packages.** What this step measures imports `@erp/intake`, so it runs after
> TIMPS1S06b has wired them in. Never write a stand-in of either package.

## Outcome

The finished track is proven by one whole `pnpm verify` and its measures, and whoever comes next, a track of part 40, the owner
or staff, finds in the documents what was built and what is theirs to do.

## Read

- autobuild/SPEC.md: the KPIs, Q40.114, the row of S12; docs/design/part-40-core.md sections 7 ([TIMPS1] rows), 8, 11 (its last lines)
- Every report and review of the track in autobuild/reports/; docs/DECISIONS.md, "Final build, track TIMPS1"
- docs/ARCHITECTURE.md, "Knowledge base (track TKNW)" (the form of a track's section); docs/BUILD_REPORT.md and docs/HUMAN_TODO.md, their last
  sections; docs/KPI_LOG.md lines 1 to 8; autobuild/UI_DEFERRED.md, "Screens deferred until the owner's mockups"
- autobuild/CHAIN_C.md differences 5, 8 and 9

## Owns

- docs/ARCHITECTURE.md, docs/BUILD_REPORT.md, docs/HOWTO.md, docs/HUMAN_TODO.md, docs/DECISIONS.md, docs/KPI_LOG.md, docs/README.md if its map needs it
- **autobuild/UI_DEFERRED.md** (added rows only). This brief is your leave to write that file, against builder rule 11.

## Do not change

- `packages/intake/**`, `packages/intake-files/**` (other tracks'); make nothing under
  `packages/server/src/intake/sources/` and no file `sources.ts` in `packages/server/src/intake/` (track TIMPV1).
- `procedures/files.ts`, `procedures/csv.ts`, `procedures/csv-import.ts`, `jobs/file-jobs.ts`, `jobs/records-import.ts`,
  `files/detect.ts`, `adapters/object-store.ts`, `adapters/scan.ts` of `packages/server/src`; `packages/records/src/store/history.ts`.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED);
  `apps/**` and every other screen (builder rule 16).
- All code. A failure is reported, not repaired: `STATUS: BLOCKED` with the command and the failing tests. Do not edit `autobuild/kpi.json` or `docs/acceptance/**` by hand.

## Interfaces

**Documents** (plain English; add, never rewrite others' text):

- ARCHITECTURE: a section `## Intake core (track TIMPS1)`: the nine tables, what each holds and its restore class; the files under
  `packages/server/src/intake/` and who may read a project; upload, scan, collect, slices and why they yield; the collector and reader registries;
  the plan and the proposal; the mark; settling; the sweep; the restore hook. Compare the section 10 rows with the contract once more.
- HOWTO: `## Ask whether an import made a record` (`importMarkOf`, `isQuiet` with its kind, where a new job on `record.*` calls it, `linkOf`), and
  `## Add a source of an import` (a collector, `stagePage` in the caller's transaction, a reader in `SOURCE_TYPES`, a run kind's line in `RUN_JOBS`).
- HUMAN_TODO, `## Imports (track TIMPS1)`: section 8's lines, and the memory a worker needs for the largest file (TIMPS1S06d, `Memory:`).
- BUILD_REPORT, `## Final build, track TIMPS1` as the last section: each step, the KPIs, the repairs of S11, what is not verified.
- DECISIONS: gather what the steps settled and nobody wrote down yet. One line `- TIMPS1S12:` that the builder's whole `pnpm verify`, run to its end in <s> s (the seconds measured),
  plus the three `--only` phases stand in place of the suite `verify` of `pnpm accept:run`, whose 1,000 s end on time alone on this machine
  (`autobuild/CHAIN_C.md` difference 5 and difference 8); no limit raised, no test removed or loosened. All of it on one line.
- UI_DEFERRED: the rows of section 7 marked [TIMPS1] (Imports list, Files, Mapping, What the AI may see), and the four intake limits in the plan tab of the staff app.
- KPI_LOG: the rows of KIMP17 (S09a) and Staging (S06d) are there; one more row for KIMP17 as measured now. K1 to K7 are written by their commands.

**The readings.** `Before:` K3, K4, K5, K6 and K7 at the branch's start: `git show $(git merge-base origin/main HEAD):autobuild/kpi.json`. The gate runs `pnpm kpi:k3`,
`kpi:k4`, `kpi:k5`, `kpi:k6` and `kpi:k7`, each with `--gate`; run each yourself first and compare: "not worse" means at target and, for K3 and K6, within 5 %
of the start or the spread of three runs. K4 (0 failed requests, 0 jobs lost or run twice during an upgrade) is what the four migrations are measured by.
A worse reading is written as worse. K1's seconds over 240 (S11's `K1:`) go under `For the chain session:`.

**History.** The suite `frozen:reviewed` looks for old merge commits. Only if `git rev-parse --is-shallow-repository`
says `true` (a new container), run `git fetch --unshallow origin` first; in a shallow clone it fails on lines of docs/DECISIONS.md that are not ours.

**The report** holds, for the orchestrating session's "ready" message: `KPIs:` (K1 to K7, KIMP17, Staging, each with target), `Before:`, `Deploy:` (four
additive migrations 4000 to 4003, no new variable, no start-up check, nothing visible while `intake.core` is off), `Deleted files:` (the reading of
`git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`: nothing), `For the chain session:` (every such line of the steps; TIMPA's
changed call; the lines TINT and T09E owe the mark; what the owner of `@erp/intake-files` must still change for Q40.101), `Not verified:`.

## Done when

- Your whole `pnpm verify` has ended with exit 0, uncut; the gate reads its line, its copy and the three `--only` phases
- `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` exits 0
- `pnpm kpi:k3`, `kpi:k4`, `kpi:k5`, `kpi:k6`, `kpi:k7`, each with `--gate`, exit 0; `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/mark.slow.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0 (the document checks are in the last)
- `node autobuild/steps/timps1-gate.mjs deleted` prints nothing but its ok
- The documents have the named sections and rows; the report has the named lines and the `Verify:` line

## Out of scope

- `pnpm test:e2e`, the pull request and the message to the chain session (the orchestrating session); any repair.

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes 1,150 to 1,370 s here; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end.
- At its end, before any `--only` run empties the folder:
  `cp .tmp/verify/vitest.json .tmp/timps1-verify-TIMPS1S12.json`.
- One line of your report: `Verify: exit 0 in <s> s`, with the seconds measured. No other form is accepted and no failing
  file is excused. A test outside this track that fails only under load: run it alone, then the whole run once more, report both.
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S12` reads from that copy what your new test files cost. Write its line into the
  report: `Added to verify: <s> s`. Keep it small: set up once per file, few rows, long measures in `*.slow.test.ts`.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S12` tells whether the gate will accept it: the line, the copy with
  `success: true`, and no code changed after the run.
- **A reviewer who changes no code** does not run the whole `pnpm verify`: the tests of "Done when" and the three `--only` phases
  are enough. **A reviewer who changes code** runs it again to its end, refreshes the copy and the two lines above.
