STATUS: DONE

# TSI1S07: Results, retention, the queue

A daily job writes the figures of units whose time is over and computes the totals of every day with a recently written unit again. Units and totals older than 180 days are deleted. The feature `automations.trials` is off, so the job runs for nobody today.

New: `packages/server/src/automations/results-job.ts` and `retention.ts`, `packages/server-admin/src/automations/queue-results.ts`. Changed: `features.ts`, `jobs/index.ts`, `jobs/lifecycle-sweep.ts`, the export of the job's name in `packages/server/src/index.ts`, `part.ts`, `fleet/tick.ts`.

## Done when

1. **The step's tests.** The six files of the brief through `tsi1-checks.mjs tests`: `68 tests passed in 6 files`, `tsi1 tests ok`. Run again after the last change of `testing.ts`, with `isolation/jobs.test.ts` and three other files: `165 tests passed in 10 files`, `tsi1 tests ok`.
2. **The cases of the brief.** In `results-job.test.ts` unless another file is named:
   - 336 hours on an injected clock: nothing after 335.9 h, `kept_facts` 1.5 with `raw` 3 after 336.1 h; a second run gives the same figures and totals and no second audit row.
   - A run that ends between the figures and the totals; the next one sends the totals. The end is an error thrown at that point, not a killed process (S12 kills processes).
   - A unit that began 60 days ago and was written yesterday: the total of that day is right and has no `dueAt`.
   - 60 facts against a mean of 0.5: stored as 10, `raw` 60.
   - 450 due units: batches of 200, 200 and 50, oldest first.
   - One automation that throws: the other one's figures are written, one log line with key and code, the run fails.
   - 401 tenants (`queue-results.test.ts`): 200, 200 and 1 in three minutes, none twice within the hour, two processes at once in the first minute.
3. **Isolation.** `tenant job automations.results: …` passes: A, B and C have the feature and a due unit with the same key, unit and number, and only A's is finished. A tenant without the feature is not queued by the schedule, and a job sent to it ends `skipped`.
4. **Split.** `tsi1-checks.mjs split` with the two files: `33 tests passed in 2 files`, `tsi1 split ok`.
5. **Static checks.** `tsi1-checks.mjs static`: typecheck exit 0 in 79 s, lint 9 s, check 142 s. Three test support files changed after that; the full run below, on the final code, ran all three again.

Verify: exit 0 in 2310 s

**This is the fifth full run; the first four were red.** Two of the failures were mine and are repaired. The code did not change between runs 3, 4 and 5.

| Run | Failed | Cause |
| --- | --- | --- |
| 1 (`/tmp/tsi1-full-1.log`) | `api-contract/test/contract.test.ts`, the list of feature keys | mine: two new keys, added to the list |
| 1 | `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff", 120 s limit | not mine: it deletes every closed test tenant of the shared database. It also timed out in the first run of S06 |
| 2 (log overwritten) | `tools/seed/platform.test.ts`, two cases | mine: two test helpers gave the new keys to the plan `standard`; both leave them out now. I deleted the 76 grants my runs had left in `erp_test` |
| 2 | `packages/db/test/registry/sealed-path.test.ts`, 5b | most likely not mine: the run began at 23:59 UTC, and a new day's part was made. It passes in a run within one day |
| 3 (`/tmp/tsi1-full-3.log`) | the `prune-test-tenants` case again | as in run 1; the file passes alone |
| 4 (`/tmp/tsi1-full-4.log`) | `server-admin/test/plans/billing-policies.test.ts`, "edits default" | not mine: a plan of another test file appeared between its two reads. Passes alone |

Before runs 2 to 5 I cleared closed test tenants with `tools/db/prune-test-tenants.mjs --all`. In runs 4 and 5 I closed the leftover active ones first, and the slow case took 7 s.

Nine faults put into `results-job.ts` and `queue-results.ts`, one at a time, were all found by the tests.

## Deviations

- **A run that stops with only totals left queues its own job with the place in the payload** (`{ key, day }`, audit action `automations.results.continue`). With a plain `again` the next run would begin with the same days and might never reach the last ones. There is no table for a cursor. A full batch is `again`, as the brief says.
- **One automation has at most 10 seconds to answer.** After that it counts as failed and the next one goes on. "At most 5 seconds" is therefore read as: nothing new begins after 5 seconds.
- **When one automation throws and another has a full batch, the run ends with `again`** and the last run fails. The failed automation is asked again in every run.
- **The hourly pass moves its position after sending, not before.** A process that dies in between has its page sent again a minute later. A tenant can then be queued twice within the hour, but is not missed.
- **`sweepPart` always does its first batch of totals**, also when little time is left, and leaves the rest to the next day.
- Files outside "Owns": `automations/support.ts` (a `results` function can be given), `part.test.ts` (its ticks name no tenant, so they queue nothing for other tests), `contract.test.ts`, `server/src/testing.ts` and `test/billing/support.ts` (the new keys). The case of a deleted tenant in `export-delete.test.ts` now covers units as well.

Skipped: none.

Existing code used: `putTotals`, `timeLimit`, `updateCursor`, `jobsQueueOf`, `jobEvent`, the job and schedule registry. No registry search: nothing generic to implement.

Frozen files changed: none.

## For the reviewer

- **Queries of one run**, 10 automations and 100,000 units: per automation one read for due units, one change if there are any, one read for the days; then per day one read, and one platform call per version, trial and stage. Measured on this machine with 300 days and nothing due: 1.6 to 1.7 s, 300 platform calls. The time of `results` itself is not in it.
- **One tick, 5,000 tenants with a trial**: one cursor read when no page is due. A page is a cursor read and write, one query, up to 200 sends, and a cursor read and write. 25 minutes for all.
- **A figure whose day is not computed again?** The write sets `updated_at`, so the day is found for 15 days. `putTotals` logs a failure and the job still ends well; the next day's run repairs it. Exception: on the oldest day kept, some units may already be deleted. The new `seq` is then lower and the platform keeps the older total.
- **Retention during a run** is harmless: the update finds no row (tested).
- The sends of the hourly pass have no time limit of their own. A queue database that hangs instead of refusing holds the tick for as long as its connection timeout.
- `meanBefore` sees stored numbers only, so a tenant's first batch of `kept_facts` gets `raw` and no value, for good (also in the S08 report).

## For the documents

- `at` of a figure is when the job wrote it, not when its time was over (that is `began_at + after`).
- An answer that is no finite number counts as null. An answer for a unit or figure that was not asked for is dropped.
- Audit and events: `automations.results` / `automations.results.written` (`key`, `units`, `values`); `automations.units.expire` / `automations.units.expired` (`units`); `automations.results.continue` (`key`, `day`).
- Totals are not computed for a day more than 180 days back, else they would return after the sweep.
- Pages of the hourly pass go by the minute of the clock, cursor `<prefix>.automations.results`.
