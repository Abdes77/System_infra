# TIMPS1S06a · The collect job: collectors, scanning, slices, pausing and going on

## Outcome

`intake.collect` runs whatever collector belongs to a project's kind of source, in slices that let the workspace's
other jobs through, and ends, pauses, goes on or stops as the collector says. A later track adds a connected source
with one entry. (Needs neither package: the collector for files comes in S06d.)

## Read

- **autobuild/CORRECTIONS.md lines 5, 7 and 11**; autobuild/SPEC.md Q40.105, Q40.115
- docs/design/part-40-core.md 4.3 (`collect.start`, `runs.cancel`), 4.5 whole, 5.1, section 10 (TIMPVW, TIMPU)
- docs/HOWTO.md: "Add a job", "Do bulk work in slices"; packages/server/src/jobs/records-import.ts (the example)
- packages/server/src/jobs/file-jobs.ts (`scanUpload`), packages/server/src/adapters/scan.ts
- packages/jobs/src/{run,testing,dispatch}.ts, packages/jobs/test/worker.test.ts, packages/server/src/jobs/reports-export.ts
  (`reports.export.xlsx` is on queue `bulk`)

## Owns

- packages/server/src/intake/{collect,jobs,store}.ts, packages/server/src/jobs/{intake-collect,index}.ts (index: one line)
- packages/api-contract/src/contract/intake/{collect,index}.ts, packages/server/src/procedures/intake/{collect,index}.ts
- packages/server/test/intake/collect-job.test.ts, isolation-inputs/intake.ts, isolation-jobs/intake.ts (new),
  isolation/intake.test.ts (mount `collect`), docs/ARCHITECTURE.md section 10 (row)

## Do not change

- `packages/intake/**`, `packages/intake-files/**` (other tracks'); make nothing under
  `packages/server/src/intake/sources/` and no file `sources.ts` in `packages/server/src/intake/` (track TIMPV1).
- `procedures/files.ts`, `procedures/csv.ts`, `procedures/csv-import.ts`, `jobs/file-jobs.ts`, `jobs/records-import.ts`,
  `files/detect.ts`, `adapters/object-store.ts`, `adapters/scan.ts` of `packages/server/src`; `packages/records/src/store/history.ts`.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED);
  `apps/**` and every other screen (builder rule 16).
- `packages/server/test/isolation/intake-cases/**`; `packages/jobs/**`, `packages/db/src/queue.ts`.

## Interfaces

- As TIMPS1S05 built it, a source file goes in two calls: `dropSourceFile(tx, fileId, status?)` inside the commit and
  `removeSourceBytes(db, actor, fileId)` after it (`packages/server/src/intake/uploads.ts`). Use both; neither alone is enough.
- From the review of TIMPS1S04: the store's function is `startIntakeRun`, and it does not check the project's state.
  `collect.start` checks on the locked project row that it is `open` (as the other procedures of a project refuse a
  closed one) before it starts or resumes a run; test it for `closed` and `removing`.
**`intake/collect.ts`**: the type `Collector` of 5.1, a registry `registerCollector(kind: 'files' | 'connector', collector)`
that answers a function taking it out again (tests), `collectorOf(kind)`; and `scanSource(ctx, source)` for one `uploaded` source.
It asks `objectStore().stat` **first**: null means the bytes are gone, and the source is `failed`, `file_gone`, and the run goes on with the
others (`scanFile` rejects with `store_failed` for a missing object, which would fail the job for ever). A store that throws is a real error and
the job retries. Then it asks `scanFile`. `pending`: seconds to wait (`scanDelaySeconds`), after `SCAN_GIVE_UP_SECONDS` since
`asked_scan_at` the source is `failed`, `scan_failed`. `infected`: source `failed`, `infected`, the file through S05's `dropSourceFile`. `clean`: `file_objects.status` `clean`. It answers never the bytes. No collector is registered by this step.

