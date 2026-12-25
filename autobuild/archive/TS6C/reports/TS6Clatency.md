# TS6C latency: is the track slower than main?

HEAD 2cc7a068c against main 4258035c0. 23 Dec 23:39 to 24 Dec 02:27 UTC, one measurement at a time, 4 CPUs. Every run made is listed; none was repeated or left out. In the tables `head` is the track.

## Verdict

- **Jobs: no slowdown.** KJ2 on an empty queue, 8 rounds each: p95 main 1,313 ms (1,296 to 1,336), track 1,315 ms (1,292 to 1,333); difference +2 ms, 95 % interval about +-15 ms.
- **Requests: no slowdown in steady operation.** API and worker of each version on one database, 6 rounds each: at 60/s p50 main 43 ms, track 42 ms; p95 116 and 100 ms; API CPU per request 13.0 and 12.8 ms. All differences are inside the noise (permutation p 0.09 to 0.54). Commits one after another: 2.91 ms main, 2.83 ms track.
- **K4's latency decides nothing by itself.** p50 of single runs: main 109 to 3,967 ms, track 143 to 6,138 ms on unchanged code. No difference shown (p = 0.92, all track runs), but with 5 rounds a version only one of 2 to 3 s would show; about 60 rounds a version would be needed for 1 s.
- **KJ2 3.01 s is a fault of the measuring tool**: KJ2 starts while up to about 2,400 left-over duplicate jobs of KJ1 still wait in the queue. Both versions have it.

## KJ2: what it measures, and why it comes near 3 s

500 events, 10 a second over 20 tenants, one fresh worker; p95 of commit to handler start, so the 25 slowest events (2.5 s of commits) decide it. On an empty queue it is made of the dispatch pause (1 s: p95 0.98 s) and the poll of the fetch loops (0.5 s: p95 0.47 s), together about 1.3 s. The limit of 2 jobs per tenant plays no part: the events go round 20 tenants.

KJ1 runs before it in the same database and kills the worker five times. A pass cut off after sending jobs but before deleting their pointers leaves the pointers due again after 60 s, and their jobs are queued a second time (about 7,600 jobs for 4,000 needed). `measureKj1` (tools/kpi/jobs.mjs:360-373) stops as soon as every effect is recorded, not when the queue is empty. The queue is first in, first out, so the KJ2 worker first ends the left-over jobs (about 430 a second, all without effect) and the first KJ2 events wait behind them. How many are left depends on the random moments of the kills.

Proof from the database of the failed strict run (3.01 s), read before it was rebuilt: every event slower than 2 s was committed in the first 4 seconds; dispatch was normal (p95 0.98 s); the fetch loops ran about 2,400 `kjprobe.a/b` jobs until 5.3 s after the first KJ2 commit; events committed from the 6th second on took at most 1.5 s.

One curve for both versions (whole `pnpm kpi:jobs`, 4 rounds each, plus the strict run):

| run | load before | KJ2 n | p50 s | p95 s | max s | left-over jobs at the start | last one started after | KJ3 p95 s |
|---|---|---|---|---|---|---|---|---|
| 01:29:48 main r1 | 1.79 2.09 2.25 | 500 | 0.81 | 1.45 | 3.48 | 1461 | 3.47 s | 1.43 |
| 01:35:26 head r1 | 0.44 1.22 1.83 | 500 | 0.83 | 1.44 | 3.27 | 1581 | 3.25 s | 1.12 |
| 01:41:04 head r2 | 0.31 0.84 1.50 | 500 | 0.83 | 1.75 | 4.09 | 1887 | 4.07 s | 0.99 |
| 01:46:48 main r2 | 0.30 0.67 1.24 | 500 | 0.85 | 2.61 | 4.89 | 1958 | 4.86 s | 1.39 |
| 01:52:42 main r3 | 0.28 0.49 0.98 | 500 | 0.79 | 2.02 | 4.33 | 2237 | 4.32 s | 1.4 |
| 01:58:27 head r3 | 0.36 0.66 0.93 | 500 | 0.83 | 1.72 | 4.01 | 1836 | 4.00 s | 1.22 |
| 02:04:12 head r4 | 0.46 0.79 0.93 | 500 | 0.84 | 1.77 | 4.1 | 1970 | 4.08 s | 1.22 |
| 02:09:57 main r4 | 0.26 0.63 0.83 | 500 | 0.82 | 1.38 | 2.73 | 1209 | 2.71 s | 1.17 |
| strict run 22:03 (track) | not known | 500 | 0.84 | 3.01 | 5.31 | about 2,400 | 5.31 s | 1.43 |

