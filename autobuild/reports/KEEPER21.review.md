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

## Second review (e81cabcd8e and a435dd6f8b)

Verdict: e81cabcd8e approved. a435dd6f8b: repair first (one small finding).

1. **Should, before merging. `packages/server/test/support/client-address.ts:22-30`: two runs of C-1 still meet.**
   C-1 draws about 144 addresses a run and now takes them as one block out of 16,256, so two runs within the
   ten-minute window (several chains use one database) overlap often. Worked out from a hand-made model of the
   file's order of draws, not measured: about 1.6 % of such pairs meet a count that turns a case red, against
   about 0.9 % when it drew from the whole /16. The meetings with F-03 (about 0.5 % by the same model) are
   gone, so this moves the fault more than it ends it. The comments (`client-address.ts:19-20`, C-1 lines 4-5) say that it cannot happen.
   Repair: a much larger space per part, for example 100.64.0.0/10 split in four (a million addresses each:
   about 0.03 %), and comments that say "unlikely" for two runs.
2. **Minor. `packages/jobs/test/delivery.test.ts`:** the 60-job case and the endless in-queue case take about
   1.5 s each, with no time limit of their own; the last case of the file has 30 s. The same would suit them.
3. **Note.** `tools/kpi/billing-worker.ts:146` still draws from all of 198.18.0.0/16, the parts of F-03 and C-1
   included: one address a run, no code asked with it, so harmless. Branches without this commit draw from
   the whole range too until they have it.

Checked:
- No case proves less: the changes only replace where addresses come from. The addresses are now neighbours,
  which makes "another client has a count of its own" slightly stricter.
- Different files do not meet: F-03, C-1 and the rest have separate quarters. Files in `others` can meet each
  other, but none asserts a limit per client address there (signup-code and trial-cardless assert limits per
  email address, which is unique).
- Others in these ranges: `server-admin/test/security/F-03-staff-rate-limit.test.ts` asserts a limit on random
  198.18 addresses, but counts in `staff.verification`, which no other file shares; only two of its own runs
  can meet, rarely. `network/support.ts` and `signup/region.test.ts` use 198.19, apart from all of these.
  `signin-code-order` (198.18.77.77) has a fake database.
- Run, each alone, all pass: delivery (13), C-1 (46), F-03 (7), signup-code (16), trial-cardless (6).
- Frozen contract files changed: none.

## After the second reading (the keeper)

Repaired as asked: about a million addresses for each part (100.64.0.0/10 in four), the comments say what is true, and the two cases of delivery.test.ts have the 30 s of the last one.

## Third review (8ea7b7e620, 3ba52e8572, 5bb6bba736, 04890970f2)

Verdict: approved. No findings.

- **Client addresses:** the parts are 100.72-87, 100.88-103 and 100.104-119, about a million addresses each, apart
  from each other and from the 100.64 of `portal/signin-lockout.test.ts`. Two runs of C-1 meet in about 0.03 % of
  pairs at most, as the comment says.
- **two-factor-tries:** proves the same. All nine answers are in before the right password goes out, and all nine must
  be 400, so a count that is not cleared still gives 429 in the second round. The first case, and "codes and passwords
  are two counts", still try the limit one after the other.
- **countLarge:** proves no less. The sample is an unbiased estimate at both intervals, so only its spread changes, and
  no bound was changed. Measured here by a script of the reviewer's own, with the same V8 calls on the checker of
  `ads-text`, 25,000 against 50,000 characters, 40 ratios each: at 32 kB mean 2.00, standard deviation 0.071, 1.85 to
  2.16; at 4 kB mean 1.98, deviation 0.018, 1.95 to 2.02. So 2.2 was within reach of chance at 32 kB and is not at 4 kB.
  That agrees with what the comments say. The measured run took about a fifth longer.
- `delivery.test.ts`: only the time limits asked for; the bodies are the same.
- Run, each alone, all pass: every file that uses `countLarge` (ads-text speed-growth 16 and hardening 418,
  ads-wire-google media 25 and attacks 49, ai-map-request 49, ai-map-limits 81), two-factor-tries 7, C-1 46, F-03 7.
  Not run: `pnpm verify`; delivery was not run again.
- Frozen contract files changed: none.
