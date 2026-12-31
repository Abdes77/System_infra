# TVSP2S06d · Review

The repair is right and KINB9 still asks the same. I fixed two new harness cases that depended on timing, one small gap in the harness's limit, and one imprecise number in `docs/DECISIONS.md`.

## Fixed

1. **Medium: two new cases could fail on a slow machine.** Both are in `packages/jobs/test/testing.test.ts`, whose head says no case depends on how long something takes. I delayed fetches by 150 ms with temporary code: both failed, and both pass with the same delay after the fix.
   - "the queues run side by side …" expected the `automation` job first, but a slow first fetch of that queue put it second. Now the interactive event is written by a second `automation` job while the first waits, so the order is fixed. The order is still asserted.
   - "dispatches past the backlog …" was a race between eight quick `automation` jobs and six interactive ones. The backlog now waits until all six have run. All assertions are kept.
2. **Low: `maxPasses` started again at zero each time every queue was empty.** With `concurrent`, a job that keeps coming back after a very short delay could run without end; the old loop has one limit for the whole call. The count in `packages/jobs/src/testing.ts` now covers the whole call. KINB9 with 200 conversations uses at most 223 of its 500 per batch.
   - New case: "gives up after `maxPasses`, and the next call goes on with what was left". The option's limit had no case at all. It does not prove the part across two drains, which I could not force without depending on timing.
3. **Low: a number in `docs/DECISIONS.md`.** "Under load, both versions in turn, 1,958 -> 1,479 ms" includes 5 old readings that were not taken in turn. Strictly in turn it is 2,044 -> 1,479 ms, so the gain is not overstated. A `- TVSP2S06d: (review)` line says so.
4. **Low: `docs/ARCHITECTURE.md`** describes `runJobsUntilIdle` with its options, but not `concurrent`. One sentence added.

Changed product files: packages/jobs/src/testing.ts (test helper; no product code calls it)
Changed sensitive files: packages/jobs/src/testing.ts
Changed frozen contract files: none, by the step or by this review.

## Checked

- **What the reading contains.** It still runs from the stored event to the end of its first reply run, plus the second run, plus 5,000 ms, for all 10 messages of a batch. The later ingests, the dispatch up to the message's own event and the reply runs before it are still inside. Target, 20/200, batch, debounce and all checks are unchanged.
- **The two setup conversations** are not measured, but they do count in the check for double answers.
- **The closed hole** can only lengthen a reading. One wait stays out, as before: when the queue's delayed run is due while the batch still runs, its wait for a place is not counted.
- **The harness against the worker.** Places per queue and per tenant come from `QUEUE_SETTINGS`, and a place is filled again when its job ends. A dispatch starts only when `interactive` has nothing ready, being fetched or running, so an `@settle` job never waits through a second dispatch. An error of the harness's own calls is thrown once everything under way has ended.
- **Without the option** the old loop is unchanged.
- **The product** is unchanged: no file of `packages/server/src` or `dispatch.ts` differs.
- **The numbers.** The KINB9 medians and maxima of the report match the logs. I did not repeat the readings or the measurement of the parts.
- **Copied code.** None, so `THIRD_PARTY.md` needs no row.

## Runs after the fix

- `pnpm verify`: ok in 880.5 s, 57,624 passed, 48 skipped, 0 failed. After it I changed only the last sentence of the `DECISIONS` line; `check` and `lint` ran again: ok.
- `INBOX_KPI=1`: `KINB9 p95 5475 ms (200 conversations; missing 0, double 0)`. This ran with a temporary line that printed the pass count.
- `ERP_TEST_ENV=split`, harness, split and KINB9 tests: 11 passed.
- `step-files.mjs` with the gate's list: 11 files, 126 tests (2 skipped), ok.
- `guards`, `loosening` (flags 0 -> 0), `scripts`, `layout-frozen`, `s06d-report`, `sensitive-k`: ok.
- `count.mjs --compare` did not run: verify's JSON report was already gone. The total is one more than in the step's own run (57,623), which is the new case.
- `clean-db.mjs` ran last; no test, load or server process is left.

For the chain session: the step's note on merging main still holds. `drainAsWorker` needs `tenantIds` in its `queue.fetch` and `consumeDead`.
