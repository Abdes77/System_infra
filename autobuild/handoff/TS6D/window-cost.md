# Why every tenant waits while the window compares, and the repair

Measured 31 December 2026 on a3418a64d0, in the worktree only. 4 CPUs, 16 GB, PostgreSQL 16.16 (fsync off), all processes on one machine, load 60 requests a second.
All answer times are **median / p95 / p99 / slowest in ms (number of answers)**; a request belongs to the part in which it was made.
`near` is in the source database, `far` in the other one (the target). Both stay where they are.

## Result

- **Cause:** the comparison runs 4 tables at once on both sides, so 8 PostgreSQL processes that each want a whole CPU, on 4 CPUs. The API gets about 0.3 of a CPU
  where it needs 0.42, falls behind its load, and its queue grows until the comparison ends. No throttle applies to the comparison.
- **Repair:** one table at a time (one connection on each side). Every row is still compared, by the same statements.
- **Effect at 1,000,000:** others' median 6.8 s -> 12 ms, slowest 10.5 s -> 0.2 s. Window 27 s -> about 59 s, of at most 300 s.

## 1. Reproduced at 100,000 records

Code as committed, run `base1`, no sampler beside it, window 2.9 s:

| Part | near | far (not the source) |
| --- | --- | --- |
| Before the move (5 s) | 19 / 58 / 92 / 92 (99) | 19 / 56 / 100 / 100 (98) |
| Bulk copy (46.3 s) | 14 / 27 / 42 / 82 (927) | 14 / 29 / 48 / 76 (927) |
| Online pass (36.5 s) | 13 / 31 / 47 / 164 (730) | 14 / 32 / 64 / 145 (730) |
| Window, last round (0.4 s) | 14 / 24 / 24 / 24 (8) | 13 / 28 / 28 / 28 (7) |
| **Window, comparison (2.5 s)** | **1,655 / 2,264 / 2,293 / 2,293 (50)** | **1,759 / 2,304 / 2,353 / 2,353 (50)** |
| 15 s after the switch | 14 / 493 / 919 / 1,006 (300) | 14 / 657 / 1,110 / 1,210 (300) |

- The other database is hit just as hard: it is hashed too, and both share the API and the CPUs.
- `me.get` is as late as the rest (median 1,485 ms).
- The slow answers after the switch are the same queue being worked off. With the repair they are gone.
- The last round, the bulk copy and the online pass do not slow anybody noticeably.

## 2. The cause, by measurement

**Method.** A test hook in the window ran the comparison again and again in different ways, on the same data and under the same load, with the tenant read-only. A sampler read
CPU time and time spent waiting for a CPU per process (`/proc/*/schedstat`), `pg_stat_activity`, `pg_locks` and the temp-file counters every 0.2 s.

Processors in use, as committed (3 comparisons of 2.5 s):

| Process | CPUs used | CPUs it waited for |
| --- | --- | --- |
| Comparison, source side | 1.56 | 2.02 |
| Comparison, target side | 1.57 | 2.06 |
| API | 0.32 (0.42 when nothing is compared) | 0.73 (0.02 when nothing is compared) |
| PostgreSQL for the API and the worker | about 0.3 | about 0.85 |
| Mover / load generator / worker | 0.06 / 0.02 / 0.07 | small / 0.26 / 0.47 |

The machine was 99% busy, with 12 processes runnable (median).

| Suspect | Finding |
| --- | --- |
| CPU | **Yes.** Giving the comparison's backends the lowest OS priority, and changing nothing else, brings the others to 15 / 34 / 48 / 59 |
| Load generator, mover | No: 0.02 and 0.06 CPU |
| Parallel workers | No: none was seen in any comparison, also at 1,000,000. Switching them off changes nothing |
| Locks | No: 0 locks waited for in any sample |
| Disk, memory | No: 0% I/O wait, at least 12.8 GB available |
| Temp files | No: none written by the comparisons at 1,000,000 |
| API's connection pool | No: at most 6 busy connections per database seen, of 10. Those were mostly in `Client:ClientRead`: PostgreSQL waited for the API |

**What the window's throttle (TS6DS07b) does.** `closeWindow` (`window.ts:216`) lifts it: 100,000 rows a second and no limit of active backends. It reaches the last round and the
*repairs* only. `verifyTenant` takes no throttle at all, so putting the old values back would not help either. Its limit of 20 active backends would not have been reached.

