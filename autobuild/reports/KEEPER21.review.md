# KEEPER21 review (commit 6a237231cf)

Verdict: repair first (one finding, a small test change). Nothing was changed in the worktree but this file.

## Findings

1. **Must. `packages/jobs/test/delivery.test.ts:380-382`: a case lost its proof.** "settles the events that
   handlers wrote themselves, also when several jobs of one tenant ran" proves that the dispatcher runs only
   once nothing is ready (`if (drained)`, `packages/jobs/src/testing.ts`). It needs more jobs than one pass
   takes. One pass now takes up to 40 of a tenant on `interactive` (2 a fetch, 20 fetches); the case has 6.
   Mutation run in a private copy, guard `if (drained)` removed:
   - one fetch a pass (before), 6 jobs: fails (6 events open), as it should;
   - 20 fetches a pass (this commit), 6 jobs: PASSES;
   - 20 fetches a pass, 60 jobs: fails (40 open); with the guard back it passes (whole case about 1.5 s).
   Repair: more than 40 jobs (60 was tried; also in the three expectations) and correct the comment.
2. **Minor. `packages/jobs/test/delivery.test.ts:286-304`: the endless case covers the dispatch loop only.**
   Its handler writes an outbox event, so each round goes through the dispatcher (3 runs in 6 passes) and never
   reaches `FETCHES_PER_PASS`. The new bound, a job that continues at once inside the queue
   (`{ again: { afterSeconds: 0, loop: true } }`), has no case. Probed: it stops, 120 runs in 6 passes, 1.5 s.
3. **Note. `packages/jobs/src/testing.ts:52-57`.** The run is bounded, but such an in-queue loop now makes 20
   times the runs: 4,000 at the default 200 passes, about 50 s at the probed speed. A test's own time limit then
   ends it before the "still busy" message does. No repair needed.

## Checked and found right

- The dispatcher still runs only when the pass before fetched nothing and took no final failure.
- No caller found that counts passes: `maxPasses` is an upper limit everywhere, and only delivery.test.ts expects "still busy".
  Order across queues does change (a queue is worked off, retries included, before the next one). Found no
  test that relies on the old order; not all 150 files were run.
- "counts rounds of work" fails with one fetch a pass and passes now. The endless case leaves one or two due
  pointers of tenant a; the next case settles them, and `afterAll` deletes the rest and purges the tenant.
- signup-checkout-once: only added posts and assertions, after the old ones. No claim lost.
- posts.test.ts: the same documents in the same order, the same assertion; it only stops once it holds.
- Frozen contract files changed: none.

Run, each alone, all pass: delivery (12), tenant-scope (30), isolation/queue (7), limits/import-job (20),
intake/mark (12), webhooks/fanout (13), workflows/exactly-once (1, 1 skipped), signup-checkout-once (26),
kpi posts (99). Not run: `pnpm verify`, the slow suites.

## After the review (the keeper)

Both points are repaired as asked: the case "settles the events" has 60 jobs and is red again without the `if (drained)` guard (60 events, 40 open); the endless job has a second case that goes on inside its queue. Both endless cases end what they started.