The p95 follows the time of the last left-over job alone (2.71 s gives 1.38, 4.08 gives 1.77, 4.32 gives 2.02, 4.86 gives 2.61, 5.31 gives 3.01). It is over 3 s when they last longer than about 5.3 s. KJ1: 0 lost, 0 twice in every run.

### KJ2 alone, empty queue (own harness with the tool's worker, rate and reading)

"writes" = 3,000 commits one after another by one process, no worker running.

| run | load before | n | p50 ms | p95 ms | max ms | writes, median gap ms |
|---|---|---|---|---|---|---|
| 23:40:31 main r1 | 0.22 2.18 3.26 | 500 | 805 | 1326 | 1514 | 3.17 |
| 23:41:48 head r1 | 0.45 1.79 3.03 | 500 | 780 | 1292 | 1490 | 2.30 |
| 23:43:07 head r2 | 0.51 1.51 2.82 | 500 | 811 | 1333 | 1497 | 2.65 |
| 23:44:26 main r2 | 0.33 1.23 2.62 | 500 | 801 | 1315 | 1486 | 3.40 |
| 23:45:43 main r3 | 0.75 1.17 2.49 | 500 | 793 | 1313 | 1476 | 2.80 |
| 23:47:00 head r3 | 1.00 1.16 2.38 | 500 | 788 | 1312 | 1515 | 2.99 |
| 23:48:19 head r4 | 0.38 0.92 2.19 | 500 | 816 | 1321 | 1484 | 3.46 |
| 23:49:35 main r4 | 0.29 0.76 2.03 | 500 | 783 | 1296 | 1486 | 2.51 |
| 23:50:52 main r5 | 0.49 0.73 1.91 | 500 | 777 | 1296 | 1497 | 2.99 |
| 23:52:09 head r5 | 0.60 0.72 1.82 | 500 | 801 | 1325 | 1488 | 3.10 |
| 23:53:28 head r6 | 0.56 0.68 1.72 | 500 | 797 | 1306 | 1486 | 3.21 |
| 23:54:46 main r6 | 0.38 0.60 1.60 | 500 | 796 | 1305 | 1458 | 2.96 |
| 23:56:00 main r7 | 0.46 0.59 1.51 | 500 | 817 | 1336 | 1508 | 2.28 |
| 23:57:15 head r7 | 0.42 0.56 1.43 | 500 | 819 | 1320 | 1457 | 2.30 |
| 23:58:31 head r8 | 0.61 0.59 1.37 | 500 | 799 | 1312 | 1461 | 2.67 |
| 23:59:49 main r8 | 0.35 0.52 1.28 | 500 | 807 | 1319 | 1503 | 3.14 |

### Repair of the tool, tried on HEAD's code (3 runs)

| run | load before | n | p50 s | p95 s | max s | left-over jobs | KJ3 p95 s |
|---|---|---|---|---|---|---|---|
| 02:15:47 repaired tool on head r1 | 0.30 0.52 0.73 | 500 | 0.79 | 1.32 | 1.48 | 0 | 1.38 |
| 02:21:36 repaired tool on head r2 | 0.33 0.49 0.66 | 500 | 0.79 | 1.29 | 1.48 | 0 | 1.23 |
| 02:27:22 repaired tool on head r3 | 0.18 0.50 0.64 | 500 | 0.8 | 1.31 | 1.52 | 0 | 1.1 |

tools/kpi/jobs.mjs, in `measureKj1` before `await stopChild(worker)` (line 373): wait (at most 120 s) until `jobs.due` holds no pointer of the KJ1 topic and `pgboss.job` holds no job in `created`, `retry` or `active`. It took 3 to 5 s (whole run about 332 s before, limit now 500 s). Diff: `/tmp/claude-0/s/665004421928/scratchpad/lat/repair-kj2.diff`. It weakens no target: KJ1 is judged as before, and KJ2 then measures what its text says. That new work waits some seconds behind duplicates after five crashes is real behaviour of the product, by design (at-least-once, first in first out), the same on main.

## K4: what its latency is

A fixed 60 requests a second through at most 128 connections to one API process, while the same 4 CPUs run a browser, a build, a second API and worker, and the online steps. The API needs 12.5 to 17 ms CPU a request, so one process can answer about 60 to 80 a second: there is almost no room. A queue that forms in the first seconds drains slowly, and the latency is the length of that queue. K4 has no latency target.

