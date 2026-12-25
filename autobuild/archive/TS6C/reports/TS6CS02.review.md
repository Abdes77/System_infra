# Review of TS6CS02

No fault found in the product code; nothing in `packages/jobs/src` was changed. Two tests were missing and are added.

## Found and changed

1. **Minor, missing test (the brief's question "does a job that runs while its lane closes settle exactly once?").**
   The builder's report says the job that outlives the grace has no test. Until this step the process ended after
   `stop()`; now it lives on after a lane close, so that handler really does end later. Added in
   `packages/jobs/test/worker-lanes.test.ts`: `lane-closes: a job that outlives the grace is cut off once: ...`.
   It shows: the lane closes, no dispatcher connection is left, the queue job is in `retry`; the late end of the
   handler settles nothing again and leaves no unhandled rejection; the next lane settles the job without running
   its handler a second time.
2. **Minor, missing test.** `docs/DECISIONS.md` says a closing lane gives a pass that hangs the grace and then closes
   all the same; nothing proved it. Added: `lane-closes: a pass that hangs does not keep the lane open, and asks
   nothing once it goes on` (a gate around `claimDue` in the file's existing mock of `openQueue`).

## Checked by reading

- `lane.ts` and `worker.ts` against the old `startWorker`, `packages/db/src/queue.ts` and pg-boss's `start` and `stop`:
  timers are cleared and pauses woken before the first await of a close; an opening under way ends before its close;
  an opening that fails at pg-boss's schema check has started no pg-boss timer yet.
- One lane per database: `openLane` starts none while the map holds a closing one, and `closeLane` called twice
  opens one lane afterwards, not two. No lane is opened once `stop()` was called.
- A refresh is never started while another runs; a rejecting or malformed list changes nothing.
- The pinned test files, `packages/db`, `apps`, `tools/kpi` and `drain.ts` are unchanged. No frozen contract file changed.
  No copied file, no new dependency.

## Limits that stay (not faults of this step)

- While the passes under way end, a closing lane can still claim a job; it runs and settles normally. This is the order
  `stop()` had before. The frozen `Queue` cannot stop claiming without closing. Normally this is the length of one pass; with
  a pass that hangs it is up to the grace.
- "No connection left" holds for the lane's own role `erp_dispatch`, which is what the tests count. The pool of
  `getTenantDb` keeps idle connections for a while (20 s by the builder's report, not measured here). TS6CS09a
  should know this when it puts a database to sleep.
- A handler that outlives the grace may still query its tenant database after the lane closed.
- If closing a queue itself hangs on a dead connection, that database gets no new lane until the close ends. Other
  lanes and `stop()` do not wait for it.
- `databases()` has no time limit of its own here; TS6CS08 has to give its list one.

## Commands run

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS02`: ok, new test files 9.7 s (limit 15 s; 7.6 s before the two tests).
- `packages/jobs/test/worker-lanes.test.ts` three more times alone: 15 of 15 passed each time.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok.
- The full `pnpm verify` was not run, as section 4 of `TS6C-common.md` says for reviewers.
