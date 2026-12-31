# TPREP1S10b · Jobs that wait, and the work after a restore

## Outcome

A job of a module that is switched off can wait up to 30 days instead of being lost, and after a tenant restore the company's own worker queues anew what the swap took back. Both are small general pieces with a list to which later tracks add one line.

## Read

- `autobuild/steps/TPREP1-common.md`; `docs/design/part-50.md` section 14 ("Taking a key away …" to "Jobs queued for later …"), section 4 "After a restore" point 2; `autobuild/SPEC.md` Q50.124 (from "The handler of that event"), Q50.125, and row TPREP1S09 from "a test job that waits"
- `packages/jobs/src/run.ts` (`againOf`, the outcomes, what a disabled feature does), `packages/jobs/src/rebuild.ts`, `packages/server-admin/src/restore/swap.ts` (`setAsideEvents`), `packages/server/src/jobs/{index.ts,accounts.ts}`, `packages/server/test/jobs/{registry,accounts}.test.ts`

## Owns

- `packages/server/src/jobs/put-off.ts`, `packages/server/src/jobs/after-restore.ts` (new), with their lines in `jobs/index.ts` and the accounts
- tests: `packages/server/test/jobs/{put-off.test.ts,after-restore.test.ts}`; `packages/server-admin/test/restore/checklists-after-restore.test.ts` (new): a real swap, its event `tenant.restore.applied` with `at`, delivered to the worker, and what was removed for its age is removed again (`after-restore.test.ts` in that folder is another track's and stays); the K1 case of the job
- one line in `docs/ARCHITECTURE.md` (the section of this track): a waiting event keeps its day's part of the outbox for up to 30 days

## Do not change

- `packages/jobs/**`, `packages/db/src/queue.ts` (repaired in main already), the swap.

## Interfaces

- `putOff(ctx, { stillToDo(): Promise<boolean>; from?: Date }): Promise<JobResult>`: nothing left to do: the job ends; else `{ again: { afterSeconds } }` for the **same** event, an hour during the first day, then a day, the last wait cut to end exactly 30 days after the later of the event's time and `from`; on that last run the job works if its key is on, else it ends. No row in the outbox is written.
- `WAITING_JOBS`: the names of the jobs that wait. **It is empty in this track** (`checklists.readings` comes with TPREP2). The tests use a job of their own and hand in the lists.
- `after-restore.ts`: a job of feature `core` and account `records` on `tenant.restore.applied`; it reads `at` from the event (an event of before S10 without `at`: it ends and says so in its audit row). First the **matchers** (`registerAddressMatcher(key, …)`, none in this track) over rows `address` later than the point: one whose key is gone is reported in the audit row and stops nothing. Then the **lines** (`registerRequeue({ job, page(tx, after, limit) })`), in order; the one of this track is `checklists.subject_gone` for checklists none of whose records is there any more, queued for the time left of the 30 days after the **latest** deletion (`recordsGone`, S09), at once when none is left or no record has a row.
- It works in pages of 500 rows: each page queues its jobs and the next page (point, line, last key in the payload) in one change, so a kill between two pages repeats nothing and loses nothing.
- `missingLines(waiting, lines)`: every name of `WAITING_JOBS` needs a line; a test compares them.

## Done when

- `pnpm test packages/server/test/jobs packages/server/test/isolation/jobs.test.ts packages/server/test/checklists/gone.test.ts packages/server-admin/test/restore/checklists-after-restore.test.ts packages/db/test/queue-tables.test.ts` passes
- a waiting test job, its key off: the runner does not drop it, same event, no new row in the outbox, no failure and no lag; switched on it does its work once; nothing left to do: it ends; the last day: key on, the work is done, key off, it ends
- put off, then restored to before its last wait, then switched on: still done. `rebuildPointers` beside the old chain starts it a second time: the runs are counted and the work is done once
- 1,200 checklists without a record after a restore: three pages, killed after each: each is queued once or its second run is harmless, and all are gone
- removed for its age, restored, removed again; a removal does not wait while the key is off
- a job on the list without a line is found
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Verify: exit 0`

## Out of scope

- Every job of TPREP2 to TPREP7 and their lines.

## Corrections after the merge of main

Read in the code on 31 December 2026, at main ac70546eec, which is merged into this branch since. Where a line here differs from the brief above, this section wins; `main:` in a path means the merged code. Nothing here changes what is required.

- `runJobsUntilIdle` now fetches a queue up to 20 times in one pass (`FETCHES_PER_PASS`, main:packages/jobs/src/testing.ts). A test that needs a job still waiting after one pass must not count on one fetch per pass ("three pages, killed after each": cut the run itself).
- No other job takes `tenant.restore.applied` in main; nothing to reuse.
- Reading or changing outbox rows only through `@erp/db` (`log-tables`, above).
