# TIMPS1S12 · Acceptance and documents

> **Needs the packages.** What this step measures imports `@erp/intake`, so it runs after
> TIMPS1S06b has wired them in. Never write a stand-in of either package.

## Outcome

The finished track is proven by one whole `pnpm verify` and its measures, and whoever comes next, a track of part 40, the owner
or staff, finds in the documents what was built and what is theirs to do.

## First: two repairs from the independent review (added 25 December 2026; this section wins over "Do not change")

An earlier builder of this step was stopped to add this. Its work is in the working tree (three tests, parts of ARCHITECTURE, HOWTO, HUMAN_TODO): check it, keep what is right, go on from it.
Read `autobuild/reports/TIMPS1-isolation.review.md`, `packages/server-admin/src/restore/{intake,versions,replay}.ts` and KR3-1, KR3-11, KR3-15, KR3-18 in docs/DECISIONS.md.
You may change for this: `packages/db/migrations/tenant/4000_intake_projects.sql`, `packages/db/src/schema/tenant.ts`, `packages/server/src/intake/store.ts`, `packages/server-admin/src/restore/intake.ts`, and the tests of these.

1. **A plan's lock after a restore.** `intake_projects.plan_version` is what `intake.plan.save` compares with `expectedVersion`, and a restore brings an old number back, so a tab from before the restore can save over a plan it never saw.
   Preferred: name the column `version` in migration 4000 itself, which no hosted database has (as S11b did in 4003), so that main's `versionedTables` covers it without a list; the field `planVersion` of the API stays.
   First look for anything that reads 0 as "no plan", because a restore raises the number of every project. If the rename does harm there, raise it in the hook `intake.stop` instead (never below what was live) and say why.
   `intake_runs.plan_version` is history and must keep its number: do not rename it. If `swap-support.ts` or another list must name the table, that is right here, for this column is a lock.
   Test, seen red first, in `packages/server-admin/test/restore/intake.test.ts`: after a real restore and one new save, a save with the number from before the restore is refused as `version`.
2. **What may leave for the AI provider.** Show by a test whether a restore to a point before `ai.sends` was made stricter loosens it. If it does, `intake.stop` gets the step `before` of KR3-11: it reads the live value, and `run` keeps the stricter of the live and the restored one.
   A setting that was looser live than in the snapshot goes back as the snapshot says. The empty form of `module_settings` (KR3, `EMPTY_FORMS`) and the raised version stay as main has them. If it cannot happen, keep the test and say why.
3. Record in `autobuild/FINDINGS.md` the lines TIMPS1-F3, F4 and F5 of the review, repairing none of them; name F5 under `For the chain session:` too (TIMPS owes it).
4. DECISIONS: one line for each repair. The local databases must be made anew after a changed migration: with no test running, drop the local `erp_*` databases whose migration 4000 is the old one, then `pnpm db:setup` and `pnpm db:migrate`.

Before the whole `pnpm verify`, run the tests of `packages/server-admin/test/restore`, `packages/server/test/intake` and `packages/server/test/isolation/intake.test.ts`; then K1 and K2 (`pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`).
If K1 misses its time alone with every case passing, say "missed on time, complete run passed" with both readings (orders 327 and 402).

## Read

- autobuild/SPEC.md: the KPIs, Q40.114, the row of S12; docs/design/part-40-core.md sections 7 ([TIMPS1] rows), 8, 11 (its last lines)
- Every report and review of the track in autobuild/reports/; docs/DECISIONS.md, "Final build, track TIMPS1"
- docs/ARCHITECTURE.md, "Knowledge base (track TKNW)" (the form of a track's section); docs/BUILD_REPORT.md and docs/HUMAN_TODO.md, their last
  sections; docs/KPI_LOG.md lines 1 to 8; autobuild/UI_DEFERRED.md, "Screens deferred until the owner's mockups" (its form only)
- autobuild/CHAIN_C.md differences 5, 8 and 9

## Owns

- docs/ARCHITECTURE.md, docs/BUILD_REPORT.md, docs/HOWTO.md, docs/HUMAN_TODO.md, docs/DECISIONS.md, docs/KPI_LOG.md, docs/README.md if its map needs it

## Do not change

- `packages/intake/**`, `packages/intake-files/**` (other tracks'); make nothing under
  `packages/server/src/intake/sources/` and no file `sources.ts` in `packages/server/src/intake/` (track TIMPV1).
- `procedures/files.ts`, `procedures/csv.ts`, `procedures/csv-import.ts`, `jobs/file-jobs.ts`, `jobs/records-import.ts`,
  `files/detect.ts`, `adapters/object-store.ts`, `adapters/scan.ts` of `packages/server/src`; `packages/records/src/store/history.ts`.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED);
  `apps/**` and every other screen (builder rule 16).
- All code but the two tests of `settled.test.ts` and the one of `collect.test.ts` named below. A failure is reported, not repaired: `STATUS: BLOCKED` with the command and the failing tests. Do not edit `autobuild/kpi.json` or `docs/acceptance/**` by hand.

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
- autobuild/UI_DEFERRED.md gets **no** row (chain session, 23 December 2026). List the screens this track owes in the report instead, under `Screens owed:`: section 7's rows marked [TIMPS1] (Imports list, Files, Mapping,
  What the AI may see), the four intake limits in the plan tab of the staff app, and every "Rule 16" line of the reports, each with its procedures.
  Say there too that the mapping screen must show a `settled_by_person` of `dropped` at its column ("the assistant would have read this the other way"), not only in a list at the end, so that a real mistake of the person can be put right.