**`jobs/intake-collect.ts`**: `runIntakeCollect(ctx, { clock?, sliceMs? })` as the handler, both for tests, handed on to the collector, so that
a test outside `*.slow.test.ts` cuts slices with a small `sliceMs` or a clock and never waits. `intake.collect`, queue `bulk`, feature `intake.core`, topic `job.intake.collect { runId }`. Every
run: the run row of this tenant, kind `collect`, state `queued` or `running`, else nothing. Billing stage `restricted`
or `shut`: `again` after 900 s, nothing written. `cancel_requested`: `cancelled`. The owner's access anew with
`recipientAccess`; null: `failed`, `no_access`. No collector for the kind: `failed`, `source_not_available` (so every
`connector` project today). Then one call of the collector, and its answer: `done` and `stopped` end the run with
`ctx.commit`; `paused` writes the state and code with `commitChange(ctx.db, …)` and ends the job; `again` saves
`progress_at` and answers `again`. On `ctx.lastAttempt` an error ends the run `failed`, `internal`. Every ending is
written only while the run is still active (row locked), so a cancel wins.

**`intake.collect.start`**: `ownProject`, open project, preview refused. Active run `paused`: the **same** run becomes
`queued`, `error_code` cleared, its topic queued, its own id answered; `progress` stays and the collector goes on from it.
Any other active run: `CONFLICT` `run_active`. A `files` project without a source in state `uploaded`: `CONFLICT`
`nothing_to_collect`. A new run clears `preview_run_id` and empties `plan_to_ask`; the plan stays.

**The long jobs yield** (4.5). A slice is bounded, always under the runner's 20 s, and ends with `again`; a wait is `again`
with seconds, never a sleep. Prove that an export queued while a collect of many slices runs **ends before the
collect does**, with a made-up collector and `reports.export.xlsx` or `records.import`. Careful: `runJobsUntilIdle`
dispatches new events only when nothing is ready, so with it the export would always come last, whatever the queue
does. Drive the queue as a worker does: `scratchQueue`, `dispatchOnce`, `queue.fetch` and `runJob`, or the real worker.
The claim was read in pg-boss 12.41.0's source, not tested. If the queue really does not work that way, say so at the
top of your report and leave the finding there: never bend the test, change the queue or give the job a priority.

**`intake/jobs.ts`** `registerIntakeJobs()`, one line per job, called by `registerServerJobs()`.

**The made-up collector** (test only): reads numbered pages from an array, keeps its place in `progress`, and on request
answers `again`, `paused` or `stopped`, or throws. S06c reuses it for rows.

**Rule 14.** The queue, slices and scanner exist; this step adds no loop, timer or retry of its own.

## Done when

- `pnpm test packages/server/test/intake/collect-job.test.ts` passes: each answer of a collector; pause, then
  `collect.start` answers the same run id and the pages go on without a repeat; `run_active` for queued and running;
  cancel while queued, running and paused, also in the middle of a slice; a member who left; a project of kind
  `connector`; stage `restricted`; a crash between two saves; `scanSource` for each verdict, after 24 hours, with bytes that are gone
  (`file_gone`, the next source goes on) and with a store that throws (retried); the export that ends first
- `node autobuild/steps/timps1-gate.mjs cases 1 16` exits 0
- `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/procedures.test.ts
  packages/server/test/jobs packages/api-contract packages/server/test/billing-stage` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- The report holds `Yield:` (what the test showed about the queue) and the `Verify:` line

## Out of scope

- Rows and tables (S06c), reading files and `tables.get` (S06d), TIMPVW's collector, any timer that resumes a pause.

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes 1,150 to 1,370 s here; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end.
- At its end, before any `--only` run empties the folder:
  `cp .tmp/verify/vitest.json .tmp/timps1-verify-TIMPS1S06a.json`.
- One line of your report: `Verify: exit 0 in <s> s`, with the seconds measured. No other form is accepted and no failing
  file is excused. A test outside this track that fails only under load: run it alone, then the whole run once more, report both.
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S06a` reads from that copy what your new test files cost. Write its line into the
  report: `Added to verify: <s> s`. Keep it small: set up once per file, few rows, long measures in `*.slow.test.ts`.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S06a` tells whether the gate will accept it: the line, the copy with
  `success: true`, and no code changed after the run.
- **A reviewer who changes no code** does not run the whole `pnpm verify`: the tests of "Done when" and the three `--only` phases
  are enough. **A reviewer who changes code** runs it again to its end, refreshes the copy and the two lines above.