Before the switch, the held mode of a branch runs main's own code. The time from the start of the load until the browser's dashboard is open on build A (column "to step 4") already goes with the result: 11.5 s or less gave a p50 of at most 1,376 ms in 6 of 7 runs, 13.4 s or more gave 2,621 to 6,138 ms in all 5.

`track, held` is the branch's normal mode (main's code first, the four migrations applied under load). `track, not held` runs the track's code from the start, as main does with its own, so it is the like-for-like comparison.

| run | load before | n | failed | p50 ms | p95 ms | max ms | p50 before / switch / online / after | to step 4, s | step 4 to B's first answer, s |
|---|---|---|---|---|---|---|---|---|---|
| 00:03:35 main r1 | 0.35 0.49 1.19 | 5115 | 0 | 1823 | 6127 | 6883 | 1685 / 5498 / 2956 / 47 | 12.2 | 12.7 |
| 00:07:25 track, held r1 | 3.23 1.80 1.54 | 5111 | 0 | 5140 | 9311 | 10186 | 2144 / 8153 / 6318 / 2782 | 13.4 | 19.5 |
| 00:10:58 track, not held r1 | 3.47 2.53 1.85 | 5105 | 0 | 884 | 4259 | 4935 | 1782 / 3654 / 1229 / 43 | 11.9 | 10.7 |
| 00:14:27 track, not held r2 | 3.43 2.83 2.08 | 5116 | 0 | 2621 | 6845 | 7489 | 2158 / 6050 / 3553 / 79 | 13.7 | 12.1 |
| 00:18:04 track, held r2 | 3.85 3.18 2.33 | 5117 | 1 | 1376 | 5701 | 6544 | 1485 / 4883 / 2612 / 60 | 11.2 | 11.9 |
| 00:21:35 main r2 | 3.33 3.02 2.41 | 5106 | 0 | 3967 | 8409 | 9620 | 2523 / 7575 / 5435 / 800 | 15.0 | 13.3 |
| 00:25:05 track, held r3 | 2.37 2.62 2.35 | 5104 | 0 | 601 | 4693 | 5659 | 1344 / 4036 / 1652 / 41 | 8.9 | 11.0 |
| 00:28:27 main r3 | 3.64 3.05 2.53 | 5103 | 0 | 109 | 4589 | 5544 | 1724 / 3756 / 120 / 32 | 11.5 | 10.9 |
| 00:31:49 track, not held r3 | 2.67 2.78 2.51 | 5115 | 0 | 145 | 3642 | 4422 | 1228 / 3079 / 179 / 46 | 9.2 | 10.5 |
| 00:35:19 main r4 | 3.17 2.89 2.58 | 5113 | 0 | 2693 | 6288 | 7173 | 1431 / 5484 / 4001 / 75 | 10.6 | 11.6 |
| 00:38:44 track, not held r4 | 4.11 3.30 2.76 | 5104 | 1 | 143 | 3553 | 4274 | 1492 / 2970 / 122 / 58 | 10.0 | 9.9 |
| 00:42:17 track, held r4 | 3.70 3.35 2.85 | 5111 | 0 | 145 | 3257 | 4115 | 1586 / 2670 / 145 / 47 | 10.6 | 10.6 |
| 00:45:52 track, not held r5 | 3.30 3.16 2.84 | 5105 | 0 | 3026 | 7077 | 7860 | 2207 / 6262 / 4231 / 269 | 14.1 | 12.7 |
| 00:49:22 main r5 | 3.08 2.91 2.77 | 5118 | 0 | 2050 | 4430 | 5157 | 1601 / 3788 / 2874 / 55 | 12.3 | 10.9 |
| 00:53:12 track, held r5 | 3.49 3.03 2.81 | 5290 | 0 | 6138 | 8120 | 8604 | 2883 / 7165 / 7630 / 5372 | 15.3 | 12.9 |

- Means of the p50: main 2,128, track held 2,680 (p = 0.71), track not held 1,364 (p = 0.39).
- Two of the five held runs (r1, r5) still had a queue at the end (`after` 2,782 and 5,372 ms); none of the other ten was that high. For r1 the cause is known: the branch's files were compiled by `tsx` for the first time in that folder while the load ran (about 1,050 cache files written at 00:06, B's first answer after 19.5 s instead of 10 to 13). r5 was already the slowest before the switch, on main's code. That the held mode itself costs something is not excluded by 5 rounds; it would be a cost of the rehearsal, not of the running product.
- The strict run's 7,568 ms is higher than any run here (highest 6,138). By its file times about 18 s passed there until step 4, more than in any run here, which fits the pattern; its phases were not kept, so this is likely, not proven.
- The two failed requests are both `502 proxy: A failed: read ECONNRESET` on build A (track held r2: A is main's code; not held r4: A is the track's). Rows of 22 December in docs/KPI_LOG.md show 1 failed too, before this track. The cause was not traced.

