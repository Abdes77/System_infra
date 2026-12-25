# TIMPS1S10a · The daily clean-up

## Outcome

Raw data of a source system is gone 30 days after the last activity, or at once when the person removes the project;
no run hangs for ever; and nothing the undo or the mark still needs is deleted early. (Needs neither package.)

## Read

- autobuild/SPEC.md Q40.111; docs/design/part-40-core.md 5.7 (its order for the bytes gives way to the one below), C20, 4.5 (the table and the rules), 5.4 (stuck runs), section 3
  (`stale` objects, `progress`), section 10 (T12I)
- packages/server/src/jobs/{records-import-sweep,file-jobs}.ts (`BYTES_LEFT`, and the comment on the order at its top)
- docs/HOWTO.md: "Add a schedule", "Do bulk work in slices"; packages/server/test/isolation-jobs/{README.md,limits.ts}

## Owns

- packages/server/src/jobs/intake-sweep.ts, packages/server/src/intake/{jobs,store}.ts
- packages/server/test/intake/sweep.test.ts, isolation-jobs/intake.ts

## Do not change

- `packages/intake/**`, `packages/intake-files/**` (other tracks'); make nothing under
  `packages/server/src/intake/sources/` and no file `sources.ts` in `packages/server/src/intake/` (track TIMPV1).
- `procedures/files.ts`, `procedures/csv.ts`, `procedures/csv-import.ts`, `jobs/file-jobs.ts`, `jobs/records-import.ts`,
  `files/detect.ts`, `adapters/object-store.ts`, `adapters/scan.ts` of `packages/server/src`; `packages/records/src/store/history.ts`.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED);
  `apps/**` and every other screen (builder rule 16).
- `packages/server/test/isolation/intake-cases/**`.

## Interfaces

- **From TIMPS1S09b and its review**: `settleRun` with `done: false` and nothing written or refused means that rows wait for a
  cancelled import: come back later (`again` with some seconds), never loop. An import that `records.import.sweep` ended as
  expired while a slice still wrote is not waited for: let the sweep settle a run only some minutes after its import ended.
- From the review of TIMPS1S06a (its report, "For S10a"): a run cut off at 20 s on its last attempt stays `running` until the
  sweep sends its event again; and a run that waited in a `restricted` or `shut` workspace for more than 8 days has an old
  `progress_at` with its next slice still to come. So the sweep sends the event of a stuck run again first, and fails it as
  `stalled` only when that brought no progress. Test both.
- As TIMPS1S05 built it, a source file goes in two calls: `dropSourceFile(tx, fileId, status?)` inside the commit and
  `removeSourceBytes(db, actor, fileId)` after it (`packages/server/src/intake/uploads.ts`). Use both; neither alone is enough.
`intake.sweep`: queue `bulk`, feature **`core`** (a workspace that lost the module is cleaned too), a daily schedule, and
the topic `job.intake.sweep` that `projects.remove` writes. The payload is a hint only: every statement names the run's
tenant. Slices of `SLICE_MS`; at most 20,000 rows a transaction; `again` until nothing is due; nothing due writes nothing.
In order, each part a named function with its own test:

1. **Runs.** Ended runs with `open` or `handed` ledger rows: `settleRun`. Stuck: `queued` or `running` with no progress for an
   hour gets its event again (`RUN_JOBS`; a `load` only when its import has ended or is gone; a kind without a line is left);
   after 8 days without progress `failed`, `stalled`. `paused` is never `stalled`: `cancelled` after 30 days without
   activity. Stages `restricted` and `shut` are left out of this part, since their runs wait on purpose.
2. **Uploads** never completed after 24 hours: source gone, file through `dropSourceFile`. And **bytes left**: files of kind `intake_source`,
   `failed` or `infected`, `deleted_at` null, `created_at` more than an hour ago: bytes removed, then `deleted_at`. Files of that kind whose
   source row is gone and that are not `failed` yet (a restore leaves them) go the same way.
3. **Staging** of projects untouched for 30 days, or `removing`: `intake_rows`, `intake_keys`, `intake_source_info`,
   `intake_objects`, sources and their files (`dropSourceFile` of S05: status `failed`, then the bytes, `deleted_at` last and not within the hour of
   `created_at`, so a crash between leaves a row that part 2 finds again); `preview_run_id` cleared; `progress` emptied but for `since` and mark. A project with an
   active run is not touched.
4. **Stale and orphaned**: rows of `stale` objects, and rows, keys, objects and pages whose project does not exist (a
   restore leaves both).
5. **Ledger** rows of runs that finished more than 30 days ago, **never sooner**, also for a `removing` project: a waiting
   `record.*` event still asks the mark.
6. **`removing` projects**: links and runs, then the project, once its ledger is empty.

`markStagingStale(tx)` in `intake/store.ts`: every object of the workspace `stale`, every `preview_run_id` cleared; for T12I.

Counts of what was done go into the audit entry: numbers only. The handler is `runIntakeSweep(ctx, { clock?, sliceMs? })`; `clock` moves
every age above, `sliceMs` cuts slices small in tests.

Isolation: entry `intake.sweep` with tenants B and C holding due rows of every part.

**Rule 14.** Schedules, slices and the store exist. Check `files.sweep` really leaves kind `intake_source` alone.

## Done when

- `pnpm test packages/server/test/intake/sweep.test.ts` passes with a given clock: each part on the day before and the day
  after; the ledger at 29 and 31 days, also of a removed project; a run waiting for its import; crashes between status and
  bytes and between bytes and `deleted_at`; a file dropped within its first hour; more rows than a slice holds; a project somebody touches meanwhile; a second run writes nothing
- `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/jobs packages/server/test/files` passes
- `node autobuild/steps/timps1-gate.mjs cases 1` exits 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has the `Verify:` line

## Out of scope

- The restore hook (S10b); anything on a person's erasure beyond `markStagingStale` (T12I).

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes 1,150 to 1,370 s here; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end.
- At its end, before any `--only` run empties the folder:
  `cp .tmp/verify/vitest.json .tmp/timps1-verify-TIMPS1S10a.json`.
- One line of your report: `Verify: exit 0 in <s> s`, with the seconds measured. No other form is accepted and no failing
  file is excused. A test outside this track that fails only under load: run it alone, then the whole run once more, report both.
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S10a` reads from that copy what your new test files cost. Write its line into the
  report: `Added to verify: <s> s`. Keep it small: set up once per file, few rows, long measures in `*.slow.test.ts`.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S10a` tells whether the gate will accept it: the line, the copy with
  `success: true`, and no code changed after the run.
- **A reviewer who changes no code** does not run the whole `pnpm verify`: the tests of "Done when" and the three `--only` phases
  are enough. **A reviewer who changes code** runs it again to its end, refreshes the copy and the two lines above.
