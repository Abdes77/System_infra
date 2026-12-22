STATUS: DONE

# TIMPS1S06a · The collect job: collectors, scanning, slices, pausing and going on

Verify: exit 0 in 1420 s
Added to verify: 15.3 s

Yield: the queue works as design 4.5 says. An import queued in the middle of a collect's slice ends before the next slice; one queued
when the next slice already waits comes after that one slice. Proven two ways:

- The kept test ("room for the other jobs of the workspace" in `collect-job.test.ts`) drives `scratchQueue`, `dispatchOnce`,
  `queue.fetch('bulk')` and `runJob`. `records.import` ran after collect slices 2 and 3 of 4, and the collect was still `running` each time.
- Once by hand, with the real worker (`startWorker`, dispatching itself, queues `interactive` and `bulk`) and a collect of 12 slices of
  1.5 s: imports queued during pages 2 and 6 were done before pages 3 and 7. That test file is not kept, since it takes about 20 s.

It holds inside one workspace, on queue `bulk`. I measured it with `records.import`; `reports.export.xlsx` is on the same queue but was not run.

## Done when

1. `pnpm test packages/server/test/intake/collect-job.test.ts`: `Tests 28 passed (28)`. It covers
   - each answer of a collector: `done`, `again` (at once and with seconds), `paused`, `stopped`; `clock` and `sliceMs` handed on, 12 s by default;
   - pause, then `collect.start` answers the same run id and the pages go on. The pages stand in a table whose key refuses a second copy;
   - `run_active` for a queued and a running collect, a queued and a paused load, and two starts at once; `closed` and `removing`,
     also with a paused run; `nothing_to_collect`; what a new run clears;
   - cancel while queued, paused, and in the middle of a slice that ends with `again`, `done`, `paused`, `stopped` or an error;
   - a member who left, a `connector` project, stages `restricted` and `shut` (nothing written), a break between two saves, a slice that
     was cut off, five failed attempts (`internal`);
   - `scanSource`: clean, infected, pending with growing waits, 24 hours, bytes gone (the next file goes on), a store and a scanner that throw (retried).

   With the rule "a cancel wins" taken out of `moveRun`, 4 of these tests failed; the rule was put back.
2. `node autobuild/steps/timps1-gate.mjs cases 1 16`: `timps1-gate cases: ok`, exit 0; all 46 tests of `isolation/intake.test.ts` passed,
   24 of case 1 and 12 of case 16, `collect` now mounted.
3. `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/jobs
   packages/api-contract packages/server/test/billing-stage`: `Test Files 18 passed (18)`, `Tests 1164 passed (1164)`.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
5. `Yield:` and `Verify:` stand above. The whole `pnpm verify` ran once, after the last change of code: `Tests 52160 passed | 48 skipped`, no
   failed file. `timps1-gate fences`: ok.

## Built

- `intake/collect.ts`: `Collector`, `registerCollector`, `collectorOf`, `commitInSlice`, `scanSource`.
- `intake/store.ts`: `startCollect`, `runAtWork` (the run with `cursor` and `progress`, for a job only), `moveRun` (the one place where a job
  changes the state of its run; the later jobs can use both).
- `jobs/intake-collect.ts` (`runIntakeCollect`, `registerIntakeCollectJob`), `intake/jobs.ts` (`registerIntakeJobs`), one line in `jobs/index.ts`.
- `intake.collect.start`: contract, handler, isolation input. Isolation entry of the job, the mounted cases, a row in docs/ARCHITECTURE.md
  section 10, six `- TIMPS1S06a:` lines in docs/DECISIONS.md.

Rule 14: nothing here is generic, so nothing was searched or copied. Queue, slices, delays and scanner are the existing ones.
Rule 16: no screen was left out beyond the "Files" screen of design section 7; it calls `intake.collect.start`.

## Deviations

- The made-up collector `pagesCollector` stands in `packages/server/test/intake/support.ts`, which "Owns" does not name: S06c reuses it, and a
  test file cannot be imported without running its tests.
- A collector also gets `cursor` and `progress`. Design 5.1 names only `ctx`, `run` and `project`, but `IntakeRun` leaves the two out on
  purpose. S06d needs `cursor`, TIMPVW `progress`.
- `collect.start` goes on with a paused run of kind `collect` only; a paused run of another kind is `run_active`.
- `file_gone` and `scan_failed` drop the file as `infected` does (the brief names only the last): a failed source is never read again.
- A file already found clean is not scanned again in a later slice; `stat` is asked every time.
- On the last attempt a `TenantBusyError` does not end the run, because the queue's runner repeats such a job without using an attempt.

## For the reviewer and the later steps

- A slice the runner cuts off at 20 s on its last attempt cannot write any more, so that run stays `running` until the sweep of S10a finds it.
- In `restricted` and `shut` a cancel takes effect only after the wait of 900 s, as the brief orders the two checks.
- An `again` writes one audit entry and one event a slice (`intake.run.progress`), as `records.import` does.
- S06d: `registerCollector` puts a collector in place of the former one. The isolation cases `collect` pass today with a run that ends
  `source_not_available`; with a collector for files the same run will read the world's real file.

## Skipped

None.
