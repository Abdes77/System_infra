# Review of TIMPS1S06a · The collect job: collectors, scanning, slices, pausing and going on

One defect found and fixed. No frozen contract file is in the step's diff or in this review's, and no file was copied from elsewhere.

## Found and changed

1. **Medium: a run that goes on after a long pause still looked stuck.** `collect.start` set a paused run back to `queued` but left
   `progress_at` at the time of the pause. A pause may last 30 days, while the daily sweep (design 5.4, step S10a) fails a `queued` or
   `running` run with `stalled` after 8 days without progress. Both jobs are on `bulk`, so a sweep that came to the queue first would have
   ended the run the person had just let go on. The sweep is not built yet, so nobody has met this.
   `startCollect` now sets `progress_at = now()` when it lets a run go on.
   Changed: `packages/server/src/intake/store.ts`. Test: the pause test in `packages/server/test/intake/collect-job.test.ts` puts
   `progress_at` 20 days back before it goes on; it failed without the fix and passes with it.

## What was run after the last change of code

| Command | Result |
| --- | --- |
| `pnpm verify`, whole | exit 0 in 1355 s; 52160 tests passed, 48 skipped, none failed |
| `pnpm test packages/server/test/intake/collect-job.test.ts` | 28 of 28 passed |
| `node autobuild/steps/timps1-gate.mjs cases 1 16` | ok, exit 0 |
| `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/jobs packages/api-contract packages/server/test/billing-stage` | 18 files, 1164 tests passed |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `node autobuild/steps/timps1-gate.mjs verify TIMPS1S06a`, `fences` | ok |

- `.tmp/timps1-verify-TIMPS1S06a.json` is the copy of this run. It started at 13:33:28 on 22 December; the last change of code was at 13:28:06.
- An earlier start of `pnpm verify` was stopped and does not count: I had run the `--only` phases beside it, which empty its output folder.
- In the step's report the lines `Verify:` and `Added to verify:` now hold this run's numbers; the rest of that report is the builder's.
  `timps1-gate added` compares with `HEAD`, which holds the new test file already, so it prints 0.0 s; the 12.3 s were read from the
  copy, as the end minus the start of `collect-job.test.ts`.

## Checked by reading, no change needed

- **A cancel wins.** Every end, pause and `progress_at` goes through `moveRun`: project locked, then the run, still active, and an open
  request to end turns any end or pause into `cancelled`. `cancelRun` takes the locks in the same order.
- **Events.** Only an end uses `ctx.commit`. After a pause the old event closes and `collect.start` writes a new one. Should both live
  after a crash, the second finds a run that is over, or works from the `progress` just read, one job of a workspace at a time.
- **A slice cut off at 20 s.** `commitInSlice` refuses new writes. One already under way is bounded by the 5 s limit of a transaction, and
  the retry on `bulk` waits 60 s, so the two do not meet.
- **`scanSource`.** The store is asked first; null fails that file alone, an error of store or scanner fails the job, which tries again.
  Only `clean` lets a file be read. Status goes in the commit, the bytes after it, through both functions of S05.
- **Whose it is.** `collect.start` asks for the caller's project first and again under the lock, and refuses a preview. The job believes only
  the run id, looked up in its own tenant, and reads the owner's access anew in every slice.
- **The yield test** drives the real queue with `dispatchOnce`, `fetch` and `runJob`, and asserts the order of the jobs, not only the end.
- **Deviations** in the builder's report are sound and recorded in `docs/DECISIONS.md`.

## For S10a

1. A run cut off at 20 s on its last attempt stays `running` until the sweep sends its event again, as the builder reported.
2. A run that waited in `restricted` or `shut` for more than 8 days has an old `progress_at`, because the brief wants nothing written then.
   Once the workspace has paid, its next slice may be up to 900 s away. A sweep in that time would fail it with `stalled`, so the sweep
   should send the event again first and fail the run only when that brought no progress.