**It grows with the tenant**, because a queue grows for as long as the comparison lasts. Measured at 1,000,000, old comparison, 23.9 s:
near 6,755 / 9,743 / 10,117 / 10,469 (477), far 6,777 / 9,740 / 10,065 / 10,280 (477). This confirms the review's reckoning of about 10 s.

### How much is an artefact of one machine

PostgreSQL was pinned to CPUs 0 and 1 and everything else to 2 and 3, as if the database had a server of its own with 2 CPUs (100,000 records):

| | near | far |
| --- | --- | --- |
| Nothing compared | 12 / 18 / 56 / 71 (300) | 12 / 18 / 48 / 65 (300) |
| Four tables at once (5.7 s) | 52 / 89 / 106 / 120 (344) | 51 / 93 / 110 / 144 (345) |
| One table at once (5.7 to 6.5 s) | 20 / 38 / 53 / 117 (364) | 20 / 42 / 59 / 104 (364) |

- About 97% of the added median (1.5 s down to 40 ms) comes from the API sharing CPUs with the comparison. With a database server of its own there is no growing queue.
- What remains is real: four tables at once still make answers 4 to 5 times slower. The repair helps there too.
- One CPU per database instead: four at once 58 / 94 / 113 / 128 near; one at once 22 / 38 / 48 / 94.

## 3. Repairs tried, 100,000 records

Three comparisons each unless said otherwise. All compared all 904,000 or so rows and found no difference.

| Variant | Comparison | near | far |
| --- | --- | --- | --- |
| Nothing compared (pauses between) | | 13 / 21 / 29 / 123 | 13 / 20 / 30 / 101 |
| As committed: 4 tables at once | 2.5 s | 1,578 / 2,212 / 2,281 / 2,294 | 1,514 / 2,190 / 2,266 / 2,306 |
| 4 at once, parallel workers off | 2.6 s | 1,255 / 1,897 / 2,046 / 2,087 | 1,254 / 1,935 / 2,061 / 2,106 |
| 2 at once | 3.0 s | 237 / 488 / 590 / 648 | 255 / 501 / 594 / 687 |
| **1 at once (recommended)**, 6 comparisons in 2 runs | **4.1 s** | 16 / 44 / 95 / 126 and 16 / 37 / 218 / 260 | 16 / 47 / 101 / 129 and 16 / 46 / 197 / 233 |
| 1 at once, in ranges of 100,000 rows | 4.5 s | 15 / 36 / 59 / 77 | 15 / 41 / 68 / 86 |
| 1 at once, one side after the other | 7.8 s | 14 / 24 / 30 / 36 | 14 / 25 / 32 / 41 |
| 1 at once, ranges of 10,000, resting half the time | 9.7 s | 13 / 25 / 35 / 50 | 13 / 27 / 38 / 59 |
| Throttle by lateness, 4 at once | 3.8 s | 890 / 1,349 / 1,487 / 1,636 | 885 / 1,376 / 1,470 / 1,625 |
| Throttle by lateness, 1 at once | 6.6 s | 15 / 35 / 161 / 203 | 15 / 41 / 173 / 196 |
| Lowest OS priority (autogroup), 4 at once | 2.9 s | 15 / 34 / 48 / 59 | 15 / 34 / 58 / 58 |

- **The lateness throttle does not work.** It timed an empty statement after each range. Even with the machine full that came back in under 1 ms (median), because the
  system serves very short work first. It saw nothing while the API was 1 s late.
- **OS priority is best here but not usable:** it needs root on the database server, which a hosted database does not give. Plain `renice` had no effect at all, because each
  PostgreSQL backend is its own scheduling group; only `/proc/<pid>/autogroup` worked.

### Against the 300 s limit at 1,000,000

Measured in one run, not estimated:

| Comparison | Time | Window with it (last round 3.3 s) | near | far |
| --- | --- | --- | --- | --- |
| As committed | 23.9 s | 27 s | 6,755 / 9,743 / 10,117 / 10,469 | 6,777 / 9,740 / 10,065 / 10,280 |
| **Recommended** | **55.7 s** | **about 59 s** | **12 / 27 / 54 / 200 (1,113)** | **12 / 29 / 75 / 200 (1,113)** |
| One side after the other | 73.8 s | about 77 s | 11 / 19 / 25 / 75 (1,477) | 12 / 20 / 28 / 74 (1,477) |