- **Condition of the chain session for the two cases S08b leaves open** (TIMPS1S08b.review.md, last lines: a table taken out and put in again with another type; a reference that had to go because the type it leads to was corrected).
  Under `Screens owed:`: the mapping screen shows such columns as waiting for the person, one plain sentence each on why, from the catalog in both locales (source: `issues`, code `column_not_used`). Under `For the chain session:`: TIMPS owes
  the test that the start of an import with such a column asks, or names it in what the person confirms. Both are for the open list of the pull request. Here, one test each in `packages/server/test/intake/settled.test.ts` (yours for this only):
  in both cases `plan.save` and `plan.get` name the column in `issues`. If they do not, that is a failure to report, as above.
- **One more test, left by the review of S11** (TIMPS1S11.review.md, finding 1; yours for this only, in `packages/server/test/intake/collect.test.ts`): the condition `s.project_id` of `nextSource` (`packages/server/src/intake/store.ts`) keeps one
  person's file out of a colleague's tables and is held by chance only. Two projects of two people, each with an uploaded file, the other one's announced first; collect one: the other's file is still `uploaded` and in no table. See it red without the condition, put it back.
- ARCHITECTURE section 6k (the readers' own section): correct only the sentence on the server's numbers: what the server really passes, where the numbers stand, and why (docs/DECISIONS.md, "merge of main 6c663980e").
- HUMAN_TODO and BUILD_REPORT say plainly: the import job's process (the worker, and the client API too, whose cron runs the job while no worker is alive: review of S10c) needs about 1 GB of memory free; on a smaller worker lower the two variables of S10c to 500,000 cells and 100,000 rows. Say what was measured: the peak of the
  whole test process, not of a worker.
- KPI_LOG: the rows of KIMP17 (S09a) and Staging (S06d) are there; one more row for KIMP17 as measured now. K1 to K7 are written by their commands.

**The readings.** `Before:` K3, K4, K5, K6 and K7 at the branch's start: `git show $(git merge-base origin/main HEAD):autobuild/kpi.json`. The gate runs `pnpm kpi:k3`,
`kpi:k4`, `kpi:k5`, `kpi:k6` and `kpi:k7`, each with `--gate`; run each yourself first and compare: "not worse" means at target and, for K3 and K6, within 5 %
of the start or the spread of three runs. K4 (0 failed requests, 0 jobs lost or run twice during an upgrade) is what the seven migrations are measured by.
A worse reading is written as worse. K1's seconds over 240 (S11's `K1:`) go under `For the chain session:`.

**History.** The suite `frozen:reviewed` looks for old merge commits. Only if `git rev-parse --is-shallow-repository`
says `true` (a new container), run `git fetch --unshallow origin` first; in a shallow clone it fails on lines of docs/DECISIONS.md that are not ours.

**The report** holds, for the orchestrating session's "ready" message: `KPIs:` (K1 to K7, KIMP17, Staging, each with target), `Before:`, `Deploy:` (the
additive migrations, 4000 to 4006 being seven files; the two optional variables of S10c with their defaults and the 1 GB of memory above; no start-up check, nothing visible while `intake.core` is off), `Deleted files:` (the reading of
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

## Note for the reviewer

A review runs the step's own tests and tries to break them: take a condition out, see a test fail, put it back. Follow each new procedure and function to all its callers.
The review report lists what you ran, what you tried and what you only read, also when you change no code.

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes 2,700 to 3,000 s here since the merges of 24 December 2026; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end, with nothing else running beside it.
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
