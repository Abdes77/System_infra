# TSI1S07 review

One fault repaired, with a test. No frozen contract file changed.

## Problem found and what I changed

1. **Medium: a run that stopped for time after an automation had failed was not tried again as rule 4 asks.** The run queued its continuation first and then failed.
   - When the run itself came from an event (every continuation does), queuing the next one records that event as done. The queue's next try was then skipped, so the failed automation waited for the next daily run.
   - When the run came from the schedule or the tick (no event), each of the five tries queued one more continuation, so the same totals were computed up to five times. An automation that hangs always meets this: its 10 seconds are longer than the run's 5.
   - Changed `packages/server/src/automations/results-job.ts`: after a failure only the last try queues the rest. A run without a failure goes on as before.
   - The price: when an automation keeps failing and time runs out, the rest of that tenant's work waits for the last try, about 15 minutes with the delays of the queue `bulk`. If the process dies during the last try, the daily run does the rest.
   - Test in `packages/server/test/automations/results-job.test.ts`: "go on after a failed automation only from the last try, so that the queue tries it again". It fails with the old line put back.

## Seen and left as it is

- **Low:** `values` in the audit row and event of `automations.results` counts the answers handed to the update, `units` counts the rows it changed. They differ only when a unit was finished or deleted while the automation was asked.
- **Low:** a tenant with a trial total that is due but without the feature gets one queue job an hour, which is skipped. No trial exists before TSI3; its "of an open trial" should also cover this.
- The sends of the hourly pass have no time limit of their own, as the builder says. The health part of the same tick uses the same queues.
- The first units of `kept_facts` of a tenant get `raw` and no value for good (S08, `meanBefore`).

## The brief's questions

- **Queries of one run** (read from the code): per automation one read for the due units, one change if there are any, and one read for the days; per day one read and one platform call per version, trial and stage. The builder measured 1.6 to 1.7 s for 10 automations, 100,000 units and 300 days with nothing due; I did not measure again.
- **One tick with 5,000 tenants**: one cursor read when no page is due. Otherwise a cursor read and write, one query, up to 200 sends, and a cursor read and write; 25 pages for all.
- **A figure whose day is not computed again?** No. The write sets `updated_at`, the days are read after it by `updated_at`, and both limits are 180 days, so every day of a due unit is among them. A failed `putTotals` is repaired by the daily run for 15 days. The exception is the oldest day kept, as the builder says: once some of its units are deleted, `seq` is lower and the platform keeps the older total.
- **Retention while the job works** is harmless: the update finds no row, and there is a test for it.

## What I checked besides

- **Tenant isolation:** every statement of `results-job.ts` and `retention.ts` names the run's tenant and goes through `ctx.db`; the payload gives only a key and a day, both checked; answers for another unit, number, trial or key are dropped. `queue-results.ts` reads platform tables only and sends ids only. Log lines hold key, tenant id and code.
- **Races:** two processes claiming a page, a process that dies between claim and send, a page that takes longer than a minute, and a figure that arrives while the automation is asked.
- **The end of a run:** a continuation always moves on in key or day, and every batch leaves its units finished, so neither can go round for ever.
- `sweepPart`, the feature keys, the isolation entries and the added cases for a deleted tenant.

## Commands

- `vitest run packages/server/test/automations/results-job.test.ts`: 16 tests passed.
- `tsi1-checks.mjs split` with `results-job.test.ts` and `totals.test.ts`: `34 tests passed in 2 files`, `tsi1 split ok`.
- `tsi1-checks.mjs static`: typecheck, lint and check exit 0, `tsi1 static ok`.
- Not run, as `TSI1-common.md` says for reviewers: the full `pnpm verify` and the test list marked (gate). I read the other test files of the step and did not run them.
- The code changed after the builder's full run, so the stamp in `autobuild/reports/TSI1S07.runs.json` no longer matches it.

## For the documents

- `automations.results.continue`: after a failed automation only the last try of a run queues the rest.