### Steady requests (own harness: the rehearsal's load, 60 s at each rate after 20 s of warm-up)

| run | load before | 30/s p50 | p95 | max | API CPU a request | 60/s p50 | p95 | max | API CPU a request |
|---|---|---|---|---|---|---|---|---|---|
| 00:55:47 main r1 | 3.50 3.22 2.90 | 29 | 48 | 121 | 16.48 | 46 | 114 | 377 | 13.12 |
| 00:58:22 head r1 | 2.47 2.83 2.79 | 28 | 48 | 91 | 16.50 | 37 | 80 | 195 | 12.48 |
| 01:00:56 head r2 | 1.62 2.34 2.61 | 28 | 47 | 89 | 15.98 | 35 | 80 | 194 | 12.25 |
| 01:03:31 main r2 | 1.98 2.16 2.50 | 30 | 51 | 105 | 17.24 | 41 | 99 | 429 | 13.03 |
| 01:06:05 main r3 | 1.91 2.01 2.38 | 29 | 49 | 94 | 16.36 | 37 | 85 | 190 | 12.56 |
| 01:08:39 head r3 | 2.59 2.15 2.36 | 30 | 50 | 105 | 16.88 | 39 | 88 | 182 | 12.63 |
| 01:11:14 head r4 | 2.51 2.27 2.37 | 31 | 52 | 96 | 17.43 | 49 | 132 | 414 | 13.31 |
| 01:13:49 main r4 | 2.66 2.35 2.37 | 32 | 53 | 80 | 17.73 | 46 | 150 | 558 | 13.20 |
| 01:16:23 main r5 | 2.57 2.38 2.37 | 33 | 56 | 154 | 18.12 | 45 | 140 | 366 | 13.00 |
| 01:18:58 head r5 | 2.11 2.35 2.36 | 30 | 49 | 83 | 16.69 | 42 | 102 | 292 | 12.64 |
| 01:21:32 head r6 | 2.46 2.34 2.35 | 31 | 51 | 106 | 17.32 | 47 | 117 | 349 | 13.41 |
| 01:24:06 main r6 | 1.97 2.25 2.31 | 31 | 52 | 153 | 17.88 | 45 | 108 | 308 | 13.15 |

1,799 or 1,800 and 3,599 or 3,600 requests a run, 0 failed.

## What the track adds on the path (from the code)

Write transaction:
- packages/db/src/tenant-db.ts:1118, `noteWrite` after the commit: not awaited. For a database known as shared it is one map lookup. In a process that has not read the registry's list yet, the first write starts one `databases_list` in the background (and a 5 s timer). No lock, no query in the transaction.
- A pool that leaves the map now gets up to 30 s instead of 5 s to end; not on the path of `main`.

Commit to job run on `main`:
- dispatch.ts: no added query; the touch only after a `staff` job was sent, not awaited.
- lane.ts:471-478, `counted` around the handler: counters in memory; `withoutTouch` only for a dedicated database.
- queue.ts: `openQueue` takes the URL through `databaseUrl`; the environment answers without a query. Pool of 4, number of fetch loops, polling, per-tenant limit unchanged (`oneTenant` is false).
- schedules.ts: `database_tenants` instead of `sweep_tenants`, one query for one.
- worker.ts, beside the path: every 10 s one write of the platform cursor `jobs.serves:<kind>` (line 560); every 60 s one read of the registry's list; the 10 s watch asks the database nothing without a dedicated database. At a start `startWorker` may wait up to 5 s for the first list (line 577), after the lane of `main` already takes jobs.
- No added await between commit and run, no added lock, no lost parallelism.

Migrations 3020 to 3023 add a function each, and one index on `platform.tenants` (concurrently).

## How it was done

`kpi:jobs` and `kpi:k4` drop and rebuild their own databases (`erp_jobs_kpi`, `erp_rehearsal`) with the migrations of the version under test, so neither had to refuse anything; `erp_perf` was not touched. Steady requests ran on the last rehearsal database, which has all migrations. Main ran in a worktree, the track in a second worktree and, for "not held", in a clone whose `origin/main` points at HEAD. All three are removed, no program is left running, and the main tree is as it was. Raw output: `/tmp/claude-0/s/665004421928/scratchpad/lat/`.
