STATUS: DONE

## What was done

`packages/server/src/sites/entries/tell.ts`. The run that waits is now an event of its own, `job.sites.entries.tell`, whose `available_at` is the moment somebody can be told again. It names who waits (`waits`) and a digest of the day's limit and the administrators (`seen`). It is written in the change that tells, under that change's lock, and takes the place of the one before it. Its moment is never moved back.

- **A run that finds one waiting** looks at its own entry alone and ends. It reads everything only when its entry is for people of whom none waits, when limit or administrators are others now, or when it is the daily run.
- **A waiting run stands for the others only until its time comes.** From then on, whether it is at work, dead or failed, who comes reads for itself. All times are the database's.
- **A run that fails for good** queues another one (the job's `failed` hook): after five minutes, then every hour. A day over its limit that was still to be told goes with it.
- **Figures for staff** are read and written under one advisory lock, held until the platform has answered. Four changes that end an entry's waiting did not queue the job and do now: a lead that is gone, a deleted lead, an erasure, the daily cleaning (`job.ts`, `clean-job.ts`, `erase.ts`, `store.ts`).

**No migration.** The outbox row already holds the moment, the payload and whether the run is done, and can be written and settled in the change that tells. 4511 is not used.

## Done when

**`pnpm test packages/server/test/sites/entries`**: 25 files, 344 tests passed, exit 0, on the code as it lies here.

**Each case of Interface 2** is in `waiting-run.test.ts` (25 tests). Each guard was broken once and taken back. Tests that turned red:

| Broken | Red |
|---|---|
| every run reads everything | 3: the counts, the runs of an older build, the second lead of a person |
| any open run counts as waiting, whatever its time | 20, among them: a lead while the waiting run is at work (3 seams), two processes, killed (3 seams), killed and the next lead, closed and opened, does not pay / websites off and on, older build |
| the one before is not settled | 4 |
| the moment may be moved back | 1: a run that read before another one |
| no run after a failure | 2 |
| limit and administrators not looked at | 1: the limit was raised |
| administrators not in the digest | 1: an administrator others waited with is none any more |
| who waits not looked at | 1: a person who was told nothing yet |
| no lock on the telling | 1: a lead in the middle of the telling |
| no lock on the figures | 1: two runs that measure at once |
| the daily run ends like the others | 1 |
| the day over its limit not handed on | 1 |
| no job queued by erasure, cleaning, deleted lead, lead gone (one at a time) | 1 each |

The end of the day is in `tell.test.ts` (waits until midnight, not past it), as before.

**`pnpm typecheck`, `pnpm lint`, `pnpm check`**: exit 0. **`node tools/kpi/sites.mjs --only KWS8 --seed 7 --histories 100`**: passed, exit 0, 45 s, 23 faults planted and seen.

**Other tests.** `packages/server/test/sites`, `test/isolation`, `test/jobs`, `test/automations`, `procedures/site-entries`, `offers/store-callers`, `export/export-secrets`, `packages/server-admin/test/fleet`, `tools/kpi/test/sites*`, `system-importers`: 213 files, 8,146 passed and 1 failed. The one is `joined.test.ts`, repaired (see Deviations); the folder `sites/entries` passed after it. The other folders were not run again after that repair and one changed comment in `tell.ts`. Whole verify: not run.

## Measured (Interface 5)

A workspace over its day's limit all day, N leads spread evenly over an hour, each with the run its end queues, and every waiting run at its own time until none is left. Time was given to the runs, not waited for; the handler was called directly, without the queue. "Rows" are those the run's own reads got from the workspace's database; statements and rows of its changes are not in it. Outbox `v2`, as in production after the switch. 2 notices each time.

| Leads | | Runs | that read everything | most waiting at once | statements | rows | together |
|---|---|---|---|---|---|---|---|
| 200 | before | 399 | 399 | 199 | 1,602 | 40,800 | 5.6 s |
| | after | 201 | 3 | 1 | 1,809 | 1,800 | 5.3 s |
| 1,000 | before | 1,999 | 1,999 | 999 | 12,002 | 1,006,000 | 34.8 s |
| | after | 1,001 | 3 | 1 | 9,017 | 9,004 | 23.9 s |
| 4,000 | before | 7,999 | 7,999 | 3,999 | 100,400 | 15,342,671 | 281.4 s |
| | after | 4,001 | 3 | 1 | 36,047 | 36,019 | 103.2 s |

A run that is not the waiting one costs at most 9 statements and 7 rows at every size, and about 26 ms a lead at 200, 24 at 1,000, 26 at 4,000. The three that read everything: the first lead (told at once), the second (it writes the waiting run), the waiting run. The figures were taken before two small later edits (one `select 1` less when a figure is written, one comment). The test holds runs, notices, statements and rows for 50 against 200. `hourOfLeads` in `tell-support.ts` does the counting; the file that ran the old code beside it is gone again.

## Limits

- **A lead given to somebody else while it waits** is told to that person when the waiting run comes: at most 5 minutes later, on a day over its limit at most an hour. Before, any later lead had it told at once. Seeing it earlier means reading every waiting lead in each run. Tested as it is; in `docs/DECISIONS.md`.
- The same delay holds on a day that is no longer over its limit because entries were discarded, when the administrators had no notice of that day; and for a person who waited only because of an entry that was erased meanwhile.
- **Doubtful entries**: each run still counts all that wait for a person, for the figures. That grows with them, not with the leads, and is as before.
- A run that reads everything still walks over the workspace's told entries too: no index serves `told_at`. With notices of new enquiries switched off by everybody nobody is ever "told a short while ago", so each lead has such a walk. Not measured; an index would be 4511.
- On a database whose outbox is still `legacy`, looking for the waiting run goes through the workspace's events (3 ms for 20,000); in `v2` an index serves it (plan read with the app's role).

Used: the outbox with `available_at` (`jobEvent`, `settleOutboxRows`, `OUTBOX_SOURCE`), the job's `failed` hook, the advisory lock of the telling, `told_at` and the notices as they were; in tests `EntryRunner`, `rebuildPointers`, `setLogFlagClock`. Nothing was copied and no search was needed (platform code).

Deviations:
- The job's own continuation (`again`) is no longer used: it leaves nothing another run could find. So `tellEntries` returns nothing, and `tell.test.ts` reads the moment from the waiting event where it read `again`; the expected moments are the same.
- `joined.test.ts` (not of this step) was red once: 21 statements against 22. The process asks every 30 seconds which outbox is written, by a clock the test did not hold. With that clock moved on by hand the same 21 against 22 came. The test holds it now; what it compares is unchanged.
- `tellHooks`, a test seam like `entryHooks`, is new in `tell.ts`; `entry-worker.ts` can die at it.

Refused: none

Other tracks' files: none. `docs/RUNBOOK.md` got one paragraph under `site_entries_stuck`, `docs/DECISIONS.md` five lines at its end.

For the chain session: nothing to decide. Deploy: no migration; runs an older build left waiting end quietly.
