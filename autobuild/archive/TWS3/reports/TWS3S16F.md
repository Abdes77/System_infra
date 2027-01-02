STATUS: DONE

KWS12 measures the counting of visits at scale. **Every page view was counted exactly once** (hard): 10,207,993 page views of 5,000 companies through the real queue, 200 running jobs killed, 185 of them inside their transaction, 0 lost or counted twice. **The target of 5 s a company and tick is NOT MET**: p95 84.1 s over everything, 23.9 s at the speed of life. The work itself has a p95 of 0.093 s; the rest is waiting, in packages/jobs, which this step may not change. No package was changed.

## Done when

1. **`KWS_STEP=TWS3S16 node tools/kpi/sites.mjs --only KWS12`**, without `--gate`, on the final code, 2 January 2027, 01:35 to 02:07 UTC: **exit 0**; the run itself took 1,929 s. Machine: 4 cores (Intel Xeon), 15 GB memory, PostgreSQL 16 on the same machine with `fsync` and `synchronous_commit` off and 128 MB of shared buffers. Every time here is therefore shorter than on a hosted database that waits for its disk.

   | Asked | Measured | |
   | --- | --- | --- |
   | Each page view in one visit or dropped for a reason, each event once | 1,961,718 visits, 749,313 sums, the audit rows: 0 wrong | met (hard) |
   | Rows of a page, version and day, at most 203 | 193; 5 pages had more links than there is room for | met (hard) |
   | Strangers beside the flood at the route | 4,050 of 4,050 written; of the /56 3,334 of 6,000, of the /48 4,485 of 8,040 | met (hard) |
   | p95 a company and tick, at most 5 s | **84.1 s** (p50 18.4 s, longest 291.6 s, 65,324 turns) | **NOT MET** |
   | The same at the speed of life | **23.9 s** (p50 13.4 s, longest 26.6 s); beside the flood at the route 24.3 s | **NOT MET** |
   | The work alone, p95 at most 5 s | 0.093 s (p50 0.022 s, longest 61.7 s: the company with a million) | met |
   | Longest single change (a withdrawal waits for it) | 0.547 s (p50 0.020 s, p95 0.090 s) | recorded |
   | Automation jobs: beside the folding / without it | p95 0.687 s / 1.3 s | met |
   | The same in the storm / while jobs were killed | p95 0.831 s / 100.1 s | recorded |
   | The work of other companies: before / beside the flood at the route | p95 0.064 s / 0.063 s | does not move |
   | The hourly pass on the same rows | 5,000 companies in 26 s; a run p50 0.014 s, p95 0.027 s, longest 0.221 s; as if two days later, for 101 of them, the longest 3.9 s | recorded |

2. **`pnpm test tools/kpi/test/sites-visits.test.ts packages/server/test/sites/visits`**: exit 0, files 12 passed, tests 318 passed, in 48.33s; the first alone: 10 passed in 50.27s.
3. **`node tools/checks/kpi-log.mjs KWS12`**: exit 0, `kpi-log ok: row for KWS12`. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each, on the final code.
4. **`pnpm test tools`**: exit 0 (run together with packages/server/test/sites/visits: files 299 passed, tests 6940 passed).
5. **A repair in a package**: none.

**Planted**: a page view folded a second time, and one that never arrived: exit 1 each, without `--gate`, naming one visit, one sum and one company. The test does the first of them in every `pnpm verify`.

## The largest cost: waiting, not folding

At the speed of life about 3,000 of the 5,000 companies have page views in a minute. Of a company's time (p50 / p95):

- **6.6 s / 11.7 s until its job is there.** A worker looks for due schedules every 10 s, reads the companies, asks who has page views (p50 2.6 s), and then queues one job after another.
- **5.5 s / 12.2 s in the queue** behind the other companies. `bulk` runs 2 jobs a process, so 8 at once here, with 29 % of the processors busy.
- **0.017 s / 0.064 s of work.**

In the storm come the backlog of a night and the killed jobs: a company whose job was killed waited 244 s at the median, until the job expired and was tried again.

What the database was seen doing most in the whole run was running the queue: fetching, counting, queueing and ending jobs, and looking up the company. The fold's own statements come after that. So no index or change in fold.ts, days.ts, among.ts or keep.ts would bring the 5 s nearer, and none was made; migration 4526 is not used.

## How many companies can be asked who has page views

All 5,000 took 2.0 s the first time and 0.6 s after that, with nothing else running. Beside the folding p50 2.9 s, p95 7.0 s, longest 8.1 s. Reckoned from that, in proportion:

| | Time it has | Alone, first time | Beside the folding (p95) |
| --- | --- | --- | --- |
| A worker | 20 s | about 49,000 | about 14,000 |
| The drain of the cron call, without a worker | 3 s (a quarter of 12 s) | about 7,400 | about 2,100 |

Beyond that the rest get a job without a question: nothing is lost, only jobs for nothing. In an earlier whole run the question reached its 20 s with 5,000 companies, in the storm (see Deviations, 2). The drain itself was not run; its line is reckoned.

Every worker asks for the same tick and only then does one of them claim it: 63 questions for 22 ticks.

## Used:

- `startNode`, `ownDatabase`, `envOf` (tools/kpi/sites/server-base.mjs), `running` (lib.mjs), `psqlAsync` and `dropDatabase` (tools/db/lib.mjs), `AUDIT_ALL`; the product's own worker, schedule, jobs and route.
- Nothing was searched outside and no file was copied.

## Deviations:

1. **The time counts from when the tick was due**, the strictest reading of "a company and tick", and the storm counts in the p95 (docs/DECISIONS.md).
2. **Four whole runs came before the recorded one, and their rows are not in docs/KPI_LOG.md.** Two never gave a reading: one ran out of work after 108 killed jobs, one I stopped to make the kills faster. Two ended with exit 0 and 0 wrong page views, but their time began too late, so their p95 (40.8 s and 38.2 s) is too short to stand beside this one. I took their rows out before committing.
3. **The rows are written past the triggers and foreign keys** of the tables; what the route writes goes the product's way.
4. **Page views that arrive late are few** (about 1 in 1,000) and never belong to a visit that is open, so that the order of folding cannot decide what is right.
5. **The shares**: one company with 1,000,000 page views, 49 with about 41,000, 950 with about 4,200, 4,000 with about 680.

## Skipped:

- **Automation jobs are faster beside the folding than without it** (p95 0.687 s and 1.3 s). I did not look into why. The comparison shows that the folding does not slow them, not what it costs them.
- The work of a killed run is in the time from the tick, not in the time of work.
- The run asks for 30 GB of free disk and its database had 6 GB at the end. The most it used in between was not measured.

Not run: `pnpm verify` as a whole and the list under "After the review", which the brief leaves to the chain session.

## For the chain session:

- **The 5 s need a change in packages/jobs, or another target.** Three causes, by size: 2 `bulk` jobs a process, although the work is 0.02 s; a tick noticed up to 10 s late; jobs queued one by one. Somebody has to decide whether visitor figures may be half a minute late with thousands of companies on one database: nothing is lost by it.
- **Every worker asks the question of `among` before one claims the tick** (packages/jobs/src/schedules.ts): with four workers about three times the reads.
- **After a worker is killed, its jobs wait until they expire**, automation jobs too: p95 100 s while workers were being killed. This is how the queue works for all jobs, not only for visits.
- Start KWS12 before 12:00 UTC (docs/DECISIONS.md), and with nothing else running on the machine.
