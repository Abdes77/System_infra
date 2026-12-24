No changes needed.

# TADVS09A: review

Read: the brief, the shared contract, the whole diff, `workflows-event-trigger.ts`, `startRun`, `packages/jobs/src/run.ts`.
As the brief and the track contract say, `pnpm verify` was not run in full.

**Faults of my own**, in throw-away copies of the tool and its worker (deleted), 1,000 events, seed 4242, 5 kills that count each:

| Fault | Result |
| --- | --- |
| `where` ignored, with the input bent so that `startRun`'s own check lets it through | found, double 40 |
| the job recorded as done before the runs are started (only a kill makes a run go missing) | found, missing 15, on events a kill cut off |
| a text cut at 200 UTF-16 units instead of 200 characters | found, wrongInput 10 |

The same copy with the product's job (1,000 events, seed 77, 10 kills that count): five counts of 0, 572 runs expected; then refused as
no measurement, exit 1, as it should be below 10,000 events.

**A kill hits open work.** After each kill the copy asked the database about the events the tool called open. In every kill that
counted, their queue jobs were still `active`. With the product's job (10 kills) none of these events was processed yet. A kill that
found no open event job was not counted.

**Read and found right:**
- The oracle shares no code with the job; a run and its event are read in one statement; the five counts match the brief.
- `unnamed` looks only at audit rows whose object is the event, so the row `startRun` writes itself does not hide the fault.
- A planted fault that is not found, too few kills, or work that runs out gives exit 1, and no reading is recorded.
- The planted faults are in the worker file of the tool only. No product code, frozen contract file or `cases/**` was changed.

**Noted, not changed** (each errs on the strict side or is harmless; a change would void the two proofs):
- Minor: a kill between the two commits also counts towards the 5 when the event it cut off is one of the 5 % run twice, which the
  verdict then leaves out. This can only make a planted fault harder to find, never find one falsely.
- Minor: "inside the event job" includes the moment between the job's commit and the end of its handler (seen once, with a planted
  fault: the event was already processed). The brief asks for the count of `jobs.mjs`, which is looser.

**Commands:** `tadv-checks scope`, `free`, `tests tools/kpi/test/ads-reach.test.ts`, `verified TADVS09A`: ok. `proof KAD20` and
`proof KAD20-planted`: ok from the builder's records, whose hash matches this code; the full runs were not repeated.
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. No node process is left behind.
