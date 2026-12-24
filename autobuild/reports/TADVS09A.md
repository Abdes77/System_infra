STATUS: DONE

# TADVS09A: KAD20, every event once, with killed workers

No defect was found in the product, and no product code was changed.

- **`proof KAD20 TADVS09A`**: exit 0 in 845 s. 10,000 events of 100 tenants, seed 912286, 6,373 runs expected: 0 missing, 0 double,
  0 in another tenant, 0 with a wrong input, 0 not named exactly once by the audit rows of their event.
  - 100 kills with SIGKILL count. Each hit a worker that had written starts, was inside the event job when it died (150 such jobs cut
    off in all) and left events open. 47 more kills hit no such job and are not counted.
  - 500 events were delivered again once done. 500 were run twice at one moment, 479 of them with both runs inside the job together.
  - Afterwards, in the database: all 6,373 runs are `done`, and `jobs.failures` is empty.
- **`proof KAD20-planted TADVS09A`**: exit 0 in 127 s, seed 6159, 2 of 2 found.
  - `key_without_event`: missing 233, after 5 kills inside the event job.
  - `commit_after_start`: unnamed 2, after 5 kills between the two commits. Only events that such a kill cut off are looked at.
- **`ads-reach.test.ts`**: `tadv-checks tests tools/kpi/test/ads-reach.test.ts`: 34 passed, `tadv-checks tests: ok`. It covers the plan of
  a seed, the oracle, at least one made-up case per count, the refusals (events, kills, deliveries, nothing expected) and the arguments.
- **`autobuild/kpi.json`** has KAD20 with seed, events, kills and the five counts; `docs/KPI_LOG.md` has its row.
- `tadv-checks free: ok`; `tadv-checks scope: ok`; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- Nothing left behind: no node process after the runs, and the tool opens no port. The database `erp_jobs_kpi` stays, as after
  `pnpm kpi:jobs`; the next run drops it.
- `node autobuild/steps/tadv-checks.mjs save TADVS09A`, on the final code, first full run:

Verify: exit 0 in 1725 s (1558 test files, 59577 tests)

**Two mistakes of the tool that trying it out showed, both mended before the proofs:**
- It read events and runs with separate queries. While events still arrived, a run whose event was newer than the first query looked
  like one too many, so a planted fault could have been "found" falsely. Each tenant is now read with one statement.
- `commit_after_start` was at first seen through the events run twice at one moment, before any killed job had come back. That
  did not show that the kills find it. See the deviation below.

**Two more faults, planted in throw-away copies (deleted; for the reviewer):**
- `where` ignored in the job, with an input bent so that `startRun` accepts it: found (double 45).
- `where` ignored in the job only: not found, and rightly so. `startRun` checks `where` itself and answers `disabled`, so no
  wrong run exists. Whoever plants this fault must get past that second check, or will see 0.

Targets: KAD20 met. It has no time target.

Rule 14: the step is specific to this platform, so no registry search. Used what exists: `psql` of `tools/db/lib.mjs`; `jobsDbEnv` and
`DATABASE` of `jobs.mjs`; `record`, `logRow`, `stepTag`; `createTestTenant`; `eventWorkflow` and `publishWorkflows` of the reach tests;
the product's `startWorker`, `runJob` and `registerServerJobs`. The seeded number generator is mulberry32 (public domain, a few lines).
The repository already has one in a test folder of `@erp/runtime`, in TypeScript, which plain `node` cannot load on Node 22.12.

Deviations:
- "Twice at the same moment" is two runs of the product's `runJob` in the process that writes the events, not in the two workers: the
  queue takes one job per key and runs one automation job of a tenant at a time. The workers get these events as well.
- `commit_after_start` counts as found only on events a kill cut off between the two commits. This is stricter than the brief.
- A kill counts only when the process was inside the event job, which is stricter than `jobs.mjs`.
- The events are committed in shares before each kill; otherwise the work ends long before 100 kills.
- A run nothing asked for counts as `double`; the reading says how many there are.
- In a measured worker the product's handler is wrapped to print when it starts and ends. Nothing else about it is changed.
- `--seed` repeats events, workflows, deliveries and the drawn kill moments (which worker, how long after it took up work). Which event
  is being worked on at that moment, and the ids of the rows, differ from run to run.
- A run with `--events` below 10,000 prints its counts, records nothing and exits 1.

Skipped: none. The step has no live check.

Provides (`tools/kpi/ads-reach.mjs`):
- For TADVS09B: `MEASUREMENTS`, the one place for `KAD21: (args) => Promise<boolean>` (true: something was missed); its arguments go
  into `parseArgs(argv)`. `KILLS`, `EVENTS`, `TENANTS`, `PLANTS`, `COUNTS`, `INPUTS`.
- `planOf({ seed, events })`; `killsOf(seed)`; `plantSleepMs(seed, n)`; `expectedOf(event, workflows): { workflowId, input }[]`;
  `countsOf({ events, workflows, runs, audits, settled? })`; `factsOf(facts, ids)`; `hit(kill)`; `hitWindow(kill)`;
  `kad20Reading({ seed, events, kills, counts, deliveries, extra? })`; `plantReading({ plant, kills, counts })`.
- `tools/kpi/ads-reach-worker.ts`, modes `seed`, `events`, `worker`; a planted fault is an entry of `PLANTED` there and of `PLANTS`.
- For TADVS05B: the database is migrated from empty, so the row `all` of its switch must be written in mode `seed`.

Size: 1,193 + 378. This is a little over 1,500, but there is no clean cut: the tool, its worker and the tests only work together.