By scaling from 100,000 (not measured): 2 at once about 30 s; half-time rest about 97 s.

## 4. Recommended repair

`window-cost.patch` beside this file; it applies to a3418a64d0. Lines are those of that commit.

| File | Change |
| --- | --- |
| `packages/db/src/copy/window.ts:41` | `WINDOW_LANES` 4 -> 1. **This is the repair**; the comment at 215 says what protects the others |
| `packages/db/src/copy/plan.ts:25, 157-164, 192` | The estimate adds the tables up instead of spreading them over four. Without it the announced window would be too short |
| `packages/db/src/copy/verify.ts` (`sumsOf`), `plan.ts` (`timedSample`) | Parallel workers off for the hashing. **A precaution with no measured effect**; may be left out |
| `docs/design/part-30.md:512` | One connection each instead of four |
| `tools/kpi/move.mjs` | Prints the answer times (below) |

Every row and column is still compared, with the same hash, buckets and repairs. No target and no limit changes.

**The price:** the moving tenant is read-only about twice as long (59 s instead of 27 s at 1,000,000), and `db:move plan` says "about 2 min" there instead of 1.

If 27 ms p95 and 200 ms slowest are still too much, one side after the other is the next step (77 s). I do not recommend it now: the
recommended variant is already level with the online pass (11 / 29 / 61 / 337 at 1,000,000), which runs for minutes.

**Whole runs with the patch, 100,000 records** (two, without the test hook): window 4.6 and 4.5 s; KDB5, KDB6 and KDB7 met.

| Part, both runs together | near | far |
| --- | --- | --- |
| Window, comparison | 15 / 49 / 167 / 177 (169) | 16 / 49 / 151 / 161 (169) |
| 15 s after the switch | 12 / 20 / 24 / 48 (600) | 12 / 18 / 32 / 72 (600) |

## 5. The tests that hold it

All are in the patch.

- `window.test.ts`, "waits for an open write ...": the run has 1 connection to the source during the comparison (it asserted 4).
- `verify.test.ts`, new: every hashing statement runs with parallel workers off.
- `plan.test.ts`: three cases now expect the sum of the tables.
- `move.test.ts`, new: the arithmetic of the printed answer times. `spansOf`, which finds the parts in the events, has no test of its own.

Seen red: with the old engine code, 7 cases of the first three files fail. With the patch: 773 of 773 in `packages/db/test/copy` and the two `kpi:move` test files; `tsc` of `packages/db` and biome pass.
After that run only comments were changed. The tests hold the setting, not the speed; the speed shows only in `kpi:move`.

## 6. What `kpi:move` should print

One line per part of the move, beside KDB7 and not judged, for example from a run with the patch:

    answers, window, comparison (median / p95 / p99 / slowest): near 14 / 31 / 96 / 96 ms of 83; far 14 / 41 / 103 / 103 ms of 83

The parts: before the move, bulk copy, online pass, last round, comparison, 15 s after the switch. It should stay a printed reading: a pass mark would be a new target, which is the owner's to set.

## 7. Not proven

- **A real separate or hosted database server.** It was imitated by pinning CPUs. Network, disk speed and a server with 1 CPU for everything were not tried.
- **1,000,000 with the patch alone.** The figures come from one run in which the old variants ran first in the same window, so that run's own KDB6 of 237.4 s is not a window of
  the product. 59 s is last round plus comparison; the switch itself adds a little. One reading each, so no spread.
- **p99 and slowest at 100,000** rest on few answers and vary between runs (p99 95 to 218 ms for the same variant).
- **Why PostgreSQL uses no parallel workers here** was not looked into; another tenant's shape could differ.
- **Why the two sides do not use a full CPU each at 1,000,000** (0.67 instead of 0.93) was not looked into. It is why the window grows by more than ten times.
- **A higher load.** At 60 requests a second the API needs 0.42 of a CPU. Nearer its limit even one table at a time could make it fall behind.
- Tenants with large files or very wide rows. A full `pnpm verify` was not run.
